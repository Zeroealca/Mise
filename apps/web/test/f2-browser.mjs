// Isolated Chrome profile and synthetic API only. Run after pnpm build.
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
test(
  "F2 privacy across browser restarts, revocation and degraded storage",
  { timeout: 60000 },
  async () => {
    const uuid = () => crypto.randomUUID();
    const make = (name) => ({
      user: { id: uuid(), name, email: name + "@example.org" },
      workspace: { id: uuid(), name: "Kitchen " + name, role: "OWNER" },
      context: crypto.randomUUID(),
      protocol: 2,
      expiresAt: new Date(Date.now() + 600000).toISOString(),
    });
    const a = make("Ana"),
      b = make("Luis");
    const enter = Promise.withResolvers(),
      release = Promise.withResolvers();
    let current = a,
      delay = false,
      failure = 0,
      hang = false,
      denied = 0,
      requests = 0;
    const server = createServer(async (req, res) => {
      const path = req.url.split("?")[0];
      if (path.startsWith("/api/")) {
        res.setHeader("content-type", "application/json");
        if (path.endsWith("access")) {
          if (failure) return res.writeHead(failure).end();
          if (hang) return;
          const data = JSON.stringify(current);
          if (delay) {
            enter.resolve();
            await release.promise;
          }
          return res.end(data);
        }
        if (path.startsWith("/api/sync/") && denied > 0) {
          denied--;
          requests++;
          return res.writeHead(403).end();
        }
        if (path.endsWith("push")) return res.writeHead(503).end();
        return res.end(
          JSON.stringify({ nextCursor: "C", hasMore: false, records: [] }),
        );
      }
      const file = path === "/" ? "/index.html" : path;
      if (!/^\/(assets\/)?[a-zA-Z0-9_.-]+$/.test(file))
        return res.writeHead(404).end();
      const data = await readFile(
        new URL("../dist" + file, import.meta.url),
      ).catch(() => null);
      if (!data) return res.writeHead(404).end();
      res.setHeader(
        "content-type",
        {
          ".js": "text/javascript",
          ".css": "text/css",
          ".html": "text/html",
          ".png": "image/png",
        }[extname(file)] ?? "application/manifest+json",
      );
      res.end(data);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = "http://127.0.0.1:" + server.address().port;
    const profile = await mkdtemp(join(tmpdir(), "mise-audit-"));
    const launch = () =>
      chromium.launchPersistentContext(profile, {
        channel: "chrome",
        headless: true,
      });
    let ctx;
    try {
      ctx = await launch();
      console.log("Chrome", ctx.browser()?.version());
      const rotate = () =>
        ctx.addCookies([
          {
            name: "mise-continuity",
            value: uuid(),
            url,
            expires: Math.floor(Date.now() / 1000) + 600,
          },
        ]);
      await rotate();
      let p = await ctx.newPage();
      await p.goto(url);
      await p
        .getByText("Sincronizado", { exact: true })
        .waitFor({ timeout: 5000 });
      await p.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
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
      await ctx.close();
      ctx = await launch();
      await ctx.setOffline(true);
      p = await ctx.newPage();
      p.setDefaultTimeout(5500);
      await p.goto(url + "/planes");
      await p.getByText(/Private-A/).waitFor();
      console.log("persistent profile offline reboot: draft visible");
      await p.close();
      await ctx.setOffline(false);
      current = b;
      await rotate();
      delay = true;
      p = await ctx.newPage();
      p.setDefaultTimeout(6000);
      await p.addInitScript(() => {
        window.leaked = false;
        new MutationObserver(() => {
          if (
            /Private-A|Hola, Ana|Kitchen Ana/.test(
              document.body?.innerText ?? "",
            )
          )
            window.leaked = true;
        }).observe(document, {
          subtree: true,
          childList: true,
          characterData: true,
        });
      });
      await p.goto(url);
      await enter.promise;
      await p.getByText("Comprobando sesión…").waitFor();
      const visible = await p.getByText(/Private-A/).isVisible();
      console.log("session B while validating, A draft visible:", visible);
      release.resolve();
      await p.getByText("Hola, Luis").waitFor();
      assert.equal(await p.evaluate(() => window.leaked), false);
      assert.equal(await p.getByText(/Private-A/).count(), 0);
      console.log("after validation isolated");
      delay = false;
      await p.getByText("Sincronizado", { exact: true }).waitFor();
      const started = performance.now();
      const checkpoint = (phase) =>
        console.log(
          phase,
          Math.round(performance.now() - started),
          "ms since identity check",
        );
      const tab = await ctx.newPage();
      await tab.goto(url);
      await tab.evaluate(() => {
        void navigator.locks.request(
          "audit-close",
          () => new Promise(() => {}),
        );
      });
      await tab.waitForFunction(async () =>
        (await navigator.locks.query()).held.some(
          (l) => l.name === "audit-close",
        ),
      );
      await tab.close();
      // Chrome can acknowledge tab closure before releasing its Web Locks.
      await p.waitForFunction(
        async () =>
          !(await navigator.locks.query()).held.some(
            (lock) => lock.name === "audit-close",
          ),
        undefined,
        { timeout: 5000 },
      );
      assert.equal(
        await p.evaluate(() =>
          navigator.locks.request(
            "audit-close",
            { ifAvailable: true },
            (l) => !!l,
          ),
        ),
        true,
      );
      checkpoint("Web Lock reacquired");
      for (failure of [502, 503, 504]) {
        await p.reload();
        await p.getByText("Hola, Luis").waitFor();
        await p.getByText("Servidor temporalmente no disponible").waitFor();
        assert.equal(await p.evaluate(() => navigator.onLine), true);
      }
      failure = 0;
      checkpoint("502/503/504 handled");
      hang = true;
      await p.reload();
      await p.getByText("Hola, Luis").waitFor();
      await p
        .getByText("Servidor temporalmente no disponible")
        .waitFor({ timeout: 15500 });
      checkpoint("Access timeout observed");
      hang = false;
      await p.getByRole("button", { name: "Perfil y preferencias" }).click();
      await p.getByText("Sincronizar ahora").click();
      await p.getByText("Sincronizado", { exact: true }).waitFor();
      console.log("recovery after manual retry");
      for (const fault of ["local", "delete", "both", "read"]) {
        failure = 401;
        await p.evaluate((fault) => {
          const unavailable = () => {
            throw new DOMException("Unavailable", "QuotaExceededError");
          };
          if (fault === "local" || fault === "both")
            Storage.prototype.setItem = unavailable;
          if (fault === "read") {
            const send = window.fetch;
            window.fetch = async (...args) => {
              const response = await send(...args);
              if (response.status === 401)
                Storage.prototype.getItem = unavailable;
              return response;
            };
          }
          if (fault === "delete" || fault === "both") {
            const original = IDBObjectStore.prototype.delete;
            IDBObjectStore.prototype.delete = function (...args) {
              if (this.name === "access") unavailable();
              return original.apply(this, args);
            };
          }
        }, fault);
        await p.getByRole("button", { name: "Perfil y preferencias" }).click();
        await p.getByText("Sincronizar ahora").click();
        await p.getByRole("alert").waitFor();
        await ctx.setOffline(true);
        await p.reload();
        await p.getByRole("alert").waitFor();
        assert.equal(await p.getByText("Hola, Luis").count(), 0, fault);
        console.log("blocked offline after 401", fault);
        await ctx.setOffline(false);
        await p.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
        failure = 0;
        await rotate();
        await p.reload();
        await p.getByText("Sincronizado", { exact: true }).waitFor();
      }
      // Cold validation with a mismatched marker and a failed signed-out write.
      const startup = await ctx.newPage();
      await p.close();
      await rotate();
      failure = 401;
      await startup.addInitScript(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (value === "signed-out")
            throw new DOMException("Full", "QuotaExceededError");
          return write.call(this, key, value);
        };
      });
      await startup.goto(url);
      await startup.getByRole("alert").waitFor({ timeout: 5000 });
      assert.equal(
        await startup.evaluate(
          () =>
            new Promise((resolve) => {
              const req = indexedDB.open("mise-access");
              req.onsuccess = () => {
                const read = req.result
                  .transaction("access")
                  .objectStore("access")
                  .get("active");
                read.onsuccess = () => resolve(read.result === undefined);
              };
            }),
        ),
        true,
      );
      await ctx.setOffline(true);
      await startup.reload();
      await startup.getByRole("alert").waitFor({ timeout: 5000 });
      assert.equal(await startup.getByText("Hola, Luis").count(), 0);
      await startup.close();
      failure = 0;
      await ctx.setOffline(false);
      await rotate();
      p = await ctx.newPage();
      p.setDefaultTimeout(6000);
      await p.goto(url);
      await p.getByText("Sincronizado", { exact: true }).waitFor();
      denied = 3;
      await p.getByRole("button", { name: "Perfil y preferencias" }).click();
      await p.getByText("Sincronizar ahora").click();
      await p.getByText(/Acceso prohibido/).waitFor();
      await p.reload();
      await p.getByText(/Acceso prohibido/).waitFor();
      console.log(
        "403 sync attempts after reload including first request",
        requests,
      );
      assert.equal(requests, 1);
      denied = 0;
      for (const action of ["revoke", "logout"]) {
        await p.getByText("Reintentar").click();
        await p.getByText("Sincronizado", { exact: true }).waitFor();
        const peer = await ctx.newPage();
        await peer.goto(url);
        await peer.getByText("Hola, Luis").waitFor({ timeout: 6000 });
        await peer
          .getByText("Sincronizado", { exact: true })
          .waitFor({ timeout: 6000 });
        await p.evaluate((action) => {
          for (const method of ["put", "delete"]) {
            const original = IDBObjectStore.prototype[method];
            IDBObjectStore.prototype[method] = function (...args) {
              if (this.name === "access")
                throw new DOMException(
                  "Unavailable",
                  action === "logout"
                    ? "QuotaExceededError"
                    : "InvalidStateError",
                );
              return original.apply(this, args);
            };
          }
        }, action);
        if (action === "logout") {
          await ctx.setOffline(true);
          await p
            .getByRole("button", { name: "Perfil y preferencias" })
            .click();
          await p.getByText("Cerrar sesión").click();
        } else {
          denied = 1;
          await p
            .getByRole("button", { name: "Perfil y preferencias" })
            .click();
          await p.getByText("Sincronizar ahora").click();
        }
        await p.getByRole("alert").waitFor();
        await peer.getByRole("alert").waitFor({ timeout: 6000 });
        for (const v of [p, peer])
          assert.equal(await v.getByText("Hola, Luis").count(), 0);
        await peer.close();
        await ctx.setOffline(true);
        await p.reload();
        await p.getByRole("alert").waitFor();
        assert.equal(await p.getByText("Hola, Luis").count(), 0);
        await ctx.setOffline(false);
        if (action === "revoke")
          await p.getByText(/Acceso prohibido/).waitFor();
      }
      const aborted = await p.evaluate(
        (name) =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open(name);
            open.onsuccess = () => {
              const db = open.result;
              const tx = db.transaction(["drafts", "outbox"], "readwrite");
              const aggregateId = crypto.randomUUID();
              tx.objectStore("drafts").put({ aggregateId }).onsuccess = () =>
                tx.abort();
              tx.onabort = () => {
                const r = db
                  .transaction("drafts")
                  .objectStore("drafts")
                  .get(aggregateId);
                r.onsuccess = () => {
                  resolve(r.result === undefined);
                  db.close();
                };
                r.onerror = () => reject(r.error);
              };
            };
          }),
        key,
      );
      assert.equal(aborted, true);
      console.log("real IDB abort retained no partial draft");
      for (const name of ["locks", "indexedDB"]) {
        const tab = await ctx.newPage();
        await tab.addInitScript(
          (n) =>
            Object.defineProperty(n === "locks" ? navigator : window, n, {
              value: undefined,
            }),
          name,
        );
        await tab.goto(url);
        await tab.getByRole("alert").waitFor({ timeout: 5000 });
        assert.equal(await tab.getByText("Hola, Luis").count(), 0);
        console.log(
          "without",
          name,
          (await tab.locator("body").innerText()).slice(0, 175),
        );
        await tab.close();
      }
      {
        assert.equal(visible, false, "Previous identity must be hidden");
        assert.equal(requests, 2, "only the two manual denials");
      }
    } finally {
      await ctx?.close();
      server.closeAllConnections();
      server.close();
      await rm(profile, { recursive: true, force: true });
    }
  },
);
