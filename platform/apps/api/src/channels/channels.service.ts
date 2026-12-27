import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import {
  AgentConfigDocument, CreateBooking, CreateChannelEndpoint, InboundMessage,
  ReplyConversation, RescheduleBooking, UpdateConversation, UpdateLead, CreateWorkflow, TriggerWorkflow,
  type AuthUser, type Language,
} from "@sheszo/contracts";
import { DatabaseService } from "../database/database.service";
import { parseBody, uuidParam, visibleLocationIds, withOrg } from "../common/tenant";
import { mergeOverrides } from "../agent-configs/preview";
import { emitInbox } from "./inbox-events";
import { detectLanguage, initialState, runtimeStep, RUNTIME_TEMPLATES, type RuntimeState } from "./runtime";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const ENDPOINT_COLS = "id,organization_id,business_id,location_id,agent_config_id,channel,name,external_ref,is_active,created_at,updated_at,(public_key_hash IS NOT NULL) AS has_public_key";
const CONV_COLS = "id,organization_id,business_id,location_id,agent_config_id,channel_endpoint_id,channel,external_id,customer_name,customer_contact,language,status,assigned_user_id,state,last_message_at,created_at,updated_at";
const LEAD_COLS = "id,organization_id,business_id,location_id,conversation_id,name,contact,service_id,status,answers,language,created_at,updated_at";
const BOOKING_COLS = "id,organization_id,business_id,location_id,conversation_id,lead_id,service_id,customer_name,customer_contact,starts_at,ends_at,status,calendar_execution_id,resource_label,notes,created_at,updated_at";

@Injectable() export class ChannelsService {
  private rate = new Map<string, { n: number; reset: number }>();
  constructor(private db: DatabaseService) {}

  private rateLimit(key: string, limit = 60) {
    const now = Date.now();
    const cur = this.rate.get(key);
    if (!cur || cur.reset < now) { this.rate.set(key, { n: 1, reset: now + 60_000 }); return; }
    if (++cur.n > limit) throw new HttpException("Rate limit exceeded", 429);
  }
  private async audit(c: PoolClient, orgId: string, userId: string | null, action: string, type: string, id: string, meta: object = {}) {
    await c.query("INSERT INTO audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)",
      [orgId, userId, action, type, id, JSON.stringify(meta)]);
  }
  private async usage(c: PoolClient, orgId: string, event: string, meta: object = {}) {
    await c.query("INSERT INTO usage_ledger(organization_id,event_type,units,metadata) VALUES($1,$2,1,$3)", [orgId, event, JSON.stringify(meta)]);
  }
  private async businessId(c: PoolClient, orgId: string): Promise<string> {
    const r = await c.query("SELECT id FROM businesses WHERE organization_id=$1 ORDER BY created_at LIMIT 1", [orgId]);
    if (!r.rows[0]) throw new BadRequestException("Organization has no business");
    return r.rows[0].id;
  }
  /** Published effective config document for a config id (override merges base). */
  private async publishedDoc(c: PoolClient, configId: string | null): Promise<{ doc: AgentConfigDocument; configId: string } | null> {
    if (!configId) return null;
    const cfg = (await c.query("SELECT id,kind,base_config_id FROM agent_configs WHERE id=$1", [configId])).rows[0];
    if (!cfg) return null;
    const ver = async (id: string) => (await c.query(
      "SELECT config FROM agent_config_versions WHERE config_id=$1 AND status='published'", [id])).rows[0]?.config;
    const own = await ver(cfg.id);
    if (!own) return null;
    if (cfg.kind === "override" && cfg.base_config_id) {
      const base = await ver(cfg.base_config_id);
      if (!base) return null;
      return { doc: AgentConfigDocument.parse(mergeOverrides(AgentConfigDocument.parse(base), own)), configId: cfg.id };
    }
    return { doc: AgentConfigDocument.parse(own), configId: cfg.id };
  }

  // ---- channel endpoints ----
  async createEndpoint(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(CreateChannelEndpoint, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const businessId = await this.businessId(c, orgId);
      const publicKey = input.channel === "website_widget" ? `shz_pub_${randomBytes(24).toString("hex")}` : null;
      const webhookSecret = input.channel !== "website_widget" ? `shz_wh_${randomBytes(24).toString("hex")}` : null;
      const r = await c.query(
        `INSERT INTO channel_endpoints(organization_id,business_id,location_id,agent_config_id,channel,name,external_ref,public_key_hash,webhook_secret_hash)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${ENDPOINT_COLS}`,
        [orgId, businessId, input.locationId, input.agentConfigId, input.channel, input.name,
         input.externalRef ?? null, publicKey ? sha256(publicKey) : null, webhookSecret ? sha256(webhookSecret) : null]);
      await this.audit(c, orgId, userId, "channel_endpoint.created", "channel_endpoint", r.rows[0].id, { channel: input.channel });
      // Secrets returned exactly once; only hashes are stored.
      return { ...r.rows[0], publicKey, webhookSecret };
    });
  }
  async listEndpoints(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "staff", async (c) =>
      (await c.query(`SELECT ${ENDPOINT_COLS} FROM channel_endpoints WHERE organization_id=$1 ORDER BY created_at`, [orgId])).rows);
  }

  // ---- inbound handling (gateway + runtime) ----
  private async handleInbound(c: PoolClient, endpoint: any, input: InboundMessage) {
    const orgId = endpoint.organization_id as string;
    const externalId = input.conversationExternalId ?? input.externalId ?? null;
    let conv = externalId ? (await c.query(
      `SELECT ${CONV_COLS} FROM conversations WHERE channel_endpoint_id=$1 AND external_id=$2`, [endpoint.id, externalId])).rows[0] : null;
    const isFirst = !conv;
    const language: Language = input.language ?? detectLanguage(input.text, (conv?.language as Language) ?? "en");
    if (!conv) {
      conv = (await c.query(
        `INSERT INTO conversations(organization_id,business_id,location_id,agent_config_id,channel_endpoint_id,channel,external_id,customer_name,customer_contact,language,state)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING ${CONV_COLS}`,
        [orgId, endpoint.business_id, endpoint.location_id, endpoint.agent_config_id, endpoint.id, endpoint.channel,
         externalId, input.customerName ?? null, input.customerContact ?? null, language, JSON.stringify(initialState())])).rows[0];
    }
    await c.query("INSERT INTO messages(organization_id,conversation_id,direction,sender,body,language) VALUES($1,$2,'inbound','customer',$3,$4)",
      [orgId, conv.id, input.text, language]);
    await this.usage(c, orgId, "message.inbound", { channel: endpoint.channel, conversationId: conv.id });

    const published = await this.publishedDoc(c, endpoint.agent_config_id);
    let reply: string; let escalated = false; let booking: any = null; let lead: any = null;
    if (!published) {
      reply = language === "es"
        ? "Gracias por su mensaje. Un miembro del equipo le responderá pronto."
        : "Thank you for your message. A team member will reply shortly.";
      escalated = true;
      await c.query("INSERT INTO escalations(organization_id,conversation_id,trigger,summary) VALUES($1,$2,'low_confidence',$3)",
        [orgId, conv.id, "No published agent config on channel endpoint"]);
    } else {
      const state = (conv.state ?? initialState()) as RuntimeState;
      const outcome = runtimeStep(published.doc, state, input.text, language, isFirst);
      reply = outcome.reply;
      if (outcome.escalate) {
        escalated = true;
        await c.query("INSERT INTO escalations(organization_id,conversation_id,trigger,summary) VALUES($1,$2,$3,$4)",
          [orgId, conv.id, outcome.escalate, input.text.slice(0, 500)]);
      }
      if (outcome.leadReady && !outcome.state.leadCreated) {
        lead = (await c.query(
          `INSERT INTO leads(organization_id,business_id,location_id,conversation_id,name,contact,service_id,status,answers,language)
           VALUES($1,$2,$3,$4,$5,$6,$7,'qualified',$8,$9) RETURNING ${LEAD_COLS}`,
          [orgId, conv.business_id, conv.location_id, conv.id, input.customerName ?? conv.customer_name,
           input.customerContact ?? conv.customer_contact, outcome.state.serviceId ?? null,
           JSON.stringify(outcome.state.answers), language])).rows[0];
        outcome.state.leadCreated = true;
        await this.usage(c, orgId, "lead.qualified", { leadId: lead.id });
      }
      if (outcome.bookingAt) {
        const svc = published.doc.services.find((s) => s.id === outcome.state.serviceId);
        const duration = svc?.durationMinutes ?? 60;
        const conflict = await this.bookingConflict(c, orgId, conv.location_id, outcome.bookingAt, duration, published.doc, conv.location_id);
        if (conflict) {
          reply = RUNTIME_TEMPLATES.unavailable[language];
          outcome.state.stage = "booking_time";
        } else {
          const existingLead = lead ?? (await c.query(
            `SELECT ${LEAD_COLS} FROM leads WHERE conversation_id=$1 ORDER BY created_at DESC LIMIT 1`, [conv.id])).rows[0];
          booking = (await c.query(
            `INSERT INTO bookings(organization_id,business_id,location_id,conversation_id,lead_id,service_id,customer_name,customer_contact,starts_at,ends_at,status)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending_calendar') RETURNING ${BOOKING_COLS}`,
            [orgId, conv.business_id, conv.location_id, conv.id, existingLead?.id ?? null, outcome.state.serviceId ?? null,
             input.customerName ?? conv.customer_name, input.customerContact ?? conv.customer_contact,
             outcome.bookingAt.toISOString(), new Date(outcome.bookingAt.getTime() + duration * 60000).toISOString()])).rows[0];
          if (existingLead) await c.query("UPDATE leads SET status='booked',updated_at=now() WHERE id=$1", [existingLead.id]);
          await this.usage(c, orgId, "booking.requested", { bookingId: booking.id });
          await this.audit(c, orgId, null, "booking.created", "booking", booking.id, { via: endpoint.channel });
        }
      }
      await c.query("UPDATE conversations SET state=$2,language=$3,last_message_at=now(),updated_at=now(),status=$4 WHERE id=$1",
        [conv.id, JSON.stringify(outcome.state), language, escalated ? "escalated" : conv.status === "escalated" ? "escalated" : "open"]);
    }
    if (escalated && !published)
      await c.query("UPDATE conversations SET status='escalated',last_message_at=now(),updated_at=now() WHERE id=$1", [conv.id]);
    await c.query("INSERT INTO messages(organization_id,conversation_id,direction,sender,body,language) VALUES($1,$2,'outbound','agent',$3,$4)",
      [orgId, conv.id, reply, language]);
    await this.usage(c, orgId, "message.outbound", { channel: endpoint.channel, conversationId: conv.id });
    const fresh = (await c.query(`SELECT ${CONV_COLS} FROM conversations WHERE id=$1`, [conv.id])).rows[0];
    emitInbox(orgId, { type: "message", conversationId: conv.id, escalated });
    return { conversation: fresh, reply, language, escalated, lead, booking };
  }

  private async bookingConflict(c: PoolClient, orgId: string, locationId: string | null, startsAt: Date, duration: number,
    doc?: AgentConfigDocument, _loc?: string | null): Promise<boolean> {
    const endsAt = new Date(startsAt.getTime() + duration * 60000);
    const overlap = await c.query(
      `SELECT 1 FROM bookings WHERE organization_id=$1 AND status NOT IN ('cancelled','no_show')
         AND ($2::uuid IS NULL OR location_id=$2 OR location_id IS NULL)
         AND starts_at < $4 AND ends_at > $3 LIMIT 1`,
      [orgId, locationId, startsAt.toISOString(), endsAt.toISOString()]);
    if (overlap.rows[0]) return true;
    if (doc && doc.businessHours.length) {
      const tz = (await c.query("SELECT timezone FROM locations WHERE id=$1", [locationId])).rows[0]?.timezone ?? "America/New_York";
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(startsAt);
      const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
      const day = get("weekday").slice(0, 3).toLowerCase();
      const hhmm = `${get("hour").padStart(2, "0")}:${get("minute").padStart(2, "0")}`;
      const hours = doc.businessHours.find((h) => h.day === day);
      if (!hours || hours.closed || hhmm < hours.open || hhmm >= hours.close) return true;
    }
    return false;
  }

  /** Public website-widget message: hashed key auth, rate limited. */
  async widgetMessage(publicKey: string, body: unknown) {
    this.rateLimit(`widget:${sha256(publicKey).slice(0, 16)}`);
    const input = parseBody(InboundMessage, body);
    return this.db.tx(async (c) => {
      await c.query("SELECT set_config('app.channel_key_hash',$1,true)", [sha256(publicKey)]);
      const endpoint = (await c.query(`SELECT ${ENDPOINT_COLS},organization_id FROM channel_endpoints WHERE public_key_hash=$1 AND is_active`, [sha256(publicKey)])).rows[0];
      if (!endpoint) throw new UnauthorizedException("Invalid widget key");
      await this.db.setTenant(c, endpoint.organization_id, endpoint.organization_id, true);
      return this.handleInbound(c, endpoint, input);
    });
  }
  /** Provider webhook (SMS/WhatsApp/social/email): per-endpoint secret. */
  async webhookMessage(endpointId: string, secret: string | undefined, body: unknown) {
    if (!secret) throw new UnauthorizedException("Missing webhook secret");
    this.rateLimit(`webhook:${endpointId}`);
    const input = parseBody(InboundMessage, body);
    return this.db.tx(async (c) => {
      await c.query("SELECT set_config('app.webhook_secret_hash',$1,true)", [sha256(secret)]);
      const endpoint = (await c.query(`SELECT ${ENDPOINT_COLS} FROM channel_endpoints WHERE id=$1 AND webhook_secret_hash=$2 AND is_active`,
        [uuidParam(endpointId, "endpoint id"), sha256(secret)])).rows[0];
      if (!endpoint) throw new UnauthorizedException("Invalid webhook secret");
      await this.db.setTenant(c, endpoint.organization_id, endpoint.organization_id, true);
      return this.handleInbound(c, endpoint, input);
    });
  }
  /** Authenticated simulate/inbound for testing channels before provider wiring. */
  async simulate(user: AuthUser, orgId: string, endpointId: string, body: unknown) {
    const input = parseBody(InboundMessage, body);
    return withOrg(this.db, user, orgId, "staff", async (c) => {
      const endpoint = (await c.query(`SELECT ${ENDPOINT_COLS} FROM channel_endpoints WHERE organization_id=$1 AND id=$2`,
        [orgId, uuidParam(endpointId, "endpoint id")])).rows[0];
      if (!endpoint) throw new NotFoundException("Channel endpoint not found");
      return this.handleInbound(c, endpoint, input);
    });
  }

  // ---- unified inbox ----
  private async locationFilter(c: PoolClient, orgId: string, userId: string, role: any) {
    const visible = await visibleLocationIds(c, orgId, userId, role);
    return visible === null ? { sql: "", params: [] as unknown[] }
      : { sql: " AND (location_id IS NULL OR location_id = ANY($2::uuid[]))", params: [visible] };
  }
  async listConversations(user: AuthUser, orgId: string, status?: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const f = await this.locationFilter(c, orgId, userId, role);
      const params: unknown[] = [orgId, ...f.params];
      let sql = `SELECT ${CONV_COLS} FROM conversations WHERE organization_id=$1${f.sql.replace("$2", `$${params.length}`)}`;
      if (status) { params.push(status); sql += ` AND status=$${params.length}`; }
      return (await c.query(`${sql} ORDER BY last_message_at DESC LIMIT 200`, params)).rows;
    });
  }
  async getConversation(user: AuthUser, orgId: string, id: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const conv = (await c.query(`SELECT ${CONV_COLS} FROM conversations WHERE organization_id=$1 AND id=$2`, [orgId, uuidParam(id, "conversation id")])).rows[0];
      if (!conv) throw new NotFoundException("Conversation not found");
      const visible = await visibleLocationIds(c, orgId, userId, role);
      if (visible !== null && conv.location_id && !visible.includes(conv.location_id)) throw new NotFoundException("Conversation not found");
      const messages = (await c.query("SELECT id,direction,sender,body,language,created_at FROM messages WHERE conversation_id=$1 ORDER BY created_at", [conv.id])).rows;
      const escalations = (await c.query("SELECT id,trigger,summary,status,created_at FROM escalations WHERE conversation_id=$1 ORDER BY created_at DESC", [conv.id])).rows;
      return { ...conv, messages, escalations };
    });
  }
  async reply(user: AuthUser, orgId: string, id: string, body: unknown) {
    const input = parseBody(ReplyConversation, body);
    return withOrg(this.db, user, orgId, "staff", async (c, userId) => {
      const conv = (await c.query(`SELECT ${CONV_COLS} FROM conversations WHERE organization_id=$1 AND id=$2`, [orgId, uuidParam(id, "conversation id")])).rows[0];
      if (!conv) throw new NotFoundException("Conversation not found");
      const msg = (await c.query(
        "INSERT INTO messages(organization_id,conversation_id,direction,sender,body,language) VALUES($1,$2,'outbound','human',$3,$4) RETURNING id,direction,sender,body,language,created_at",
        [orgId, conv.id, input.text, conv.language])).rows[0];
      await c.query("UPDATE conversations SET last_message_at=now(),updated_at=now() WHERE id=$1", [conv.id]);
      await this.audit(c, orgId, userId, "conversation.replied", "conversation", conv.id);
      emitInbox(orgId, { type: "reply", conversationId: conv.id });
      return msg;
    });
  }
  async updateConversation(user: AuthUser, orgId: string, id: string, body: unknown) {
    const input = parseBody(UpdateConversation, body);
    return withOrg(this.db, user, orgId, "staff", async (c, userId) => {
      const r = await c.query(
        `UPDATE conversations SET status=COALESCE($3,status), assigned_user_id=CASE WHEN $4 THEN $5 ELSE assigned_user_id END, updated_at=now()
         WHERE organization_id=$1 AND id=$2 RETURNING ${CONV_COLS}`,
        [orgId, uuidParam(id, "conversation id"), input.status ?? null, "assignedUserId" in input, input.assignedUserId ?? null]);
      if (!r.rows[0]) throw new NotFoundException("Conversation not found");
      await this.audit(c, orgId, userId, "conversation.updated", "conversation", id, input as object);
      return r.rows[0];
    });
  }

  // ---- leads & bookings ----
  async listLeads(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const f = await this.locationFilter(c, orgId, userId, role);
      return (await c.query(`SELECT ${LEAD_COLS} FROM leads WHERE organization_id=$1${f.sql} ORDER BY created_at DESC LIMIT 200`, [orgId, ...f.params])).rows;
    });
  }
  async updateLead(user: AuthUser, orgId: string, id: string, body: unknown) {
    const input = parseBody(UpdateLead, body);
    return withOrg(this.db, user, orgId, "staff", async (c, userId) => {
      const r = await c.query(
        `UPDATE leads SET status=COALESCE($3,status),name=COALESCE($4,name),contact=COALESCE($5,contact),updated_at=now()
         WHERE organization_id=$1 AND id=$2 RETURNING ${LEAD_COLS}`,
        [orgId, uuidParam(id, "lead id"), input.status ?? null, input.name ?? null, input.contact ?? null]);
      if (!r.rows[0]) throw new NotFoundException("Lead not found");
      await this.audit(c, orgId, userId, "lead.updated", "lead", id, input as object);
      return r.rows[0];
    });
  }
  async listBookings(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const f = await this.locationFilter(c, orgId, userId, role);
      return (await c.query(`SELECT ${BOOKING_COLS} FROM bookings WHERE organization_id=$1${f.sql} ORDER BY starts_at LIMIT 200`, [orgId, ...f.params])).rows;
    });
  }
  async createBooking(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(CreateBooking, body);
    return withOrg(this.db, user, orgId, "staff", async (c, userId) => {
      if (input.idempotencyKey) {
        const existing = (await c.query(`SELECT ${BOOKING_COLS} FROM bookings WHERE organization_id=$1 AND idempotency_key=$2`, [orgId, input.idempotencyKey])).rows[0];
        if (existing) return { ...existing, idempotentReplay: true };
      }
      const published = input.agentConfigId ? await this.publishedDoc(c, input.agentConfigId) : null;
      const svc = published?.doc.services.find((s) => s.id === input.serviceId);
      const duration = svc?.durationMinutes ?? input.durationMinutes;
      const startsAt = new Date(input.startsAt);
      if (await this.bookingConflict(c, orgId, input.locationId, startsAt, duration, published?.doc))
        throw new ConflictException("Requested time is unavailable (overlap or outside business hours)");
      const businessId = await this.businessId(c, orgId);
      // Calendar connector: booking stays pending_calendar until a granted
      // google_calendar.create_event execution succeeds (Phase 3 engine).
      const grant = (await c.query(
        `SELECT 1 FROM connection_grants g JOIN connections cn ON cn.id=g.connection_id AND cn.status='connected'
         WHERE g.organization_id=$1 AND g.tool_name='google_calendar.create_event' AND g.is_enabled LIMIT 1`, [orgId])).rows[0];
      const r = await c.query(
        `INSERT INTO bookings(organization_id,business_id,location_id,conversation_id,lead_id,service_id,customer_name,customer_contact,starts_at,ends_at,status,resource_label,notes,idempotency_key)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending_calendar',$11,$12,$13) RETURNING ${BOOKING_COLS}`,
        [orgId, businessId, input.locationId, input.conversationId, input.leadId, input.serviceId ?? null,
         input.customerName ?? null, input.customerContact ?? null, startsAt.toISOString(),
         new Date(startsAt.getTime() + duration * 60000).toISOString(), input.resourceLabel ?? null, input.notes ?? null, input.idempotencyKey ?? null]);
      await this.audit(c, orgId, userId, "booking.created", "booking", r.rows[0].id, { calendarGrant: !!grant });
      await this.usage(c, orgId, "booking.requested", { bookingId: r.rows[0].id });
      return { ...r.rows[0], calendarGrantAvailable: !!grant };
    });
  }
  async cancelBooking(user: AuthUser, orgId: string, id: string) {
    return withOrg(this.db, user, orgId, "staff", async (c, userId) => {
      const r = await c.query(
        `UPDATE bookings SET status='cancelled',updated_at=now() WHERE organization_id=$1 AND id=$2 AND status<>'cancelled' RETURNING ${BOOKING_COLS}`,
        [orgId, uuidParam(id, "booking id")]);
      if (!r.rows[0]) throw new NotFoundException("Booking not found or already cancelled");
      await this.audit(c, orgId, userId, "booking.cancelled", "booking", id);
      return r.rows[0];
    });
  }
  async rescheduleBooking(user: AuthUser, orgId: string, id: string, body: unknown) {
    const input = parseBody(RescheduleBooking, body);
    return withOrg(this.db, user, orgId, "staff", async (c, userId) => {
      const booking = (await c.query(`SELECT ${BOOKING_COLS} FROM bookings WHERE organization_id=$1 AND id=$2`, [orgId, uuidParam(id, "booking id")])).rows[0];
      if (!booking) throw new NotFoundException("Booking not found");
      if (booking.status === "cancelled") throw new ConflictException("Cancelled bookings cannot be rescheduled");
      const duration = input.durationMinutes ?? Math.round((new Date(booking.ends_at).getTime() - new Date(booking.starts_at).getTime()) / 60000);
      const startsAt = new Date(input.startsAt);
      // Exclude self from overlap by temporarily checking others only.
      const overlap = await c.query(
        `SELECT 1 FROM bookings WHERE organization_id=$1 AND id<>$2 AND status NOT IN ('cancelled','no_show')
           AND starts_at < $4 AND ends_at > $3 LIMIT 1`,
        [orgId, id, startsAt.toISOString(), new Date(startsAt.getTime() + duration * 60000).toISOString()]);
      if (overlap.rows[0]) throw new ConflictException("Requested time is unavailable");
      const r = await c.query(
        `UPDATE bookings SET starts_at=$3, ends_at=$4, status='pending_calendar', calendar_execution_id=NULL, updated_at=now()
         WHERE organization_id=$1 AND id=$2 RETURNING ${BOOKING_COLS}`,
        [orgId, id, startsAt.toISOString(), new Date(startsAt.getTime() + duration * 60000).toISOString()]);
      await this.audit(c, orgId, userId, "booking.rescheduled", "booking", id, { startsAt: input.startsAt });
      return r.rows[0];
    });
  }

  /** Real metrics from tenant data — no hardcoded demo numbers. */
  async analytics(user: AuthUser, orgId: string, days = 30) {
    return withOrg(this.db, user, orgId, "read_only", async (c) => {
      const since = new Date(Date.now() - Math.min(Math.max(days, 1), 365) * 86400000).toISOString();
      const q = async (sql: string) => (await c.query(sql, [orgId, since])).rows[0];
      const conv = await q("SELECT count(*)::int inquiries FROM conversations WHERE organization_id=$1 AND created_at>=$2");
      const leads = await q("SELECT count(*) FILTER (WHERE status IN ('qualified','booked','converted'))::int qualified, count(*)::int total FROM leads WHERE organization_id=$1 AND created_at>=$2");
      const bookings = await q("SELECT count(*) FILTER (WHERE status='confirmed')::int confirmed, count(*) FILTER (WHERE status='pending_calendar')::int pending_calendar, count(*)::int total FROM bookings WHERE organization_id=$1 AND created_at>=$2");
      const esc = await q("SELECT count(*)::int escalations FROM escalations WHERE organization_id=$1 AND created_at>=$2");
      const follow = await q("SELECT count(*)::int follow_ups FROM workflow_runs WHERE organization_id=$1 AND created_at>=$2 AND status='succeeded'");
      const resp = await q(`SELECT COALESCE(AVG(EXTRACT(EPOCH FROM (o.created_at - i.created_at))),0)::float AS avg_first_response_seconds
        FROM messages i JOIN LATERAL (SELECT created_at FROM messages WHERE conversation_id=i.conversation_id
          AND direction='outbound' AND created_at>=i.created_at ORDER BY created_at LIMIT 1) o ON true
        WHERE i.organization_id=$1 AND i.direction='inbound' AND i.created_at>=$2`);
      return { days, inquiries: conv.inquiries, qualifiedLeads: leads.qualified, totalLeads: leads.total,
        confirmedBookings: bookings.confirmed, pendingCalendarBookings: bookings.pending_calendar,
        totalBookings: bookings.total, escalations: esc.escalations, followUpsSent: follow.follow_ups,
        avgFirstResponseSeconds: Math.round(resp.avg_first_response_seconds) };
    });
  }

  // ---- workflows (trigger/condition/delay/action; BullMQ/Cloud Tasks transport) ----
  async createWorkflow(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(CreateWorkflow, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const businessId = await this.businessId(c, orgId);
      const r = await c.query(
        `INSERT INTO workflows(organization_id,business_id,location_id,name,trigger,conditions,delay_minutes,action,action_config,is_active)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [orgId, businessId, input.locationId, input.name, input.trigger, JSON.stringify(input.conditions),
         input.delayMinutes, input.action, JSON.stringify(input.actionConfig), input.isActive]);
      await this.audit(c, orgId, userId, "workflow.created", "workflow", r.rows[0].id, { trigger: input.trigger });
      return r.rows[0];
    });
  }
  async listWorkflows(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c) =>
      (await c.query("SELECT * FROM workflows WHERE organization_id=$1 ORDER BY created_at DESC", [orgId])).rows);
  }
  async triggerWorkflow(user: AuthUser, orgId: string, workflowId: string, body: unknown) {
    const input = parseBody(TriggerWorkflow, body ?? {});
    return withOrg(this.db, user, orgId, "staff", async (c, userId) => {
      const wf = (await c.query("SELECT * FROM workflows WHERE organization_id=$1 AND id=$2 AND is_active", [orgId, uuidParam(workflowId, "workflow id")])).rows[0];
      if (!wf) throw new NotFoundException("Active workflow not found");
      if (input.idempotencyKey) {
        const existing = (await c.query("SELECT * FROM workflow_runs WHERE organization_id=$1 AND idempotency_key=$2", [orgId, input.idempotencyKey])).rows[0];
        if (existing) return { ...existing, idempotentReplay: true };
      }
      const runAt = new Date(Date.now() + wf.delay_minutes * 60000).toISOString();
      const r = await c.query(
        `INSERT INTO workflow_runs(organization_id,workflow_id,conversation_id,booking_id,lead_id,run_at,input,idempotency_key)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [orgId, wf.id, input.conversationId, input.bookingId, input.leadId, runAt, JSON.stringify(input), input.idempotencyKey ?? null]);
      await this.audit(c, orgId, userId, "workflow.triggered", "workflow", wf.id, { runId: r.rows[0].id });
      return r.rows[0];
    });
  }
  async listWorkflowRuns(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c) =>
      (await c.query("SELECT * FROM workflow_runs WHERE organization_id=$1 ORDER BY created_at DESC LIMIT 200", [orgId])).rows);
  }
  async cancelWorkflowRun(user: AuthUser, orgId: string, runId: string) {
    return withOrg(this.db, user, orgId, "staff", async (c, userId) => {
      const r = await c.query(
        "UPDATE workflow_runs SET status='cancelled',finished_at=now() WHERE organization_id=$1 AND id=$2 AND status='pending' RETURNING *",
        [orgId, uuidParam(runId, "run id")]);
      if (!r.rows[0]) throw new NotFoundException("Pending workflow run not found");
      await this.audit(c, orgId, userId, "workflow_run.cancelled", "workflow_run", runId);
      return r.rows[0];
    });
  }
  /** Execute due runs for one org. Transport-agnostic: called by BullMQ
   *  worker (REDIS_URL/Memorystore), Cloud Tasks/Scheduler function, or API. */
  async processDueWorkflowRuns(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "staff", async (c) => {
      const due = (await c.query(
        `SELECT r.*, w.action, w.action_config, w.name AS workflow_name FROM workflow_runs r
         JOIN workflows w ON w.id=r.workflow_id
         WHERE r.organization_id=$1 AND r.status='pending' AND r.run_at<=now()
         ORDER BY r.run_at LIMIT 50 FOR UPDATE OF r SKIP LOCKED`, [orgId])).rows;
      const results: any[] = [];
      for (const run of due) {
        try {
          let output: Record<string, unknown> = {};
          if (run.action === "send_message") {
            if (!run.conversation_id) throw new Error("send_message workflow run has no conversation");
            const conv = (await c.query("SELECT language FROM conversations WHERE id=$1", [run.conversation_id])).rows[0];
            const text = conv?.language === "es" ? run.action_config.messageEs : run.action_config.messageEn;
            if (!text) throw new Error("Workflow has no message configured for conversation language");
            await c.query("INSERT INTO messages(organization_id,conversation_id,direction,sender,body,language) VALUES($1,$2,'outbound','agent',$3,$4)",
              [orgId, run.conversation_id, text, conv.language]);
            output = { messageSent: true, channelNote: "Recorded in inbox; provider delivery requires channel connector" };
          } else if (run.action === "escalate") {
            if (!run.conversation_id) throw new Error("escalate workflow run has no conversation");
            await c.query("INSERT INTO escalations(organization_id,conversation_id,trigger,summary) VALUES($1,$2,'workflow',$3)",
              [orgId, run.conversation_id, `Workflow ${run.workflow_name}`]);
            await c.query("UPDATE conversations SET status='escalated' WHERE id=$1", [run.conversation_id]);
            output = { escalated: true };
          } else output = { taskCreated: true };
          const done = (await c.query(
            "UPDATE workflow_runs SET status='succeeded',attempts=attempts+1,started_at=now(),finished_at=now(),output=$2 WHERE id=$1 RETURNING *",
            [run.id, JSON.stringify(output)])).rows[0];
          await this.usage(c, orgId, "workflow.run_succeeded", { runId: run.id });
          results.push(done);
        } catch (e: any) {
          const retry = run.attempts + 1 < run.max_attempts;
          const failed = (await c.query(
            `UPDATE workflow_runs SET status=$2,attempts=attempts+1,started_at=now(),
               finished_at=CASE WHEN $2='failed' THEN now() ELSE NULL END,
               run_at=CASE WHEN $2='pending' THEN now() + interval '5 minutes' ELSE run_at END, error=$3
             WHERE id=$1 RETURNING *`,
            [run.id, retry ? "pending" : "failed", String(e?.message ?? e).slice(0, 500)])).rows[0];
          results.push(failed);
        }
      }
      return results;
    });
  }

  /** Public widget branding/config from published agent config. */
  async widgetConfig(publicKey: string) {
    return this.db.tx(async (c) => {
      await c.query("SELECT set_config('app.channel_key_hash',$1,true)", [sha256(publicKey)]);
      const endpoint = (await c.query(`SELECT ${ENDPOINT_COLS} FROM channel_endpoints WHERE public_key_hash=$1 AND is_active`, [sha256(publicKey)])).rows[0];
      if (!endpoint) throw new UnauthorizedException("Invalid widget key");
      await this.db.setTenant(c, endpoint.organization_id, endpoint.organization_id, true);
      const published = await this.publishedDoc(c, endpoint.agent_config_id);
      return {
        businessName: published?.doc.businessName ?? endpoint.name,
        agentName: published?.doc.agentName ?? "Assistant",
        greeting: published?.doc.greeting ?? null,
        languages: published?.doc.languages ?? ["en"],
        theme: { primary: "#0ea5e9", mode: "auto" },
      };
    });
  }
}
