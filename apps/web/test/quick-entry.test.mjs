import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import {
  parseIngredients,
  parseSteps,
  importRecipeSchema,
} from "../../../packages/validation/dist/index.js";
const sample = {
  name: "Pan",
  categories: ["BREAKFAST"],
  portions: 2,
  ingredients: [{ name: "Sal", quantity: null, unit: "taste" }],
  sections: [
    {
      name: "Masa",
      steps: ["Mezclar"],
      ingredients: [{ name: "sal", quantity: "1/2", unit: "tsp" }],
    },
  ],
};
test("steps preserve decimals and temperatures", () => {
  assert.deepEqual(
    parseSteps(
      "1. Amasar\r\n\nPaso 2: Hornear\n3) Servir\n• Comer\n180 °C\n1.5 minutos",
    ),
    ["Amasar", "Hornear", "Servir", "Comer", "180 °C", "1.5 minutos"],
  );
});
test("measures, explicit taste and uncertain quantities", () => {
  assert.deepEqual(
    parseIngredients(
      "1½ tazas de arroz\n2 huevos\n0,5L de leche\n1/2 cdta. de sal\nPimienta al gusto\nAgua\n0 g sal\n1/0 kg pan\n2-3 tomates\n1 manojo de perejil",
    ).map((i) => [i.name, i.quantity, i.unit]),
    [
      ["arroz", "3/2", "cup"],
      ["huevos", "2", "unit"],
      ["leche", "0,5", "l"],
      ["sal", "1/2", "tsp"],
      ["Pimienta", null, "taste"],
      ...[
        "Agua",
        "0 g sal",
        "1/0 kg pan",
        "2-3 tomates",
        "1 manojo de perejil",
      ].map((name) => [name, null, "pending"]),
    ],
  );
});
test("documented example and ambiguous quantities", async () => {
  const doc = await readFile(
    new URL("../../../docs/RECIPE-JSON.md", import.meta.url),
    "utf8",
  );
  assert.equal(
    importRecipeSchema.parse(
      JSON.parse(doc.split("```json")[1].split("```")[0]),
    ).sections.length,
    1,
  );
  for (const item of parseIngredients(
    "2 a 3 huevos\n1 3/2 tazas de leche\n1/2 kg de sal al gusto\n-2 g de sal\n1 taza y media de arroz\n2 huevos o 3\n1 a dos tomates\n1 kg de arroz o 500 g de pasta",
  ))
    assert.equal(item.unit, "pending");
});
test("strict single recipe with nested sections", () => {
  assert.equal(importRecipeSchema.parse(sample).sections.length, 1);
  for (const bad of [
    [sample],
    { ...sample, id: "foreign" },
    { ...sample, sections: [{ name: "" }] },
    { ...sample, ingredients: [{ name: "Sal", quantity: null, unit: "g" }] },
  ])
    assert.equal(importRecipeSchema.safeParse(bad).success, false);
});
test("preview, cancel, append offline and save sections", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const c = await browser.newContext({ viewport: { width: 375, height: 780 } });
  const p = await c.newPage();
  p.setDefaultTimeout(5000);
  const origin = "http://127.0.0.1:5173";
  await c.addCookies([
    { name: "mise-continuity", value: crypto.randomUUID(), url: origin },
  ]);
  const account = {
    user: { id: crypto.randomUUID(), name: "Ana", email: "ana@example.org" },
    workspace: {
      id: crypto.randomUUID(),
      name: "Casa",
      role: "OWNER",
      membershipId: crypto.randomUUID(),
      hasOtherMembers: false,
    },
    context: crypto.randomUUID(),
    protocol: 3,
    grantExpiresAt: new Date(Date.now() + 600000).toISOString(),
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };
  await c.route(origin + "/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/api/"))
      return route.fulfill({
        json: path.endsWith("/access")
          ? account
          : { records: [], nextCursor: "C", hasMore: false },
      });
    return route.fulfill({
      path: "apps/web/dist" + (path === "/" ? "/index.html" : path),
    });
  });
  const click = (name, root = p) =>
    root.getByRole("button", { name, exact: true }).click();
  await p.goto(origin);
  await p.getByText("Sincronizado", { exact: true }).waitFor();
  await c.setOffline(true);
  await click("Recetas");
  await click("Nueva receta");
  const modal = p.getByRole("dialog");
  async function paste(button, text, root = p) {
    await click(button, root);
    await modal.locator("textarea").fill(text);
    await click("Ver vista previa", modal);
  }
  await paste("Importar receta JSON", JSON.stringify(sample));
  await click("Cancelar", modal);
  assert.equal(await p.getByLabel("Nombre de la receta").inputValue(), "");
  await click("Importar receta JSON");
  await modal.locator("input[type=file]").setInputFiles({
    name: "pan.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(sample)),
  });
  await click("Ver vista previa", modal);

  await modal.getByLabel("Nombre", { exact: true }).fill("Pan casero");
  await click("Añadir al borrador", modal);
  const part = p.locator(".recipe-part");
  await paste("Pegar pasos", "1. Cocer\n2. Servir", part);
  await modal.getByLabel("Paso 1").fill("Hornear");
  await click("Añadir al borrador", modal);
  await paste("Pegar ingredientes", "Para la salsa:\n2 tomates", part);
  await click("Añadir al borrador", modal);
  await modal.getByText(/parece un encabezado/).waitFor();
  await click("Cancelar", modal);
  await paste("Pegar ingredientes", "Masa", part);
  p.once("dialog", (dialog) => dialog.dismiss());
  await click("Añadir al borrador", modal);
  await click("Cancelar", modal);
  await paste("Pegar ingredientes", "Sal al gusto\n200g de harina", part);
  await modal.getByText("Del catálogo").waitFor();
  await click("Añadir al borrador", modal);
  assert.deepEqual(
    await part
      .locator("textarea")
      .evaluateAll((nodes) => nodes.map((n) => n.value)),
    ["Mezclar", "Hornear", "Servir"],
  );
  await click("Guardar receta");
  await p.getByText("Pan casero", { exact: true }).first().waitFor();
  await p.getByText("Pendientes: 3", { exact: true }).waitFor();
  await click("Ingredientes");
  const catalog = p.locator(".catalog-row strong");
  await catalog.first().waitFor();
  assert.deepEqual(await catalog.allTextContents(), ["harina", "Sal"]);
  await click("Nuevo ingrediente");
  await p.getByLabel("Nombre del ingrediente").fill("Masa");
  await click("Guardar ingrediente");
  await p.getByText("Revisar posible encabezado").waitFor();
  assert.deepEqual(await catalog.allTextContents(), ["harina", "Masa", "Sal"]);
});
