import "./setup.mjs";
import vercel from "../../../vercel.json" with { type: "json" };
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
const guest = randomUUID() + "@example.org";
const other = randomUUID() + "@example.org";
const config = {
  NODE_ENV: "production",
  BETTER_AUTH_URL: origin,
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  MISE_PROXY_SECRET: key,
  ALLOWED_EMAILS: " " + email.toUpperCase() + " , " + other + "," + guest,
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
        "x-mise-sections": "1",
        "x-mise-links": "1",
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
    assert.equal(options.headers.get("x-mise-sections"), "1");
    assert.equal(options.headers.get("x-mise-links"), "1");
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
      (
        await call("workspaces/access", undefined, {
          cookie,
          "x-mise-sync": "3",
        })
      ).status,
      200,
    );
    const active = await (
      await call("workspaces/access", undefined, { cookie, "x-mise-sync": "3" })
    ).json();
    const scope = {
      workspaceId: active.workspace.id,
      membershipId: active.workspace.membershipId,
    };
    const privateHeaders = {
      cookie,
      "x-mise-sync": "3",
      "x-mise-context": active.context,
    };
    assert.equal(
      (
        await call(
          "workspaces/invites",
          { ...scope, id: crypto.randomUUID(), confirmShare: true },
          privateHeaders,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await call(
          "workspaces/members?" + new URLSearchParams(scope),
          undefined,
          privateHeaders,
        )
      ).status,
      404,
    );
    await t.test(
      "A84-01 production default preserves administration across a rollback",
      async (t) => {
        const guestCookie = cookies(await login(guest, true, randomUUID()));
        const guestHeaders = { cookie: guestCookie, "x-mise-sync": "3" };
        const readGuest = async () => {
          const response = await call(
            "workspaces/access",
            undefined,
            guestHeaders,
          );
          assert.equal(response.status, 200);
          return response.json();
        };
        const personal = await readGuest();
        assert.equal(personal.workspace.sharingMode, "closed");
        process.env.MISE_SHARING_MODE = "active";
        const enabled = await createServer().finally(() => {
          delete process.env.MISE_SHARING_MODE;
        });
        t.after(() => enabled.close());
        await enabled.listen(0, "127.0.0.1");
        const command = async (path, auth, body) => {
          const r = await fetch(
            (await enabled.getUrl()) + "/api/workspaces/" + path,
            {
              method: "POST",
              headers: { ...headers, ...auth },
              body: JSON.stringify(body),
            },
          );
          assert.equal(r.status, 200);
          return r.json();
        };
        const invite = await command("invites", privateHeaders, {
          ...scope,
          id: randomUUID(),
          confirmShare: true,
        });
        await command(
          "invites/accept",
          { ...guestHeaders, "x-mise-context": personal.context },
          {
            workspaceId: personal.workspace.id,
            membershipId: personal.workspace.membershipId,
            inviteId: invite.id,
            code: invite.code,
            expectedName: active.workspace.name,
            confirmJoin: true,
            revokeOwnInvites: true,
          },
        );
        const joined = await readGuest();
        assert.equal(joined.workspace.sharingMode, "restricted");
        assert.equal(joined.workspace.id, scope.workspaceId);
        assert.equal(
          (
            await call(
              "workspaces/members?" + new URLSearchParams(scope),
              undefined,
              privateHeaders,
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await call(
              "workspaces/invites",
              { ...scope, id: randomUUID(), confirmShare: true },
              privateHeaders,
            )
          ).status,
          404,
        );
        assert.equal(
          (
            await call(
              "workspaces/remove",
              { ...scope, targetMembershipId: joined.workspace.membershipId },
              privateHeaders,
            )
          ).status,
          200,
        );
        assert.equal((await readGuest()).workspace.id, personal.workspace.id);
      },
    );
    await t.test(
      "F7.1.2 production rewrite through gateway and authenticated Nest sync",
      async (t) => {
        const upstream = "https://test.onrender.com";
        Object.assign(process.env, {
          VERCEL_ENV: "production",
          MISE_WEB_ORIGIN: origin,
          MISE_API_ORIGIN: upstream,
        });
        const transport = globalThis.fetch;
        t.mock.method(globalThis, "fetch", (url, options) => {
          const target = new URL(url);
          assert.equal(target.origin, upstream);
          return transport(base + target.pathname + target.search, options);
        });
        // Pin the inputs and compiled destination from @vercel/routing-utils 6.6.4.
        // A different capture name also becomes an implicit query parameter.
        assert.deepEqual(vercel.rewrites[1], {
          source: "/api/:__misePath*",
          destination: "/api/gateway?__misePath=:__misePath*",
        });
        const compiled = "/api/gateway?__misePath=$1";
        const clientHeaders = {
          cookie,
          "x-vercel-forwarded-for": "192.0.2.71",
        };
        const accessResponse = await proxy.fetch(
          new Request(origin + compiled.replace("$1", "workspaces/access"), {
            headers: { ...clientHeaders, "x-mise-sync": "3" },
          }),
        );
        assert.equal(accessResponse.status, 200);
        const access = await accessResponse.json();
        const workspaceId = access.workspace.id;
        for (const version of ["2", "3, 3"]) {
          const rejected = await proxy.fetch(
            new Request(origin + compiled.replace("$1", "workspaces/access"), {
              headers: { ...clientHeaders, "x-mise-sync": version },
            }),
          );
          assert.equal(rejected.status, 426);
          assert.equal(
            rejected.headers.get("cache-control"),
            "private, no-store",
          );
        }
        const scope =
          "workspaceId=" +
          workspaceId +
          "&membershipId=" +
          access.workspace.membershipId;
        const request = (route, query, body) => {
          const dest = compiled.replace("$1", route);
          return proxy.fetch(
            new Request(origin + dest + (query ? "&" + query : ""), {
              headers: {
                ...clientHeaders,
                "x-mise-sync": String(access.protocol),
                "x-mise-context": access.context,
                ...(body ? { origin, "content-type": "application/json" } : {}),
              },
              ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
            }),
          );
        };
        const bootstrap = "sync/bootstrap";
        const page = await request(bootstrap, scope);
        const v3 = await proxy.fetch(
          new Request(origin + compiled.replace("$1", "workspaces/access"), {
            headers: { ...clientHeaders, "x-mise-sync": "3" },
          }),
        );
        const grant = await v3.json();
        assert.equal(grant.protocol, 3);
        const scoped =
          origin +
          compiled.replace("$1", bootstrap) +
          "&" +
          "workspaceId=" +
          workspaceId +
          "&membershipId=" +
          grant.workspace.membershipId;
        const headers = {
          ...clientHeaders,
          "x-mise-sync": "3",
          "x-mise-context": grant.context,
        };
        assert.equal(
          (await proxy.fetch(new Request(scoped, { headers }))).status,
          200,
        );
        assert.equal(
          (
            await proxy.fetch(
              new Request(scoped + "&membershipId=" + randomUUID(), {
                headers,
              }),
            )
          ).status,
          400,
        );
        assert.equal(page.status, 200);
        const cursor = (await page.json()).nextCursor;
        const pull = scope + "&cursor=" + encodeURIComponent(cursor);
        assert.equal((await request("sync/pull", pull)).status, 200);
        for (const query of [
          "",
          "workspaceId=bad",
          scope + "&" + scope,
          scope + "&extra=1",
          scope + "&path=" + bootstrap,
        ]) {
          const result = await request(bootstrap, query);
          assert.equal(result.status, 400);
          assert.equal(
            result.headers.get("cache-control"),
            "private, no-store",
          );
          assert.match(
            result.headers.get("content-type"),
            /^application\/json/,
          );
          assert.equal(result.headers.get("referrer-policy"), "no-referrer");
          assert.equal(result.headers.get("x-content-type-options"), "nosniff");
          assert.equal((await result.json()).statusCode, 400);
        }
        for (const query of [
          scope,
          pull + "&cursor=x",
          pull + "&path=sync/pull",
          pull + "&limit=2&limit=2",
        ])
          assert.equal((await request("sync/pull", query)).status, 400);
        const duplicate = await request(
          bootstrap,
          scope + "&__misePath=" + bootstrap,
        );
        assert.equal(duplicate.status, 400);
        assert.equal(duplicate.headers.get("cache-control"), "no-store");
        const body = {
          workspaceId,
          membershipId: grant.workspace.membershipId,
          operations: [
            {
              operationId: randomUUID(),
              aggregateId: randomUUID(),
              entity: "ingredient",
              format: 1,
              baseVersion: 0,
              type: "create",
              payload: { name: "Sal", normalizedName: "sal" },
            },
          ],
        };
        for (const query of ["path=sync/push", ""]) {
          const pushed = await request("sync/push", query, body);
          assert.equal(pushed.status, 200);
          assert.equal((await pushed.json())[0].status, "applied");
        }
      },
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

test(
  "Google state through gateway: concurrent starts, missing cookie, cancellation and replay",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    Object.assign(process.env, config, {
      VERCEL_ENV: "production",
      MISE_API_ORIGIN: "https://test.onrender.com",
      MISE_WEB_ORIGIN: origin,
    });
    const app = await createServer();
    t.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const network = globalThis.fetch;
    t.mock.method(globalThis, "fetch", (url, options) => {
      assert.ok(url.startsWith(process.env.MISE_API_ORIGIN + "/api/"));
      return network(
        base + url.slice(process.env.MISE_API_ORIGIN.length),
        options,
      );
    });
    const call = (path, cookie = "", body) =>
      proxy.fetch(
        new Request(origin + "/api/gateway?__misePath=" + path, {
          headers: {
            "x-vercel-forwarded-for": "192.0.2.110",
            cookie,
            ...(body
              ? { origin, "content-type": "application/json" }
              : { "sec-fetch-site": "cross-site" }),
          },
          ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
        }),
      );
    async function start() {
      const r = await call("auth/sign-in/social", "", {
        provider: "google",
        callbackURL: "/",
        errorCallbackURL: "/ingresar",
        disableRedirect: true,
      });
      assert.equal(r.status, 200);
      const cookie = r.headers
        .getSetCookie()
        .find((c) => c.startsWith("__Secure-better-auth.state="));
      assert.ok(cookie);
      const attributes = cookie.split("; ").slice(1);
      for (const attr of [
        "Max-Age=600",
        "Path=/",
        "HttpOnly",
        "Secure",
        "SameSite=Lax",
      ])
        assert.ok(attributes.includes(attr));
      assert.ok(!attributes.some((a) => /^domain=/i.test(a)));
      const url = new URL((await r.json()).url);
      assert.equal(url.origin, "https://accounts.google.com");
      assert.equal(
        url.searchParams.get("redirect_uri"),
        origin + "/api/auth/callback/google",
      );
      return {
        path:
          "auth/callback/google&error=access_denied&state=" +
          encodeURIComponent(url.searchParams.get("state")),
        cookie: cookie.split(";")[0],
      };
    }
    async function check(path, cookie, reason) {
      const r = await call(path, cookie);
      assert.equal(r.status, 302);
      assert.match(r.headers.get("cache-control"), /no-store/);
      assert.ok(
        !r.headers.getSetCookie().some((c) => c.includes("session_token=")),
      );
      assert.ok(
        new URL(r.headers.get("location"), origin).href ===
          origin + "/ingresar?error=" + reason,
      );
      return r;
    }
    const [first, last] = await Promise.all([start(), start()]);
    await check(first.path, "", "state_mismatch");
    await check(first.path, last.cookie, "state_mismatch");
    const cancelled = await check(last.path, last.cookie, "access_denied");
    assert.ok(
      cancelled.headers
        .getSetCookie()
        .some((c) => c.includes("state=") && c.includes("Max-Age=0")),
    );
    await check(last.path, last.cookie, "state_mismatch");
    // Even a client retaining the signed cookie cannot extend server expiry.
    const expired = Date.now() + 601_000;
    t.mock.method(Date, "now", () => expired);
    await check(first.path, first.cookie, "state_mismatch");
    await check(
      "auth/error&error=state_mismatch&next=https://other.example",
      "",
      "state_mismatch",
    );
    await check(
      "auth/error&error=unknown&error_description=ignored",
      "",
      "oauth",
    );
  },
);
