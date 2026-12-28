import "./setup.mjs";
import "reflect-metadata";
import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import {
  generate,
  replace,
  alternatives,
  meals,
  calories,
  planSchema,
  scale,
  problem,
  entities,
} from "@mise/validation";
import { LocalStore } from "../../../packages/sync/dist/index.js";
import { PrismaService } from "../dist/database/prisma.module.js";
import { FixtureSync } from "./scoped-sync.mjs";
const uuid = () => crypto.randomUUID();
const seed = (n) => () =>
  (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const ingredientId = uuid();
const recipe = {
  name: "Arepa",
  categories: [...meals],
  portions: 3,
  calories: 140,
  ingredients: [
    {
      id: uuid(),
      position: 0,
      ingredientId,
      quantity: "1/3",
      unit: "cup",
      note: "fina",
    },
  ],
  steps: [{ id: uuid(), position: 0, instruction: "Amasar" }],
};
const source = (categories = meals) => ({
  ...recipe,
  categories,
  recipeId: uuid(),
  version: 1,
  names: ["Harina"],
});
const pool = Array.from({ length: 300 }, (_, i) =>
  source(i % 4 === 3 ? meals : [meals[i % 3]]),
);
const config = {
  name: "Menú",
  weeks: 1,
  start: "2028-02-28",
  people: 2,
  meals,
  rule: "NO_REPEAT_PLAN",
};
const free = { ...config, rule: "ALLOW_REPEAT" };
const make = (c = config, r = pool, n = 1) => generate(c, r, seed(n), uuid);
const ids = (p) => p.entries.map((e) => p.snapshots[e.snapshot].recipeId);
const op = (entity, aggregateId, payload, baseVersion = 0) => ({
  entity,
  aggregateId,
  payload,
  baseVersion,
  type: !payload ? "delete" : baseVersion ? "update" : "create",
  format: 1,
  operationId: uuid(),
});
test("F4 Hall constraints, calendar, reproducible seeds and partial meals", () => {
  const pair = [
    ...Array.from({ length: 7 }, () => source(meals.slice(0, 2))),
    ...Array.from({ length: 7 }, () => source([meals[0]])),
  ];
  for (let n = 0; n < 40; n++) {
    const c = { ...config, meals: meals.slice(0, 2) };
    const p = make(c, pair, n);
    assert.deepEqual(ids(p), ids(make(c, pair, n)));
    assert.equal(new Set(ids(p)).size, 14);
    assert.equal(p.entries[2].date, "2028-02-29");
    assert.throws(() => make(c, pair.slice(0, -1), n), /Desayuno \+ Almuerzo/);
    const weekly = make({ ...c, weeks: 5, rule: "NO_REPEAT_WEEK" }, pair, n);
    assert.equal(weekly.entries.length, 70);
    assert.throws(() => make({ ...c, weeks: 2 }, pair, n));
    const mixed = make({ ...config, weeks: 2 }, pool.slice(n, n + 60), n);
    assert.equal(new Set(ids(mixed)).size, 42);
  }
  assert.equal(make({ ...free, weeks: 52 }, [source()]).entries.length, 1092);
  assert.throws(() => make({ ...config, weeks: 53 }));
  assert.throws(() => make({ ...config, meals: [] }));
  assert.throws(() => make({ ...free, start: "9999-12-31" }));
});
test("F4 atomic scopes, locks, alternatives, quantities and immutable history", () => {
  const c = { ...config, weeks: 2 };
  const p = make(c);
  p.entries[1].locked = true;
  const before = structuredClone(p);
  for (const n of [3, 21, 42]) {
    const q = generate(c, pool, seed(n), uuid, p, (i) => i < n);
    assert.deepEqual(ids(q).slice(n), ids(p).slice(n));
    assert.equal(ids(q)[1], ids(p)[1]);
    assert.deepEqual(
      q.entries.map((e) => e.id),
      p.entries.map((e) => e.id),
    );
    assert.equal(new Set(ids(q)).size, 42);
    assert.throws(() => generate(c, [], seed(n), uuid, p, (i) => i < n));
  }
  assert.deepEqual(p, before);
  assert.throws(() => replace(p, 1, pool, Math.random));
  assert.throws(() => replace(p, 0, p.snapshots, Math.random));
  const choice = alternatives(p, 0, pool)[0];
  assert.equal(ids(replace(p, 0, [choice], seed(1)))[0], choice.recipeId);
  assert.notEqual(ids(replace(p, 0, pool, seed(2)))[0], ids(p)[0]);
  const r = source(),
    q = make(free, [r]);
  r.names[0] = "Otra";
  assert.equal(q.snapshots.length, 1);
  assert.equal(q.snapshots[0].names[0], "Harina");
  assert.equal(scale(q.snapshots[0].ingredients[0].quantity, 3, 2), "2/9");
  assert.match(calories([null]), /Sin datos/);
  assert.match(calories([140, null]), /140.*parcial/);
  assert.doesNotMatch(calories([140, 0]), /parcial/);
  for (const patch of [
    { date: "2028-03-01" },
    { meal: "DINNER" },
    { snapshot: 55 },
    { id: q.entries[1].id },
  ]) {
    const bad = structuredClone(q);
    Object.assign(bad.entries[0], patch);
    assert.equal(planSchema.safeParse(bad).success, false);
  }
});
test("F4 generation benchmark and wire budget", () => {
  const representative = pool.map((s, index) => ({
    ...s,
    name: "Receta " + index,
    ingredients: Array.from({ length: 6 }, (_, position) => ({
      ...recipe.ingredients[0],
      position,
      id: uuid(),
      ingredientId: uuid(),
    })),
    names: ["Harina", "Sal", "Queso", "Aceite", "Cebolla", "Tomate"],
    steps: [
      "Mezclar los ingredientes secos.",
      "Amasar hasta que la masa esté suave.",
      "Cocinar en la sartén por ambos lados.",
      "Servir con el acompañamiento.",
    ].map((instruction, position) => ({ id: uuid(), position, instruction })),
  }));
  for (const weeks of [1, 2, 4, 12]) {
    const samples = [];
    let p;
    for (let i = 0; i < 21; i++) {
      const start = performance.now();
      p = make({ ...config, weeks }, representative, i);
      samples.push(performance.now() - start);
    }
    const operation = op("plan", uuid(), p);
    assert.equal(problem(entities, operation), null);
    const size = (v) => Buffer.byteLength(JSON.stringify(v));
    console.log(
      "F4 weeks, median ms, snapshots B, operation B",
      weeks,
      samples.sort((a, b) => a - b)[10].toFixed(2),
      size(p.snapshots),
      size(operation),
    );
  }
  const large = make({ ...config, weeks: 12 });
  for (const s of large.snapshots)
    s.steps.push(
      ...[1, 2].map((position) => ({
        id: uuid(),
        position,
        instruction: "a".repeat(2000),
      })),
    );
  assert.equal(problem(entities, op("plan", uuid(), large)), "too-large");
});
test("F4 rollback, isolated large batch and rejected creation recovery", async () => {
  const db = new LocalStore({
    workspace: { id: uuid() },
    user: { id: uuid() },
  });
  const ctx = db.create("plan"),
    p = make({ ...config, weeks: 12 });
  const fail = () => {
    throw new Error("quota");
  };
  db.outbox.hook("creating", fail);
  await assert.rejects(db.write(ctx, "create", p), /quota/);
  assert.equal(await db.read(ctx.aggregateId), undefined);
  db.outbox.hook("creating").unsubscribe(fail);
  const operation = await db.write(ctx, "create", p);
  const batch = await db.batch();
  assert.equal(batch.length, 1);
  await db.acknowledge(batch, [
    {
      operationId: operation.operationId,
      status: "rejected",
      record: null,
      reason: "missing-source",
    },
  ]);
  const seen = {
    operationId: operation.operationId,
    draftId: operation.operationId,
    localVersion: 1,
    remoteVersion: 0,
  };
  await assert.rejects(db.resolve(ctx.aggregateId, "remote", seen));
  await db.resolve(ctx.aggregateId, "discard", seen);
  assert.deepEqual((await db.recovery.toArray())[0].payload, p);
  db.close();
});
test(
  "F4 PostgreSQL replay, competing revisions, tombstones, references and rollback",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const db = new PrismaService(),
      sync = new FixtureSync(db);
    t.after(() => db.$disconnect());
    async function owner() {
      const { id } = await db.user.create({
        data: { name: "F4", email: uuid() + "@example.org" },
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
      [v, x] = await owner();
    const push = (...ops) => sync.push(u, w, ops);
    const a = source(),
      b = source(),
      id = uuid();
    const p = make(free, [a]);
    const create = op("plan", id, p);
    const deps = [
      op("ingredient", ingredientId, {
        name: "Harina",
        normalizedName: "harina",
      }),
      op("recipe", a.recipeId, recipe),
      op("recipe", b.recipeId, recipe),
    ];
    await assert.rejects(
      push(...deps, create, { ...create, operationId: "bad" }),
    );
    assert.equal(await db.mealPlan.count({ where: { workspaceId: w } }), 0);
    assert.equal(await db.syncReceipt.count({ where: { workspaceId: w } }), 0);
    assert.equal(
      (await push({ ...create, operationId: uuid() }))[0].reason,
      "missing-source",
    );
    const saved = await push(...deps, create);
    assert.equal(saved.at(-1).status, "applied");
    assert.deepEqual(await push(create), [saved.at(-1)]);
    await assert.rejects(sync.push(v, w, [create]));
    assert.equal((await sync.push(v, x, [create]))[0].reason, "missing-source");
    assert.equal(
      (await push(op("plan", id, make(free, [a]), 1)))[0].reason,
      "invalid-data",
    );
    const edit = (i) => replace(p, i, [b], seed(1));
    const regenerated = (r) => generate(free, [r], seed(1), uuid, p);
    let version = 1;
    for (const pair of [
      [edit(0), edit(0)],
      [edit(1), edit(2)],
      [regenerated(b), regenerated(a)],
      [
        { ...p, people: 4 },
        { ...p, people: 5 },
      ],
      [0, 1].map((i) => ({
        ...p,
        entries: p.entries.map((e, j) => ({ ...e, locked: i === j })),
      })),
    ]) {
      const results = (
        await Promise.all(
          pair.map((value) => push(op("plan", id, value, version))),
        )
      ).flat();
      assert.deepEqual(results.map((r) => r.status).sort(), [
        "applied",
        "conflict",
      ]);
      assert.deepEqual(results[0].record, results[1].record);
      version++;
    }
    assert.equal(
      await db.mealPlanEntry.count({ where: { workspaceId: w, planId: id } }),
      21,
    );
    await push(
      op("recipe", a.recipeId, null, 1),
      op("recipe", b.recipeId, null, 1),
      op("ingredient", ingredientId, null, 1),
    );
    assert.equal((await push(op("plan", id, p, version)))[0].status, "applied");
    const history = (await sync.read(u, w)).records.find(
      (r) => r.aggregateId === id,
    );
    assert.deepEqual(history.payload, p);
    await push(op("plan", id, null, version + 1));
    const [late] = await push(op("plan", id, p, version + 1));
    assert.equal(late.status, "conflict");
    assert.ok(late.record.deletedAt);
  },
);

test(
  "F4.1 PostgreSQL protects locked history through updates, unlock and restore",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const db = new PrismaService(),
      sync = new FixtureSync(db);
    t.after(() => db.$disconnect());
    const user = await db.user.create({
      data: { name: "F4.1", email: uuid() + "@example.org" },
    });
    const { id: workspaceId } = await db.workspace.findUniqueOrThrow({
      where: { personalOwnerId: user.id },
    });
    const push = async (...ops) =>
      (await sync.push(user.id, workspaceId, ops)).at(-1);
    const id = uuid(),
      other = uuid(),
      a = source(),
      b = source();
    const c = { ...free, weeks: 2 };
    const initial = make(c, [a]);
    initial.entries[1].locked = true;
    const created = await push(
      op("ingredient", ingredientId, {
        name: "Harina",
        normalizedName: "harina",
      }),
      op("ingredient", other, { name: "Sal", normalizedName: "sal" }),
      op("recipe", a.recipeId, recipe),
      op("recipe", b.recipeId, recipe),
      op("plan", id, initial),
    );
    assert.equal(created.status, "applied");
    const parent = { workspaceId, planId: id };
    const state = async () => ({
      plan: await db.mealPlan.findUnique({
        where: { workspaceId_id: { workspaceId, id } },
      }),
      entries: await db.mealPlanEntry.findMany({
        where: parent,
        orderBy: { id: "asc" },
      }),
      snapshots: await db.planSnapshot.findMany({
        where: parent,
        orderBy: { position: "asc" },
      }),
      events: await db.syncEvent.findMany({
        where: { workspaceId },
        orderBy: { cursor: "asc" },
      }),
      cursor: (
        await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } })
      ).syncCursor,
    });
    const substitute = (p) => {
      p.entries[1].snapshot = p.snapshots.push(b) - 1;
    };
    const before = await state();
    const cases = [
      substitute,
      (p) => {
        p.entries[1].locked = false;
        substitute(p);
      },
      (p) => (p.snapshots[0].ingredients[0].quantity = "999"),
      (p) => (p.snapshots[0].ingredients[0].ingredientId = other),
      (p) => (p.snapshots[0].ingredients[0].note = "otra"),
      (p) => (p.snapshots[0].steps[0].instruction = "Hervir"),
      (p) => (p.snapshots[0].names[0] = "Otra"),
      (p) => p.snapshots[0].portions++,
      (p) => p.snapshots[0].calories++,
      (p) => p.snapshots[0].version++,
      (p) => {
        p.entries[1].locked = false;
        p.snapshots[0].ingredients[0].quantity = "2";
      },
    ];
    const invalid = [
      (p) => p.entries.splice(1, 1),
      (p) => (p.entries[1].id = uuid()),
      // Swap identities across dates or meals while keeping a valid calendar.
      ...[4, 2].map((i) => (p) => {
        [p.entries[1].id, p.entries[i].id] = [p.entries[i].id, p.entries[1].id];
      }),
    ];
    for (const mutate of [...cases, ...invalid]) {
      const p = structuredClone(initial);
      mutate(p);
      const change = op("plan", id, p, 1);
      const rejected = await push(change);
      assert.equal(rejected.status, "rejected");
      assert.equal(
        rejected.reason,
        invalid.includes(mutate) ? "invalid-data" : "locked-entry",
      );
      assert.deepEqual(
        rejected.record,
        p.entries.length === initial.entries.length ? created.record : null,
      );
      assert.deepEqual(await push(change), rejected);
      assert.equal(
        await db.syncReceipt.count({
          where: { workspaceId, operationId: change.operationId },
        }),
        1,
      );
      assert.deepEqual(await state(), before);
    }
    let version = 1;
    async function apply(payload, type = "update") {
      const change = { ...op("plan", id, payload, version), type };
      const result = await push(change);
      assert.equal(result.status, "applied");
      assert.equal(result.record.version, ++version);
      assert.deepEqual(result.record.payload, payload);
      assert.deepEqual(await push(change), result);
    }
    let p = { ...initial, name: "Nuevo", people: 7 };
    await apply(p);
    p = replace(p, 0, [b], seed(7));
    assert.equal(p.entries[1].snapshot, 1);
    await apply(p);
    for (const count of [3, 21, 42]) {
      p = generate(
        { ...c, name: p.name, people: p.people },
        [a, b],
        seed(count),
        uuid,
        p,
        (i) => i < count,
      );
      assert.deepEqual(
        p.snapshots[p.entries[1].snapshot],
        initial.snapshots[0],
      );
      assert.deepEqual({ ...p.entries[1], snapshot: 0 }, initial.entries[1]);
      await apply(p);
    }
    await apply(null, "delete");
    const changed = structuredClone(p);
    changed.snapshots[changed.entries[1].snapshot].portions++;
    const deleted = await state();
    assert.equal(
      (await push({ ...op("plan", id, changed, version), type: "restore" }))
        .reason,
      "locked-entry",
    );
    assert.deepEqual(await state(), deleted);
    await apply(p, "restore");
    p.entries[1].locked = false;
    await apply(p);
    p = replace(p, 1, [b], seed(4));
    await apply(p);
    const competing = op("plan", id, replace(p, 1, [a], seed(7)), version);
    p.entries[1].locked = true;
    await apply(p);
    const stale = await push(competing);
    assert.equal(stale.status, "conflict");
    assert.deepEqual(stale.record.payload, p);
    const extra = Array.from({ length: 19 }, () => source());
    await push(...extra.map((s) => op("recipe", s.recipeId, recipe)));
    const weekly = {
      ...c,
      rule: "NO_REPEAT_WEEK",
      name: p.name,
      people: p.people,
    };
    const regenerated = generate(weekly, [a, b, ...extra], seed(8), uuid, p);
    assert.deepEqual(regenerated.snapshots[regenerated.entries[1].snapshot], b);
    await apply(regenerated);
    await apply(null, "delete");
  },
);

test("F4.2 availability and manual choices use only eligible recipes", () => {
  const c = { ...config, meals: ["LUNCH"] };
  const ready = Array.from({ length: 6 }, () => source(c.meals));
  const drafts = [
    { ...source(c.meals), steps: [] },
    { ...source(c.meals), ingredients: [], names: [] },
    { ...source(c.meals), pendingReview: "Revisar" },
    {
      ...source(c.meals),
      ingredients: [
        { ...recipe.ingredients[0], quantity: null, unit: "pending" },
      ],
    },
  ];
  const catalog = [...ready, ...drafts];
  assert.throws(
    () => make(c, catalog),
    /Almuerzo: 6 recetas disponibles para 7 platos/,
  );
  const completed = { ...drafts[0], steps: recipe.steps, calories: null };
  const p = make(c, [...catalog.slice(0, 6), completed]);
  assert.ok(ids(p).includes(completed.recipeId));
  assert.deepEqual(alternatives(p, 0, drafts), []);
  assert.throws(() => replace(p, 0, drafts, seed(1)), /alternativa/);
  const history = structuredClone(p);
  completed.steps = [];
  assert.throws(() => generate(c, [...ready, completed], seed(1), uuid, p));
  assert.deepEqual(p, history);
  assert.ok(planSchema.safeParse(p).success);
});

test(
  "F4.2 clearing a source preserves its persisted historical plan",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const db = new PrismaService();
    t.after(() => db.$disconnect());
    const { id: u } = await db.user.create({
      data: { name: "Demo", email: uuid() + "@example.org" },
    });
    const { id: w } = await db.workspace.findUniqueOrThrow({
      where: { personalOwnerId: u },
    });
    const s = source(),
      p = make(free, [s]),
      id = uuid();
    const service = new FixtureSync(db);
    const saved = await service.push(u, w, [
      op("ingredient", ingredientId, {
        name: "Harina",
        normalizedName: "harina",
      }),
      op("recipe", s.recipeId, recipe),
      op("plan", id, p),
    ]);
    assert.ok(saved.every((r) => r.status === "applied"));
    const history = () =>
      db.planSnapshot.findMany({ where: { workspaceId: w, planId: id } });
    const before = await history();
    assert.equal(before.length, 1);
    const [edit] = await service.push(u, w, [
      op("recipe", s.recipeId, { ...recipe, steps: [], ingredients: [] }, 1),
    ]);
    assert.equal(edit.status, "applied");
    assert.deepEqual(await history(), before);
    assert.deepEqual(
      (await service.read(u, w)).records.find((r) => r.aggregateId === id)
        .payload,
      p,
    );
  },
);

import {
  balance,
  consolidate,
  displayAmount,
  listKey,
  productKey,
  shoppingSchema,
} from "@mise/validation";
import {
  deriveId,
  exportBackup,
  preview,
  commitImport,
} from "../../../packages/sync/dist/index.js";
test("F5 exact families, historical identity, calendar and changing demand", () => {
  const other = uuid();
  const lines = [
    ["500", "g"],
    ["1/2", "kg"],
    ["250", "ml"],
    ["0,75", "l"],
    ["1/3", "cup"],
    ["1/6", "cup"],
    ["2", "unit"],
    [null, "taste"],
    ["1", "g", other],
  ];
  const snapshots = lines.map(([quantity, unit, key], i) => ({
    portions: 2,
    names: [i === 1 ? "Antiguo" : "Harina"],
    ingredients: [
      {
        quantity,
        unit,
        ingredientId: key ?? ingredientId,
        note: i === 1 ? "tamizada" : null,
      },
    ],
  }));
  const entries = lines.map((_, snapshot) => ({
    date: "2028-03-01",
    snapshot,
  }));
  const plan = {
    snapshots,
    entries: [...entries, { ...entries[0], date: "2028-03-02" }],
    people: 2,
  };
  const rows = consolidate(plan, "2028-03-01", "2028-03-01");
  assert.deepEqual(
    rows.map((r) => r.quantity),
    ["1000", "1000", "1/2", "2", null, "1"],
  );
  assert.equal(displayAmount(rows[0].quantity, "g"), "1 kg");
  assert.equal(displayAmount(rows[1].quantity, "ml"), "1 L");
  assert.deepEqual(rows[0].names, ["Harina", "Antiguo"]);
  assert.deepEqual(rows[0].notes, ["tamizada"]);
  assert.equal(
    consolidate(plan, "2028-03-01", "2028-03-02")[0].quantity,
    "1500",
  );
  assert.throws(() => consolidate(plan, "2028-02-29", "2028-03-02"));
  plan.people = 3;
  assert.equal(
    consolidate(plan, "2028-03-02", "2028-03-02")[0].quantity,
    "750",
  );
  assert.equal(balance("800", "500"), "300");
  assert.equal(balance("400", "500"), "0");
  assert.equal(balance("1/2", "1/3"), "1/6");
});
test("F5 consolidation benchmark", () => {
  for (const weeks of [1, 2, 4, 12, 52]) {
    const p = make({ ...free, weeks }, [source()]);
    const times = [];
    for (let i = 0; i < 31; i++) {
      const start = performance.now();
      const rows = consolidate(p, p.start, p.entries.at(-1).date);
      times.push(performance.now() - start);
      assert.equal(rows.length, 1);
    }
    console.log(
      "F5 weeks, first and median ms",
      weeks,
      times[0],
      times.sort((a, b) => a - b)[15],
    );
  }
  const p = make({ ...free, weeks: 12 }, [source()]);
  const lines = Array.from({ length: 1000 }, () => ({
    ...recipe.ingredients[0],
    ingredientId: uuid(),
  }));
  p.snapshots[0].ingredients = lines;
  p.snapshots[0].names = lines.map((_, i) => "Producto " + i);
  const start = performance.now();
  assert.equal(consolidate(p, p.start, p.entries.at(-1).date).length, 1000);
  console.log("F5 1000 products ms", performance.now() - start);
});
test("F5 portable backup, historical sources, invalid data and atomic rollback", async (t) => {
  const db = new LocalStore({
    workspace: { id: uuid(), role: "OWNER" },
    user: { id: uuid() },
  });
  t.after(() => db.delete());
  const p = make(free, [source()]);
  const planId = (await db.write(db.create("plan"), "create", p)).aggregateId;
  const listId = await deriveId(listKey(planId, p.start, p.start));
  const data = {
    listId,
    planId,
    start: p.start,
    end: p.start,
    name: "Papel",
    unit: "rollos",
    quantity: "2",
    note: "Extra",
    bought: "1",
    ingredientId: null,
    excluded: false,
  };
  assert.equal(
    shoppingSchema.safeParse({ ...data, bought: "1/0" }).success,
    false,
  );
  const manual = await db.write(db.create("shopping"), "create", data);
  console.log("F5 manual bytes", Buffer.byteLength(JSON.stringify(manual)));
  const text = await exportBackup(db);
  const obj = JSON.parse(text);
  assert.equal(obj.archivedIngredients.length, 1);
  for (const value of [
    { format: "v2" },
    { plans: [] },
    { archivedRecipes: [] },
    { token: "x" },
    { shopping: [...obj.shopping, ...obj.shopping] },
  ])
    await assert.rejects(preview(db, JSON.stringify({ ...obj, ...value })));
  const batch = await preview(db, text);
  let calls = 0;
  await assert.rejects(commitImport(batch, () => ++calls < 3));
  assert.equal(await db.outbox.count(), 2);
  await commitImport(batch, () => true);
  const copy = batch.rows.find((r) => r.entity === "plan");
  assert.notEqual(copy.id, planId);
  assert.notEqual(copy.data.snapshots[0].recipeId, p.snapshots[0].recipeId);
  assert.equal(batch.rows.at(-1).data.planId, copy.id);
  assert.equal(batch.rows.at(-1).data.bought, "1");
  assert.equal((await db.visible()).length, 4);
});
test(
  "F5 PostgreSQL check replay, isolation, rollback and competing edits",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const db = new PrismaService(),
      sync = new FixtureSync(db);
    t.after(() => db.$disconnect());
    const { id: u } = await db.user.create({
      data: { name: "F5", email: uuid() + "@example.org" },
    });
    const { id: w } = await db.workspace.findUniqueOrThrow({
      where: { personalOwnerId: u },
    });
    const s = source(),
      p = make(free, [s]),
      planId = uuid();
    const push = (...ops) => sync.push(u, w, ops);
    const saved = await push(
      op("ingredient", ingredientId, {
        name: "Harina",
        normalizedName: "harina",
      }),
      op("recipe", s.recipeId, recipe),
      op("plan", planId, p),
    );
    assert.ok(saved.every((r) => r.status === "applied"));
    const listId = await deriveId(listKey(planId, p.start, p.start));
    const row = {
      listId,
      planId,
      start: p.start,
      end: p.start,
      name: "Harina",
      unit: "cup",
      quantity: null,
      note: "",
      bought: "1/2",
      ingredientId,
      excluded: false,
    };
    const id = await deriveId(productKey(row)),
      create = op("shopping", id, row);
    console.log("F5 check bytes", Buffer.byteLength(JSON.stringify(create)));
    await assert.rejects(sync.push(uuid(), w, [create]));
    await assert.rejects(push(create, { ...create, operationId: "bad" }));
    assert.equal(await db.shoppingItem.count({ where: { workspaceId: w } }), 0);
    assert.equal(
      (await push(op("shopping", uuid(), row)))[0].reason,
      "invalid-data",
    );
    const result = await push(create);
    assert.equal(result[0].status, "applied");
    assert.deepEqual(await push(create), result);
    const edits = await Promise.all(
      ["0", "3"].map((bought) =>
        push(op("shopping", id, { ...row, bought }, 1)),
      ),
    );
    assert.deepEqual(
      edits
        .flat()
        .map((r) => r.status)
        .sort(),
      ["applied", "conflict"],
    );
    // F5.1: invalid derived deletion and stale totals leave the winner intact.
    const state = async () => ({
      row: await db.shoppingItem.findUniqueOrThrow({
        where: { workspaceId_id: { workspaceId: w, id } },
      }),
      cursor: (await db.workspace.findUniqueOrThrow({ where: { id: w } }))
        .syncCursor,
      events: await db.syncEvent.findMany({
        where: { workspaceId: w },
        orderBy: { cursor: "asc" },
      }),
    });
    const before = await state();
    assert.equal(before.row.version, 2);
    const rejected = op("shopping", id, null, 2);
    const refusal = await push(rejected);
    assert.equal(refusal[0].reason, "invalid-data");
    assert.deepEqual(await push(rejected), refusal);
    assert.equal(
      await db.syncReceipt.count({
        where: { workspaceId: w, operationId: rejected.operationId },
      }),
      1,
    );
    assert.equal(
      (await push(op("shopping", id, { ...row, bought: "200" }, 1)))[0].status,
      "conflict",
    );
    assert.deepEqual(await state(), before);
    const manualId = uuid(),
      manual = { ...row, ingredientId: null, quantity: "800" };
    const independent = await Promise.all([
      push(op("shopping", id, { ...row, bought: "500" }, 2)),
      push(op("shopping", manualId, manual)),
    ]);
    assert.ok(independent.flat().every((r) => r.status === "applied"));
    const remove = op("shopping", manualId, null, 1);
    assert.equal((await push(remove))[0].status, "applied");
    assert.equal(
      (await push(op("shopping", manualId, manual, 1)))[0].status,
      "conflict",
    );
    const restore = { ...op("shopping", manualId, manual, 2), type: "restore" };
    assert.equal((await push(restore))[0].status, "applied");
    assert.equal((await state()).row.data.bought, "500");
    await t.test(
      "F8 member snapshots, drafts and edits across all four adapters",
      async () => {
        const draft = op("recipe", uuid(), {
          ...recipe,
          steps: [],
          ingredients: [],
        });
        assert.equal((await push(draft))[0].status, "applied");
        const guest = await db.user.create({
          data: { name: "F8", email: uuid() + "@example.org" },
        });
        const { membershipId } = await db.workspaceMember.create({
          data: { workspaceId: w, userId: guest.id, role: "MEMBER" },
        });
        const scope = { membershipId };
        const bootstrap = await sync.read(guest.id, w, undefined, scope);
        assert.deepEqual(bootstrap, await sync.read(u, w));
        assert.deepEqual(
          bootstrap.records.find((r) => r.aggregateId === planId).payload
            .snapshots,
          p.snapshots,
        );
        const sectionId = uuid();
        const memberRecipe = {
          ...recipe,
          name: "Pan",
          sections: [{ id: sectionId, name: "Masa", position: 0 }],
          ingredients: recipe.ingredients.map((line) => ({
            ...line,
            sectionId,
          })),
          steps: recipe.steps.map((step) => ({ ...step, sectionId })),
        };
        const results = await sync.push(
          guest.id,
          w,
          [
            op(
              "ingredient",
              ingredientId,
              { name: "Trigo", normalizedName: "trigo" },
              1,
            ),
            op("recipe", s.recipeId, memberRecipe, 1),
            op("plan", planId, { ...p, name: "Semana" }, 1),
            op("shopping", id, { ...row, excluded: true, bought: "1/2" }, 3),
          ],
          scope,
        );
        assert.deepEqual(
          results.map((r) => r.status),
          Array(4).fill("applied"),
        );
        const ownerView = await sync.read(u, w);
        assert.deepEqual(
          ownerView.records.find((r) => r.aggregateId === s.recipeId).payload,
          memberRecipe,
        );
        const edit = op("recipe", s.recipeId, recipe, 1);
        const [conflict] = await push(edit);
        const legacyScope = {
          ...(await sync.owner(w)),
          supportsSections: false,
        };
        const upgradeRequired = (e) => e.getStatus() === 426;
        await assert.rejects(
          sync.push(u, w, [edit], legacyScope),
          upgradeRequired,
        );
        assert.deepEqual(await push(edit), [conflict]);
        await assert.rejects(
          sync.read(
            u,
            w,
            { cursor: bootstrap.nextCursor, limit: 20 },
            legacyScope,
          ),
          upgradeRequired,
        );
        const withSections = op("recipe", uuid(), memberRecipe);
        await assert.rejects(
          sync.push(u, w, [withSections], legacyScope),
          upgradeRequired,
        );
        assert.equal((await push(withSections))[0].status, "applied");
        assert.equal(conflict.status, "conflict");
        assert.deepEqual(conflict.record.payload, memberRecipe);
        const groupedPlan = make(free, [
          {
            ...memberRecipe,
            recipeId: s.recipeId,
            version: 2,
            names: ["Trigo"],
          },
        ]);
        const groupedId = uuid();
        assert.equal(
          (await push(op("plan", groupedId, groupedPlan)))[0].status,
          "applied",
        );
        const oldPlan = { ...groupedPlan, snapshots: [s] };
        assert.ok(planSchema.safeParse(oldPlan).success);
        await assert.rejects(
          sync.push(u, w, [op("plan", groupedId, oldPlan, 1)], legacyScope),
          upgradeRequired,
        );
        const after = (await sync.read(u, w)).records.find(
          (r) => r.aggregateId === groupedId,
        );
        assert.equal(after.version, 1);
        assert.deepEqual(after.payload.snapshots, groupedPlan.snapshots);
        const del = op("recipe", draft.aggregateId, null, 1);
        assert.equal(
          (await sync.push(guest.id, w, [del], scope))[0].status,
          "applied",
        );
        const restoreDraft = {
          ...op("recipe", draft.aggregateId, draft.payload, 2),
          type: "restore",
        };
        assert.equal(
          (await sync.push(guest.id, w, [restoreDraft], scope))[0].status,
          "applied",
        );
      },
    );
  },
);

import { mainProtein } from "../../../packages/domain/dist/protein.js";

test("Protein classification uses catalog names and conservative title tie breaks", () => {
  const classify = (names, name = "Guiso") => mainProtein({ names, name });
  assert.equal(classify(["Pechuga de POLLO", "Huevo"]), "chicken");
  assert.equal(classify(["Atún al agua", "Salmón"]), "fish");
  assert.equal(classify(["Carne molida de cerdo"]), "pork");
  assert.equal(classify(["Caldo de pollo", "Lentejas"]), "legumes");
  assert.equal(classify(["Pollo", "Garbanzos"], "Pollo al horno"), "chicken");
  assert.equal(classify(["Pollo", "Garbanzos"]), undefined);
  assert.equal(
    classify(["Garbanzos", "Pollo"], "Pollo con garbanzos"),
    undefined,
  );
  assert.equal(classify(["Pollo", "Huevo"], "Huevos rellenos"), "egg");
  assert.equal(
    classify(["Porotos verdes", "Salsa de pescado", "Repollos"], "Pollo"),
    undefined,
  );
});

test("Protein rotation balances families across weeks with unequal recipe pools", () => {
  const recipes = ["Pollo", "Pollo", "Pollo", "Pavo", "Atún"].map((name) => ({
    ...source(),
    names: [name],
  }));
  const settings = { ...free, weeks: 3, meals: ["LUNCH"] };
  const p = make(settings, recipes);
  const sequence = p.entries.map((e) => mainProtein(p.snapshots[e.snapshot]));
  for (const family of ["chicken", "turkey", "fish"])
    assert.equal(sequence.filter((x) => x === family).length, 7);
  assert.ok(sequence.every((x, i) => x !== sequence[i - 1]));
  assert.equal(make(settings, recipes.slice(0, 1)).entries.length, 21);
});

test("Random replacement and partial regeneration consider both fixed neighbors across weeks", () => {
  const settings = { ...free, weeks: 2, meals: ["LUNCH"] };
  const [old, left, right, other] = ["Tofu", "Pollo", "Pavo", "Atún"].map(
    (name) => ({ ...source(), names: [name] }),
  );
  const p = make(settings, [old]);
  // Fish is already more frequent, so frequency alone would pick a neighbor.
  p.snapshots.push(left, right, other);
  p.entries[0].snapshot = 3;
  p.entries[1].snapshot = 3;
  p.entries[6].snapshot = 1;
  p.entries[8].snapshot = 2;
  p.entries[8].locked = true;
  const options = [
    { ...left, recipeId: uuid() },
    { ...right, recipeId: uuid() },
    other,
  ];
  for (const q of [
    replace(p, 7, options, () => 0),
    generate(
      settings,
      options,
      () => 0,
      uuid,
      p,
      (i) => i === 7 || i === 8,
    ),
  ]) {
    const expected = ids(p);
    expected[7] = other.recipeId;
    assert.deepEqual(ids(q), expected);
  }
});

test("Sections preserve snapshots, consolidated amounts and JSON backups", async (t) => {
  const { consolidate, recipeSchema, recipeGroups, backupSchema } =
    await import("@mise/validation");
  const sections = ["Birria", "Arroz"].map((name, position) => ({
    name,
    position,
    id: uuid(),
  }));
  const dish = {
    ...recipe,
    sections,
    ingredients: sections.map(({ id: sectionId }, position) => ({
      ...recipe.ingredients[0],
      id: uuid(),
      sectionId,
      position,
    })),
    steps: [{ ...recipe.steps[0], sectionId: sections[0].id }],
  };
  assert.equal(
    recipeSchema.safeParse({ ...dish, sections: sections.slice(1) }).success,
    false,
  );
  assert.equal(
    recipeSchema.safeParse({ ...dish, sections: sections.toReversed() })
      .success,
    false,
  );
  const id = uuid();
  const plan = make({ ...free, meals: ["LUNCH"], people: 6 }, [
    { ...dish, recipeId: id, version: 1, names: ["Sal", "Sal"] },
  ]);
  assert.equal(plan.snapshots.length, 1);
  assert.equal(consolidate(plan, plan.start, plan.start)[0].quantity, "4/3");
  const backup = {
    format: "mise-workspace-v1",
    ingredients: [
      { id: ingredientId, data: { name: "Sal", normalizedName: "sal" } },
    ],
    recipes: [{ id, data: dish }],
    plans: [{ id: uuid(), data: plan }],
    shopping: [],
    archivedRecipes: [],
    archivedIngredients: [],
  };
  sections[0].name = "Carne";
  const saved = backupSchema.parse(JSON.parse(JSON.stringify(backup)));
  assert.deepEqual(
    recipeGroups(saved.plans[0].data.snapshots[0]).map((g) => g.name),
    ["Birria", "Arroz"],
  );
  assert.equal(saved.recipes[0].data.sections[0].name, "Carne");
  const db = new LocalStore({
    workspace: { id: uuid(), role: "OWNER" },
    user: { id: uuid() },
  });
  t.after(() => db.delete());
  const batch = await preview(db, JSON.stringify(saved));
  await commitImport(batch, () => true);
  const restored = backupSchema.parse(JSON.parse(await exportBackup(db)));
  const copy = restored.recipes[0];
  const snapshot = restored.plans[0].data.snapshots[0];
  assert.notEqual(copy.id, id);
  assert.equal(snapshot.recipeId, copy.id);
  assert.notEqual(restored.ingredients[0].id, ingredientId);
  for (const item of [copy.data, snapshot]) {
    assert.equal(item.ingredients.length, 2);
    for (const [index, line] of item.ingredients.entries()) {
      assert.equal(line.ingredientId, restored.ingredients[0].id);
      assert.equal(line.sectionId, item.sections[index].id);
    }
    assert.equal(item.steps[0].sectionId, item.sections[0].id);
  }
  assert.equal(snapshot.sections[0].name, "Birria");
  assert.equal(copy.data.sections[0].name, "Carne");
});
