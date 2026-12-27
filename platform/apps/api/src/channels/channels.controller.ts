import { Body, Controller, Get, Header, Headers, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { WIDGET_JS } from "./widget-script";
import type { AuthUser } from "@sheszo/contracts";
import { FirebaseAuthGuard } from "../auth/firebase-auth.guard";
import { BusinessEntitlementGuard } from "../auth/entitlement";
import { CurrentUser } from "../common/current-user.decorator";
import { ChannelsService } from "./channels.service";

/** Public channel gateway: widget key / webhook secret auth, no Firebase. */
@Controller()
export class ChannelGatewayController {
  constructor(private svc: ChannelsService) {}
  @Get("widget.js") @Header("content-type", "application/javascript") @Header("cache-control", "public, max-age=3600")
  widgetJs() { return WIDGET_JS; }
  @Get("widget/:publicKey/config")
  widgetConfig(@Param("publicKey") k: string) { return this.svc.widgetConfig(k); }
  @Post("widget/:publicKey/messages")
  widget(@Param("publicKey") k: string, @Body() b: unknown) { return this.svc.widgetMessage(k, b); }
  @Get("chat/:publicId/config")
  chatConfig(@Param("publicId") id: string) { return this.svc.publicChatConfig(id); }
  @Get("chat/:publicId/messages")
  chatMessages(@Param("publicId") id: string, @Query("session") session?: string) {
    return this.svc.publicChatMessages(id, session);
  }
  @Post("chat/:publicId/messages")
  chat(@Param("publicId") id: string, @Body() b: unknown) { return this.svc.publicChatMessage(id, b); }
  @Get("chat/:publicId") @Header("content-type", "text/html")
  chatPage(@Param("publicId") id: string, @Req() req: any) {
    const host = req.headers["x-forwarded-host"] ?? req.headers.host;
    const proto = req.headers["x-forwarded-proto"] ?? "https";
    const api = `${proto}://${host}/v1`;
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chat</title></head><body style="font-family:system-ui;margin:0;background:#f4f9fd"><script src="${api}/widget.js" data-sheszo-install="${id}" data-api="${api}" async></script><p style="padding:24px;color:#335">Tap Chat to start.</p></body></html>`;
  }
  @Post("channels/webhook/:endpointId")
  webhook(@Param("endpointId") id: string, @Headers("x-sheszo-secret") s: string | undefined, @Body() b: unknown) {
    return this.svc.webhookMessage(id, s, b);
  }
}

@UseGuards(FirebaseAuthGuard) @Controller("organizations/:orgId")
export class ChannelsController {
  constructor(private svc: ChannelsService) {}
  @UseGuards(BusinessEntitlementGuard)
  @Post("channel-endpoints") createEndpoint(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) { return this.svc.createEndpoint(u, o, b); }
  @Get("channel-endpoints") listEndpoints(@CurrentUser() u: AuthUser, @Param("orgId") o: string) { return this.svc.listEndpoints(u, o); }
  @Post("agent-configs/:configId/test-messages") testMessage(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("configId") id: string, @Body() b: unknown) { return this.svc.testMessage(u, o, id, b); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("conversations/:id/promote-test") promote(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("id") id: string) { return this.svc.promoteTestConversation(u, o, id); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("channel-endpoints/:endpointId/installation") install(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("endpointId") e: string, @Body() b: unknown, @Req() req: any) {
    const host = req.headers["x-forwarded-host"] ?? req.headers.host;
    const proto = req.headers["x-forwarded-proto"] ?? "https";
    return this.svc.createInstallation(u, o, e, b, process.env.PUBLIC_BASE_URL ?? `${proto}://${host}`);
  }
  @Get("channel-endpoints/:endpointId/installation") getInstall(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("endpointId") e: string, @Req() req: any) {
    const host = req.headers["x-forwarded-host"] ?? req.headers.host;
    const proto = req.headers["x-forwarded-proto"] ?? "https";
    return this.svc.getInstallation(u, o, e, process.env.PUBLIC_BASE_URL ?? `${proto}://${host}`);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Post("channel-endpoints/:endpointId/installation/verify") verifyInstall(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("endpointId") e: string, @Req() req: any) {
    const host = req.headers["x-forwarded-host"] ?? req.headers.host;
    const proto = req.headers["x-forwarded-proto"] ?? "https";
    return this.svc.verifyInstallation(u, o, e, process.env.PUBLIC_BASE_URL ?? `${proto}://${host}`);
  }
  @Post("channel-endpoints/:endpointId/simulate") simulate(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("endpointId") e: string, @Body() b: unknown) { return this.svc.simulate(u, o, e, b); }
  @UseGuards(BusinessEntitlementGuard)
  @Get("conversations") conversations(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Query("status") s?: string, @Query("includeTest") t?: string) { return this.svc.listConversations(u, o, s, t === "true"); }
  @UseGuards(BusinessEntitlementGuard)
  @Get("conversations/:id") conversation(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("id") id: string) { return this.svc.getConversation(u, o, id); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("conversations/:id/reply") reply(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("id") id: string, @Body() b: unknown) { return this.svc.reply(u, o, id, b); }
  @UseGuards(BusinessEntitlementGuard)
  @Patch("conversations/:id") updateConversation(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("id") id: string, @Body() b: unknown) { return this.svc.updateConversation(u, o, id, b); }
  @UseGuards(BusinessEntitlementGuard)
  @Get("leads") leads(@CurrentUser() u: AuthUser, @Param("orgId") o: string) { return this.svc.listLeads(u, o); }
  @UseGuards(BusinessEntitlementGuard)
  @Patch("leads/:id") updateLead(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("id") id: string, @Body() b: unknown) { return this.svc.updateLead(u, o, id, b); }
  @Get("bookings") bookings(@CurrentUser() u: AuthUser, @Param("orgId") o: string) { return this.svc.listBookings(u, o); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("bookings") createBooking(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) { return this.svc.createBooking(u, o, b); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("bookings/:id/cancel") cancelBooking(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("id") id: string) { return this.svc.cancelBooking(u, o, id); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("bookings/:id/reschedule") reschedule(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("id") id: string, @Body() b: unknown) { return this.svc.rescheduleBooking(u, o, id, b); }
  @UseGuards(BusinessEntitlementGuard)
  @Get("analytics") analytics(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Query("days") d?: string) { return this.svc.analytics(u, o, Number(d ?? 30)); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("workflows") createWorkflow(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) { return this.svc.createWorkflow(u, o, b); }
  @Get("workflows") workflows(@CurrentUser() u: AuthUser, @Param("orgId") o: string) { return this.svc.listWorkflows(u, o); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("workflows/:id/trigger") trigger(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("id") id: string, @Body() b: unknown) { return this.svc.triggerWorkflow(u, o, id, b); }
  @Get("workflow-runs") runs(@CurrentUser() u: AuthUser, @Param("orgId") o: string) { return this.svc.listWorkflowRuns(u, o); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("workflow-runs/process-due") processDue(@CurrentUser() u: AuthUser, @Param("orgId") o: string) { return this.svc.processDueWorkflowRuns(u, o); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("workflow-runs/:id/cancel") cancelRun(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("id") id: string) { return this.svc.cancelWorkflowRun(u, o, id); }
}
