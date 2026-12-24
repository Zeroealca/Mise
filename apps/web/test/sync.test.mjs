import { FixtureStore } from "../../../packages/validation/test/fixtures.mjs";
import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { Engine, valid, HttpError, storageMessage, backoff } from "@mise/sync";
const account = () => ({
  user: { id: crypto.randomUUID(), name: "Ana", email: "a@example.org" },
  workspace: {
    id: crypto.randomUUID(),
    name: "Casa",
    role: "OWNER",
    membershipId: crypto.randomUUID(),
    hasOtherMembers: false,
  },
  protocol: 3,
  grantExpiresAt: new Date(Date.now() + 600000).toISOString(),
  context: "test",
  expiresAt: new Date(Date.now() + 60000).toISOString(),
});
const page = { records: [], nextCursor: "start", hasMore: false };
test("atomic rollback, isolation, restart, overlay and resolution", async (t) => {
  const a = account();
  const db = new FixtureStore(a);
  const fail = t.mock.method(db.outbox, "add", async () => {
    throw new DOMException("quota", "QuotaExceededError");
  });
  await assert.rejects(db.note("fail"), (e) =>
    storageMessage(e).includes("espacio"),
  );
  assert.equal(await db.drafts.count(), 0);
  fail.mock.restore();
  const op = await db.note("mine");
  const updated = await db.note("new", op.aggregateId);
  db.close();
  const reopened = new FixtureStore(a);
  t.after(() => reopened.delete());
  assert.equal(await reopened.outbox.count(), 2);
  for (const other of [
    { ...a, user: account().user },
    { ...a, workspace: account().workspace },
  ]) {
    const isolated = new FixtureStore(other);
    assert.equal(await isolated.read(op.aggregateId), undefined);
    await isolated.delete();
  }
  const remote = {
    entity: "note",
    aggregateId: op.aggregateId,
    version: 3,
    payload: { text: "their" },
    deletedAt: null,
    updatedAt: new Date().toISOString(),
  };
  await reopened.applyPage({ ...page, records: [remote] }, true);
  assert.equal((await reopened.read(op.aggregateId)).payload.text, "new");
  await reopened.acknowledge(await reopened.batch(), [
    { operationId: op.operationId, status: "conflict", record: remote },
  ]);
  assert.equal((await reopened.batch()).length, 0);
  const seen = {
    operationId: op.operationId,
    draftId: updated.operationId,
    localVersion: 2,
    remoteVersion: 3,
  };
  await assert.rejects(
    reopened.resolve(op.aggregateId, "remote", { ...seen, localVersion: 1 }),
  );
  assert.equal(await reopened.outbox.count(), 2);
  await reopened.resolve(op.aggregateId, "local", seen);
  const [entry] = await reopened.batch();
  assert.equal(entry.op.baseVersion, 3);
  assert.notEqual(entry.op.operationId, op.operationId);
  await reopened.acknowledge(
    [entry],
    [{ operationId: entry.op.operationId, status: "rejected", record: null }],
  );
  assert.equal((await reopened.outbox.toArray())[0].state, "rejected");
  await reopened.resolve(op.aggregateId, "remote", {
    ...seen,
    operationId: entry.op.operationId,
    draftId: entry.op.operationId,
    localVersion: 4,
  });
  assert.equal((await reopened.read(op.aggregateId)).payload.text, "their");
});
test("revalidate first, preserve on bad receipts and revocation, coordinate two tabs and reset expired cursor", async (t) => {
  const a = account(),
    db = new FixtureStore(a),
    tab = new FixtureStore(a);
  t.after(async () => {
    tab.close();
    await db.delete();
  });
  const op = await db.note("pending");
  assert.equal(
    valid({
      ...a,
      protocol: 2,
      context: "test",
      expiresAt: new Date(0).toISOString(),
    }),
    false,
  );
  for (const error of [new HttpError(401), new TypeError("offline")]) {
    await assert.rejects(
      new Engine(
        db,
        async (path) => {
          assert.equal(path, "/workspaces/access");
          throw error;
        },
        async () => {},
      ).run(),
      error,
    );
  }
  let pushes = 0,
    resets = 0,
    working = 0;
  const send = async (path) => {
    if (path.includes("access")) return a;
    if (path.includes("bootstrap")) {
      resets++;
      return page;
    }
    if (path.includes("push")) {
      pushes++;
      if (pushes === 1)
        return [
          { operationId: op.operationId, status: "applied", record: null },
        ];
      return [
        {
          operationId: op.operationId,
          status: "applied",
          record: {
            entity: "note",
            aggregateId: op.aggregateId,
            version: 1,
            payload: op.payload,
            updatedAt: new Date().toISOString(),
            deletedAt: null,
          },
        },
      ];
    }
    if (resets === 1) throw new HttpError(410);
    return page;
  };
  const engine = (store) =>
    new Engine(
      store,
      async (path) => {
        assert.equal(working++, 0);
        try {
          await new Promise((r) => setTimeout(r, 3));
          return await send(path);
        } finally {
          working--;
        }
      },
      async () => {},
    );
  await assert.rejects(engine(db).run(), /Invalid version/);
  assert.equal(await db.outbox.count(), 1);
  await Promise.all([engine(db).run(), engine(tab).run()]);
  assert.equal(pushes, 2);
  assert.equal(resets, 2);
  assert.equal(await db.outbox.count(), 0);
  assert.ok(backoff(1) >= 1000 && backoff(12) <= 60000);
});

for (const state of [undefined, "conflict", "rejected"])
  test("Dexie upgrade retains chain, drafts and cursor " + state, async (t) => {
    const db = new FixtureStore(account());
    t.after(() => db.delete());
    const operationId = crypto.randomUUID(),
      aggregateId = crypto.randomUUID();
    await new Promise((resolve, reject) => {
      const open = indexedDB.open(db.name, 10); // Dexie maps schema version 1 to IDB version 10
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => {
        const legacy = open.result;
        legacy.createObjectStore("remote", { keyPath: "aggregateId" });
        legacy.createObjectStore("meta").put("checkpoint", "cursor");
        const payload = { text: "previous" };
        legacy
          .createObjectStore("drafts", { keyPath: "aggregateId" })
          .put({ aggregateId, version: 1, payload });
        const queue = legacy.createObjectStore("outbox", {
          keyPath: "seq",
          autoIncrement: true,
        });
        queue.createIndex("op.operationId", "op.operationId", { unique: true });
        queue.createIndex("op.aggregateId", "op.aggregateId");
        queue.add({
          state,
          op: {
            type: "put",
            payload,
            operationId,
            aggregateId,
            baseVersion: 0,
          },
        });
        queue.add({
          op: {
            type: "put",
            payload,
            operationId: crypto.randomUUID(),
            aggregateId,
            baseVersion: 1,
          },
        });
      };
      open.onsuccess = () => {
        open.result.close();
        resolve();
      };
    });
    assert.equal((await db.outbox.toArray())[0].op.operationId, operationId);
    assert.equal((await db.outbox.toArray())[0].state, "incompatible");
    assert.equal((await db.batch()).length, 0);
    assert.equal((await db.read(aggregateId)).payload.text, "previous");
    assert.equal(await db.meta.get("cursor"), "checkpoint");
    assert.equal((await db.outbox.toArray())[1].state, "waiting");
    await assert.rejects(db.resolve(aggregateId, "remote", { operationId }));
    await assert.rejects(
      db.recover(aggregateId, operationId, "note", "create", {}, 0),
    );
    assert.equal(await db.outbox.count(), 2);
    const replacement = await db.recover(
      aggregateId,
      operationId,
      "note",
      "create",
      { text: "reviewed" },
      0,
    );
    assert.notEqual(replacement.operationId, operationId);
    assert.equal((await db.batch())[0].op.payload.text, "reviewed");
    assert.equal((await db.recovery.toArray())[0].original.chain.length, 2);
  });

test("F8.3 idle intervals survive handoff, reset on activity and isolate a new membership", async (t) => {
  const { ShoppingPoll } =
    await import("../../../packages/sync/dist/shopping-poll.js");
  const a = account();
  a.workspace.hasOtherMembers = true;
  const db = new FixtureStore(a);
  t.after(() => db.delete());
  const coordinator = () => new ShoppingPoll(db, async () => {}, assert.fail);
  const delay = async (active = false, periodic = true) => {
    await coordinator().success(active, periodic);
    const [last, due] = (
      await db.meta.where(":id").startsWith("shopping-poll:").first()
    )
      .split(",")
      .map(Number);
    assert.equal(await coordinator().due(), false);
    return due - last;
  };
  const fast = (n) => assert.ok(n >= 20000 && n <= 30000);
  fast(await delay(false, false));
  fast(await delay());
  assert.equal(await delay(), 60000);
  assert.equal(await delay(), 60000);
  assert.equal(await delay(), 120000);
  fast(await delay(true));
  db.account.workspace.membershipId = crypto.randomUUID();
  assert.equal(await coordinator().due(), true);
});

test("F8.3.1 shared deadline gates queued turns and preserves offline work", async (t) => {
  const a = account();
  a.workspace.hasOtherMembers = true;
  a.expiresAt = a.grantExpiresAt;
  const db = new FixtureStore(a),
    peer = new FixtureStore(structuredClone(a));
  t.after(async () => {
    peer.close();
    await db.delete();
  });
  await db.meta.put("start", "cursor");
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const paths = [];
  let limited = true;
  const entered = Promise.withResolvers(),
    release = Promise.withResolvers();
  const engine = (store) =>
    new Engine(
      store,
      async (path, body) => {
        paths.push(path.split("?")[0]);
        if (path.endsWith("access")) return a;
        if (path.includes("pull")) {
          if (limited) {
            entered.resolve();
            await release.promise;
            throw new HttpError(429, 120000);
          }
          return page;
        }
        const [op] = body.operations;
        assert.equal(op.operationId, edit.operationId);
        return [
          {
            operationId: op.operationId,
            status: "applied",
            record: {
              entity: "note",
              aggregateId: op.aggregateId,
              version: 1,
              payload: op.payload,
              updatedAt: new Date().toISOString(),
              deletedAt: null,
            },
          },
        ];
      },
      async () => {},
    );
  const blocked = (e) => e.status === 429 && e.retryAfter === 120000;
  const initial = assert.rejects(engine(db).run(), blocked);
  await entered.promise;
  const queued = assert.rejects(engine(peer).run(), blocked);
  release.resolve();
  await Promise.all([initial, queued]);
  limited = false;
  const edit = await peer.note("retained");
  now += 119999;
  await assert.rejects(engine(db).run(), (e) => e.retryAfter === 1);
  assert.equal((await db.batch())[0].op.operationId, edit.operationId);
  assert.deepEqual(paths, ["/workspaces/access", "/sync/pull"]);
  now++;
  const { ShoppingPoll } =
    await import("../../../packages/sync/dist/shopping-poll.js");
  const tick = (store) =>
    engine(store).run(
      undefined,
      new ShoppingPoll(store, async () => {}, assert.fail),
      "poll",
    );
  await Promise.all([tick(db), tick(peer)]);
  assert.deepEqual(paths.slice(2), [
    "/workspaces/access",
    "/sync/push",
    "/sync/pull",
  ]);
  assert.equal(await peer.outbox.count(), 0);
  assert.equal((await peer.read(edit.aggregateId)).payload.text, "retained");
});

test("F8.3.1 shared jitter and exhaustion survive rotation of leaders but not membership", async (t) => {
  const { ShoppingPoll } =
    await import("../../../packages/sync/dist/shopping-poll.js");
  const a = account();
  a.workspace.hasOtherMembers = true;
  a.expiresAt = a.grantExpiresAt;
  const db = new FixtureStore(a),
    other = new FixtureStore(structuredClone(a));
  t.after(async () => {
    other.close();
    await db.delete();
  });
  let now = Date.now(),
    calls = 0;
  t.mock.method(Date, "now", () => now);
  const tick = (store, trigger = "poll") =>
    new Engine(
      store,
      async () => {
        calls++;
        throw new HttpError(503);
      },
      async () => {},
    ).run(
      undefined,
      new ShoppingPoll(store, async () => {}, assert.fail),
      trigger,
    );
  for (let n = 0; n <= 6; n++) {
    const leader = n % 2 ? db : other,
      follower = n % 2 ? other : db;
    let delay;
    await assert.rejects(tick(leader), (e) => {
      delay = e.retryAfter;
      const ceiling = Math.min(60000, 1000 * 2 ** n);
      return e.status === 503 && delay >= ceiling / 2 && delay <= ceiling;
    });
    now += delay - 1;
    await tick(follower);
    await assert.rejects(tick(follower, "ordinary"), (e) => e.retryAfter === 1);
    assert.equal(calls, n + 1);
    now++;
  }
  now += 120000;
  await Promise.all([tick(db), tick(other)]);
  await assert.rejects(tick(other, "startup"), (e) => e.status === 503);
  assert.equal(calls, 7);
  other.account.workspace.membershipId = crypto.randomUUID();
  await assert.rejects(tick(other), (e) => e.retryAfter <= 1000);
  await tick(db);
  assert.equal(calls, 8);
  await assert.rejects(tick(db, "ordinary"), (e) => e.retryAfter <= 1000);
  assert.equal(calls, 9);
});

for (const first of ["direct", "poll"]) {
  test(
    "F8.3.2: shared retry with " + first + " first, pending and fresh edits",
    async (t) => {
      const { ShoppingPoll } =
        await import("../../../packages/sync/dist/shopping-poll.js");
      const a = account();
      a.workspace.hasOtherMembers = true;
      a.expiresAt = a.grantExpiresAt;
      const db = new FixtureStore(a),
        peer = new FixtureStore(structuredClone(a));
      t.after(async () => {
        peer.close();
        await db.delete();
      });
      await db.meta.put("start", "cursor");
      let now = Date.now();
      t.mock.method(Date, "now", () => now);
      const paths = [];
      let limited, entered, release, edit;
      const send = async (path, body) => {
        paths.push(path.split("?")[0]);
        if (path.endsWith("access")) {
          if (!limited) {
            entered.resolve();
            await release.promise;
          }
          return a;
        }
        if (limited) throw new HttpError(429, 120000);
        if (!body) return page;
        assert.deepEqual(body.operations, [edit]);
        return [
          {
            operationId: edit.operationId,
            status: "applied",
            record: {
              entity: "note",
              aggregateId: edit.aggregateId,
              version: 1,
              payload: edit.payload,
              updatedAt: new Date().toISOString(),
              deletedAt: null,
            },
          },
        ];
      };
      const engine = (store) => new Engine(store, send, async () => {});
      const schedule = new ShoppingPoll(db, async () => {}, assert.fail);
      const poll = () => engine(db).run(undefined, schedule, "poll");
      const direct = () => engine(peer).run();
      const turn = ["/workspaces/access", "/sync/pull"];
      const withPush = ["/workspaces/access", "/sync/push", "/sync/pull"];
      for (const pending of [false, true]) {
        paths.length = 0;
        now += 31000;
        entered = Promise.withResolvers();
        release = Promise.withResolvers();
        limited = true;
        await assert.rejects(poll(), (e) => e.status === 429);
        limited = false;
        if (pending) edit = await peer.note("saved during the wait");
        now += 119999;
        await assert.rejects(direct(), (e) => e.retryAfter === 1);
        assert.deepEqual(paths, turn);
        now++;
        const winner = first === "direct" ? direct() : poll();
        await entered.promise;
        const follower = first === "direct" ? poll() : direct();
        try {
          for (let n = 0; n < 100; n++) {
            if (
              (await navigator.locks.query()).pending.some(
                (l) => l.name === db.name,
              )
            )
              break;
            await new Promise((resolve) => setImmediate(resolve));
          }
          assert.ok(
            (await navigator.locks.query()).pending.some(
              (l) => l.name === db.name,
            ),
          );
        } finally {
          release.resolve();
        }
        await Promise.all([winner, follower]);
        assert.deepEqual(paths, [...turn, ...(pending ? withPush : turn)]);
        assert.equal(await schedule.due(), false);
        assert.equal(await db.outbox.count(), 0);
        if (pending)
          assert.equal(
            (await db.read(edit.aggregateId)).payload.text,
            edit.payload.text,
          );
      }
      paths.length = 0;
      edit = await peer.note("pending");
      await direct();
      assert.deepEqual(paths, withPush);
      assert.equal(await db.outbox.count(), 0);
      assert.equal((await db.read(edit.aggregateId)).payload.text, "pending");
    },
  );
}
