import {
  FixtureStore,
  fixtures,
} from "../../../packages/validation/test/fixtures.mjs";
// Run only against a disposable, migrated mise_test. Creates synthetic records.
import "./setup.mjs";
import "reflect-metadata";
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { PrismaService } from "../dist/database/prisma.module.js";
import { FixtureSync } from "./scoped-sync.mjs";
import { Engine } from "../../../packages/sync/dist/index.js";
import { sharedPushSchema } from "@mise/validation";
import test from "node:test";
test(
  "F2 audit: stale writes, atomicity, cursor precision and replay",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const db = new PrismaService(),
      sync = new FixtureSync(db);
    sync.registry = fixtures;
    const uuid = () => crypto.randomUUID();
    const op = (text, id = uuid(), baseVersion = 0) => ({
      aggregateId: id,
      operationId: uuid(),
      baseVersion,
      entity: "note",
      format: 1,
      type: text === null ? "delete" : baseVersion ? "update" : "create",
      payload: text === null ? null : { text },
    });
    async function create() {
      const { id, email, name } = await db.user.create({
        data: { email: uuid() + "@example.org", name: "Audit" },
      });
      const workspace = await db.workspace.findUniqueOrThrow({
        where: { personalOwnerId: id },
      });
      return {
        user: { id, email, name },
        workspace: {
          id: workspace.id,
          name: workspace.name,
          role: "OWNER",
          membershipId: (await sync.owner(workspace.id)).membershipId,
          hasOtherMembers: false,
        },
        protocol: 3,
        grantExpiresAt: new Date(Date.now() + 600000).toISOString(),
        context: "test",
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      };
    }
    try {
      const a = await create(),
        b = await create(),
        u = a.user.id,
        w = a.workspace.id;
      const push = (ops) =>
        sync.push(
          u,
          w,
          sharedPushSchema.parse({
            workspaceId: w,
            membershipId: a.workspace.membershipId,
            operations: ops,
          }).operations,
        );
      const read = () => sync.read(u, w);
      const page = (cursor, limit = 3) => sync.read(u, w, { cursor, limit });
      const store = new FixtureStore(a);
      const engine = new Engine(
        store,
        async (path, body) => {
          if (path.includes("access")) return a;
          if (path.includes("bootstrap")) return read();
          if (body) return push(body.operations);
          return page(
            new URL(path, "http://localhost").searchParams.get("cursor"),
          );
        },
        async () => {},
      );
      {
        const ctx = store.create("sample"),
          id = ctx.aggregateId;
        const original = {
          name: "sample",
          categories: ["breakfast"],
          portions: 2,
          ingredients: [
            { id: uuid(), qty: 1 },
            { id: uuid(), qty: 2 },
          ],
          steps: ["1", "2", "3"],
        };
        await assert.rejects(
          store.write(ctx, "create", { ...original, portions: 0 }),
        );
        const createOp = await store.write(ctx, "create", original);
        store.close({ disableAutoOpen: false });
        await store.open();
        assert.deepEqual((await store.read(id)).payload, original);
        const abort = new AbortController(),
          committed = Promise.withResolvers(),
          resume = Promise.withResolvers();
        const flight = new Engine(
          store,
          async (path, body) => {
            if (path.includes("access")) return a;
            if (!body) return read();
            const result = await push(body.operations);
            committed.resolve();
            await resume.promise;
            return result;
          },
          async () => {},
        ).run(abort.signal);
        await committed.promise;
        abort.abort();
        await assert.rejects(flight);
        resume.resolve();
        assert.equal(
          (await store.batch())[0].op.operationId,
          createOp.operationId,
        );
        await engine.run();
        assert.equal(
          await db.syncEvent.count({ where: { workspaceId: w } }),
          1,
        );
        assert.equal(await store.outbox.count(), 0);
        await assert.rejects(sync.read(b.user.id, w), (e) => e.status === 409);
        await assert.rejects(
          sync.push(b.user.id, w, [createOp]),
          (e) => e.status === 409,
        );
        console.log("recipe offline, commit+abort+replay, isolation OK");
        const edits = {
          ...original,
          steps: ["3", "1"],
          ingredients: [{ ...original.ingredients[1], qty: 7 }],
        };
        const v1 = (await store.edit(id)).context;
        const local = await store.write(v1, "update", edits);
        const other = {
          ...local,
          operationId: uuid(),
          payload: { ...original, name: "other" },
        };
        const stale = await store.edit(id);
        assert.equal((await push([other]))[0].status, "applied");
        await engine.run();
        assert.equal((await store.outbox.toArray())[0].state, "conflict");
        await store.resolve(id, "remote", {
          operationId: local.operationId,
          draftId: local.operationId,
          localVersion: 2,
          remoteVersion: 2,
        });
        assert.equal((await store.read(id)).payload.name, "other");
        await assert.rejects(
          store.write(stale.context, "update", {
            ...stale.payload,
            portions: 4,
          }),
          { name: "Error", message: /conservó/ },
        );
        await engine.run();
        const now = (await read()).records[0];
        console.log(
          "after stale save",
          now.version,
          now.payload.name,
          now.payload.steps,
          now.payload.ingredients.length,
          "queue",
          await store.outbox.count(),
        );
        assert.deepEqual(now.payload, other.payload);
        assert.equal(now.version, 2);
        assert.equal(await store.outbox.count(), 0);
        assert.deepEqual((await store.recovery.toArray())[0].payload, {
          ...edits,
          portions: 4,
        });
      }
      const first = await store.note("initial");
      await store.note("edited", first.aggregateId);
      await store.note(null, first.aggregateId);
      await engine.run();
      assert.equal((await store.read(first.aggregateId)).version, 3);
      assert.equal((await store.read(first.aggregateId)).payload, null);
      assert.equal(await store.outbox.count(), 0);
      console.log("offline create/update/delete => tombstone v3");
      const item = op("original");
      await push([item]);
      await engine.run();
      const { context: seen } = await store.edit(item.aggregateId);
      await push([op(null, item.aggregateId, 1)]);
      await engine.run();
      const late = await store.write(seen, "update", { text: "stale editor" });
      await engine.run();
      const result = (await read()).records.find(
        (r) => r.aggregateId === item.aggregateId,
      );
      console.log(
        "read v",
        seen.baseVersion,
        "deleted v2; late write base",
        late.baseVersion,
        "remote version",
        result.version,
        "deleted?",
        !!result.deletedAt,
        "queue",
        await store.outbox.count(),
      );
      assert.ok(result.deletedAt);
      assert.equal(late.baseVersion, 1);
      assert.equal(
        (await store.read(item.aggregateId)).payload.text,
        "stale editor",
      );
      const replay = await Promise.all(
        Array.from({ length: 8 }, () => push([late])),
      );
      assert.ok(
        replay.every(
          (r) => r[0].status === "conflict" && r[0].record.version === 2,
        ),
      );
      assert.equal(
        await db.syncEvent.count({
          where: { workspaceId: w, aggregateId: item.aggregateId },
        }),
        2,
      );
      const change = op("no implicit restore", item.aggregateId, 2);
      assert.equal((await push([change]))[0].status, "conflict");
      const revision = {
        draftId: late.operationId,
        operationId: late.operationId,
        localVersion: 2,
        remoteVersion: 2,
      };
      await assert.rejects(store.resolve(item.aggregateId, "local", revision));
      await store.resolve(item.aggregateId, "restore", revision);
      await engine.run();
      assert.equal((await store.read(item.aggregateId)).version, 3);
      assert.equal(await store.outbox.count(), 0);
      const form = await store.edit(item.aggregateId);
      await push([op("remote", item.aggregateId, 3)]);
      await engine.run();
      const stale = await store.write(form.context, "update", { text: "mine" });
      await engine.run();
      assert.equal((await store.batch()).length, 0);
      await store.resolve(item.aggregateId, "local", {
        draftId: stale.operationId,
        operationId: stale.operationId,
        localVersion: 4,
        remoteVersion: 4,
      });
      await push([op("remote again", item.aggregateId, 4)]);
      await engine.run();
      assert.equal((await store.outbox.toArray())[0].state, "conflict");
      assert.equal((await store.read(item.aggregateId)).payload.text, "mine");
      const mixed = await push([
        op("stale", item.aggregateId, 1),
        op("independent"),
        op(null),
      ]);
      console.log(
        "mixed",
        mixed.map((r) => r.status),
      );
      const start = await read();
      const writes = Array.from({ length: 24 }, (_, i) => op(String(i)));
      await Promise.all(writes.map((o) => push([o])));
      let cursor = start.nextCursor;
      const ids = [];
      for (;;) {
        const p = await page(cursor);
        ids.push(...p.records.map((r) => r.aggregateId));
        cursor = p.nextCursor;
        if (!p.hasMore) break;
      }
      assert.deepEqual(ids.sort(), writes.map((o) => o.aggregateId).sort());
      console.log("24 parallel writes, 8 pages, no holes");
      const foreign = (await sync.read(b.user.id, b.workspace.id)).nextCursor;
      for (const c of [
        foreign,
        Buffer.from(w + ":9999999").toString("base64url"),
        "invalid",
      ])
        await assert.rejects(page(c), (e) => e.status === 410);
      await assert.rejects(
        sync.push(b.user.id, w, [item]),
        (e) => e.status === 409,
      );
      const big = 9007199254740993n;
      await db.workspace.update({
        where: { id: b.workspace.id },
        data: { syncCursor: big },
      });
      const snap = await sync.read(b.user.id, b.workspace.id);
      await sync.push(b.user.id, b.workspace.id, [op("big")]);
      const after = await sync.read(b.user.id, b.workspace.id, {
        cursor: snap.nextCursor,
        limit: 1,
      });
      assert.ok(
        Buffer.from(after.nextCursor, "base64url")
          .toString()
          .endsWith(":" + String(big + 1n)),
      );
      console.log("cursor foreign/future/invalid 410, bigint exact >2^53");
      assert.deepEqual(
        mixed.map((r) => r.status),
        ["conflict", "applied", "rejected"],
      );
      const good = op("ok"),
        bad = { ...op("bad"), payload: { text: "\ud800" } };
      const pair = { ...op(""), entity: "pair", payload: { values: [1, 2] } };
      const wrong = { ...op("wrong"), payload: [1, 2] },
        answers = await push([good, bad, pair, wrong]);
      assert.deepEqual(
        answers.map((r) => r.status),
        ["applied", "rejected", "applied", "rejected"],
      );
      assert.equal(answers[1].reason, "invalid-data");
      assert.deepEqual(await push([good, bad, pair, wrong]), answers);
      assert.equal(
        (await push([{ ...bad, payload: { text: "changed" } }]))[0].reason,
        "id-reused",
      );
      const before = await read(),
        receipts = await db.syncReceipt.count({ where: { workspaceId: w } });
      const original = sync.apply.bind(sync);
      let done = 0;
      sync.apply = async (...args) => {
        const r = await original(...args);
        if (++done === 2) throw Error("interrupted");
        return r;
      };
      await assert.rejects(push([op("ok"), op("interrupted")]), /interrupted/);
      assert.deepEqual(await read(), before);
      assert.equal(
        await db.syncReceipt.count({ where: { workspaceId: w } }),
        receipts,
      );
      await store.delete();
    } finally {
      await db.$disconnect();
    }
  },
);
