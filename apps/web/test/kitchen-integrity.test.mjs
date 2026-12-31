import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { PrismaService } from "../../api/dist/database/prisma.module.js";
import { fixture } from "./recipe-fixture.mjs";
import {
  options,
  setup,
  amount,
  field,
  see,
  click,
} from "./shopping-fixture.mjs";
import { FixtureStore } from "../../../packages/validation/test/fixtures.mjs";
import { chromium } from "playwright-core";
import { LocalStore, StaleResolution } from "@mise/sync";

const review = "Recupera los cambios de tu cocina",
  resume = "Reanudar cambios de mi cocina";
const name = (p) => field(p, "Nombre de la receta");
async function draft(p, label) {
  await click(p, "Recetas");
  await click(p, "Nueva receta");
  await name(p).fill(label);
  await field(p, "Desayuno").check();
  await click(p, "Guardar receta");
  await see(p, label);
}
async function env(t, port) {
  const ctx = await fixture(t, port),
    db = new PrismaService();
  t.after(() => db.$disconnect());
  const { c, url } = ctx;
  const a = await (
    await c.request.get(url + "/api/workspaces/access", {
      headers: { "x-mise-sync": "3" },
    })
  ).json();
  const host = await db.user.create({
    data: { name: "Host", email: uuid() + "@example.org" },
    include: { personalWorkspace: true },
  });
  const join = () =>
    db.workspaceMember.create({
      data: {
        userId: a.user.id,
        workspaceId: host.personalWorkspace.id,
        role: "MEMBER",
      },
    });
  const leave = (m) =>
    db.workspaceMember.delete({ where: { membershipId: m.membershipId } });
  const open = async (status = "Sincronizado") => {
    const p = await c.newPage();
    await p.goto(url);
    await see(p, status);
    return p;
  };
  return { ...ctx, db, a, join, leave, open };
}
test(
  "F81-01 held dialog cannot release a second tab's work",
  options,
  async (t) => {
    const { c, a, db, join, leave, open } = await env(t, 51832);
    const p = await open(),
      sends = [];
    c.on("request", (r) => {
      if (r.url().endsWith("/sync/push")) sends.push(r.postDataJSON());
    });
    await c.setOffline(true);
    await draft(p, "Uno");
    await leave(await join());
    await c.setOffline(false);
    await see(p, review);
    await p.reload();
    await see(p, review);
    const q = await open(review);
    const pending = p.waitForEvent("dialog"),
      action = click(p, resume),
      dialog = await pending;
    try {
      await draft(q, "Dos");
      await see(q, "Pendientes: 2");
      assert.equal(sends.length, 0);
    } finally {
      await dialog.accept();
    }
    await action;
    await Promise.race([
      p.getByText(/Los cambios pendientes se actualizaron/).waitFor(),
      see(q, "Sincronizado"),
    ]);
    const where = { workspaceId: a.workspace.id };
    assert.equal(sends.length, 0);
    assert.equal(await db.syncEvent.count({ where }), 0);
    await see(q, review);
    const read = () =>
      q.evaluate(
        async (key) => {
          const database = await new Promise((resolve) => {
            const r = indexedDB.open(key);
            r.onsuccess = () => resolve(r.result);
          });
          const tx = database.transaction(["outbox", "meta"]);
          const all = await Promise.all(
            [
              tx.objectStore("outbox").getAll(),
              tx.objectStore("meta").get("review"),
            ].map(
              (r) =>
                new Promise((resolve) => {
                  r.onsuccess = () => resolve(r.result);
                }),
            ),
          );
          database.close();
          return all;
        },
        "mise:" + a.user.id + ":" + a.workspace.id,
      );
    const [entries, marker] = await read();
    assert.ok(marker);
    assert.equal(entries.length, 2);
    p.once("dialog", (d) => d.accept());
    await click(p, resume);
    await see(p, "Sincronizado");
    await q.reload();
    await see(q, "Sincronizado");
    assert.deepEqual(
      sends.map((s) => s.operations),
      [entries.map((e) => e.op)],
    );
    assert.deepEqual(await read(), [[], undefined]);
    for (const table of ["recipe", "syncReceipt", "syncEvent"])
      assert.equal(await db[table].count({ where }), 2);
  },
);

test("F81-01 revision binds ordered operations, states, authorization and affected remote rows", async (t) => {
  const membershipId = uuid(),
    a = {
      user: { id: uuid() },
      workspace: { id: uuid(), membershipId, role: "OWNER" },
      context: uuid(),
      generation: uuid(),
    };
  const db = new FixtureStore(a);
  t.after(() => db.delete());
  await db.meta.put(membershipId, "owner");
  await db.meta.put(membershipId, "review");
  const op = await db.note("primera");
  const initial = await db.review();
  await db.note("siguiente", op.aggregateId);
  await assert.rejects(db.resume(initial), StaleResolution);
  const [first, second] = await db.outbox.toArray();
  const stale = async (change) => {
    const seen = await db.review();
    await change();
    await assert.rejects(db.resume(seen), StaleResolution);
    assert.equal(await db.meta.get("review"), membershipId);
  };
  for (const patch of [
    { "op.operationId": uuid() },
    { "op.payload": { text: "otra" } },
    { "op.baseVersion": 3 },
    { state: "rejected" },
    { state: "conflict" },
  ]) {
    await stale(() => db.outbox.update(first.seq, patch));
    await db.outbox.put(first);
  }
  await stale(() => db.outbox.delete(second.seq));
  await db.outbox.put(second);
  await stale(() => db.outbox.update(second.seq, { "op.aggregateId": uuid() }));
  await db.outbox.put(second);
  await stale(() => {
    a.context = uuid();
  });
  await stale(() => {
    a.generation = uuid();
  });
  await stale(() => {
    a.workspace.membershipId = uuid();
  });
  a.workspace.membershipId = membershipId;
  const remote = {
    aggregateId: op.aggregateId,
    version: 2,
    entity: "note",
    payload: { text: "remota" },
    deletedAt: null,
    updatedAt: new Date().toISOString(),
  };
  const pull = (row) =>
    db.applyPage({ records: [row], nextCursor: "test", hasMore: false }, false);
  await stale(() => pull(remote));
  const seen = await db.review();
  await pull({ ...remote, aggregateId: uuid() });
  const abort = t.mock.method(db.meta, "delete", async () => {
    throw new DOMException("Cancelada", "AbortError");
  });
  await assert.rejects(db.resume(seen), { name: "AbortError" });
  abort.mock.restore();
  assert.equal(await db.meta.get("review"), membershipId);
  const results = await Promise.allSettled([db.resume(seen), db.resume(seen)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.deepEqual(await db.outbox.toArray(), [first, second]);
});

const transition = (p, event) =>
  p.evaluate(
    (type) => dispatchEvent(new PageTransitionEvent(type, { persisted: true })),
    event,
  );
async function restore(p, locator, value) {
  await transition(p, "pagehide");
  assert.equal(await locator.count(), 0);
  await transition(p, "pageshow");
  await locator.waitFor();
  assert.equal(await locator.inputValue(), value);
}
test(
  "F81-02 persisted show, suspended recipes, metadata and changed grant",
  options,
  async (t) => {
    const { open, a, c, db, join } = await env(t, 51833);
    const p = await open();
    await click(p, "Recetas");
    await click(p, "Nueva receta");
    await name(p).fill("Texto privado");
    await c.setOffline(true);
    await transition(p, "pageshow");
    assert.equal(await name(p).count(), 1);
    await restore(p, name(p), "Texto privado");
    await c.setOffline(false);
    await field(p, "Desayuno").check();
    await field(p, "Buscar o crear ingrediente").fill("Papa");
    await click(p, "Crear y añadir «Papa»");
    await field(p, "Cantidad").fill("12");
    await field(p, "Paso 1").fill("Cortar");
    await click(p, "Añadir paso");
    await field(p, "Paso 2").fill("Lavar");
    await click(p, "Subir paso 2");
    await restore(p, field(p, "Paso 1"), "Lavar");
    assert.equal(await field(p, "Paso 2").inputValue(), "Cortar");
    assert.equal(await field(p, "Cantidad").inputValue(), "12");
    await click(p, "Guardar receta");
    await see(p, "Sincronizado");
    await click(p, "Editar");
    await name(p).fill("Edición privada");
    const focus = () => p.evaluate(() => dispatchEvent(new Event("focus")));
    await p.route("**/workspaces/access", (r) => r.abort());
    await focus();
    await see(p, "Sin conexión");
    await p.unroute("**/workspaces/access");
    await restore(p, name(p), "Edición privada");
    const stalled = Promise.withResolvers();
    await p.route("**/workspaces/access", () => stalled.resolve());
    await focus();
    await stalled.promise;
    await p
      .getByText("Servidor temporalmente no disponible", { exact: true })
      .first()
      .waitFor({ timeout: 15500 });
    await p.unroute("**/workspaces/access");
    await restore(p, name(p), "Edición privada");
    await p.evaluate(() => {
      dispatchEvent(new Event("blur"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await see(p, "Sincronizado");
    for (const status of [429, 500, 502, 503, 504]) {
      await p.route("**/workspaces/access", (r) => r.fulfill({ status }));
      const done = p.waitForResponse((r) => r.status() === status);
      await focus();
      await done;
      await p.unroute("**/workspaces/access");
      // Complete this outage before injecting the next independent status.
      const recovered = p.waitForResponse(
        (r) => r.url().includes("/sync/pull?") && r.ok(),
      );
      await restore(p, name(p), "Edición privada");
      await recovered;
      await see(p, "Sincronizado");
      assert.equal(await name(p).inputValue(), "Edición privada");
    }
    await db.workspace.update({
      where: { id: a.workspace.id },
      data: { name: "Cocina renombrada" },
    });
    await focus();
    await p
      .getByText("Cocina renombrada", { exact: true })
      .first()
      .waitFor({ state: "attached" });
    // Finish the pageshow access check before changing membership.
    const restoredAccess = p.waitForRequest((r) =>
      r.url().endsWith("/workspaces/access"),
    );
    await restore(p, name(p), "Edición privada");
    const restoredResponse = await (await restoredAccess).response();
    await restoredResponse.finished();
    const guest = await db.user.create({
      data: { name: "Visita", email: uuid() + "@example.org" },
    });
    const member = await db.workspaceMember.create({
      data: { userId: guest.id, workspaceId: a.workspace.id, role: "MEMBER" },
    });
    const refreshedAccess = p.waitForRequest((r) =>
      r.url().endsWith("/workspaces/access"),
    );
    await focus();
    const response = await (await refreshedAccess).response();
    assert.equal((await response.json()).workspace.hasOtherMembers, true);
    await restore(p, name(p), "Edición privada");
    await db.workspaceMember.delete({
      where: { membershipId: member.membershipId },
    });
    await click(p, "Perfil y preferencias");
    await transition(p, "pagehide");
    await p.evaluate(() => {
      window.leaked = false;
      new MutationObserver((records) => {
        for (const n of [
          ...document.querySelectorAll("input,textarea"),
          ...records.flatMap((r) => [...r.addedNodes]),
        ]) {
          if (
            [
              n.textContent,
              n.value,
              ...Array.from(
                n.querySelectorAll?.("input,textarea") ?? [],
                (x) => x.value,
              ),
            ]
              .join(" ")
              .includes("Edición privada")
          )
            window.leaked = true;
        }
      }).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
    });
    await join();
    const q = await open();
    await see(q, "Sincronizado");
    await transition(p, "pageshow");
    await see(p, "Sincronizado");
    assert.equal(await name(p).count(), 0);
    assert.equal(await p.evaluate(() => window.leaked), false);
  },
);
test(
  "F81-02 purchase proposals and plans stay in their editors",
  options,
  async (t) => {
    const { p, c, url } = await setup(t, 51834);
    const q = await c.newPage();
    await q.goto(url);
    await click(q, "Planes");
    await click(q, "Nuevo plan");
    const plan = field(q, "Nombre del plan (opcional)");
    await plan.fill("Otro menú");
    await restore(q, plan, "Otro menú");
    await c.setOffline(true);
    await amount(p).fill("324");
    await p.getByText("Producto adicional", { exact: true }).click();
    await field(p, "Nota opcional").fill("Falta una parte");
    await field(p, "Producto").fill("Aceite");
    await field(p, "Cantidad opcional").fill("3");
    await restore(p, amount(p), "324");
    assert.equal(
      await field(p, "Nota opcional").inputValue(),
      "Falta una parte",
    );
    assert.equal(await field(p, "Producto").inputValue(), "Aceite");
    assert.equal(await field(p, "Cantidad opcional").inputValue(), "3");
  },
);

test(
  "F81-02 actual browser history with Chromium BFCache enabled",
  options,
  async (t) => {
    const { url, login, credentials } = await fixture(t, 51835);
    const browser = await chromium.launch({
      channel: "chrome",
      ignoreDefaultArgs: ["--disable-back-forward-cache"],
    });
    t.after(() => browser.close());
    const context = await browser.newContext();
    await login(context, credentials, false);
    const p = await context.newPage();
    p.setDefaultTimeout(6500);
    await p.addInitScript(() =>
      addEventListener("pageshow", (e) => {
        window.wasCached = e.persisted;
      }),
    );
    await p.goto(url);
    await see(p, "Sincronizado");
    await click(p, "Recetas");
    await click(p, "Nueva receta");
    await name(p).fill("Volver");
    p.on("dialog", (d) => d.accept());
    await p.goto(url + "/mise-192.png");
    await p.goBack({ waitUntil: "commit" });
    await p.waitForFunction(
      () => typeof window.wasCached === "boolean" && location.pathname === "/",
    );
    const cached = await p.evaluate(() => window.wasCached);
    console.log(
      "F81-02 back persisted",
      cached,
      await p.evaluate(() =>
        performance
          .getEntriesByType("navigation")[0]
          ?.notRestoredReasons?.reasons?.map((r) => r.reason),
      ),
    );
    if (cached) assert.equal(await name(p).inputValue(), "Volver");
    else await see(p, "Sincronizado");
    await p.goForward({ waitUntil: "commit" });
    await p.waitForURL(url + "/mise-192.png");
  },
);

test("F81-01 authorization expires inside a transaction, opaque rejection keeps draft", async (t) => {
  const membershipId = uuid(),
    account = {
      user: { id: uuid() },
      workspace: { id: uuid(), role: "OWNER", membershipId },
      context: uuid(),
    };
  let authorized = true;
  const db = new LocalStore(account, undefined, () => authorized);
  t.after(() => db.delete());
  const add = () =>
    db.write(db.create("ingredient"), "create", {
      name: "Sal",
      normalizedName: "sal",
    });
  const put = db.outbox.add.bind(db.outbox);
  const interrupt = t.mock.method(db.outbox, "add", async (row) => {
    const id = await put(row);
    authorized = false;
    return id;
  });
  await assert.rejects(add(), { name: "AbortError" });
  interrupt.mock.restore();
  assert.equal(await db.outbox.count(), 0);
  assert.equal(await db.drafts.count(), 0);
  authorized = true;
  const op = await add();
  await db.meta.put(membershipId, "owner");
  await db.meta.put(membershipId, "review");
  const seen = await db.review();
  authorized = false;
  await assert.rejects(db.resume(seen), { name: "AbortError" });
  assert.equal(await db.meta.get("review"), membershipId);
  authorized = true;
  await db.resume(seen);
  await db.acknowledge(await db.batch(), [
    {
      operationId: op.operationId,
      status: "rejected",
      record: null,
      reason: "forbidden",
    },
  ]);
  assert.equal((await db.outbox.toArray())[0].state, "rejected");
  assert.deepEqual((await db.drafts.get(op.aggregateId)).payload, op.payload);
});

test(
  "F81-02 short grant and separate tab deadlines cannot restore an expired editor",
  options,
  async (t) => {
    const { c, join, open } = await env(t, 51836);
    await join();
    const q = await open(),
      p = await open();
    await c.setOffline(true);
    await p.evaluate(async () => {
      await new Promise((resolve, reject) => {
        const r = indexedDB.open("mise-access");
        r.onsuccess = () => {
          const d = r.result,
            tx = d.transaction("access", "readwrite"),
            table = tx.objectStore("access"),
            read = table.get("active");
          read.onsuccess = () => {
            const expiresAt = new Date(Date.now() + 300000).toISOString();
            table.put(
              { ...read.result, expiresAt, grantExpiresAt: expiresAt },
              "active",
            );
          };
          tx.oncomplete = () => {
            d.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      });
    });
    await p.reload();
    await click(p, "Recetas");
    await click(p, "Nueva receta");
    await name(p).fill("Debe desaparecer");
    await transition(p, "pagehide");
    await p.evaluate(() => {
      const now = Date.now();
      Date.now = () => now + 300001;
    });
    await transition(p, "pageshow");
    await p.getByText(/cocina compartida venció/).waitFor();
    await q.getByText(/cocina compartida venció/).waitFor();
    await p.reload();
    await p.getByText(/cocina compartida venció/).waitFor();
    assert.equal(await name(p).count(), 0);
  },
);
