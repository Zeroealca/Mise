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
import { SyncService } from "../dist/sync/sync.service.js";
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
      sync = new SyncService(db);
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
      sync = new SyncService(db);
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
    const service = new SyncService(db);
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
