// Opt-in measurement. Run with a built web/API and a disposable local mise_test.
import "../../api/test/setup.mjs";
import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import { PrismaService } from "../../api/dist/database/prisma.module.js";
import { FixtureSync } from "../../api/test/scoped-sync.mjs";
import { inventory } from "@mise/validation";
import { preview, commitImport, LocalStore, exportBackup } from "@mise/sync";
const uuid = () => crypto.randomUUID();
async function measure(label, work) {
  const start = performance.now();
  const result = await work();
  console.log(label, Math.round(performance.now() - start), "ms");
  return result;
}
test("long pantry history", { timeout: 180000 }, async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL);
  const { url, c, credentials } = await fixture(t, 51912);
  const db = new PrismaService();
  t.after(() => db.$disconnect());
  const user = await db.user.findUniqueOrThrow({
    where: { email: credentials.email },
  });
  const { id: w } = await db.workspace.findUniqueOrThrow({
    where: { personalOwnerId: user.id },
  });
  const sync = new FixtureSync(db);
  const op = (entity, payload) => ({
    aggregateId: uuid(),
    operationId: uuid(),
    entity,
    type: "create",
    format: 1,
    baseVersion: 0,
    payload,
  });
  const ingredient = op("ingredient", {
    name: "Arroz",
    normalizedName: "arroz",
  });
  const push = (ops) => sync.push(user.id, w, ops);
  assert.equal((await push([ingredient]))[0].status, "applied");
  const size = Number(process.env.MISE_HISTORY_ROWS ?? 4900);
  assert.ok(
    Number.isInteger(size) && size >= 4900 && size <= 50000 && size % 2 === 0,
  );
  const move = (order) =>
    op("pantry", {
      label: "Ajuste",
      order,
      at: new Date().toISOString(),
      lines: [
        {
          ingredientId: ingredient.aggregateId,
          quantity: "1",
          unit: "unit",
          out: order % 2 === 0,
        },
      ],
    });
  // Synthetic prior events only. Measured writes use the actual sync service.
  await db.$transaction(async (tx) => {
    await tx.workspace.update({
      where: { id: w },
      data: { syncCursor: { increment: size } },
    });
    for (let offset = 0; offset < size; offset += 4000)
      await tx.syncEvent.createMany({
        data: Array.from(
          { length: Math.min(4000, size - offset) },
          (_, index) => {
            const i = offset + index;
            const m = move(i + 1);
            return {
              workspaceId: w,
              cursor: i + 2,
              aggregateId: m.aggregateId,
              version: 1,
              payload: { entity: m.entity, value: m.payload },
            };
          },
        ),
      });
  });
  for (let i = 0; i < 3; i++) {
    const ops = Array.from({ length: 20 }, (_, j) =>
      move(size + i * 20 + j + 1),
    );
    const results = await measure("push20", () => push(ops));
    assert.ok(results.every((r) => r.status === "applied"));
    assert.deepEqual(await push(ops), results);
  }
  const { records } = await measure("bootstrap", () => sync.read(user.id, w));
  const state = await measure("projection", () => inventory(records));
  assert.equal(state.history.size, size + 60);
  assert.equal(
    state.stock.get(state.key(ingredient.aggregateId, "unit")).quantity,
    "0",
  );
  const p = await c.newPage();
  p.setDefaultTimeout(30000);
  await p.goto(url);
  await p.getByText("Sincronizado", { exact: true }).first().waitFor();
  await c.setOffline(true);
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  await measure("openOffline", async () => {
    await click("Despensa");
    await p.getByText("Arroz · 0 Unidades", { exact: true }).waitFor();
  });
  console.log("rendered", await p.locator(".pantry article").count());
  await p
    .getByRole("combobox", { name: "Unidad", exact: true })
    .selectOption("unit");
  await p.getByLabel("Cantidad en Unidades").fill("1");
  await measure("writeOffline", async () => {
    await click("Guardar ajuste");
    await p.getByText("Arroz · 1 Unidades", { exact: true }).waitFor();
  });
  {
    await click("Mostrar movimientos anteriores");
    assert.equal(await p.locator(".pantry article").count(), 161);
  }
  if (size + 61 > 5000) {
    await assert.rejects(
      exportBackup({
        account: { workspace: { role: "OWNER" } },
        assertActive() {},
        visible: async () => records,
      }),
      /5000 registros/,
    );
    return;
  }
  const account = () => ({
    workspace: { id: uuid(), role: "OWNER" },
    user: { id: uuid() },
  });
  for (const n of [500, size + 60]) {
    const store = new LocalStore(account());
    t.after(() => store.delete());
    const text = await exportBackup({
      assertActive() {},
      account: account(),
      visible: async () =>
        records.filter(
          (r) => r.entity === "ingredient" || r.payload.order <= n,
        ),
    });
    const batch = await preview(store, text);
    await measure("restore" + n, () => commitImport(batch, () => true));
    assert.equal(await store.outbox.count(), n + 1);
    assert.equal(inventory(await store.visible()).history.size, n);
  }
});
