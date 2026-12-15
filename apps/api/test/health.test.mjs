import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import "reflect-metadata";
import assert from "node:assert/strict";
import test from "node:test";
import { NestFactory } from "@nestjs/core";
import { healthResponseSchema } from "@mise/validation";
import { AppModule } from "../dist/app.module.js";

test("GET /health responds without a database", async (t) => {
  const app = await NestFactory.create(AppModule, {
    logger: false,
    abortOnError: false,
  });
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const response = await fetch((await app.getUrl()) + "/health", {
    headers: { Origin: "https://example.invalid" },
  });
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("health contract rejects invalid status and extra fields", () => {
  assert.equal(
    healthResponseSchema.safeParse({ status: "unknown" }).success,
    false,
  );
  assert.equal(
    healthResponseSchema.safeParse({ status: "ok", internal: true }).success,
    false,
  );
});

test("startup rejects invalid ports before listening", () => {
  const main = fileURLToPath(new URL("../dist/main.js", import.meta.url));
  for (const PORT of ["0", "65536", "1e3"]) {
    const result = spawnSync(process.execPath, [main], {
      env: { ...process.env, PORT },
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Error: Invalid PORT/);
  }
});
