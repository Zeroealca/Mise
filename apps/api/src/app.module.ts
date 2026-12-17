import { SyncModule } from "./sync/sync.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { WorkspacesModule } from "./workspaces/workspaces.module.js";
import { Controller, Get, Module } from "@nestjs/common";
import type { HealthResponse } from "@mise/types";
import { healthResponseSchema } from "@mise/validation";

@Controller("health")
class HealthController {
  @Get()
  check(): HealthResponse {
    return healthResponseSchema.parse({ status: "ok" });
  }
}

@Module({ controllers: [HealthController] })
export class AppModule {}

@Module({ imports: [AppModule, AuthModule, WorkspacesModule, SyncModule] })
export class ServerModule {}
