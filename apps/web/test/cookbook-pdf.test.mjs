import "../../api/test/setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument, PDFName } from "pdf-lib";
import { fixture } from "./recipe-fixture.mjs";
import { PrismaService } from "../../api/dist/database/prisma.module.js";
import { FixtureSync } from "../../api/test/scoped-sync.mjs";

test(
  "offline cookbook has a linked index, one card per recipe and shared side references",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 40000 },
  async (t) => {
    const { c, url, credentials } = await fixture(t, 51918);
    const db = new PrismaService();
    t.after(() => db.$disconnect());
    const user = await db.user.findUniqueOrThrow({
      where: { email: credentials.email },
    });
    const workspace = await db.workspace.findUniqueOrThrow({
      where: { personalOwnerId: user.id },
    });
    const uuid = () => crypto.randomUUID();
    const op = (entity, payload) => ({
      entity,
      payload,
      operationId: uuid(),
      aggregateId: uuid(),
      type: "create",
      format: 1,
      baseVersion: 0,
    });
    const catalog = [
      "Calabaza",
      "Aceite de oliva",
      "Sal",
      "Yogur natural",
      "Limón",
      "Arroz",
    ].map((name) =>
      op("ingredient", { name, normalizedName: name.toLowerCase() }),
    );
    const line = (i, quantity, unit, note = null) => ({
      ingredientId: catalog[i].aggregateId,
      quantity,
      unit,
      note,
      id: uuid(),
    });
    function recipe(name, ingredients, steps, extra) {
      return op("recipe", {
        name,
        categories: ["LUNCH"],
        portions: 2,
        calories: null,
        ingredients: ingredients.map((l, position) => ({ ...l, position })),
        steps: steps.map((instruction, position) => ({
          id: uuid(),
          instruction,
          position,
        })),
        ...extra,
      });
    }
    const sauce = recipe(
      "Salsa de yogur y limón",
      [line(3, "150", "g"), line(4, "1/2", "unit")],
      [
        "Ralla el limón y exprime el zumo.",
        "Mezcla con el yogur y reserva en frío.",
      ],
      { categories: [], isSide: true, calories: 65 },
    );
    const rice = recipe(
      "Arroz al vapor",
      [line(5, "120", "g")],
      ["Lava el arroz. Cocina a fuego suave hasta que esté tierno."],
      { categories: [], isSide: true },
    );
    const section = uuid();
    const soup = recipe(
      "Crema de calabaza asada",
      [
        line(0, "600", "g", "en cubos"),
        line(1, "1", "tbsp"),
        { ...line(2, null, "taste"), sectionId: section },
      ],
      [
        "Asa la calabaza con el aceite hasta que los bordes estén dorados.",
        "Tritura con un poco de agua caliente hasta conseguir una crema fina.",
        "Prueba y ajusta la sal antes de servir.",
      ],
      {
        sideIds: [sauce.aggregateId, rice.aggregateId],
        calories: 240,
        sections: [{ id: section, position: 0, name: "Para servir" }],
      },
    );
    soup.payload.steps[2].sectionId = section;
    const long = recipe(
      "Verduras al horno",
      [line(0, "300", "g")],
      [
        "Corta las verduras. ".repeat(92).trim(),
        "Cocina a 180 °C. ".repeat(90).trim(),
        "Termina con za’atar y ⅓ de limón.",
      ],
      { sideIds: [sauce.aggregateId] },
    );
    const results = await new FixtureSync(db).push(user.id, workspace.id, [
      ...catalog,
      sauce,
      rice,
      soup,
      long,
    ]);
    assert.ok(results.every((r) => r.status === "applied"));
    const p = await c.newPage();
    await p.goto(url);
    await p.getByText("Sincronizado", { exact: true }).first().waitFor();
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    await p.reload();
    await p.getByRole("button", { name: "Recetas", exact: true }).click();
    await p.getByLabel("Buscar por nombre o ingrediente").fill("Crema");
    await p.setViewportSize({ width: 320, height: 700 });
    const card = p
      .locator(".recipe-tile")
      .filter({ hasText: soup.payload.name });
    await card.locator("summary").click();
    assert.ok(await card.getByLabel("Almuerzo").isDisabled());
    await card.getByLabel("Desayuno").click();
    await card.getByText("Almuerzo · Desayuno").waitFor();
    await card.getByLabel("Almuerzo").click();
    await card
      .locator(".eyebrow")
      .filter({ hasText: /^Desayuno$/ })
      .waitFor();
    await card.getByLabel("Almuerzo").click();
    await card.getByText("Desayuno · Almuerzo").waitFor();
    await p.reload();
    await p.getByRole("button", { name: "Recetas", exact: true }).click();
    await p.getByLabel("Mostrar acompañamientos").check();
    const side = p
      .locator(".recipe-tile")
      .filter({ hasText: rice.payload.name });
    await side.waitFor();
    assert.equal(await side.locator("summary").count(), 0);
    await p.getByLabel("Mostrar acompañamientos").uncheck();
    await p
      .getByRole("combobox", { name: "Categoría" })
      .selectOption("BREAKFAST");
    await card.getByText("Desayuno · Almuerzo").waitFor();
    assert.equal(await p.locator(".recipe-tile").count(), 1);
    const next = p.waitForEvent("download", { timeout: 10000 });
    await p.getByRole("button", { name: "Descargar recetario PDF" }).click();
    const download = await next;
    assert.match(download.suggestedFilename(), /\.pdf$/);
    const file = await download.path();
    if (process.env.MISE_COOKBOOK_SAMPLE)
      await download.saveAs(process.env.MISE_COOKBOOK_SAMPLE);
    const pdf = await PDFDocument.load(await readFile(file));
    const pages = pdf.getPages();
    assert.ok(pages.length >= 6);
    const destinations = (page) =>
      page.node
        .Annots()
        .asArray()
        .map((ref) =>
          pdf.context.lookup(ref).lookup(PDFName.of("Dest")).get(0).toString(),
        );
    const index = destinations(pages[0]);
    assert.equal(new Set(index).size, 4);
    assert.deepEqual(destinations(pages[1]), [
      index[3],
      index[2],
      pages[0].ref.toString(),
    ]);
    assert.equal(destinations(pages[2])[0], index[3]);
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  },
);
