import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import assert from "node:assert/strict";
const uuid = () => crypto.randomUUID();
const make = (name) => ({
  user: { id: uuid(), name, email: name + "@example.org" },
  workspace: {
    id: uuid(),
    name: "Cocina de " + name,
    role: "OWNER",
    membershipId: crypto.randomUUID(),
    hasOtherMembers: false,
    sharingMode: "active",
  },
  context: crypto.randomUUID(),
  protocol: 3,
  grantExpiresAt: new Date(Date.now() + 600000).toISOString(),
  expiresAt: new Date(Date.now() + 600000).toISOString(),
});
const account = make("Ana");
const before = process.env.MISE_PREVIOUS_DIST;
const server = createServer(async (req, res) => {
  const path = req.url.split("?")[0];
  if (path.startsWith("/api/")) {
    res.setHeader("content-type", "application/json");
    if (path.endsWith("push")) return res.writeHead(503).end();
    return res.end(
      JSON.stringify(
        path.endsWith("access")
          ? account
          : { nextCursor: "C", hasMore: false, records: [] },
      ),
    );
  }
  const file = path === "/" ? "/index.html" : path;
  if (!/^\/(assets\/)?[a-zA-Z0-9_.-]+$/.test(file))
    return res.writeHead(404).end();
  const data = await readFile(
    resolve(before || "apps/web/dist", "." + file),
  ).catch(() => null);
  if (!data) return res.writeHead(404).end();
  res.setHeader(
    "content-type",
    {
      ".js": "text/javascript",
      ".css": "text/css",
      ".html": "text/html",
      ".woff2": "font/woff2",
    }[extname(file)] || "application/manifest+json",
  );
  res.end(data);
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const url = "http://127.0.0.1:" + server.address().port;
  const c = await browser.newContext({
    locale: "es-ES",
    reducedMotion: "reduce",
  });
  await c.addCookies([{ name: "mise-continuity", value: uuid(), url }]);
  const p = await c.newPage();
  p.setDefaultTimeout(4500);
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const field = (name) => p.getByLabel(name, { exact: true }).first();
  const purchases = process.env.MISE_SHOPPING_SHOTS;
  async function shot(name) {
    if (purchases && !name.startsWith("f6-")) return;
    console.log(name);
    for (const [width, height, colorScheme] of [
      [320, 640, "light"],
      [390, 844, "light"],
      [768, 1024, "dark"],
      [1440, 940, "light"],
    ]) {
      await p.setViewportSize({ width, height });
      await p.emulateMedia({ colorScheme });
      const overflow = await p.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo(0, 0);
        const shell = document.querySelector(".shell");
        shell.scrollTop = 0;
        return Math.max(
          document.documentElement.scrollWidth - innerWidth,
          shell.scrollWidth - shell.clientWidth,
        );
      });
      if (purchases)
        await p.evaluate((name) => {
          if (name === "f6-pdf")
            document
              .querySelector(".pdf-options")
              .scrollIntoView({ block: "center" });
          const dialog = document.querySelector("dialog[open]");
          if (dialog) {
            dialog.scrollTop = 0;
            if (name === "f6-respaldo")
              document
                .querySelector(".backup-panel")
                .scrollIntoView({ block: "center" });
            if (dialog.scrollWidth > dialog.clientWidth)
              throw new Error("Dialog overflow");
          }
        }, name);
      if (!before) assert.equal(overflow, 0, name + " " + width);
      if (process.env.MISE_SKIP_SCREENSHOTS === "1") continue;
      await p.screenshot({
        path: purchases
          ? purchases + "/" + name + "-" + width + ".png"
          : "docs/F6.2-3/" +
            (before ? "antes" : "despues") +
            "/" +
            name +
            "-" +
            width +
            ".png",
      });
    }
  }
  await p.goto(url);
  await p.getByText("Sincronizado", { exact: true }).waitFor();
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready;
    // Stable ordering of the synthetic offline recipe pool in both builds.
    let sequence = 0;
    crypto.randomUUID = () =>
      "10000000-0000-4000-8000-" + String(++sequence).padStart(12, "0");
  });
  await c.setOffline(true);
  await click("Recetas");
  for (const [title, food] of [
    ["Bolón de verde", "Plátano verde"],
    ["Tortilla de maíz", "Harina de maíz"],
    ["Locro de papa", "Papa"],
    ["Crema de zapallo", "Zapallo"],
    ["Arroz con verduras", "Arroz"],
  ]) {
    await click("Nueva receta");
    await field("Nombre de la receta").fill(title);
    for (const m of ["Desayuno", "Almuerzo", "Merienda"])
      await field(m).check();
    await field("Buscar o crear ingrediente").fill(food);
    await click("Crear y añadir «" + food + "»");
    await field("Cantidad").fill("250");
    await field("Paso 1").fill("Lavar y preparar los ingredientes.");
    await click("Añadir paso");
    await field("Paso 2").fill("Cocinar a fuego lento y servir caliente.");
    if (food === "Arroz") {
      await shot("editor");
      if (!before) {
        await p.setViewportSize({ width: 390, height: 480 });
        for (const [label, id] of [
          ["Ir a preparación", "method"],
          ["Ir a ingredientes", "components"],
        ]) {
          await p
            .getByRole("button", { name: label, exact: true })
            .press("Enter");
          assert.equal(await p.locator(":focus").getAttribute("id"), id);
        }
      }
    }
    await click("Guardar receta");
    await field("Porciones para servir").fill("4");
    if (food === "Arroz") await shot("receta");
    await click("Volver al recetario");
  }
  await shot("recetario");
  if (!before) {
    await field("Buscar por nombre o ingrediente").fill("zapallo");
    assert.equal(await p.locator(".tile").count(), 1);
    await field("Solo borradores").check();
    await p.getByText("Prueba otro nombre o categoría.").waitFor();
    await click("Limpiar filtros");
  }
  await click("Ingredientes");
  await field("Buscar ingrediente").waitFor();
  await shot("catalogo");
  if (!before) {
    const merge = p.getByText("Fusionar ingredientes", { exact: true });
    await merge.click();
    await p.locator(".multi-picker summary").click();
    const search = field("Buscar ingredientes");
    await search.fill("papa");
    await click("Papa");
    await search.fill("arroz");
    await click("Arroz");
    await field("Conservar").selectOption({ label: "Papa" });
    await shot("fusion");
    await click("Quitar Papa");
    await search.fill("");
    await click("Papa");
    assert.equal(await field("Conservar").inputValue(), "");
    await merge.click();
  }
  await click("Planes");
  await click("Nuevo plan");
  await field("Nombre del plan (opcional)").fill("Quincena en familia");
  await field("Semanas").fill("2");
  await field("Fecha de inicio").fill("2027-01-04");
  await p
    .getByRole("combobox", { name: "Repetición" })
    .selectOption("ALLOW_REPEAT");
  await shot("generar");
  await p.evaluate(() => {
    let seed = 47;
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  });
  await click("Generar plan");
  await click("Bloquear");
  await p.getByText("Desbloquear", { exact: true }).first().waitFor();
  if (purchases) {
    await click("Lista de compras y PDF");
    await p.locator(".shopping article").first().waitFor();
    await p.locator(".shopping article input[type=checkbox]").first().click();
    await p.locator(".purchased").first().waitFor();
    await shot("f6-compras");
    await p.getByText("Configurar PDF").click();
    await shot("f6-pdf");
    await click("Perfil y preferencias");
    await p.getByText("Mi cocina", { exact: true }).waitFor();
    await shot("f6-perfil");
    await click("Respaldo JSON");
    await p.getByText("Exportar JSON").waitFor();
    await shot("f6-respaldo");
    await click("Mi cocina");
    await p.locator(".kitchen").waitFor();
    await shot("f6-cocina");
    await click("Cerrar");
    await click("Volver al plan");
  }
  await shot("plan");
  await click("Mis planes");
  await shot("historial");
  if (!before && !purchases) {
    await p.setViewportSize({ width: 390, height: 844 });
    await click("Quincena en familia");
    const first = p.locator(".meal-row").first();
    const locked = await first.locator("summary").innerText();
    assert.equal(await first.locator("select").count(), 0);
    await p.getByText("Cambiar", { exact: true }).first().press("Enter");
    await p.keyboard.press("Tab");
    assert.equal(await p.locator(":focus").innerText(), "Al azar");
    const second = p.locator(".meal-row").nth(1);
    const select = second.locator("select");
    const title = await second.locator("summary").first().innerText();
    const option = (await select.locator("option").allTextContents())
      .slice(1)
      .find((n) => n !== title);
    assert.ok(option);
    await select.selectOption({ label: option });
    await second.getByText(option, { exact: true }).first().waitFor();
    await click("Cerrar aviso");
    await click("Al azar");
    await p.getByText("Pendientes: 14", { exact: true }).waitFor();
    for (const [index, scope] of ["día", "semana", "plan"].entries()) {
      p.once("dialog", (d) => d.accept());
      await click("Regenerar " + scope);
      await p
        .getByText("Pendientes: " + (15 + index), { exact: true })
        .waitFor();
      assert.equal(await first.locator("summary").innerText(), locked);
      await click("Cerrar aviso");
    }
    await click("Siguiente");
    await click("Ajustar plan");
    await field("Personas").fill("4");
    await click("Guardar ajustes");
    await p.getByText("Semana 2 de 2", { exact: true }).waitFor();
    await p.reload();
    await click("Planes");
    await click("Quincena en familia");
    await p
      .getByText(/4 personas/)
      .first()
      .waitFor();
    assert.equal(await first.locator("summary").innerText(), locked);
    await click("Desbloquear");
    await first.getByText("Cambiar").waitFor();
    await click("Recetas");
    await p.locator(".tile").filter({ hasText: "Arroz con verduras" }).click();
    await click("Editar");
    await field("Nombre de la receta").fill("Arroz integral");
    await click("Guardar receta");
    await field("Porciones para servir").waitFor();
    await click("Añadir una porción");
    await p.getByText(/375 g/).waitFor();
    await click("Ingredientes");
    await click("Nuevo ingrediente");
    await field("Nombre del ingrediente").fill("Sal");
    await click("Guardar ingrediente");
    await p
      .locator("article")
      .filter({ hasText: "Sal" })
      .getByText("Editar")
      .click();
    await field("Nombre del ingrediente").fill("Sal fina");
    await click("Guardar ingrediente");
    p.once("dialog", (d) => d.accept());
    await p
      .locator("article")
      .filter({ hasText: "Sal fina" })
      .getByText("Eliminar")
      .click();
    await p.getByText("Sal fina", { exact: true }).waitFor({ state: "hidden" });
    await click("Recetario");
    await click("Nueva receta");
    await click("Guardar receta");
    await p.getByText(/Escribe un nombre/).waitFor();
    await field("Nombre de la receta").fill("Sopa de prueba");
    await field("Almuerzo").check();
    await click("Guardar receta");
    await p.getByText(/Borrador · Información/).waitFor();
    p.once("dialog", (d) => d.accept());
    await click("Eliminar");
    await click("Nueva receta");
    p.once("dialog", (d) => d.accept());
    await click("Cancelar");
    for (const name of ["Puré de papa", "Salsa de zapallo"]) {
      await click("Nueva receta");
      await p
        .getByRole("combobox", { name: "Tipo de receta" })
        .selectOption("side");
      await field("Nombre de la receta").fill(name);
      await field("Almuerzo").check();
      await click("Guardar receta");
      await field("Porciones para servir").waitFor();
      await click("Volver al recetario");
    }
    const purée = p.locator(".tile").filter({ hasText: "Puré de papa" });
    assert.equal(await purée.count(), 0);
    await field("Mostrar acompañamientos").check();
    await purée.waitFor();
    await click("Limpiar filtros");
    await purée.waitFor({ state: "hidden" });
    await click("Nueva receta");
    await p.locator(".multi-picker summary").click();
    await click("Puré de papa");
    await field("Buscar acompañamientos").fill("zapallo");
    await click("Salsa de zapallo");
    await shot("acompañamientos");
    await click("Desvincular Puré de papa");
    assert.equal(
      await p.locator(".multi-picker .suggestions button").count(),
      1,
    );
  }
} finally {
  await browser.close();
  server.close();
}
