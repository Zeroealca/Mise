import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import { click, field, see } from "./shopping-fixture.mjs";
import { PrismaService } from "../../api/dist/database/prisma.module.js";
import { SyncService } from "../../api/dist/sync/sync.service.js";

test("F8.1B competing original, revoked preview, suspended tab and incompatible server", async (t) => {
  const { url, c } = await fixture(t, 51685);
  const db = new PrismaService();
  t.after(() => db.$disconnect());
  const sync = new SyncService(db);
  const a = await (
    await c.request.get(url + "/api/workspaces/access", {
      headers: { "x-mise-sync": "3" },
    })
  ).json();
  const host = await db.user.create({
    data: { name: "F8", email: crypto.randomUUID() + "@example.org" },
    include: { personalWorkspace: true },
  });
  const workspaceId = host.personalWorkspace.id;
  await db.workspace.update({
    where: { id: workspaceId },
    data: { name: "Compartida C" },
  });
  const op = {
    format: 1,
    type: "create",
    entity: "recipe",
    baseVersion: 0,
    operationId: crypto.randomUUID(),
    aggregateId: crypto.randomUUID(),
    payload: {
      name: "Original D",
      categories: ["LUNCH"],
      portions: 2,
      calories: null,
      steps: [],
      ingredients: [],
    },
  };
  const write = (operation) =>
    sync.push(a.user.id, a.workspace.id, [operation], {
      membershipId: a.workspace.membershipId,
    });
  assert.equal((await write(op))[0].status, "applied");
  const p = await c.newPage();
  const pushes = [];
  p.on("request", (r) => {
    if (r.url().endsWith("/sync/push")) pushes.push(r.postDataJSON());
  });
  await p.goto(url);
  await see(p, "Sincronizado");
  await c.setOffline(true);
  await click(p, "Recetas");
  await p.getByText("Original D", { exact: true }).click();
  await click(p, "Editar");
  await field(p, "Nombre de la receta").fill("Local D");
  await click(p, "Guardar receta");
  await see(p, "Pendientes: 1");
  assert.equal(
    (
      await write({
        ...op,
        type: "update",
        operationId: crypto.randomUUID(),
        baseVersion: 1,
        payload: { ...op.payload, name: "Remota D" },
      })
    )[0].status,
    "applied",
  );
  await click(p, "Perfil y preferencias");
  await click(p, "Respaldo JSON");
  await see(p, "Exportar JSON");
  await p.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      await new Promise((resolve) => {
        window.finishRead = resolve;
      });
      return read.call(this);
    };
    window.previewSeen = false;
    new MutationObserver(() => {
      if (document.body.textContent.includes("Confirmar importación"))
        window.previewSeen = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await p.locator('input[type="file"]').setInputFiles({
    name: "test.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "mise-workspace-v1",
        ingredients: [],
        recipes: [{ id: op.aggregateId, data: op.payload }],
        plans: [],
        shopping: [],
        archivedIngredients: [],
        archivedRecipes: [],
      }),
    ),
  });
  await p.waitForFunction(() => typeof window.finishRead === "function");
  const m = await db.workspaceMember.create({
    data: { workspaceId, userId: a.user.id, role: "MEMBER" },
  });
  await c.setOffline(false);
  await p
    .getByText("Compartida C", { exact: true })
    .waitFor({ state: "attached" });
  await see(p, "Sincronizado");
  assert.equal(await p.getByText("Exportar JSON").count(), 0);
  await p.evaluate(() => window.finishRead());
  await c.setOffline(true);
  await p.evaluate(() => {
    const now = Date.now();
    Date.now = () => now + 86400001;
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await p.getByText(/cocina compartida venció/).waitFor();
  assert.equal(await p.evaluate(() => window.previewSeen), false);
  await p.reload();
  await p.getByText(/cocina compartida venció/).waitFor();
  assert.equal(await p.getByText("Compartida C").count(), 0);
  await db.workspaceMember.delete({ where: { membershipId: m.membershipId } });
  await c.setOffline(false);
  await see(p, "Recupera los cambios de tu cocina");
  await p.getByText(/otra versión en el servidor: 1/).waitFor();
  assert.equal(pushes.length, 0);
  p.once("dialog", (d) => d.accept());
  await click(p, "Reanudar cambios de mi cocina");
  await see(p, "Conflictos pendientes o cambios rechazados");
  assert.equal(pushes[0].operations[0].baseVersion, 1);
  assert.equal(pushes[0].operations[0].payload.name, "Local D");
  await p.route(
    "**/api/workspaces/access",
    (route) => route.fulfill({ status: 426 }),
    { times: 1 },
  );
  await p.evaluate(() => dispatchEvent(new Event("focus")));
  await p.getByText(/Actualiza Mise/).waitFor();
  await click(p, "Reintentar");
  await see(p, "Conflictos pendientes o cambios rechazados");
  assert.equal(pushes.length, 1);
});
