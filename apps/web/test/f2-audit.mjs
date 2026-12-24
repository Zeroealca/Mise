import { FixtureStore } from "../../../packages/validation/test/fixtures.mjs";

import "fake-indexeddb/auto";
import { Engine, HttpError } from "@mise/sync";
import { sharedPushSchema } from "@mise/validation";
import assert from "node:assert/strict";

const uuid = () => crypto.randomUUID();
const account = {
  user: { id: uuid(), email: "test@example.org", name: "A" },
  workspace: {
    id: uuid(),
    name: "X",
    role: "OWNER",
    membershipId: crypto.randomUUID(),
    hasOtherMembers: false,
  },
  protocol: 3,
  grantExpiresAt: new Date(Date.now() + 600000).toISOString(),
  context: "test",
  expiresAt: new Date(Date.now() + 60000).toISOString(),
};
import test from "node:test";
const id = uuid();
const record = (version, text) => ({
  entity: "note",
  aggregateId: id,
  payload: text ? { text } : null,
  version,
  updatedAt: new Date().toISOString(),
  deletedAt: text ? null : new Date().toISOString(),
});
const page = (...records) => ({
  records,
  nextCursor: "checkpoint",
  hasMore: false,
});
const tab = new EventTarget();
tab.setTimeout = setTimeout;
globalThis.window = tab;
Object.defineProperty(navigator, "onLine", { value: true });
test("audit: generation cancellation, ack rollback and bounded heads", async () => {
  const db = new FixtureStore(account);
  try {
    await db.applyPage(page(record(1, "read by editor")), true);
    const { context: seen } = await db.edit(id);
    await db.applyPage(page(record(2, null)), false);
    const late = await db.write(seen, "update", { text: "edit based on v1" });
    console.log(
      "stale editor",
      seen.baseVersion,
      "submitted",
      late.type,
      "baseVersion",
      late.baseVersion,
    );
    await db.note("second", id);
    const head = await db.batch();
    await db.note(null, id);
    await db.acknowledge(head, [
      {
        operationId: late.operationId,
        status: "applied",
        record: record(2, late.payload.text),
      },
    ]);
    assert.equal((await db.read(id)).payload, null);
    assert.equal(await db.outbox.count(), 2);
    console.log(
      "inflight ack keeps subsequent edits",
      (await db.batch())[0].op.baseVersion,
    );
    const missing = await db.note("to keep");
    const before = await db.outbox.count();
    const bad = await db.batch();
    await assert.rejects(
      db.acknowledge(
        bad,
        bad.map(({ op }) => ({
          operationId: op.operationId,
          status: "applied",
          record:
            op.operationId === missing.operationId ? null : record(3, "second"),
        })),
      ),
    );
    assert.equal(await db.outbox.count(), before);
    console.log("malformed final ack rolls back earlier ack", before);
    const noop = async () => {};
    for (const code of [429, 500, 502, 503, 504]) {
      // Each response starts with an independent persisted retry budget.
      const isolated = fresh();
      const done = Promise.withResolvers();
      const control = new Engine(
        isolated,
        async () => {
          throw new HttpError(code);
        },
        noop,
      ).start((s) => {
        if (s !== "busy") done.resolve(s);
      });
      assert.equal(
        await done.promise,
        code === 429 ? "limited" : "unavailable",
      );
      control.stop();
      await isolated.delete();
    }
    const pending = Promise.withResolvers(),
      entered = Promise.withResolvers();
    await db.meta.clear();
    let session = "A",
      sends = 0;
    const engine = new Engine(
      db,
      async (path) => {
        if (path.endsWith("access")) return account;
        if (path.includes("bootstrap")) {
          entered.resolve();
          return pending.promise;
        }
        if (path.endsWith("push")) {
          sends++;
          console.log("push after stop, simulated current session", session);
          throw new HttpError(404);
        }
        return page();
      },
      noop,
    );
    const control = engine.start(() => {});
    await entered.promise;
    control.stop();
    session = "B";
    pending.resolve(page());
    await navigator.locks.request(db.name, noop);
    console.log("after stop pushes", sends, "pending", await db.outbox.count());
    const payload = { text: "\u0001".repeat(512) };
    const body = {
      workspaceId: account.workspace.id,
      membershipId: account.workspace.membershipId,
      operations: Array.from({ length: 20 }, () => ({
        type: "create",
        entity: "note",
        format: 1,
        operationId: uuid(),
        aggregateId: uuid(),
        baseVersion: 0,
        payload,
      })),
    };
    assert.equal(sharedPushSchema.safeParse(body).success, true);
    console.log(
      "max escaped batch",
      sharedPushSchema.safeParse(body).success,
      JSON.stringify(body).length,
    );
    const many = Array.from({ length: 2000 }, () => ({
      op: {
        aggregateId: uuid(),
        operationId: uuid(),
        payload: { text: "load" },
        type: "create",
        entity: "note",
        format: 1,
        baseVersion: 0,
      },
      state: "pending",
    }));
    await db.outbox.bulkAdd(many);
    const t = performance.now();
    for (let i = 0; i < 10; i++) assert.equal((await db.batch()).length, 20);
    console.log(
      "10 batches, queue",
      await db.outbox.count(),
      "ms",
      Math.round(performance.now() - t),
    );

    {
      assert.equal(sends, 0, "No sends after stop");
      assert.equal(
        late.baseVersion,
        seen.baseVersion,
        "Must retain original version",
      );
    }
  } finally {
    await db.delete();
  }
});
const fresh = () =>
  new FixtureStore({ ...account, user: { ...account.user, id: uuid() } });
const noop = async () => {};
for (const phase of ["access", "bootstrap", "push", "pull", "verification"]) {
  test(
    "stop at " + phase + " prevents further requests and late responses",
    async (t) => {
      const store = fresh();
      t.after(() => store.delete());
      const op = await store.note("one");
      const entered = Promise.withResolvers(),
        release = Promise.withResolvers();
      const barrier = async (name) => {
        if (name === phase) {
          entered.resolve();
          await release.promise;
        }
      };
      const calls = [];
      let signal;
      const engine = new Engine(
        store,
        async (path, body, s) => {
          signal = s;
          const name = path.split("?")[0].split("/").at(-1);
          calls.push(name);
          await barrier(name);
          if (name === "access") return store.account;
          if (name === "push")
            return [
              {
                operationId: op.operationId,
                status: "applied",
                record: { ...record(1, "one"), aggregateId: op.aggregateId },
              },
            ];
          return page();
        },
        async () => barrier("verification"),
      );
      const control = engine.start(noop);
      await entered.promise;
      const count = calls.length;
      control.stop();
      assert.equal(signal.aborted, true);
      await navigator.locks.request(store.name, noop);
      release.resolve();
      assert.equal(calls.length, count);
      assert.equal(await store.outbox.count(), phase === "pull" ? 0 : 1);
      if (phase === "bootstrap")
        assert.equal(await store.meta.get("cursor"), undefined);
    },
  );
}
test("backoff cancellation, 403/404/401/426 are terminal, incompatible access cannot push", async (t) => {
  const store = fresh();
  t.after(() => store.delete());
  for (const [code, expected] of [
    [401, "auth"],
    [403, "forbidden"],
    [404, "missing"],
    [426, "upgrade"],
    [503, "unavailable"],
  ]) {
    let count = 0;
    const done = Promise.withResolvers();
    const engine = new Engine(
      store,
      async () => {
        count++;
        if (code === 426) return { ...store.account, protocol: 99 };
        throw new HttpError(code);
      },
      noop,
    );
    const control = engine.start((s) => {
      if (s !== "busy") done.resolve(s);
    });
    assert.equal(await done.promise, expected);
    if (code === 503) control.stop();
    window.dispatchEvent(new Event("online"));
    await control.sync();
    assert.equal(count, 1);
    control.stop();
  }
});
test("invalid and dependent rows stay recoverable while independent rows drain", async (t) => {
  const store = fresh();
  t.after(() => store.delete());
  for (const bad of [
    "",
    String.fromCharCode(0),
    "\udc00",
    "\ud800",
    "b".repeat(513),
    123,
  ]) {
    await assert.rejects(store.note(bad));
  }
  assert.equal(await store.outbox.count(), 0);
  const bad = await store.note("bad");
  const dependent = await store.note("dependent", bad.aggregateId);
  const good = await store.note("ok");
  await store.outbox.update(1, { "op.payload": { text: "\ud800" } });
  const batch = await store.batch();
  assert.deepEqual(
    batch.map((e) => e.op.operationId),
    [good.operationId],
  );
  const [first, next] = await store.outbox.toArray();
  assert.equal(first.state, "rejected");
  assert.equal(first.result.reason, "invalid-data");
  assert.equal(next.state, "waiting");
  assert.equal(first.op.payload.text, "\ud800");
  const seen = {
    draftId: dependent.operationId,
    operationId: bad.operationId,
    remoteVersion: 0,
    localVersion: 2,
  };
  await assert.rejects(
    store.resolve(bad.aggregateId, "local", seen, { text: "" }),
  );
  assert.equal(await store.outbox.count(), 3);
  await store.resolve(bad.aggregateId, "local", seen, { text: "corrected" });
  const fixed = (await store.batch()).find(
    (e) => e.op.aggregateId === bad.aggregateId,
  );
  assert.notEqual(fixed.op.operationId, bad.operationId);
  assert.equal(fixed.op.payload.text, "corrected");
});
test("503 on push preserves operationId, no protocol downgrade or replay on account change", async (t) => {
  const store = fresh();
  t.after(() => store.delete());
  const op = await store.note("saved");
  let attempts = 0;
  const send = async (path, body) => {
    if (path.endsWith("access")) return store.account;
    if (body) {
      attempts++;
      assert.equal(body.operations[0].operationId, op.operationId);
      throw new HttpError(503);
    }
    return page();
  };
  await assert.rejects(
    new Engine(store, send, noop).run(),
    (e) => e.status === 503,
  );
  await assert.rejects(
    new Engine(store, async () => account, noop).run(),
    (e) => e.status === 401,
  );
  assert.equal(attempts, 1);
  assert.equal((await store.batch())[0].op.operationId, op.operationId);
});

test("older Dexie client cannot overwrite a newer schema and unknown operations stay intact", async (t) => {
  const store = fresh();
  t.after(() => store.delete());
  const op = await store.note("future");
  await store.outbox.update(1, { "op.format": 99 });
  assert.equal((await store.batch()).length, 0);
  assert.equal((await store.outbox.get(1)).state, "incompatible");
  store.close();
  await assert.rejects(
    new Promise((resolve, reject) => {
      const old = indexedDB.open(store.name, 20);
      old.onsuccess = () => {
        old.result.close();
        resolve();
      };
      old.onerror = () => reject(old.error);
    }),
    (e) => e.name === "VersionError",
  );
  await store.open();
  assert.equal((await store.outbox.get(1)).op.operationId, op.operationId);
  assert.equal((await store.read(op.aggregateId)).payload.text, "future");
});
test("independent contexts cannot resolve edits added while the dialog was open", async (t) => {
  const store = fresh();
  t.after(() => store.delete());
  const initial = store.create("note");
  const first = await store.write(initial, "create", { text: "first" });
  await store.acknowledge(await store.batch(), [
    { operationId: first.operationId, status: "conflict", record: null },
  ]);
  const seen = {
    draftId: first.operationId,
    operationId: first.operationId,
    remoteVersion: 0,
    localVersion: 1,
  };
  await store.note("second", first.aggregateId);
  await assert.rejects(store.resolve(first.aggregateId, "remote", seen));
  assert.equal(await store.outbox.count(), 2);
  assert.equal((await store.read(first.aggregateId)).payload.text, "second");
});

test("R3: discarded and rebased drafts cannot overwrite delete or restore decisions", async (t) => {
  const store = fresh();
  t.after(() => store.delete());
  await store.applyPage(page(record(1, "base")), true);
  const remove = await store.note(null, id);
  const restoreEditor = await store.edit(id);
  await store.acknowledge(await store.batch(), [
    {
      operationId: remove.operationId,
      status: "conflict",
      record: record(2, "other"),
    },
  ]);
  await store.resolve(id, "local", {
    operationId: remove.operationId,
    draftId: remove.operationId,
    localVersion: 2,
    remoteVersion: 2,
  });
  const rebased = await store.edit(id);
  assert.notEqual(rebased.context.draftId, restoreEditor.context.draftId);
  await assert.rejects(
    store.write(restoreEditor.context, "restore", { text: "stale" }),
    /conservó/,
  );
  assert.equal((await store.read(id)).payload, null);
  await store.acknowledge(await store.batch(), [
    {
      operationId: rebased.context.draftId,
      status: "applied",
      record: record(3, null),
    },
  ]);
  const revived = await store.write(rebased.context, "restore", {
    text: "revived",
  });
  const old = await store.edit(id);
  await store.acknowledge(await store.batch(), [
    {
      operationId: revived.operationId,
      status: "conflict",
      record: record(4, "other restore"),
    },
  ]);
  await store.resolve(id, "remote", {
    operationId: revived.operationId,
    draftId: revived.operationId,
    localVersion: 4,
    remoteVersion: 4,
  });
  await assert.rejects(store.write(old.context, "delete", null), /conservó/);
  assert.equal((await store.read(id)).payload.text, "other restore");
  assert.equal(await store.outbox.count(), 0);
  assert.equal(await store.recovery.count(), 2);
});

test("R4: local reads and edits continue during a stalled access request and retry with the original UUID", async (t) => {
  const store = fresh();
  t.after(() => store.delete());
  const entered = Promise.withResolvers(),
    release = Promise.withResolvers();
  const pending = new Engine(
    store,
    async (path) => {
      assert.equal(path, "/workspaces/access");
      entered.resolve();
      await release.promise;
      throw new HttpError(504);
    },
    noop,
  ).run();
  await entered.promise;
  const op = await store.note("local");
  assert.equal((await store.read(op.aggregateId)).payload.text, "local");
  release.resolve();
  await assert.rejects(pending, (e) => e.status === 504);
  await new Engine(
    store,
    async (path, body) => {
      if (path.endsWith("access")) return store.account;
      if (!body) return page();
      assert.deepEqual(body.operations, [op]);
      return [
        {
          operationId: op.operationId,
          status: "applied",
          record: { ...record(1, "local"), aggregateId: op.aggregateId },
        },
      ];
    },
    noop,
  ).run();
  assert.equal(await store.outbox.count(), 0);
});

test("F8.1D a prepared batch cannot cross a new review or a replaced owner grant", async (t) => {
  const store = fresh();
  t.after(() => store.delete());
  const op = await store.note("held");
  const id = store.account.workspace.membershipId;
  const sent = [];
  const engine = new Engine(
    store,
    async (path, body) => {
      if (path.endsWith("access")) return store.account;
      if (body) {
        sent.push(body);
        throw Error("unapproved push");
      }
      return page();
    },
    noop,
  );
  const batch = store.batch.bind(store);
  for (const change of ["review", "rotation", "missing"]) {
    await store.meta.put(id, "owner");
    await store.meta.delete("review");
    const hook = t.mock.method(store, "batch", async () => {
      const prepared = await batch();
      assert.deepEqual(
        prepared.map((e) => e.op),
        [op],
      );
      if (change === "review") await store.meta.put(id, "review");
      else if (change === "rotation") await store.meta.put(uuid(), "owner");
      else await store.meta.delete("owner");
      return prepared;
    });
    if (change === "review") {
      await engine.run();
      assert.equal(await store.meta.get("review"), id);
    } else await assert.rejects(engine.run(), (e) => e.status === 401);
    assert.equal(hook.mock.callCount(), 1);
    hook.mock.restore();
    assert.deepEqual(sent, []);
    assert.deepEqual(
      (await store.outbox.toArray()).map((e) => e.op),
      [op],
    );
  }
});

test("F8.1D approval during access cannot reuse the response from before consent", async (t) => {
  const store = fresh();
  t.after(() => store.delete());
  const op = await store.note("approval");
  const id = store.account.workspace.membershipId;
  await store.meta.put(id, "review");
  const seen = await store.review();
  let reads = 0;
  const sent = [];
  const engine = new Engine(
    store,
    async (path, body) => {
      if (path.endsWith("access")) {
        if (++reads === 1) {
          await store.resume(seen);
          return store.account;
        }
        return {
          ...store.account,
          workspace: { ...store.account.workspace, membershipId: uuid() },
        };
      }
      if (body) {
        sent.push(body);
        throw Error("stale push");
      }
      return page();
    },
    noop,
  );
  await assert.rejects(engine.run(), (e) => e.status === 401);
  assert.equal(reads, 2);
  assert.deepEqual(sent, []);
  assert.deepEqual(
    (await store.outbox.toArray()).map((e) => e.op),
    [op],
  );
});
