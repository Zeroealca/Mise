import { verifyKitchen } from "./kitchen.mjs";
import { fixtures } from "../../../packages/validation/test/fixtures.mjs";
import { SyncService } from "../dist/sync/sync.service.js";
import { verifySync } from "./sync.mjs";
import "./setup.mjs";
import "reflect-metadata";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { createServer } from "../dist/server.js";
import { PrismaService } from "../dist/database/prisma.module.js";

test(
  "Better Auth and PostgreSQL",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const origin = "http://localhost:5173";
    Object.assign(process.env, {
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
    });
    const app = await createServer();
    t.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const db = app.get(PrismaService);
    const password = randomUUID();
    const signup = "/auth/sign-up/email",
      login = "/auth/sign-in/email",
      personal = "/workspaces/personal";
    const contexts = new Map();
    const request = (path, cookie = "", body, source = origin, version = "3") =>
      fetch(base + "/api" + path, {
        headers: {
          ...(path.startsWith("/sync/") || version === "3"
            ? {
                "X-Mise-Sync": version,
                "X-Mise-Context": contexts.get(cookie) ?? "unknown",
              }
            : {}),
          cookie,
          origin: source,
          "content-type": "application/json",
        },
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      });
    const read = async (path, cookie) => {
      const r = await request(path, cookie);
      assert.equal(r.status, 200, path);
      return r.json();
    };
    const cookieOf = (r) => {
      const cookie = r.headers
        .getSetCookie()
        .find((value) => value.startsWith("better-auth.session_token="));
      assert.ok(
        cookie &&
          /HttpOnly/i.test(cookie) &&
          /SameSite=Lax/i.test(cookie) &&
          !/; Secure/i.test(cookie),
      );
      return cookie.split(";")[0];
    };
    await t.test("anonymous requests, origin and health", async () => {
      for (const path of ["/me", "/workspaces", personal])
        assert.equal((await request(path)).status, 401);
      assert.equal(
        (await request(signup, "", {}, "https://example.invalid")).status,
        403,
      );
      assert.equal((await fetch(base + "/health")).status, 200);
      assert.ok((await read("/docs-json")).paths["/api/me"]);
      assert.deepEqual(await read("/providers"), { google: false });
    });
    const credentials = () => ({
      email: randomUUID() + "@example.com",
      name: "Ana",
      password,
    });
    const a = credentials(),
      b = credentials();
    async function register(data) {
      const r = await request(signup, "", data);
      assert.equal(r.status, 200);
      const cookie = cookieOf(r);
      const { workspace, context } = await read("/workspaces/access", cookie);
      contexts.set(cookie, context);
      const me = await read("/me", cookie);
      assert.equal(me.email, data.email);

      assert.equal(workspace.role, "OWNER");
      for (const path of [personal, "/workspaces"])
        assert.equal((await request(path, cookie)).status, 404);
      return { cookie, me, workspace };
    }
    const first = await register(a),
      second = await register(b);
    await t.test(
      "sync protocol and session binding; no production fixture",
      async () => {
        const url =
          base + "/api/sync/bootstrap?workspaceId=" + first.workspace.id;
        assert.equal(
          (await fetch(url, { headers: { cookie: first.cookie } })).status,
          426,
        );
        assert.equal(
          (
            await fetch(url, {
              headers: {
                cookie: first.cookie,
                "X-Mise-Sync": "3",
                "X-Mise-Context": contexts.get(second.cookie),
              },
            })
          ).status,
          401,
        );
        const denied = await request("/sync/push", first.cookie, {
          workspaceId: first.workspace.id,
          membershipId: first.workspace.membershipId,
          operations: [
            {
              entity: "note",
              format: 1,
              type: "create",
              payload: { text: "disabled" },
              aggregateId: randomUUID(),
              operationId: randomUUID(),
              baseVersion: 0,
            },
          ],
        });
        assert.equal((await denied.json())[0].reason, "unsupported");
      },
    );
    await t.test("F8 kitchen transition", () =>
      verifyKitchen({ db, base, origin, first, second, request }),
    );
    second.workspace = (
      await read("/workspaces/access", second.cookie)
    ).workspace;
    app.get(SyncService).registry = fixtures;
    await verifySync(t, { read, request, first, second, db });
    await t.test(
      "unique registration and concurrent personal workspace constraint",
      async () => {
        assert.equal((await request(signup, "", a)).status, 422);
        const attempts = await Promise.allSettled(
          [1, 2].map(() =>
            db.workspace.create({
              data: { name: "duplicate", personalOwnerId: first.me.id },
            }),
          ),
        );
        for (const result of attempts)
          assert.equal(result.reason?.code, "P2002");
        assert.equal(
          await db.workspace.count({ where: { personalOwnerId: first.me.id } }),
          1,
        );
      },
    );
    await t.test("membership is server-side in both directions", async () => {
      for (const [user, other] of [
        [first, second],
        [second, first],
      ]) {
        assert.deepEqual(
          (await read("/workspaces/access", user.cookie)).workspace,
          user.workspace,
        );
        assert.equal(
          (
            await request(
              "/workspaces/" +
                other.workspace.id +
                "?role=OWNER&userId=" +
                other.me.id,
              user.cookie,
            )
          ).status,
          404,
        );
      }
    });
    await t.test(
      "persistent session, logout, credentials and rate limit",
      async () => {
        assert.equal(
          (await read("/auth/get-session", first.cookie)).user.id,
          first.me.id,
        );
        assert.equal(
          await db.session.count({ where: { userId: first.me.id } }),
          1,
        );
        assert.equal(
          (await request("/auth/sign-out", first.cookie, {})).status,
          200,
        );
        assert.equal((await request("/me", first.cookie)).status, 401);
        assert.equal(
          (
            await request(
              "/sync/bootstrap?workspaceId=" + first.workspace.id,
              first.cookie,
            )
          ).status,
          401,
        );
        const wrong = { email: a.email, password: randomUUID() };
        assert.equal((await request(login, "", wrong)).status, 401);
        const r = await request(login, "", { email: a.email, password });
        assert.equal(r.status, 200);
        assert.deepEqual(await read("/me", cookieOf(r)), first.me);
        for (let i = 0; i < 9; i++) await request(login, "", {});
        assert.equal((await request(login, "", {})).status, 429);
      },
    );
  },
);

test(
  "OAuth initiation uses the public HTTPS callback and secure cookies",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const origin = "https://mise.example";
    Object.assign(process.env, {
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
      GOOGLE_CLIENT_ID: "test-client",
      GOOGLE_CLIENT_SECRET: randomUUID(),
    });
    const app = await createServer();
    t.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const response = await fetch(
      (await app.getUrl()) + "/api/auth/sign-in/social",
      {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
          provider: "google",
          callbackURL: "/",
          disableRedirect: true,
        }),
      },
    );
    assert.equal(response.status, 200);
    const redirect = new URL((await response.json()).url);
    assert.equal(redirect.origin, "https://accounts.google.com");
    assert.equal(
      redirect.searchParams.get("redirect_uri"),
      origin + "/api/auth/callback/google",
    );
    assert.ok(
      response.headers
        .getSetCookie()
        .some((c) => c.includes("; Secure") && c.includes("HttpOnly")),
    );
  },
);

test("full HTTP server health is independent of PostgreSQL", async (t) => {
  Object.assign(process.env, {
    DATABASE_URL: "postgresql://127.0.0.1:1/mise_test",
    BETTER_AUTH_URL: "http://localhost:5173",
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  });
  const app = await createServer();
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  assert.equal((await fetch((await app.getUrl()) + "/health")).status, 200);
});
