import {
  BadRequestException, ForbiddenException, Injectable, NotFoundException,
  ServiceUnavailableException, UnauthorizedException,
} from "@nestjs/common";
import type { PoolClient } from "pg";
import {
  CreateCheckoutSession, DecideCapabilityReview, RequestCapabilityReview,
  SetPaused, SmsOptOutInput, type AuthUser,
} from "@sheszo/contracts";
import { DatabaseService } from "../database/database.service";
import { loadConfig } from "../config/env";
import { audit, parseBody, uuidParam, withOrg } from "../common/tenant";
import { ChannelsService } from "../channels/channels.service";
import { TwilioAdapter, smsKeyword, verifyTwilioSignature } from "../connectors/twilio-adapter";
import {
  StripeAdapter, StripeEventSchema, mapStripeStatus, verifyStripeSignature,
} from "../billing/stripe-adapter";

const SUB_COLS = `id,organization_id,plan,status,stripe_customer_id,stripe_subscription_id,
  stripe_price_id,trial_ends_at,current_period_end,canceled_at,created_at,updated_at`;
const REVIEW_COLS = `id,organization_id,vertical,capability,status,requested_by,
  reviewed_by_email,review_note,reviewed_at,created_at,updated_at`;
const xmlEscape = (v: string) => v.replace(/[<>&'"]/g,
  (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[ch]!));

/**
 * V1 completion: pause switches, Twilio SMS webhook + opt-outs, Stripe
 * billing, transactional outbox processor, monitoring metrics, regulated
 * capability review. Every provider path fails honestly when unconfigured.
 */
@Injectable() export class V1Service {
  private readonly config = loadConfig();
  private readonly twilio = new TwilioAdapter();
  private readonly stripe = new StripeAdapter();
  constructor(private db: DatabaseService, private channels: ChannelsService) {}

  // ---- pause switches ----
  private async setPaused(user: AuthUser, orgId: string, table: string, id: string | null, body: unknown) {
    const input = parseBody(SetPaused, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const sql = table === "organizations"
        ? `UPDATE organizations SET is_paused=$2,paused_reason=$3,
             paused_at=CASE WHEN $2 THEN now() ELSE NULL END,updated_at=now()
           WHERE id=$1 RETURNING id,is_paused,paused_reason,paused_at`
        : `UPDATE ${table} SET is_paused=$3,paused_reason=$4,
             paused_at=CASE WHEN $3 THEN now() ELSE NULL END,updated_at=now()
           WHERE organization_id=$1 AND id=$2 RETURNING id,is_paused,paused_reason,paused_at`;
      const params = table === "organizations"
        ? [orgId, input.paused, input.reason ?? null]
        : [orgId, uuidParam(id!, "id"), input.paused, input.reason ?? null];
      const r = await c.query(sql, params);
      if (!r.rows[0]) throw new NotFoundException(`${table} record not found`);
      await audit(c, orgId, userId, input.paused ? "pause.enabled" : "pause.disabled",
        table, r.rows[0].id, { reason: input.reason ?? null });
      return r.rows[0];
    });
  }
  pauseOrganization(u: AuthUser, o: string, b: unknown) { return this.setPaused(u, o, "organizations", null, b); }
  pauseAgent(u: AuthUser, o: string, id: string, b: unknown) { return this.setPaused(u, o, "agent_configs", id, b); }
  pauseChannel(u: AuthUser, o: string, id: string, b: unknown) { return this.setPaused(u, o, "channel_endpoints", id, b); }
  pauseWorkflow(u: AuthUser, o: string, id: string, b: unknown) { return this.setPaused(u, o, "workflows", id, b); }

  // ---- SMS opt-outs ----
  async listOptOuts(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "staff", async (c) =>
      (await c.query(`SELECT id,phone_e164,source,opted_out_at,opted_back_in_at
        FROM sms_opt_outs WHERE organization_id=$1 ORDER BY opted_out_at DESC LIMIT 500`, [orgId])).rows);
  }
  async addOptOut(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(SmsOptOutInput, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const r = await c.query(
        `INSERT INTO sms_opt_outs(organization_id,phone_e164,source) VALUES($1,$2,'manual')
         ON CONFLICT (organization_id,phone_e164)
         DO UPDATE SET opted_out_at=now(),opted_back_in_at=NULL,source='manual'
         RETURNING id,phone_e164,source,opted_out_at,opted_back_in_at`, [orgId, input.phone]);
      await audit(c, orgId, userId, "sms.opted_out", "sms_opt_out", r.rows[0].id, { phone: input.phone });
      return r.rows[0];
    });
  }

  // ---- Twilio inbound webhook (signature-validated, replay-safe) ----
  async twilioWebhook(endpointId: string, params: Record<string, string>,
    signature: string | undefined, requestUrl: string): Promise<string> {
    const { authToken } = this.config.twilio;
    if (!authToken) throw new ServiceUnavailableException(
      "Twilio is not configured: set TWILIO_ACCOUNT_SID/AUTH_TOKEN/FROM_NUMBER");
    const url = this.config.twilio.webhookBaseUrl
      ? `${this.config.twilio.webhookBaseUrl.replace(/\/$/, "")}/v1/channels/twilio/${endpointId}`
      : requestUrl;
    if (!verifyTwilioSignature(authToken, url, params, signature))
      throw new UnauthorizedException("Invalid Twilio signature");
    const from = params.From, to = params.To, text = params.Body ?? "", sid = params.MessageSid;
    if (!from || !to || !sid) throw new BadRequestException("From, To and MessageSid are required");
    return this.db.tx(async (c) => {
      await c.query("SELECT set_config('app.sms_to',$1,true)", [to]);
      const endpoint = (await c.query(
        `SELECT id,organization_id,business_id,location_id,agent_config_id,channel,name,
                external_ref,is_active,is_paused FROM channel_endpoints
         WHERE id=$1 AND channel='sms' AND external_ref=$2 AND is_active`,
        [uuidParam(endpointId, "endpoint id"), to])).rows[0];
      if (!endpoint) throw new NotFoundException("SMS channel endpoint not found for this number");
      const orgId = endpoint.organization_id as string;
      await this.db.setTenant(c, orgId, orgId, true);
      // Replay protection: same MessageSid is processed exactly once.
      const inserted = await c.query(
        `INSERT INTO provider_events(organization_id,provider,external_event_id,event_type,payload,processed_at)
         VALUES($1,'twilio',$2,'sms.inbound',$3,now())
         ON CONFLICT (provider,external_event_id) DO NOTHING RETURNING id`,
        [orgId, sid, JSON.stringify({ from, to })]);
      if (!inserted.rows[0]) return "<Response></Response>"; // duplicate: ignore
      const keyword = smsKeyword(text);
      if (keyword === "stop") {
        await c.query(
          `INSERT INTO sms_opt_outs(organization_id,phone_e164,source) VALUES($1,$2,'sms_stop')
           ON CONFLICT (organization_id,phone_e164)
           DO UPDATE SET opted_out_at=now(),opted_back_in_at=NULL,source='sms_stop'`, [orgId, from]);
        return `<Response><Message>You have been unsubscribed and will receive no further texts. Reply START to opt back in.</Message></Response>`;
      }
      if (keyword === "start") {
        await c.query(
          `UPDATE sms_opt_outs SET opted_back_in_at=now()
           WHERE organization_id=$1 AND phone_e164=$2 AND opted_back_in_at IS NULL`, [orgId, from]);
        return `<Response><Message>You are opted back in. How can we help?</Message></Response>`;
      }
      const result: any = await this.channels.handleProviderInbound(c, endpoint, {
        externalId: from, conversationExternalId: from, customerContact: from, text,
      });
      return result.reply
        ? `<Response><Message>${xmlEscape(result.reply)}</Message></Response>`
        : "<Response></Response>";
    });
  }

  // ---- Stripe billing ----
  private requireStripe() {
    const { secretKey, webhookSecret, priceIds } = this.config.stripe;
    if (!secretKey || !webhookSecret) throw new ServiceUnavailableException(
      "Stripe is not configured: set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET (owner setup)");
    return { secretKey, webhookSecret, priceIds };
  }
  async getSubscription(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c) =>
      (await c.query(`SELECT ${SUB_COLS} FROM subscriptions WHERE organization_id=$1
        ORDER BY created_at DESC LIMIT 1`, [orgId])).rows[0] ?? null);
  }
  async createCheckout(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(CreateCheckoutSession, body);
    const stripe = this.requireStripe();
    const priceId = stripe.priceIds[input.plan];
    if (!priceId) throw new ServiceUnavailableException(
      `No Stripe Price configured for plan ${input.plan}: owner sets STRIPE_PRICE_${input.plan.toUpperCase()} (no prices in code)`);
    const session = await this.stripe.createCheckoutSession({
      secretKey: stripe.secretKey, priceId, organizationId: orgId, plan: input.plan,
      successUrl: input.successUrl, cancelUrl: input.cancelUrl,
      customerEmail: user.email, trialDays: input.plan === "pilot" ? 30 : undefined,
    });
    if (!session.ok) throw new ServiceUnavailableException(
      `Stripe checkout failed: ${session.errorMessage ?? session.errorCode}`);
    await withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      await audit(c, orgId, userId, "billing.checkout_started", "subscription", orgId,
        { plan: input.plan, sessionId: session.sessionId });
    });
    return { checkoutUrl: session.url, sessionId: session.sessionId, plan: input.plan };
  }
  /** Stripe webhook: signature-verified, replay-safe, state transitions only. */
  async stripeWebhook(rawPayload: string, signature: string | undefined) {
    const stripe = this.requireStripe();
    if (!verifyStripeSignature(stripe.webhookSecret, rawPayload, signature))
      throw new UnauthorizedException("Invalid Stripe signature");
    let json: unknown;
    try { json = JSON.parse(rawPayload); } catch { throw new BadRequestException("Invalid JSON payload"); }
    const parsed = StripeEventSchema.safeParse(json);
    if (!parsed.success) throw new BadRequestException("Invalid Stripe event shape");
    const event = parsed.data;
    const obj: Record<string, any> = event.data.object as Record<string, any>;
    const orgId: string | undefined =
      obj.metadata?.organization_id ?? obj.client_reference_id ?? undefined;
    return this.db.tx(async (c) => {
      await c.query("SELECT set_config('app.webhook_provider','stripe',true)");
      const inserted = await c.query(
        `INSERT INTO provider_events(organization_id,provider,external_event_id,event_type,payload,processed_at)
         VALUES($1,'stripe',$2,$3,$4,now())
         ON CONFLICT (provider,external_event_id) DO NOTHING RETURNING id`,
        [orgId && /^[0-9a-f-]{36}$/i.test(orgId) ? orgId : null, event.id, event.type,
         JSON.stringify({ objectId: obj.id ?? null })]);
      if (!inserted.rows[0]) return { received: true, duplicate: true };
      if (event.type === "checkout.session.completed" && orgId) {
        const plan = ["pilot", "growth", "multi_location"].includes(obj.metadata?.plan)
          ? obj.metadata.plan : "pilot";
        await c.query(
          `INSERT INTO subscriptions(organization_id,plan,status,stripe_customer_id,stripe_subscription_id,
             trial_ends_at)
           VALUES($1,$2,$3,$4,$5,CASE WHEN $2='pilot' THEN now() + interval '30 days' END)
           ON CONFLICT (stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL
           DO UPDATE SET plan=EXCLUDED.plan,stripe_customer_id=EXCLUDED.stripe_customer_id,updated_at=now()`,
          [orgId, plan, plan === "pilot" ? "trial" : "active",
           typeof obj.customer === "string" ? obj.customer : null,
           typeof obj.subscription === "string" ? obj.subscription : null]);
      } else if ((event.type === "customer.subscription.updated" ||
                  event.type === "customer.subscription.deleted") && obj.id) {
        const status = event.type.endsWith("deleted") ? "canceled" : mapStripeStatus(obj.status);
        if (status) await c.query(
          `UPDATE subscriptions SET status=$2,
             current_period_end=CASE WHEN $3::bigint IS NULL THEN current_period_end
               ELSE to_timestamp($3::bigint) END,
             canceled_at=CASE WHEN $2='canceled' THEN now() ELSE canceled_at END,updated_at=now()
           WHERE stripe_subscription_id=$1`,
          [obj.id, status, typeof obj.current_period_end === "number" ? obj.current_period_end : null]);
      } else if (event.type === "invoice.payment_failed" && obj.customer) {
        await c.query(
          `UPDATE subscriptions SET status='past_due',updated_at=now()
           WHERE stripe_customer_id=$1 AND status IN ('trial','active')`, [obj.customer]);
      }
      return { received: true, duplicate: false, type: event.type };
    });
  }

  // ---- transactional outbox processor (queue/DB failure recovery) ----
  async processOutbox(user: AuthUser, orgId: string) {
    const due = await withOrg(this.db, user, orgId, "staff", async (c) =>
      (await c.query(
        `UPDATE outbox_events SET status='processing',attempts=attempts+1,updated_at=now()
         WHERE id IN (SELECT id FROM outbox_events
           WHERE organization_id=$1 AND status IN ('pending','failed')
             AND run_at<=now() AND attempts<max_attempts
           ORDER BY run_at LIMIT 50 FOR UPDATE SKIP LOCKED)
         RETURNING id,topic,payload,attempts,max_attempts`, [orgId])).rows);
    const results: any[] = [];
    for (const event of due) {
      let error: string | null = null;
      try { await this.deliverOutbox(orgId, event); }
      catch (e: any) { error = String(e?.message ?? e).slice(0, 500); }
      const row = await withOrg(this.db, user, orgId, "staff", async (c) =>
        (await c.query(
          `UPDATE outbox_events SET status=$3,last_error=$4,
             delivered_at=CASE WHEN $3='delivered' THEN now() ELSE delivered_at END,
             run_at=CASE WHEN $3='failed' THEN now() + interval '5 minutes' ELSE run_at END,
             updated_at=now()
           WHERE organization_id=$1 AND id=$2
           RETURNING id,topic,status,attempts,last_error`,
          [orgId, event.id,
           error ? (event.attempts >= event.max_attempts ? "failed" : "pending") : "delivered",
           error])).rows[0]);
      results.push(row);
    }
    return results;
  }
  private async deliverOutbox(orgId: string, event: any) {
    const payload = event.payload ?? {};
    if (event.topic === "sms.send") {
      const { accountSid, authToken, fromNumber } = this.config.twilio;
      if (!accountSid || !authToken || !fromNumber)
        throw new Error("twilio_not_configured: set TWILIO_ACCOUNT_SID/AUTH_TOKEN/FROM_NUMBER");
      const optedOut = await this.db.tx(async (c) => {
        await this.db.setTenant(c, orgId, orgId, true);
        return (await c.query(
          `SELECT 1 FROM sms_opt_outs WHERE organization_id=$1 AND phone_e164=$2
             AND opted_back_in_at IS NULL`, [orgId, payload.to])).rows[0];
      });
      if (optedOut && payload.purpose !== "transactional") {
        await this.markMessage(orgId, payload.messageId, "opted_out", null,
          "Recipient opted out (STOP); marketing/follow-up text blocked");
        return;
      }
      const sent = await this.twilio.sendSms(
        { to: payload.to, body: payload.body, purpose: payload.purpose ?? "follow_up" },
        { accountSid, authToken, fromNumber });
      if (!sent.ok) {
        await this.markMessage(orgId, payload.messageId, "failed", null,
          sent.errorMessage ?? sent.errorCode ?? "send failed");
        throw new Error(sent.errorMessage ?? sent.errorCode ?? "Twilio send failed");
      }
      await this.markMessage(orgId, payload.messageId, "sent",
        (sent.output as any)?.messageSid ?? null, null);
      return;
    }
    if (event.topic === "booking.confirmation") {
      // Confirmation is recorded in the conversation (and SMS-queued when a
      // phone contact exists); never claimed before provider confirmation,
      // which is what created this event.
      await this.db.tx(async (c) => {
        await this.db.setTenant(c, orgId, orgId, true);
        const text = `Your appointment is confirmed for ${payload.startsAt}. We look forward to seeing you.`;
        if (payload.conversationId)
          await c.query(
            `INSERT INTO messages(organization_id,conversation_id,direction,sender,body,language,delivery_status)
             VALUES($1,$2,'outbound','system',$3,'en','recorded')`,
            [orgId, payload.conversationId, text]);
        if (payload.contact && /^\+[1-9][0-9]{6,14}$/.test(payload.contact))
          await c.query(
            `INSERT INTO outbox_events(organization_id,topic,payload,dedupe_key)
             VALUES($1,'sms.send',$2,$3) ON CONFLICT (organization_id,dedupe_key) DO NOTHING`,
            [orgId, JSON.stringify({ to: payload.contact, body: text, purpose: "transactional",
              conversationId: payload.conversationId ?? null }),
             `sms:booking-confirmation:${payload.bookingId}`]);
      });
      return;
    }
    throw new Error(`Unknown outbox topic ${event.topic}`);
  }
  private async markMessage(orgId: string, messageId: string | undefined,
    status: string, providerId: string | null, error: string | null) {
    if (!messageId) return;
    await this.db.tx(async (c) => {
      await this.db.setTenant(c, orgId, orgId, true);
      await c.query(
        `UPDATE messages SET delivery_status=$3,provider_message_id=COALESCE($4,provider_message_id),
           delivery_error=$5 WHERE organization_id=$1 AND id=$2`,
        [orgId, messageId, status, providerId, error]);
    });
  }

  // ---- monitoring (real SQL, org-scoped) ----
  async monitoring(user: AuthUser, orgId: string, days = 7) {
    return withOrg(this.db, user, orgId, "admin", async (c) =>
      this.monitoringSql(c, orgId, days));
  }
  /** Platform-admin view of one org's monitoring (guard checked in controller). */
  async adminMonitoring(orgId: string, days = 7) {
    const id = uuidParam(orgId, "organization id");
    return this.db.tx(async (c) => {
      await this.db.setTenant(c, id, id, true);
      return this.monitoringSql(c, id, days);
    });
  }
  private async monitoringSql(c: PoolClient, orgId: string, days: number) {
    const since = new Date(Date.now() - Math.min(Math.max(days, 1), 90) * 86400000).toISOString();
    const one = async (sql: string) => (await c.query(sql, sql.includes("$2") ? [orgId, since] : [orgId])).rows[0];
    const connectors = await one(
      `SELECT count(*) FILTER (WHERE status='succeeded')::int succeeded,
              count(*) FILTER (WHERE status='failed')::int failed,
              count(*) FILTER (WHERE error_code LIKE 'provider_http_429%')::int rate_limited
       FROM execution_requests WHERE organization_id=$1 AND requested_at>=$2::timestamptz`);
    const workflows = await one(
      `SELECT count(*) FILTER (WHERE status='succeeded')::int succeeded,
              count(*) FILTER (WHERE status='failed')::int failed,
              count(*) FILTER (WHERE status='pending')::int pending
       FROM workflow_runs WHERE organization_id=$1 AND created_at>=$2::timestamptz`);
    const bookings = await one(
      `SELECT count(*) FILTER (WHERE status='confirmed')::int confirmed,
              count(*) FILTER (WHERE status='pending_calendar')::int pending_calendar
       FROM bookings WHERE organization_id=$1 AND created_at>=$2::timestamptz`);
    const queue = await one(
      `SELECT (SELECT count(*)::int FROM workflow_runs WHERE organization_id=$1 AND status='pending') workflow_backlog,
              (SELECT count(*)::int FROM outbox_events WHERE organization_id=$1 AND status IN ('pending','processing','failed')) outbox_backlog`);
    const oauth = await one(
      `SELECT count(*) FILTER (WHERE status='error')::int error_connections,
              count(*) FILTER (WHERE revoked_at IS NOT NULL)::int revoked,
              count(*) FILTER (WHERE token_expires_at IS NOT NULL AND token_expires_at<now())::int expired_tokens
       FROM connections WHERE organization_id=$1 AND created_at>=$2::timestamptz - interval '365 days'`);
    const escalations = await one(
      `SELECT count(*) FILTER (WHERE status='open')::int unhandled, count(*)::int total
       FROM escalations WHERE organization_id=$1 AND created_at>=$2::timestamptz`);
    const messages = await one(
      `SELECT count(*) FILTER (WHERE delivery_status='failed')::int failed_outbound,
              count(*) FILTER (WHERE delivery_status='opted_out')::int opted_out_blocked
       FROM messages WHERE organization_id=$1 AND created_at>=$2::timestamptz`);
    const resp = await one(
      `SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (o.created_at - i.created_at))),0)::float avg_seconds
       FROM messages i JOIN LATERAL (SELECT created_at FROM messages
         WHERE conversation_id=i.conversation_id AND direction='outbound' AND sender='agent'
           AND created_at>=i.created_at ORDER BY created_at LIMIT 1) o ON true
       WHERE i.organization_id=$1 AND i.direction='inbound' AND i.created_at>=$2::timestamptz`);
    const rate = (ok: number, bad: number) => (ok + bad === 0 ? null : Math.round((ok / (ok + bad)) * 1000) / 10);
    return {
      days, since,
      connectorSuccessRatePct: rate(connectors.succeeded, connectors.failed),
      connectorSucceeded: connectors.succeeded, connectorFailed: connectors.failed,
      providerRateLimitEvents: connectors.rate_limited,
      avgAgentResponseSeconds: Math.round(resp.avg_seconds * 10) / 10,
      workflowFailureRatePct: rate(workflows.failed, workflows.succeeded) === null ? null
        : Math.round((workflows.failed / Math.max(1, workflows.failed + workflows.succeeded)) * 1000) / 10,
      workflowSucceeded: workflows.succeeded, workflowFailed: workflows.failed,
      bookingConfirmed: bookings.confirmed,
      bookingConfirmationPending: bookings.pending_calendar,
      queueBacklog: { workflowRuns: queue.workflow_backlog, outbox: queue.outbox_backlog },
      oauth: { errorConnections: oauth.error_connections, revoked: oauth.revoked,
        expiredTokens: oauth.expired_tokens },
      unhandledEscalations: escalations.unhandled, totalEscalations: escalations.total,
      failedOutboundMessages: messages.failed_outbound,
      smsOptOutBlocked: messages.opted_out_blocked,
    };
  }

  // ---- regulated capability review ----
  async requestReview(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(RequestCapabilityReview, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const preset = (await c.query(
        "SELECT review_required,sensitive_capabilities FROM business_presets WHERE vertical=$1",
        [input.vertical])).rows[0];
      if (!preset) throw new NotFoundException("Business preset not found");
      if (!preset.review_required || !(preset.sensitive_capabilities as string[]).includes(input.capability))
        throw new BadRequestException(
          `Capability ${input.capability} is not a review-gated sensitive capability for ${input.vertical}`);
      const r = await c.query(
        `INSERT INTO org_capability_reviews(organization_id,vertical,capability,requested_by)
         VALUES($1,$2,$3,$4)
         ON CONFLICT (organization_id,vertical,capability)
         DO UPDATE SET status=CASE WHEN org_capability_reviews.status='approved'
           THEN 'approved' ELSE 'pending' END, updated_at=now()
         RETURNING ${REVIEW_COLS}`, [orgId, input.vertical, input.capability, userId]);
      await audit(c, orgId, userId, "capability_review.requested", "org_capability_review",
        r.rows[0].id, { vertical: input.vertical, capability: input.capability });
      return r.rows[0];
    });
  }
  async listReviews(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "admin", async (c) =>
      (await c.query(`SELECT ${REVIEW_COLS} FROM org_capability_reviews
        WHERE organization_id=$1 ORDER BY created_at DESC`, [orgId])).rows);
  }
  /** Platform-admin queue (guard in controller; RLS admin policy bound here). */
  async adminListReviews(status?: string) {
    if (status && !["pending", "approved", "rejected"].includes(status))
      throw new BadRequestException("status must be pending, approved, or rejected");
    return this.db.tx(async (c) => {
      await c.query("SELECT set_config('app.platform_admin','true',true)");
      return (await c.query(
        `SELECT ${REVIEW_COLS} FROM org_capability_reviews
         WHERE ($1::text IS NULL OR status=$1) ORDER BY created_at DESC LIMIT 200`,
        [status ?? null])).rows;
    });
  }
  async adminDecideReview(admin: AuthUser, reviewId: string, body: unknown) {
    const input = parseBody(DecideCapabilityReview, body);
    const id = uuidParam(reviewId, "review id");
    return this.db.tx(async (c) => {
      await c.query("SELECT set_config('app.platform_admin','true',true)");
      const r = await c.query(
        `UPDATE org_capability_reviews SET status=$2,reviewed_by_email=$3,review_note=$4,
           reviewed_at=now(),updated_at=now()
         WHERE id=$1 AND status='pending' RETURNING ${REVIEW_COLS}`,
        [id, input.decision, admin.email ?? null, input.note ?? null]);
      if (!r.rows[0]) throw new NotFoundException("Pending capability review not found");
      return r.rows[0];
    });
  }
}
