import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
@Controller("health") export class HealthController {
  constructor(private db: DatabaseService) {}
  @Get() health() { return { status: "ok", service: "sheszo-api", phase: 1 }; }
  @Get("ready") async ready() {
    try { await this.db.ping(); return { status: "ready", database: "ok" }; }
    catch { throw new ServiceUnavailableException({ status: "not_ready", database: "unavailable" }); }
  }
}
