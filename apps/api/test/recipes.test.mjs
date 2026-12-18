import "./setup.mjs";
import "reflect-metadata";
import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import {
  recipeSchema,
  plannableRecipeSchema,
  ingredientSchema,
  scale,
  normalizeName,
  units,
} from "@mise/validation";
import { LocalStore } from "../../../packages/sync/dist/index.js";
import { PrismaService } from "../dist/database/prisma.module.js";
import { SyncService } from "../dist/sync/sync.service.js";
const uuid = () => crypto.randomUUID();
const salt = { name: "Sal", normalizedName: "sal" };
const ingredientId = uuid();
const line = {
  id: uuid(),
  ingredientId,
  quantity: "1/3",
  unit: "g",
  position: 0,
  note: null,
};
const recipe = {
  name: "Sopa",
  portions: 2,
  calories: null,
  categories: ["LUNCH", "DINNER"],
  ingredients: [line],
  steps: ["Cocer", "Servir"].map((instruction, position) => ({
    id: uuid(),
    instruction,
    position,
  })),
};
test("F3 exact quantities and validation", () => {
  assert.equal(scale("0,1", 3, 9), "3/10");
  assert.equal(scale("1/3", 2, 6), "1");
  assert.equal(scale(null, 1, 2), "Al gusto");
  assert.equal(normalizeName(" Té  VERDE "), "té verde");
  assert.notEqual(normalizeName("Té"), normalizeName("Te"));
  assert.ok(
    !ingredientSchema.safeParse({ ...salt, normalizedName: "SAL" }).success,
  );
  for (const unit of Object.keys(units))
    recipeSchema.parse({
      ...recipe,
      ingredients: [
        {
          ...line,
          unit,
          quantity: ["taste", "pending"].includes(unit) ? null : "1.25",
        },
      ],
    });
  for (const edit of [
    { categories: [] },
    { categories: ["DINNER", "DINNER"] },
    { name: " " },
    { calories: -1 },
    { portions: 0 },
    { portions: 1.2 },
    { steps: recipe.steps.toReversed() },

    ...[
      { unit: "taste" },
      { ingredientId: "x" },
      { unit: "lb" },
      ...["1/0", "-3", "0", "0.0", null].map((quantity) => ({ quantity })),
    ].map((v) => ({ ingredients: [{ ...line, ...v }] })),
  ])
    assert.equal(recipeSchema.safeParse({ ...recipe, ...edit }).success, false);
});
test("F3 local rollback, dependencies and recovery", async () => {
  const store = new LocalStore({
    workspace: { id: uuid() },
    user: { id: uuid() },
  });
  const ctx = { ...store.create("ingredient"), aggregateId: ingredientId };
  const r = store.create("recipe");
  await assert.rejects(store.write(r, "create", recipe), /missing-ingredient/);
  await store.write(ctx, "create", salt);
  await assert.rejects(
    store.write(store.create("ingredient"), "create", salt),
    /duplicate/,
  );
  const fail = () => {
    throw new Error("quota");
  };
  store.outbox.hook("creating", fail);
  await assert.rejects(store.write(r, "create", recipe), /quota/);
  assert.equal(await store.read(r.aggregateId), undefined);
  store.outbox.hook("creating").unsubscribe(fail);
  await store.write(r, "create", recipe);
  await assert.rejects(
    store.write((await store.edit(ingredientId)).context, "delete", null),
    /in-use/,
  );
  const batch = await store.batch();
  assert.deepEqual(
    batch.map((e) => e.op.entity),
    ["ingredient", "recipe"],
  );
  await store.acknowledge(
    batch,
    batch.map(({ op }) => ({
      operationId: op.operationId,
      status: "rejected",
      record: null,
      reason: op.entity === "ingredient" ? "duplicate" : "missing-ingredient",
    })),
  );
  assert.equal(await store.outbox.count(), 2);
  assert.deepEqual((await store.read(r.aggregateId)).payload, recipe);
  assert.equal((await store.batch()).length, 0);
  const seen = ({ op }) => ({
    operationId: op.operationId,
    draftId: op.operationId,
    localVersion: 1,
    remoteVersion: 0,
  });
  await assert.rejects(store.resolve(ingredientId, "remote", seen(batch[0])));
  await assert.rejects(store.resolve(r.aggregateId, "remote", seen(batch[1])));
  assert.equal(await store.outbox.count(), 2);
  await store.resolve(ingredientId, "discard", seen(batch[0]));
  assert.equal(
    (await store.recovery.toArray())[0].original.chain[0].op.operationId,
    batch[0].op.operationId,
  );
  assert.equal(
    (await store.read(r.aggregateId)).references[line.id].name,
    "Sal",
  );
  await assert.rejects(
    store.resolve(r.aggregateId, "local", seen(batch[1])),
    /missing-ingredient/,
  );
  assert.deepEqual((await store.read(r.aggregateId)).payload, recipe);
  const replacement = store.create("ingredient");
  await store.write(replacement, "create", salt);
  await store.resolve(r.aggregateId, "local", seen(batch[1]), {
    ...recipe,
    ingredients: [{ ...line, ingredientId: replacement.aggregateId }],
  });
  const retry = await store.batch();
  assert.equal(retry[0].op.aggregateId, replacement.aggregateId);
  assert.notEqual(retry[1].op.operationId, batch[1].op.operationId);
  assert.equal(
    retry[1].op.payload.ingredients[0].ingredientId,
    replacement.aggregateId,
  );
  await store.delete();
});
test(
  "F3 transactional recipes, replay, deletion and workspace isolation",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const db = new PrismaService(),
      sync = new SyncService(db);
    t.after(() => db.$disconnect());
    async function owner() {
      const { id } = await db.user.create({
        data: { name: "Test", email: uuid() + "@example.org" },
      });
      return [
        id,
        (
          await db.workspace.findUniqueOrThrow({
            where: { personalOwnerId: id },
          })
        ).id,
      ];
    }
    const [u, w] = await owner(),
      [other, foreign] = await owner();
    const op = (
      entity,
      aggregateId,
      payload,
      baseVersion = 0,
      type = baseVersion ? "update" : "create",
    ) => ({
      operationId: uuid(),
      format: 1,
      entity,
      aggregateId,
      payload,
      baseVersion,
      type,
    });
    const push = (...ops) => sync.push(u, w, ops);
    const id = uuid(),
      create = op("recipe", id, recipe),
      item = op("ingredient", ingredientId, salt);
    await assert.rejects(sync.push(other, w, [item]));
    assert.equal(
      (await sync.push(other, foreign, [create]))[0].reason,
      "missing-ingredient",
    );
    await assert.rejects(
      push(item, create, { ...item, operationId: "bad-uuid" }),
    );
    for (const table of [
      db.recipe,
      db.recipeStep,
      db.recipeIngredient,
      db.ingredient,
      db.syncEvent,
      db.syncReceipt,
    ])
      assert.equal(await table.count({ where: { workspaceId: w } }), 0);
    const applied = await push(item, create);
    assert.deepEqual(
      applied.map((a) => a.status),
      ["applied", "applied"],
    );
    assert.deepEqual(await push(item, create), applied);
    assert.equal(
      (await sync.push(other, foreign, [op("recipe", uuid(), recipe)]))[0]
        .reason,
      "missing-ingredient",
    );
    assert.equal(
      (await push(op("ingredient", uuid(), salt)))[0].reason,
      "duplicate",
    );
    assert.equal(
      (await push(op("ingredient", ingredientId, null, 1, "delete")))[0].reason,
      "in-use",
    );
    const revised = {
      ...recipe,
      steps: recipe.steps
        .toReversed()
        .map((s, position) => ({ ...s, position })),
    };
    const race = await Promise.all(
      ["A", "B"].map((name) => push(op("recipe", id, { ...revised, name }, 1))),
    );
    assert.deepEqual(
      race
        .flat()
        .map((x) => x.status)
        .sort(),
      ["applied", "conflict"],
    );
    const where = { workspaceId: w, recipeId: id };
    assert.deepEqual(
      (
        await db.recipeStep.findMany({ where, orderBy: { position: "asc" } })
      ).map((s) => s.id),
      revised.steps.map((s) => s.id),
    );
    assert.equal(
      (await push(op("recipe", id, null, 2, "delete")))[0].status,
      "applied",
    );
    const [late] = await push(op("recipe", id, recipe, 2));
    assert.equal(late.status, "conflict");
    assert.ok(late.record.deletedAt);
    assert.equal(
      (
        await push(
          op(
            "ingredient",
            ingredientId,
            { name: "Sal fina", normalizedName: "sal fina" },
            1,
          ),
        )
      )[0].status,
      "applied",
    );
    assert.equal(
      (await push(op("ingredient", ingredientId, null, 2, "delete")))[0].status,
      "applied",
    );
    assert.equal(
      (await push(op("recipe", id, recipe, 3, "restore")))[0].reason,
      "missing-ingredient",
    );
    assert.equal(
      (await sync.read(u, w)).records.filter((r) => r.deletedAt).length,
      2,
    );
  },
);

test("F3.1 shared rejected dependency retains each line, intent and revision", async (t) => {
  const account = { workspace: { id: uuid() }, user: { id: uuid() } };
  let store = new LocalStore(account);
  t.after(() => store.delete());
  const old = { ...store.create("ingredient"), aggregateId: ingredientId };
  const canonicalId = uuid();
  const remote = {
    entity: "ingredient",
    aggregateId: canonicalId,
    payload: salt,
    version: 1,
    updatedAt: new Date().toISOString(),
    deletedAt: null,
  };
  await store.write(old, "create", salt);
  const lines = [
    { ...line, note: "fina" },
    {
      ...line,
      id: uuid(),
      position: 1,
      quantity: "0,125",
      unit: "tsp",
      note: "para servir",
    },
    {
      ...line,
      id: uuid(),
      position: 2,
      quantity: null,
      unit: "taste",
      note: "al final",
    },
  ];
  const recipes = [
    { ...recipe, ingredients: lines },
    {
      ...recipe,
      name: "Caldo",
      calories: 123,
      ingredients: [{ ...line, id: uuid(), note: "otra receta" }],
    },
  ];
  const ops = [];
  for (const payload of recipes)
    ops.push(await store.write(store.create("recipe"), "create", payload));
  const batch = await store.batch();
  await store.acknowledge(
    batch,
    batch.map(({ op }) => ({
      operationId: op.operationId,
      status: "rejected",
      record: null,
      reason: op.entity === "ingredient" ? "duplicate" : "missing-ingredient",
    })),
  );
  await store.applyPage(
    { records: [remote], nextCursor: "abc", hasMore: false },
    false,
  );
  const revision = (op) => ({
    draftId: op.operationId,
    operationId: op.operationId,
    localVersion: 1,
    remoteVersion: 0,
  });
  await assert.rejects(
    store.resolve(ops[0].aggregateId, "local", revision(ops[0])),
    /missing-ingredient/,
  );
  await store.resolve(ingredientId, "discard", revision(batch[0].op));
  store.close();
  store = new LocalStore(account);
  for (const [index, op] of ops.entries()) {
    const draft = await store.read(op.aggregateId);
    assert.deepEqual(draft.payload, recipes[index]);
    for (const row of draft.payload.ingredients)
      assert.deepEqual(draft.references[row.id], { name: "Sal", ingredientId });
    const corrected = {
      ...draft.payload,
      ingredients: draft.payload.ingredients
        .toReversed()
        .map((i, position) => ({ ...i, position, ingredientId: canonicalId })),
    };
    const invalid = structuredClone(corrected);
    invalid.ingredients[0].ingredientId = uuid();
    await assert.rejects(
      store.resolve(op.aggregateId, "local", revision(op), invalid),
      /missing-ingredient/,
    );
    assert.deepEqual((await store.read(op.aggregateId)).payload, draft.payload);
    await store.resolve(op.aggregateId, "local", revision(op), corrected);
    const [replacement] = await store.batch();
    assert.deepEqual(replacement.op.payload, corrected);
    assert.notEqual(replacement.op.operationId, op.operationId);
    await store.acknowledge(
      [replacement],
      [
        {
          operationId: replacement.op.operationId,
          status: "applied",
          record: {
            ...remote,
            entity: "recipe",
            aggregateId: op.aggregateId,
            payload: corrected,
          },
        },
      ],
    );
    assert.deepEqual((await store.read(op.aggregateId)).payload, corrected);
  }
  assert.equal(await store.outbox.count(), 0);
});
test("F3.1 bootstrap protects a prior draft and discard is atomic and revision-bound", async (t) => {
  const store = new LocalStore({
    workspace: { id: uuid() },
    user: { id: uuid() },
  });
  t.after(() => store.delete());
  const record = {
    entity: "ingredient",
    aggregateId: ingredientId,
    payload: salt,
    version: 1,
    updatedAt: new Date().toISOString(),
    deletedAt: null,
  };
  const apply = (records) =>
    store.applyPage({ records, nextCursor: "cursor", hasMore: false }, true);
  await apply([record]);
  const op = await store.write(store.create("recipe"), "create", recipe);
  const id = op.aggregateId;
  const first = await store.read(id);
  delete first.references;
  await store.drafts.put(first);
  const updated = { ...recipe, name: "Sopa fría" };
  const last = await store.write(
    (await store.edit(id)).context,
    "update",
    updated,
  );
  const draft = await store.read(id);
  delete draft.references;
  await store.drafts.put(draft);
  await store.acknowledge(await store.batch(), [
    {
      operationId: op.operationId,
      status: "rejected",
      reason: "missing-ingredient",
      record: null,
    },
  ]);
  await apply([
    { ...record, version: 2, deletedAt: record.updatedAt, payload: null },
  ]);
  const seen = {
    operationId: op.operationId,
    draftId: last.operationId,
    localVersion: 2,
    remoteVersion: 0,
  };
  await assert.rejects(
    store.resolve(id, "discard", { ...seen, draftId: op.operationId }),
  );
  const fail = () => {
    throw new Error("quota");
  };
  store.recovery.hook("creating", fail);
  await assert.rejects(store.resolve(id, "discard", seen), /quota/);
  store.recovery.hook("creating").unsubscribe(fail);
  assert.equal(await store.outbox.count(), 2);
  assert.equal((await store.read(id)).references[line.id].name, "Sal");
  await store.resolve(id, "discard", seen);
  const [archive] = await store.recovery.toArray();
  assert.deepEqual(archive.payload, updated);
  assert.deepEqual(
    archive.original.chain.map((e) => e.op),
    [op, last],
  );
  assert.equal(await store.outbox.count(), 0);
  assert.equal(await store.read(id), undefined);
});

test("F3.1 one removed ingredient, explicit repair, second conflict and restore", async (t) => {
  const store = new LocalStore({
    workspace: { id: uuid() },
    user: { id: uuid() },
  });
  t.after(() => store.delete());
  const now = new Date().toISOString();
  const source = {
    entity: "ingredient",
    aggregateId: ingredientId,
    payload: salt,
    version: 1,
    updatedAt: now,
    deletedAt: null,
  };
  const next = {
    ...source,
    aggregateId: uuid(),
    payload: { name: "Sal fina", normalizedName: "sal fina" },
  };
  const id = uuid();
  const remote = {
    ...source,
    aggregateId: id,
    entity: "recipe",
    payload: recipe,
  };
  const page = (records) =>
    store.applyPage({ records, nextCursor: uuid(), hasMore: false }, false);
  await page([source, next, remote]);
  const edited = {
    ...recipe,
    name: "Mi sopa",
    ingredients: [{ ...line, note: "sin moler" }],
  };
  const update = await store.write(
    (await store.edit(id)).context,
    "update",
    edited,
  );
  const gone = { ...remote, version: 2, payload: null, deletedAt: now };
  await page([gone, { ...source, payload: null, deletedAt: now, version: 2 }]);
  const conflict = async (op, record) =>
    store.acknowledge(await store.batch(), [
      { operationId: op.operationId, status: "conflict", record },
    ]);
  await conflict(update, gone);
  const seen = {
    draftId: update.operationId,
    operationId: update.operationId,
    localVersion: 2,
    remoteVersion: 2,
  };
  await assert.rejects(store.resolve(id, "discard", seen));
  await assert.rejects(store.resolve(id, "local", seen), /restore/);
  await assert.rejects(
    store.resolve(id, "restore", seen),
    /missing-ingredient/,
  );
  assert.equal((await store.read(id)).references[line.id].name, "Sal");
  const corrected = {
    ...edited,
    ingredients: [{ ...edited.ingredients[0], ingredientId: next.aggregateId }],
  };
  await store.resolve(id, "restore", seen, corrected);
  const [entry] = await store.batch();
  assert.equal(entry.op.type, "restore");
  assert.deepEqual(entry.op.payload, corrected);
  const competing = {
    ...remote,
    version: 3,
    payload: { ...corrected, name: "Otra sopa" },
  };
  await conflict(entry.op, competing);
  await assert.rejects(store.resolve(id, "remote", seen));
  assert.deepEqual((await store.read(id)).payload, corrected);
  const fresh = {
    operationId: entry.op.operationId,
    draftId: entry.op.operationId,
    localVersion: 3,
    remoteVersion: 3,
  };
  await store.resolve(id, "remote", fresh);
  assert.deepEqual((await store.read(id)).payload, competing.payload);
  assert.equal(await store.outbox.count(), 0);
});

test("Drafts remain editable but cannot be plan snapshots", () => {
  for (const edit of [
    { ingredients: [] },
    { steps: [] },
    { pendingReview: "Comprobar alternativa" },
    { ingredients: [{ ...line, unit: "pending", quantity: null }] },
  ]) {
    const draft = recipeSchema.parse({ ...recipe, ...edit });
    assert.equal(plannableRecipeSchema.safeParse(draft).success, false);
  }
  assert.ok(plannableRecipeSchema.safeParse(recipe).success);
  assert.ok(
    !recipeSchema.safeParse({
      ...recipe,
      ingredients: [{ ...line, unit: "pending" }],
    }).success,
  );
});
