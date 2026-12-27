import { Module } from "@nestjs/common";
import { HealthController } from "./health/health.controller";
import { DatabaseModule } from "./database/database.module";
import { OrganizationsModule } from "./organizations/organizations.module";
import { AdminController } from "./admin/admin.controller";
@Module({ imports: [DatabaseModule, OrganizationsModule], controllers: [HealthController, AdminController] })
export class AppModule {}
