import "./setup.mjs";
import "reflect-metadata";
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "../dist/server.js";
import { AuthService } from "../dist/auth/auth.module.js";
import { productionPolicy } from "../dist/auth/production.js";
import { PrismaService } from "../dist/database/prisma.module.js";
import proxy from "../../../api/gateway.js";

const origin = "https://mise.example";
const key = randomBytes(32).toString("hex");
const email = randomUUID() + "@example.org";
const other = randomUUID() + "@example.org";
const config = {
  NODE_ENV: "production",
  BETTER_AUTH_URL: origin,
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  MISE_PROXY_SECRET: key,
  ALLOWED_EMAILS: " " + email.toUpperCase() + " , " + other,
  GOOGLE_CLIENT_ID: "synthetic",
  GOOGLE_CLIENT_SECRET: randomUUID(),
};
test("production fails closed on missing server settings and does not alias addresses", () => {
  Object.assign(process.env, config);
  for (const name of [
    "MISE_PROXY_SECRET",
    "ALLOWED_EMAILS",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
  ]) {
    delete process.env[name];
    assert.throws(productionPolicy);
    Object.assign(process.env, config);
  }
  const policy = productionPolicy();
  policy.current.run({}, () => {
    assert.throws(() =>
      policy.mapProfileToUser({
        email: email.replace("@", "+alias@"),
        email_verified: true,
        sub: "1",
      }),
    );
    assert.throws(() =>
      policy.mapProfileToUser({ email, email_verified: false, sub: "1" }),
    );
  });
});

test("production proxy preserves OAuth, strips forged headers and refuses previews", async (t) => {
  Object.assign(process.env, config, {
    VERCEL_ENV: "preview",
    MISE_API_ORIGIN: "https://test.onrender.com",
    MISE_WEB_ORIGIN: origin,
  });
  const req = new Request(
    origin + "/api/gateway?__misePath=auth%2Fsign-in%2Fsocial&x=a%26b",
    {
      method: "POST",
      body: "{}",
      headers: {
        origin,
        "x-vercel-forwarded-for": "192.0.2.1",
        "x-mise-ip": "bogus",
        "x-forwarded-for": "fake",
        "x-mise-proxy": "bad",
        cookie: "test=1",
      },
    },
  );
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(
      url,
      "https://test.onrender.com/api/auth/sign-in/social?x=a%26b",
    );
    assert.equal(options.headers.get("x-mise-ip"), "192.0.2.1");
    assert.equal(options.headers.get("x-mise-proxy"), key);
    assert.equal(options.headers.get("cookie"), "test=1");
    assert.equal(options.headers.get("origin"), origin);
    assert.equal(options.headers.get("x-forwarded-for"), null);
    assert.equal(options.redirect, "manual");
    assert.equal(options.method, "POST");
    assert.equal(Buffer.from(options.body).toString(), "{}");
    return new Response(null, {
      status: 302,
      headers: [
        ["set-cookie", "one=1"],
        ["set-cookie", "two=2"],
        ["location", "/ingresar"],
      ],
    });
  });
  assert.equal((await proxy.fetch(req)).status, 503);
  assert.equal(mock.mock.callCount(), 0);
  process.env.VERCEL_ENV = "production";
  const r = await proxy.fetch(req);
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "/ingresar");
  assert.equal(r.headers.getSetCookie().length, 2);
  assert.match(r.headers.get("cache-control"), /no-store/);
  for (const status of [401, 403, 429, 503, 504]) {
    mock.mock.mockImplementation(async () => new Response(null, { status }));
    assert.equal(
      (
        await proxy.fetch(
          new Request(origin + "/api/me", { headers: req.headers }),
        )
      ).status,
      status,
    );
  }
  mock.mock.mockImplementation(
    async () =>
      new Response("starting", { headers: { "content-type": "text/html" } }),
  );
  assert.equal(
    (await proxy.fetch(new Request(origin + "/api", { headers: req.headers })))
      .status,
    503,
  );
});

test(
  "production Google callback (mock provider), policy, proxy boundary and revocation",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    Object.assign(process.env, config);
    const app = await createServer();
    t.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const db = app.get(PrismaService);
    const headers = {
      origin,
      "x-mise-proxy": key,
      "x-mise-ip": "192.0.2.5",
      "content-type": "application/json",
    };
    const call = (path, body, extra = {}) =>
      fetch(base + "/api/" + path, {
        headers: { ...headers, ...extra },
        redirect: "manual",
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      });
    assert.equal((await fetch(base + "/health")).status, 200);
    assert.equal(
      (
        await fetch(base + "/api/providers", {
          headers: { origin, "x-mise-ip": "192.0.2.5" },
        })
      ).status,
      403,
    );
    for (const path of ["docs", "docs-json", "auth/get-session"])
      assert.equal((await call(path)).status, 404);
    for (const path of ["sign-up/email", "sign-in/email", "change-password"])
      assert.equal((await call("auth/" + path, {})).status, 404);
    assert.equal(
      (
        await call(
          "auth/sign-in/social",
          {},
          { origin: "https://other.example" },
        )
      ).status,
      403,
    );
    assert.equal(
      (await call("auth/sign-in/social", { x: "a".repeat(65536) })).status,
      413,
    );
    assert.deepEqual(await (await call("providers")).json(), {
      google: true,
      googleOnly: true,
    });
    const service = app.get(AuthService);
    const ctx = await service.auth.$context;
    const provider = ctx.socialProviders.find((p) => p.id === "google");
    let profile;
    provider.validateAuthorizationCode = async () => ({
      accessToken: randomUUID(),
    });
    provider.getUserInfo = async () => {
      const mapped = await provider.options.mapProfileToUser(profile);
      return {
        user: { name: "Eva", emailVerified: profile.email_verified, ...mapped },
        data: profile,
      };
    };
    const cookies = (r) =>
      r.headers
        .getSetCookie()
        .map((v) => v.split(";")[0])
        .join("; ");
    let client = 10;
    async function login(address, verified, sub) {
      headers["x-mise-ip"] = "192.0.2." + client++;
      profile = { email: address, email_verified: verified, sub };
      const begin = await call("auth/sign-in/social", {
        provider: "google",
        callbackURL: "/",
        errorCallbackURL: "/ingresar",
        disableRedirect: true,
      });
      assert.equal(begin.status, 200);
      const location = new URL((await begin.json()).url);
      const query = new URLSearchParams({
        state: location.searchParams.get("state"),
        code: "mock",
      });
      return call("auth/callback/google?" + query, undefined, {
        cookie: cookies(begin),
      });
    }
    const denied = randomUUID() + "@example.org";
    const sub = randomUUID();
    for (const [address, verified] of [
      [denied, true],
      [email, false],
    ]) {
      const result = await login(address, verified, sub);
      assert.equal(result.status, 302);
      assert.ok(result.headers.get("location").includes("error="));
      assert.ok(!cookies(result).includes("session_token="));
      assert.equal(await db.user.count({ where: { email: address } }), 0);
    }
    const old = await db.user.create({
      data: { name: "Eva", email: other, emailVerified: true },
    });
    await login(other, true, randomUUID());
    assert.equal(await db.account.count({ where: { userId: old.id } }), 0);
    assert.equal(await db.session.count({ where: { userId: old.id } }), 0);
    const ok = await login(email, true, sub);
    const sessionCookie = ok.headers
      .getSetCookie()
      .find((value) => value.startsWith("__Secure-better-auth.session_token="));
    assert.ok(
      sessionCookie &&
        /; Secure/i.test(sessionCookie) &&
        /; HttpOnly/i.test(sessionCookie) &&
        /SameSite=Lax/i.test(sessionCookie),
    );
    const marker = ok.headers
      .getSetCookie()
      .find((value) => value.startsWith("__Host-mise-continuity="));
    assert.ok(
      marker && /; Secure/i.test(marker) && !/; HttpOnly/i.test(marker),
    );
    const cookie = cookies(ok);
    assert.ok(cookie.includes("__Secure-better-auth.session_token="));
    assert.ok(cookie.includes("__Host-mise-continuity="));
    assert.equal(
      (await call("workspaces/access", undefined, { cookie })).status,
      200,
    );
    const owner = await db.user.findUniqueOrThrow({ where: { email } });
    assert.equal(await db.session.count({ where: { userId: owner.id } }), 1);
    await login(denied, true, sub);
    await login(email, false, sub);
    assert.equal(await db.session.count({ where: { userId: owner.id } }), 1);
    process.env.ALLOWED_EMAILS = other;
    const revoked = await createServer();
    t.after(() => revoked.close());
    await revoked.listen(0, "127.0.0.1");
    assert.equal(
      (
        await fetch((await revoked.getUrl()) + "/api/workspaces/access", {
          headers: { ...headers, cookie },
        })
      ).status,
      401,
    );
    const again = await fetch((await revoked.getUrl()) + "/api/me", {
      headers: { ...headers, cookie },
    });
    assert.equal(again.status, 401);
    const time = Date.now();
    const clock = t.mock.method(Date, "now", () => time);
    for (let i = 0; i < 181; i++) {
      const result = await call("sync/pull", undefined, {
        "x-forwarded-for": "192.0.2." + i,
      });
      assert.equal(result.status, i === 180 ? 429 : 401);
    }
    clock.mock.mockImplementation(() => time + 61000);
    assert.equal((await call("sync/pull")).status, 401);
  },
);
