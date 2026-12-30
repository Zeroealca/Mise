// Only run on a freshly migrated disposable local mise_test database.
import "./setup.mjs";
import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import test from "node:test";
import { PrismaService } from "../dist/database/prisma.module.js";
import { charge } from "../dist/workspaces/limits.js";
import { FixtureSync } from "./scoped-sync.mjs";

test("F6.6 expired buckets, shared IP and history cost", async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL);
  const db = new PrismaService();
  t.after(() => db.$disconnect());
  assert.equal(
    await db.workspaceLimit.count(),
    0,
    "use an empty test database",
  );
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("hex");
  const user = randomUUID();
  const request = (id, ip) => ({
    identity: { id },
    headers: { "x-mise-ip": ip },
  });
  const ip = "192.0.2.1";
  await charge(db, request(user, ip), "code");
  await db.$executeRaw`UPDATE workspace_limits SET "expiresAt"=now()-interval '1 second',attempts=ARRAY[now()-interval '61 seconds']`;
  await db.$executeRaw`INSERT INTO workspace_limits(key,"expiresAt") SELECT md5(i::text), now()+interval '1 hour' FROM generate_series(1,50000) i`;
  await db.$executeRaw`ANALYZE workspace_limits`;
  const stats = async (query) => {
    const result = await query;
    const plan = result[0]["QUERY PLAN"][0];
    return {
      ms: plan["Execution Time"],
      hits: plan.Plan["Shared Hit Blocks"],
      rows: plan.Plan["Actual Rows"],
    };
  };
  const before = await stats(
    db.$queryRaw`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT key FROM workspace_limits WHERE "expiresAt"<=clock_timestamp() ORDER BY key LIMIT 32 FOR UPDATE SKIP LOCKED`,
  );
  const after = await stats(
    db.$queryRaw`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT key FROM workspace_limits WHERE "expiresAt"<=statement_timestamp() ORDER BY "expiresAt" LIMIT 32 FOR UPDATE SKIP LOCKED`,
  );
  assert.equal(before.rows, 2);
  assert.equal(after.rows, 2);
  console.log({ before, after });
  const burst = async (ids, ip) => {
    const results = await Promise.allSettled(
      ids.map((id) => charge(db, request(id, ip), "code")),
    );
    for (const r of results)
      if (r.status === "rejected") assert.equal(r.reason.status, 429);
    return results.filter((r) => r.status === "fulfilled").length;
  };
  assert.equal(await burst(Array(10).fill(user), ip), 5);
  assert.equal(
    await burst(
      Array.from({ length: 30 }, () => randomUUID()),
      ip,
    ),
    25,
  );
  assert.equal(await burst([randomUUID()], ip), 0);
  assert.equal(await burst([randomUUID()], "192.0.2.2"), 1);
  assert.equal(await burst([user], "192.0.2.3"), 0);
  const actor = await db.user.create({
    data: { email: user + "@example.org", name: "Test" },
  });
  const { id } = await db.workspace.findUniqueOrThrow({
    where: { personalOwnerId: actor.id },
  });
  const sync = new FixtureSync(db);
  const initial = await sync.read(actor.id, id);
  for (const revision of [1, 10]) {
    const start = revision === 1 ? 1 : 1001,
      end = revision * 1000;
    await db.$executeRaw`INSERT INTO sync_events ("workspaceId",cursor,"aggregateId",version,payload)
 SELECT ${id}::uuid,i,('00000000-0000-4000-8000-'||lpad(((i-1)%1000)::text,12,'0'))::uuid,1+(i-1)/1000,jsonb_build_object('entity','ingredient','value',jsonb_build_object('name','Item '||((i-1)%1000),'normalizedName','item '||((i-1)%1000))) FROM generate_series(${start}::int,${end}::int) i`;
    await db.workspace.update({
      where: { id },
      data: { syncCursor: BigInt(end) },
    });
    const sample = async (label, read) => {
      const times = [];
      let data;
      for (let i = 0; i < 7; i++) {
        const start = performance.now();
        data = await read();
        times.push(performance.now() - start);
      }
      const bytes = Buffer.from(JSON.stringify(data));
      console.log({
        label,
        end,
        median: times.sort((a, b) => a - b)[3].toFixed(2),
        bytes: bytes.length,
        gzip: gzipSync(bytes).length,
      });
      return data;
    };
    const bootstrap = await sample("bootstrap", () => sync.read(actor.id, id));
    assert.equal(bootstrap.records.length, 1000);
    const empty = await sample("idle", () =>
      sync.read(actor.id, id, { limit: 50, cursor: bootstrap.nextCursor }),
    );
    assert.equal(empty.records.length, 0);
    const first = await sample("pull", () =>
      sync.read(actor.id, id, { limit: 50, cursor: initial.nextCursor }),
    );
    assert.equal(first.records.length, 50);
    assert.ok(first.hasMore);
  }
});
