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
    const url = "http://127.0.0.1:51564";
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
    await app.listen(51564, "127.0.0.1");
    t.after(() => app.close());
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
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
