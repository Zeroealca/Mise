import "../../api/test/setup.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { PrismaService } from "../../api/dist/database/prisma.module.js";
import { fixture } from "./recipe-fixture.mjs";
import {
  setup,
  openList,
  documentReady,
  click,
  see,
  field,
  options,
  amount,
} from "./shopping-fixture.mjs";

async function records(p, name, store) {
  return p.evaluate(
    ({ name, store }) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open(name);
        req.onsuccess = () => {
          const db = req.result;
          const query = db.transaction(store).objectStore(store).getAll();
          query.onsuccess = () => resolve(query.result);
          query.onerror = () => reject(query.error);
          db.close();
        };
        req.onerror = () => reject(req.error);
      }),
    { name, store },
  );
}
const focus = (p) => p.evaluate(() => dispatchEvent(new Event("focus")));
const access = async (c, url) => {
  const response = await c.request.get(url + "/api/workspaces/access", {
    headers: { "x-mise-sync": "3" },
  });
  assert.equal(response.status(), 200);
  return response.json();
};
export async function draft(p, name) {
  await click(p, "Recetas");
  await click(p, "Nueva receta");
  await field(p, "Nombre de la receta").fill(name);
  await field(p, "Desayuno").check();
  await click(p, "Guardar receta");
  await see(p, name);
}
function database(t) {
  const db = new PrismaService();
  t.after(() => db.$disconnect());
  return db;
}

test(
  "F8.1B offline owner recovery, revocation across tabs and separate readmission",
  options,
  async (t) => {
    const { url, c } = await fixture(t, 51681);
    const db = database(t);
    const a = await access(c, url);
    const owner = "mise:" + a.user.id + ":" + a.workspace.id;
    const host = await db.user.create({
      data: { name: "Anfitrión", email: crypto.randomUUID() + "@example.org" },
      include: { personalWorkspace: true },
    });
    const workspaceId = host.personalWorkspace.id;
    await db.workspace.update({
      where: { id: workspaceId },
      data: { name: "Cocina externa B" },
    });
    const join = () =>
      db.workspaceMember.create({
        data: { workspaceId, userId: a.user.id, role: "MEMBER" },
      });
    const remove = (membershipId) =>
      db.workspaceMember.delete({ where: { membershipId } });
    const p = await c.newPage();
    const requests = [],
      pushes = [];
    const leaks = [];
    await c.exposeBinding("reportLeak", (_, value) => leaks.push(value));
    await c.addInitScript(() => {
      let forbidden = "";
      new MutationObserver((list) => {
        const text = document.body?.textContent ?? "";
        if (text.includes("Cocina externa B")) forbidden = "Original A";
        // The profile action is also called Mi cocina in a shared workspace.
        if (
          document.querySelector(".kitchen-name")?.textContent === "Mi cocina"
        )
          forbidden = "Pendiente de B";
        if (
          forbidden &&
          (text.includes(forbidden) ||
            list.some((r) =>
              [...r.addedNodes].some((n) => n.textContent?.includes(forbidden)),
            ))
        )
          void window.reportLeak(forbidden);
      }).observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    });
    c.on("request", (r) => {
      if (!r.url().includes("/api/")) return;
      requests.push(r.url().split("/api/")[1].split("?")[0]);
      if (r.url().includes("/api/sync/")) {
        assert.equal(r.headers()["x-mise-sync"], "3");
        assert.ok(r.headers()["x-mise-context"]);
        if (r.method() === "POST") pushes.push(r.postDataJSON());
        else assert.ok(new URL(r.url()).searchParams.has("membershipId"));
      }
    });
    await p.goto(url);
    await see(p, "Sincronizado");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    console.log(
      "F8 opening requests",
      requests,
      "access bytes",
      Buffer.byteLength(JSON.stringify(a)),
    );
    await c.setOffline(true);
    const before = requests.length;
    await draft(p, "Original A");
    await see(p, "Pendientes: 1");
    const [original] = await records(p, owner, "outbox");
    const m = await join();
    const begin = performance.now();
    await p.reload();
    await click(p, "Recetas");
    await see(p, "Original A");
    console.log(
      "F8 offline open ms",
      Math.round(performance.now() - begin),
      "API",
      requests.length - before,
    );
    assert.equal(requests.length, before);
    await c.setOffline(false);
    await p
      .getByText("Cocina externa B", { exact: true })
      .waitFor({ state: "attached" });
    await see(p, "Sincronizado");
    assert.equal(pushes.length, 0);
    await click(p, "Perfil y preferencias");
    assert.equal(await p.getByText("Respaldo JSON").count(), 0);
    await p.keyboard.press("Escape");
    const member =
      "mise:" + a.user.id + ":" + workspaceId + ":" + m.membershipId;
    await draft(p, "Receta externa");
    await see(p, "Sincronizado");
    assert.equal(pushes[0].membershipId, m.membershipId);
    await click(p, "Hoy");
    const peer = await c.newPage();
    await peer.goto(url);
    await see(peer, "Sincronizado");
    await c.setOffline(true);
    await draft(p, "Pendiente de B");
    await see(p, "Pendientes: 1");
    await peer.reload();
    await click(peer, "Recetas");
    await see(peer, "Pendiente de B");
    const queued = await records(p, member, "outbox");
    await remove(m.membershipId);
    await c.setOffline(false);
    for (const tab of [p, peer])
      await see(tab, "Recupera los cambios de tu cocina");
    assert.equal(pushes.length, 1);
    assert.deepEqual((await records(p, owner, "outbox"))[0].op, original.op);
    p.once("dialog", (d) => d.accept());
    await click(p, "Reanudar cambios de mi cocina");
    await see(p, "Sincronizado");
    await p.waitForFunction(
      () => !document.body.innerText.includes("Recupera los cambios"),
    );
    assert.deepEqual(pushes[1].operations, [original.op]);
    assert.notEqual(pushes[1].membershipId, a.workspace.membershipId);
    await peer.close();
    const next = await join();
    await focus(p);
    await p
      .getByText("Cocina externa B", { exact: true })
      .waitFor({ state: "attached" });
    await see(p, "Sincronizado");
    await click(p, "Recetas");
    await see(p, "Receta externa");
    assert.equal(await p.getByText("Pendiente de B").count(), 0);
    assert.deepEqual(await records(p, member, "outbox"), queued);
    assert.equal(
      (
        await records(
          p,
          member.replace(m.membershipId, next.membershipId),
          "outbox",
        )
      ).length,
      0,
    );
    assert.equal(pushes.length, 2);
    assert.deepEqual(leaks, []);
    console.log(
      "F8 push bytes",
      pushes.map((x) => Buffer.byteLength(JSON.stringify(x))),
      "suspended serialized bytes",
      (
        await Promise.all(
          ["remote", "drafts", "meta", "outbox", "recovery"].map((table) =>
            records(p, member, table),
          ),
        )
      ).map((x) => Buffer.byteLength(JSON.stringify(x))),
    );
  },
);

test(
  "F8.1B real member plans, recipe, purchases, print and expiry",
  options,
  async (t) => {
    const { url, c, browser, login } = await setup(t, 51682);
    const db = database(t);
    const a = await access(c, url);
    const shared = await browser.newContext();
    shared.setDefaultTimeout(6500);
    await login(shared, {
      name: "Bea",
      email: crypto.randomUUID() + "@example.org",
      password: crypto.randomUUID(),
    });
    const b = await access(shared, url);
    const grant = await db.workspaceMember.create({
      data: { workspaceId: a.workspace.id, userId: b.user.id, role: "MEMBER" },
    });
    const current = await access(shared, url);
    assert.equal(current.workspace.membershipId, grant.membershipId);
    assert.ok(Date.parse(current.grantExpiresAt) <= Date.now() + 86400000);
    const owner = await access(c, url);
    assert.ok(owner.workspace.hasOtherMembers);
    assert.equal(owner.grantExpiresAt, owner.expiresAt);
    const p = await shared.newPage();
    const sizes = [];
    p.on("response", async (r) => {
      if (r.url().includes("/sync/pull?") && r.ok())
        sizes.push((await r.body().catch(() => [])).length);
    });
    await p.goto(url);
    await see(p, "Sincronizado");
    await openList(p);
    await amount(p).fill("450");
    await click(p, "Registrar compra");
    await p.getByText(/Comprado 450 g/).waitFor();
    await click(p, "Incorporar compras a la despensa");
    await click(p, "Confirmar entrada");
    await see(p, "Sincronizado");
    const ownerPage = await c.newPage();
    await ownerPage.goto(url);
    await click(ownerPage, "Despensa");
    await ownerPage
      .getByText(/ · 450 g$/)
      .first()
      .waitFor();
    await ownerPage.close();
    await see(p, "Sincronizado");
    await p.evaluate(() => {
      window.print = () => {};
    });
    await documentReady(p);
    await shared.setOffline(true);
    await p.evaluate(async () => {
      const req = indexedDB.open("mise-access");
      await new Promise((resolve) => {
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction("access", "readwrite"),
            table = tx.objectStore("access"),
            read = table.get("active");
          read.onsuccess = () =>
            table.put(
              {
                ...read.result,
                grantExpiresAt: new Date(Date.now() + 4000).toISOString(),
              },
              "active",
            );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      });
    });
    await p.reload();
    await openList(p);
    await p.evaluate(() => {
      window.print = () => {};
    });
    await documentReady(p);
    await p
      .getByText(/acceso sin conexión a la cocina compartida venció/)
      .waitFor();
    assert.equal(await p.locator("#print-plan").count(), 0);
    assert.ok(!(await p.locator("body").innerText()).includes("Paso privado"));
    await shared.setOffline(false);
    await see(p, "Sincronizado");
    console.log("F8 pull bytes", sizes);
    await click(p, "Recetas");
    await click(p, "Nueva receta");
    await field(p, "Nombre de la receta").fill("Pan de Bea");
    await field(p, "Desayuno").check();
    await field(p, "Buscar o crear ingrediente").fill("Harina");
    await click(p, "Crear y añadir «Harina»");
    await field(p, "Cantidad").fill("200");
    await field(p, "Paso 1").fill("Mezclar");
    await click(p, "Guardar receta");
    await see(p, "Pan de Bea");
    await see(p, "Sincronizado");
    await click(p, "Planes");
    await click(p, "Menú privado");
    const planAck = p.waitForResponse(
      (r) =>
        r.url().endsWith("/sync/push") &&
        r.request().postDataJSON().operations[0].entity === "plan",
    );
    await click(p, "Bloquear");
    assert.equal((await planAck).status(), 200);
    await see(p, "Sincronizado");
    await click(p, "Hoy");
    const receipts = await db.syncReceipt.findMany({
      where: { actorId: b.user.id, workspaceId: a.workspace.id },
    });
    assert.deepEqual(
      new Set(
        receipts
          .filter((x) => x.result.status === "applied")
          .map((x) => x.result.record.entity),
      ),
      new Set(["recipe", "plan", "ingredient", "shopping", "pantry"]),
    );
    await openList(p);
    await p.evaluate(() => {
      window.print = () => {};
    });
    await documentReady(p);
    await db.workspaceMember.delete({
      where: { membershipId: grant.membershipId },
    });
    await focus(p);
    await p.locator("#print-plan").waitFor({ state: "detached" });
    await see(p, "Sincronizado");
    await click(p, "Perfil y preferencias");
    await see(p, "Respaldo JSON");
  },
);

test("F8.1B stale membership across successive grants", options, async (t) => {
  const { c, url } = await fixture(t, 21684);
  const db = database(t);
  const a = await access(c, url);
  const host = await db.user.create({
    data: { name: "Equipo", email: crypto.randomUUID() + "@example.org" },
    include: { personalWorkspace: true },
  });
  const workspaceId = host.personalWorkspace.id;
  await db.workspace.update({
    where: { id: workspaceId },
    data: { name: "Cocina de prueba" },
  });
  for (const phase of ["bootstrap", "pull", "push"]) {
    await t.test(phase, async () => {
      const m = await db.workspaceMember.create({
        data: { workspaceId, userId: a.user.id, role: "MEMBER" },
      });
      const p = await c.newPage();
      const draftVisible = Promise.withResolvers();
      const responded = Promise.withResolvers();
      const outgoing = [];
      p.on("request", (r) => {
        if (r.url().endsWith("/sync/push")) outgoing.push(r.postDataJSON());
      });
      await p.route(
        "**/api/sync/" + phase + "*",
        async (route) => {
          // Keep the local draft observable before revocation replaces the workspace.
          if (phase === "push") await draftVisible.promise;
          await db.workspaceMember.delete({
            where: { membershipId: m.membershipId },
          });
          const response = await route.fetch();
          responded.resolve([
            response.status(),
            (await response.json()).reason,
          ]);
          await route.fulfill({ response });
        },
        { times: 1 },
      );
      await p.goto(url);
      if (phase === "push") {
        await see(p, "Sincronizado");
        try {
          await draft(p, "Pendiente no transferible");
        } finally {
          draftVisible.resolve();
        }
      }
      assert.deepEqual(await responded.promise, [409, "stale-membership"]);
      await p
        .getByText(a.workspace.name, { exact: true })
        .waitFor({ state: "attached" });
      await see(p, "Sincronizado");
      await click(p, "Recetas");
      assert.equal(await p.getByText("Pendiente no transferible").count(), 0);
      assert.equal(outgoing.length, phase === "push" ? 1 : 0);
      if (phase === "push") {
        const queued = await records(
          p,
          "mise:" + a.user.id + ":" + workspaceId + ":" + m.membershipId,
          "outbox",
        );
        assert.deepEqual(
          queued.map((e) => e.op),
          outgoing[0].operations,
        );
      }
      assert.equal(
        await db.syncEvent.count({ where: { workspaceId: a.workspace.id } }),
        0,
      );
      await p.close();
    });
  }
});
