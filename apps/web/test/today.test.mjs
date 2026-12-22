import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import { generate, calendar } from "@mise/validation";

test(
  "F6.1 local day, overlapping plans, snapshots, navigation and offline shopping",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 150000 },
  async (t) => {
    const { url, c, browser } = await fixture(t, 51597);
    const p = await c.newPage();
    const dir = process.env.F61_SHOTS;
    async function capture(name, page = p) {
      if (!dir) return;
      console.log(name);
      for (const [width, height] of [
        [360, 800],
        [390, 844],
        [768, 1024],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height });
        for (const colorScheme of ["light", "dark"]) {
          await page.emulateMedia({ colorScheme });
          await page.evaluate(() => document.fonts.ready.then(() => true));
          await page.waitForTimeout(220);
          await page.screenshot({
            path: dir + "/" + width + "/" + colorScheme + "/" + name + ".png",
          });
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            name + " " + width,
          );
        }
      }
    }
    if (dir) {
      const guest = await browser.newPage();
      await guest.goto(url);
      await guest.getByText("Crea tu cuenta").waitFor();
      await capture("01-ingreso", guest);
      await guest.getByText("Crea tu cuenta").click();
      await guest.getByLabel("Nombre").waitFor();
      await capture("02-registro", guest);
      await guest.close();
    }
    const access = await (
      await c.request.get(url + "/api/workspaces/access", {
        headers: { "x-mise-sync": "3" },
      })
    ).json();
    const uuid = () => crypto.randomUUID();
    const create = (entity, payload) => ({
      entity,
      aggregateId: uuid(),
      payload,
      type: "create",
      baseVersion: 0,
      format: 1,
      operationId: uuid(),
    });
    async function push(...operations) {
      const r = await c.request.post(url + "/api/sync/push", {
        headers: {
          origin: url,
          "x-mise-sync": "3",
          "x-mise-context": access.context,
          ...(operations[0].entity === "plan" ? { "x-mise-plan": "1" } : {}),
        },
        data: {
          operations,
          membershipId: access.workspace.membershipId,
          workspaceId: access.workspace.id,
        },
      });
      assert.equal(r.status(), 200);
      for (const result of await r.json())
        assert.equal(result.status, "applied");
    }
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    const see = (name) => p.getByText(name, { exact: true }).first().waitFor();
    const sync = async () => {
      await click("Perfil y preferencias");
      await click("Sincronizar ahora");
      await see("Sincronizado");
    };
    const clock = new Date();
    clock.setHours(12, 0, 0, 0);
    const today = await p.evaluate(() =>
      new Date().toLocaleDateString("sv-SE"),
    );
    await p.goto(url);
    await see("Sincronizado");
    await see("Todavía no tienes un menú para hoy");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await capture("03-sin-plan");
    for (const width of [360, 1440]) {
      await p.setViewportSize({ width, height: 800 });
      const nav = p.getByRole("navigation", { name: "Principal" });
      assert.equal(await nav.locator("[aria-current]").innerText(), "Hoy");
      const rect = await nav.boundingBox();
      assert.ok(
        width === 360 ? rect.y > 650 : rect.width < 300 && rect.height === 800,
      );
    }
    const items = [
      [
        "Verde",
        "Bolón de verde con queso",
        "BREAKFAST",
        320,
        "Cocina el verde, májalo y forma bolones con el queso.",
      ],
      [
        "Corvina",
        "Encocado de corvina con arroz y patacones",
        "LUNCH",
        510,
        "Dora la corvina y termina la cocción en leche de coco.",
      ],
      [
        "Yuca",
        "Pan de yuca",
        "DINNER",
        null,
        "Amasa, forma bollitos y hornea hasta dorar.",
      ],
    ];
    const sources = [];
    for (const [food, name, meal, calories, instruction] of items) {
      const ingredient = create("ingredient", {
        name: food,
        normalizedName: food.toLowerCase(),
      });
      const recipe = create("recipe", {
        name,
        categories: [meal],
        portions: 2,
        calories,
        ingredients: [
          {
            id: uuid(),
            ingredientId: ingredient.aggregateId,
            position: 0,
            unit: "g",
            quantity: "250",
            note: null,
          },
        ],
        steps: [{ id: uuid(), position: 0, instruction }],
      });
      await push(ingredient, recipe);
      sources.push({
        ...recipe.payload,
        recipeId: recipe.aggregateId,
        version: 1,
        names: [food],
      });
    }
    const plan = (name, start, meals) =>
      create(
        "plan",
        generate(
          { name, start, weeks: 1, people: 3, meals, rule: "ALLOW_REPEAT" },
          sources,
          Math.random,
          uuid,
        ),
      );
    const partial = plan("Desayunos de la Sierra", calendar(today, 1), [
      "BREAKFAST",
    ]);
    await push(partial);
    await sync();
    await p.getByText(/Próximo plan/).waitFor();
    await capture("04-futuro");
    const full = plan(
      "Semana en familia",
      today,
      items.map((row) => row[2]),
    );
    await push(full);
    await sync();
    await see(items[0][1]);
    assert.deepEqual(await p.locator(".meals h3").allTextContents(), [
      "Desayuno",
      "Almuerzo",
      "Merienda",
    ]);
    assert.doesNotMatch(
      await p.locator(".meals article").last().innerText(),
      /kcal/,
    );
    await capture("05-hoy");
    await click("Perfil y preferencias");
    await capture("06-perfil");
    const theme = p.getByLabel("Apariencia");
    await theme.selectOption("dark");
    await p.keyboard.press("Escape");
    await p.reload();
    await see("Sincronizado");
    assert.equal(
      await p.evaluate(
        () => getComputedStyle(document.documentElement).colorScheme,
      ),
      "dark",
    );
    await click("Perfil y preferencias");
    await theme.selectOption("light");
    await theme.selectOption("system");
    await p.keyboard.press("Escape");
    await click("Recetas");
    await see(items[0][1]);
    await capture("07-recetas");
    await p.getByText(items[0][1], { exact: true }).click();
    await see("Editar");
    await capture("08-detalle");
    await click("Editar");
    const field = p.getByLabel("Nombre de la receta");
    await field.waitFor();
    await capture("09-editor");
    await field.fill("Bolón de verde casero");
    let warned = false;
    p.once("dialog", async (d) => {
      warned = true;
      await d.dismiss();
    });
    await click("Hoy");
    assert.ok(warned);
    assert.equal(await field.inputValue(), "Bolón de verde casero");
    await click("Guardar receta");
    await see("Bolón de verde casero");
    await see("Sincronizado");
    await click("Ingredientes");
    await see("Catálogo de ingredientes");
    await capture("10-ingredientes");
    await click("Planes");
    await see("Semana en familia");
    await capture("11-planes");
    await click("Hoy");
    await see(items[0][1]);
    await p.locator(".meals summary").first().click();
    await p.getByText(/Verde · 375 g/).waitFor();
    await capture("12-ficha");
    const requests = [];
    p.on("request", (r) => requests.push(new URL(r.url()).pathname));
    await click("Compras");
    const range = p.getByLabel("Alcance");
    await range.selectOption({ label: "Día" });
    await p.getByText("Opciones de Verde", { exact: true }).waitFor();
    await click("Hoy");
    await click("Lista de compras");
    assert.equal(await range.inputValue(), "Día");
    await p.getByText("Opciones de Verde", { exact: true }).waitFor();
    await capture("13-compras");
    assert.deepEqual(
      requests.filter((r) => r.startsWith("/api/")),
      [],
    );
    console.log("Hoy/Compras", requests);
    await click("Hoy");
    await see("Pendientes: 0");
    await p.route("**/api/**", (r) => r.fulfill({ status: 503 }));
    await click("Perfil y preferencias");
    await click("Sincronizar ahora");
    await see("Servidor temporalmente no disponible");
    await see(items[0][1]);
    await capture("14-servidor");
    await c.setOffline(true);
    await p.unroute("**/api/**");
    await p.reload();
    await see("Sin conexión");
    await see(items[0][1]);
    await capture("15-offline");
    await click("Compras");
    await p.getByRole("checkbox", { name: "Verde" }).click();
    await see("Pendientes: 1");
    await capture("16-pendientes");
    await click("Hoy");
    async function day(offset) {
      const date = new Date(clock);
      date.setDate(date.getDate() + offset);
      await p.clock.setFixedTime(date);
      await p.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    }
    await day(1);
    const menu = p.getByLabel("Menú de hoy");
    await menu.waitFor();
    assert.equal(await menu.inputValue(), "");
    await capture("17-varios");
    await menu.selectOption(partial.aggregateId);
    await see(items[0][1]);
    assert.equal(await p.locator(".meals article").count(), 1);
    await capture("18-parcial");
    await day(0);
    await see(items[1][1]);
    await day(365);
    await p.reload();
    await p
      .getByText(/Tu sesión venció|Sesión que requiere autenticación/)
      .first()
      .waitFor();
    assert.equal(await p.locator(".meals").count(), 0);
    await capture("19-vencida");
  },
);
