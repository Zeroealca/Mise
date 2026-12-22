// Run separately against the isolated PostgreSQL fixture.
import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { PrismaService } from "../../api/dist/database/prisma.module.js";
import { fixture } from "./recipe-fixture.mjs";
import { click, field, see, options } from "./shopping-fixture.mjs";
const review = "Recupera los cambios de tu cocina";
const resume = "Reanudar cambios de mi cocina";
const access = async (c, url) =>
  (
    await c.request.get(url + "/api/workspaces/access", {
      headers: { "x-mise-sync": "3" },
    })
  ).json();
async function read(tab, a) {
  return tab.evaluate(
    (key) =>
      new Promise((resolve) => {
        const r = indexedDB.open(key);
        r.onsuccess = () => {
          const d = r.result,
            tx = d.transaction(["meta", "outbox"]);
          const marker = tx.objectStore("meta").get("review"),
            queue = tx.objectStore("outbox").getAll();
          tx.oncomplete = () => {
            d.close();
            resolve([marker.result, queue.result]);
          };
        };
      }),
    "mise:" + a.user.id + ":" + a.workspace.id,
  );
}
async function dialog(tab) {
  const pending = tab.waitForEvent("dialog");
  const action = click(tab, resume);
  const prompt = await pending;
  return async () => {
    await prompt.accept();
    await action;
  };
}
test(
  "F81-01 retained approval expires, rotates, signs out and cannot cross accounts",
  options,
  async (t) => {
    const { url, c, login } = await fixture(t, 51841);
    const db = new PrismaService();
    t.after(() => db.$disconnect());
    const a = await access(c, url),
      where = { workspaceId: a.workspace.id },
      sent = [];
    c.on("request", (r) => {
      if (r.url().endsWith("/sync/push")) sent.push(r.postDataJSON());
    });
    const host = await db.user.create({
      data: { name: "Host", email: crypto.randomUUID() + "@example.org" },
      include: { personalWorkspace: true },
    });
    const rotate = async () => {
      const m = await db.workspaceMember.create({
        data: {
          userId: a.user.id,
          workspaceId: host.personalWorkspace.id,
          role: "MEMBER",
        },
      });
      await db.workspaceMember.delete({
        where: { membershipId: m.membershipId },
      });
    };
    const p = await c.newPage();
    await p.goto(url);
    await see(p, "Sincronizado");
    // An offline lazy route needs the installed worker to control this page.
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    await c.setOffline(true);
    await see(p, "Sin conexión");
    await click(p, "Recetas");
    await click(p, "Nueva receta");
    await field(p, "Nombre de la receta").fill("Guardada");
    await field(p, "Desayuno").check();
    await click(p, "Guardar receta");
    await see(p, "Pendientes: 1");
    assert.equal(sent.length, 0);
    await rotate();
    await c.setOffline(false);
    await see(p, review);
    const q = await c.newPage();
    await q.goto(url);
    await see(q, review);
    const original = await read(q, a);
    await c.setOffline(true);
    await p.evaluate(() => {
      const confirm = window.confirm.bind(window);
      window.confirm = (message) => {
        const accepted = confirm(message);
        const expired = Date.now() + 10 * 86400000;
        Date.now = () => expired;
        return accepted;
      };
    });
    const expire = await dialog(p);
    await expire();
    await p
      .getByRole("alert")
      .filter({ hasText: /Tu sesión venció/i })
      .first()
      .waitFor();
    assert.deepEqual(await read(q, a), original);
    await c.setOffline(false);
    await p.reload();
    await see(p, review);
    // Let the page finish its startup turn before a native prompt can
    // suspend it while holding the kitchen lock needed by the second tab.
    const idle = async () => {
      await see(p, "Cambios pendientes");
      await p.evaluate(
        (key) => navigator.locks.request(key, () => {}),
        "mise:" + a.user.id + ":" + a.workspace.id,
      );
    };
    await idle();
    const generation = await q.evaluate(() =>
      localStorage.getItem("mise-access-v2"),
    );
    const accept = await dialog(p);
    assert.equal(sent.length, 0);
    await rotate();
    await q.evaluate(() => dispatchEvent(new Event("focus")));
    const next = await access(c, url);
    // An async predicate can resolve false on the first observation.
    // Wait for a different published generation, then prove the exact
    // membership and queue are already visible before accepting.
    await q.waitForFunction((old) => {
      const value = localStorage.getItem("mise-access-v2");
      return value?.length === 36 && value !== old;
    }, generation);
    assert.notEqual(next.workspace.membershipId, original[0]);
    assert.deepEqual(await read(q, a), [
      next.workspace.membershipId,
      original[1],
    ]);
    await see(q, review);
    await accept();
    await see(p, review);
    assert.deepEqual(await read(q, a), [
      next.workspace.membershipId,
      original[1],
    ]);
    assert.equal(sent.length, 0);
    await idle();
    const afterLogout = await dialog(p);
    q.once("dialog", (d) => d.accept());
    await click(q, "Perfil y preferencias");
    await click(q, "Cerrar sesión");
    await see(q, "Iniciar sesión");
    await login(c, {
      name: "Luis",
      email: crypto.randomUUID() + "@example.org",
      password: crypto.randomUUID(),
    });
    await afterLogout();
    await q.goto(url);
    await see(q, "Hola, Luis");
    assert.deepEqual(await read(q, a), [
      next.workspace.membershipId,
      original[1],
    ]);
    assert.equal(sent.length, 0);
    for (const table of ["syncEvent", "syncReceipt", "recipe"])
      assert.equal(await db[table].count({ where }), 0);
  },
);

test(
  "F81-01 two live approvals after a lost receipt leave one effect",
  options,
  async (t) => {
    const { url, c } = await fixture(t, 51842);
    const db = new PrismaService();
    t.after(() => db.$disconnect());
    const a = await access(c, url),
      where = { workspaceId: a.workspace.id },
      sent = [];
    const p = await c.newPage();
    await p.goto(url);
    await see(p, "Sincronizado");
    const committed = Promise.withResolvers();
    await c.route("**/sync/push", async (r) => {
      sent.push(r.request().postDataJSON().operations);
      const response = await r.fetch();
      assert.equal((await response.json())[0].status, "applied");
      if (sent.length === 1) {
        await r.abort();
        committed.resolve();
      } else await r.fulfill({ response });
    });
    await click(p, "Recetas");
    await click(p, "Nueva receta");
    await field(p, "Nombre de la receta").fill("Confirmada");
    await field(p, "Desayuno").check();
    await click(p, "Guardar receta");
    await committed.promise;
    await c.setOffline(true);
    const host = await db.user.create({
      data: { name: "Host", email: crypto.randomUUID() + "@example.org" },
      include: { personalWorkspace: true },
    });
    const member = await db.workspaceMember.create({
      data: {
        userId: a.user.id,
        workspaceId: host.personalWorkspace.id,
        role: "MEMBER",
      },
    });
    await db.workspaceMember.delete({
      where: { membershipId: member.membershipId },
    });
    await c.setOffline(false);
    await see(p, review);
    const q = await c.newPage();
    await q.goto(url);
    await see(q, review);
    const confirm = await Promise.all([dialog(p), dialog(q)]);
    assert.equal(sent.length, 1);
    await Promise.all(confirm.map((accept) => accept()));
    await see(p, "Sincronizado");
    await see(q, "Sincronizado");
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[0], sent[1]);
    assert.deepEqual(await read(p, a), [undefined, []]);
    for (const table of ["syncReceipt", "syncEvent", "recipe"])
      assert.equal(await db[table].count({ where }), 1);
  },
);

test(
  "F81-02 closing from another tab wins while a local grant replacement is pending",
  options,
  async (t) => {
    const { url, c } = await fixture(t, 51843);
    const p = await c.newPage(),
      q = await c.newPage();
    await q.goto(url);
    await see(q, "Sincronizado");
    const a = await access(c, url);
    await c.setOffline(true);
    await see(q, "Sin conexión");
    await click(q, "Recetas");
    await click(q, "Nueva receta");
    await field(q, "Nombre de la receta").fill("Conservada");
    await field(q, "Desayuno").check();
    await click(q, "Guardar receta");
    await see(q, "Pendientes: 1");
    const original = await read(q, a);
    await q.route("**/api/workspaces/access", (r) => r.abort());
    await c.setOffline(false);
    const held = Promise.withResolvers(),
      release = Promise.withResolvers(),
      finished = Promise.withResolvers();
    await p.addInitScript(() => {
      const real = Date.now;
      window.future = true;
      Date.now = () => real() + (window.future ? 864000000 : 0);
      window.exposed = false;
      new MutationObserver((entries) => {
        if (
          entries.some((e) =>
            [...e.addedNodes].some((n) => n.textContent?.includes("Hola, Eva")),
          )
        )
          window.exposed = true;
      }).observe(document, { subtree: true, childList: true });
    });
    await p.route(
      "**/workspaces/access",
      async (r) => {
        const response = await r.fetch();
        held.resolve();
        await release.promise;
        await r.fulfill({ response }).catch(() => {});
        finished.resolve();
      },
      { times: 1 },
    );
    await p.goto(url);
    await held.promise;
    await p.evaluate(() => {
      window.future = false;
    });
    q.once("dialog", (d) => d.accept());
    await click(q, "Perfil y preferencias");
    await click(q, "Cerrar sesión");
    await q.waitForFunction(() =>
      ["closing", "signed-out"].includes(
        localStorage.getItem("mise-access-v2"),
      ),
    );
    release.resolve();
    await finished.promise;
    await see(p, "Iniciar sesión");
    assert.equal(await p.evaluate(() => window.exposed), false);
    assert.deepEqual(await read(p, a), original);
    assert.equal(
      (await c.request.get(url + "/api/workspaces/access")).status(),
      401,
    );
  },
);
