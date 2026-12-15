import {
  Controller,
  Get,
  Module,
  Injectable,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
  NotFoundException,
  ForbiddenException,
} from "@nestjs/common";
import { ApiCookieAuth, ApiOkResponse } from "@nestjs/swagger";
import { workspaceSchema } from "@mise/validation";
import type { Workspace } from "@mise/types";
import {
  AuthModule,
  SessionGuard,
  type AuthenticatedRequest,
} from "../auth/auth.module.js";
import { PrismaModule, PrismaService } from "../database/prisma.module.js";

const select = {
  role: true,
  workspace: { select: { id: true, name: true } },
} as const;
function summary(member: {
  role: Workspace["role"];
  workspace: Pick<Workspace, "id" | "name">;
}) {
  return workspaceSchema.parse({ ...member.workspace, role: member.role });
}
@Injectable()
export class WorkspaceAccess {
  constructor(private readonly db: PrismaService) {}
  async list(userId: string) {
    return (
      await this.db.workspaceMember.findMany({ where: { userId }, select })
    ).map(summary);
  }
  async require(
    userId: string,
    target: "personal" | { id: string },
    permission: "read" | "owner" = "read",
  ) {
    const member = await this.db.workspaceMember.findFirst({
      where: {
        userId,
        ...(target === "personal"
          ? { workspace: { personalOwnerId: userId } }
          : { workspaceId: target.id }),
      },
      select,
    });
    if (!member) throw new NotFoundException();
    if (permission === "owner" && member.role !== "OWNER")
      throw new ForbiddenException();
    return summary(member);
  }
}
const schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    name: { type: "string" },
    role: { type: "string", enum: ["OWNER", "MEMBER"] },
  },
};
@Controller("api/workspaces")
@UseGuards(SessionGuard)
@ApiCookieAuth()
class WorkspacesController {
  constructor(private readonly access: WorkspaceAccess) {}
  @Get()
  @ApiOkResponse({ schema: { type: "array", items: schema } })
  list(@Req() req: AuthenticatedRequest) {
    return this.access.list(req.identity.id);
  }
  @Get("personal")
  @ApiOkResponse({ schema })
  personal(@Req() req: AuthenticatedRequest) {
    return this.access.require(req.identity.id, "personal", "owner");
  }
  @Get(":id")
  @ApiOkResponse({ schema })
  one(
    @Req() req: AuthenticatedRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.access.require(req.identity.id, { id });
  }
}
@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [WorkspacesController],
  providers: [WorkspaceAccess],
  exports: [WorkspaceAccess],
})
export class WorkspacesModule {}
