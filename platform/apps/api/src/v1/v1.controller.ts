import {
  Body, Controller, Get, Header, Headers, Param, Patch, Post, Query, Req, UseGuards,
} from "@nestjs/common";
import type { AuthUser } from "@sheszo/contracts";
import { FirebaseAuthGuard } from "../auth/firebase-auth.guard";
import { BusinessEntitlementGuard } from "../auth/entitlement";
import { PlatformAdminGuard } from "../auth/platform-admin";
import { CurrentUser } from "../common/current-user.decorator";
import { V1Service } from "./v1.service";

/** Provider webhooks: signature auth (Twilio/Stripe), no Firebase. */
@Controller()
export class ProviderWebhookController {
  constructor(private svc: V1Service) {}
  @Post("channels/twilio/:endpointId")
  @Header("content-type", "text/xml")
  twilio(@Param("endpointId") id: string, @Body() b: Record<string, string>,
    @Headers("x-twilio-signature") sig: string | undefined, @Req() req: any) {
    const host = req.headers["x-forwarded-host"] ?? req.headers.host;
    const proto = req.headers["x-forwarded-proto"] ?? "https";
    return this.svc.twilioWebhook(id, b ?? {}, sig, `${proto}://${host}${req.originalUrl}`);
  }
  @Post("billing/stripe/webhook")
  stripe(@Req() req: any, @Headers("stripe-signature") sig: string | undefined) {
    return this.svc.stripeWebhook(String(req.rawBody ?? ""), sig);
  }
}

@UseGuards(FirebaseAuthGuard) @Controller("organizations/:orgId")
export class V1Controller {
  constructor(private svc: V1Service) {}
  @UseGuards(BusinessEntitlementGuard)
  @Patch("pause") pauseOrg(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) {
    return this.svc.pauseOrganization(u, o, b);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Patch("agent-configs/:id/pause") pauseAgent(@CurrentUser() u: AuthUser, @Param("orgId") o: string,
    @Param("id") id: string, @Body() b: unknown) { return this.svc.pauseAgent(u, o, id, b); }
  @UseGuards(BusinessEntitlementGuard)
  @Patch("channel-endpoints/:id/pause") pauseChannel(@CurrentUser() u: AuthUser, @Param("orgId") o: string,
    @Param("id") id: string, @Body() b: unknown) { return this.svc.pauseChannel(u, o, id, b); }
  @UseGuards(BusinessEntitlementGuard)
  @Patch("workflows/:id/pause") pauseWorkflow(@CurrentUser() u: AuthUser, @Param("orgId") o: string,
    @Param("id") id: string, @Body() b: unknown) { return this.svc.pauseWorkflow(u, o, id, b); }
  @Get("sms-opt-outs") optOuts(@CurrentUser() u: AuthUser, @Param("orgId") o: string) {
    return this.svc.listOptOuts(u, o);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Post("sms-opt-outs") addOptOut(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) {
    return this.svc.addOptOut(u, o, b);
  }
  @Get("subscription") subscription(@CurrentUser() u: AuthUser, @Param("orgId") o: string) {
    return this.svc.getSubscription(u, o);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Post("billing/checkout") checkout(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) {
    return this.svc.createCheckout(u, o, b);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Post("outbox/process") processOutbox(@CurrentUser() u: AuthUser, @Param("orgId") o: string) {
    return this.svc.processOutbox(u, o);
  }
  @Get("monitoring") monitoring(@CurrentUser() u: AuthUser, @Param("orgId") o: string,
    @Query("days") d?: string) { return this.svc.monitoring(u, o, Number(d ?? 7)); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("capability-reviews") requestReview(@CurrentUser() u: AuthUser, @Param("orgId") o: string,
    @Body() b: unknown) { return this.svc.requestReview(u, o, b); }
  @Get("capability-reviews") reviews(@CurrentUser() u: AuthUser, @Param("orgId") o: string) {
    return this.svc.listReviews(u, o);
  }
}

@UseGuards(FirebaseAuthGuard, PlatformAdminGuard) @Controller("admin")
export class V1AdminController {
  constructor(private svc: V1Service) {}
  @Get("capability-reviews") reviews(@Query("status") s?: string) {
    return this.svc.adminListReviews(s);
  }
  @Post("capability-reviews/:id/decide") decide(@CurrentUser() u: AuthUser,
    @Param("id") id: string, @Body() b: unknown) { return this.svc.adminDecideReview(u, id, b); }
  @Get("organizations/:orgId/monitoring") monitoring(@Param("orgId") o: string,
    @Query("days") d?: string) { return this.svc.adminMonitoring(o, Number(d ?? 7)); }
}
