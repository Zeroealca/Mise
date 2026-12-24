import {
  applyDecorators,
  BadRequestException,
  Controller,
  Injectable,
  Get,
  HttpCode,
  NotFoundException,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBody,
  ApiCookieAuth,
  ApiHeader,
  ApiOkResponse,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import {
  sharingRequests,
  sharingResponses,
  type SharingRequest,
  sharingDocs,
} from "@mise/validation/sharing";
import {
  AuthService,
  SessionGuard,
  type AuthenticatedRequest,
} from "../auth/auth.module.js";
import { PrismaService } from "../database/prisma.module.js";
import { ProtocolGuard } from "./protocol.js";
import { SharingService } from "./sharing.service.js";
import { charge } from "./limits.js";

type Request = AuthenticatedRequest & {
  body?: unknown;
  query: Record<string, unknown>;
};
type Action = keyof typeof sharingRequests;
function command(action: Action, path: string) {
  const docs = sharingDocs(action);
  return applyDecorators(
    Post(path),
    HttpCode(200),
    ApiBody({ schema: docs.input }),
    ApiOkResponse({ schema: docs.output }),
  );
}
function list(action: "members" | "invites") {
  return applyDecorators(
    Get(action),
    ...["workspaceId", "membershipId", "cursor", "limit"].map((name, i) =>
      ApiQuery({ name, type: String, required: i < 2 }),
    ),
    ApiOkResponse({ schema: sharingDocs(action).output }),
  );
}

@Injectable()
export class SharingPolicy {
  readonly mode: "closed" | "restricted" | "active";
  constructor(auth: AuthService) {
    const mode =
      process.env.MISE_SHARING_MODE ?? (auth.policy ? "closed" : "active");
    if (mode !== "closed" && mode !== "restricted" && mode !== "active")
      throw new Error("Invalid MISE_SHARING_MODE");
    this.mode = mode;
  }
  effective(shared: boolean) {
    return this.mode === "closed" && shared ? "restricted" : this.mode;
  }
}

@ApiTags("Cocina")
@ApiCookieAuth()
@ApiHeader({ name: "X-Mise-Sync", required: true, description: "Protocolo 3" })
@ApiHeader({
  name: "X-Mise-Context",
  required: true,
  description: "Contexto de access",
})
@UseGuards(SessionGuard, ProtocolGuard)
@Controller("api/workspaces")
export class SharingController {
  constructor(
    private readonly service: SharingService,
    private readonly db: PrismaService,
    private readonly policy: SharingPolicy,
  ) {}

  private async authorizeMode(req: Request, key: Action) {
    if (this.policy.mode === "active") return;
    if (!["members", "invites", "revoke", "leave", "remove"].includes(key))
      throw new NotFoundException();
    if (this.policy.mode === "restricted") return;

    // A closed instance must still serve withdrawals, including after a
    // concurrent admission on another instance. Never cache this decision.
    const shared = await this.db.workspaceMember.findFirst({
      where: {
        userId: req.identity.id,
        workspace: { members: { some: { role: "MEMBER" } } },
      },
      select: { membershipId: true },
    });
    if (!shared) throw new NotFoundException();
  }

  private async run<K extends Action>(
    req: Request,
    key: K,
    execute: (
      actor: AuthenticatedRequest,
      input: SharingRequest<K>,
    ) => Promise<unknown>,
  ) {
    if (req.headers["x-mise-context"] !== req.context)
      throw new UnauthorizedException();
    await this.authorizeMode(req, key);
    const read = req.method === "GET";
    if (key === "accept" || key === "preview")
      await charge(this.db, req, "code");
    if (read) await charge(this.db, req, "list");
    if (
      read
        ? req.headers["transfer-encoding"] ||
          Number(req.headers["content-length"] ?? 0) > 0
        : req.url?.includes("?")
    )
      throw new BadRequestException();
    const parsed = sharingRequests[key].safeParse(read ? req.query : req.body);
    if (!parsed.success) throw new BadRequestException();
    const result = await execute.call(
      this.service,
      req,
      parsed.data as SharingRequest<K>,
    );
    return sharingResponses[key].parse(result);
  }
  @list("members") members(@Req() req: Request) {
    return this.run(req, "members", this.service.members);
  }
  @list("invites") invites(@Req() req: Request) {
    return this.run(req, "invites", this.service.invites);
  }
  @command("issue", "invites") issue(@Req() req: Request) {
    return this.run(req, "issue", this.service.issue);
  }
  @command("rename", "rename") rename(@Req() req: Request) {
    return this.run(req, "rename", this.service.rename);
  }
  @command("revoke", "invites/revoke") revoke(@Req() req: Request) {
    return this.run(req, "revoke", this.service.revoke);
  }
  @command("preview", "invites/preview") preview(@Req() req: Request) {
    return this.run(req, "preview", this.service.redeem);
  }
  @command("accept", "invites/accept") accept(@Req() req: Request) {
    return this.run(req, "accept", this.service.redeem);
  }
  @command("leave", "leave") leave(@Req() req: Request) {
    return this.run(req, "leave", this.service.withdraw);
  }
  @command("remove", "remove") remove(@Req() req: Request) {
    return this.run(req, "remove", this.service.withdraw);
  }
}
