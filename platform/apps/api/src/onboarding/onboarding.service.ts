import {
  ConflictException, ForbiddenException, HttpException, Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  AccountTypeChoice, AgentConfigDocument, CreateOnboardingBusiness,
  OnboardingStep, PersonalProfile,
  type AuthUser,
} from "@sheszo/contracts";
import { DatabaseService } from "../database/database.service";
import { audit, parseBody, uuidParam, withOrg, withUser } from "../common/tenant";

const PROGRESS_COLS = `id,user_id,organization_id,business_id,status,current_step,account_type,
  data,idempotency_key,created_at,updated_at,completed_at`;
const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "").slice(0, 48) || "business";

/**
 * Real-user onboarding. Server-side creation in ONE transaction:
 * org + business + location + owner membership + preset config (draft,
 * chat-config applied) + widget endpoint + installation. Idempotent:
 * one onboarding business per user; retries/resume return the existing
 * records. The frontend never assigns the owner role — the server does,
 * for the authenticated verified-email creator only.
 */
@Injectable() export class OnboardingService {
  private rate = new Map<string, { n: number; reset: number }>();
  constructor(private db: DatabaseService) {}
  private rateLimit(userId: string) {
    const now = Date.now(); const cur = this.rate.get(userId);
    if (!cur || cur.reset < now) { this.rate.set(userId, { n: 1, reset: now + 3600_000 }); return; }
    if (++cur.n > 20) throw new HttpException("Onboarding rate limit exceeded; try again later", 429);
  }
  private requireVerified(user: AuthUser) {
    if (!user.email || user.emailVerified !== true)
      throw new ForbiddenException("Verify your email before creating or publishing a business");
  }

  async get(user: AuthUser) {
    return withUser(this.db, user, async (c, userId) => {
      const progress = (await c.query(
        `SELECT ${PROGRESS_COLS} FROM onboarding_progress WHERE user_id=$1`, [userId])).rows[0] ?? null;
      const organizations = (await c.query(
        `SELECT o.id,o.name,o.slug,o.vertical,m.role FROM organizations o
         JOIN organization_members m ON m.organization_id=o.id AND m.user_id=$1
         ORDER BY o.created_at`, [userId])).rows;
      return { progress, organizations,
        emailVerified: user.emailVerified === true, email: user.email ?? null };
    });
  }
  async start(user: AuthUser, body: unknown) {
    const key = (body as any)?.idempotencyKey as string | undefined;
    return withUser(this.db, user, async (c, userId) => {
      this.rateLimit(userId);
      const r = await c.query(
        `INSERT INTO onboarding_progress(user_id,idempotency_key) VALUES($1,$2)
         ON CONFLICT (user_id) DO UPDATE SET updated_at=now()
         RETURNING ${PROGRESS_COLS}`, [userId, key ?? null]);
      return r.rows[0];
    });
  }
  async saveStep(user: AuthUser, body: unknown) {
    const input = parseBody(OnboardingStep, body);
    return withUser(this.db, user, async (c, userId) => {
      await c.query(
        `INSERT INTO onboarding_progress(user_id) VALUES($1) ON CONFLICT (user_id) DO NOTHING`,
        [userId]);
      const r = await c.query(
        `UPDATE onboarding_progress SET current_step=GREATEST(current_step,$2),
           data=data || $3::jsonb, updated_at=now()
         WHERE user_id=$1 RETURNING ${PROGRESS_COLS}`,
        [userId, input.step, JSON.stringify({ [`step${input.step}`]: input.data })]);
      return r.rows[0];
    });
  }
  /** Choose/upgrade account type. Personal -> business reopens onboarding
   *  at the business profile step; business -> personal only before a
   *  business exists (never deletes a business). */
  async setAccountType(user: AuthUser, body: unknown) {
    const input = parseBody(AccountTypeChoice, body);
    return withUser(this.db, user, async (c, userId) => {
      await c.query(`INSERT INTO onboarding_progress(user_id) VALUES($1)
        ON CONFLICT (user_id) DO NOTHING`, [userId]);
      const cur = (await c.query(
        `SELECT ${PROGRESS_COLS} FROM onboarding_progress WHERE user_id=$1`, [userId])).rows[0];
      if (input.accountType === "personal" && cur.organization_id)
        throw new ConflictException("This account already has a business; it cannot switch to personal");
      const upgrading = cur.account_type === "personal" && input.accountType === "business";
      const r = await c.query(
        `UPDATE onboarding_progress SET account_type=$2,
           status=CASE WHEN $3 THEN 'in_progress' ELSE status END,
           completed_at=CASE WHEN $3 THEN NULL ELSE completed_at END,
           current_step=CASE WHEN $3 THEN 3
                             WHEN current_step < 3 THEN 3 ELSE current_step END,
           updated_at=now()
         WHERE user_id=$1 RETURNING ${PROGRESS_COLS}`,
        [userId, input.accountType, upgrading]);
      await c.query(`UPDATE users SET account_type=$2 WHERE id=$1`, [userId, input.accountType]);
      return r.rows[0];
    });
  }
  /** Personal path profile: name/avatar/interests. Creates no business. */
  async savePersonalProfile(user: AuthUser, body: unknown) {
    const input = parseBody(PersonalProfile, body);
    return withUser(this.db, user, async (c, userId) => {
      const cur = (await c.query(
        `SELECT account_type FROM onboarding_progress WHERE user_id=$1`, [userId])).rows[0];
      if (cur?.account_type !== "personal")
        throw new ConflictException("Choose a personal account first");
      await c.query(
        `UPDATE users SET display_name=$2, avatar_url=COALESCE($3,avatar_url),
           interests=$4 WHERE id=$1`,
        [userId, input.displayName, input.avatarUrl ?? null, input.interests]);
      const r = await c.query(
        `UPDATE onboarding_progress SET current_step=GREATEST(current_step,4),
           data=data || $2::jsonb, updated_at=now()
         WHERE user_id=$1 RETURNING ${PROGRESS_COLS}`,
        [userId, JSON.stringify({ personalProfile: input })]);
      return r.rows[0];
    });
  }
  async complete(user: AuthUser) {
    return withUser(this.db, user, async (c, userId) => {
      const r = await c.query(
        `UPDATE onboarding_progress SET status='completed',
           current_step=CASE WHEN account_type='personal' THEN 4 ELSE 8 END,
           completed_at=now(),updated_at=now()
         WHERE user_id=$1 RETURNING ${PROGRESS_COLS}`, [userId]);
      if (!r.rows[0]) throw new NotFoundException("Onboarding not started");
      return r.rows[0];
    });
  }

  async createBusiness(user: AuthUser, body: unknown, baseUrl: string) {
    this.requireVerified(user);
    const input = parseBody(CreateOnboardingBusiness, body);
    return withUser(this.db, user, async (c, userId) => {
      this.rateLimit(userId);
      // Resume/idempotency: one onboarding business per user.
      const existing = (await c.query(
        `SELECT ${PROGRESS_COLS} FROM onboarding_progress WHERE user_id=$1`, [userId])).rows[0];
      if (existing?.organization_id) {
        await this.db.setTenant(c, existing.organization_id, userId, true);
        return this.businessBundle(c, existing.organization_id, baseUrl, true);
      }
      const orgId = randomUUID();
      await this.db.setTenant(c, orgId, userId, false);
      const slug = `${slugify(input.profile.businessName)}-${randomBytes(3).toString("hex")}`;
      const org = (await c.query(
        `INSERT INTO organizations(id,name,slug,vertical,timezone,created_by)
         VALUES($1,$2,$3,$4,$5,$6) RETURNING id,name,slug,vertical,timezone`,
        [orgId, input.profile.businessName, slug, input.profile.industry,
         input.profile.timezone, userId])).rows[0];
      // Owner role assigned by the server for the verified creator only.
      await c.query("INSERT INTO organization_members(organization_id,user_id,role) VALUES($1,$2,'owner')",
        [orgId, userId]);
      await this.db.setTenant(c, orgId, userId, true);
      const business = (await c.query(
        `UPDATE businesses SET website=$2,email=$3,phone=$4,description=$5,logo_url=$6,
           brand_color=$7,chat_position=$8,welcome_message=$9,updated_at=now()
         WHERE organization_id=$1 RETURNING id,organization_id,name,vertical,website,email,phone,
           description,logo_url,brand_color,chat_position,welcome_message`,
        [orgId, input.profile.website || null, input.profile.email, input.profile.phone,
         input.profile.description ?? null, input.chatConfig.logoUrl || null,
         input.chatConfig.brandColor, input.chatConfig.position,
         input.chatConfig.welcomeMessage])).rows[0];
      const location = (await c.query(
        `INSERT INTO locations(organization_id,business_id,name,timezone)
         VALUES($1,$2,'Main location',$3) RETURNING id,name,timezone`,
        [orgId, business.id, input.profile.timezone])).rows[0];
      // Preset config as draft with chat configuration applied.
      let document: any;
      if (input.profile.industry !== "other") {
        const preset = (await c.query(
          "SELECT config FROM business_presets WHERE vertical=$1 AND is_active",
          [input.profile.industry])).rows[0];
        if (!preset) throw new ConflictException(`No active preset for ${input.profile.industry}`);
        document = { ...preset.config };
      } else {
        const preset = (await c.query(
          "SELECT config FROM business_presets WHERE vertical='home_services'")).rows[0];
        document = { ...preset.config };
      }
      document.businessName = input.profile.businessName;
      document.agentName = input.chatConfig.displayName;
      document.greeting = { en: input.chatConfig.greetingEn, es: input.chatConfig.greetingEs };
      document.businessHours = ["mon", "tue", "wed", "thu", "fri"].map((day) => ({
        day, open: input.chatConfig.openHour, close: input.chatConfig.closeHour, closed: false,
      })).concat(["sat", "sun"].map((day) => ({
        day, open: input.chatConfig.openHour, close: input.chatConfig.closeHour, closed: true,
      })));
      parseBody(AgentConfigDocument, document);
      const cfg = (await c.query(
        `INSERT INTO agent_configs(organization_id,business_id,location_id,name,preset_vertical,created_by)
         VALUES($1,$2,$3,$4,$5,$6) RETURNING id,name,preset_vertical`,
        [orgId, business.id, location.id, input.chatConfig.displayName,
         input.profile.industry === "other" ? null : input.profile.industry, userId])).rows[0];
      await c.query(
        `INSERT INTO agent_config_versions(organization_id,config_id,version_number,status,config,created_by)
         VALUES($1,$2,1,'draft',$3,$4)`, [orgId, cfg.id, JSON.stringify(document), userId]);
      const publicKey = `shz_pub_${randomBytes(24).toString("hex")}`;
      const endpoint = (await c.query(
        `INSERT INTO channel_endpoints(organization_id,business_id,location_id,agent_config_id,channel,name,public_key_hash)
         VALUES($1,$2,$3,$4,'website_widget','Website chat',$5) RETURNING id,channel,name`,
        [orgId, business.id, location.id, cfg.id,
         createHash("sha256").update(publicKey).digest("hex")])).rows[0];
      const publicId = `shz_${randomBytes(12).toString("hex")}`;
      const installation = (await c.query(
        `INSERT INTO channel_installations(organization_id,channel_endpoint_id,public_id,slug,created_by,is_enabled)
         VALUES($1,$2,$3,$4,$5,false) RETURNING id,public_id,slug,is_enabled`,
        [orgId, endpoint.id, publicId, slug, userId])).rows[0];
      await c.query(
        `INSERT INTO onboarding_progress(user_id,organization_id,business_id,current_step,idempotency_key,data)
         VALUES($1,$2,$3,4,$4,$5)
         ON CONFLICT (user_id) DO UPDATE SET organization_id=EXCLUDED.organization_id,
           business_id=EXCLUDED.business_id,current_step=GREATEST(onboarding_progress.current_step,5),account_type='business',
           idempotency_key=COALESCE(onboarding_progress.idempotency_key,EXCLUDED.idempotency_key),
           data=onboarding_progress.data || EXCLUDED.data,updated_at=now()`,
        [userId, orgId, business.id, input.idempotencyKey,
         JSON.stringify({ step2: input.profile, step3: input.chatConfig })]);
      await audit(c, orgId, userId, "onboarding.business_created", "business", business.id,
        { industry: input.profile.industry });
      const bundle = await this.businessBundle(c, orgId, baseUrl, false);
      return { ...bundle, organization: org, business, location, agentConfig: cfg,
        endpoint, installation: { ...installation,
          embedSnippet: bundle.installation?.embedSnippet, shareableChatUrl: bundle.installation?.shareableChatUrl } };
    });
  }
  private async businessBundle(c: any, orgId: string, baseUrl: string, resumed: boolean) {
    const business = (await c.query(
      "SELECT id,organization_id,name,vertical FROM businesses WHERE organization_id=$1 ORDER BY created_at LIMIT 1",
      [orgId])).rows[0];
    const cfg = (await c.query(
      "SELECT id,name FROM agent_configs WHERE organization_id=$1 ORDER BY created_at LIMIT 1", [orgId])).rows[0];
    const endpoint = (await c.query(
      "SELECT id,channel,name FROM channel_endpoints WHERE organization_id=$1 ORDER BY created_at LIMIT 1", [orgId])).rows[0];
    const inst = endpoint ? (await c.query(
      "SELECT id,public_id,slug,is_enabled FROM channel_installations WHERE channel_endpoint_id=$1",
      [endpoint.id])).rows[0] : null;
    const apiBase = baseUrl.replace(/\/$/, "");
    return { resumed, organizationId: orgId, business, agentConfig: cfg, endpoint,
      installation: inst ? { ...inst,
        embedSnippet: `<script src="${process.env.PUBLIC_WIDGET_URL ?? `${apiBase}/v1/widget.js`}" data-business="${inst.slug ?? inst.public_id}" data-color="#0ea5e9" data-sheszo-install="${inst.public_id}" data-api="${apiBase}/v1" async></script>`,
        shareableChatUrl: `${apiBase}/v1/chat/${inst.public_id}` } : null };
  }
  /** Publish = enable the installation publicly. Verified email required. */
  async publishInstallation(user: AuthUser, orgId: string, endpointId: string) {
    this.requireVerified(user);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const r = await c.query(
        `UPDATE channel_installations SET is_enabled=true,updated_at=now()
         WHERE organization_id=$1 AND channel_endpoint_id=$2
         RETURNING id,public_id,slug,is_enabled`,
        [orgId, uuidParam(endpointId, "endpoint id")]);
      if (!r.rows[0]) throw new NotFoundException("Installation not found");
      await audit(c, orgId, userId, "channel_installation.published", "channel_installation", r.rows[0].id);
      return r.rows[0];
    });
  }
}
