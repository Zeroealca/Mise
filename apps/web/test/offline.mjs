import { waiting, untilTrue } from "./observe.mjs";
import { chromium, webkit, firefox } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

test(
  "installed shell, offline reload, reconnect, logout warning and account isolation",
  { timeout: 45000 },
  async (t) => {
    const manualReconnect = process.env.MISE_BROWSER === "firefox";
    let unavailable = false,
      pushes = 0,
      active = true,
      revision = 1;
    const account = {
      user: { id: crypto.randomUUID(), name: "Ana", email: "ana@example.org" },
      workspace: {
        id: crypto.randomUUID(),
        name: "Casa",
        role: "OWNER",
        membershipId: crypto.randomUUID(),
        hasOtherMembers: false,
      },
      context: crypto.randomUUID(),
      protocol: 3,
      grantExpiresAt: new Date(Date.now() + 600000).toISOString(),
      expiresAt: new Date(Date.now() + 600000).toISOString(),
    };
    const server = createServer(async (req, res) => {
      const url = req.url;
      if (url.startsWith("/api/")) {
        res.setHeader("Content-Type", "application/json");
        if (url.endsWith("/sign-out")) active = false;
        if (url.endsWith("/access")) {
          if (!active) res.statusCode = 401;
          return res.end(JSON.stringify(active ? account : {}));
        }
        if (url.startsWith("/api/sync/push")) pushes++;
        if (unavailable && url.startsWith("/api/sync/")) res.statusCode = 503;
        return res.end(
          JSON.stringify({ records: [], nextCursor: "C", hasMore: false }),
        );
      }
      const path = url === "/" ? "index.html" : url.slice(1);
      if (!/^(assets\/)?[a-zA-Z0-9_.-]+$/.test(path))
        return res.writeHead(404).end();
      const content = await readFile(
        new URL("../dist/" + path, import.meta.url),
      ).catch(() => null);
      if (!content) return res.writeHead(404).end();
      res.setHeader(
        "Content-Type",
        {
          ".html": "text/html",
          ".js": "text/javascript",
          ".css": "text/css",
          ".png": "image/png",
        }[extname(path)] ?? "application/manifest+json",
      );
      res.end(
        path === "sw.js"
          ? content.toString() + "\n// revision " + revision
          : content,
      );
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    const browser = await (process.env.MISE_BROWSER === "webkit"
      ? webkit.launch()
      : process.env.MISE_BROWSER === "firefox"
        ? firefox.launch()
        : chromium.launch({ channel: "chrome" }));
    console.log(browser.version());
    t.after(() => browser.close());
    const context = await browser.newContext({
      viewport: { width: 375, height: 780 },
    });
    let page = await context.newPage();
    page.setDefaultTimeout(6500);
    page.on("pageerror", (e) => console.error(e.message));
    const origin = "http://127.0.0.1:" + server.address().port;
    const rotate = () =>
      context.addCookies([
        { name: "mise-continuity", value: crypto.randomUUID(), url: origin },
      ]);
    await rotate();
    await page.goto(origin);
    // Firefox automation can change navigator.onLine without dispatching online
    // after an offline navigation. If recovery already ran, there is no button.
    const retryIfBlocked = async () => {
      if (manualReconnect)
        await page.evaluate(() =>
          Array.from(document.querySelectorAll("button"))
            .find((button) => button.textContent === "Reintentar")
            ?.click(),
        );
    };
    const shown = (text) => page.getByText(text, { exact: true }).waitFor();
    await shown("Sincronizado");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    const oauth = await context.newPage();
    for (const route of [
      "callback/google?state=synthetic",
      "error?error=state_mismatch",
    ]) {
      const response = await oauth.goto(origin + "/api/auth/" + route);
      assert.equal(response.fromServiceWorker(), false);
      assert.match(response.headers()["content-type"], /application\/json/);
    }
    await oauth.close();
    const name = "mise:" + account.user.id + ":" + account.workspace.id;
    await page.evaluate(
      (name) =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open(name);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction(["drafts", "outbox"], "readwrite");
            const aggregateId = crypto.randomUUID(),
              payload = { text: "Sin enviar" };
            tx.objectStore("outbox").add({
              state: "pending",
              op: {
                aggregateId,
                payload,
                operationId: crypto.randomUUID(),
                baseVersion: 0,
                type: "create",
                entity: "note",
                format: 1,
              },
            });
            tx.objectStore("drafts").put({ aggregateId, payload, version: 1 });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      name,
    );
    await context.setOffline(true);
    await page.goto(origin + "/planes");
    await shown("Hola, Ana");
    await shown("Sin conexión");
    await shown("Pendientes: 1");
    assert.ok(
      await page.evaluate(
        async () =>
          !(
            await Promise.all(
              (await caches.keys()).map(async (k) =>
                (await (await caches.open(k)).keys()).some((r) =>
                  r.url.includes("/api/"),
                ),
              ),
            )
          ).some(Boolean),
      ),
    );
    unavailable = true;
    await context.setOffline(false);
    if (manualReconnect) {
      await page.getByRole("button", { name: "Perfil y preferencias" }).click();
      await page.getByText("Sincronizar ahora").click();
    }
    await shown("Servidor temporalmente no disponible");
    assert.equal(
      pushes,
      0,
      "unregistered fixtures must never leave the production app",
    );
    unavailable = false;
    revision++;
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });
    await untilTrue(() => waiting(page));
    await page.getByText(/Hay una nueva versión/).waitFor();
    if (process.env.MISE_SHOPPING_SHOTS)
      await page.screenshot({
        path: process.env.MISE_SHOPPING_SHOTS + "/actualizar.png",
      });
    await shown("Pendientes: 1");
    const other = await context.newPage();
    await other.goto(origin);
    await other.getByText("Hola, Ana").waitFor();
    const button = (tab, name) =>
      tab.getByRole("button", { name, exact: true }).click();
    await button(other, "Recetas");
    await button(other, "Nueva receta");
    const input = other.getByLabel("Nombre de la receta", { exact: true });
    await input.fill("Sin guardar");
    await button(page, "Actualizar Mise");
    await page.getByText(/Actualización aplazada/).waitFor();
    assert.equal(await input.inputValue(), "Sin guardar");
    assert.equal(await waiting(page), true);
    other.once("dialog", (d) => d.accept());
    await button(other, "Cancelar");
    await other.getByRole("button", { name: "Nueva receta" }).waitFor();
    // A same-origin window without the protocol cannot consent.
    const legacy = await context.newPage();
    await legacy.goto(origin + "/mise-192.png");
    await button(page, "Actualizar Mise");
    await page.getByText(/Actualización aplazada/).waitFor();
    assert.equal(await waiting(page), true);
    assert.equal(await page.evaluate(() => document.body.inert), false);
    await legacy.close();
    await context.setOffline(true);
    await Promise.all([
      page.waitForEvent("domcontentloaded"),
      other.waitForEvent("domcontentloaded"),
      button(page, "Actualizar Mise"),
    ]);
    await shown("Pendientes: 1");
    await other.getByText("Hola, Ana").waitFor();
    assert.equal(await waiting(page), false);
    let warning = "";
    page.once("dialog", async (d) => {
      warning = d.message();
      await d.accept();
    });
    await context.setOffline(true);
    await page.getByRole("button", { name: "Perfil y preferencias" }).click();
    await page.getByText("Cerrar sesión").click();
    await page.getByText(/Acceso local bloqueado/).waitFor();
    await page.reload();
    await page.getByText(/Acceso local bloqueado/).waitFor();
    await context.setOffline(false);
    await retryIfBlocked();
    await page.locator("h2").getByText("Iniciar sesión").waitFor();
    assert.match(warning, /1 cambio pendiente/);
    await other.locator("h2").getByText("Iniciar sesión").waitFor();
    const first = account.user.id;
    account.user = { ...account.user, id: crypto.randomUUID(), name: "Luis" };
    active = true;
    await rotate();
    await page.goto(origin);
    await shown("Hola, Luis");
    await shown("Pendientes: 0");
    account.expiresAt = new Date(Date.now() + 3500).toISOString();
    account.user = { ...account.user, id: first, name: "Ana" };
    await rotate();
    await page.reload();
    await shown("Hola, Ana");
    await shown("Pendientes: 1");
    await context.setOffline(true);
    await page.getByText(/Tu sesión venció/).waitFor();
    assert.equal(await page.getByText("Hola, Ana").count(), 0);
    account.expiresAt = new Date(Date.now() + 60000).toISOString();
    await context.setOffline(false);
    await retryIfBlocked();
    await shown("Pendientes: 1");
    // Wait for the reconnect cycle to finish before revoking, otherwise it can
    // already redirect to sign-in while the manual action is still disabled.
    await shown("Cambios pendientes");
    active = false;
    await page.getByRole("button", { name: "Perfil y preferencias" }).click();
    await page.getByText("Sincronizar ahora").click();
    await page.locator("h2").getByText("Iniciar sesión").waitFor();
    assert.equal(await page.getByText("Hola, Ana").count(), 0);
  },
);
