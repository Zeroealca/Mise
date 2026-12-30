import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import {
  extractSide,
  recipeSchema,
  withSides,
  catalogLinks,
  plannableRecipeSchema,
  importRecipeSchema,
  addAmounts,
} from "../../../packages/validation/dist/index.js";
const uuid = () => crypto.randomUUID();
test("reference resolution scales sides once and keeps previous snapshots", () => {
  const sectionId = uuid(),
    id = uuid();
  const recipe = recipeSchema.parse({
    name: "Plato",
    categories: ["LUNCH"],
    calories: 400,
    portions: 2,
    sections: [{ id: sectionId, name: "Salsa", position: 0 }],
    ingredients: [
      {
        id: uuid(),
        sectionId,
        position: 0,
        ingredientId: uuid(),
        quantity: "1/2",
        unit: "kg",
        note: "fina",
      },
    ],
    steps: [{ id: uuid(), sectionId, position: 0, instruction: "Mezclar" }],
  });
  const { main, side } = extractSide(recipe, sectionId, id, 80);
  assert.equal(main.calories, 320);
  assert.equal(main.ingredients.length, 0);
  const sides = new Map([[id, side]]);
  const snapshot = plannableRecipeSchema.parse(withSides(main, sides));
  assert.equal(snapshot.calories, 400);
  assert.equal(snapshot.ingredients[0].note, "fina");
  sides.set(id, { ...side, portions: 4, calories: null });
  const later = withSides(main, sides);
  assert.equal(later.ingredients[0].quantity, "1/4");
  assert.equal(later.calories, null);
  assert.equal(snapshot.ingredients[0].quantity, "1/2");
  assert.equal(extractSide(recipe, sectionId, id, null).main.calories, null);
  assert.equal(plannableRecipeSchema.safeParse(side).success, false);
  assert.equal(
    recipeSchema.safeParse({ ...side, sideIds: [id] }).success,
    false,
  );
  assert.equal(
    importRecipeSchema.safeParse({
      isSide: true,
      sides: ["Salsa"],
      name: "Pan",
      categories: ["LUNCH"],
      portions: 1,
    }).success,
    false,
  );
});
test("alias chains preserve identities and refuse cycles or ambiguous owners", () => {
  const row = (id, ...aliasIds) => ({
    id,
    data: { name: id, normalizedName: id, aliasIds },
  });
  const a = uuid(),
    b = uuid(),
    c = uuid();
  assert.equal(catalogLinks([row(a, b), row(b, c), row(c)]).get(c), a);
  assert.throws(() => catalogLinks([row(a, b), row(b, a)]));
  assert.throws(() => catalogLinks([row(a, b), row(b), row(c, b)]));
  assert.equal(addAmounts("1/3", "1/6"), "1/2");
});
test(
  "offline conversion, explicit merge and fresh device resolve aliases and sides",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 50000 },
  async (t) => {
    const { url, c, browser, login, credentials } = await fixture(t, 51679);
    const p = await c.newPage();
    const click = (page, name) =>
      page.getByRole("button", { name, exact: true }).click();
    const see = (page, text) =>
      page.getByText(text, { exact: true }).first().waitFor();
    await p.goto(url);
    await see(p, "Sincronizado");
    await click(p, "Recetas");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    const imported = async (page, data) => {
      await click(page, "Nueva receta");
      await click(page, "Importar receta JSON");
      const dialog = page.getByRole("dialog");
      await dialog
        .locator("textarea")
        .fill(JSON.stringify({ categories: ["LUNCH"], portions: 2, ...data }));
      await click(dialog, "Ver vista previa");
      await click(dialog, "Añadir al borrador");
    };
    const line = (name) => ({ name, quantity: "2", unit: "g", note: "seca" });
    await imported(p, {
      name: "Pasta",
      calories: 500,
      ingredients: [line("Sal")],
      steps: ["Cocer"],
      sections: [
        {
          name: "Salsa",
          ingredients: [line("Sal fina"), line("Sal de mesa")],
          steps: ["Mezclar"],
        },
      ],
    });
    await p.getByLabel("Convertir en acompañamiento al guardar").check();
    await p.getByLabel(/kcal del acompañamiento/).fill("100");
    await click(p, "Guardar receta");
    await see(p, "Mezclar");
    await click(p, "Planes");
    await click(p, "Nuevo plan");
    await p.getByLabel("Nombre del plan (opcional)").fill("Histórico");
    await p.getByLabel("Desayuno (0)").uncheck();
    await p.getByLabel("Merienda (0)").uncheck();
    await p.getByLabel("Almuerzo (1)").waitFor();
    await p
      .getByRole("combobox", { name: "Repetición" })
      .selectOption("ALLOW_REPEAT");
    await click(p, "Generar plan");
    const list = async () => {
      await click(p, "Lista de compras y PDF");
      await p
        .getByRole("combobox", { name: "Alcance" })
        .selectOption({ label: "Día" });
    };
    await list();
    await p.getByRole("checkbox", { name: "Sal fina", exact: true }).click();
    await p.getByText("1 de 3 comprados", { exact: true }).waitFor();
    await p.getByText("Opciones de Sal de mesa", { exact: true }).click();
    await click(p, "Excluir de esta lista");
    await see(p, "Volver a incluir");
    await click(p, "Recetas");
    await click(p, "Ingredientes");
    await p.getByText("Fusionar ingredientes", { exact: true }).click();
    await p.locator(".multi-picker summary").click();
    for (const name of ["Sal", "Sal fina", "Sal de mesa"]) {
      await p.getByLabel("Buscar ingredientes", { exact: true }).fill(name);
      await p
        .locator(".multi-picker")
        .getByRole("button", { name, exact: true })
        .click();
    }
    await p
      .getByLabel("Conservar", { exact: true })
      .selectOption({ label: "Sal" });
    p.once("dialog", (d) => d.accept());
    await click(p, "Confirmar fusión");
    await see(p, "Fusión guardada en este dispositivo.");
    assert.equal(await p.locator(".catalog-row").count(), 1);
    await click(p, "Planes");
    await click(p, "Histórico");
    await list();
    await p
      .getByText(/Sal · 4 g · Comprado 2 g · Pendiente 2 g · seca/)
      .waitFor();
    await c.setOffline(false);
    await see(p, "Sincronizado");
    const other = await browser.newContext();
    other.setDefaultTimeout(8000);
    await login(other, credentials, false);
    const q = await other.newPage();
    await q.goto(url);
    await see(q, "Sincronizado");
    await click(q, "Recetas");
    await q.getByText("Pasta", { exact: true }).click();
    await see(q, "Mezclar");
    await click(q, "Volver al recetario");
    await imported(q, {
      name: "Otro",
      sides: ["Salsa"],
      ingredients: [line("Sal fina")],
      steps: ["Servir"],
    });
    await click(q, "Guardar receta");
    await see(q, "Mezclar");
    await see(q, "Sincronizado");
    await click(q, "Ingredientes");
    assert.equal(await q.locator(".catalog-row").count(), 1);
    const { context, workspace } = await (
      await other.request.get(url + "/api/workspaces/access", {
        headers: { "x-mise-sync": "3" },
      })
    ).json();
    const headers = {
      "x-mise-sync": "3",
      "x-mise-context": context,
      "x-mise-sections": "1",
      origin: url,
    };
    const params = {
      workspaceId: workspace.id,
      membershipId: workspace.membershipId,
    };
    const api = url + "/api/sync/bootstrap";
    assert.equal(
      (await other.request.get(api, { headers, params })).status(),
      426,
    );
    headers["x-mise-links"] = "1";
    const { records } = await (
      await other.request.get(api, { headers, params })
    ).json();
    const side = records.find((r) => r.payload?.isSide);
    assert.equal(side.payload.calories, 100);
    const main = records.find((r) => r.payload?.name === "Pasta");
    assert.deepEqual(main.payload.sideIds, [side.aggregateId]);
    assert.equal(main.payload.calories, 400);
    const op = {
      entity: "recipe",
      format: 1,
      operationId: uuid(),
      aggregateId: side.aggregateId,
      baseVersion: side.version,
      type: "delete",
      payload: null,
    };
    const response = await other.request.post(url + "/api/sync/push", {
      headers,
      data: { ...params, operations: [op] },
    });
    assert.equal(response.status(), 200);
    assert.equal((await response.json())[0].reason, "in-use");
    const conversionId = uuid(),
      newId = uuid();
    const operations = [
      {
        ...op,
        conversionId,
        operationId: uuid(),
        type: "create",
        baseVersion: 0,
        aggregateId: newId,
        payload: side.payload,
      },
      {
        ...op,
        conversionId,
        operationId: uuid(),
        type: "update",
        baseVersion: main.version + 10,
        aggregateId: main.aggregateId,
        payload: { ...main.payload, sideIds: [newId] },
      },
    ];
    const push = async () =>
      (
        await other.request.post(url + "/api/sync/push", {
          headers,
          data: { ...params, operations },
        })
      ).json();
    const failed = await push();
    assert.deepEqual(
      failed.map((r) => r.status),
      ["rejected", "conflict"],
    );
    assert.deepEqual(await push(), failed);
    const latest = await (
      await other.request.get(api, { headers, params })
    ).json();
    assert.ok(!latest.records.some((r) => r.aggregateId === newId));
    const plan = records.find((r) => r.entity === "plan").payload;
    assert.equal(plan.snapshots[0].calories, 500);
    assert.deepEqual(plan.snapshots[0].names, [
      "Sal",
      "Sal fina",
      "Sal de mesa",
    ]);
    assert.equal(
      records.filter((r) => r.entity === "shopping" && r.payload.excluded)
        .length,
      1,
    );
    const winner = records.find((r) => r.payload?.aliasIds);
    assert.equal(winner.payload.aliasIds.length, 2);
    assert.equal(
      records.find((r) => r.payload?.name === "Otro").payload.ingredients[0]
        .ingredientId,
      winner.aggregateId,
    );
    await other.close();
  },
);
