import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import "./setup.mjs";
import { PrismaService } from "../dist/database/prisma.module.js";
import { SyncService } from "../dist/sync/sync.service.js";
import { runImport } from "../dist/import/run.js";
import { parseLines } from "../dist/import/normalize.js";
import { LocalStore } from "../../../packages/sync/dist/index.js";
import { pageSchema } from "@mise/validation";
test("exact units and explicit taste", () => {
  const p = parseLines(
    "1/2 kg de avena\n0,25 litros de leche\n1 cdta de sal\nSal y pimienta al gusto\nAgua",
    "",
  );
  assert.deepEqual(p.issues, []);
  assert.deepEqual(
    p.lines.map((l) => [l.quantity, l.unit]),
    [
      ["1/2", "kg"],
      ["0.25", "l"],
      ["1", "tsp"],
      [null, "taste"],
      [null, "taste"],
      [null, "pending"],
    ],
  );
});
test(
  "incremental import through sync and IndexedDB",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const db = new PrismaService();
    t.after(() => db.$disconnect());
    const sync = new SyncService(db);
    async function owner() {
      const user = await db.user.create({
        data: { name: "Test", email: randomUUID() + "@example.test" },
      });
      const workspace = await db.workspace.findUniqueOrThrow({
        where: { personalOwnerId: user.id },
      });
      return { user, workspace };
    }
    const a = await owner(),
      b = await owner();
    const w = a.workspace.id,
      u = a.user.id;
    const file = {
      format: "mise-import-staging-v1",
      recipes: Array.from({ length: 34 }, (_, i) => ({
        name: "Menú de prueba " + i,
        category: i < 23 ? "BREAKFAST" : i < 31 ? "LUNCH" : "DINNER",
        source: { sheet: "Synthetic", row: i + 1 },
        suggestedServings: 2,
        ingredientsRaw:
          i === 4
            ? "1 pepino"
            : i === 31
              ? "Agua\nSal\nHuevo\nAvena\nLeche\nAjo\nPapa\nTomate"
              : i === 32
                ? "Sal y pimienta al gusto"
                : i >= 23
                  ? null
                  : i === 18
                    ? "2 o 3 unidades"
                    : i % 2
                      ? "Huevo"
                      : "1 huevo",
        preparationRaw: i === 4 ? "Lavar" : null,
      })),
    };
    const bad = structuredClone(file);
    bad.recipes[0].preparationRaw = "x".repeat(2001);
    const rejected = await runImport(db, w, bad, true);
    assert.equal(rejected.blocked, true);
    assert.equal(rejected.events, 0);
    assert.match(rejected.rows[0].reason, /steps/);
    delete file.recipes[23].suggestedServings;
    const initial = await runImport(db, w, file, false);
    assert.equal(initial.total, 34);
    assert.equal(initial.newRecipes, 34);
    assert.equal((await sync.read(u, w)).records.length, 0);
    const ingredientId = randomUUID();
    const op = (entity, aggregateId, payload) => ({
      entity,
      aggregateId,
      payload,
      type: "create",
      format: 1,
      operationId: randomUUID(),
      baseVersion: 0,
    });
    const seed = (name, categories) =>
      op("recipe", randomUUID(), {
        name,
        categories,
        portions: 7,
        calories: 555,
        ingredients: [
          {
            id: randomUUID(),
            position: 0,
            ingredientId,
            quantity: "1/3",
            unit: "unit",
            note: "original",
          },
        ],
        steps: [{ id: randomUUID(), position: 0, instruction: "Original" }],
      });
    const ops = [
      op("ingredient", ingredientId, {
        name: "HUEVO",
        normalizedName: "huevo",
      }),
      seed("MENU   DE   PRUEBA 4", ["LUNCH", "BREAKFAST"]),
      seed(file.recipes[11].name, ["BREAKFAST"]),
      seed(file.recipes[19].name, ["DINNER"]),
    ];
    assert.ok(
      (await sync.push(u, w, ops)).every((r) => r.status === "applied"),
    );
    const snapshot = () =>
      db.recipe.findMany({
        where: {
          workspaceId: w,
          id: { in: ops.slice(1).map((o) => o.aggregateId) },
        },
        include: { ingredients: true, steps: true },
        orderBy: { id: "asc" },
      });
    const original = await snapshot();
    const before = await sync.read(u, w);
    const store = new LocalStore(a);
    t.after(() => store.delete());
    await store.applyPage(pageSchema.parse(before), true);
    const result = await runImport(db, w, file, true);
    assert.equal(result.existing, 2);
    assert.equal(result.newRecipes, 32);
    assert.deepEqual(result.reused, ["Huevo"]);
    assert.ok(!result.created.includes("Pepino"));
    assert.deepEqual(await snapshot(), original);
    const eggCount = result.rows
      .flatMap((r) => r.lines ?? [])
      .filter((l) => l.name === "Huevo").length;
    assert.equal(
      await db.recipeIngredient.count({
        where: { workspaceId: w, ingredientId },
      }),
      3 + eggCount,
    );
    const after = await sync.read(u, w);
    const pull = await sync.read(u, w, {
      cursor: before.nextCursor,
      limit: 100,
    });
    assert.equal(pull.records.length, result.events);
    assert.ok(pull.records.every((r) => r.version === 1));
    await store.applyPage(pageSchema.parse(pull), false);
    assert.equal(
      (await store.visible()).filter((r) => r.entity === "recipe").length,
      35,
    );
    assert.equal((await runImport(db, w, file, true)).events, 0);
    assert.deepEqual(await sync.read(u, w), after);
    assert.equal(
      await db.syncReceipt.count({ where: { workspaceId: w } }),
      ops.length + result.events,
    );
    assert.equal(
      (await sync.read(b.user.id, b.workspace.id)).records.length,
      0,
    );
    await assert.rejects(sync.read(u, b.workspace.id));
    const previous = {
      ...file,
      recipes: [0, 2, 4, 11, 13, 19, 22].map((i) => file.recipes[i]),
    };
    const dest = b.workspace.id;
    await runImport(db, dest, previous, true);
    const dry = await runImport(db, dest, file, false);
    assert.equal(dry.existing, 7);
    assert.equal(dry.pending, 27);
    assert.deepEqual(
      dry.byCategory.map((c) => [c.total, c.newRecipes, c.drafts]),
      [
        [23, 16, 16],
        [8, 8, 8],
        [3, 3, 3],
      ],
    );
    const both = await Promise.all(
      [true, true].map((flag) => runImport(db, b.workspace.id, file, flag)),
    );
    assert.equal(both[0].events + both[1].events, dry.predictedEvents);
    const records = (await sync.read(b.user.id, dest)).records.filter(
      (r) => r.entity === "recipe",
    );
    assert.equal(records.length, 34);
    for (const r of file.recipes) {
      const matches = records.filter(
        (v) =>
          v.payload.name === r.name &&
          v.payload.categories.includes(r.category),
      );
      assert.equal(matches.length, 1);
      const item = matches[0].payload;
      assert.equal(item.portions, 2);
      assert.equal(item.calories, null);
      assert.equal(
        item.steps.length,
        r.preparationRaw?.split("\n").filter((s) => s.trim()).length ?? 0,
      );
      if (!r.ingredientsRaw) assert.deepEqual(item.ingredients, []);
      if (r.source.row === 32)
        assert.equal(
          item.ingredients.filter((i) => i.unit === "pending").length,
          8,
        );
      if (r.source.row === 33)
        assert.equal(
          item.ingredients.filter((i) => i.unit === "taste").length,
          2,
        );
      if (r.source.row === 19) assert.match(item.pendingReview, /2 o 3/);
    }
    const duplicate = structuredClone(file.recipes[0]);
    duplicate.name = "  MENU  DE PRUEBA 0 ";
    const preview = await runImport(
      db,
      dest,
      {
        format: file.format,
        recipes: [
          duplicate,
          { ...duplicate, category: "DINNER" },
          { ...duplicate, category: "DINNER" },
        ],
      },
      false,
    );
    assert.deepEqual(
      [preview.existing, preview.newRecipes, preview.duplicates],
      [1, 1, 1],
    );
    const repeat = await runImport(db, dest, file, true);
    assert.equal(repeat.events, 0);
    assert.equal(repeat.existing, 34);
  },
);

test("F4.2 ambiguous text is kept for review", () => {
  const raw = "2 huevos o 3 tomates";
  assert.deepEqual(parseLines(raw, "").issues, [raw]);
  assert.deepEqual(
    parseLines("Sal y pimienta", "").lines.map((i) => i.unit),
    ["pending", "pending"],
  );
});
