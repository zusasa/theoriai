import { Body, Controller, Delete, Get, Param, Patch, Post, Put, UseGuards } from "@nestjs/common";
import type { AuthUser } from "@sheszo/contracts";
import { FirebaseAuthGuard } from "../auth/firebase-auth.guard";
import { BusinessEntitlementGuard } from "../auth/entitlement";
import { CurrentUser } from "../common/current-user.decorator";
import { AgentConfigsService } from "./agent-configs.service";

@UseGuards(FirebaseAuthGuard) @Controller("business-presets")
export class BusinessPresetsController {
  constructor(private svc: AgentConfigsService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.svc.listPresets(u); }
  @Get(":vertical") get(@CurrentUser() u: AuthUser, @Param("vertical") v: string) { return this.svc.getPreset(u, v); }
}

@UseGuards(FirebaseAuthGuard) @Controller("organizations/:orgId/agent-configs")
export class AgentConfigsController {
  constructor(private svc: AgentConfigsService) {}
  @Post() create(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Body() b: unknown) { return this.svc.create(u, o, b); }
  @Get() list(@CurrentUser() u: AuthUser, @Param("orgId") o: string) { return this.svc.list(u, o); }
  @Get(":configId") get(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("configId") id: string) { return this.svc.get(u, o, id); }
  @Patch(":configId") update(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("configId") id: string, @Body() b: unknown) { return this.svc.update(u, o, id, b); }
  @Delete(":configId") remove(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("configId") id: string) { return this.svc.remove(u, o, id); }
  @Put(":configId/draft") draft(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("configId") id: string, @Body() b: unknown) { return this.svc.updateDraft(u, o, id, b); }
  @Get(":configId/versions") versions(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("configId") id: string) { return this.svc.listVersions(u, o, id); }
  @Get(":configId/versions/:versionId") version(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("configId") id: string, @Param("versionId") v: string) { return this.svc.getVersion(u, o, id, v); }
  @UseGuards(BusinessEntitlementGuard)
  @Post(":configId/publish") publish(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("configId") id: string) { return this.svc.publish(u, o, id); }
  @UseGuards(BusinessEntitlementGuard)
  @Post(":configId/rollback") rollback(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("configId") id: string, @Body() b: unknown) { return this.svc.rollback(u, o, id, b); }
  @Post(":configId/preview") preview(@CurrentUser() u: AuthUser, @Param("orgId") o: string, @Param("configId") id: string, @Body() b: unknown) { return this.svc.preview(u, o, id, b); }
}

@UseGuards(FirebaseAuthGuard) @Controller("businesses/:businessId/configuration")
export class BusinessConfigurationController {
  constructor(private svc: AgentConfigsService) {}
  @Get() get(@CurrentUser() u: AuthUser, @Param("businessId") b: string) { return this.svc.getBusinessConfiguration(u, b); }
  @Put("draft") draft(@CurrentUser() u: AuthUser, @Param("businessId") b: string, @Body() body: unknown) { return this.svc.putBusinessDraft(u, b, body); }
  @Post("preview") preview(@CurrentUser() u: AuthUser, @Param("businessId") b: string, @Body() body: unknown) { return this.svc.previewBusiness(u, b, body); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("publish") publish(@CurrentUser() u: AuthUser, @Param("businessId") b: string) { return this.svc.publishBusiness(u, b); }
}
@UseGuards(FirebaseAuthGuard) @Controller("agents/:agentId")
export class AgentsController {
  constructor(private svc: AgentConfigsService) {}
  @Get("versions") versions(@CurrentUser() u: AuthUser, @Param("agentId") a: string) { return this.svc.listAgentVersions(u, a); }
  @UseGuards(BusinessEntitlementGuard)
  @Post("rollback/:versionId") rollback(@CurrentUser() u: AuthUser, @Param("agentId") a: string, @Param("versionId") v: string) { return this.svc.rollbackAgent(u, a, v); }
}
