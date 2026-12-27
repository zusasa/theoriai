import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { PoolClient } from "pg";
import {
  AgentConfigDocument, AgentConfigOverrides, CreateAgentConfig, PreviewAgentConfig,
  RollbackAgentConfig, UpdateAgentConfig, UpdateAgentConfigDraft,
  type AuthUser, type Role,
} from "@sheszo/contracts";
import { DatabaseService } from "../database/database.service";
import { assertLocationVisible, audit, parseBody, uuidParam, visibleLocationIds, withOrg, withUser } from "../common/tenant";
import { mergeOverrides, renderPreview } from "./preview";

const CONFIG_COLS = "id,organization_id,location_id,base_config_id,kind,name,preset_vertical,published_version_id,created_at,updated_at";
const VERSION_COLS = "id,config_id,version_number,status,revision,published_at,created_at,updated_at";

@Injectable() export class AgentConfigsService {
  constructor(private db: DatabaseService) {}

  async listPresets(user: AuthUser) {
    return withUser(this.db, user, async (c) =>
      (await c.query("SELECT vertical,name,description,config,review_required,sensitive_capabilities FROM business_presets WHERE is_active ORDER BY name")).rows);
  }
  async getPreset(user: AuthUser, vertical: string) {
    return withUser(this.db, user, async (c) => {
      const r = await c.query("SELECT vertical,name,description,config,review_required,sensitive_capabilities FROM business_presets WHERE vertical=$1 AND is_active", [vertical]);
      if (!r.rows[0]) throw new NotFoundException("Business preset not found");
      return r.rows[0];
    });
  }

  private async getConfigRow(c: PoolClient, orgId: string, configId: string) {
    const r = await c.query(`SELECT ${CONFIG_COLS} FROM agent_configs WHERE organization_id=$1 AND id=$2`, [orgId, configId]);
    if (!r.rows[0]) throw new NotFoundException("Agent config not found");
    return r.rows[0];
  }
  private async versionDoc(c: PoolClient, configId: string, status: string) {
    const r = await c.query(
      `SELECT ${VERSION_COLS},config FROM agent_config_versions WHERE config_id=$1 AND status=$2`, [configId, status]);
    return r.rows[0] ?? null;
  }
  /** Effective document: override configs merge onto their base (same status, draft falls back to published). */
  private async effectiveDoc(c: PoolClient, cfg: any, status: "draft" | "published") {
    const own = await this.versionDoc(c, cfg.id, status);
    if (!own) return null;
    if (cfg.kind !== "override") return { version: own, document: own.config };
    const base = await this.getConfigRow(c, cfg.organization_id, cfg.base_config_id);
    const baseVersion = (await this.versionDoc(c, base.id, status)) ?? (status === "draft" ? await this.versionDoc(c, base.id, "published") : null);
    if (!baseVersion) return null;
    const merged = mergeOverrides(
      parseBody(AgentConfigDocument, baseVersion.config),
      parseBody(AgentConfigOverrides, own.config),
    );
    return { version: own, document: parseBody(AgentConfigDocument, merged) };
  }
  private async assertLocation(c: PoolClient, orgId: string, locationId: string) {
    const r = await c.query("SELECT id FROM locations WHERE organization_id=$1 AND id=$2", [orgId, locationId]);
    if (!r.rows[0]) throw new BadRequestException("locationId does not belong to this organization");
  }

  async create(user: AuthUser, orgId: string, body: unknown) {
    const input = parseBody(CreateAgentConfig, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      if (input.locationId) await this.assertLocation(c, orgId, input.locationId);
      let document: unknown;
      let kind = "full";
      if (input.baseConfigId) {
        const base = await this.getConfigRow(c, orgId, input.baseConfigId);
        if (base.kind !== "full") throw new BadRequestException("baseConfigId must be a full (business-wide) config");
        kind = "override";
        document = input.overrides ?? {};
        parseBody(AgentConfigOverrides, document);
      } else if (input.config) {
        document = input.config;
      } else {
        const org = (await c.query("SELECT name,vertical FROM organizations WHERE id=$1", [orgId])).rows[0];
        const vertical = input.presetVertical ?? (org.vertical !== "other" ? org.vertical : null);
        if (!vertical) throw new BadRequestException("presetVertical or config is required for this organization");
        const preset = (await c.query("SELECT config FROM business_presets WHERE vertical=$1 AND is_active", [vertical])).rows[0];
        if (!preset) throw new BadRequestException(`No active preset for ${vertical}`);
        document = { ...preset.config, businessName: org.name };
        parseBody(AgentConfigDocument, document);
      }
      let cfg: any;
      try {
        cfg = (await c.query(
          `INSERT INTO agent_configs(organization_id,location_id,base_config_id,kind,name,preset_vertical,created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${CONFIG_COLS}`,
          [orgId, input.locationId ?? null, input.baseConfigId ?? null, kind, input.name, input.presetVertical ?? null, userId],
        )).rows[0];
      } catch (e: any) {
        if (e?.code === "23505") throw new ConflictException("An agent config with this name already exists in this organization");
        throw e;
      }
      const version = (await c.query(
        `INSERT INTO agent_config_versions(organization_id,config_id,version_number,status,config,created_by)
         VALUES($1,$2,1,'draft',$3,$4) RETURNING ${VERSION_COLS}`,
        [orgId, cfg.id, JSON.stringify(document), userId],
      )).rows[0];
      await audit(c, orgId, userId, "agent_config.created", "agent_config", cfg.id, { kind, locationId: input.locationId ?? null });
      return { ...cfg, draftVersion: version, draft: document };
    });
  }

  async list(user: AuthUser, orgId: string) {
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const visible = await visibleLocationIds(c, orgId, userId, role);
      const rows = (await c.query(
        `SELECT ${CONFIG_COLS} FROM agent_configs WHERE organization_id=$1 ORDER BY created_at`, [orgId])).rows;
      return visible === null ? rows : rows.filter((r: any) => r.location_id === null || visible.includes(r.location_id));
    });
  }

  async get(user: AuthUser, orgId: string, rawConfigId: string) {
    const configId = uuidParam(rawConfigId, "agent config id");
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const cfg = await this.getConfigRow(c, orgId, configId);
      assertLocationVisible(await visibleLocationIds(c, orgId, userId, role), cfg.location_id);
      const draft = await this.effectiveDoc(c, cfg, "draft");
      const published = await this.effectiveDoc(c, cfg, "published");
      return {
        ...cfg,
        draftVersion: draft?.version ?? null, draft: draft?.document ?? null,
        publishedVersion: published?.version ?? null, published: published?.document ?? null,
      };
    });
  }

  async update(user: AuthUser, orgId: string, rawConfigId: string, body: unknown) {
    const configId = uuidParam(rawConfigId, "agent config id");
    const input = parseBody(UpdateAgentConfig, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const cfg = await this.getConfigRow(c, orgId, configId);
      if (input.locationId) await this.assertLocation(c, orgId, input.locationId);
      if (cfg.kind === "override" && input.locationId === null)
        throw new BadRequestException("Override configs must keep a location");
      try {
        const r = await c.query(
          `UPDATE agent_configs SET name=COALESCE($3,name),
             location_id=CASE WHEN $4 THEN $5 ELSE location_id END, updated_at=now()
           WHERE organization_id=$1 AND id=$2 RETURNING ${CONFIG_COLS}`,
          [orgId, configId, input.name ?? null, "locationId" in input, input.locationId ?? null],
        );
        await audit(c, orgId, userId, "agent_config.updated", "agent_config", configId);
        return r.rows[0];
      } catch (e: any) {
        if (e?.code === "23505") throw new ConflictException("An agent config with this name already exists in this organization");
        throw e;
      }
    });
  }

  async remove(user: AuthUser, orgId: string, rawConfigId: string) {
    const configId = uuidParam(rawConfigId, "agent config id");
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      await this.getConfigRow(c, orgId, configId);
      const published = await c.query(
        "SELECT 1 FROM agent_config_versions WHERE config_id=$1 AND status IN ('published','archived') LIMIT 1", [configId]);
      if (published.rows[0]) throw new ConflictException("Config has published history and cannot be deleted; publish a replacement instead");
      const children = await c.query("SELECT 1 FROM agent_configs WHERE base_config_id=$1 LIMIT 1", [configId]);
      if (children.rows[0]) throw new ConflictException("Location override configs depend on this config");
      await c.query("DELETE FROM agent_configs WHERE organization_id=$1 AND id=$2", [orgId, configId]);
      await audit(c, orgId, userId, "agent_config.deleted", "agent_config", configId);
      return { deleted: true, id: configId };
    });
  }

  async updateDraft(user: AuthUser, orgId: string, rawConfigId: string, body: unknown) {
    const configId = uuidParam(rawConfigId, "agent config id");
    const input = parseBody(UpdateAgentConfigDraft, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const cfg = await this.getConfigRow(c, orgId, configId);
      // Validate against the kind: full configs need a complete document,
      // overrides need a partial one that still merges to a valid document.
      if (cfg.kind === "full") parseBody(AgentConfigDocument, input.config);
      else {
        parseBody(AgentConfigOverrides, input.config);
        const base = await this.getConfigRow(c, orgId, cfg.base_config_id);
        const baseVersion = (await this.versionDoc(c, base.id, "draft")) ?? (await this.versionDoc(c, base.id, "published"));
        if (!baseVersion) throw new ConflictException("Base config has no draft or published version");
        parseBody(AgentConfigDocument, mergeOverrides(baseVersion.config, input.config as any));
      }
      const r = await c.query(
        `UPDATE agent_config_versions SET config=$3, revision=revision+1, updated_at=now()
         WHERE config_id=$1 AND organization_id=$2 AND status='draft'
           AND ($4::int IS NULL OR revision=$4) RETURNING ${VERSION_COLS}`,
        [configId, orgId, JSON.stringify(input.config), input.expectedRevision ?? null],
      );
      if (!r.rows[0]) {
        const cur = await this.versionDoc(c, configId, "draft");
        if (!cur) throw new ConflictException("No draft version exists");
        throw new ConflictException(`Draft was changed by someone else (current revision ${cur.revision}); reload before saving`);
      }
      await audit(c, orgId, userId, "agent_config.draft_updated", "agent_config", configId, { version: r.rows[0].version_number });
      return { version: r.rows[0], config: input.config };
    });
  }

  async listVersions(user: AuthUser, orgId: string, rawConfigId: string) {
    const configId = uuidParam(rawConfigId, "agent config id");
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const cfg = await this.getConfigRow(c, orgId, configId);
      assertLocationVisible(await visibleLocationIds(c, orgId, userId, role), cfg.location_id);
      return (await c.query(
        `SELECT ${VERSION_COLS} FROM agent_config_versions WHERE config_id=$1 ORDER BY version_number DESC`, [configId])).rows;
    });
  }
  async getVersion(user: AuthUser, orgId: string, rawConfigId: string, rawVersionId: string) {
    const configId = uuidParam(rawConfigId, "agent config id");
    const versionId = uuidParam(rawVersionId, "version id");
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const cfg = await this.getConfigRow(c, orgId, configId);
      assertLocationVisible(await visibleLocationIds(c, orgId, userId, role), cfg.location_id);
      const r = await c.query(
        `SELECT ${VERSION_COLS},config FROM agent_config_versions WHERE config_id=$1 AND id=$2`, [configId, versionId]);
      if (!r.rows[0]) throw new NotFoundException("Version not found");
      return r.rows[0];
    });
  }

  async publish(user: AuthUser, orgId: string, rawConfigId: string) {
    const configId = uuidParam(rawConfigId, "agent config id");
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      const cfg = await this.getConfigRow(c, orgId, configId);
      const draft = await this.versionDoc(c, configId, "draft");
      if (!draft) throw new ConflictException("No draft version to publish");
      // Regulated categories: a preset never makes a sensitive capability
      // permissible. Publishing a review-required vertical needs an
      // approved platform-admin review per sensitive capability.
      const vertical = cfg.preset_vertical ?? (await c.query(
        "SELECT vertical FROM organizations WHERE id=$1", [orgId])).rows[0]?.vertical;
      if (vertical && vertical !== "other") {
        const preset = (await c.query(
          "SELECT review_required,sensitive_capabilities FROM business_presets WHERE vertical=$1",
          [vertical])).rows[0];
        if (preset?.review_required) {
          for (const capability of preset.sensitive_capabilities as string[]) {
            const approved = (await c.query(
              `SELECT 1 FROM org_capability_reviews WHERE organization_id=$1
                 AND vertical=$2 AND capability=$3 AND status='approved'`,
              [orgId, vertical, capability])).rows[0];
            if (!approved) throw new ConflictException(
              `Regulated category ${vertical}: capability '${capability}' needs platform-admin review approval before publishing (POST /organizations/:orgId/capability-reviews)`);
          }
        }
      }
      if (cfg.kind === "override") {
        const basePublished = await this.versionDoc(c, cfg.base_config_id, "published");
        if (!basePublished) throw new ConflictException("Publish the base config before publishing a location override");
        parseBody(AgentConfigDocument, mergeOverrides(basePublished.config, draft.config));
      } else parseBody(AgentConfigDocument, draft.config);
      await c.query("UPDATE agent_config_versions SET status='archived' WHERE config_id=$1 AND status='published'", [configId]);
      const published = (await c.query(
        `UPDATE agent_config_versions SET status='published',published_at=now() WHERE id=$1 RETURNING ${VERSION_COLS}`, [draft.id])).rows[0];
      const next = (await c.query(
        `INSERT INTO agent_config_versions(organization_id,config_id,version_number,status,config,created_by)
         VALUES($1,$2,$3,'draft',$4,$5) RETURNING ${VERSION_COLS}`,
        [orgId, configId, draft.version_number + 1, JSON.stringify(draft.config), userId])).rows[0];
      await c.query("UPDATE agent_configs SET published_version_id=$2,updated_at=now() WHERE id=$1", [configId, published.id]);
      await audit(c, orgId, userId, "agent_config.published", "agent_config", configId, { version: published.version_number });
      return { publishedVersion: published, draftVersion: next };
    });
  }

  async rollback(user: AuthUser, orgId: string, rawConfigId: string, body: unknown) {
    const configId = uuidParam(rawConfigId, "agent config id");
    const input = parseBody(RollbackAgentConfig, body);
    return withOrg(this.db, user, orgId, "admin", async (c, userId) => {
      await this.getConfigRow(c, orgId, configId);
      const target = (await c.query(
        `SELECT ${VERSION_COLS} FROM agent_config_versions WHERE config_id=$1 AND id=$2`, [configId, input.versionId])).rows[0];
      if (!target) throw new NotFoundException("Version not found");
      if (target.status === "draft") throw new ConflictException("Cannot roll back to a draft; publish it instead");
      if (target.status === "published") throw new ConflictException("That version is already published");
      await c.query("UPDATE agent_config_versions SET status='archived' WHERE config_id=$1 AND status='published'", [configId]);
      const published = (await c.query(
        `UPDATE agent_config_versions SET status='published',published_at=now() WHERE id=$1 RETURNING ${VERSION_COLS}`, [target.id])).rows[0];
      await c.query("UPDATE agent_configs SET published_version_id=$2,updated_at=now() WHERE id=$1", [configId, published.id]);
      await audit(c, orgId, userId, "agent_config.rolled_back", "agent_config", configId, { version: published.version_number });
      return { publishedVersion: published };
    });
  }

  async preview(user: AuthUser, orgId: string, rawConfigId: string, body: unknown) {
    const configId = uuidParam(rawConfigId, "agent config id");
    const input = parseBody(PreviewAgentConfig, body ?? {});
    return withOrg(this.db, user, orgId, "read_only", async (c, userId, role) => {
      const cfg = await this.getConfigRow(c, orgId, configId);
      assertLocationVisible(await visibleLocationIds(c, orgId, userId, role), cfg.location_id);
      const effective = await this.effectiveDoc(c, cfg, input.source);
      if (!effective) throw new ConflictException(`No ${input.source} version to preview`);
      const doc = parseBody(AgentConfigDocument, effective.document);
      if (!doc.languages.includes(input.language))
        throw new BadRequestException(`Language ${input.language} is not enabled on this config`);
      return { source: input.source, version: effective.version.version_number, ...renderPreview(doc, input.language, input.answers) };
    });
  }
  // ---- Section 5 alias surface: frontend calls API only, never DB ----
  /** Resolve business -> {orgId, primary agent config}. Member-select RLS (0009). */
  private async resolveBusiness(user: AuthUser, rawBusinessId: string) {
    const businessId = uuidParam(rawBusinessId, "business id");
    return withUser(this.db, user, async (c) => {
      const b = (await c.query("SELECT id,organization_id,name,vertical,status FROM businesses WHERE id=$1", [businessId])).rows[0];
      if (!b) throw new NotFoundException("Business not found");
      await this.db.setTenant(c, b.organization_id, b.organization_id, true);
      const cfg = (await c.query(
        `SELECT id FROM agent_configs WHERE organization_id=$1 AND business_id=$2 AND kind='full'
         ORDER BY (location_id IS NOT NULL), created_at LIMIT 1`, [b.organization_id, businessId])).rows[0];
      return { business: b, orgId: b.organization_id as string, configId: cfg?.id as string | undefined };
    });
  }
  private async resolveAgent(user: AuthUser, rawAgentId: string) {
    const agentId = uuidParam(rawAgentId, "agent id");
    return withUser(this.db, user, async (c) => {
      const a = (await c.query("SELECT id,organization_id FROM agent_configs WHERE id=$1", [agentId])).rows[0];
      if (!a) throw new NotFoundException("Agent not found");
      return { orgId: a.organization_id as string, configId: a.id as string };
    });
  }
  async getBusinessConfiguration(user: AuthUser, businessId: string) {
    const r = await this.resolveBusiness(user, businessId);
    if (!r.configId) return { business: r.business, configuration: null };
    return { business: r.business, configuration: await this.get(user, r.orgId, r.configId) };
  }
  async putBusinessDraft(user: AuthUser, businessId: string, body: unknown) {
    const r = await this.resolveBusiness(user, businessId);
    if (!r.configId) throw new ConflictException("Business has no agent configuration yet; create one first");
    return this.updateDraft(user, r.orgId, r.configId, body);
  }
  async previewBusiness(user: AuthUser, businessId: string, body: unknown) {
    const r = await this.resolveBusiness(user, businessId);
    if (!r.configId) throw new ConflictException("Business has no agent configuration yet");
    return this.preview(user, r.orgId, r.configId, body);
  }
  async publishBusiness(user: AuthUser, businessId: string) {
    const r = await this.resolveBusiness(user, businessId);
    if (!r.configId) throw new ConflictException("Business has no agent configuration yet");
    return this.publish(user, r.orgId, r.configId);
  }
  async listAgentVersions(user: AuthUser, agentId: string) {
    const r = await this.resolveAgent(user, agentId);
    return this.listVersions(user, r.orgId, r.configId);
  }
  async rollbackAgent(user: AuthUser, agentId: string, versionId: string) {
    const r = await this.resolveAgent(user, agentId);
    return this.rollback(user, r.orgId, r.configId, { versionId: uuidParam(versionId, "version id") });
  }
}
