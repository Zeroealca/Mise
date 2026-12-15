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
  const response = await fetch((await app.getUrl()) + "/health");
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
