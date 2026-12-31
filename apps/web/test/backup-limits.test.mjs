import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { exportBackup, parseBackup, maxBackup } from "@mise/sync";

test("F5-03 backup limits distinguish byte size and records before download", async () => {
  const db = {
    account: { workspace: { role: "OWNER" } },
    assertActive() {},
    visible: async () =>
      Array.from({ length: 5001 }, () => ({
        entity: "ingredient",
        aggregateId: crypto.randomUUID(),
        payload: {},
      })),
  };
  await assert.rejects(exportBackup(db), {
    name: "RangeError",
    message: "5000 registros",
  });
  await assert.rejects(parseBackup("á".repeat(maxBackup / 2 + 1)), {
    name: "RangeError",
    message: "10 MB",
  });
});

test("backup remaps side references and ordered alias chains without changing originals", async (t) => {
  const { LocalStore, commitImport, preview } = await import("@mise/sync");
  const id = () => crypto.randomUUID();
  const store = new LocalStore({
    workspace: { id: id(), role: "OWNER" },
    user: { id: id() },
  });
  t.after(() => store.delete());
  const alias = id(),
    winner = id(),
    side = id(),
    main = id();
  const base = {
    name: "Arroz",
    portions: 2,
    categories: ["LUNCH"],
    calories: null,
    ingredients: [
      {
        id: id(),
        ingredientId: alias,
        position: 0,
        unit: "g",
        quantity: "1",
        note: "seca",
      },
    ],
    steps: [],
  };
  const text = JSON.stringify({
    format: "mise-workspace-v1",
    ingredients: [
      {
        id: winner,
        data: { name: "Sal", normalizedName: "sal", aliasIds: [alias] },
      },
      { id: alias, data: { name: "Sal fina", normalizedName: "sal fina" } },
    ],
    recipes: [
      {
        id: main,
        data: { ...base, name: "Plato", ingredients: [], sideIds: [side] },
      },
      { id: side, data: { ...base, isSide: true, categories: [] } },
    ],
    plans: [],
    shopping: [],
    archivedIngredients: [],
    archivedRecipes: [],
  });
  const copy = await preview(store, text);
  await commitImport(copy, () => true);
  const backup = await parseBackup(await exportBackup(store));
  const linked = backup.recipes.find((r) => r.data.isSide);
  assert.notEqual(linked.id, side);
  assert.deepEqual(linked.data.categories, []);
  assert.deepEqual(backup.recipes.find((r) => !r.data.isSide).data.sideIds, [
    linked.id,
  ]);
  assert.deepEqual(
    backup.ingredients.find((r) => r.data.aliasIds).data.aliasIds,
    [linked.data.ingredients[0].ingredientId],
  );
  assert.equal(await store.outbox.count(), 4);
});
