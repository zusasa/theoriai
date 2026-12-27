import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import type { AuthUser } from "@sheszo/contracts";
/**
 * Platform-admin allowlist from PLATFORM_ADMIN_EMAILS (comma-separated).
 * Only complete, valid email addresses count; incomplete entries (e.g. a
 * missing domain) are ignored and grant nothing. Requires a verified
 * Firebase email claim — an unverified matching email is not admin.
 */
export function platformAdminEmails(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",").map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
}
export function isPlatformAdmin(user: AuthUser | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!user?.email || user.emailVerified !== true) return false;
  return platformAdminEmails(env).includes(user.email.trim().toLowerCase());
}
/** Guard for platform-admin routes; use after FirebaseAuthGuard. */
@Injectable() export class PlatformAdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const user = ctx.switchToHttp().getRequest().user as AuthUser | undefined;
    if (!isPlatformAdmin(user)) throw new ForbiddenException("Platform admin only");
    return true;
  }
}
