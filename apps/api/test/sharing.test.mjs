import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inviteCodeSchema } from "@mise/validation/sharing";
import { generateCode } from "../dist/workspaces/invite-code.js";
import {
  fixture,
  accept,
  issue,
  leave,
  scoped,
  options,
  menu,
  ingredient,
  change,
} from "./sharing-fixture.mjs";
const eq = assert.deepEqual;
const status = async (p, s) => assert.equal((await p).status, s);
const preview = "invites/preview",
  consume = "invites/accept",
  revoke = "invites/revoke";
test("F8.2A canonical unpadded Base32 preserves all 128 random bits", () => {
  const codes = new Set();
  for (let i = 0; i < 256; i++) {
    const code = generateCode();
    assert(inviteCodeSchema.safeParse(code).success);
    const bits = [...code]
      .map((ch) =>
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
          .indexOf(ch)
          .toString(2)
          .padStart(5, "0"),
      )
      .join("");
    eq(bits.length, 130);
    eq(bits.slice(-2), "00");
    codes.add(bits.slice(0, 128));
    for (const invalid of [
      code + "=",
      code.slice(0, 25) + "B",
      " " + code,
      code.toLowerCase(),
      code.slice(1),
      "0" + code.slice(1),
    ])
      assert(!inviteCodeSchema.safeParse(invalid).success);
  }
  eq(codes.size, 256);
});

test(
  "F8.2A private issue, validation, revocation, expiry, permissions and rename CAS",
  options,
  async (t) => {
    const { db, base, origin, account, post, call, get, ok, invite } =
      await fixture(t);
    const a = await account(),
      b = await account();
    for (const [headers, expected] of [
      [{ "x-mise-sync": undefined }, 426],
      [{ "x-mise-sync": "2" }, 426],
      [{ cookie: "" }, 401],
      [{ "x-mise-context": b.context }, 401],
      [{ origin: "https://invalid.example" }, 403],
    ])
      await status(post(a, "invites", issue(), headers), expected);
    for (const data of [
      { userId: b.user.id },
      { role: "OWNER" },
      { confirmShare: false },
      { createdBy: a.user.id },
    ])
      await status(post(a, "invites", { ...issue(), ...data }), 400);
    await status(post(a, "invites", { ...issue(), ...scoped(b) }), 409);
    await status(post(a, "invites?code=invalid", issue()), 400);
    await status(
      post(a, "rename", { name: "x".repeat(66000), expectedName: "Mi cocina" }),
      413,
    );
    const body = issue(),
      inv = await ok(post(a, "invites", body));
    await status(post(a, "invites", body), 409);
    const row = await db.workspaceInvite.findUniqueOrThrow({
      where: { id: body.id },
    });
    const malformed = await fetch(base + "/api/workspaces/invites/preview", {
      method: "POST",
      headers: {
        origin,
        cookie: a.cookie,
        "content-type": "application/json",
        "x-mise-sync": "3",
        "x-mise-context": a.context,
      },
      body: "{" + inv.code + "}",
    });
    eq(malformed.status, 400);
    assert(!(await malformed.text()).includes(inv.code.slice(0, 5)));
    assert(row.digest === createHash("sha256").update(inv.code).digest("hex"));
    assert(!JSON.stringify(row).includes(inv.code));
    eq(row.expiresAt - row.createdAt, 86400000);
    await assert.rejects(
      db.workspaceInvite.update({
        where: { id: body.id },
        data: { usedAt: new Date() },
      }),
    );
    await status(post(a, consume, accept(inv)), 404);
    await status(post(b, revoke, { inviteId: inv.id }), 404);
    const rename = { name: " Hogar ", expectedName: "Mi cocina" };
    await ok(post(a, "rename", rename));
    await ok(post(a, "rename", rename));
    await status(post(a, "rename", { ...rename, name: "Otra" }), 409);
    await status(post(b, consume, accept(inv)), 409);
    await ok(post(a, revoke, { inviteId: inv.id }));
    await ok(post(a, revoke, { inviteId: inv.id }));
    const expired = await invite(a);
    await db.$executeRaw`UPDATE workspace_invites SET "createdAt"="createdAt"-interval '25 hours',"expiresAt"="expiresAt"-interval '25 hours' WHERE id=${expired.id}::uuid`;
    const first = await ok(get(a, "invites", { limit: 1 }));
    eq(first.items[0].state, "revoked");
    eq(Object.keys(first.items[0]).sort(), [
      "createdAt",
      "expiresAt",
      "id",
      "revokedAt",
      "state",
      "usedAt",
    ]);
    eq(
      (await ok(get(a, "invites", { cursor: first.nextCursor }))).items[0]
        .state,
      "expired",
    );
    await status(get(b, "invites", { cursor: inv.id }), 410);
    for (const code of [inv.code, expired.code, generateCode()])
      eq(await post(b, preview, { code }), {
        status: 404,
        data: { reason: "invalid-invite" },
      });
    await status(post(b, preview, { code: "B".repeat(26) }), 400);
    await status(
      call(
        a,
        "members?" + new URLSearchParams({ ...scoped(a), userId: b.user.id }),
      ),
      400,
    );
  },
);

test(
  "F8.2A active kitchen round trip, replay, history floor, stale removal and restoration",
  options,
  async (t) => {
    const { db, account, post, get, ok, access, invite, join, push, apply } =
      await fixture(t);
    const a = await account(undefined, true),
      b = await account(undefined, true),
      x = menu("Pollo"),
      y = menu("Arroz");
    const initial = await ok(get(a, "sync/bootstrap"));
    await apply(a, x.item, x.recipe);
    await apply(a, x.plan);
    await apply(a, x.shopping);
    await apply(b, y.item, y.recipe);
    const personal = await ok(get(b, "sync/bootstrap")),
      shared = await ok(get(a, "sync/bootstrap"));
    const prior = await invite(b),
      inv = await invite(a);
    eq(await ok(post(b, preview, { code: inv.code })), {
      name: a.workspace.name,
      inviteId: inv.id,
      expiresAt: inv.expiresAt,
      revokesPending: true,
    });
    const inspect = (id) =>
      db.workspaceInvite.findUniqueOrThrow({ where: { id } });
    eq((await inspect(inv.id)).usedAt, null);
    const m = await join(b, inv);
    eq(m.workspace.role, "MEMBER");
    eq(m.workspace.id, a.workspace.id);
    eq(m.context, b.context);
    eq(scoped(await access(a)), scoped(a));
    assert((await inspect(prior.id)).revokedAt);
    eq((await inspect(inv.id)).acceptedMembershipId, m.workspace.membershipId);
    await status(post(b, consume, accept(inv)), 409);
    await ok(post(m, consume, accept(inv)));
    await status(get(b, "sync/bootstrap"), 409);
    eq(await ok(get(m, "sync/bootstrap")), shared);
    await status(get(m, "sync/pull", { cursor: initial.nextCursor }), 410);
    const members = await ok(get(m, "members"));
    eq(members.items.length, 2);
    for (const row of members.items) {
      eq(Object.keys(row).sort(), ["isSelf", "membershipId", "name", "role"]);
      eq(row.isSelf, row.role === "MEMBER");
    }
    const remove = { targetMembershipId: m.workspace.membershipId };
    for (const [path, data] of [
      ["rename", { name: "Bad", expectedName: a.workspace.name }],
      ["invites", issue()],
      [revoke, { inviteId: inv.id }],
      ["remove", remove],
    ])
      await status(post(m, path, data), 403);
    await status(get(m, "invites"), 403);
    await status(post(a, "leave", leave), 403);
    await status(
      post(a, "remove", { targetMembershipId: a.workspace.membershipId }),
      404,
    );
    const edits = [
      change(x.recipe, { name: "Editada" }),
      change(x.shopping, { bought: "350" }),
    ];
    const saved = await apply(m, ...edits);
    eq(
      (await ok(get(a, "sync/pull", { cursor: shared.nextCursor }))).records,
      saved.map((r) => r.record),
    );
    await ok(post(a, "remove", remove));
    await status(push(m, ...edits), 409);
    const back = await access(m);
    eq(back.workspace.id, b.workspace.id);
    assert.notEqual(back.workspace.membershipId, b.workspace.membershipId);
    eq(await ok(get(back, "sync/bootstrap")), personal);
    await status(push(b, ingredient("Obsoleto")), 409);
    await status(post(a, consume, accept(inv)), 404);
    const next = await invite(a);
    // Other account's unused codes were revoked and never reactivate.
    await status(post(a, preview, { code: prior.code }), 404);
    const re = await join(back, next);
    assert.notEqual(re.workspace.membershipId, m.workspace.membershipId);
    const edge = await db.workspaceMember.findUniqueOrThrow({
      where: { membershipId: re.workspace.membershipId },
    });
    eq(edge.minCursor, 6n);
    await status(post(a, "remove", remove), 404);
    eq(scoped(await access(re)), scoped(re));
    await status(push(m, ingredient("Tarde")), 409);
    eq((await ok(push(re, ...edits)))[0].reason, "id-reused");
    await ok(post(re, "leave", leave));
    await status(post(re, "leave", leave), 409);
    eq(await ok(get(await access(re), "sync/bootstrap")), personal);
    eq((await access(a)).workspace.hasOtherMembers, false);
    for (const [actor, n] of [
      [a, 6],
      [b, 2],
    ]) {
      const where = { workspaceId: actor.workspace.id };
      eq(await db.syncEvent.count({ where }), n);
      eq(await db.syncReceipt.count({ where }), n);
      eq(
        (
          await db.workspace.findUniqueOrThrow({
            where: { id: where.workspaceId },
          })
        ).syncCursor,
        BigInt(n),
      );
    }
    eq((await inspect(inv.id)).acceptedMembershipId, m.workspace.membershipId);
    eq(
      (
        await db.shoppingItem.findFirstOrThrow({
          where: { id: x.shopping.aggregateId },
        })
      ).data.bought,
      "350",
    );
    eq(
      (
        await db.recipe.findFirstOrThrow({
          where: { id: x.recipe.aggregateId },
        })
      ).name,
      "Editada",
    );
  },
);

test(
  "F8.2A durable sliding limits shared across servers and endpoints",
  options,
  async (t) => {
    const { db, account, post, start } = await fixture(t);
    const other = await start();
    const owner = await account();
    const emitted = await Promise.all(
      Array.from({ length: 14 }, (_, i) =>
        post(owner, "invites", issue(), {}, i % 2 ? other : undefined),
      ),
    );
    eq(emitted.filter((r) => r.status === 200).length, 10);
    eq(emitted.filter((r) => r.status === 429).length, 4);
    eq(
      await db.workspaceInvite.count({ where: { createdBy: owner.user.id } }),
      10,
    );
    const code = generateCode();
    const attempt = (a, i) =>
      post(
        a,
        i % 2 ? preview : consume,
        i % 2 ? { code } : accept({ code, id: issue().id }),
        {
          "x-mise-ip": "192.0.2." + (i + 1),
          "x-forwarded-for": "198.51.100." + (i + 1),
        },
        i % 2 ? other : undefined,
      );
    const burst = await Promise.all(
      Array.from({ length: 8 }, (_, i) => attempt(owner, i)),
    );
    eq(burst.filter((r) => r.status === 404).length, 5);
    eq(burst.filter((r) => r.status === 429).length, 3);
    for (let n = 1; n < 6; n++) {
      const a = await account(n < 4 ? undefined : other);
      for (let i = 0; i < 5; i++) await status(attempt(a, i), 404);
    }
    const last = await account(other);
    await status(attempt(last, 1), 429);
    assert(!JSON.stringify(await db.workspaceLimit.findMany()).includes(code));
  },
);

test(
  "F8.2A host eligibility, suspended destination and explicit consent",
  options,
  async (t) => {
    const { db, account, post, invite, join, access, get, ok } =
      await fixture(t);
    const a = await account(),
      b = await account(),
      c = await account();
    const old = await invite(b),
      target = await invite(a),
      third = await invite(c);
    for (const field of ["revokeOwnInvites", "confirmJoin"])
      await status(
        post(b, consume, { ...accept(target), [field]: false }),
        400,
      );
    const m = await join(b, target);
    await status(post(a, consume, accept(third)), 409);
    await status(post(m, consume, accept(third)), 403);
    await status(post(b, "invites", issue()), 409);
    await status(get(b, "members"), 409);
    await status(
      post(c, "remove", { targetMembershipId: m.workspace.membershipId }),
      404,
    );
    const page = await ok(get(a, "members", { limit: 1 }));
    eq(page.items.length, 1);
    const end = await ok(get(a, "members", { cursor: page.nextCursor }));
    eq(end.items.length, 1);
    eq(end.nextCursor, null);
    // Simulate a stale pending invite on an inactive kitchen, independently of revocation.
    await db.workspaceInvite.update({
      where: { id: old.id },
      data: { revokedAt: null },
    });
    await status(post(c, consume, accept(old)), 404);
    await db.workspaceInvite.update({
      where: { id: old.id },
      data: { revokedAt: new Date() },
    });
    eq(scoped(await access(c)), scoped(c));
  },
);

test(
  "F8.2A MEMBER HTTP create, edit and delete across all four aggregates",
  options,
  async (t) => {
    const { account, apply, invite, join, get, ok } = await fixture(t);
    const a = await account(),
      b = await account(),
      m = await join(b, await invite(a));
    const { item, recipe, plan, shopping } = menu("Pan");
    for (const op of [item, recipe, plan, shopping]) await apply(m, op);
    const edits = [
      change(item, { name: "PAN" }),
      change(recipe, { name: "Otra" }),
      change(plan, { name: "Plan nuevo" }),
      change(shopping, { bought: "350" }),
    ];
    for (const op of edits) await apply(m, op);
    for (const op of edits.reverse()) await apply(m, change(op, null));
    const rows = (await ok(get(a, "sync/bootstrap"))).records;
    eq(rows.length, 4);
    assert(rows.every((r) => r.version === 3 && r.deletedAt));
  },
);

test(
  "A84-01 restricted and closed instances retain withdrawal without admission",
  options,
  async (t) => {
    const {
      start,
      account,
      invite,
      join,
      get,
      ok,
      post,
      call,
      access,
      apply,
      db,
    } = await fixture(t);
    const a = await account(),
      b = await account(),
      c = await account(),
      outsider = await account();
    const pending = await invite(a);
    const previous = process.env.MISE_SHARING_MODE;
    t.after(() => {
      if (previous === undefined) delete process.env.MISE_SHARING_MODE;
      else process.env.MISE_SHARING_MODE = previous;
    });
    process.env.MISE_SHARING_MODE = "closed";
    const closed = await start();
    process.env.MISE_SHARING_MODE = "restricted";
    const restricted = await start();
    const list = (actor, host, path = "members") =>
      call(
        actor,
        path + "?" + new URLSearchParams(scoped(actor)),
        undefined,
        {},
        host,
      );
    await status(list(a, closed), 404);
    const m = await join(b, await invite(a)),
      n = await join(c, await invite(a));
    const op = ingredient("Privado");
    await apply(m, op);
    for (const host of [restricted, closed]) {
      await status(list(a, host), 200);
      await status(list(m, host), 200);
      await status(list(a, host, "invites"), 200);
      await status(post(a, "invites", issue(), {}, host), 404);
      await status(
        post(outsider, preview, { code: pending.code }, {}, host),
        404,
      );
      await status(post(outsider, consume, accept(pending), {}, host), 404);
      await status(
        post(
          m,
          "remove",
          { targetMembershipId: n.workspace.membershipId },
          {},
          host,
        ),
        403,
      );
    }
    await ok(post(a, revoke, { inviteId: pending.id }, {}, restricted));
    await status(post(outsider, consume, accept(pending)), 404);
    await ok(post(n, "leave", leave, {}, restricted));
    await ok(
      post(
        a,
        "remove",
        { targetMembershipId: m.workspace.membershipId },
        {},
        restricted,
      ),
    );
    const queued = ingredient("Pendiente");
    await status(
      call(
        m,
        "sync/pull?" + new URLSearchParams({ ...scoped(m), cursor: "0" }),
        undefined,
        {},
        restricted,
      ),
      409,
    );
    await status(
      post(m, "sync/push", { operations: [op, queued] }, {}, restricted),
      409,
    );
    eq(
      await db.syncReceipt.count({
        where: { operationId: queued.operationId },
      }),
      0,
    );
    const back = await access(m);
    eq(back.workspace.id, b.workspace.id);
    eq((await ok(get(back, "sync/bootstrap"))).records, []);
    await status(list(a, closed), 404);
    await status(list(a, restricted), 200);
  },
);
