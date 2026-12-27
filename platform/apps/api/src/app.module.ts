import { Module } from "@nestjs/common";
import { HealthController } from "./health/health.controller";
import { DatabaseModule } from "./database/database.module";
import { OrganizationsModule } from "./organizations/organizations.module";
import { AdminController } from "./admin/admin.controller";
import { AgentConfigsModule } from "./agent-configs/agent-configs.module";
import { ConnectorsModule } from "./connectors/connectors.module";
import { ChannelsModule } from "./channels/channels.module";
import { V1Module } from "./v1/v1.module";
import { OnboardingModule } from "./onboarding/onboarding.module";
import { ProfileModule } from "./profile/profile.module";
@Module({ imports: [DatabaseModule, OrganizationsModule, AgentConfigsModule, ConnectorsModule, ChannelsModule, V1Module, OnboardingModule, ProfileModule], controllers: [HealthController, AdminController] })
export class AppModule {}
