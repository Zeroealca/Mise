import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
test(
  "Sections survive offline edits, sync, and a fresh browser",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 45000 },
  async (t) => {
    const { url, c, browser, login, credentials } = await fixture(t, 51573);
    const p = await c.newPage();
    const click = (name, root = p) =>
      root.getByRole("button", { name, exact: true }).click();
    const see = (name, root = p) =>
      root.getByText(name, { exact: true }).first().waitFor();
    await p.goto(url);
    await click("Recetas");
    await see("Sincronizado");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    await click("Nueva receta");
    await p.getByLabel("Nombre de la receta").fill("Plato mixto");
    await p.getByLabel("Almuerzo").check();
    await p.getByLabel("Paso 1", { exact: true }).fill("Servir");
    for (const name of ["Birria", "Arroz"]) {
      await click("+ Agregar sección");
      const part = p.locator(".recipe-part").last();
      await part.getByLabel("Nombre de la sección").fill(name);
      await click("Añadir paso", part);
      await part.getByLabel("Paso 1", { exact: true }).fill("Cocinar " + name);
    }
    const first = p.locator(".recipe-part").first();
    await first.getByLabel("Buscar o crear ingrediente").fill("Sal");
    await click("Crear y añadir «Sal»", first);
    await first.getByLabel("Cantidad", { exact: true }).fill("1/2");
    await first.getByLabel("Mover a").first().selectOption({ label: "Arroz" });
    await click("Subir sección 2");
    assert.equal(
      await first.getByLabel("Cantidad", { exact: true }).inputValue(),
      "1/2",
    );
    await click("Guardar receta");
    await see("Cocinar Arroz");
    assert.deepEqual(await p.locator("#method ~ div h4").allTextContents(), [
      "General",
      "Arroz",
      "Birria",
    ]);
    await p.reload();
    await click("Recetas");
    await p.getByText("Plato mixto", { exact: true }).click();
    await see("Cocinar Birria");
    await c.setOffline(false);
    await see("Sincronizado");
    const { workspace, context } = await (
      await c.request.get(url + "/api/workspaces/access", {
        headers: { "x-mise-sync": "3" },
      })
    ).json();
    const headers = {
      "x-mise-sync": "3",
      "x-mise-context": context,
      origin: url,
    };
    const params = {
      workspaceId: workspace.id,
      membershipId: workspace.membershipId,
    };
    const legacy = await c.request.get(url + "/api/sync/bootstrap", {
      headers,
      params,
    });
    assert.equal(legacy.status(), 426);
    const current = await c.request.get(url + "/api/sync/bootstrap", {
      headers: { ...headers, "x-mise-sections": "1" },
      params,
    });
    const record = (await current.json()).records.find(
      (r) => r.entity === "recipe",
    );
    const stale = await c.request.post(url + "/api/sync/push", {
      headers,
      data: {
        ...params,
        operations: [
          {
            entity: "recipe",
            format: 1,
            operationId: crypto.randomUUID(),
            aggregateId: record.aggregateId,
            baseVersion: record.version,
            type: "update",
            payload: {
              name: "Anterior",
              categories: ["LUNCH"],
              portions: 2,
              calories: null,
              steps: [],
              ingredients: [],
            },
          },
        ],
      },
    });
    assert.equal(stale.status(), 426);
    const other = await browser.newContext();
    other.setDefaultTimeout(7000);
    await login(other, credentials, false);
    const q = await other.newPage();
    await q.goto(url);
    await click("Recetas", q);
    await q.getByText("Plato mixto", { exact: true }).click();
    await see("Cocinar Arroz", q);
    await click("Editar", q);
    await click("Quitar sección 1", q);
    await click("Mover a General y quitar sección", q);
    await click("Quitar sección 1", q);
    await click("Eliminar sección y contenido", q);
    await click("Guardar receta", q);
    await see("Cocinar Arroz", q);
    assert.equal(await q.getByText("Cocinar Birria").count(), 0);
    await see("Sincronizado", q);
    await other.close();
  },
);

test(
  "Offline JSON and quick entry round-trip between two browsers",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 45000 },
  async (t) => {
    const { url, c, browser, login, credentials } = await fixture(t, 51574);
    const p = await c.newPage();
    const click = (root, name) =>
      root.getByRole("button", { name, exact: true }).click();
    const see = (root, name) =>
      root.getByText(name, { exact: true }).first().waitFor();
    await p.goto(url);
    await click(p, "Recetas");
    await see(p, "Sincronizado");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    await click(p, "Nueva receta");
    const dialog = p.getByRole("dialog");
    async function paste(root, button, source) {
      await click(root, button);
      await dialog.locator("textarea").fill(source);
      await click(dialog, "Ver vista previa");
    }
    await paste(
      p,
      "Importar receta JSON",
      JSON.stringify({
        name: "Pollo al limón",
        portions: 2,
        categories: ["LUNCH"],
        ingredients: [{ name: "Pollo", quantity: "1/2", unit: "kg" }],
        sections: [
          {
            name: "Salsa",
            ingredients: [{ name: "Limón", quantity: "1/2", unit: "unit" }],
            steps: ["Exprimir"],
          },
        ],
      }),
    );
    await click(dialog, "Añadir al borrador");
    const section = p.locator(".recipe-part");
    await paste(
      section,
      "Pegar ingredientes",
      "1 limón\nSal al gusto\n2-3 tomates",
    );
    await see(dialog, "Del catálogo");
    assert.deepEqual(
      await dialog
        .locator("select")
        .evaluateAll((nodes) => nodes.map((n) => n.value)),
      ["unit", "taste", "pending"],
    );
    await dialog.getByLabel("Ingrediente 3", { exact: true }).fill("Tomates");
    await click(dialog, "Añadir al borrador");
    await paste(section, "Pegar pasos", "1. Mezclar\n2) Servir");
    await click(dialog, "Añadir al borrador");
    await click(p, "Guardar receta");
    await see(p, "Pendientes: 5");
    await p.reload();
    await click(p, "Recetas");
    await p.getByText("Pollo al limón", { exact: true }).click();
    await p.getByLabel("Porciones para servir").fill("6");
    for (const text of [
      "Pollo · 3/2 kg",
      "Limón · 3/2 Unidades",
      "Limón · 3 Unidades",
      "Sal · Al gusto",
      "Tomates · Cantidad pendiente",
    ])
      await see(p, text);
    await c.setOffline(false);
    await see(p, "Sincronizado");
    const other = await browser.newContext();
    other.setDefaultTimeout(7500);
    await login(other, credentials, false);
    const q = await other.newPage();
    await q.goto(url);
    await click(q, "Recetas");
    await q.getByText("Pollo al limón", { exact: true }).click();
    await see(q, "Mezclar");
    await click(q, "Editar");
    const part = q.locator(".recipe-part");
    await part.getByLabel("Nombre de la sección").fill("Salsa fresca");
    await part.getByLabel("Paso 3", { exact: true }).fill("Servir frío");
    await click(q, "Guardar receta");
    await see(q, "Servir frío");
    await see(q, "Sincronizado");
    await p.reload();
    await see(p, "Sincronizado");
    await click(p, "Recetas");
    await p.getByText("Pollo al limón", { exact: true }).click();
    await see(p, "Servir frío");
    await see(p, "Salsa fresca");
    await see(p, "Tomates · Cantidad pendiente");
    await other.close();
  },
);
