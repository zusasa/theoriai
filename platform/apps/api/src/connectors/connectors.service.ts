import {
  BadRequestException, ConflictException, ForbiddenException, HttpException,
  Injectable, NotFoundException, ServiceUnavailableException,
} from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import {
  CreateConnection, CreateConnectionGrant, DecideApproval, ExecuteTool,
  PERMISSION_RANK, StartOAuth, TOOL_INPUT_SCHEMAS, UpdateConnection,
  UpdateConnectionGrant,
  type AuthUser, type PermissionLevel, type Role,
} from "@sheszo/contracts";
import { DatabaseService } from "../database/database.service";
import { loadConfig } from "../config/env";
import {
  audit, parseBody, uuidParam, visibleLocationIds, withOrg, withUser,
} from "../common/tenant";
import { CredentialVault, type CredentialEnvelope } from "./vault";
import { GoogleAdapter, GOOGLE_DEFAULT_SCOPES, type AdapterResult } from "./google-adapter";
import { googleRegistry } from "./connector";
import { TwilioAdapter, type TwilioCredentials } from "./twilio-adapter";

// Credential envelope columns are deliberately never selected into API rows.
const CONNECTION_COLS = `id,organization_id,provider,account_label,external_account_id,status,scopes,
  (credential_ciphertext IS NOT NULL) AS has_credentials, credential_key_version,last_error,created_at,updated_at`;
const GRANT_COLS = "id,organization_id,connection_id,agent_config_id,location_id,tool_name,permission_level,approval_policy,is_enabled,created_at,updated_at";
const EXECUTION_COLS = `id,organization_id,connection_id,grant_id,agent_config_id,location_id,tool_name,
  permission_level,status,idempotency_key,input,output,error_code,error_message,provider_request_id,
  actor_type,actor_user_id,reason,requested_at,decided_at,executed_at,completed_at,created_at,updated_at`;
const APPROVAL_COLS = "id,organization_id,execution_request_id,status,requested_by,decided_by,decision_note,expires_at,decided_at,created_at";

/**
 * Permission & Execution Engine. The agent (or a staff user acting for it)
 * requests an action; this service validates input, checks the grant +
 * permission level + approval policy, vaults/retrieves credentials, runs
 * the typed adapter outside the DB transaction, and records execution +
 * approval + usage + audit. Idempotency keys make replays return the
 * original execution instead of re-running the provider call.
 */
@Injectable() export class ConnectorsService {
  private readonly vault = new CredentialVault();
  private readonly adapter = new GoogleAdapter();
  private readonly twilio = new TwilioAdapter();
  private readonly config = loadConfig();
  constructor(private db: DatabaseService) {}

  // ---- catalog ----
  async listIntegrationCatalog(user: AuthUser) {
    return withUser(this.db, user, async (c) =>
      (await c.query("SELECT provider,display_name,category,status FROM integration_catalog ORDER BY category,display_name")).rows);
  }
  async listCatalog(user: AuthUser) {
    return withUser(this.db, user, async (c) =>
      (await c.query(`SELECT name,provider,display_name,description,permission_level,approval_default,
        input_schema,output_schema,version FROM connector_tools WHERE is_active ORDER BY name`)).rows);
  }

  /** Only tools granted (enabled) for this org, optionally scoped to an agent config / location. */
  async listGrantedTools(user: AuthUser, orgId: string, agentConfigId?: string, locationId?: string) {
    const cfgId = agentConfigId ? uuidParam(agentConfigId, "agent config id") : null;
    const locId = locationId ? uuidParam(locationId, "location id") : null;
    return withOrg(this.db, user, orgId, "read_only", async (c) => {
      const r = await c.query(
        `SELECT t.name,t.provider,t.display_name,t.description,t.permission_level,t.approval_default,
                t.input_schema,t.output_schema,t.version,
                g.id AS grant_id,g.connection_id,g.agent_config_id,g.location_id,
                g.permission_level AS grant_permission_level,g.approval_policy
         FROM connection_grants g JOIN connector_tools t ON t.name=g.tool_name AND t.is_active
         JOIN connections cn ON cn.id=g.connection_id AND cn.status='connected'
         WHERE g.organization_id=$1 AND g.is_enabled
           AND (g.agent_config_id IS NULL OR g.agent_config_id=$2)
           AND (g.location_id IS NULL OR g.location_id=$3)
         ORDER BY t.name`, [orgId, cfgId, locId]);
      return r.rows;
    });
  }

  // ---- connections ----
  async createConnection(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(CreateConnection, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const id = randomUUID();
      let envelope: CredentialEnvelope | null = null;
      if (input.refreshToken) envelope = this.vault.encrypt(input.refreshToken, orgId, id);
      const row = (await c.query(
        `INSERT INTO connections(id,organization_id,provider,account_label,status,scopes,
           credential_ciphertext,credential_iv,credential_tag,credential_key_version,credential_algorithm,connected_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${CONNECTION_COLS}`,
        [id, orgId, input.provider, input.accountLabel,
         envelope ? "connected" : "pending", input.scopes,
         envelope?.ciphertext ?? null, envelope?.iv ?? null, envelope?.tag ?? null,
         envelope?.keyVersion ?? null, envelope?.algorithm ?? null, userId])).rows[0];
      await audit(c, orgId, userId, "connection.created", "connection", id,
        { provider: input.provider, status: row.status });
      return row;
    });
  }
  async listConnections(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c) =>
      (await c.query(`SELECT ${CONNECTION_COLS} FROM connections WHERE organization_id=$1 ORDER BY created_at`, [orgId])).rows);
  }
  private async getConnectionRow(c: PoolClient, orgId: string, id: string) {
    const r = await c.query(`SELECT ${CONNECTION_COLS} FROM connections WHERE organization_id=$1 AND id=$2`, [orgId, id]);
    if (!r.rows[0]) throw new NotFoundException("Connection not found");
    return r.rows[0];
  }
  async getConnection(user: AuthUser, orgId: string, rawId: string) {
    const id = uuidParam(rawId, "connection id");
    return withOrg(this.db, user, orgId, "read_only", async (c) => this.getConnectionRow(c, orgId, id));
  }
  async updateConnection(user: AuthUser, orgId: string, rawId: string, body: unknown) {
    const id = uuidParam(rawId, "connection id");
    const input = parseBody(UpdateConnection, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      await this.getConnectionRow(c, orgId, id);
      // Disconnecting clears the vaulted credential: revoke blocks future calls.
      const row = (await c.query(
        `UPDATE connections SET
           account_label=COALESCE($3,account_label),
           status=COALESCE($4,status),
           credential_ciphertext=CASE WHEN $4='disconnected' THEN NULL ELSE credential_ciphertext END,
           credential_iv=CASE WHEN $4='disconnected' THEN NULL ELSE credential_iv END,
           credential_tag=CASE WHEN $4='disconnected' THEN NULL ELSE credential_tag END,
           credential_key_version=CASE WHEN $4='disconnected' THEN NULL ELSE credential_key_version END,
           credential_algorithm=CASE WHEN $4='disconnected' THEN NULL ELSE credential_algorithm END,
           updated_at=now()
         WHERE organization_id=$1 AND id=$2 RETURNING ${CONNECTION_COLS}`,
        [orgId, id, input.accountLabel ?? null, input.status ?? null])).rows[0];
      await audit(c, orgId, userId, "connection.updated", "connection", id, { status: row.status });
      return row;
    });
  }
  async deleteConnection(user: AuthUser, orgId: string, rawId: string) {
    const id = uuidParam(rawId, "connection id");
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      await this.getConnectionRow(c, orgId, id);
      const execs = await c.query("SELECT count(*)::int AS n FROM execution_requests WHERE connection_id=$1", [id]);
      if (execs.rows[0].n > 0)
        throw new ConflictException("Connection has execution history; disconnect it instead of deleting");
      await c.query("DELETE FROM connections WHERE organization_id=$1 AND id=$2", [orgId, id]);
      await audit(c, orgId, userId, "connection.deleted", "connection", id, {});
      return { deleted: true, id };
    });
  }

  // ---- grants (owner/admin only writes: agent can never grant itself) ----
  async createGrant(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(CreateConnectionGrant, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      await this.getConnectionRow(c, orgId, input.connectionId);
      await this.assertTool(c, input.toolName);
      if (input.agentConfigId) await this.assertAgentConfig(c, orgId, input.agentConfigId);
      if (input.locationId) await this.assertLocation(c, orgId, input.locationId);
      try {
        const row = (await c.query(
          `INSERT INTO connection_grants(organization_id,connection_id,agent_config_id,location_id,
             tool_name,permission_level,approval_policy,is_enabled,created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${GRANT_COLS}`,
          [orgId, input.connectionId, input.agentConfigId, input.locationId, input.toolName,
           input.permissionLevel, input.approvalPolicy, input.isEnabled, userId])).rows[0];
        await audit(c, orgId, userId, "connection_grant.created", "connection_grant", row.id,
          { toolName: input.toolName, permissionLevel: input.permissionLevel, approvalPolicy: input.approvalPolicy });
        return row;
      } catch (e: any) {
        if (e?.code === "23505") throw new ConflictException("A grant already exists for this connection/tool/agent/location scope");
        throw e;
      }
    });
  }
  async listGrants(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c) =>
      (await c.query(`SELECT ${GRANT_COLS} FROM connection_grants WHERE organization_id=$1 ORDER BY created_at`, [orgId])).rows);
  }
  async updateGrant(user: AuthUser, orgId: string, rawId: string, body: unknown) {
    const id = uuidParam(rawId, "grant id");
    const input = parseBody(UpdateConnectionGrant, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const row = (await c.query(
        `UPDATE connection_grants SET permission_level=COALESCE($3,permission_level),
           approval_policy=COALESCE($4,approval_policy), is_enabled=COALESCE($5,is_enabled), updated_at=now()
         WHERE organization_id=$1 AND id=$2 RETURNING ${GRANT_COLS}`,
        [orgId, id, input.permissionLevel ?? null, input.approvalPolicy ?? null, input.isEnabled ?? null])).rows[0];
      if (!row) throw new NotFoundException("Grant not found");
      await audit(c, orgId, userId, "connection_grant.updated", "connection_grant", id, { ...input });
      return row;
    });
  }
  async deleteGrant(user: AuthUser, orgId: string, rawId: string) {
    const id = uuidParam(rawId, "grant id");
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const r = await c.query("DELETE FROM connection_grants WHERE organization_id=$1 AND id=$2 RETURNING id", [orgId, id]);
      if (!r.rows[0]) throw new NotFoundException("Grant not found");
      await audit(c, orgId, userId, "connection_grant.deleted", "connection_grant", id, {});
      return { deleted: true, id };
    });
  }

  private async assertTool(c: PoolClient, toolName: string) {
    const r = await c.query("SELECT * FROM connector_tools WHERE name=$1 AND is_active", [toolName]);
    if (!r.rows[0]) throw new BadRequestException(`Unknown or inactive tool ${toolName}`);
    return r.rows[0];
  }
  private async assertAgentConfig(c: PoolClient, orgId: string, id: string) {
    const r = await c.query("SELECT id,location_id FROM agent_configs WHERE organization_id=$1 AND id=$2", [orgId, id]);
    if (!r.rows[0]) throw new BadRequestException("agentConfigId does not belong to this organization");
    return r.rows[0];
  }
  private async assertLocation(c: PoolClient, orgId: string, id: string) {
    const r = await c.query("SELECT id FROM locations WHERE organization_id=$1 AND id=$2", [orgId, id]);
    if (!r.rows[0]) throw new BadRequestException("locationId does not belong to this organization");
  }

  // ---- execution ----
  async execute(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(ExecuteTool, body);
    const prepared = await withOrg(this.db, user, orgId, "staff", async (c, userId, role) => {
      // Idempotent replay: same key returns the original execution.
      const existing = (await c.query(
        `SELECT ${EXECUTION_COLS} FROM execution_requests WHERE organization_id=$1 AND idempotency_key=$2`,
        [orgId, input.idempotencyKey])).rows[0];
      if (existing) {
        if (existing.tool_name !== input.toolName || existing.connection_id !== input.connectionId)
          throw new ConflictException("idempotencyKey was already used for a different request");
        return { replay: existing };
      }
      const tool = await this.assertTool(c, input.toolName);
      const schema = TOOL_INPUT_SCHEMAS[input.toolName];
      if (!schema) throw new BadRequestException(`No input schema registered for tool ${input.toolName}`);
      const validatedInput = parseBody(schema, input.input);
      const connection = await this.getConnectionRow(c, orgId, input.connectionId);
      if (connection.provider !== tool.provider)
        throw new BadRequestException(`Tool ${input.toolName} belongs to provider ${tool.provider}, not ${connection.provider}`);
      if (connection.status !== "connected")
        throw new ConflictException(`Connection is ${connection.status}; connect it before executing tools`);
      if (input.agentConfigId) await this.assertAgentConfig(c, orgId, input.agentConfigId);
      if (input.locationId) {
        await this.assertLocation(c, orgId, input.locationId);
        const visible = await visibleLocationIds(c, orgId, userId, role);
        if (visible !== null && !visible.includes(input.locationId))
          throw new NotFoundException("Location not found");
      }
      // Most specific enabled grant wins (agent+location > agent > location > org-wide).
      const grant = (await c.query(
        `SELECT ${GRANT_COLS} FROM connection_grants
         WHERE organization_id=$1 AND connection_id=$2 AND tool_name=$3 AND is_enabled
           AND (agent_config_id IS NULL OR agent_config_id=$4)
           AND (location_id IS NULL OR location_id=$5)
         ORDER BY (agent_config_id IS NOT NULL)::int + (location_id IS NOT NULL)::int DESC, created_at
         LIMIT 1`,
        [orgId, input.connectionId, input.toolName, input.agentConfigId, input.locationId])).rows[0];
      if (!grant)
        throw new ForbiddenException(`No enabled grant authorizes ${input.toolName} on this connection for this agent/location`);
      if (PERMISSION_RANK[grant.permission_level as PermissionLevel] < PERMISSION_RANK[tool.permission_level as PermissionLevel])
        throw new ForbiddenException(
          `Grant permission ${grant.permission_level} is below tool requirement ${tool.permission_level} for ${input.toolName}`);
      if (input.toolName === "twilio.send_sms") {
        const sms = validatedInput as { to: string; purpose?: string };
        if (sms.purpose && sms.purpose !== "transactional") {
          const optedOut = (await c.query(
            `SELECT 1 FROM sms_opt_outs WHERE organization_id=$1 AND phone_e164=$2
               AND opted_back_in_at IS NULL`, [orgId, sms.to])).rows[0];
          if (optedOut) throw new ForbiddenException(
            `Recipient has opted out of SMS (STOP); ${sms.purpose} texts are blocked`);
        }
      }
      const recent = await c.query(
        `SELECT count(*)::int AS n FROM execution_requests
         WHERE connection_id=$1 AND requested_at > now() - interval '1 minute'`, [input.connectionId]);
      if (recent.rows[0].n >= this.config.executionRateLimitPerMinute)
        throw new HttpException(`Rate limit exceeded for this connection (${this.config.executionRateLimitPerMinute}/min)`, 429);
      const approvalRequired =
        grant.approval_policy === "always" ||
        (grant.approval_policy === "auto" && tool.approval_default === "always") ||
        (grant.approval_policy === "never" &&
          (tool.permission_level === "destructive" || tool.permission_level === "financial"));
      let execution: any;
      try {
        execution = (await c.query(
          `INSERT INTO execution_requests(organization_id,connection_id,grant_id,agent_config_id,location_id,
             tool_name,permission_level,status,idempotency_key,input,actor_type,actor_user_id,reason,executed_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'user',$11,$12,$13) RETURNING ${EXECUTION_COLS}`,
          [orgId, input.connectionId, grant.id, input.agentConfigId, input.locationId, input.toolName,
           tool.permission_level, approvalRequired ? "pending_approval" : "executing",
           input.idempotencyKey, JSON.stringify(validatedInput), userId, input.reason ?? null,
           approvalRequired ? null : new Date()])).rows[0];
      } catch (e: any) {
        if (e?.code === "23505") throw new ConflictException("idempotencyKey was already used; fetch the original execution");
        throw e;
      }
      let approval = null;
      if (approvalRequired) {
        approval = (await c.query(
          `INSERT INTO approvals(organization_id,execution_request_id,requested_by,expires_at)
           VALUES($1,$2,$3,now() + interval '24 hours') RETURNING ${APPROVAL_COLS}`,
          [orgId, execution.id, userId])).rows[0];
      }
      await audit(c, orgId, userId, approvalRequired ? "execution.approval_requested" : "execution.started",
        "execution_request", execution.id, { toolName: input.toolName, connectionId: input.connectionId });
      return { execution, approval, approvalRequired, validatedInput };
    });
    if ("replay" in prepared) return { ...prepared.replay, idempotentReplay: true };
    if (prepared.approvalRequired)
      return { ...prepared.execution, approval: prepared.approval };
    return this.runAdapter(user, orgId, prepared.execution, prepared.validatedInput);
  }

  /** Runs the adapter outside the request transaction, then records result + usage + audit. */
  private async runAdapter(user: AuthUser, orgId: string, execution: any, validatedInput: unknown) {
    let result: AdapterResult;
    const creds = await withOrg(this.db, user, orgId, "read_only", async (c) => {
      const r = await c.query(
        `SELECT credential_ciphertext,credential_iv,credential_tag,credential_key_version,credential_algorithm,status
         FROM connections WHERE organization_id=$1 AND id=$2`, [orgId, execution.connection_id]);
      return r.rows[0] ?? null;
    });
    const provider = execution.tool_name.split(".")[0];
    if (provider === "twilio") {
      result = await this.runTwilio(orgId, execution, validatedInput, creds);
    } else if (!creds || creds.status !== "connected" || !creds.credential_ciphertext) {
      result = { ok: false, errorCode: "credential_missing",
        errorMessage: "Connection has no vaulted credential; reconnect the account" };
    } else if (!this.config.googleOAuth.clientId || !this.config.googleOAuth.clientSecret) {
      result = { ok: false, errorCode: "oauth_not_configured",
        errorMessage: "Google OAuth client is not configured (GOOGLE_OAUTH_CLIENT_ID/SECRET); owner setup required" };
    } else {
      try {
        const refreshToken = this.vault.decrypt({
          ciphertext: creds.credential_ciphertext, iv: creds.credential_iv, tag: creds.credential_tag,
          keyVersion: creds.credential_key_version, algorithm: creds.credential_algorithm,
        }, orgId, execution.connection_id);
        const registry = googleRegistry(this.adapter, async () => ({
          refreshToken, clientId: this.config.googleOAuth.clientId!,
          clientSecret: this.config.googleOAuth.clientSecret!,
        }));
        const connector = registry.resolve(execution.tool_name);
        if (!connector) {
          result = { ok: false, errorCode: "unknown_tool", errorMessage: `No connector registered for ${execution.tool_name}` };
        } else {
          const r = await connector.execute(execution.tool_name, validatedInput, {
            organizationId: orgId, businessId: orgId, connectionId: execution.connection_id,
            locationId: execution.location_id ?? undefined,
          });
          result = r.success
            ? { ok: true, output: r.data }
            : { ok: false, errorCode: r.error!.code.toLowerCase(), errorMessage: r.error!.message };
        }
      } catch (e: any) {
        result = { ok: false, errorCode: "credential_decrypt_failed",
          errorMessage: "Vaulted credential could not be decrypted (key mismatch or tampering)" };
      }
    }
    return withOrg(this.db, user, orgId, "read_only", async (c, userId) => {
      const row = (await c.query(
        `UPDATE execution_requests SET status=$3,output=$4,error_code=$5,error_message=$6,
           provider_request_id=$7,completed_at=now(),updated_at=now()
         WHERE organization_id=$1 AND id=$2 AND status IN ('executing','approved')
         RETURNING ${EXECUTION_COLS}`,
        [orgId, execution.id, result.ok ? "succeeded" : "failed",
         result.output ? JSON.stringify(result.output) : null,
         result.errorCode ?? null, result.errorMessage ?? null, result.providerRequestId ?? null])).rows[0];
      if (!row) throw new ConflictException("Execution is no longer in an executable state");
      await c.query(
        `INSERT INTO usage_ledger(organization_id,connection_id,execution_request_id,tool_name,event_type,units,metadata)
         VALUES($1,$2,$3,$4,$5,1,$6)`,
        [orgId, execution.connection_id, execution.id, execution.tool_name,
         result.ok ? "tool_execution_succeeded" : "tool_execution_failed",
         JSON.stringify({ permissionLevel: execution.permission_level })]);
      // Token lifecycle: refresh success/failure + revocation monitoring.
      if (result.ok) {
        await c.query("UPDATE connections SET last_refresh_at=now(),last_error=NULL,updated_at=now() WHERE id=$1",
          [execution.connection_id]);
      } else if (/invalid_grant|revoked|provider_http_401/.test(result.errorCode + " " + (result.errorMessage ?? ""))) {
        await c.query(
          `UPDATE connections SET status='error',revoked_at=now(),last_error=$2,updated_at=now() WHERE id=$1`,
          [execution.connection_id, (result.errorMessage ?? result.errorCode ?? "revoked").slice(0, 500)]);
      } else if (result.errorCode) {
        await c.query("UPDATE connections SET last_error=$2,updated_at=now() WHERE id=$1",
          [execution.connection_id, (result.errorMessage ?? result.errorCode).slice(0, 500)]);
      }
      // Booking provider confirmation: only a succeeded calendar create
      // confirms the booking; confirmation message + outbox follow.
      const bookingId = (execution.input as any)?.bookingId as string | undefined;
      if (result.ok && execution.tool_name === "google_calendar.create_event" && bookingId) {
        const bk = (await c.query(
          `UPDATE bookings SET status='confirmed',calendar_execution_id=$3,updated_at=now()
           WHERE organization_id=$1 AND id=$2 AND status IN ('requested','pending_calendar')
           RETURNING id,conversation_id,customer_contact,starts_at`,
          [orgId, bookingId, execution.id])).rows[0];
        if (bk) {
          await c.query(
            `INSERT INTO outbox_events(organization_id,topic,payload,dedupe_key)
             VALUES($1,'booking.confirmation',$2,$3)
             ON CONFLICT (organization_id,dedupe_key) DO NOTHING`,
            [orgId, JSON.stringify({ bookingId: bk.id, conversationId: bk.conversation_id,
              contact: bk.customer_contact, startsAt: bk.starts_at,
              providerEventId: (result.output as any)?.eventId ?? null }),
             `booking-confirmation:${bk.id}`]);
          await audit(c, orgId, userId, "booking.confirmed", "booking", bk.id,
            { executionId: execution.id });
        }
      }
      await audit(c, orgId, userId, result.ok ? "execution.succeeded" : "execution.failed",
        "execution_request", execution.id,
        { toolName: execution.tool_name, errorCode: result.errorCode ?? null });
      return row;
    });
  }

  /** Twilio send: vaulted JSON credential {accountSid,authToken,fromNumber}
   *  on the connection, else platform env pilot number. Honest failure when
   *  neither is configured. */
  private async runTwilio(orgId: string, execution: any, validatedInput: unknown, creds: any): Promise<AdapterResult> {
    let twilioCreds: TwilioCredentials | null = null;
    if (creds?.status === "connected" && creds.credential_ciphertext) {
      try {
        const plain = this.vault.decrypt({
          ciphertext: creds.credential_ciphertext, iv: creds.credential_iv, tag: creds.credential_tag,
          keyVersion: creds.credential_key_version, algorithm: creds.credential_algorithm,
        }, orgId, execution.connection_id);
        const parsed = JSON.parse(plain);
        if (parsed.accountSid && parsed.authToken && parsed.fromNumber) twilioCreds = parsed;
      } catch { /* fall through to env / honest failure */ }
    }
    if (!twilioCreds && this.config.twilio.accountSid && this.config.twilio.authToken && this.config.twilio.fromNumber)
      twilioCreds = { accountSid: this.config.twilio.accountSid,
        authToken: this.config.twilio.authToken, fromNumber: this.config.twilio.fromNumber };
    if (!twilioCreds)
      return { ok: false, errorCode: "twilio_not_configured",
        errorMessage: "Twilio is not configured: vault a Twilio credential on the connection or set TWILIO_ACCOUNT_SID/AUTH_TOKEN/FROM_NUMBER" };
    return this.twilio.sendSms(validatedInput, twilioCreds);
  }

  async listExecutions(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const visible = await visibleLocationIds(c, orgId, userId, role);
      const rows = (await c.query(
        `SELECT ${EXECUTION_COLS} FROM execution_requests WHERE organization_id=$1
         ORDER BY requested_at DESC LIMIT 200`, [orgId])).rows;
      return visible === null ? rows
        : rows.filter((r: any) => r.location_id === null || visible.includes(r.location_id));
    });
  }
  async getExecution(user: AuthUser, orgId: string, rawId: string) {
    const id = uuidParam(rawId, "execution id");
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const r = await c.query(
        `SELECT ${EXECUTION_COLS} FROM execution_requests WHERE organization_id=$1 AND id=$2`, [orgId, id]);
      if (!r.rows[0]) throw new NotFoundException("Execution not found");
      const visible = await visibleLocationIds(c, orgId, userId, role);
      if (visible !== null && r.rows[0].location_id !== null && !visible.includes(r.rows[0].location_id))
        throw new NotFoundException("Execution not found");
      const approval = (await c.query(
        `SELECT ${APPROVAL_COLS} FROM approvals WHERE organization_id=$1 AND execution_request_id=$2`,
        [orgId, id])).rows[0] ?? null;
      return { ...r.rows[0], approval };
    });
  }

  // ---- approvals ----
  async listApprovals(user: AuthUser, orgId: string, status?: string) {
    if (status && !["pending", "approved", "rejected"].includes(status))
      throw new BadRequestException("status must be pending, approved, or rejected");
    return withOrg(this.db, user, orgId, "admin", async (c) =>
      (await c.query(
        `SELECT a.id,a.organization_id,a.execution_request_id,a.status,a.requested_by,a.decided_by,
                a.decision_note,a.expires_at,a.decided_at,a.created_at,
                e.tool_name,e.connection_id,e.input,e.reason,e.actor_user_id
         FROM approvals a JOIN execution_requests e ON e.id=a.execution_request_id
         WHERE a.organization_id=$1 AND ($2::text IS NULL OR a.status=$2::approval_status)
         ORDER BY a.created_at DESC LIMIT 200`, [orgId, status ?? null])).rows);
  }
  async decideApproval(user: AuthUser, orgId: string, rawId: string, body: unknown) {
    const id = uuidParam(rawId, "approval id");
    const input = parseBody(DecideApproval, body);
    const prepared = await withOrg(this.db, user, orgId, "admin", async (c, userId, role) => {
      const approval = (await c.query(
        `SELECT ${APPROVAL_COLS} FROM approvals WHERE organization_id=$1 AND id=$2 FOR UPDATE`,
        [orgId, id])).rows[0];
      if (!approval) throw new NotFoundException("Approval not found");
      if (approval.status !== "pending") throw new ConflictException(`Approval already ${approval.status}`);
      if (new Date(approval.expires_at) < new Date())
        throw new ConflictException("Approval request has expired; submit a new execution request");
      // Separation of duties: admins cannot approve their own request; the
      // owner may (sole-operator pilot businesses).
      if (approval.requested_by === userId && role !== "owner")
        throw new ForbiddenException("You cannot approve your own execution request");
      const execution = (await c.query(
        `SELECT ${EXECUTION_COLS} FROM execution_requests WHERE organization_id=$1 AND id=$2 FOR UPDATE`,
        [orgId, approval.execution_request_id])).rows[0];
      if (!execution || execution.status !== "pending_approval")
        throw new ConflictException("Execution is not pending approval");
      const decided = (await c.query(
        `UPDATE approvals SET status=$3,decided_by=$4,decision_note=$5,decided_at=now()
         WHERE organization_id=$1 AND id=$2 RETURNING ${APPROVAL_COLS}`,
        [orgId, id, input.decision, userId, input.note ?? null])).rows[0];
      const updated = (await c.query(
        `UPDATE execution_requests SET status=$3::execution_status,decided_at=now(),
           executed_at=CASE WHEN $3='executing' THEN now() ELSE executed_at END,
           completed_at=CASE WHEN $3='rejected' THEN now() ELSE completed_at END,updated_at=now()
         WHERE organization_id=$1 AND id=$2 RETURNING ${EXECUTION_COLS}`,
        [orgId, execution.id, input.decision === "approved" ? "executing" : "rejected"])).rows[0];
      await audit(c, orgId, userId, `execution.${input.decision}`, "execution_request", execution.id,
        { toolName: execution.tool_name, approvalId: id });
      return { approval: decided, execution: updated };
    });
    if (input.decision === "rejected")
      return { ...prepared.execution, approval: prepared.approval };
    const schema = TOOL_INPUT_SCHEMAS[prepared.execution.tool_name];
    const validatedInput = schema ? parseBody(schema, prepared.execution.input) : prepared.execution.input;
    const result = await this.runAdapter(user, orgId, prepared.execution, validatedInput);
    return { ...result, approval: prepared.approval };
  }

  // ---- Google OAuth ----
  private requireGoogleOAuth() {
    const { clientId, clientSecret, redirectUri } = this.config.googleOAuth;
    if (!clientId || !clientSecret || !redirectUri)
      throw new ServiceUnavailableException(
        "Google OAuth is not configured: set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and GOOGLE_OAUTH_REDIRECT_URI (owner setup in Google Cloud Console)");
    return { clientId, clientSecret, redirectUri };
  }
  async startOAuth(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(StartOAuth, body);
    const oauth = this.requireGoogleOAuth();
    const scopes = input.scopes ?? GOOGLE_DEFAULT_SCOPES;
    const state = randomBytes(32).toString("hex");
    const stateHash = createHash("sha256").update(state).digest("hex");
    await withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      await c.query(
        `INSERT INTO oauth_states(organization_id,provider,account_label,scopes,state_hash,created_by,expires_at)
         VALUES($1,$2,$3,$4,$5,$6,now() + interval '10 minutes')`,
        [orgId, input.provider, input.accountLabel, scopes, stateHash, userId]);
      await audit(c, orgId, userId, "connection.oauth_started", "connection", orgId, { provider: input.provider });
    });
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", oauth.clientId);
    url.searchParams.set("redirect_uri", oauth.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", scopes.join(" "));
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("state", state);
    return { authorizationUrl: url.toString(), provider: input.provider, scopes, expiresInSeconds: 600 };
  }

  /** Provider redirect target. Authenticated by the single-use state secret. */
  async oauthCallback(code: string | undefined, state: string | undefined) {
    if (!code || !state) throw new BadRequestException("code and state are required");
    const oauth = this.requireGoogleOAuth();
    const stateHash = createHash("sha256").update(state).digest("hex");
    // Phase 1: resolve + consume the state (hash-bound RLS path).
    const stateRow = await this.db.tx(async (c) => {
      await c.query("SELECT set_config('app.oauth_state_hash',$1,true)", [stateHash]);
      const r = await c.query(
        `UPDATE oauth_states SET consumed_at=now()
         WHERE state_hash=$1 AND consumed_at IS NULL AND expires_at > now()
         RETURNING organization_id,provider,account_label,scopes,created_by`, [stateHash]);
      if (!r.rows[0]) throw new BadRequestException("OAuth state is invalid, expired, or already used");
      return r.rows[0];
    });
    // Phase 2: exchange code + identify account (outside DB transaction).
    const exchanged = await this.adapter.exchangeCode(code, oauth.clientId, oauth.clientSecret, oauth.redirectUri);
    if (!("refreshToken" in exchanged))
      throw new ServiceUnavailableException(`Google code exchange failed: ${exchanged.errorMessage ?? exchanged.errorCode}`);
    const info = await this.adapter.userInfo(exchanged.accessToken);
    if (!("sub" in info))
      throw new ServiceUnavailableException(`Google userinfo failed: ${info.errorMessage ?? info.errorCode}`);
    // Phase 3: vault the refresh token on the connection (oauth RLS path;
    // tenant + actor come from the consumed state row, never the request).
    return this.db.tx(async (c) => {
      await c.query(
        `SELECT set_config('app.current_organization_id',$1,true),
                set_config('app.current_user_id',$2,true),
                set_config('app.oauth_verified','true',true)`,
        [stateRow.organization_id, stateRow.created_by]);
      const existing = (await c.query(
        `SELECT id FROM connections WHERE organization_id=$1 AND provider=$2 AND external_account_id=$3`,
        [stateRow.organization_id, stateRow.provider, info.sub])).rows[0];
      const connectionId = existing?.id ?? randomUUID();
      const envelope = this.vault.encrypt(exchanged.refreshToken, stateRow.organization_id, connectionId);
      const scopes = exchanged.scopes.length ? exchanged.scopes : stateRow.scopes;
      const row = existing
        ? (await c.query(
            `UPDATE connections SET account_label=$3,status='connected',scopes=$4,
               credential_ciphertext=$5,credential_iv=$6,credential_tag=$7,
               credential_key_version=$8,credential_algorithm=$9,connected_by=$10,last_error=NULL,updated_at=now()
             WHERE organization_id=$1 AND id=$2 RETURNING ${CONNECTION_COLS}`,
            [stateRow.organization_id, connectionId, stateRow.account_label, scopes,
             envelope.ciphertext, envelope.iv, envelope.tag, envelope.keyVersion,
             envelope.algorithm, stateRow.created_by])).rows[0]
        : (await c.query(
            `INSERT INTO connections(id,organization_id,provider,account_label,external_account_id,status,scopes,
               credential_ciphertext,credential_iv,credential_tag,credential_key_version,credential_algorithm,connected_by)
             VALUES($1,$2,$3,$4,$5,'connected',$6,$7,$8,$9,$10,$11,$12) RETURNING ${CONNECTION_COLS}`,
            [connectionId, stateRow.organization_id, stateRow.provider, stateRow.account_label, info.sub,
             scopes, envelope.ciphertext, envelope.iv, envelope.tag, envelope.keyVersion,
             envelope.algorithm, stateRow.created_by])).rows[0];
      await audit(c, stateRow.organization_id, stateRow.created_by, "connection.oauth_connected",
        "connection", connectionId, { provider: stateRow.provider });
      return { connected: true, connection: row };
    });
  }
}
