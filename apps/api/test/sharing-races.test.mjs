import assert from "node:assert/strict";
import test from "node:test";
import { PrismaService } from "../dist/database/prisma.module.js";
import {
  fixture,
  options,
  issue,
  accept,
  scoped,
  leave,
  ingredient,
} from "./sharing-fixture.mjs";
const eq = assert.deepEqual;
const consume = "invites/accept";
async function race(t) {
  const f = await fixture(t);
  const blocker = new PrismaService();
  t.after(() => blocker.$disconnect());
  const a = await f.account(),
    b = await f.account(),
    c = await f.account();
  const join = (guest, inv) => f.post(guest, consume, accept(inv));
  const edges = () =>
    f.db.workspaceMember.findMany({
      where: {
        role: "MEMBER",
        userId: { in: [a.user.id, b.user.id, c.user.id] },
      },
    });
  const inviteRow = (inv) =>
    f.db.workspaceInvite.findUniqueOrThrow({ where: { id: inv.id } });
  // Start the next request only after the previous one is visibly queued in PostgreSQL.
  async function barrier(lock, requests, intervene = async () => {}) {
    const pending = [];
    await blocker.$transaction(async (tx) => {
      await lock(tx);
      for (const request of requests) {
        pending.push(request());
        const deadline = performance.now() + 3000;
        for (;;) {
          await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
          const [row] = await tx.$queryRaw`WITH RECURSIVE waiting(pid) AS (
 SELECT pg_backend_pid() UNION SELECT s.pid FROM pg_stat_activity s JOIN waiting w ON w.pid=ANY(pg_blocking_pids(s.pid)))
 SELECT count(*)::int-1 AS n FROM waiting`;
          if (row.n >= pending.length) break;
          assert(
            performance.now() < deadline,
            "missing PostgreSQL lock wait " + pending.length,
          );
        }
      }
      await intervene(tx);
    });
    return Promise.all(pending);
  }
  const together = (kitchen, ...requests) =>
    barrier(
      (tx) =>
        tx.$queryRaw`SELECT id FROM workspaces WHERE id=${kitchen.workspace.id}::uuid FOR UPDATE`,
      requests,
    );
  return { ...f, a, b, c, edges, join, inviteRow, together, barrier };
}

for (const scenario of [
  "same code",
  "two destinations",
  "crossed",
  "chain",
  "revoke",
  "own issuance",
]) {
  test("F8.2A lock race " + scenario, options, async (t) => {
    const { a, b, c, invite, edges, join, post, together, inviteRow, db } =
      await race(t);
    const x = await invite(a),
      y = await invite(b),
      z = await invite(c);
    const second = {
      "same code": () => join(c, x),
      "two destinations": () => join(b, z),
      crossed: () => join(a, y),
      chain: () => join(c, y),
      revoke: () => post(a, "invites/revoke", { inviteId: x.id }),
      "own issuance": () => post(b, "invites", issue()),
    }[scenario];
    const results = await together(
      ["same code", "revoke"].includes(scenario) ? a : b,
      () => join(b, x),
      second,
    );
    assert(results.every((r) => [200, 403, 404, 409].includes(r.status)));
    const rows = await edges();
    assert(rows.length <= 1);
    if (scenario !== "own issuance")
      eq(results.filter((r) => r.status === 200).length, 1);
    if (scenario === "revoke") {
      const r = await inviteRow(x);
      eq(Boolean(r.usedAt), !r.revokedAt);
      eq(rows.length, Number(!!r.usedAt));
    } else eq(rows.length, 1);
    for (const row of rows) {
      const kitchen = [a, b, c].find((k) => k.user.id === row.userId);
      eq(
        await db.workspaceInvite.count({
          where: {
            workspaceId: kitchen.workspace.id,
            usedAt: null,
            revokedAt: null,
          },
        }),
        0,
      );
      const used = await db.workspaceInvite.findMany({
        where: { acceptedMembershipId: row.membershipId },
      });
      eq(used.length, 1);
      eq(used[0].usedBy, row.userId);
      eq(used[0].workspaceId, row.workspaceId);
    }
  });
}

test(
  "F8.2A expiry at locked consumption rolls back own revocation, insertion and rotation",
  options,
  async (t) => {
    const { a, b, invite, join, barrier, access, inviteRow, edges } =
      await race(t);
    const x = await invite(a),
      own = await invite(b);
    const [r] = await barrier(
      (tx) =>
        tx.$queryRaw`SELECT id FROM workspace_invites WHERE id=${x.id}::uuid FOR UPDATE`,
      [() => join(b, x)],
      (tx) =>
        tx.$executeRaw`UPDATE workspace_invites SET "createdAt"="createdAt"-interval '25 hours',"expiresAt"="expiresAt"-interval '25 hours' WHERE id=${x.id}::uuid`,
    );
    eq(r.status, 404);
    eq(await edges(), []);
    eq(scoped(await access(b)), scoped(b));
    eq((await inviteRow(own)).revokedAt, null);
    eq((await inviteRow(x)).usedAt, null);
  },
);

test(
  "F8.2A expel vs leave and old expulsion vs readmission",
  options,
  async (t) => {
    const { a, b, invite, join, post, together, access, edges } = await race(t);
    eq((await join(b, await invite(a))).status, 200);
    const m = await access(b);
    const expel = () =>
      post(a, "remove", { targetMembershipId: m.workspace.membershipId });
    const results = await together(a, expel, () => post(m, "leave", leave));
    eq(results.filter((r) => r.status === 200).length, 1);
    eq(await edges(), []);
    const home = await access(m),
      next = await invite(a);
    const [accepted, old] = await together(a, () => join(home, next), expel);
    eq(accepted.status, 200);
    eq(old.status, 404);
    const rows = await edges();
    eq(rows.length, 1);
    assert.notEqual(rows[0].membershipId, m.workspace.membershipId);
  },
);

for (const phase of ["join", "leave", "expel"]) {
  test("F8.2A concurrent push and " + phase, options, async (t) => {
    const { a, b, invite, join, post, together, access, push, db } =
      await race(t);
    const x = await invite(a);
    if (phase !== "join") eq((await join(b, x)).status, 200);
    const actor = await access(b),
      op = ingredient("Sal");
    const transition =
      phase === "join"
        ? () => join(b, x)
        : phase === "leave"
          ? () => post(actor, "leave", leave)
          : () =>
              post(a, "remove", {
                targetMembershipId: actor.workspace.membershipId,
              });
    const [result, write] = await together(actor, transition, () =>
      push(actor, op),
    );
    eq(result.status, 200);
    assert([200, 409].includes(write.status), "push status " + write.status);
    eq((await push(actor, op)).status, 409);
    const count = Number(write.status === 200);
    eq(
      await db.syncReceipt.count({ where: { operationId: op.operationId } }),
      count,
    );
    eq(
      await db.syncEvent.count({
        where: { aggregateId: op.aggregateId, workspaceId: actor.workspace.id },
      }),
      count,
    );
    eq(await db.ingredient.count({ where: { id: op.aggregateId } }), count);
  });
}
test(
  "F8.2A session revoked while waiting on original prevents acceptance",
  options,
  async (t) => {
    const { a, b, invite, barrier, join, inviteRow, edges } = await race(t);
    const inv = await invite(a);
    const [r] = await barrier(
      (tx) =>
        tx.$queryRaw`SELECT id FROM workspaces WHERE id=${b.workspace.id}::uuid FOR UPDATE`,
      [() => join(b, inv)],
      (tx) => tx.session.deleteMany({ where: { userId: b.user.id } }),
    );
    eq(r.status, 401);
    eq(await edges(), []);
    eq((await inviteRow(inv)).usedAt, null);
  },
);
test(
  "F8.2A lost acceptance response only reconciles for the exact live grant",
  options,
  async (t) => {
    const { a, b, join, invite, access, post, edges, inviteRow } =
      await race(t);
    const inv = await invite(a);
    // Discard the first result, then repeat with old scope and rediscover.
    await join(b, inv);
    eq((await join(b, inv)).status, 409);
    const m = await access(b);
    eq((await join(m, inv)).status, 200);
    eq((await edges()).length, 1);
    eq((await post(m, "leave", leave)).status, 200);
    const home = await access(m);
    eq((await join(home, inv)).status, 404);
    eq((await edges()).length, 0);
    eq((await inviteRow(inv)).acceptedMembershipId, m.workspace.membershipId);
  },
);
