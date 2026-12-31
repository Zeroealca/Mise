import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import {
  purchaseMeasure,
  consumption,
  inventory,
  withSides,
} from "../../../packages/validation/dist/index.js";
const uuid = () => crypto.randomUUID();
const movement = (order, lines) => ({
  order,
  lines,
  label: "Ajuste",
  at: new Date().toISOString(),
});
test("pantry pools aliases, expands sides and caps exact amounts independently per unit", () => {
  const a = uuid(),
    b = uuid(),
    side = uuid();
  const rows = [a, b].map((aggregateId, i) => ({
    aggregateId,
    entity: "ingredient",
    payload: {
      name: "Sal" + i,
      normalizedName: "sal" + i,
      ...(i ? {} : { aliasIds: [b] }),
    },
  }));
  const state = inventory(rows);
  const line = (ingredientId, unit, quantity) => ({
    ingredientId,
    unit,
    quantity,
    out: false,
  });
  state.apply(uuid(), movement(1, [line(a, "g", "400")]));
  state.apply(uuid(), movement(2, [line(b, "g", "200")]));
  state.apply(uuid(), movement(3, [line(b, "ml", "7")]));
  const snapshot = withSides(
    {
      portions: 2,
      ingredients: [line(a, "kg", "1")],
      steps: [],
      sideIds: [side],
    },
    new Map([
      [
        side,
        {
          isSide: true,
          name: "Salsa",
          portions: 1,
          steps: [],
          ingredients: [line(b, "g", "150")],
        },
      ],
    ]),
  );
  const entry = { date: "2026-12-30", snapshot: 0 };
  const lines = consumption(
    state,
    { snapshots: [{ ...snapshot, names: ["Sal", "Sal fina"] }] },
    entry,
    1,
  );
  assert.deepEqual(
    lines.map((r) => [r.line.quantity, r.short]),
    [
      ["500", false],
      ["100", true],
    ],
  );
  const meal = {
    ...movement(
      4,
      lines.map((r) => r.line),
    ),
    meal: { entryId: uuid(), planId: uuid(), people: 1 },
  };
  const id = uuid();
  state.apply(id, meal);
  assert.throws(() => state.apply(uuid(), meal), /already-prepared/);
  assert.equal(state.stock.get(state.key(b, "g")).quantity, "0");
  assert.equal(state.stock.get(state.key(b, "ml")).quantity, "7");
  state.apply(uuid(), { ...movement(5, []), reversal: id });
  assert.equal(state.stock.get(state.key(a, "g")).quantity, "600");
  assert.throws(
    () => state.apply(uuid(), { ...movement(6, []), reversal: id }),
    /duplicate/,
  );
});
test(
  "pantry offline through purchases, preparation, backup and concurrent devices",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 80000 },
  async (t) => {
    const { url, c, browser, credentials, login } = await fixture(t, 51787);
    const p = await c.newPage();
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const see = (name) => p.getByText(name, { exact: true }).first().waitFor();
    const input = (name) => p.getByLabel(name, { exact: true });
    await p.goto(url);
    await see("Sincronizado");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    await click("Recetas");
    await click("Nueva receta");
    await input("Nombre de la receta").fill("Sopa");
    await input("Desayuno").check();
    await input("Buscar o crear ingrediente").fill("Sal");
    await click("Crear y añadir «Sal»");
    await input("Cantidad").fill("10");
    await input("Paso 1").fill("Cocer");
    await click("Guardar receta");
    await see("Pendientes: 2");
    await click("Despensa");
    await p
      .getByRole("combobox", { name: "Unidad", exact: true })
      .selectOption("kg");
    await input("Cantidad en kg").fill("0,005");
    await click("Guardar ajuste");
    await see("Sal · 5 g");
    await p.reload();
    await click("Despensa");
    await see("Sal · 5 g");
    await click("Planes");
    await click("Nuevo plan");
    await input("Almuerzo (0)").uncheck();
    await input("Merienda (0)").uncheck();
    await p
      .getByRole("combobox", { name: "Repetición" })
      .selectOption("ALLOW_REPEAT");
    await click("Generar plan");
    await click("Lista de compras y PDF");
    await input("Descontar existencias").check();
    await p
      .getByText(/Necesario 70 g · Disponible 5 g · Por comprar 65 g/)
      .waitFor();
    await p.getByRole("checkbox", { name: "Sal", exact: true }).click();
    await click("Incorporar compras a la despensa");
    await input("Sal · hasta 65 g").fill("15");
    await click("Confirmar entrada");
    await p.getByText(/Disponible 20 g · Por comprar 0 g/).waitFor();
    await click("Hoy");
    await click("Marcar como preparada");
    await input("Porciones preparadas").fill("5");
    await p
      .getByText(/Insuficiente/)
      .first()
      .waitFor();
    await click("Confirmar consumo");
    await p.getByText(/Preparada · Sopa/).waitFor();
    await click("Despensa");
    await see("Sal · 0 g");
    p.once("dialog", (d) => d.accept());
    await click("Corregir movimiento");
    await see("Sal · 20 g");
    await click("Planes");
    p.once("dialog", (d) => d.accept());
    await click("Eliminar plan");
    await click("Despensa");
    await see("Sal · 20 g");
    await click("Perfil y preferencias");
    await click("Respaldo JSON");
    const download = p.waitForEvent("download");
    await click("Exportar JSON");
    await p
      .locator("input[type=file]")
      .setInputFiles(await (await download).path());
    await see("Movimientos de despensa · 4");
    await click("Confirmar importación");
    await see("Copias guardadas localmente.");
    await c.setOffline(false);
    await p
      .getByText("Sincronizado", { exact: true })
      .first()
      .waitFor({ timeout: 25000 });
    const other = await browser.newContext({
      viewport: { width: 320, height: 700 },
      colorScheme: "dark",
    });
    await login(other, credentials, false);
    const q = await other.newPage();
    q.setDefaultTimeout(7000);
    await q.goto(url);
    await q.getByRole("button", { name: "Despensa", exact: true }).click();
    await q.getByText("Sal (copia 1) · 20 g", { exact: true }).waitFor();
    assert.ok(
      await q.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    const { context, workspace } = await (
      await other.request.get(url + "/api/workspaces/access", {
        headers: { "x-mise-sync": "3" },
      })
    ).json();
    const headers = {
      "x-mise-sync": "3",
      "x-mise-context": context,
      "x-mise-links": "1",
      origin: url,
    };
    const params = {
      workspaceId: workspace.id,
      membershipId: workspace.membershipId,
    };
    const read = () =>
      other.request.get(url + "/api/sync/bootstrap", { headers, params });
    assert.equal((await read()).status(), 426);
    headers["x-mise-pantry"] = "1";
    const records = (await (await read()).json()).records;
    const state = inventory(records);
    const ingredientId = records.find(
      (r) => r.entity === "ingredient" && r.payload.name === "Sal",
    ).aggregateId;
    const op = () => ({
      entity: "pantry",
      format: 1,
      operationId: uuid(),
      aggregateId: uuid(),
      type: "create",
      baseVersion: 0,
      payload: movement(state.order, [
        { ingredientId, unit: "g", quantity: "15", out: true },
      ]),
    });
    const push = async (operation) =>
      (
        await (
          await other.request.post(url + "/api/sync/push", {
            headers,
            data: { ...params, operations: [operation] },
          })
        ).json()
      )[0];
    const ops = [op(), op()];
    const results = await Promise.all(ops.map(push));
    assert.deepEqual(results.map((r) => r.status).sort(), [
      "applied",
      "rejected",
    ]);
    assert.deepEqual(await Promise.all(ops.map(push)), results);
    const after = inventory((await (await read()).json()).records);
    assert.equal(after.stock.get(after.key(ingredientId, "g")).quantity, "5");
    await other.close();
  },
);
test("partial receipts cannot be duplicated or reused for a different measure", () => {
  const ingredientId = uuid(),
    purchase = uuid();
  const state = inventory([
    {
      entity: "ingredient",
      aggregateId: ingredientId,
      payload: { name: "Sal", normalizedName: "sal" },
    },
  ]);
  const line = {
    purchase,
    total: "0",
    ingredientId,
    unit: "g",
    quantity: "1/3",
    out: false,
  };
  state.apply(uuid(), movement(1, [line]));
  assert.throws(
    () => state.apply(uuid(), movement(2, [line])),
    /already-added/,
  );
  assert.throws(
    () =>
      state.apply(uuid(), movement(3, [{ ...line, total: "1/3", unit: "ml" }])),
    /already-added/,
  );
  state.apply(
    uuid(),
    movement(4, [{ ...line, total: "1/3", quantity: "2/3" }]),
  );
  assert.equal(state.credited.get(purchase), "1");
  assert.deepEqual(purchaseMeasure({ unit: "L", bought: "1/2" }), {
    unit: "ml",
    quantity: "500",
  });
  assert.equal(purchaseMeasure({ unit: "bolsa", bought: "5" }), null);
});
