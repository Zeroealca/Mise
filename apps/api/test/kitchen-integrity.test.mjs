import "./setup.mjs";
import "reflect-metadata";
import "fake-indexeddb/auto";
import {
  LocalStore,
  StaleResolution,
} from "../../../packages/sync/dist/index.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID as uuid, randomBytes, createHash } from "node:crypto";
import { generate, meals, listKey, shoppingId } from "@mise/validation";
import { PrismaService } from "../dist/database/prisma.module.js";
import { Prisma } from "../dist/generated/prisma/client.js";
import { createServer } from "../dist/server.js";
import { FixtureSync } from "./scoped-sync.mjs";
import { retryTransaction } from "../dist/workspaces/active.js";

const options = { skip: !process.env.TEST_DATABASE_URL };
const user = (db) =>
  db.user.create({
    data: { name: "Eva", email: uuid() + "@example.org" },
    include: { memberships: true },
  });
const create = (entity, payload) => ({
  entity,
  payload,
  type: "create",
  baseVersion: 0,
  operationId: uuid(),
  aggregateId: uuid(),
  format: 1,
});
const ingredient = (name) =>
  create("ingredient", { name, normalizedName: name });

function menu() {
  const flour = ingredient("harina");
  const recipe = create("recipe", {
    name: "Pan",
    categories: meals,
    portions: 2,
    calories: null,
    ingredients: [
      {
        id: uuid(),
        position: 0,
        ingredientId: flour.aggregateId,
        quantity: "2",
        unit: "cup",
        note: null,
      },
    ],
    steps: [{ id: uuid(), position: 0, instruction: "Mezclar" }],
  });
  const draft = create("recipe", {
    ...recipe.payload,
    name: "Borrador",
    ingredients: [],
    steps: [],
  });
  const start = "2028-02-28";
  const plan = create(
    "plan",
    generate(
      { name: "Menú", weeks: 1, people: 2, meals, start, rule: "ALLOW_REPEAT" },
      [
        {
          ...recipe.payload,
          names: ["Harina"],
          recipeId: recipe.aggregateId,
          version: 1,
        },
      ],
      () => 0.5,
      uuid,
    ),
  );
  const manual = create("shopping", {
    planId: plan.aggregateId,
    listId: shoppingId(
      createHash("sha256")
        .update(listKey(plan.aggregateId, start, start))
        .digest("hex"),
    ),
    start,
    end: start,
    name: "Sal",
    quantity: "2",
    unit: "g",
    ingredientId: null,
    bought: "1",
    excluded: false,
    note: "",
  });
  return { flour, recipe, draft, plan, manual };
}
test(
  "F81-03 HTTP: hidden tombstones, legacy receipts, restoration and readmission",
  options,
  async (t) => {
    const origin = "http://127.0.0.1:51831";
    Object.assign(process.env, {
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    });
    const app = await createServer();
    t.after(() => app.close());
    await app.listen(51831, "127.0.0.1");
    const db = app.get(PrismaService),
      sync = new FixtureSync(db);
    const owner = await user(db),
      w = owner.memberships[0].workspaceId;
    const headers = {
      origin,
      "content-type": "application/json",
      "x-mise-sync": "3",
    };
    const request = (path, body) =>
      fetch(origin + "/api/" + path, {
        headers,
        ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      });
    const login = await request("auth/sign-up/email", {
      name: "Eva",
      email: uuid() + "@example.org",
      password: uuid(),
    });
    assert.equal(login.status, 200);
    headers.cookie = login.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; ");
    const access = async () => (await request("workspaces/access")).json();
    const original = await access();
    const foreign = ingredient("otro");
    await sync.push(original.user.id, original.workspace.id, [foreign]);
    const join = () =>
      db.workspaceMember.create({
        data: { workspaceId: w, userId: original.user.id, role: "MEMBER" },
      });
    const { flour, recipe, draft, plan, manual } = menu();
    const ops = [flour, recipe, draft, plan, manual],
      visible = ingredient("agua");
    const save = async (op) => {
      const [r] = await sync.push(owner.id, w, [op]);
      assert.equal(r.status, "applied", r.reason);
      return r.record;
    };
    for (const op of [...ops, visible]) await save(op);
    await save({
      ...flour,
      operationId: uuid(),
      type: "update",
      baseVersion: 1,
      payload: ingredient("harina fina").payload,
    });
    const remove = (op) =>
      save({
        ...op,
        type: "delete",
        operationId: uuid(),
        baseVersion: op === flour ? 2 : 1,
        payload: null,
      });
    const hidden = new Map();
    for (const op of [...ops].reverse())
      hidden.set(op.aggregateId, await remove(op));
    let grant = await join();
    headers["x-mise-context"] = (await access()).context;
    const push = async (op, expected = 200) => {
      const response = await request("sync/push", {
        workspaceId: w,
        membershipId: grant.membershipId,
        operations: [op],
      });
      assert.equal(response.status, expected);
      return response.json();
    };
    const where = { workspaceId: w };
    const counts = async () => [
      await db.syncEvent.count({ where }),
      (await db.workspace.findUnique({ where: { id: w } })).syncCursor,
    ];
    const before = await counts();
    const page = await (
      await request(
        "sync/bootstrap?" +
          new URLSearchParams({ ...where, membershipId: grant.membershipId }),
      )
    ).json();
    assert.deepEqual(
      page.records.map((r) => r.aggregateId),
      [visible.aggregateId],
    );
    const receipt = (op) => ({
      workspaceId_operationId: { ...where, operationId: op.operationId },
    });
    const opaque = (op) => [
      {
        operationId: op.operationId,
        status: "rejected",
        reason: "forbidden",
        record: null,
      },
    ];
    let previous;
    for (const op of ops) {
      for (const type of ["create", "update", "delete", "restore"]) {
        const attempt = {
          ...op,
          type,
          operationId: uuid(),
          baseVersion:
            type === "create" ? 0 : hidden.get(op.aggregateId).version,
          payload: type === "delete" ? null : op.payload,
        };
        const result = opaque(attempt);
        assert.deepEqual(await Promise.all([push(attempt), push(attempt)]), [
          result,
          result,
        ]);
        assert.deepEqual(
          (await db.syncReceipt.findUnique({ where: receipt(attempt) })).result,
          result[0],
        );
        if (type === "create") {
          // Materialize the conflict returned by the pre-fix server under this same fingerprint.
          await db.syncReceipt.update({
            where: receipt(attempt),
            data: {
              result: {
                operationId: attempt.operationId,
                status: "conflict",
                record: hidden.get(op.aggregateId),
              },
            },
          });
          assert.deepEqual(await push(attempt), result);
          previous = attempt;
        }
      }
    }
    assert.deepEqual(await counts(), before);
    assert.equal(
      (await push({ ...visible, operationId: uuid() }))[0].record.payload.name,
      "agua",
    );
    const deleted = await remove(visible);
    assert.deepEqual(
      (await push({ ...visible, operationId: uuid() }))[0].record,
      deleted,
    );
    await sync
      .push(original.user.id, original.workspace.id, [foreign], {
        membershipId: original.workspace.membershipId,
      })
      .then(
        () => assert.fail(),
        (e) => assert.equal(e.status, 409),
      );
    for (const op of [foreign, ingredient("nada")]) {
      const result = await push({ ...op, type: "update", baseVersion: 1 });
      assert.equal(result[0].record, null);
    }
    await db.workspaceMember.delete({
      where: { membershipId: grant.membershipId },
    });
    await push(previous, 409);
    grant = await join();
    assert.deepEqual(await push(previous), [
      { ...opaque(previous)[0], reason: "id-reused" },
    ]);
    const fresh = { ...visible, operationId: uuid() };
    assert.deepEqual(await push(fresh), opaque(fresh));
    assert.equal(
      (
        await save({
          ...flour,
          operationId: uuid(),
          baseVersion: 3,
          type: "restore",
        })
      ).version,
      4,
    );
  },
);

test(
  "F81-04 PostgreSQL: deadlock and serialization victims retry whole writes",
  options,
  async (t) => {
    const a = new PrismaService(),
      b = new PrismaService(),
      sync = new FixtureSync(a);
    t.after(() => Promise.all([a.$disconnect(), b.$disconnect()]));
    const owners = await Promise.all([user(a), user(b)]),
      ids = owners.map((u) => u.memberships[0].workspaceId);
    for (const serial of [false, true]) {
      const attempts = [0, 0],
        ready = Promise.withResolvers(),
        errors = [];
      const operations = [
        ingredient(serial ? "arroz" : "pan"),
        ingredient(serial ? "té" : "sal"),
      ];
      await Promise.all(
        [a, b].map((db, i) =>
          retryTransaction(
            db,
            async (tx) => {
              attempts[i]++;
              try {
                if (serial)
                  await tx.$queryRaw`SELECT id FROM workspaces WHERE id=${ids[0]}::uuid`;
                else
                  await tx.$queryRaw`SELECT id FROM workspaces WHERE id=${ids[i]}::uuid FOR UPDATE`;
                if (attempts.every(Boolean)) ready.resolve();
                await ready.promise;
                if (serial)
                  await tx.$executeRaw`UPDATE workspaces SET name=name WHERE id=${ids[0]}::uuid`;
                else
                  await tx.$queryRaw`SELECT id FROM workspaces WHERE id=${ids[1 - i]}::uuid FOR UPDATE`;
                const [result] = await sync.pushInTransaction(
                  tx,
                  owners[i].id,
                  ids[i],
                  [operations[i]],
                );
                assert.equal(result.status, "applied");
              } catch (e) {
                errors.push(
                  e.meta?.driverAdapterError?.cause?.originalCode ??
                    e.meta?.code ??
                    e.code,
                );
                throw e;
              }
            },
            { isolationLevel: serial ? "RepeatableRead" : "ReadCommitted" },
          ),
        ),
      );
      assert.deepEqual(attempts.sort(), [1, 2]);
      assert.equal(errors.length, 1);
      assert.ok([serial ? "40001" : "40P01", "P2034"].includes(errors[0]));
      for (const workspaceId of ids)
        for (const table of ["syncEvent", "syncReceipt", "ingredient"])
          assert.equal(
            await a[table].count({ where: { workspaceId } }),
            serial ? 2 : 1,
          );
    }
  },
);

test("F81-04 bounded classification, ambiguous commit and reauthorization", async () => {
  const known = (code, meta) =>
    new Prisma.PrismaClientKnownRequestError("synthetic", {
      code,
      meta,
      clientVersion: "7.10.1",
    });
  const abort = known("P2010", {
    driverAdapterError: { cause: { originalCode: "40P01" } },
  });
  for (const [error, limit] of [
    [abort, 3],
    [known("P2034"), 3],
    [known("P2010", { code: "40001" }), 3],
    ...["P2010", "P2002", "P2003", "P2024", "P1017", "P2028"].map((code) => [
      known(code, { code: "23505" }),
      1,
    ]),
    [new Error("commit unknown 40P01"), 1],
  ]) {
    let n = 0;
    await assert.rejects(
      retryTransaction(
        {
          $transaction: async () => {
            n++;
            throw error;
          },
        },
        () => {},
      ),
      (e) => e === error,
    );
    assert.equal(n, limit);
  }
  let tries = 0;
  const denied = Error("revoked");
  await assert.rejects(
    retryTransaction({ $transaction: (run) => run({}) }, async () => {
      throw ++tries === 1 ? abort : denied;
    }),
    (e) => e === denied,
  );
  assert.equal(tries, 2);
});

test(
  "F81-01 real menu dependencies, lost acknowledgement, conflict, rejection and archive across rotation",
  options,
  async (t) => {
    const db = new PrismaService(),
      service = new FixtureSync(db);
    t.after(() => db.$disconnect());
    const actor = await user(db),
      host = await user(db),
      workspaceId = actor.memberships[0].workspaceId;
    const account = {
      user: { id: actor.id },
      workspace: {
        id: workspaceId,
        role: "OWNER",
        membershipId: actor.memberships[0].membershipId,
      },
      generation: uuid(),
      context: uuid(),
    };
    const store = new LocalStore(account);
    t.after(() => store.delete());
    const { flour, recipe, plan, manual } = menu();
    const add = (op) =>
      store.write(
        { ...store.create(op.entity), aggregateId: op.aggregateId },
        "create",
        op.payload,
      );
    const push = (ops) =>
      service.push(actor.id, workspaceId, ops, {
        membershipId: account.workspace.membershipId,
      });
    const other = ingredient("café");
    await push([other, ingredient("leche")]);
    const conflict = await add({
      ...other,
      payload: ingredient("cacao").payload,
    });
    const rejected = await add(ingredient("leche"));
    const discarded = await add(ingredient("leche extra"));
    await push([ingredient("leche extra")]);
    const batch = await store.batch();
    await store.acknowledge(batch, await push(batch.map((e) => e.op)));
    await store.resolve(discarded.aggregateId, "discard", {
      draftId: discarded.operationId,
      localVersion: 1,
      remoteVersion: 0,
      operationId: discarded.operationId,
    });
    const menuOps = [];
    for (const item of [flour, recipe, plan, manual])
      menuOps.push(await add(item));
    const [lost] = await push([menuOps[0]]);
    assert.equal(lost.status, "applied");
    const snapshot = async () => ({
      queue: await store.outbox.toArray(),
      drafts: await store.drafts.toArray(),
      archive: await store.recovery.toArray(),
    });
    const before = await snapshot();
    assert.equal(before.archive.length, 1);
    assert.deepEqual(
      before.queue.slice(0, 2).map((e) => e.state),
      ["conflict", "rejected"],
    );
    assert.deepEqual(
      before.queue.slice(2).map((e) => e.op),
      menuOps,
    );
    const external = await db.workspaceMember.create({
      data: {
        userId: actor.id,
        workspaceId: host.memberships[0].workspaceId,
        role: "MEMBER",
      },
    });
    await assert.rejects(push(menuOps), { status: 409 });
    await db.workspaceMember.delete({
      where: { membershipId: external.membershipId },
    });
    const back = await db.workspaceMember.findFirstOrThrow({
      where: { workspaceId, userId: actor.id },
    });
    assert.notEqual(back.membershipId, account.workspace.membershipId);
    account.workspace.membershipId = back.membershipId;
    account.generation = uuid();
    const page = await service.read(actor.id, workspaceId, undefined, {
      membershipId: back.membershipId,
    });
    await store.applyPage(page, true);
    await store.meta.put(back.membershipId, "owner");
    await store.meta.put(back.membershipId, "review");
    assert.deepEqual(await snapshot(), before);
    const seen = await store.review();
    assert.equal(seen.items.filter((item) => item.dependencies).length, 3);
    const edit = await store.edit(recipe.aggregateId);
    await store.write(edit.context, "update", {
      ...edit.payload,
      ingredients: [{ ...edit.payload.ingredients[0], quantity: "3" }],
    });
    await assert.rejects(store.resume(seen), StaleResolution);
    await store.resume(await store.review());
    const sent = [];
    for (let i = 0; i < 6; i++) {
      const entries = await store.batch();
      if (!entries.length) break;
      const ops = entries.map((e) => e.op);
      sent.push(...ops);
      await store.acknowledge(entries, await push(ops));
    }
    assert.deepEqual(sent.slice(0, 4), menuOps);
    assert.equal(sent[4].payload.ingredients[0].quantity, "3");
    const after = await snapshot();
    assert.deepEqual(after.archive, before.archive);
    assert.deepEqual(after.queue, before.queue.slice(0, 2));
    assert.deepEqual(
      new Set(after.drafts.map((d) => d.draftId)),
      new Set([conflict.operationId, rejected.operationId]),
    );
    assert.equal(
      await db.syncReceipt.count({
        where: {
          workspaceId,
          operationId: { in: sent.map((o) => o.operationId) },
        },
      }),
      5,
    );
    assert.equal(
      await db.syncEvent.count({
        where: { workspaceId, aggregateId: flour.aggregateId },
      }),
      1,
    );
    assert.equal(
      await db.syncEvent.count({
        where: { workspaceId: external.workspaceId },
      }),
      0,
    );
    assert.deepEqual(
      (await store.read(manual.aggregateId)).payload,
      manual.payload,
    );
  },
);

test(
  "F81-04 real constraints and timeout stop, revoked membership rechecked after rollback",
  options,
  async (t) => {
    const a = new PrismaService(),
      b = new PrismaService(),
      sync = new FixtureSync(a);
    t.after(() => Promise.all([a.$disconnect(), b.$disconnect()]));
    const host = await user(a),
      actor = await user(b),
      workspaceId = host.memberships[0].workspaceId;
    async function once(code, run) {
      let attempts = 0;
      await assert.rejects(
        retryTransaction(a, (tx) => {
          attempts++;
          return run(tx);
        }),
        { code },
      );
      assert.equal(attempts, 1);
    }
    await once("P2002", (tx) =>
      tx.user.create({ data: { email: host.email, name: "Duplicado" } }),
    );
    await once("P2003", (tx) =>
      tx.session.create({
        data: { userId: uuid(), token: uuid(), expiresAt: new Date() },
      }),
    );
    await b.$transaction(async (lock) => {
      await lock.$queryRaw`SELECT id FROM workspaces WHERE id=${workspaceId}::uuid FOR UPDATE`;
      await once("P2010", async (tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout='100ms'`;
        await tx.$queryRaw`SELECT id FROM workspaces WHERE id=${workspaceId}::uuid FOR UPDATE`;
      });
    });
    const grant = await b.workspaceMember.create({
      data: { role: "MEMBER", workspaceId, userId: actor.id },
    });
    const scope = { membershipId: grant.membershipId },
      op = ingredient("sal");
    let attempts = 0;
    await assert.rejects(
      retryTransaction(
        a,
        async (tx) => {
          if (++attempts === 1) {
            await tx.workspace.findUniqueOrThrow({
              where: { id: workspaceId },
            });
            await b.$transaction([
              b.workspace.update({
                where: { id: workspaceId },
                data: { name: "Cambio" },
              }),
              b.workspaceMember.delete({ where: scope }),
            ]);
          }
          return sync.pushInTransaction(tx, actor.id, workspaceId, [op], scope);
        },
        { isolationLevel: "RepeatableRead" },
      ),
      { status: 409 },
    );
    assert.equal(attempts, 2);
    for (const table of ["syncReceipt", "syncEvent", "ingredient"])
      assert.equal(await a[table].count({ where: { workspaceId } }), 0);
  },
);
