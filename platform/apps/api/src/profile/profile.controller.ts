import { Body, Controller, Get, Patch, UseGuards } from "@nestjs/common";
import type { AuthUser } from "@sheszo/contracts";
import { FirebaseAuthGuard } from "../auth/firebase-auth.guard";
import { CurrentUser } from "../common/current-user.decorator";
import { ProfileService } from "./profile.service";
@UseGuards(FirebaseAuthGuard) @Controller("me")
export class ProfileController {
  constructor(private readonly svc: ProfileService) {}
  @Get() get(@CurrentUser() u: AuthUser) { return this.svc.getMe(u); }
  @Patch() update(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.updateMe(u, b); }
}
