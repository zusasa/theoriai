import "reflect-metadata";
import { createApp, attachInboxWebSocket } from "./app.factory";
import { loadConfig } from "./config/env";
async function bootstrap() {
  const config = loadConfig();
  const app = await createApp();
  const server = await app.listen(config.port, "0.0.0.0");
  attachInboxWebSocket(server as never);
}
void bootstrap();
