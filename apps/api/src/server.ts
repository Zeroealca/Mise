import { isIP } from "node:net";
import { createHash, timingSafeEqual } from "node:crypto";
import { fromNodeHeaders } from "better-auth/node";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { NestFactory } from "@nestjs/core";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import type { IncomingMessage, ServerResponse } from "node:http";
import { ServerModule } from "./app.module.js";
import { AuthService } from "./auth/auth.module.js";

// Only expose the Better Auth routes supported by this release.
const publicAuth = new Set([
  "POST /api/auth/sign-out",
  "POST /api/auth/sign-in/social",
  "GET /api/auth/callback/google",
]);
const paths = new Set([
  "POST /api/auth/sign-in/email",
  "POST /api/auth/sign-up/email",
  "POST /api/auth/sign-out",
  "GET /api/auth/get-session",
  "POST /api/auth/sign-in/social",
  "GET /api/auth/callback/google",
  "POST /api/auth/change-password",
]);

export async function createServer() {
  const app = await NestFactory.create<NestExpressApplication>(ServerModule, {
    bodyParser: false,
    logger: false,
    abortOnError: false,
  });
  const auth = app.get(AuthService);
  let until = 0;
  const counts = new Map<string, number>();
  app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url?.split("?")[0] ?? "";
    res.setHeader("Cache-Control", "no-store");
    let ip = req.socket.remoteAddress ?? "127.0.0.1";
    if (auth.policy) {
      if (path === "/health" && req.method === "GET") return next();
      const key = req.headers["x-mise-proxy"];
      const client = req.headers["x-mise-ip"];
      if (
        typeof key !== "string" ||
        !/^[a-f0-9]{64}$/i.test(key) ||
        !timingSafeEqual(Buffer.from(key), Buffer.from(auth.policy.key)) ||
        typeof client !== "string" ||
        !isIP(client)
      )
        return res.writeHead(403).end();
      ip = client;
      delete req.headers["x-mise-proxy"];
      for (const name of Object.keys(req.headers)) {
        if (
          name.startsWith("x-forwarded-") ||
          name === "forwarded" ||
          name === "x-real-ip"
        )
          delete req.headers[name];
      }
    }
    // Always overwrite untrusted client input, even in local development.
    req.headers["x-mise-ip"] = ip;
    if (/^\/api\/sync\//i.test(path)) {
      if (Date.now() >= until) {
        counts.clear();
        until = Date.now() + 60000;
      }

      const count = (counts.get(ip) ?? 0) + 1;
      counts.set(ip, count);
      if (count > 180) return res.writeHead(429).end();
    }
    if (
      req.method === "POST" &&
      req.headers.origin !== process.env.BETTER_AUTH_URL
    )
      return res.writeHead(403).end();
    if (!path.startsWith("/api/auth/")) return next();
    // Old callbacks and bookmarks must recover without reflecting provider input.
    if (path === "/api/auth/error" && req.method === "GET") {
      const error = new URLSearchParams(req.url?.split("?")[1]).get("error");
      const reason = error === "state_mismatch" ? "state_mismatch" : "oauth";
      return res
        .writeHead(302, { Location: "/ingresar?error=" + reason })
        .end();
    }
    if (!(auth.policy ? publicAuth : paths).has(`${req.method} ${path}`)) {
      res.writeHead(404).end();
      return;
    }
    if (
      req.headers["transfer-encoding"] ||
      req.headers["content-encoding"] ||
      Number(req.headers["content-length"] ?? 0) > 65536
    )
      return res.writeHead(413).end();
    if (path === "/api/auth/sign-out" && req.headers["x-mise-context"]) {
      return auth.auth.api
        .getSession({ headers: fromNodeHeaders(req.headers) })
        .then((session) => {
          if (
            !session ||
            createHash("sha256").update(session.session.id).digest("hex") !==
              req.headers["x-mise-context"]
          )
            return void res.writeHead(401).end();
          return auth.handle(req, res);
        })
        .catch(() => res.writeHead(503).end());
    }
    return auth.handle(req, res);
  });
  app.useBodyParser("json", {
    limit: "1mb",
    type: (req: IncomingMessage) =>
      req.url === "/api/sync/push" &&
      req.headers["x-mise-plan"] === "1" &&
      req.headers["content-type"] === "application/json",
  });
  app.useBodyParser("json", { limit: "64kb" });
  // Never return parser diagnostics that can contain fragments of an invitation.
  app.use(
    (
      error: { status?: number },
      req: IncomingMessage,
      res: ServerResponse,
      next: (error: unknown) => void,
    ) => {
      if (!/^\/api\/workspaces(?:\/|\?|$)/i.test(req.url ?? ""))
        return next(error);
      const status = error.status === 413 ? 413 : 400;
      res
        .writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify({ statusCode: status }));
    },
  );
  if (auth.policy) return app;
  const config = new DocumentBuilder()
    .setTitle("Mise")
    .setVersion("4")
    .addCookieAuth(
      process.env.BETTER_AUTH_URL?.startsWith("https:")
        ? "__Secure-better-auth.session_token"
        : "better-auth.session_token",
    )
    .build();
  SwaggerModule.setup(
    "api/docs",
    app,
    SwaggerModule.createDocument(app, config),
  );
  return app;
}
