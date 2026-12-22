import test from "node:test";
import assert from "node:assert/strict";
import { authFormSchema } from "@mise/validation";
import { restore, redirectFor } from "../src/session.ts";

test("Spanish form validation separates login and registration", () => {
  const login = { email: "ana@example.com", password: "12345678" };
  assert.ok(authFormSchema(false).safeParse(login).success);
  assert.ok(authFormSchema(true).safeParse({ ...login, name: "Ana" }).success);
  for (const invalid of [
    { name: " " },
    { name: "Ana", password: "short" },
    { name: "Ana", email: "invalid" },
  ])
    assert.equal(
      authFormSchema(true).safeParse({ ...login, ...invalid }).success,
      false,
    );
});
test("protected routes redirect only on a confirmed anonymous session", async (t) => {
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 401 }),
  );
  const guest = await restore();
  assert.equal(redirectFor(guest, "/"), "/ingresar");
  assert.equal(redirectFor(guest, "/registro"), null);
  for (const failure of [
    async () => {
      throw new TypeError();
    },
    async () => new Response(null, { status: 503 }),
  ]) {
    mock.mock.mockImplementation(failure);
    const state = await restore();
    assert.equal(state.kind, "unavailable");
    assert.equal(redirectFor(state, "/"), null);
  }
  mock.mock.mockImplementation(async () =>
    Response.json({
      user: { id: crypto.randomUUID(), name: "Ana", email: "a@example.com" },
      workspace: {
        id: crypto.randomUUID(),
        name: "Personal",
        role: "OWNER",
        membershipId: crypto.randomUUID(),
        hasOtherMembers: false,
      },
      protocol: 3,
      context: crypto.randomUUID(),
      grantExpiresAt: new Date(Date.now() + 60000).toISOString(),
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    }),
  );
  const active = await restore();
  assert.equal(redirectFor(active, "/ingresar"), "/");
  assert.equal(redirectFor(active, "/"), null);
});

test("server failures do not suggest checking the user's connection", async () => {
  const { errorText, ApiError } = await import("../src/session.ts");
  assert.match(errorText(new ApiError(500)), /servidor de Mise/);
  assert.match(errorText(new TypeError()), /conexión/);
  assert.match(errorText(new ApiError(401)), /contraseña incorrectos/);
});
