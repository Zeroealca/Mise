import { FixtureStore } from "../../../packages/validation/test/fixtures.mjs";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { Engine, HttpError } from "../../../packages/sync/dist/index.js";

export async function verifySync(t, { read, request, first, second, db }) {
  const {
    cookie,
    workspace: { id: workspaceId },
  } = first;
  const membershipId = first.workspace.membershipId;
  const query = workspaceId + "&membershipId=" + membershipId;
  const start = "/sync/bootstrap?workspaceId=" + query;
  const pull = (cursor) =>
    "/sync/pull?workspaceId=" + query + "&limit=1&cursor=" + cursor;
  const push = (operations) =>
    request("/sync/push", cookie, { workspaceId, membershipId, operations });
  const account = await (
    await request("/workspaces/access", cookie, undefined, undefined, "3")
  ).json();
  assert.ok(!("token" in account));
  const op = {
    aggregateId: crypto.randomUUID(),
    operationId: crypto.randomUUID(),
    baseVersion: 0,
    format: 1,
    entity: "note",
    type: "create",
    payload: { text: "Uno" },
  };
  await t.test(
    "sync validates membership, origin, shape, session and batch bounds",
    async () => {
      assert.equal((await request(start)).status, 401);
      assert.equal((await request(start, second.cookie)).status, 409);
      assert.equal(
        (
          await request("/sync/push", second.cookie, {
            workspaceId,
            membershipId,
            operations: [op],
          })
        ).status,
        409,
      );
      assert.equal(
        (await request("/sync/push", cookie, {}, "https://example.invalid"))
          .status,
        403,
      );
      assert.equal((await push([{ ...op, userId: first.me.id }])).status, 400);
      assert.equal((await push(Array(21).fill(op))).status, 400);
      assert.equal(
        (await push([{ ...op, payload: { text: "x".repeat(67000) } }])).status,
        413,
      );
      assert.equal(
        (await request(pull("invalid") + "&limit=101", cookie)).status,
        400,
      );
      assert.equal((await request(pull("invalid"), cookie)).status, 410);
      assert.ok((await read("/docs-json")).paths["/api/sync/push"]);
    },
  );
  await t.test(
    "snapshot, concurrent commits, cursor pages, conflicts, tombstone and receipts",
    async () => {
      const before = await read(start, cookie);
      assert.deepEqual(before.records, []);
      const race = await Promise.all(
        [op, { ...op, operationId: crypto.randomUUID() }].map(
          async (o) => (await (await push([o])).json())[0],
        ),
      );
      assert.deepEqual(race.map((r) => r.status).sort(), [
        "applied",
        "conflict",
      ]);
      assert.deepEqual((await (await push([op])).json())[0], race[0]);
      assert.equal(
        (
          await (await push([{ ...op, payload: { text: "changed" } }])).json()
        )[0].status,
        "rejected",
      );
      const snap = await read(start, cookie);
      assert.equal(snap.records[0].version, 1);
      const del = {
        ...op,
        type: "delete",
        payload: null,
        operationId: crypto.randomUUID(),
        baseVersion: 1,
      };
      const [deleted] = await (await push([del])).json();
      assert.ok(deleted.record.deletedAt);
      const firstPage = await read(pull(before.nextCursor), cookie);
      assert.equal(firstPage.hasMore, true);
      assert.equal(firstPage.nextCursor, snap.nextCursor);
      const last = await read(pull(firstPage.nextCursor), cookie);
      assert.deepEqual(last.records, [deleted.record]);
      assert.equal(last.hasMore, false);
      assert.deepEqual(await read(start, cookie), last);
      assert.equal(await db.syncEvent.count({ where: { workspaceId } }), 2);
      assert.equal(await db.syncReceipt.count({ where: { workspaceId } }), 4);
    },
  );
  await t.test(
    "real engine retries lost HTTP reply after restart and reconciles a second device",
    async () => {
      let lose = true;
      const send = async (path, body) => {
        const r = await request(path, cookie, body, undefined, "3");
        if (!r.ok) throw new HttpError(r.status);
        if (body && lose) {
          lose = false;
          throw new TypeError("offline");
        }
        return r.json();
      };
      const store = new FixtureStore(account);
      const engine = new Engine(store, send, async () => {});
      const local = await store.note("Original");
      await assert.rejects(engine.run(), /offline/);
      store.close();
      const reopened = new FixtureStore(account);
      t.after(() => reopened.delete());
      assert.equal(await reopened.outbox.count(), 1);
      const retry = new Engine(reopened, send, async () => {});
      await retry.run();
      assert.equal(await reopened.outbox.count(), 0);
      assert.equal(
        await db.syncEvent.count({
          where: { workspaceId, aggregateId: local.aggregateId },
        }),
        1,
      );
      await reopened.note("Local", local.aggregateId);
      await push([
        {
          ...local,
          operationId: crypto.randomUUID(),
          type: "update",
          baseVersion: 1,
          payload: { text: "Other" },
        },
      ]);
      await retry.run();
      assert.equal(
        (await reopened.read(local.aggregateId)).payload.text,
        "Local",
      );
      assert.equal(
        (await reopened.remote.get(local.aggregateId)).payload.text,
        "Other",
      );
      assert.equal((await reopened.outbox.toArray())[0].state, "conflict");
    },
  );

  await t.test(
    "every racing snapshot plus its tail reconstructs exactly the committed records",
    async () => {
      const writes = Array.from({ length: 5 }, () => ({
        ...op,
        aggregateId: crypto.randomUUID(),
        operationId: crypto.randomUUID(),
      }));
      const [snap, ...responses] = await Promise.all([
        read(start, cookie),
        ...writes.map((o) => push([o])),
      ]);
      assert.ok(responses.every((r) => r.ok));
      const tail = await read(
        "/sync/pull?workspaceId=" + query + "&cursor=" + snap.nextCursor,
        cookie,
      );
      const ids = [...snap.records, ...tail.records].map((r) => r.aggregateId);
      for (const o of writes)
        assert.equal(ids.filter((id) => id === o.aggregateId).length, 1);
      assert.equal(tail.nextCursor, (await read(start, cookie)).nextCursor);
    },
  );
}
