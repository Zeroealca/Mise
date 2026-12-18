import "../../api/test/setup.mjs";
import test from "node:test";

import { createServer } from "../../api/dist/server.js";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
test(
  "F3 Chrome offline recipes, recovery, conflicts and account switch",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 60000 },
  async (t) => {
    const { url, browser, c, credentials, login } = await fixture(t, 51564);
    let p = await c.newPage();
    const button = (name, page = p) =>
      page.getByRole("button", { name, exact: true }).click();
    const text = (name, page = p) =>
      page.getByText(name, { exact: true }).first().waitFor();
    const field = (label, page = p) => page.getByLabel(label, { exact: true });
    await p.goto(url);
    await text("Sincronizado");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    await button("Nueva receta");
    await field("Nombre de la receta").fill("Pan casero");
    await field("Desayuno").check();
    await field("Merienda").check();
    await field("Buscar o crear ingrediente").fill("Harina");
    await button("Crear y añadir «Harina»");
    await field("Cantidad").fill("1/3");
    await p.getByRole("combobox", { name: "Unidad" }).selectOption("cup");
    await field("Paso 1").fill("Hornear");
    await button("Añadir paso");
    await field("Paso 2").fill("Amasar");
    await button("Subir paso 2");
    assert.equal(await field("Paso 1").inputValue(), "Amasar");
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await button("Guardar receta");
    await text("Pan casero");
    await field("Porciones para servir").fill("4");
    await text(/2\/3 Tazas/);
    await text("Pendientes: 2");
    await p.reload();
    await text("Pan casero");
    await p.close();
    p = await c.newPage();
    p.on("dialog", (d) => d.accept());
    await p.goto(url);
    await field("Buscar por nombre o ingrediente").fill("HARINA");
    await text("Pan casero");
    await p.getByRole("combobox", { name: "Categoría" }).selectOption("LUNCH");
    await text("Prueba otro nombre o categoría.");
    await p.getByRole("combobox", { name: "Categoría" }).selectOption("DINNER");
    await text("Pan casero");
    await p.route("**/api/**", (route) => route.fulfill({ status: 503 }));
    await c.setOffline(false);
    await p.reload();
    await text("Servidor temporalmente no disponible");
    await p.getByText("Pan casero").click();
    await button("Editar");
    await field("Nombre de la receta").fill("Pan integral");
    await button("Guardar receta");
    await text("Pendientes: 3");
    const pushes = [];
    p.on("request", (r) => {
      if (r.url().endsWith("/sync/push")) pushes.push(r.postData());
    });
    await p.unroute("**/api/**");
    await text("Sincronizado");
    assert.deepEqual(
      pushes.flatMap((s) => JSON.parse(s).operations.map((o) => o.entity)),
      ["ingredient", "recipe", "recipe"],
    );
    console.log(
      "F3 push bytes",
      pushes.map((s) => Buffer.byteLength(s)),
    );
    await button("Ingredientes");
    await button("Nuevo ingrediente");
    await field("Nombre del ingrediente").fill("Sal");
    await button("Guardar ingrediente");
    await text("Sal");
    await p
      .locator("article")
      .filter({ hasText: "Sal" })
      .getByText("Editar")
      .click();
    await field("Nombre del ingrediente").fill("Sal fina");
    await button("Guardar ingrediente");
    await text("Sal fina");

    await p
      .locator("article")
      .filter({ hasText: "Sal fina" })
      .getByText("Eliminar")
      .click();
    await p.getByText("Sal fina", { exact: true }).waitFor({ state: "hidden" });
    await button("Recetas");

    await p.getByText("Pan integral").click();
    const b = await browser.newContext();
    b.setDefaultTimeout(6500);
    await login(b, credentials, false);
    const other = await b.newPage();
    await other.goto(url);
    await text("Pan integral", other);
    await other.getByText("Pan integral").click();
    await button("Editar", other);
    await button("Editar");
    await field("Nombre de la receta").fill("Pan de Eva");
    await field("Nombre de la receta", other).fill("Pan de casa");
    async function commit(page, action) {
      const response = page.waitForResponse((r) =>
        r.url().endsWith("/sync/push"),
      );
      await button(action, page);
      const results = await (await response).json();
      assert.equal(results[0].status, "applied");
      await text("Sincronizado", page);
    }
    await commit(other, "Guardar receta");
    await text("Sincronizado", other);
    await button("Guardar receta");
    await text("Conflicto");

    await button("Aceptar versión del servidor");
    await text("Pan de casa");
    await text("Sincronizado");
    await button("Editar");
    await field("Nombre de la receta").fill("Pan recuperado");
    other.on("dialog", (d) => d.accept());
    await commit(other, "Eliminar");
    await text(
      "Aún no hay recetas. Crea la primera con los ingredientes que tengas a mano.",
      other,
    );
    await text("Sincronizado", other);
    await button("Guardar receta");
    await text("Conflicto");
    await commit(p, "Restaurar explícitamente");
    await text("Sincronizado");
    await text("Pan recuperado");
    await c.setOffline(true);
    await button("Eliminar");
    await text("Pendientes: 1");
    await p.reload();
    await text("Pendientes: 1");
    assert.equal(await p.getByText("Pan recuperado").count(), 0);
    await login(c, {
      ...credentials,
      email: crypto.randomUUID() + "@example.org",
      name: "Luz",
    });
    await c.setOffline(false);
    await p.reload();
    await text("Hola, Luz");
    await text("Pendientes: 0");
    await button("Ingredientes");
    assert.equal(await p.getByText("Harina").count(), 0);
    await login(c, credentials, false);
    await p.reload();
    await text("Hola, Eva");
    await text("Sincronizado");
    await other.reload();
    await text(
      "Aún no hay recetas. Crea la primera con los ingredientes que tengas a mano.",
      other,
    );
  },
);

async function fixture(t, port) {
  const url = "http://127.0.0.1:" + port;
  Object.assign(process.env, {
    BETTER_AUTH_URL: url,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  });
  const app = await createServer();
  app.use((req, res, next) =>
    req.url.startsWith("/api/")
      ? next()
      : res.sendFile(req.url === "/" ? "index.html" : req.url.slice(1), {
          root: resolve("apps/web/dist"),
        }),
  );
  await app.listen(port, "127.0.0.1");
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(async () => {
    await browser.close();
    await app.close();
  });
  const c = await browser.newContext({
    viewport: { width: 375, height: 812 },
  });
  c.setDefaultTimeout(6500);
  const credentials = {
    name: "Eva",
    email: crypto.randomUUID() + "@example.org",
    password: crypto.randomUUID(),
  };
  async function login(context, data, signup = true) {
    const res = await context.request.post(
      url + "/api/auth/" + (signup ? "sign-up" : "sign-in") + "/email",
      { headers: { origin: url }, data },
    );
    assert.ok(res.ok(), String(res.status()));
  }
  await login(c, credentials);
  return { url, browser, c, credentials, login };
}
test(
  "F4 Chrome offline calendar, snapshots and synchronization",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 60000 },
  async (t) => {
    const { url, c, browser, credentials, login } = await fixture(t, 51566);
    let p = await c.newPage();
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const see = (name) => p.getByText(name, { exact: true }).first().waitFor();
    const input = (name) => p.getByLabel(name, { exact: true });
    await p.goto(url);
    await see("Sincronizado");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    await click("Nueva receta");
    await input("Nombre de la receta").fill("Pan de ayer");
    await input("Desayuno").check();
    await input("Merienda").check();
    await input("Buscar o crear ingrediente").fill("Trigo");
    await click("Crear y añadir «Trigo»");
    await input("Cantidad").fill("1/3");
    await input("Paso 1").fill("Tostar");
    await click("Guardar receta");
    await see("Pendientes: 2");
    const network = [];
    c.on("request", (r) => {
      if (r.url().includes("/api/")) network.push(r.url());
    });
    await click("Planes");
    await click("Nuevo plan");
    await input("Nombre del plan (opcional)").fill("Vacaciones");
    await input("Semanas").fill("52");
    await input("Almuerzo (0)").uncheck();

    await click("Generar plan");
    await p.getByText(/recetas disponibles para/).waitFor();
    await p
      .getByRole("combobox", { name: "Repetición" })
      .selectOption("ALLOW_REPEAT");
    await click("Generar plan");
    await see("Semana 1 de 52");
    await click("Bloquear");
    await see("Pendientes: 4");
    await click("Ajustar plan");
    await input("Personas").fill("6");
    const dialog = p.waitForEvent("dialog");
    const logout = click("Cerrar sesión");
    const warning = await dialog;
    assert.match(warning.message(), /sin guardar/);
    await warning.dismiss();
    await logout;
    await click("Guardar ajustes");
    await see("Pendientes: 5");
    await click("Siguiente");
    await see("Semana 2 de 52");
    assert.equal(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(network, []);
    await p.reload();
    await see("Pendientes: 5");
    await p.close();
    p = await c.newPage();
    await p.goto(url);
    await click("Planes");
    await click("Vacaciones");
    await see("Desbloquear");
    await p.locator("summary").first().click();
    await see("Tostar");
    await p.route("**/api/**", (r) => r.fulfill({ status: 503 }));
    await c.setOffline(false);
    await see("Servidor temporalmente no disponible");
    await click("Siguiente");
    await click("Bloquear");
    await see("Pendientes: 6");
    const bodies = [];
    await p.route("**/sync/push", async (route) => {
      const request = route.request();
      if (request.postDataJSON().operations[0].entity === "plan") {
        bodies.push(request.postData());
        if (bodies.length === 1) {
          const response = await route.fetch();
          assert.equal((await response.json())[0].status, "applied");
          return route.abort();
        }
      }
      return route.continue();
    });
    await p.unroute("**/api/**");
    await p
      .getByText("Pendientes: 0", { exact: true })
      .waitFor({ timeout: 15000 });
    await see("Sincronizado");
    assert.equal(bodies[0], bodies[1]);
    assert.ok(Buffer.byteLength(bodies[0]) > 65536);
    console.log(
      "F4 push bytes including retry",
      bodies.map((s) => Buffer.byteLength(s)),
    );
    const b = await browser.newContext();
    await login(b, credentials, false);
    p = await b.newPage();
    p.setDefaultTimeout(6500);
    await p.goto(url);
    await see("Pan de ayer");
    await p.getByText("Pan de ayer", { exact: true }).click();
    await click("Editar");
    await input("Nombre de la receta").fill("Pan nuevo");
    await input("Paso 1").fill("Dorar");
    await click("Guardar receta");
    await see("Pan nuevo");
    await see("Sincronizado");
    await click("Planes");
    await click("Vacaciones");
    await p.locator("summary").first().click();
    await see("Tostar");
    await click("Volver al recetario y a ingredientes");
    await p.getByText("Pan nuevo", { exact: true }).click();
    p.on("dialog", (d) => d.accept());
    await click("Eliminar");
    await see("Sincronizado");
    await click("Planes");
    await click("Vacaciones");
    await see("Desbloquear");
    await p.locator("summary").first().click();
    await see("Tostar");
    await b.setOffline(true);
    await click("Desbloquear");
    await see("Pendientes: 1");
    await login(b, {
      ...credentials,
      email: crypto.randomUUID() + "@example.org",
      name: "Sol",
    });
    await b.setOffline(false);
    await p.reload();
    await see("Hola, Sol");
    await click("Planes");
    await see(
      "Aún no tienes planes. Crea recetas y organiza tu primera semana.",
    );
    await see("Pendientes: 0");
    await login(b, credentials, false);
    await p.reload();
    await see("Hola, Eva");
    await see("Sincronizado");
    await click("Planes");
    await click("Vacaciones");
    assert.equal(
      await p.getByRole("button", { name: "Desbloquear", exact: true }).count(),
      0,
    );
    await click("Eliminar plan");
    await see(
      "Aún no tienes planes. Crea recetas y organiza tu primera semana.",
    );
  },
);

test(
  "F4.1 Chrome remote lock, rejected rebase and ordered offline unlock with lost ack",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 60000 },
  async (t) => {
    const { url, c, browser, credentials, login } = await fixture(t, 51567);
    const other = await browser.newContext();
    await login(other, credentials, false);
    const access = await (
      await other.request.get(url + "/api/workspaces/access")
    ).json();
    const workspaceId = access.workspace.id;
    const headers = {
      origin: url,
      "x-mise-sync": "2",
      "x-mise-context": access.context,
    };
    const uuid = () => crypto.randomUUID();
    const create = (entity, aggregateId, payload) => ({
      entity,
      aggregateId,
      payload,
      type: "create",
      baseVersion: 0,
      format: 1,
      operationId: uuid(),
    });
    async function push(...operations) {
      const res = await other.request.post(url + "/api/sync/push", {
        headers:
          operations[0].entity === "plan"
            ? { ...headers, "x-mise-plan": "1" }
            : headers,
        data: { workspaceId, operations },
      });
      assert.equal(res.status(), 200);
      for (const r of await res.json()) assert.equal(r.status, "applied");
    }
    const ingredientId = uuid(),
      id = uuid();
    const recipes = ["Pan", "Torta"].map((name) =>
      create("recipe", uuid(), {
        name,
        categories: ["BREAKFAST"],
        portions: 2,
        calories: null,
        ingredients: [
          {
            id: uuid(),
            ingredientId,
            position: 0,
            unit: "g",
            quantity: "1/3",
            note: null,
          },
        ],
        steps: [{ id: uuid(), position: 0, instruction: "Hornear" }],
      }),
    );
    await push(
      create("ingredient", ingredientId, {
        name: "Harina",
        normalizedName: "harina",
      }),
      ...recipes,
    );
    const { generate, replace } = await import("@mise/validation");
    const sources = recipes.map((r) => ({
      ...r.payload,
      recipeId: r.aggregateId,
      version: 1,
      names: ["Harina"],
    }));
    const plan = generate(
      {
        name: "Prueba de bloqueo",
        weeks: 1,
        people: 2,
        start: "2028-02-28",
        meals: ["BREAKFAST"],
        rule: "ALLOW_REPEAT",
      },
      [sources[0]],
      Math.random,
      uuid,
    );
    await push(create("plan", id, plan));
    const p = await c.newPage();
    p.on("dialog", (d) => d.accept());
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const see = (name) =>
      p.getByText(name, { exact: true }).first().waitFor({ timeout: 15000 });
    const select = () =>
      p.locator("article select").first().selectOption(recipes[1].aggregateId);
    await p.goto(url);
    await see("Sincronizado");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await click("Planes");
    await click(plan.name);
    await c.setOffline(true);
    await select();
    await see("Pendientes: 1");
    const locked = structuredClone(plan);
    locked.entries[0].locked = true;
    await push({
      ...create("plan", id, locked),
      type: "update",
      baseVersion: 1,
    });
    await c.setOffline(false);
    await see("Conflicto");
    await click("Conservar mi edición");
    await see("Rechazado");
    await p
      .getByText(/La versión del servidor tiene un plato bloqueado/)
      .waitFor();
    await p.reload();
    await see("Rechazado");
    await click("Planes");
    await click(plan.name);
    const first = p.locator("article summary").first();
    assert.equal(await first.innerText(), "Torta");
    await click("Aceptar versión del servidor");
    await see("Pendientes: 0");
    await see("Desbloquear");
    assert.equal(await first.innerText(), "Pan");
    await c.setOffline(true);
    await click("Desbloquear");
    await see("Pendientes: 1");
    await select();
    await see("Pendientes: 2");
    await p.reload();
    await see("Pendientes: 2");
    await click("Planes");
    await click(plan.name);
    assert.equal(await first.innerText(), "Torta");
    const sent = [];
    await p.route("**/sync/push", async (route) => {
      const { operations } = route.request().postDataJSON();
      assert.equal(operations.length, 1);
      sent.push(operations[0]);
      if (sent.length === 1) {
        const response = await route.fetch();
        assert.equal((await response.json())[0].record.version, 3);
        return route.abort();
      }
      return route.continue();
    });
    await c.setOffline(false);
    await see("Pendientes: 0");
    await see("Sincronizado");
    assert.deepEqual(
      sent.map((o) => o.baseVersion),
      [2, 2, 3],
    );
    assert.deepEqual(sent[0], sent[1]);
    assert.deepEqual(sent[0].payload, plan);
    const expected = replace(plan, 0, [sources[1]], Math.random);
    assert.deepEqual(sent[2].payload, expected);
    const bootstrap = await other.request.get(
      url + "/api/sync/bootstrap?workspaceId=" + workspaceId,
      { headers },
    );
    const saved = (await bootstrap.json()).records.find(
      (r) => r.aggregateId === id,
    );
    assert.equal(saved.version, 4);
    assert.deepEqual(saved.payload, expected);
  },
);
