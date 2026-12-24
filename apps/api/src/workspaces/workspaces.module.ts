import { SharingController, SharingPolicy } from "./sharing.controller.js";
import { SharingService } from "./sharing.service.js";
import { retryTransaction, resolveActive } from "./active.js";
import { ProtocolGuard } from "./protocol.js";
import { sharedProtocol, sharedAccessSchema } from "@mise/validation";
import {
  Controller,
  Get,
  Module,
  Injectable,
  Req,
  UseGuards,
  NotFoundException,
} from "@nestjs/common";
import {
  ApiHeader,
  ApiExcludeEndpoint,
  ApiResponse,
  ApiCookieAuth,
  ApiOkResponse,
} from "@nestjs/swagger";
import { workspaceSchema } from "@mise/validation";
import {
  AuthModule,
  SessionGuard,
  type AuthenticatedRequest,
} from "../auth/auth.module.js";
import { PrismaModule, PrismaService } from "../database/prisma.module.js";

@Injectable()
export class WorkspaceAccess {
  constructor(private readonly db: PrismaService) {}
  async current(req: AuthenticatedRequest) {
    return retryTransaction(this.db, (tx) =>
      resolveActive(tx, req.identity.id, false, req),
    );
  }
}
@Controller("api/workspaces")
@UseGuards(SessionGuard, ProtocolGuard)
@ApiHeader({ name: "X-Mise-Sync", required: true, description: "Protocolo 3" })
@ApiResponse({ status: 426, description: "Actualización requerida" })
@ApiCookieAuth()
class WorkspacesController {
  constructor(
    private readonly access: WorkspaceAccess,
    private readonly policy: SharingPolicy,
  ) {}
  @Get("access")
  @ApiOkResponse({
    description:
      "Cocina activa y sesión. X-Mise-Sync 3 añade membershipId, hasOtherMembers y grantExpiresAt",
  })
  async accessInfo(@Req() req: AuthenticatedRequest) {
    const active = await this.access.current(req);
    const common = {
      user: req.identity,
      expiresAt: req.expiresAt,
      context: req.context,
    };
    const workspace = workspaceSchema.parse(active);

    const grantExpiresAt =
      active.role === "OWNER"
        ? req.expiresAt
        : new Date(
            Math.min(Date.parse(req.expiresAt), Date.now() + 86400000),
          ).toISOString();
    return sharedAccessSchema.parse({
      ...common,
      workspace: {
        ...workspace,
        membershipId: active.membershipId,
        hasOtherMembers: active.hasOtherMembers,
        sharingMode: this.policy.effective(active.hasOtherMembers),
      },
      grantExpiresAt,
      protocol: sharedProtocol,
    });
  }
  @Get(["", "personal", ":id"])
  @ApiExcludeEndpoint()
  retired() {
    throw new NotFoundException();
  }
}
@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [SharingController, WorkspacesController],
  providers: [SharingPolicy, WorkspaceAccess, SharingService],
  exports: [WorkspaceAccess],
})
export class WorkspacesModule {}
