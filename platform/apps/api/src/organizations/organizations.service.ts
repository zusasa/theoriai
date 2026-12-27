import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "crypto";
import type { PoolClient } from "pg";
import { AcceptInvitation, CreateLocation, CreateOrganization, InviteMember, SetLocationAssignments, UpdateMemberRole, hasRole, type AuthUser, type Role } from "@sheszo/contracts";
import { DatabaseService } from "../database/database.service";
@Injectable() export class OrganizationsService {
  constructor(private db: DatabaseService) {}
  private parse<T>(schema: { parse: (v: unknown) => T }, body: unknown): T {
    try { return schema.parse(body); } catch (e: any) { throw new BadRequestException(e?.issues ?? "Invalid body"); }
  }
  private uuid(value: string, label: string): string {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new BadRequestException(`${label} must be a UUID`);
    return value;
  }
  private async audit(c: PoolClient, orgId: string, userId: string, action: string, entityType: string, entityId: string) {
    await c.query("INSERT INTO audit_logs(organization_id,actor_user_id,action,entity_type,entity_id) VALUES($1,$2,$3,$4,$5)", [orgId, userId, action, entityType, entityId]);
  }
  /** One txn per request: set firebase uid, ensure user row, set internal user id. */
  private async withUser<T>(user: AuthUser, fn: (c: PoolClient, userId: string) => Promise<T>): Promise<T> {
    return this.db.tx(async (c) => {
      await this.db.setFirebaseUid(c, user.uid);
      const r = await c.query("INSERT INTO users(firebase_uid,email,display_name) VALUES($1,$2,$3) ON CONFLICT(firebase_uid) DO UPDATE SET email=EXCLUDED.email RETURNING id", [user.uid, user.email ?? null, user.name ?? null]);
      const userId = r.rows[0].id as string;
      await this.db.setUser(c, userId);
      return fn(c, userId);
    });
  }
  /**
   * Org-scoped txn: membership checked in code first (own member row is
   * visible under RLS via user_id=current_user), then tenant context is
   * marked verified so RLS scopes every subsequent query to this org.
   */
  private async withOrg<T>(user: AuthUser, rawOrgId: string, required: Role, fn: (c: PoolClient, userId: string, role: Role) => Promise<T>): Promise<T> {
    const orgId = this.uuid(rawOrgId, "organization id");
    return this.withUser(user, async (c, userId) => {
      const r = await c.query("SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2", [orgId, userId]);
      if (!r.rows[0]) throw new NotFoundException("Organization not found");
      const role = r.rows[0].role as Role;
      if (!hasRole(role, required)) throw new ForbiddenException(`Requires ${required}`);
      await this.db.setTenant(c, orgId, userId, true);
      return fn(c, userId, role);
    });
  }
  async create(user: AuthUser, body: unknown) {
    const input = this.parse<CreateOrganization>(CreateOrganization, body);
    return this.withUser(user, async (c, userId) => {
      const orgId = randomUUID(); // known before insert so RLS WITH CHECK can bind to it
      await this.db.setTenant(c, orgId, userId, false);
      let org: any;
      try { org = (await c.query("INSERT INTO organizations(id,name,slug,vertical,timezone,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,name,slug,vertical,timezone,created_at", [orgId, input.name, input.slug, input.vertical, input.timezone, userId])).rows[0]; }
      catch (e: any) { if (e?.code === "23505") throw new ConflictException("Organization slug already taken"); throw e; }
      await c.query("INSERT INTO organization_members(organization_id,user_id,role) VALUES($1,$2,'owner')", [orgId, userId]);
      await this.audit(c, orgId, userId, "organization.created", "organization", orgId);
      return { ...org, role: "owner" as Role };
    });
  }
  async listMine(user: AuthUser) {
    // No single tenant: RLS allows own membership rows + orgs via EXISTS(own membership).
    return this.withUser(user, async (c, userId) => {
      const r = await c.query("SELECT o.id,o.name,o.slug,o.vertical,o.timezone,o.created_at,m.role FROM organizations o JOIN organization_members m ON m.organization_id=o.id WHERE m.user_id=$1 ORDER BY o.created_at", [userId]);
      return r.rows;
    });
  }
  async get(user: AuthUser, orgId: string) {
    return this.withOrg(user, orgId, "read_only", async (c, _userId, role) => {
      const r = await c.query("SELECT id,name,slug,vertical,timezone,created_at FROM organizations WHERE id=$1", [orgId]);
      if (!r.rows[0]) throw new NotFoundException("Organization not found");
      return { ...r.rows[0], role };
    });
  }
  async createLocation(user: AuthUser, orgId: string, body: unknown) {
    const input = this.parse<CreateLocation>(CreateLocation, body);
    return this.withOrg(user, orgId, "admin", async (c, userId) => {
      const r = await c.query("INSERT INTO locations(organization_id,name,timezone,address) VALUES($1,$2,$3,$4) RETURNING *", [orgId, input.name, input.timezone, input.address ?? null]);
      await this.audit(c, orgId, userId, "location.created", "location", r.rows[0].id);
      return r.rows[0];
    });
  }
  async listLocations(user: AuthUser, orgId: string) {
    // Owner/admin see all locations; staff/read_only only assigned locations.
    return this.withOrg(user, orgId, "read_only", async (c, userId, role) => {
      if (role === "owner" || role === "admin")
        return (await c.query("SELECT * FROM locations WHERE organization_id=$1 ORDER BY created_at", [orgId])).rows;
      return (await c.query(
        `SELECT l.* FROM locations l JOIN location_assignments a ON a.location_id=l.id
         WHERE l.organization_id=$1 AND a.organization_id=$1 AND a.user_id=$2 ORDER BY l.created_at`,
        [orgId, userId])).rows;
    });
  }
  async getLocationAssignments(user: AuthUser, orgId: string, memberId: string) {
    const targetId = this.uuid(memberId, "member id");
    return this.withOrg(user, orgId, "admin", async (c) => {
      const member = (await c.query("SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2", [orgId, targetId])).rows[0];
      if (!member) throw new NotFoundException("Member not found");
      const rows = (await c.query("SELECT location_id FROM location_assignments WHERE organization_id=$1 AND user_id=$2", [orgId, targetId])).rows;
      return { memberId: targetId, role: member.role, allLocations: member.role === "owner" || member.role === "admin", locationIds: rows.map((r: any) => r.location_id) };
    });
  }
  async setLocationAssignments(user: AuthUser, orgId: string, memberId: string, body: unknown) {
    const input = this.parse<{ locationIds: string[] }>(SetLocationAssignments, body);
    const targetId = this.uuid(memberId, "member id");
    return this.withOrg(user, orgId, "admin", async (c, userId) => {
      const member = (await c.query("SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2", [orgId, targetId])).rows[0];
      if (!member) throw new NotFoundException("Member not found");
      const ids = [...new Set(input.locationIds)];
      if (ids.length) {
        const found = (await c.query("SELECT id FROM locations WHERE organization_id=$1 AND id = ANY($2::uuid[])", [orgId, ids])).rows;
        if (found.length !== ids.length) throw new BadRequestException("Every locationId must belong to this organization");
      }
      await c.query("DELETE FROM location_assignments WHERE organization_id=$1 AND user_id=$2", [orgId, targetId]);
      for (const locationId of ids)
        await c.query("INSERT INTO location_assignments(organization_id,user_id,location_id) VALUES($1,$2,$3)", [orgId, targetId, locationId]);
      await this.audit(c, orgId, userId, "member.location_assignments_updated", "member", targetId);
      return { memberId: targetId, role: member.role, allLocations: member.role === "owner" || member.role === "admin", locationIds: ids };
    });
  }
  async listMembers(user: AuthUser, orgId: string) {
    return this.withOrg(user, orgId, "read_only", async (c) =>
      (await c.query("SELECT u.id,u.email,u.display_name,m.role,m.created_at FROM organization_members m JOIN users u ON u.id=m.user_id WHERE m.organization_id=$1 ORDER BY m.created_at", [orgId])).rows);
  }
  async invite(user: AuthUser, orgId: string, body: unknown) {
    const input = this.parse<InviteMember>(InviteMember, body);
    return this.withOrg(user, orgId, "admin", async (c, userId) => {
      const token = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      await c.query("INSERT INTO invitations(organization_id,email,role,token_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '7 days') ON CONFLICT(organization_id,email) DO UPDATE SET role=EXCLUDED.role,token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at", [orgId, input.email, input.role, tokenHash]);
      await this.audit(c, orgId, userId, "invitation.created", "invitation", input.email);
      // Token returned once to the inviting admin to share; only its hash is stored. Email delivery is Phase 4 (channels).
      return { email: input.email, role: input.role, inviteToken: token, expiresInDays: 7 };
    });
  }
  async listInvitations(user: AuthUser, orgId: string) {
    return this.withOrg(user, orgId, "admin", async (c) =>
      (await c.query("SELECT id,email,role,expires_at,accepted_at,created_at FROM invitations WHERE organization_id=$1 ORDER BY created_at DESC", [orgId])).rows);
  }
  async revokeInvitation(user: AuthUser, orgId: string, invitationId: string) {
    const id = this.uuid(invitationId, "invitation id");
    return this.withOrg(user, orgId, "admin", async (c, userId) => {
      const r = await c.query("DELETE FROM invitations WHERE organization_id=$1 AND id=$2 AND accepted_at IS NULL RETURNING id", [orgId, id]);
      if (!r.rows[0]) throw new NotFoundException("Pending invitation not found");
      await this.audit(c, orgId, userId, "invitation.revoked", "invitation", id);
      return { revoked: true, id };
    });
  }
  /** Accept an invitation: token + verified-email match, expiry, single use. */
  async acceptInvitation(user: AuthUser, body: unknown) {
    const input = this.parse<AcceptInvitation>(AcceptInvitation, body);
    if (!user.email || user.emailVerified !== true) throw new ForbiddenException("Verified email required to accept an invitation");
    const tokenHash = createHash("sha256").update(input.token).digest("hex");
    return this.withUser(user, async (c, userId) => {
      await c.query("SELECT set_config('app.invite_token_hash',$1,true)", [tokenHash]);
      const inv = (await c.query("SELECT id,organization_id,email,role FROM invitations WHERE token_hash=$1 AND accepted_at IS NULL AND expires_at>now()", [tokenHash])).rows[0];
      if (!inv) throw new NotFoundException("Invitation not found or expired");
      if (inv.email.toLowerCase() !== user.email!.toLowerCase()) throw new ForbiddenException("Invitation was issued to a different email");
      await this.db.setTenant(c, inv.organization_id, userId, false);
      await c.query("SELECT set_config('app.invite_verified','true',true)");
      await c.query("INSERT INTO organization_members(organization_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(organization_id,user_id) DO NOTHING", [inv.organization_id, userId, inv.role]);
      await this.db.setTenant(c, inv.organization_id, userId, true); // now a member: verified tenant for remaining writes
      await c.query("UPDATE invitations SET accepted_at=now() WHERE id=$1", [inv.id]);
      await this.audit(c, inv.organization_id, userId, "invitation.accepted", "invitation", inv.id);
      return { organizationId: inv.organization_id, role: inv.role };
    });
  }
  async updateMemberRole(user: AuthUser, orgId: string, memberId: string, body: unknown) {
    const input = this.parse<{role: Role}>(UpdateMemberRole, body);
    const targetId = this.uuid(memberId, "member id");
    return this.withOrg(user, orgId, "owner", async (c, userId) => {
      const current = (await c.query("SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2 FOR UPDATE", [orgId, targetId])).rows[0];
      if (!current) throw new NotFoundException("Member not found");
      if (current.role === "owner" && input.role !== "owner") {
        const owners = (await c.query("SELECT count(*)::int AS n FROM organization_members WHERE organization_id=$1 AND role='owner'", [orgId])).rows[0].n;
        if (owners <= 1) throw new ConflictException("Cannot demote the last owner");
      }
      const r = await c.query("UPDATE organization_members SET role=$3 WHERE organization_id=$1 AND user_id=$2 RETURNING organization_id,user_id,role", [orgId, targetId, input.role]);
      await this.audit(c, orgId, userId, "member.role_updated", "member", targetId);
      return r.rows[0];
    });
  }
}
