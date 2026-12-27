import { Module } from "@nestjs/common";
import {
  ConnectorsController, ConnectorToolsController, IntegrationCatalogController, GoogleOAuthCallbackController,
} from "./connectors.controller";
import { ConnectorsService } from "./connectors.service";
@Module({
  controllers: [IntegrationCatalogController, ConnectorToolsController, GoogleOAuthCallbackController, ConnectorsController],
  providers: [ConnectorsService], exports: [ConnectorsService],
})
export class ConnectorsModule {}
