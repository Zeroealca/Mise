import { NestFactory } from "@nestjs/core";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import type { IncomingMessage, ServerResponse } from "node:http";
import { ServerModule } from "./app.module.js";
import { AuthService } from "./auth/auth.module.js";

// Only expose the Better Auth routes supported by this release.
const paths = new Set([
  "POST /api/auth/sign-in/email",
  "POST /api/auth/sign-up/email",
  "POST /api/auth/sign-out",
  "GET /api/auth/get-session",
  "POST /api/auth/sign-in/social",
  "GET /api/auth/callback/google",
  "GET /api/auth/error",
  "POST /api/auth/change-password",
]);

export async function createServer() {
  const app = await NestFactory.create(ServerModule, {
    bodyParser: false,
    logger: false,
    abortOnError: false,
  });
  const auth = app.get(AuthService);
  app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url?.split("?")[0] ?? "";
    res.setHeader("Cache-Control", "no-store");
    if (!path.startsWith("/api/auth/")) return next();
    if (!paths.has(`${req.method} ${path}`)) {
      res.writeHead(404).end();
      return;
    }
    if (
      req.method === "POST" &&
      req.headers.origin !== process.env.BETTER_AUTH_URL
    ) {
      res.writeHead(403).end();
      return;
    }
    req.headers["x-mise-ip"] = req.socket.remoteAddress ?? "127.0.0.1";
    return auth.handle(req, res);
  });
  const config = new DocumentBuilder()
    .setTitle("Mise")
    .setVersion("1")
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
