import { Body, Controller, Get, Param, Post, Put, Req, UseGuards } from "@nestjs/common";
import type { AuthUser } from "@sheszo/contracts";
import { FirebaseAuthGuard } from "../auth/firebase-auth.guard";
import { BusinessEntitlementGuard } from "../auth/entitlement";
import { CurrentUser } from "../common/current-user.decorator";
import { OnboardingService } from "./onboarding.service";
const baseOf = (req: any) => process.env.PUBLIC_BASE_URL ??
  `${req.headers["x-forwarded-proto"] ?? "https"}://${req.headers["x-forwarded-host"] ?? req.headers.host}`;
@UseGuards(FirebaseAuthGuard) @Controller("onboarding")
export class OnboardingController {
  constructor(private svc: OnboardingService) {}
  @Get() get(@CurrentUser() u: AuthUser) { return this.svc.get(u); }
  @Post("start") start(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.start(u, b); }
  @Put("step") step(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.saveStep(u, b); }
  @Post("business") business(@CurrentUser() u: AuthUser, @Body() b: unknown, @Req() req: any) {
    return this.svc.createBusiness(u, b, baseOf(req));
  }
  @Put("account-type") accountType(@CurrentUser() u: AuthUser, @Body() b: unknown) {
    return this.svc.setAccountType(u, b);
  }
  @Put("personal-profile") personalProfile(@CurrentUser() u: AuthUser, @Body() b: unknown) {
    return this.svc.savePersonalProfile(u, b);
  }
  @Post("complete") complete(@CurrentUser() u: AuthUser) { return this.svc.complete(u); }
}
@UseGuards(FirebaseAuthGuard) @Controller("organizations/:orgId")
export class InstallationPublishController {
  constructor(private svc: OnboardingService) {}
  @Post("channel-endpoints/:endpointId/installation/publish")
  @UseGuards(BusinessEntitlementGuard)
  publish(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("endpointId") e: string) {
    return this.svc.publishInstallation(u, o, e);
  }
}
