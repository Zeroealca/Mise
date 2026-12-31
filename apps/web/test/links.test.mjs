import "../../api/test/setup.mjs";
import "fake-indexeddb/auto";
import { LocalStore, preview, commitImport, exportBackup } from "@mise/sync";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import {
  inventory,
  mealKey,
  consolidate,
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
  assert.deepEqual(side.categories, []);
  assert.equal(
    recipeSchema.safeParse({ ...recipe, categories: [] }).success,
    false,
  );
  assert.deepEqual(
    importRecipeSchema.parse({ name: "Arroz", isSide: true, portions: 1 })
      .categories,
    [],
  );
  assert.equal(
    extractSide(recipe, sectionId, id, 500, false).main.calories,
    400,
  );
  assert.throws(
    () => extractSide(recipe, sectionId, id, 500, true),
    RangeError,
  );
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
        { name: "Aderezo", steps: ["Batir"] },
      ],
    });
    const conversion = p.getByLabel("Convertir en acompañamiento al guardar");
    await conversion.first().check();
    await conversion.nth(1).check();
    await p
      .getByLabel(/kcal del acompañamiento/)
      .first()
      .fill("100");
    await p
      .getByLabel(/kcal del acompañamiento/)
      .nth(1)
      .fill("450");
    await click(p, "Guardar receta");
    await see(p, "Las kcal que elegiste restar superan el total del plato.");
    await p
      .getByLabel(/kcal del acompañamiento/)
      .nth(1)
      .fill("40");
    await p
      .getByLabel(/Restar estas kcal/)
      .nth(1)
      .uncheck();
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
    await click(p, "Incorporar compras a la despensa");
    await click(p, "Confirmar entrada");
    await click(p, "Despensa");
    await see(p, "Sal · 2 g");
    await p.getByLabel("Cantidad en g", { exact: true }).fill("6");
    await click(p, "Guardar ajuste");
    await see(p, "Sal · 8 g");
    await click(p, "Planes");
    await click(p, "Histórico");
    await p
      .getByRole("button", { name: "Marcar como preparada", exact: true })
      .first()
      .click();
    await click(p, "Confirmar consumo");
    await p
      .getByText(/Preparada · Pasta/)
      .first()
      .waitFor();
    await click(p, "Despensa");
    await see(p, "Sal · 2 g");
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
    await see(q, "Batir");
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
      "x-mise-pantry": "1",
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
    assert.equal(
      (await other.request.get(api, { headers, params })).status(),
      426,
    );
    headers["x-mise-side-groups"] = "1";
    const { records, nextCursor } = await (
      await other.request.get(api, { headers, params })
    ).json();
    const side = records.find((r) => r.payload?.name === "Salsa");
    const dressing = records.find((r) => r.payload?.name === "Aderezo");
    assert.equal(dressing.payload.calories, 40);
    assert.deepEqual(dressing.payload.categories, []);
    assert.equal(side.payload.calories, 100);
    const main = records.find((r) => r.payload?.name === "Pasta");
    assert.deepEqual(main.payload.sideIds, [
      side.aggregateId,
      dressing.aggregateId,
    ]);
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
      newId = uuid(),
      secondId = uuid();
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
        aggregateId: secondId,
        type: "create",
        baseVersion: 0,
        payload: dressing.payload,
      },
      {
        ...op,
        conversionId,
        operationId: uuid(),
        type: "update",
        baseVersion: main.version + 10,
        aggregateId: main.aggregateId,
        payload: { ...main.payload, sideIds: [newId, secondId] },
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
      ["rejected", "rejected", "conflict"],
    );
    assert.deepEqual(await push(), failed);
    const latest = await (
      await other.request.get(api, { headers, params })
    ).json();
    assert.ok(
      !latest.records.some(
        (r) => r.aggregateId === newId || r.aggregateId === secondId,
      ),
    );
    assert.equal(latest.nextCursor, nextCursor);
    const plan = records.find((r) => r.entity === "plan").payload;
    assert.ok(plan.snapshots.every((s) => s.recipeId === main.aggregateId));
    const originalStock = inventory(records);
    assert.equal(originalStock.history.size, 3);
    assert.equal(originalStock.prepared.size, 1);
    assert.equal(originalStock.stock.values().next().value.quantity, "2");
    // A later side change affects the live dish, never the historical snapshot.
    const update = await other.request.post(url + "/api/sync/push", {
      headers,
      data: {
        ...params,
        operations: [
          {
            ...op,
            type: "update",
            operationId: uuid(),
            payload: { ...side.payload, calories: 125 },
          },
        ],
      },
    });
    assert.equal((await update.json())[0].status, "applied");
    const changed = (
      await (await other.request.get(api, { headers, params })).json()
    ).records;
    const account = {
      user: { id: uuid() },
      workspace: { role: "OWNER", id: uuid() },
    };
    const store = new LocalStore(account);
    t.after(() => store.delete());
    const text = await exportBackup({
      account,
      assertActive() {},
      visible: async () => changed,
    });
    await commitImport(await preview(store, text), () => true);
    const restored = await store.visible();
    const recipe = restored.find((r) => r.payload?.name === "Pasta").payload;
    const lookup = new Map(
      restored
        .filter((r) => r.entity === "recipe")
        .map((r) => [r.aggregateId, r.payload]),
    );
    const expanded = withSides(recipe, lookup);
    assert.equal(expanded.calories, 565);
    assert.equal(withSides(expanded, lookup).calories, 565);
    const copy = restored.find((r) => r.entity === "plan");
    assert.equal(copy.payload.snapshots[0].calories, 540);
    assert.deepEqual(
      consolidate(copy.payload, plan.start, plan.start).map((r) => r.quantity),
      ["2", "2", "2"],
    );
    const pantry = inventory(restored);
    assert.ok(
      pantry.prepared.has(
        mealKey(copy.aggregateId, copy.payload.entries[0].id),
      ),
    );
    assert.equal(pantry.stock.values().next().value.quantity, "2");
    const purchase = restored.find(
      (r) => r.entity === "shopping" && r.payload.bought === "2",
    );
    assert.equal(pantry.credited.get(purchase.aggregateId), "2");
    assert.equal(plan.snapshots[0].calories, 540);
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
test(
  "standalone sides need no meal category and survive offline reload",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 35000 },
  async (t) => {
    const { c, url } = await fixture(t, 51678);
    const p = await c.newPage();
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    const see = (name) => p.getByText(name, { exact: true }).first().waitFor();
    await p.goto(url);
    await see("Sincronizado");
    await click("Recetas");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    await click("Nueva receta");
    await p.getByLabel("Nombre de la receta").fill("Guarnición");
    await click("Guardar receta");
    await see("Selecciona al menos una categoría.");
    await p
      .getByRole("combobox", { name: "Tipo de receta" })
      .selectOption("side");
    assert.equal(await p.getByRole("group", { name: "Categorías" }).count(), 0);
    await click("Guardar receta");
    await see("Pendientes: 1");
    await p.reload();
    await click("Recetas");
    await p.getByLabel("Mostrar acompañamientos").check();
    await see("Guarnición");
    await c.setOffline(false);
    await see("Sincronizado");
  },
);

test("a failed main write rolls back all side drafts and their outbox entries", async (t) => {
  const db = new LocalStore({
    workspace: { id: uuid(), role: "OWNER" },
    user: { id: uuid() },
  });
  t.after(() => db.delete());
  const base = {
    name: "Salsa",
    categories: [],
    ingredients: [],
    steps: [],
    portions: 2,
    calories: 100,
  };
  const sides = [db.create("recipe"), db.create("recipe")],
    main = db.create("recipe"),
    conversion = uuid();
  await assert.rejects(
    db.transaction("rw", db.tables, async () => {
      for (const ctx of sides)
        await db.write(ctx, "create", { ...base, isSide: true }, conversion);
      await db.write(
        main,
        "create",
        {
          ...base,
          categories: ["LUNCH"],
          sideIds: [...sides.map((s) => s.aggregateId), uuid()],
        },
        conversion,
      );
    }),
    /missing-side/,
  );
  assert.equal(await db.outbox.count(), 0);
  assert.deepEqual(await db.visible(), []);
});
