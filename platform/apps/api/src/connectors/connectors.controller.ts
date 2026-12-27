import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import type { AuthUser } from "@sheszo/contracts";
import { FirebaseAuthGuard } from "../auth/firebase-auth.guard";
import { BusinessEntitlementGuard } from "../auth/entitlement";
import { CurrentUser } from "../common/current-user.decorator";
import { ConnectorsService } from "./connectors.service";

@UseGuards(FirebaseAuthGuard) @Controller("integration-catalog")
export class IntegrationCatalogController {
  constructor(private svc: ConnectorsService) {}
  @Get() catalog(@CurrentUser() u: AuthUser) { return this.svc.listIntegrationCatalog(u); }
}
@UseGuards(FirebaseAuthGuard) @Controller("connector-tools")
export class ConnectorToolsController {
  constructor(private svc: ConnectorsService) {}
  @Get() catalog(@CurrentUser() u: AuthUser) { return this.svc.listCatalog(u); }
}

/** Provider redirect target: authenticated by the single-use OAuth state secret. */
@Controller("connectors/oauth/google")
export class GoogleOAuthCallbackController {
  constructor(private svc: ConnectorsService) {}
  @Get("callback") callback(@Query("code") code?: string, @Query("state") state?: string) {
    return this.svc.oauthCallback(code, state);
  }
}

@UseGuards(FirebaseAuthGuard) @Controller("organizations/:orgId")
export class ConnectorsController {
  constructor(private svc: ConnectorsService) {}
  @UseGuards(BusinessEntitlementGuard)
  @Get("tools") tools(@CurrentUser() u: AuthUser, @Param("orgId") o: string,
    @Query("agentConfigId") a?: string, @Query("locationId") l?: string) {
    return this.svc.listGrantedTools(u, o, a, l);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Post("connections") createConnection(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) {
    return this.svc.createConnection(u, o, b);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Get("connections") listConnections(@CurrentUser() u: AuthUser, @Param("orgId") o: string) {
    return this.svc.listConnections(u, o);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Get("connections/:connectionId") getConnection(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("connectionId") id: string) {
    return this.svc.getConnection(u, o, id);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Patch("connections/:connectionId") updateConnection(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("connectionId") id: string, @Body() b: unknown) {
    return this.svc.updateConnection(u, o, id, b);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Delete("connections/:connectionId") deleteConnection(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("connectionId") id: string) {
    return this.svc.deleteConnection(u, o, id);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Post("connections/oauth/start") startOAuth(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) {
    return this.svc.startOAuth(u, o, b);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Post("connection-grants") createGrant(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) {
    return this.svc.createGrant(u, o, b);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Get("connection-grants") listGrants(@CurrentUser() u: AuthUser, @Param("orgId") o: string) {
    return this.svc.listGrants(u, o);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Patch("connection-grants/:grantId") updateGrant(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("grantId") id: string, @Body() b: unknown) {
    return this.svc.updateGrant(u, o, id, b);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Delete("connection-grants/:grantId") deleteGrant(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("grantId") id: string) {
    return this.svc.deleteGrant(u, o, id);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Post("executions") execute(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) {
    return this.svc.execute(u, o, b);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Get("executions") listExecutions(@CurrentUser() u: AuthUser, @Param("orgId") o: string) {
    return this.svc.listExecutions(u, o);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Get("executions/:executionId") getExecution(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("executionId") id: string) {
    return this.svc.getExecution(u, o, id);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Get("approvals") listApprovals(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Query("status") s?: string) {
    return this.svc.listApprovals(u, o, s);
  }
  @UseGuards(BusinessEntitlementGuard)
  @Post("approvals/:approvalId/decide") decideApproval(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("approvalId") id: string, @Body() b: unknown) {
    return this.svc.decideApproval(u, o, id, b);
  }
}
