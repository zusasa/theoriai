import { Module } from "@nestjs/common";
import { ChannelsModule } from "../channels/channels.module";
import { ProviderWebhookController, V1AdminController, V1Controller } from "./v1.controller";
import { V1Service } from "./v1.service";
@Module({
  imports: [ChannelsModule],
  controllers: [ProviderWebhookController, V1Controller, V1AdminController],
  providers: [V1Service],
})
export class V1Module {}
