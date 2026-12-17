import { createHash, randomUUID } from "node:crypto";
import {
  Controller,
  Get,
  Injectable,
  Module,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { ApiCookieAuth, ApiOkResponse } from "@nestjs/swagger";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import type { IncomingMessage } from "node:http";
import type { Identity } from "@mise/types";
import { identitySchema, userNameSchema } from "@mise/validation";
import { PrismaModule, PrismaService } from "../database/prisma.module.js";

function createAuth(db: PrismaService) {
  const {
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: baseURL,
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
  } = process.env;
  if (
    !secret ||
    secret.length < 32 ||
    !baseURL ||
    new URL(baseURL).origin !== baseURL ||
    (process.env.NODE_ENV === "production" && !baseURL.startsWith("https://"))
  )
    throw new Error("Invalid server authentication configuration");
  return betterAuth({
    baseURL,
    secret,
    plugins: [
      {
        id: "mise-continuity",
        async onResponse(response, ctx) {
          const session = ctx.authCookies.sessionToken.name;
          const update = response.headers
            .getSetCookie()
            .findLast((value) => value.startsWith(session + "="));
          if (!update) return;
          const secure = baseURL.startsWith("https:");
          const name = secure ? "__Host-mise-continuity" : "mise-continuity";
          const maxAge = update.match(/;\s*Max-Age=(\d+)/i)?.[1];
          const clearing = update.startsWith(session + "=;") || maxAge === "0";
          response.headers.append(
            "Set-Cookie",
            name +
              "=" +
              (clearing ? "" : randomUUID()) +
              "; Path=/; SameSite=Lax" +
              (secure ? "; Secure" : "") +
              (clearing ? "; Max-Age=0" : maxAge ? "; Max-Age=" + maxAge : ""),
          );
        },
      },
    ],
    trustedOrigins: [baseURL],
    logger: { disabled: true },
    database: prismaAdapter(db, { provider: "postgresql", transaction: true }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) =>
            userNameSchema.safeParse(user.name).success
              ? { data: { ...user, name: user.name.trim() } }
              : false,
        },
      },
    },
    account: {
      accountLinking: { enabled: false, disableImplicitLinking: true },
      encryptOAuthTokens: true,
    },
    socialProviders:
      clientId && clientSecret ? { google: { clientId, clientSecret } } : {},
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 5 },
      },
    },
    advanced: {
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: ["x-mise-ip"] },
      useSecureCookies: baseURL.startsWith("https://"),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    },
  });
}

@Injectable()
export class AuthService {
  readonly auth: ReturnType<typeof createAuth>;
  readonly handle: ReturnType<typeof toNodeHandler>;
  constructor(db: PrismaService) {
    this.auth = createAuth(db);
    this.handle = toNodeHandler(this.auth);
  }
}

export type AuthenticatedRequest = IncomingMessage & {
  identity: Identity;
  expiresAt: string;
  context: string;
};
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly service: AuthService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const session = await this.service.auth.api
      .getSession({ headers: fromNodeHeaders(req.headers) })
      .catch(() => {
        throw new ServiceUnavailableException();
      });
    if (!session) throw new UnauthorizedException();
    req.context = createHash("sha256").update(session.session.id).digest("hex");
    req.expiresAt = session.session.expiresAt.toISOString();
    req.identity = identitySchema.parse(session.user);
    return true;
  }
}

@Controller("api")
class IdentityController {
  @Get("providers")
  @ApiOkResponse({
    schema: { type: "object", properties: { google: { type: "boolean" } } },
  })
  providers() {
    return {
      google: Boolean(
        process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
      ),
    };
  }
  @Get("me")
  @UseGuards(SessionGuard)
  @ApiCookieAuth()
  @ApiOkResponse({
    schema: {
      type: "object",
      properties: {
        id: { type: "string", format: "uuid" },
        name: { type: "string" },
        email: { type: "string" },
      },
    },
  })
  me(@Req() req: AuthenticatedRequest) {
    return req.identity;
  }
}
@Module({
  imports: [PrismaModule],
  controllers: [IdentityController],
  providers: [AuthService, SessionGuard],
  exports: [AuthService, SessionGuard],
})
export class AuthModule {}
