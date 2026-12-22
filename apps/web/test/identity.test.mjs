import "../../api/test/setup.mjs";
import test from "node:test";

import { createServer } from "../../api/dist/server.js";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
test(
  "R1: stale real Better Auth response cannot reactivate A",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 30000 },
  async (t) => {
    const url = "http://127.0.0.1:51563";
    Object.assign(process.env, {
      BETTER_AUTH_URL: url,
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    });
    const app = await createServer();
    app.use((req, res, next) =>
      req.url.startsWith("/api/")
        ? next()
        : res.sendFile(req.url === "/" ? "index.html" : req.url.slice(1), {
            root: resolve("apps/web/dist"),
          }),
    );
    await app.listen(51563, "127.0.0.1");
    t.after(() => app.close());
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      for (const warm of [false, true]) {
        const c = await browser.newContext({ serviceWorkers: "block" }),
          p = await c.newPage();
        p.setDefaultTimeout(4000);
        const password = crypto.randomUUID();
        const register = async (name) => {
          const r = await c.request.post(url + "/api/auth/sign-up/email", {
            headers: { origin: url },
            data: {
              email: crypto.randomUUID() + "@example.org",
              password,
              name,
            },
          });
          assert.ok(r.ok(), String(r.status()));
        };
        const access = async () =>
          (
            await c.request.get(url + "/api/workspaces/access", {
              headers: { "x-mise-sync": "3" },
            })
          ).json();
        await register("Ana");
        const a = await access();
        assert.ok(
          (await c.cookies()).some(
            (x) => x.name === "mise-continuity" && !x.httpOnly,
          ),
        );
        await p.goto(url);
        await p.getByText("Sincronizado", { exact: true }).waitFor();
        const key = "mise:" + a.user.id + ":" + a.workspace.id;
        await p.evaluate(
          (name) =>
            new Promise((resolve, reject) => {
              const open = indexedDB.open(name);
              open.onsuccess = () => {
                const db = open.result,
                  tx = db.transaction(["outbox", "drafts"], "readwrite");
                const aggregateId = crypto.randomUUID(),
                  payload = { text: "Private-A" };
                tx.objectStore("drafts").put({
                  aggregateId,
                  version: 1,
                  payload,
                });
                tx.objectStore("outbox").add({
                  state: "conflict",
                  op: {
                    aggregateId,
                    operationId: crypto.randomUUID(),
                    payload,
                    type: "create",
                    entity: "note",
                    format: 1,
                    baseVersion: 0,
                  },
                });
                tx.oncomplete = () => {
                  db.close();
                  resolve();
                };
                tx.onerror = () => reject(tx.error);
              };
            }),
          key,
        );
        await p.reload();
        await p.getByText(/Private-A/).waitFor();
        await p.getByText("Cambios pendientes", { exact: true }).waitFor();
        // Force a cold validation without deleting A's IndexedDB data.
        if (!warm)
          await p.evaluate(() => localStorage.removeItem("mise-access-v2"));
        let pushes = 0;
        p.on("request", (req) => {
          if (req.url().endsWith("/sync/push")) pushes++;
        });
        const held = Promise.withResolvers(),
          release = Promise.withResolvers(),
          second = Promise.withResolvers(),
          finish = Promise.withResolvers();
        let n = 0;
        await p.route("**/api/workspaces/access", async (route) => {
          const i = ++n,
            r = await route.fetch();
          if (i === 1) {
            assert.equal((await r.json()).user.name, "Ana");
            held.resolve();
            await release.promise;
          }
          if (i === 2) {
            assert.equal((await r.json()).user.name, "Luis");
            second.resolve();
            await finish.promise;
            if (warm) return route.fulfill({ status: 503 });
          }
          await route.fulfill({ response: r });
        });
        await p.addInitScript((warm) => {
          const marker = () =>
            document.cookie
              .split("; ")
              .find((value) => value.startsWith("mise-continuity="));
          const original = marker();
          window.privateDOM = false;
          new MutationObserver(() => {
            if (
              (!warm || !original || marker() !== original) &&
              /Private-A|Hola, Ana/.test(document.body?.innerText ?? "")
            )
              window.privateDOM = true;
          }).observe(document, {
            childList: true,
            subtree: true,
            characterData: true,
          });
        }, warm);
        await p.reload();
        await held.promise;
        if (warm) await p.getByText(/Private-A/).waitFor();
        await register("Luis");
        assert.equal((await access()).user.name, "Luis");
        if (warm) await p.getByText(/Private-A/).waitFor({ state: "hidden" });
        assert.equal(await p.evaluate(() => window.privateDOM), false);
        assert.equal(await p.getByText(/Private-A|Hola, Ana/).count(), 0);
        release.resolve();
        await second.promise;
        await p.getByText("Comprobando sesión…").waitFor();
        assert.equal(await p.evaluate(() => window.privateDOM), false);
        assert.equal(pushes, 0);
        finish.resolve();
        if (warm) {
          await p.getByText("Reintentar").waitFor();
          assert.equal(await p.evaluate(() => window.privateDOM), false);
          await p.getByText("Reintentar").click();
        }
        await p.getByText("Hola, Luis").waitFor();
        assert.equal(await p.evaluate(() => window.privateDOM), false);
        assert.equal(pushes, 0);
        await p.getByText("Sincronizado", { exact: true }).waitFor();
        await p.getByRole("button", { name: "Perfil y preferencias" }).click();
        await p.getByText("Cerrar sesión").click();
        await p.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
        assert.equal(
          (
            await c.request.get(url + "/api/workspaces/access", {
              headers: { "x-mise-sync": "3" },
            })
          ).status(),
          401,
        );
        if (warm) {
          // The normal UI transition must also propagate to the other tab.
          const peer = await c.newPage();
          await peer.goto(url);
          await peer
            .getByRole("heading", { name: "Iniciar sesión" })
            .waitFor({ timeout: 5000 });
          await p.getByLabel("Correo electrónico").fill(a.user.email);
          await p.getByLabel("Contraseña").fill(password);
          await p.getByRole("button", { name: "Iniciar sesión" }).click();
          await p.getByText("Hola, Ana").waitFor();
          await peer.getByText("Hola, Ana").waitFor({ timeout: 5000 });
          await p.getByText(/Private-A/).waitFor();
        }
        // The final sign-in can still be revalidating. Drain the intercepted
        // requests before closing their API context, without hiding failures.
        await p.unrouteAll({ behavior: "wait" });
        await c.close();
      }
    } finally {
      await browser.close();
    }
  },
);
