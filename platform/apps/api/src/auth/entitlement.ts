import {
  CanActivate, ExecutionContext, ForbiddenException, Injectable,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";

/**
 * Entitlements: personal/basic = profile, Community, Blog, Live Test Chat
 * demo, Admin Studio preview/draft, Integration Center browse.
 * Business upgrade required = publish, live installation, real inbox,
 * live connectors/executions, bookings, workflows, analytics, invites,
 * SMS/billing. Enforced server-side here, not just hidden in the UI.
 * Entitlement belongs to the organization: its owner must be a business
 * account (legacy owners with no account_type count as business) or the
 * org must hold a trial/active subscription. A personal-account employee
 * of a business org keeps access through the org.
 */
export function isBusinessEntitled(input: {
  ownerAccountType?: string | null;
  subscriptionStatus?: string | null;
}): boolean {
  if (input.subscriptionStatus === "trial" || input.subscriptionStatus === "active")
    return true;
  return input.ownerAccountType !== "personal";
}
export const upgradeRequired = (feature: string) => new ForbiddenException({
  code: "upgrade_required",
  message: `Upgrade to a business account to use ${feature}. Your account, profile, and drafts are preserved.`,
  feature,
});

@Injectable() export class BusinessEntitlementGuard implements CanActivate {
  constructor(private db: DatabaseService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const user = req.user;
    if (!user) throw new ForbiddenException("Sign in required");
    const p = req.params ?? {};
    return this.db.tx(async (c) => {
      await this.db.setFirebaseUid(c, user.uid);
      const u = await c.query(
        `INSERT INTO users(firebase_uid,email,display_name) VALUES($1,$2,$3)
         ON CONFLICT(firebase_uid) DO UPDATE SET email=EXCLUDED.email RETURNING id,account_type`,
        [user.uid, user.email ?? null, user.name ?? null]);
      const userId = u.rows[0].id as string;
      await this.db.setUser(c, userId);
      // Resolve organization from route params.
      let orgId: string | null = p.orgId ?? null;
      if (!orgId && p.businessId) {
        const r = await c.query(
          "SELECT organization_id FROM businesses WHERE id=$1", [p.businessId]).catch(() => ({ rows: [] }));
        orgId = r.rows[0]?.organization_id ?? null;
      }
      if (!orgId && p.agentId) {
        const r = await c.query(
          "SELECT organization_id FROM agent_configs WHERE id=$1", [p.agentId]).catch(() => ({ rows: [] }));
        orgId = r.rows[0]?.organization_id ?? null;
      }
      if (!orgId && p.id && req.url?.includes("/organizations/")) orgId = p.id;
      if (!orgId) {
        // No org context: personal account cannot use business features.
        if (u.rows[0].account_type === "personal") throw upgradeRequired("this feature");
        return true;
      }
      const member = await c.query(
        "SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2",
        [orgId, userId]);
      if (!member.rows[0]) return true; // service returns 404; don't leak existence
      await this.db.setTenant(c, orgId, userId, true);
      const owner = await c.query(
        `SELECT u.account_type FROM organization_members m
         JOIN users u ON u.id=m.user_id
         WHERE m.organization_id=$1 AND m.role='owner' LIMIT 1`, [orgId]);
      const sub = await c.query(
        `SELECT status FROM subscriptions WHERE organization_id=$1
         AND status IN ('trial','active') LIMIT 1`, [orgId]).catch(() => ({ rows: [] }));
      if (!isBusinessEntitled({
        ownerAccountType: owner.rows[0]?.account_type ?? null,
        subscriptionStatus: sub.rows[0]?.status ?? null,
      })) throw upgradeRequired("this business feature");
      return true;
    });
  }
}
