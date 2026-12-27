import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import type { PoolClient } from "pg";
import { hasRole, type AuthUser, type Role } from "@sheszo/contracts";
import type { DatabaseService } from "../database/database.service";

/** Shared request-transaction helpers (same RLS contract as OrganizationsService). */
export function parseBody<T>(schema: { parse: (v: unknown) => T }, body: unknown): T {
  try {
    return schema.parse(body);
  } catch (e: any) {
    throw new BadRequestException(e?.issues ?? "Invalid body");
  }
}
export function uuidParam(value: string, label: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
    throw new BadRequestException(`${label} must be a UUID`);
  return value;
}
export async function audit(c: PoolClient, orgId: string, userId: string, action: string, entityType: string, entityId: string, metadata: Record<string, unknown> = {}) {
  await c.query(
    "INSERT INTO audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)",
    [orgId, userId, action, entityType, entityId, JSON.stringify(metadata)],
  );
}
export async function withUser<T>(db: DatabaseService, user: AuthUser, fn: (c: PoolClient, userId: string) => Promise<T>): Promise<T> {
  return db.tx(async (c) => {
    await db.setFirebaseUid(c, user.uid);
    const r = await c.query(
      "INSERT INTO users(firebase_uid,email,display_name) VALUES($1,$2,$3) ON CONFLICT(firebase_uid) DO UPDATE SET email=EXCLUDED.email RETURNING id",
      [user.uid, user.email ?? null, user.name ?? null],
    );
    const userId = r.rows[0].id as string;
    await db.setUser(c, userId);
    return fn(c, userId);
  });
}
/** Membership checked in code first, then tenant context marked verified for RLS. */
export async function withOrg<T>(
  db: DatabaseService, user: AuthUser, rawOrgId: string, required: Role,
  fn: (c: PoolClient, userId: string, role: Role) => Promise<T>,
): Promise<T> {
  const orgId = uuidParam(rawOrgId, "organization id");
  return withUser(db, user, async (c, userId) => {
    const r = await c.query("SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2", [orgId, userId]);
    if (!r.rows[0]) throw new NotFoundException("Organization not found");
    const role = r.rows[0].role as Role;
    if (!hasRole(role, required)) throw new ForbiddenException(`Requires ${required}`);
    await db.setTenant(c, orgId, userId, true);
    return fn(c, userId, role);
  });
}
/**
 * Location visibility: owner/admin see every location; staff/read_only see
 * only assigned locations. Returns null for "all locations".
 */
export async function visibleLocationIds(c: PoolClient, orgId: string, userId: string, role: Role): Promise<string[] | null> {
  if (role === "owner" || role === "admin") return null;
  const r = await c.query("SELECT location_id FROM location_assignments WHERE organization_id=$1 AND user_id=$2", [orgId, userId]);
  return r.rows.map((x: any) => x.location_id as string);
}
export function assertLocationVisible(visible: string[] | null, locationId: string | null) {
  // Business-wide config (location_id NULL) applies to every location, so any
  // member may read/preview it; location-specific config needs assignment.
  if (visible !== null && locationId !== null && !visible.includes(locationId))
    throw new NotFoundException("Agent config not found");
}
