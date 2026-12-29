// Run with MISE_PREVIOUS_DIST pointing to the unmodified historical build.
import "../../api/test/setup.mjs";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { PrismaService } from "../../api/dist/database/prisma.module.js";
import { fixture } from "./recipe-fixture.mjs";
import {
  click,
  field,
  see,
  setup,
  amount,
  openList,
} from "./shopping-fixture.mjs";
import { untilTrue, waiting, waitForLock } from "./observe.mjs";

const current = resolve("apps/web/dist");
const previous = resolve(process.env.MISE_PREVIOUS_DIST);
const review = "Recupera los cambios de tu cocina";
const title = (p) => field(p, "Nombre de la receta");
const script = (p) =>
  p.locator('script[type="module"][src]').getAttribute("src");
async function history(t, port, middleware) {
  const old = await import(resolve(previous, "../../api/dist/server.js"));
  let root = previous;
  const f = await fixture(t, port, () => root, old.createServer, middleware);
  const { c, url } = f;
  const p = await c.newPage();
  await p.goto(url);
  await see(p, "Sincronizado");
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  const a = await (await c.request.get(url + "/api/workspaces/access")).json();
  const key = "mise:" + a.user.id + ":" + a.workspace.id;
  const queue = (page) =>
    page.evaluate(async (name) => {
      const db = await new Promise((ok, bad) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => bad(r.error);
      });
      try {
        return await new Promise((ok, bad) => {
          const r = db.transaction("outbox").objectStore("outbox").getAll();
          r.onsuccess = () => ok(r.result);
          r.onerror = () => bad(r.error);
        });
      } finally {
        db.close();
      }
    }, key);
  return {
    ...f,
    p,
    a,
    queue,
    publish() {
      root = current;
    },
  };
}
async function edit(p, label) {
  await click(p, "Recetas");
  await click(p, "Nueva receta");
  await title(p).fill(label);
  await field(p, "Porciones base").fill("7");
  await field(p, "Desayuno").check();
}
async function update(p) {
  await p.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
}
async function offer(p, onDialog) {
  assert.equal(await waiting(p), false);
  const dialog = p.waitForEvent("dialog");
  const action = update(p);
  const d = await dialog;
  assert.match(d.message(), /nueva versión/);
  if (onDialog) p.on("dialog", onDialog);
  await d.accept();
  await action;
  await untilTrue(() => waiting(p));
}
for (const [index, mode] of ["editor", "early", "two"].entries()) {
  test(
    "V81D-01 natural upgrade preserves historical recipe: " + mode,
    async (t) => {
      const {
        p,
        c,
        url,
        a,
        queue,
        publish,
        cutover,
        browser,
        login,
        credentials,
      } = await history(t, 51930 + index);
      const db = new PrismaService();
      t.after(() => db.$disconnect());
      const pushes = [];
      c.on("request", (r) => {
        if (r.url().endsWith("/sync/push")) pushes.push(r.postDataJSON());
      });
      const old = await script(p);
      if (mode === "early") {
        await cutover();
        await p.evaluate(() => dispatchEvent(new Event("focus")));
        await see(p, "Actualiza Mise para sincronizar");
      }
      await edit(p, "Primera");
      const q = await c.newPage();
      q.on("dialog", (d) => d.dismiss());
      if (mode === "two") {
        await q.goto(url);
        await see(q, "Sincronizado");
        await edit(q, "Segunda");
      }
      if (mode !== "early") await cutover();
      const counts = { loads: 0, exits: 0 };
      p.on("load", () => counts.loads++);

      const marker = await p.evaluate(() => {
        window.transitions = [];
        navigator.serviceWorker.addEventListener("controllerchange", () =>
          window.transitions.push("controller"),
        );
        addEventListener("storage", (e) => {
          if (e.key === "mise-access-v2") window.transitions.push("storage");
        });
        navigator.serviceWorker.addEventListener("message", (e) => {
          if (e.data?.type === "MISE_UPDATE_BUSY")
            window.refused = (window.refused ?? 0) + 1;
        });
        return localStorage.getItem("mise-access-v2");
      });
      publish();
      await offer(p, (d) => {
        if (mode === "editor" && /nueva versión/.test(d.message()))
          return d.accept();
        if (d.type() === "beforeunload") counts.exits++;
        return d.dismiss();
      });
      await p.waitForFunction(
        (min) => window.refused >= min,
        mode === "editor" ? 2 : 1,
        { timeout: 7000 },
      );
      if (mode !== "two") {
        await q.goto(url);
        await see(q, "Actualiza Mise para sincronizar");
      }
      assert.equal(await script(q), old);
      assert.deepEqual(counts, { loads: 0, exits: 0 });
      assert.deepEqual(
        await p.evaluate(() => [
          window.transitions,
          localStorage.getItem("mise-access-v2"),
        ]),
        [[], marker],
      );
      assert.equal(await waiting(p), true);
      const labels = ["Primera"];
      if (mode === "two") labels.push("Segunda");
      for (const [i, label] of labels.entries()) {
        const tab = i ? q : p;
        await tab.bringToFront();
        assert.equal(await title(tab).inputValue(), label);
        assert.equal(await field(tab, "Porciones base").inputValue(), "7");
        await title(tab).fill(label + " guardada");
        await click(tab, "Guardar receta");
        await see(tab, "Pendientes: " + (i + 1));
      }
      assert.deepEqual(counts, { loads: 0, exits: 0 });
      const saved = await queue(p);
      assert.equal(saved.length, labels.length);
      await q.close();
      await p.close();
      const r = await c.newPage();
      const accessResponse = r.waitForResponse(
        (res) =>
          res.url().endsWith("/workspaces/access") &&
          res.ok() &&
          res.request().headers()["x-mise-sync"] === "3",
      );
      await r.goto(url);
      assert.equal((await (await accessResponse).json()).protocol, 3);
      await see(r, review);
      assert.notEqual(await script(r), old);
      assert.deepEqual(await queue(r), saved);
      assert.deepEqual(pushes, []);
      r.once("dialog", (d) => d.accept());
      await click(r, "Reanudar cambios de mi cocina");
      await see(r, "Sincronizado");
      assert.deepEqual(await queue(r), []);
      for (const model of ["syncReceipt", "syncEvent", "recipe"])
        assert.equal(
          await db[model].count({ where: { workspaceId: a.workspace.id } }),
          labels.length,
        );
      const clean = await browser.newContext();
      await login(clean, credentials, false);
      const fresh = await clean.newPage();
      fresh.setDefaultTimeout(6500);
      await fresh.goto(url);
      await see(fresh, "Sincronizado");
      await click(fresh, "Recetas");
      for (const label of labels) await see(fresh, label + " guardada");
    },
  );
}

test("V81D-02 failed installs keep the previous offline document until a complete update", async (t) => {
  let fault,
    requests = [];
  const f = await history(t, 51934, (req, res, next) => {
    requests.push(req.url);
    if (fault?.path.test(req.url)) {
      fault.hits++;
      if (fault.status === "disconnect") return res.destroy();
      res.statusCode = fault.status;
      res.setHeader("content-type", "text/html");
      return res.end("<html>Missing</html>");
    }
    next();
  });
  const { p, c, url, publish, cutover, queue } = f;
  const old = await script(p);
  await c.setOffline(true);
  await p.reload();
  await edit(p, "Local");
  await click(p, "Guardar receta");
  await see(p, "Pendientes: 1");
  const saved = await queue(p);
  assert.equal(saved.length, 1);
  await cutover();
  await c.setOffline(false);
  await see(p, "Actualiza Mise para sincronizar");
  publish();
  const main = /^\/assets\/index-[^/]+\.js$/;
  const lazy = /^\/assets\/recipes-.*\.js$/;
  for (const [path, status] of [
    [main, 404],
    [lazy, 500],
    [main, "disconnect"],
    [lazy, 200],
  ]) {
    fault = { path, status, hits: 0 };
    requests = [];
    await p.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      window.failed = false;
      r.addEventListener(
        "updatefound",
        () => {
          const w = r.installing;
          w.addEventListener("statechange", () => {
            if (w.state === "redundant") window.failed = true;
          });
        },
        { once: true },
      );
      await r.update();
    });
    await p.waitForFunction(() => window.failed);
    assert.ok(fault.hits > 0);
    assert.equal(await waiting(p), false);
    console.log("failed install", status, requests.length);
    await c.setOffline(true);
    await p.reload();
    assert.equal(await script(p), old);
    await click(p, "Recetas");
    await see(p, "Local");
    assert.deepEqual(await queue(p), saved);
    await c.setOffline(false);
  }
  fault = null;
  requests = [];
  await offer(p);
  console.log("complete update", requests.length);
  await c.setOffline(true);
  await p.close();
  const r = await c.newPage();
  await r.goto(url);
  await r.getByText(/Conéctate para completar/).waitFor();
  assert.notEqual(await script(r), old);
  await r.reload();
  await r.getByText(/Conéctate para completar/).waitFor();
  assert.equal(await r.locator(".shell").count(), 0);
  await c.setOffline(false);
  await see(r, review);
  assert.deepEqual(await queue(r), saved);
  await c.setOffline(true);
  await r.reload();
  await see(r, review);
  await click(r, "Recetas");
  await see(r, "Local");
  console.log("offline ms", await r.evaluate(() => performance.now()));
});

function nextRevision() {
  let staged = false;
  const sw = readFileSync(resolve(current, "sw.js"), "utf8");
  assert.doesNotMatch(sw, /importScripts\(|update-guard\.js/);
  return {
    stage() {
      staged = true;
    },
    serve(req, res, next) {
      if (!staged || req.url !== "/sw.js") return next();
      res.setHeader("Content-Type", "text/javascript");
      res.end(sw + "\n// compatible revision");
    },
  };
}
test("compatible worker waits through a partial purchase and activates on close", async (t) => {
  const revision = nextRevision();
  const { p, c, url } = await setup(t, 51935, revision.serve);
  await amount(p).fill("200");
  await waitForLock(p, "mise-update");
  revision.stage();
  await update(p);
  await untilTrue(() => waiting(p));
  await p.getByText(/Hay una nueva versión/).waitFor();
  await click(p, "Actualizar Mise");
  await p.getByText(/Actualización aplazada/).waitFor();
  assert.equal(await waiting(p), true);
  assert.equal(await amount(p).inputValue(), "200");
  await click(p, "Registrar compra");
  await p.getByText(/Comprado 200 g/).waitFor();
  await see(p, "Sincronizado");
  assert.equal(await waiting(p), true);
  await p.close();
  await c.setOffline(true);
  const q = await c.newPage();
  await q.goto(url);
  await see(q, "Hola, Eva");
  assert.equal(await waiting(q), false);
  await openList(q);
  await q.getByText(/Comprado 200 g/).waitFor();
});
test("waiting never delays revocation or a real cross-tab logout and login", async (t) => {
  const revision = nextRevision();
  const { p, c, url, login, credentials } = await setup(
    t,
    51936,
    revision.serve,
  );
  const q = await c.newPage();
  await q.goto(url);
  await see(q, "Sincronizado");
  await amount(p).fill("111");
  revision.stage();
  await update(q);
  await untilTrue(() => waiting(q));
  q.on("dialog", (d) => d.accept());
  await click(q, "Perfil y preferencias");
  await click(q, "Cerrar sesión");
  await see(p, "Iniciar sesión");
  assert.equal(await amount(p).count(), 0);
  await login(c, {
    ...credentials,
    name: "Luis",
    email: crypto.randomUUID() + "@example.org",
  });
  await q.reload();
  await see(q, "Hola, Luis");
  assert.equal(await q.getByText("Menú privado").count(), 0);
  const a = await (
    await c.request.get(url + "/api/workspaces/access", {
      headers: { "X-Mise-Sync": "3" },
    })
  ).json();
  const db = new PrismaService();
  t.after(() => db.$disconnect());
  await db.session.deleteMany({ where: { userId: a.user.id } });
  await q.evaluate(() => dispatchEvent(new Event("focus")));
  await see(q, "Iniciar sesión");
  assert.equal(await q.locator(".shell").count(), 0);
  assert.equal(await waiting(q), true);
});

test(
  "an uncontrolled historical editor survives a direct new installation",
  { timeout: 30000 },
  async (t) => {
    const old = await import(resolve(previous, "../../api/dist/server.js"));
    let root = previous;
    const { c, url, cutover } = await fixture(
      t,
      51937,
      () => root,
      old.createServer,
      (req, res, next) => {
        if (root === previous && req.url === "/sw.js") {
          res.statusCode = 404;
          return res.end();
        }
        next();
      },
    );
    const p = await c.newPage();
    await p.goto(url);
    await see(p, "Sincronizado");
    await edit(p, "Sin controlador");
    assert.equal(
      await p.evaluate(() => !!navigator.serviceWorker.controller),
      false,
    );
    const marker = await p.evaluate(() =>
      localStorage.getItem("mise-access-v2"),
    );
    await cutover();
    root = current;
    const q = await c.newPage(),
      api = [];
    q.on("request", (request) => {
      if (request.url().includes("/api/")) api.push(request.url());
    });
    await q.goto(url);
    await q
      .getByText(/Esperando una actualización compatible|Hay una nueva versión/)
      .waitFor();
    await q.waitForFunction(() => !!navigator.serviceWorker.controller);
    // Observe the real worker decision through another channel, without delaying
    // the page's own request or replacing its controller.
    assert.equal(
      await q.evaluate(async () => {
        const r = await navigator.serviceWorker.ready;
        const channel = new MessageChannel();
        const answer = new Promise(
          (ok) => (channel.port1.onmessage = (e) => ok(e.data)),
        );
        r.active.postMessage({ type: "MISE_PREPARE_UPGRADE" }, [channel.port2]);
        return answer;
      }),
      "busy",
    );
    assert.deepEqual(api, []);
    assert.equal(await q.locator(".shell").count(), 0);
    assert.equal(
      await p.evaluate(() => localStorage.getItem("mise-access-v2")),
      marker,
    );
    await p.bringToFront();
    assert.equal(await title(p).inputValue(), "Sin controlador");
    await click(p, "Guardar receta");
    await see(p, "Pendientes: 1");
    await q.close();
    await p.close();
    const r = await c.newPage();
    await r.goto(url);
    await see(r, review);
    await click(r, "Recetas");
    await see(r, "Sin controlador");
  },
);
