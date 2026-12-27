import { Body, Controller, Delete, Get, Param, Patch, Post, Put, UseGuards } from "@nestjs/common";
import type { AuthUser } from "@sheszo/contracts";
import { FirebaseAuthGuard } from "../auth/firebase-auth.guard";
import { BusinessEntitlementGuard } from "../auth/entitlement";
import { CurrentUser } from "../common/current-user.decorator";
import { OrganizationsService } from "./organizations.service";
@UseGuards(FirebaseAuthGuard) @Controller("organizations")
export class OrganizationsController {
  constructor(private svc: OrganizationsService) {}
  @Post() create(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.create(u, b); }
  @Get() list(@CurrentUser() u: AuthUser) { return this.svc.listMine(u); }
  @Get(":id") get(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.get(u, id); }
  @Post(":id/locations") createLocation(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.createLocation(u, id, b); }
  @Get(":id/locations") locations(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.listLocations(u, id); }
  @Get(":id/members") members(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.listMembers(u, id); }
  @Post("invitations/accept") accept(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.svc.acceptInvitation(u, b); }
  @Get(":id/invitations") invitations(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.svc.listInvitations(u, id); }
  @Delete(":id/invitations/:invitationId") revoke(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("invitationId") inv: string) { return this.svc.revokeInvitation(u, id, inv); }
  @UseGuards(BusinessEntitlementGuard)
  @Post(":id/invitations") invite(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.svc.invite(u, id, b); }
  @Patch(":id/members/:memberId") role(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("memberId") m: string, @Body() b: unknown) { return this.svc.updateMemberRole(u, id, m, b); }
  @Get(":id/members/:memberId/locations") assignments(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("memberId") m: string) { return this.svc.getLocationAssignments(u, id, m); }
  @Put(":id/members/:memberId/locations") setAssignments(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("memberId") m: string, @Body() b: unknown) { return this.svc.setLocationAssignments(u, id, m, b); }
}
