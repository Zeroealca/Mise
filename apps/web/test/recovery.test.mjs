import "../../api/test/setup.mjs";
import { createServer } from "../../api/dist/server.js";
import { SyncService } from "../../api/dist/sync/sync.service.js";
import { PrismaService } from "../../api/dist/database/prisma.module.js";
import { fixtures } from "../../../packages/validation/test/fixtures.mjs";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { build } from "vite";
import assert from "node:assert/strict";
import test from "node:test";
test(
  "R4: IndexedDB survives revalidation, account changes and a lost push acknowledgement",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 30000 },
  async (t) => {
    const url = "http://127.0.0.1:51572",
      uuid = () => crypto.randomUUID();
    Object.assign(process.env, {
      BETTER_AUTH_URL: url,
      BETTER_AUTH_SECRET: uuid() + uuid(),
    });
    const [bundle] = await build({
      configFile: false,
      logLevel: "error",
      build: {
        write: false,
        lib: {
          entry: "apps/web/test/recovery-client.mjs",
          formats: ["iife"],
          name: "Lab",
          fileName: () => "client.js",
        },
      },
    });
    const app = await createServer();
    app.get(SyncService).registry = fixtures;
    const prisma = app.get(PrismaService);
    app.use((req, res, next) =>
      req.url.startsWith("/api/")
        ? next()
        : req.url === "/lab"
          ? res.type("html").send("<body>lab</body>")
          : res.sendFile(req.url === "/" ? "index.html" : req.url.slice(1), {
              root: resolve("apps/web/dist"),
            }),
    );
    await app.listen(51572, "127.0.0.1");
    t.after(() => app.close());
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      const c = await browser.newContext({ serviceWorkers: "block" }),
        p = await c.newPage();
      p.setDefaultTimeout(5000);
      const signup = async (name) => {
        const data = { email: uuid() + "@example.org", name, password: uuid() };
        const r = await c.request.post(url + "/api/auth/sign-up/email", {
          headers: { origin: url },
          data,
        });
        assert.ok(r.ok());
        return data;
      };
      const access = async () =>
        (
          await c.request.get(url + "/api/workspaces/access", {
            headers: { "X-Mise-Sync": "3" },
          })
        ).json();
      const marker = async () =>
        (await c.cookies()).find((x) => x.name === "mise-continuity");
      const credentials = await signup("Ana"),
        a = await access(),
        ma = await marker();
      const secret = (await c.cookies()).find((x) =>
        x.name.endsWith("session_token"),
      );
      assert.ok(
        secret.httpOnly &&
          !ma.httpOnly &&
          ma.sameSite === "Lax" &&
          ma.path === "/" &&
          ma.expires > 0,
      );
      const only = await browser.newContext();
      await only.addCookies([ma]);
      assert.equal(
        (await only.request.get(url + "/api/workspaces/access")).status(),
        401,
      );
      assert.equal(
        (
          await only.request.get(
            url + "/api/sync/bootstrap?workspaceId=" + a.workspace.id,
            { headers: { "X-Mise-Context": a.context, "X-Mise-Sync": "2" } },
          )
        ).status(),
        401,
      );
      await only.close();

      await p.goto(url);
      await p.getByText("Sincronizado", { exact: true }).waitFor();
      const lab = async () => {
        await p.goto(url + "/lab");
        await p.addScriptTag({ content: bundle.output[0].code });
        await p.evaluate(() => openStore());
      };
      await lab();
      const seen = Promise.withResolvers(),
        release = Promise.withResolvers();
      await p.route(
        "**/api/workspaces/access",
        async (r) => {
          seen.resolve();
          await release.promise;
          await r.fulfill({ status: 503 });
        },
        { times: 1 },
      );
      const blocked = p.evaluate(() => run());
      await seen.promise;
      const op = await p.evaluate(() =>
        db.write(db.create("note"), "create", { text: "private-draft" }),
      );
      release.resolve();
      assert.equal(await blocked, 503);
      await lab();
      assert.equal(
        await p.evaluate(
          async () => (await db.outbox.toArray())[0].op.operationId,
        ),
        op.operationId,
      );
      await signup("Luis");
      assert.notEqual((await marker()).value, ma.value);
      const pushes = [];
      p.on("request", (r) => {
        if (r.url().endsWith("/sync/push"))
          pushes.push(r.postDataJSON().operations[0].operationId);
      });
      assert.equal(await p.evaluate(() => run()), 401);
      assert.equal(pushes.length, 0);
      const again = await c.request.post(url + "/api/auth/sign-in/email", {
        headers: { origin: url },
        data: { email: credentials.email, password: credentials.password },
      });
      assert.ok(again.ok());
      const renewed = await access();
      assert.notEqual(a.context, renewed.context);
      assert.equal(await p.evaluate(() => run()), 401);
      assert.equal(pushes.length, 0);
      await p.evaluate((a) => {
        db.account = a;
      }, renewed);
      await p.route(
        "**/api/sync/push",
        async (r) => {
          const res = await r.fetch();
          assert.ok(res.ok());
          await r.abort();
        },
        { times: 1 },
      );
      assert.notEqual(await p.evaluate(() => run()), "ok");
      assert.equal(
        await prisma.syncReceipt.count({
          where: { workspaceId: a.workspace.id, operationId: op.operationId },
        }),
        1,
      );
      assert.equal(await p.evaluate(() => db.outbox.count()), 1);
      assert.equal(await p.evaluate(() => run()), "ok");
      assert.deepEqual(pushes, [op.operationId, op.operationId]);
      assert.equal(await p.evaluate(() => db.outbox.count()), 0);
      assert.equal(
        await prisma.syncEvent.count({
          where: { workspaceId: a.workspace.id },
        }),
        1,
      );
      assert.equal(
        await prisma.syncReceipt.count({
          where: { workspaceId: a.workspace.id },
        }),
        1,
      );
    } finally {
      await browser.close();
    }
  },
);
