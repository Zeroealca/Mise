import "./setup.mjs";
import "reflect-metadata";
import { randomUUID as uuid, randomBytes, createHash } from "node:crypto";
import assert from "node:assert/strict";
import { AuthService } from "../dist/auth/auth.module.js";
import { createServer } from "../dist/server.js";
import { PrismaService } from "../dist/database/prisma.module.js";
import { generate, meals, shoppingId, listKey } from "@mise/validation";

export const options = { skip: !process.env.TEST_DATABASE_URL };
export const scoped = (a) => ({
  workspaceId: a.workspace.id,
  membershipId: a.workspace.membershipId,
});
export const accept = ({ id, code }, expectedName = "Mi cocina") => ({
  code,
  inviteId: id,
  expectedName,
  confirmJoin: true,
  revokeOwnInvites: true,
});
export const issue = () => ({ id: uuid(), confirmShare: true });
export const leave = { confirmLeave: true };
export async function fixture(t) {
  const origin = "http://127.0.0.1:51682";
  Object.assign(process.env, {
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  });
  const db = new PrismaService();
  t.after(() => db.$disconnect());
  const servers = new Map();
  async function start() {
    const app = await createServer();
    await app.listen(0, "127.0.0.1");
    t.after(() => app.close());
    const host = await app.getUrl();
    servers.set(host, app);
    return host;
  }
  const base = await start();
  async function call(a, path, body, headers = {}, host = base) {
    const route = path.startsWith("sync/") ? path : "workspaces/" + path;
    const h = {
      origin,
      "content-type": "application/json",
      "x-mise-sync": "3",
      cookie: a.cookie,
      "x-mise-context": a.context ?? "",
      ...headers,
    };
    for (const k in h) if (h[k] === undefined) delete h[k];
    const r = await fetch(host + "/api/" + route, {
      headers: h,
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    assert.equal(r.headers.get("cache-control"), "no-store");
    return { status: r.status, data: await r.json().catch(() => null) };
  }
  const get = (a, path, extra = {}) =>
    call(a, path + "?" + new URLSearchParams({ ...scoped(a), ...extra }));
  const post = (a, path, data, headers, host) =>
    call(a, path, { ...scoped(a), ...data }, headers, host);
  const ok = async (request) => {
    let r = await request;
    assert.equal(r.status, 200);
    return r.data;
  };
  const access = async (a) => ({
    ...(await ok(call(a, "access"))),
    cookie: a.cookie,
  });
  async function account(host = base, http = false) {
    const body = {
      name: "Eva",
      email: uuid() + "@example.org",
      password: uuid(),
    };
    // Bulk fixtures use Better Auth's server API. Its HTTP signup quota remains enabled.
    const r = http
      ? await fetch(host + "/api/auth/sign-up/email", {
          method: "POST",
          headers: { origin, "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      : await servers
          .get(host)
          .get(AuthService)
          .auth.api.signUpEmail({ body, asResponse: true });
    assert.equal(r.status, 200);
    return access({
      cookie: r.headers
        .getSetCookie()
        .find((s) => s.startsWith("better-auth.session_token="))
        .split(";")[0],
    });
  }
  const invite = (a) => ok(post(a, "invites", issue()));
  const join = async (a, inv) => {
    await ok(post(a, "invites/accept", accept(inv)));
    return access(a);
  };
  const push = (a, ...operations) => post(a, "sync/push", { operations });
  async function apply(a, ...ops) {
    const rows = await ok(push(a, ...ops));
    assert.deepEqual(
      rows.map((x) => x.status),
      ops.map(() => "applied"),
    );
    return rows;
  }
  return {
    db,
    base,
    origin,
    start,
    account,
    call,
    post,
    get,
    ok,
    access,
    invite,
    join,
    push,
    apply,
  };
}
export const create = (entity, payload) => ({
  entity,
  payload,
  type: "create",
  baseVersion: 0,
  operationId: uuid(),
  aggregateId: uuid(),
  format: 1,
});
export const change = (op, patch) => ({
  ...op,
  operationId: uuid(),
  baseVersion: op.baseVersion + 1,
  type: patch ? "update" : "delete",
  payload: patch ? { ...op.payload, ...patch } : null,
});
export const ingredient = (name) =>
  create("ingredient", { name, normalizedName: name.toLowerCase() });
export function menu(name) {
  const item = ingredient(name);
  const recipe = create("recipe", {
    name: "Receta " + name,
    categories: meals,
    portions: 2,
    calories: null,
    ingredients: [
      {
        id: uuid(),
        position: 0,
        ingredientId: item.aggregateId,
        quantity: "800",
        unit: "g",
        note: null,
      },
    ],
    steps: [{ id: uuid(), position: 0, instruction: "Preparar" }],
  });
  const start = "2028-02-28";
  const plan = create(
    "plan",
    generate(
      { name: "Plan", weeks: 1, people: 2, meals, start, rule: "ALLOW_REPEAT" },
      [
        {
          ...recipe.payload,
          recipeId: recipe.aggregateId,
          names: [name],
          version: 1,
        },
      ],
      () => 0.5,
      uuid,
    ),
  );
  const planId = plan.aggregateId;
  const shopping = create("shopping", {
    planId,
    listId: shoppingId(
      createHash("sha256")
        .update(listKey(planId, start, start))
        .digest("hex"),
    ),
    start,
    end: start,
    name: "Extra",
    quantity: "800",
    unit: "g",
    ingredientId: null,
    bought: "200",
    excluded: false,
    note: "Parcial",
  });
  return { item, recipe, plan, shopping };
}
