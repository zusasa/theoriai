import { Module } from "@nestjs/common";
import { ChannelGatewayController, ChannelsController } from "./channels.controller";
import { ChannelsService } from "./channels.service";
@Module({ controllers: [ChannelGatewayController, ChannelsController], providers: [ChannelsService] })
export class ChannelsModule {}
