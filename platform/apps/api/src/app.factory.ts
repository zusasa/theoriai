import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { loadConfig } from "./config/env";
import { attachInboxWebSocket } from "./channels/inbox-ws";

/** Shared Nest app factory: local server, Cloud Functions, and tests. */
export async function createApp(): Promise<NestExpressApplication> {
  loadConfig(); // fail fast on invalid/missing config
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix("v1");
  app.enableShutdownHooks();
  app.enableCors({ origin: true }); // widget cross-origin; key auth + rate limit guard it
  app.useBodyParser("json", { limit: "256kb",
    verify: (req: any, _res: any, buf: Buffer) => { req.rawBody = buf.toString("utf8"); } });
  app.useBodyParser("urlencoded", { limit: "256kb", extended: false });
  app.getHttpAdapter().getInstance().disable("x-powered-by");
  await app.init();
  return app;
}
export { attachInboxWebSocket };
