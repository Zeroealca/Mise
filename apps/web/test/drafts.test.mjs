import assert from "node:assert/strict";
import "../../api/test/setup.mjs";
import test from "node:test";
import { fixture } from "./recipe-fixture.mjs";
test(
  "Offline draft survives reload, synchronizes and becomes eligible when complete",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 45000 },
  async (t) => {
    const { url, c, browser, credentials, login } = await fixture(t, 51574);
    const p = await c.newPage();
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    const field = (name) => p.getByLabel(name, { exact: true });
    const see = (name) => p.getByText(name, { exact: true }).first().waitFor();
    await p.goto(url);
    await p.getByRole("button", { name: "Recetas", exact: true }).click();
    await see("Sincronizado");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    await click("Nueva receta");
    await field("Nombre de la receta").fill("Plato de prueba");
    await field("Almuerzo").check();
    await click("Guardar receta");
    await see(/Borrador · Información pendiente de ingredientes, preparación/);
    await p.reload();
    await p.getByRole("button", { name: "Recetas", exact: true }).click();
    await p.getByText("Plato de prueba", { exact: true }).click();
    await click("Editar");
    await field("Buscar o crear ingrediente").fill("Cebolla");
    await click("Crear y añadir «Cebolla»");
    await p.getByRole("combobox", { name: "Unidad" }).selectOption("pending");
    await click("Añadir paso");
    await field("Paso 1").fill("Picar");
    await click("Guardar receta");
    await see(/Borrador · Información pendiente de cantidades/);
    await click("Planes");
    await click("Nuevo plan");
    await field("Almuerzo (0)").waitFor();
    await c.setOffline(false);
    await see("Sincronizado");
    const other = await browser.newContext();
    await login(other, credentials, false);
    const q = await other.newPage();
    q.setDefaultTimeout(7500);
    await q.goto(url);
    await q.getByRole("button", { name: "Recetas", exact: true }).click();
    await q.getByText("Plato de prueba", { exact: true }).click();
    await q.getByText(/Cantidad pendiente/).waitFor();
    await q.getByRole("button", { name: "Editar", exact: true }).click();
    await q.getByRole("combobox", { name: "Unidad" }).selectOption("unit");
    await q.getByLabel("Cantidad", { exact: true }).fill("1/2");
    await q.getByRole("button", { name: "Guardar receta" }).click();
    await q.getByText(/1\/2 Unidades/).waitFor();
    await q.getByRole("button", { name: "Planes", exact: true }).click();
    await q.getByRole("button", { name: "Nuevo plan" }).click();
    await q.getByLabel("Almuerzo (1)", { exact: true }).waitFor();
    await other.close();
  },
);

test(
  "F4.2 imported meal with review text can be completed and synced",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 45000 },
  async (t) => {
    const { url, c, credentials } = await fixture(t, 51575);
    const { PrismaService } =
      await import("../../api/dist/database/prisma.module.js");
    const { runImport } = await import("../../api/dist/import/run.js");
    const db = new PrismaService();
    t.after(() => db.$disconnect());
    const { id } = await db.user.findUniqueOrThrow({
      where: { email: credentials.email },
    });
    const workspace = await db.workspace.findUniqueOrThrow({
      where: { personalOwnerId: id },
    });
    const result = await runImport(
      db,
      workspace.id,
      {
        format: "mise-import-staging-v1",
        recipes: [
          {
            source: { sheet: "Demo", row: 1 },
            name: "Ficha de ensayo",
            category: "DINNER",
            ingredientsRaw: "1 tomate\nSal o pimienta",
            preparationRaw: null,
          },
        ],
      },
      true,
    );
    assert.equal(result.pending, 1);
    const p = await c.newPage();
    await p.goto(url);
    await p.getByRole("button", { name: "Recetas", exact: true }).click();
    await p.getByText("Ficha de ensayo", { exact: true }).click();
    await p.getByText("Sal o pimienta", { exact: true }).waitFor();
    await p.getByRole("button", { name: "Editar", exact: true }).click();
    await p.getByLabel(/Información por revisar/).fill("");
    await p.getByRole("button", { name: "Añadir paso" }).click();
    await p.getByLabel("Paso 1", { exact: true }).fill("Cortar");
    await p.getByRole("button", { name: "Guardar receta" }).click();
    await p.getByText("Cortar", { exact: true }).waitFor();
    await p.getByText("Sincronizado", { exact: true }).first().waitFor();
    const saved = await db.recipe.findFirstOrThrow({
      where: { workspaceId: workspace.id },
      include: { steps: true },
    });
    assert.equal(saved.pendingReview, null);
    assert.equal(saved.steps[0].instruction, "Cortar");
    assert.equal(saved.version, 2);
  },
);
