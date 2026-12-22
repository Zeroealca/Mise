import "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { PrismaService } from "../dist/database/prisma.module.js";
import { FixtureSync } from "./scoped-sync.mjs";

test(
  "F8 admission, history, receipts and PostgreSQL revocation barriers",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const db = new PrismaService(),
      other = new PrismaService();
    t.after(() => Promise.all([db.$disconnect(), other.$disconnect()]));
    const sync = new FixtureSync(db);
    const account = () =>
      db.user.create({
        data: { name: "Test", email: uuid() + "@example.org" },
        include: { memberships: true },
      });
    const a = await account(),
      b = await account(),
      c = await account();
    for (const user of [a, b, c]) {
      assert.equal(user.memberships.length, 1);
      assert.equal(user.memberships[0].role, "OWNER");
      assert.match(user.memberships[0].membershipId, /^[a-f0-9-]{36}$/);
    }
    const w = a.memberships[0].workspaceId,
      u = b.id;
    const join = (userId = u, workspaceId = w) =>
      db.workspaceMember.create({
        data: { userId, workspaceId, role: "MEMBER" },
      });
    const where = { workspaceId_userId: { workspaceId: w, userId: u } };
    const op = (name) => ({
      operationId: uuid(),
      aggregateId: uuid(),
      entity: "ingredient",
      format: 1,
      type: "create",
      baseVersion: 0,
      payload: { name, normalizedName: name },
    });
    const gone = op("sal"),
      live = op("agua");
    const initial = await sync.read(a.id, w);
    const saved = await sync.push(a.id, w, [gone, live]);
    await sync.push(a.id, w, [
      {
        ...gone,
        type: "delete",
        baseVersion: 1,
        operationId: uuid(),
        payload: null,
      },
    ]);
    const grant = await join();
    assert.equal(grant.minCursor, 3n);
    await join(c.id);
    await assert.rejects(join(a.id, b.memberships[0].workspaceId));
    await assert.rejects(join(u, c.memberships[0].workspaceId));
    await assert.rejects(join(a.id));
    const scope = { membershipId: grant.membershipId };
    const read = (page) => sync.read(u, w, page, scope);
    const page = (cursor) => ({ cursor, limit: 10 });
    await assert.rejects(read(page(initial.nextCursor)), { status: 410 });
    const snapshot = await read();
    assert.deepEqual(snapshot.records, [saved[1].record]);
    const item = op("pan");
    const push = () => sync.push(u, w, [item], scope);
    const receipt = await push();
    assert.equal(receipt[0].status, "applied");
    assert.deepEqual(await push(), receipt);
    assert.deepEqual((await read(page(snapshot.nextCursor))).records, [
      receipt[0].record,
    ]);
    assert.deepEqual(await sync.push(a.id, w, [live]), [saved[1]]);
    assert.equal((await sync.push(a.id, w, [item]))[0].record, null);
    // Keep DELETE uncommitted until a different backend is waiting for our lock.
    async function race(start, mutate, status) {
      let pending;
      await other.$transaction(async (tx) => {
        await mutate(tx);
        pending = assert.rejects(start(), { status });
        const deadline = performance.now() + 3000;
        for (;;) {
          const [row] =
            await tx.$queryRaw`SELECT EXISTS(SELECT FROM pg_stat_activity WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid))) AS blocked`;
          if (row.blocked) break;
          assert.ok(
            performance.now() < deadline,
            "missing PostgreSQL lock barrier",
          );
        }
      });
      await pending;
    }
    for (const [name, start] of [
      ["push replay", push],
      ["new push", () => sync.push(u, w, [op("café")], scope)],
      ["pull", () => read(page(snapshot.nextCursor))],
      ["bootstrap", () => read()],
    ]) {
      await t.test(name, async () => {
        await race(start, (tx) => tx.workspaceMember.delete({ where }), 409);
        const next = await join();
        assert.notEqual(next.membershipId, scope.membershipId);
        await assert.rejects(push(), { status: 409 });
        scope.membershipId = next.membershipId;
        assert.deepEqual(await push(), [
          {
            operationId: item.operationId,
            status: "rejected",
            reason: "id-reused",
            record: null,
          },
        ]);
        await assert.rejects(read(page(snapshot.nextCursor)), { status: 410 });
      });
    }
    const expiresAt = new Date(Date.now() + 60000);
    const session = await db.session.create({
      data: { token: uuid(), userId: u, expiresAt },
    });
    await race(
      () =>
        sync.push(u, w, [op("té")], {
          ...scope,
          session: {
            sessionId: session.id,
            expiresAt: expiresAt.toISOString(),
          },
        }),
      (tx) => tx.session.delete({ where: { id: session.id } }),
      401,
    );
    assert.equal(await db.syncEvent.count({ where: { workspaceId: w } }), 4);
  },
);
