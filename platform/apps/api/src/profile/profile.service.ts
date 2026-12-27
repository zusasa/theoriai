import { BadRequestException, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { AuthUser } from "@sheszo/contracts";
import { DatabaseService } from "../database/database.service";
import { parseBody, withUser } from "../common/tenant";

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  avatarUrl: z.string().trim().url().max(2048)
    .refine((u) => u.startsWith("https://"), "avatarUrl must be https")
    .nullable().optional(),
}).strict().refine((v) => v.displayName !== undefined || v.avatarUrl !== undefined,
  "Provide displayName and/or avatarUrl");

/** Own-profile only: every query is scoped to the authenticated user's row. */
@Injectable()
export class ProfileService {
  constructor(private readonly db: DatabaseService) {}

  async getMe(user: AuthUser) {
    return withUser(this.db, user, async (c, userId) => {
      const me = (await c.query(
        "SELECT id,email,display_name,avatar_url,created_at FROM users WHERE id=$1", [userId],
      )).rows[0];
      // Memberships the user belongs to (own-membership RLS path via user id).
      const memberships = (await c.query(
        `SELECT m.organization_id,o.name AS organization_name,m.role,
                b.id AS business_id,b.name AS business_name
           FROM organization_members m
           JOIN organizations o ON o.id=m.organization_id
           LEFT JOIN businesses b ON b.organization_id=o.id
          WHERE m.user_id=$1 ORDER BY m.created_at`, [userId],
      )).rows;
      return {
        id: me.id, email: me.email ?? user.email ?? null,
        displayName: me.display_name ?? user.name ?? null,
        avatarUrl: me.avatar_url ?? null,
        emailVerified: user.emailVerified === true,
        sessionType: "firebase",
        memberships: memberships.map((m: any) => ({
          organizationId: m.organization_id, organizationName: m.organization_name,
          businessId: m.business_id, businessName: m.business_name, role: m.role,
        })),
        createdAt: me.created_at,
      };
    });
  }

  async updateMe(user: AuthUser, body: unknown) {
    const input = parseBody(updateProfileSchema, body);
    return withUser(this.db, user, async (c, userId) => {
      const r = await c.query(
        `UPDATE users SET
           display_name=COALESCE($2,display_name),
           avatar_url=CASE WHEN $3::boolean THEN $4 ELSE avatar_url END,
           updated_at=now()
         WHERE id=$1 RETURNING id,email,display_name,avatar_url`,
        [userId, input.displayName ?? null, input.avatarUrl !== undefined, input.avatarUrl ?? null],
      );
      if (!r.rows[0]) throw new BadRequestException("Profile not found");
      const me = r.rows[0];
      return { id: me.id, email: me.email, displayName: me.display_name, avatarUrl: me.avatar_url };
    });
  }
}
