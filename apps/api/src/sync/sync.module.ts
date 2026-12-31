import { ProtocolGuard } from "../workspaces/protocol.js";
import {
  BadRequestException,
  UnauthorizedException,
  Body,
  Controller,
  Get,
  Module,
  Post,
  Query,
  Req,
  UseGuards,
  HttpCode,
} from "@nestjs/common";
import {
  ApiBody,
  ApiHeader,
  ApiResponse,
  ApiCookieAuth,
  ApiOkResponse,
  ApiQuery,
  ApiGoneResponse,
  ApiTags,
} from "@nestjs/swagger";
import {
  sharedScopeSchema,
  sharedPullSchema,
  sharedPushSchema,
  makeSyncDocs,
} from "@mise/validation";
import {
  AuthModule,
  SessionGuard,
  type AuthenticatedRequest,
} from "../auth/auth.module.js";
import { PrismaModule } from "../database/prisma.module.js";
import { SyncService } from "./sync.service.js";
const syncDocs = makeSyncDocs();
@ApiHeader({
  name: "X-Mise-Side-Groups",
  required: false,
  description:
    "1 para acompañamientos sin categorías y conversión de varias secciones.",
})
@ApiHeader({
  name: "X-Mise-Pantry",
  required: false,
  description:
    "1 para movimientos inmutables de despensa. Solo create, máximo 58 000 bytes.",
})
@ApiHeader({
  name: "X-Mise-Links",
  required: false,
  description:
    "1 para acompañamientos y alias. La conversión agrupa de 1 a 19 altas de acompañamientos y al final el plato con el mismo conversionId.",
})
@ApiHeader({
  name: "X-Mise-Sections",
  required: false,
  description: "1 para leer recetas y fichas con secciones",
})
@ApiHeader({
  name: "X-Mise-Sync",
  required: true,
  description: "Protocolo 3 con membershipId obligatorio",
})
@ApiHeader({
  name: "X-Mise-Context",
  required: true,
  description: "Contexto obtenido en /api/workspaces/access",
})
@ApiResponse({
  status: 426,
  description: "Actualiza el cliente antes de sincronizar",
})
@ApiResponse({ status: 401, description: "Sesión inválida o sustituida" })
@ApiResponse({ status: 403, description: "Permisos insuficientes" })
@ApiResponse({ status: 409, description: "Autorización de cocina obsoleta" })
@ApiResponse({ status: 404, description: "Espacio inaccesible" })
@ApiTags("Sync")
@ApiCookieAuth()
@UseGuards(SessionGuard, ProtocolGuard)
@Controller("api/sync")
class SyncController {
  constructor(private readonly service: SyncService) {}
  private scope(req: AuthenticatedRequest, data: { membershipId: string }) {
    return {
      session: { sessionId: req.sessionId, expiresAt: req.expiresAt },
      membershipId: data.membershipId,
      supportsSideGroups: req.headers["x-mise-side-groups"] === "1",
      supportsPantry: req.headers["x-mise-pantry"] === "1",
      supportsLinks: req.headers["x-mise-links"] === "1",
      supportsSections: req.headers["x-mise-sections"] === "1",
    };
  }
  private check(req: AuthenticatedRequest) {
    if (req.headers["x-mise-context"] !== req.context)
      throw new UnauthorizedException();
  }
  @Get("bootstrap")
  @ApiQuery({
    name: "membershipId",
    type: String,
    required: true,
    description: "UUID obligatorio para protocolo 3",
  })
  @ApiQuery({ name: "workspaceId", type: String })
  @ApiOkResponse({ schema: syncDocs.page })
  bootstrap(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    this.check(req);
    const parsed = sharedScopeSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException();
    return this.service.read(
      req.identity.id,
      parsed.data.workspaceId,
      undefined,
      this.scope(req, parsed.data),
    );
  }
  @Get("pull")
  @ApiQuery({
    name: "membershipId",
    type: String,
    required: true,
    description: "UUID obligatorio para protocolo 3",
  })
  @ApiQuery({ name: "workspaceId", type: String })
  @ApiQuery({ name: "cursor", type: String })
  @ApiQuery({
    name: "limit",
    required: false,
    type: Number,
    description: "1–100",
  })
  @ApiGoneResponse({ description: "Repetir bootstrap conservando la outbox" })
  @ApiOkResponse({ schema: syncDocs.page })
  pull(@Req() req: AuthenticatedRequest, @Query() query: unknown) {
    this.check(req);
    const parsed = sharedPullSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException();
    return this.service.read(
      req.identity.id,
      parsed.data.workspaceId,
      parsed.data,
      this.scope(req, parsed.data),
    );
  }
  @Post("push")
  @ApiHeader({
    name: "X-Mise-Plan",
    required: false,
    description:
      "1 para un plan aislado de hasta 1 000 000 bytes. Fechas YYYY-MM-DD. Cada entrada referencia snapshots por índice. missing-source requiere sincronizar las dependencias.",
  })
  @HttpCode(200)
  @ApiBody({
    schema: syncDocs.push,
    description:
      "Hasta 20 operaciones independientes, una por agregado. format 1, entity registrada, create/update/delete/restore. shopping guarda un producto por intervalo con listId derivado, bought exacto en g, ml o unidad propia, o booleano sin cantidad. Solo los manuales admiten delete. recipe admite sections con id, name y position, y sectionId opcional en cada línea y paso. Incluye pasos e ingredientes en orden desde posición 0. ingredient exige normalizedName en NFC, minúsculas y espacios simples. Enviar altas de ingredientes antes de recetas. Solo delete lleva payload nulo. Cantidad decimal o fracción positiva, null para taste. Rechazos duplicate, missing-ingredient e in-use conservan el recibo",
  })
  @ApiOkResponse({ schema: syncDocs.results })
  push(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    this.check(req);
    const parsed = sharedPushSchema.safeParse(body);
    if (
      !parsed.success ||
      (req.headers["x-mise-plan"] === "1" &&
        (parsed.data.operations.length !== 1 ||
          parsed.data.operations[0]?.entity !== "plan"))
    )
      throw new BadRequestException();
    return this.service.push(
      req.identity.id,
      parsed.data.workspaceId,
      parsed.data.operations,
      this.scope(req, parsed.data),
    );
  }
}
@Module({
  imports: [AuthModule, PrismaModule],
  providers: [SyncService],
  controllers: [SyncController],
})
export class SyncModule {}
