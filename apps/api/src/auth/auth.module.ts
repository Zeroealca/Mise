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

import { denied, productionPolicy } from "./production.js";
function createAuth(
  db: PrismaService,
  policy: ReturnType<typeof productionPolicy>,
) {
  const {
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: baseURL,
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
  } = process.env;
  if (
    !secret ||
    secret.trim().length < 32 ||
    !baseURL ||
    !URL.canParse(baseURL) ||
    new URL(baseURL).origin !== baseURL ||
    (process.env.NODE_ENV === "production" && !baseURL.startsWith("https://"))
  )
    throw new Error("Invalid server authentication configuration");
  return betterAuth({
    baseURL,
    secret,
    onAPIError: { errorURL: baseURL + "/ingresar" },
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
      enabled: !policy,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            if (!policy) return;
            const token = policy.stamp(session.token);
            return token ? { data: { ...session, token } } : false;
          },
        },
      },
      user: {
        create: {
          before: async (user) =>
            (!policy || policy.permits(user)) &&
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
      clientId && clientSecret
        ? {
            google: {
              clientId,
              clientSecret,
              ...(policy
                ? {
                    async mapProfileToUser(profile) {
                      const mapped = policy.mapProfileToUser(profile);
                      const link = await db.account.findUnique({
                        where: {
                          providerId_accountId: {
                            providerId: "google",
                            accountId: profile.sub,
                          },
                        },
                        select: {
                          user: {
                            select: { email: true, emailVerified: true },
                          },
                        },
                      });
                      if (link && !policy.permits(link.user)) throw denied();
                      return mapped;
                    },
                    requireEmailVerification: true,
                  }
                : {}),
            },
          }
        : {},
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
      // Match Better Auth 1.7.30's ten-minute database verification window.
      cookies: { state: { attributes: { maxAge: 600 } } },
      useSecureCookies: baseURL.startsWith("https://"),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    },
  });
}

@Injectable()
export class AuthService {
  readonly auth: ReturnType<typeof createAuth>;
  readonly handle: ReturnType<typeof toNodeHandler>;
  readonly policy = productionPolicy();
  constructor(private readonly db: PrismaService) {
    this.auth = createAuth(db, this.policy);
    const handler = toNodeHandler(this.auth);
    this.handle = (req, res) =>
      this.policy && req.url?.split("?")[0] === "/api/auth/callback/google"
        ? this.policy.current.run({}, () => handler(req, res))
        : handler(req, res);
  }
  async accepts(
    user: { id: string; email: string; emailVerified: boolean },
    token: string,
  ) {
    if (!this.policy) return true;
    const links = await this.db.account.findMany({
      where: { userId: user.id, providerId: "google" },
      select: { accountId: true },
    });
    return this.policy.accepts(
      user,
      token,
      links.map((a) => a.accountId),
    );
  }
}

export type AuthenticatedRequest = IncomingMessage & {
  identity: Identity;
  expiresAt: string;
  context: string;
  sessionId: string;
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
    if (
      !session ||
      !(await this.service.accepts(session.user, session.session.token))
    )
      throw new UnauthorizedException();
    req.sessionId = session.session.id;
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
      ...(process.env.NODE_ENV === "production" ? { googleOnly: true } : {}),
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
