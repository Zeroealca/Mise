import { get } from "node:http";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { runImport } from "../dist/import/run.js";
export async function verifyKitchen({
  db,
  base,
  origin,
  first,
  second,
  request,
}) {
  const call = (account, path, context, body) =>
    fetch(base + "/api/" + path, {
      headers: {
        cookie: account.cookie,
        origin,
        "x-mise-sync": "3",
        "x-mise-context": context ?? "",
        "content-type": "application/json",
      },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
  const access = async (account) => {
    const r = await call(account, "workspaces/access");
    assert.equal(r.status, 200);
    const info = await r.json();
    assert.equal(info.protocol, 3);
    return info;
  };
  const original = await access(second);
  const owner = await access(first);
  assert.equal(owner.expiresAt, owner.grantExpiresAt);
  const workspaceId = first.workspace.id,
    userId = second.me.id;
  const join = () =>
    db.workspaceMember.create({
      data: { workspaceId, userId, role: "MEMBER" },
    });
  const where = { workspaceId_userId: { workspaceId, userId } };
  const pending = {
    workspaceId: original.workspace.id,
    operations: [
      {
        operationId: randomUUID(),
        aggregateId: randomUUID(),
        entity: "ingredient",
        format: 1,
        type: "create",
        baseVersion: 0,
        payload: { name: "Pan", normalizedName: "pan" },
      },
    ],
  };
  const member = await join();
  const { workspace, context, grantExpiresAt, expiresAt } =
    await access(second);
  assert.equal(workspace.role, "MEMBER");
  assert.equal(workspace.id, workspaceId);
  assert.equal(workspace.membershipId, member.membershipId);
  assert.ok(
    Date.parse(grantExpiresAt) <=
      Math.min(Date.now() + 86400000, Date.parse(expiresAt)),
  );
  assert.ok((await access(first)).workspace.hasOtherMembers);
  for (const path of [
    "/workspaces",
    "/workspaces/access",
    "/workspaces/personal",
    "/workspaces/" + original.workspace.id,
    "/sync/bootstrap?workspaceId=" + workspaceId,
    "/sync/bootstrap?workspaceId=" + original.workspace.id,
  ])
    assert.equal(
      (await request(path, second.cookie, undefined, origin, "2")).status,
      426,
    );
  const scope = { workspaceId, membershipId: member.membershipId };
  const route = "sync/bootstrap?" + new URLSearchParams(scope);
  assert.equal((await call(second, route, owner.context)).status, 401);
  assert.equal(
    (await call(second, "sync/bootstrap?workspaceId=" + workspaceId, context))
      .status,
    400,
  );
  assert.equal((await call(second, route, context)).status, 200);
  const file = {
    format: "mise-import-staging-v1",
    recipes: [
      {
        name: "Pan",
        category: "LUNCH",
        source: { sheet: "Synthetic", row: 1 },
        suggestedServings: 2,
        ingredientsRaw: "Agua",
        preparationRaw: null,
      },
    ],
  };
  for (const apply of [false, true])
    await assert.rejects(runImport(db, original.workspace.id, file, apply), {
      status: 404,
    });
  await db.workspaceMember.delete({ where });
  const back = await access(second);
  assert.equal(back.workspace.id, original.workspace.id);
  assert.notEqual(back.workspace.membershipId, original.workspace.membershipId);
  const whereOriginal = { workspaceId: pending.workspaceId };
  const snapshot = async () => ({
    cursor: (
      await db.workspace.findUniqueOrThrow({
        where: { id: pending.workspaceId },
      })
    ).syncCursor,
    events: await db.syncEvent.findMany({ where: whereOriginal }),
    receipts: await db.syncReceipt.findMany({ where: whereOriginal }),
    ingredients: await db.ingredient.findMany({ where: whereOriginal }),
  });
  const before = await snapshot();
  for (const route of [
    "workspaces",
    "workspaces/access",
    "workspaces/personal",
    "workspaces/" + pending.workspaceId,
    "sync/bootstrap?workspaceId=" + pending.workspaceId,
    "sync/pull?workspaceId=" + pending.workspaceId + "&cursor=x",
    "sync/push",
  ]) {
    for (const version of [undefined, "2", "03", "4", "3, 3", "2, 3", "bad"]) {
      const res = await fetch(base + "/api/" + route, {
        headers: {
          cookie: second.cookie,
          origin,
          "content-type": "application/json",
          "x-mise-context": context,
          ...(version ? { "x-mise-sync": version } : {}),
        },
        ...(route === "sync/push"
          ? { method: "POST", body: JSON.stringify(pending) }
          : {}),
      });
      assert.equal(res.status, 426, route);
      assert.deepEqual(await res.json(), {
        statusCode: 426,
        message: "Actualización requerida",
      });
    }
  }
  // Send two actual field lines, including equal versions.
  for (const versions of [
    ["3", "3"],
    ["2", "3"],
    ["3", "2"],
  ]) {
    const status = await new Promise((resolve, reject) => {
      get(
        base + "/api/workspaces/access",
        { headers: { cookie: second.cookie, "X-Mise-Sync": versions } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      ).on("error", reject);
    });
    assert.equal(status, 426);
  }
  const legacy = await request(
    "/sync/push",
    second.cookie,
    pending,
    origin,
    "2",
  );
  const after = await snapshot();
  console.log(
    "F81-T1",
    legacy.status,
    ...[before, after].map((x) => [
      x.cursor,
      x.events.length,
      x.receipts.length,
      x.ingredients.map((i) => [i.name, i.version]),
    ]),
  );
  assert.equal(legacy.status, 426);
  assert.deepEqual(after, before);
  assert.equal((await call(second, "sync/push", context, pending)).status, 400);
  for (const membershipId of [
    original.workspace.membershipId,
    member.membershipId,
    owner.workspace.membershipId,
  ])
    assert.equal(
      (await call(second, "sync/push", context, { ...pending, membershipId }))
        .status,
      409,
    );
  assert.deepEqual(await snapshot(), before);
}
