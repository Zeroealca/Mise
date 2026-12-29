import { waiting, untilTrue } from "./observe.mjs";
// Run separately with the archived client 2 dist and sibling API build in MISE_PREVIOUS_DIST.
import "../../api/test/setup.mjs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./recipe-fixture.mjs";
import { click, see, field } from "./shopping-fixture.mjs";

test("F8.1B installed protocol 2, interrupted update, offline validation and concurrent retry", async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL && process.env.MISE_PREVIOUS_DIST);
  let root = resolve(process.env.MISE_PREVIOUS_DIST);
  const old = await import(resolve(root, "../../api/dist/server.js"));
  const { url, c, cutover } = await fixture(
    t,
    51683,
    () => root,
    old.createServer,
  );
  let p = await c.newPage();
  const legacy = await (
    await c.request.get(url + "/api/workspaces/access")
  ).json();
  assert.equal(legacy.protocol, 2);
  const name = "mise:" + legacy.user.id + ":" + legacy.workspace.id;
  const save = async (label) => {
    await click(p, "Nueva receta");
    await field(p, "Nombre de la receta").fill(label);
    await field(p, "Desayuno").check();
    await click(p, "Guardar receta");
    await see(p, label);
  };
  const opening = [];
  const track = (r) => {
    if (r.url().includes("/api/"))
      opening.push(r.url().split("/api/")[1].split("?")[0]);
  };
  p.on("request", track);
  await p.goto(url);
  await see(p, "Sincronizado");
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  p.off("request", track);
  console.log(
    "Historical opening",
    opening,
    "access bytes",
    Buffer.byteLength(JSON.stringify(legacy)),
  );
  await click(p, "Recetas");
  await save("Privada confirmada");
  await see(p, "Sincronizado");
  await p.reload();
  await click(p, "Recetas");
  await see(p, "Privada confirmada");
  await c.setOffline(true);
  await save("Privada pendiente");
  await see(p, "Pendientes: 1");
  const original = await p.evaluate(
    (name) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open(name);
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction(["outbox", "recovery", "drafts"], "readwrite");
          const read = tx.objectStore("outbox").getAll();
          read.onsuccess = () => {
            const entry = read.result[0];
            const aggregateId = crypto.randomUUID(),
              operationId = crypto.randomUUID();
            const op = {
              ...entry.op,
              aggregateId,
              operationId,
              payload: { ...entry.op.payload, name: "Privada conflicto" },
            };
            tx.objectStore("outbox").add({
              op,
              state: "conflict",
              result: { operationId, status: "conflict", record: null },
            });
            tx.objectStore("drafts").put({
              aggregateId,
              entity: "recipe",
              draftId: operationId,
              version: 1,
              payload: op.payload,
            });
            const rejected = {
              ...op,
              aggregateId: crypto.randomUUID(),
              operationId: crypto.randomUUID(),
              payload: { ...op.payload, name: "Privada rechazada" },
            };
            tx.objectStore("outbox").add({
              op: rejected,
              state: "rejected",
              result: {
                operationId: rejected.operationId,
                status: "rejected",
                reason: "missing-ingredient",
                record: null,
              },
            });
            tx.objectStore("drafts").put({
              aggregateId: rejected.aggregateId,
              entity: "recipe",
              draftId: rejected.operationId,
              version: 1,
              payload: rejected.payload,
            });
            tx.objectStore("recovery").add({
              aggregateId,
              payload: entry.op.payload,
              original: entry.op,
            });
          };
          tx.oncomplete = () => {
            db.close();
            resolve(read.result[0].op);
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
    name,
  );
  const pushes = [];
  c.on("request", (r) => {
    if (r.url().endsWith("/sync/push")) pushes.push(r.postDataJSON());
  });
  await cutover();
  const rejected = [];
  p.on("response", (r) => {
    if (r.status() === 426) rejected.push(new URL(r.url()).pathname);
  });
  await c.setOffline(false);
  await see(p, "Actualiza Mise para sincronizar");
  await c.setOffline(true);
  await c.setOffline(false);
  await p.evaluate(() => dispatchEvent(new Event("focus")));
  await see(p, "Privada pendiente");
  assert.deepEqual(rejected, ["/api/workspaces/access"]);
  console.log("legacy rejection", rejected);
  await c.route("**/api/**", (r) => r.fulfill({ status: 503 }));
  p.on("request", track);
  opening.length = 0;
  root = resolve("apps/web/dist");
  const prompt = p.waitForEvent("dialog");
  await p.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  const dialog = await prompt;
  assert.match(dialog.message(), /nueva versión/);
  await dialog.dismiss();
  await see(p, "Privada pendiente");
  await c.setOffline(true);
  await c.addInitScript(() => {
    window.privateSeen = false;
    new MutationObserver((mutations) => {
      if (
        document.body?.innerText.includes("Privada") ||
        mutations.some((m) =>
          [...m.addedNodes].some((n) => n.textContent?.includes("Privada")),
        )
      )
        window.privateSeen = true;
    }).observe(document, { subtree: true, childList: true });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (window.quota && this.name === "access" && args[1] === "active")
        throw new DOMException("Full", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  assert.equal(await waiting(p), true);
  await p.evaluate(async () => {
    (await navigator.serviceWorker.ready).waiting.postMessage({
      type: "SKIP_WAITING",
    });
  });
  await p.close();
  p = await c.newPage();
  p.on("request", track);
  await p.goto(url);
  await p.getByText(/completar la actualización/).waitFor();
  console.log(
    "F8 offline update to blocked screen ms",
    Math.round(await p.evaluate(() => performance.now())),
  );
  await p.reload();
  await p.getByText(/completar la actualización/).waitFor();
  assert.equal(await p.evaluate(() => window.privateSeen), false);
  await p.evaluate(() => {
    window.quota = true;
  });
  await c.setOffline(false);
  await p.getByText(/No se pudo validar la actualización/).waitFor();
  assert.equal(await p.evaluate(() => window.privateSeen), false);
  await c.unroute("**/api/**");
  await click(p, "Reintentar");
  await p.getByText(/No queda espacio/).waitFor();
  assert.equal(pushes.length, 0);
  assert.equal(await p.evaluate(() => window.privateSeen), false);
  await p.evaluate(() => {
    window.quota = false;
  });
  const peer = await c.newPage();
  const start = performance.now();
  await Promise.all([peer.goto(url), click(p, "Reintentar")]);
  for (const tab of [peer, p])
    await see(tab, "Recupera los cambios de tu cocina");
  console.log("F8 two-tab retry ms", Math.round(performance.now() - start));
  assert.equal(pushes.length, 0);
  console.log("update requests", opening);
  await peer.close();
  await click(p, "Recetas");
  await see(p, "Privada confirmada");
  await see(p, "Privada pendiente");
  await see(p, "Privada conflicto");
  const inspect = () =>
    p.evaluate(async (name) => {
      const db = await new Promise((resolve) => {
        const req = indexedDB.open(name);
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction(["outbox", "recovery"]);
      const read = (table) =>
        new Promise((resolve) => {
          const req = tx.objectStore(table).getAll();
          req.onsuccess = () => resolve(req.result);
        });
      const [queue, archive] = await Promise.all([
        read("outbox"),
        read("recovery"),
      ]);
      db.close();
      return {
        queue,
        archive,
        versions: await indexedDB.databases(),
        api: (
          await Promise.all(
            (await caches.keys()).map(
              async (key) =>
                (await (await caches.open(key)).keys()).filter((r) =>
                  r.url.includes("/api/"),
                ).length,
            ),
          )
        ).reduce((a, b) => a + b, 0),
      };
    }, name);
  const state = await inspect();
  assert.equal(state.api, 0);
  assert.equal(
    state.versions.find((x) => x.name === "mise-access").version,
    30,
  );
  assert.equal(state.versions.find((x) => x.name === name).version, 40);
  assert.deepEqual(state.queue[0].op, original);
  assert.equal(state.queue[1].state, "conflict");
  assert.equal(state.queue[2].state, "rejected");
  assert.deepEqual(state.archive[0].original, original);
  p.once("dialog", (d) => d.accept());
  await click(p, "Reanudar cambios de mi cocina");
  await see(p, "Pendientes: 2");
  assert.deepEqual(
    pushes.map((x) => x.operations),
    [[original]],
  );
  const remaining = (await inspect()).queue;
  assert.equal(remaining[0].state, "conflict");
  assert.deepEqual(remaining[1], state.queue[2]);
  await c.setOffline(true);
  opening.length = 0;
  await p.reload();
  await click(p, "Recetas");
  await see(p, "Privada confirmada");
  await see(p, "Privada pendiente");
  console.log("offline", opening, await p.evaluate(() => performance.now()));
});

test("F81-T1 true v2 commit, lost reply and v3 review after cutover", async (t) => {
  let root = resolve(process.env.MISE_PREVIOUS_DIST);
  const old = await import(resolve(root, "../../api/dist/server.js"));
  const { c, url, cutover } = await fixture(
    t,
    51854,
    () => root,
    old.createServer,
  );
  let p = await c.newPage();
  const q = await c.newPage();
  for (const tab of [p, q]) {
    await tab.goto(url);
    await see(tab, "Sincronizado");
    await tab.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
  }
  const legacy = await (
    await c.request.get(url + "/api/workspaces/access")
  ).json();
  const committed = Promise.withResolvers();
  await p.route(
    "**/sync/push",
    async (route) => {
      const r = await route.fetch();
      const data = route.request().postDataJSON();
      await c.setOffline(true);
      await route.abort();
      committed.resolve({ data, result: await r.json() });
    },
    { times: 1 },
  );
  await q.close();
  await click(p, "Recetas");
  await click(p, "Nueva receta");
  await field(p, "Nombre de la receta").fill("Sin acuse");
  await field(p, "Desayuno").check();
  await click(p, "Guardar receta");
  const { data, result } = await committed.promise;
  assert.equal(result[0].status, "applied");
  assert.equal(data.membershipId, undefined);
  await see(p, "Pendientes: 1");
  await cutover();
  await c.setOffline(false);
  await see(p, "Actualiza Mise para sincronizar");
  const headers = {
    origin: url,
    "x-mise-context": legacy.context,
    "x-mise-sync": "2",
  };
  const send = (data, headers) =>
    c.request.post(url + "/api/sync/push", { data, headers });
  assert.equal((await send(data, headers)).status(), 426);
  headers["x-mise-sync"] = "3";
  assert.equal((await send(data, headers)).status(), 400);
  const grant = await (
    await c.request.get(url + "/api/workspaces/access", { headers })
  ).json();
  const scope = {
    workspaceId: data.workspaceId,
    membershipId: grant.workspace.membershipId,
  };
  const snapshot = async () =>
    (
      await c.request.get(
        url + "/api/sync/bootstrap?" + new URLSearchParams(scope),
        { headers },
      )
    ).json();
  const before = await snapshot();
  assert.deepEqual(before.records, [result[0].record]);
  const sent = [];
  c.on("request", (r) => {
    if (r.url().endsWith("/sync/push")) sent.push(r.postDataJSON());
  });
  root = resolve("apps/web/dist");
  const accepted = p.waitForEvent("dialog");
  await p.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await (await accepted).accept();
  await untilTrue(() => waiting(p));
  await p.close();
  p = await c.newPage();
  await p.goto(url);
  await see(p, "Recupera los cambios de tu cocina");
  assert.deepEqual(sent, []);
  const reply = p.waitForResponse((r) => r.url().endsWith("/sync/push"));
  p.once("dialog", (d) => d.accept());
  await click(p, "Reanudar cambios de mi cocina");
  assert.deepEqual(await (await reply).json(), result);
  await see(p, "Sincronizado");
  assert.deepEqual(sent, [{ ...data, ...scope }]);
  const altered = structuredClone(sent[0]);
  altered.operations[0].payload.name = "Alterada";
  assert.equal(
    (await (await send(altered, headers)).json())[0].reason,
    "id-reused",
  );
  assert.deepEqual(await snapshot(), before);
});

test("F8.1D waiting worker refuses legacy activation over a second editor and recovers on close", async (t) => {
  const previous = resolve(process.env.MISE_PREVIOUS_DIST);
  const old = await import(resolve(previous, "../../api/dist/server.js"));
  let root = previous;
  const { url, c, cutover, browser } = await fixture(
    t,
    51855,
    () => root,
    old.createServer,
  );
  const p = await c.newPage(),
    q = await c.newPage();
  for (const page of [p, q]) {
    await page.goto(url);
    await see(page, "Sincronizado");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
  }
  await click(q, "Recetas");
  await click(q, "Nueva receta");
  const input = field(q, "Nombre de la receta");
  await input.fill("Edición anterior");
  root = resolve("apps/web/dist");
  // A clean installation must not accept the old server's discovery response.
  const clean = await browser.newContext({ serviceWorkers: "block" });
  await clean.addCookies(await c.cookies());
  const fresh = await clean.newPage();
  fresh.setDefaultTimeout(6500);
  const attempts = [];
  fresh.on("request", (r) => {
    if (r.url().includes("/api/"))
      attempts.push([new URL(r.url()).pathname, r.headers()["x-mise-sync"]]);
  });
  await fresh.goto(url);
  await fresh.getByText(/Actualiza Mise/).waitFor();
  assert.deepEqual(attempts, [["/api/workspaces/access", "3"]]);
  assert.equal(await fresh.locator(".shell").count(), 0);
  await clean.close();
  await cutover();
  for (const page of [p, q]) {
    await page.evaluate(() => dispatchEvent(new Event("focus")));
    await see(page, "Actualiza Mise para sincronizar");
  }
  await p.evaluate(() =>
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data?.type === "MISE_UPDATE_BUSY") window.deferred = true;
    }),
  );
  p.on("dialog", (d) => d.accept());
  q.on("dialog", (d) => d.dismiss());
  await p.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await p.waitForFunction(() => window.deferred);
  assert.equal(await input.inputValue(), "Edición anterior");
  assert.equal(
    await p.evaluate(
      async () => !!(await navigator.serviceWorker.ready).waiting,
    ),
    true,
  );
  await p.close();
  await field(q, "Desayuno").check();
  await click(q, "Guardar receta");
  await see(q, "Pendientes: 1");
  await q.close();
  const current = await c.newPage();
  await current.goto(url);
  await see(current, "Recupera los cambios de tu cocina");
  await click(current, "Recetas");
  await see(current, "Edición anterior");
});

test("F8.1D mixed bundles, original grant rotation and interrupted discovery", async (t) => {
  const previous = resolve(process.env.MISE_PREVIOUS_DIST);
  let root = previous;
  const old = await import(resolve(previous, "../../api/dist/server.js"));
  const { url, c, cutover, browser } = await fixture(
    t,
    51856,
    () => root,
    old.createServer,
  );
  const p = await c.newPage();
  await p.goto(url);
  await see(p, "Sincronizado");
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await p.reload();
  await see(p, "Sincronizado");
  assert.ok(await p.evaluate(() => !!navigator.serviceWorker.controller));
  const a = await (await c.request.get(url + "/api/workspaces/access")).json();
  await c.setOffline(true);
  await click(p, "Recetas");
  await click(p, "Nueva receta");
  await field(p, "Nombre de la receta").fill("Antes de salir");
  await field(p, "Desayuno").check();
  await click(p, "Guardar receta");
  await see(p, "Pendientes: 1");
  const { PrismaService } =
    await import("../../api/dist/database/prisma.module.js");
  const db = new PrismaService();
  t.after(() => db.$disconnect());
  const userId = a.user.id;
  const owner = () =>
    db.workspaceMember.findFirstOrThrow({ where: { userId, role: "OWNER" } });
  const original = await owner();
  const host = await db.user.create({
    data: { email: crypto.randomUUID() + "@example.org", name: "Host" },
    include: { personalWorkspace: true },
  });
  const member = await db.workspaceMember.create({
    data: { workspaceId: host.personalWorkspace.id, userId, role: "MEMBER" },
  });
  await db.workspaceMember.delete({
    where: { membershipId: member.membershipId },
  });
  assert.notEqual((await owner()).membershipId, original.membershipId);
  await cutover();
  const pushes = [];
  c.on("request", (r) => {
    if (r.url().endsWith("/sync/push")) pushes.push(r.postDataJSON());
  });
  await c.setOffline(false);
  await see(p, "Actualiza Mise para sincronizar");
  const cold = await browser.newContext({ serviceWorkers: "block" });
  await cold.addCookies(await c.cookies());
  const fresh = await cold.newPage();
  fresh.setDefaultTimeout(6500);
  const rejection = fresh.waitForResponse((r) =>
    r.url().endsWith("/workspaces/access"),
  );
  await fresh.goto(url);
  assert.equal((await rejection).status(), 426);
  await see(fresh, "Servidor temporalmente no disponible");
  assert.equal(await fresh.locator(".shell").count(), 0);
  await cold.close();
  root = resolve("apps/web/dist");
  let q = await c.newPage();
  // Model a hard reload that gets the new document while a previous tab stays controlled.
  const session = await c.newCDPSession(q);
  await session.send("Network.enable");
  await session.send("Network.setBypassServiceWorker", { bypass: true });
  const accesses = [];
  q.on("request", (r) => {
    if (r.url().includes("/api/")) accesses.push(r.url());
  });
  await q.goto(url);
  await q
    .getByText(/Esperando una actualización compatible|Hay una nueva versión/)
    .waitFor();
  assert.equal(await q.locator(".shell").count(), 0);
  assert.deepEqual(accesses, []);
  await untilTrue(() => waiting(p));
  await p.evaluate(() => dispatchEvent(new Event("focus")));
  await see(p, "Antes de salir");
  assert.equal(await q.locator(".shell").count(), 0);
  assert.deepEqual(accesses, []);
  await q.close();
  await p.close();
  q = await c.newPage();
  const held = Promise.withResolvers(),
    release = Promise.withResolvers();
  await q.route(
    "**/workspaces/access",
    async (route) => {
      held.resolve();
      await release.promise;
      await route.abort();
    },
    { times: 1 },
  );
  await q.goto(url);
  await held.promise;
  assert.equal(await q.locator(".shell").count(), 0);
  release.resolve();
  await q.getByText(/No se pudo validar la actualización/).waitFor();
  await click(q, "Reintentar");
  await see(q, "Recupera los cambios de tu cocina");
  assert.equal(p.isClosed(), true);
  await see(q, "Recupera los cambios de tu cocina");
  assert.deepEqual(pushes, []);
  await click(q, "Recetas");
  await see(q, "Antes de salir");
  assert.equal(
    await db.syncReceipt.count({ where: { workspaceId: a.workspace.id } }),
    0,
  );
});
