import { Controller, Get, UseGuards } from "@nestjs/common";
import type { AuthUser } from "@sheszo/contracts";
import { FirebaseAuthGuard } from "../auth/firebase-auth.guard";
import { PlatformAdminGuard } from "../auth/platform-admin";
import { CurrentUser } from "../common/current-user.decorator";
@UseGuards(FirebaseAuthGuard, PlatformAdminGuard) @Controller("admin")
export class AdminController {
  @Get("me") me(@CurrentUser() u: AuthUser) { return { email: u.email, platformAdmin: true }; }
}
