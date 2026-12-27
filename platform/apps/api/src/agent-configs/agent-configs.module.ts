import { Module } from "@nestjs/common";
import { AgentConfigsController, AgentsController, BusinessConfigurationController, BusinessPresetsController } from "./agent-configs.controller";
import { AgentConfigsService } from "./agent-configs.service";
@Module({ controllers: [BusinessPresetsController, AgentConfigsController, BusinessConfigurationController, AgentsController], providers: [AgentConfigsService] })
export class AgentConfigsModule {}
