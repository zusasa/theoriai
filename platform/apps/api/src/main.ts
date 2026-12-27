import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { loadConfig } from "./config/env";
async function bootstrap() {
  const config = loadConfig(); // fail fast on invalid/missing config
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix("v1");
  app.enableShutdownHooks();
  app.useBodyParser("json", { limit: "256kb" });
  app.getHttpAdapter().getInstance().disable("x-powered-by");
  await app.listen(config.port, "0.0.0.0");
}
void bootstrap();
