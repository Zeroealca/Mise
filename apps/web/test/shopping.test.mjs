import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
test(
  "F5 Chrome offline purchases, recalculation, A4, JSON copies and lost ack",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 90000 },
  async (t) => {
    const { url, c } = await fixture(t, 51572);
    const p = await c.newPage();
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const see = (name) => p.getByText(name, { exact: true }).first().waitFor();
    const input = (name) => p.getByLabel(name, { exact: true });
    await p.goto(url);
    await p.getByRole("button", { name: "Recetas", exact: true }).click();
    await see("Sincronizado");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    await click("Nueva receta");
    await input("Nombre de la receta").fill("Té de mañana");
    await input("Desayuno").check();
    await input("Merienda").check();
    await input("Buscar o crear ingrediente").fill("Limón");
    await click("Crear y añadir «Limón»");
    await input("Cantidad").fill("1/3");
    await input("Paso 1").fill(
      "Mezclar con agua fría. " + "Añadir limón. ".repeat(130),
    );
    await click("+ Agregar sección");
    await input("Nombre de la sección").fill("Infusión");
    for (let i = 0; i < 2; i++)
      await p
        .locator("form > .columns")
        .getByLabel("Mover a")
        .first()
        .selectOption({ label: "Infusión" });
    await click("Guardar receta");
    await see("Pendientes: 2");
    await click("Planes");
    await click("Nuevo plan");
    await input("Nombre del plan (opcional)").fill("Año completo");
    await input("Semanas").fill("52");
    await input("Almuerzo (0)").uncheck();
    await p
      .getByRole("combobox", { name: "Repetición" })
      .selectOption("ALLOW_REPEAT");
    await click("Generar plan");
    await click("Lista de compras y PDF");
    await p.getByRole("checkbox", { name: "Limón" }).click();
    await see("1 de 1 comprados");
    await p.getByText("Producto adicional", { exact: true }).click();
    await input("Producto").fill("Papel");
    await click("Añadir producto");
    await see("1 de 2 comprados");
    await click("Volver al plan");
    await click("Ajustar plan");
    await input("Personas").fill("4");
    await click("Guardar ajustes");
    await see("Pendientes: 6");
    await p.reload();
    await click("Planes");
    await click("Año completo");
    await click("Lista de compras y PDF");
    await see("0 de 2 comprados");
    await p.getByText(/Comprado 728\/3 .*Pendiente 728\/3/).waitFor();
    const requests = [];
    p.on("request", (r) => {
      if (!r.url().startsWith(url + "/assets/")) requests.push(r.url());
    });
    await p.evaluate(() => {
      window.print = () => {};
    });
    for (const mode of ["Plan completo", "Semana", "Día"]) {
      await p
        .getByRole("combobox", { name: "Alcance" })
        .selectOption({ label: mode });
      const start = performance.now();
      await click("Imprimir o guardar PDF");
      await p.locator("#print-plan").waitFor({ state: "attached" });
      assert.deepEqual(await p.locator("#print-plan h4").allTextContents(), [
        "Infusión",
        "Preparación",
      ]);
      const pdf = await p.pdf({
        preferCSSPageSize: true,
        ...(process.env.F5_PDF_DIR
          ? { path: process.env.F5_PDF_DIR + "/" + mode + ".pdf" }
          : {}),
      });
      console.log(
        mode,
        pdf.length,
        performance.now() - start,
        await p.evaluate(() => performance.memory?.usedJSHeapSize),
      );
      assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
      await p.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    }
    await p.getByText("Opciones de Limón", { exact: true }).click();
    await input("Total comprado g").fill("1/2");
    await click("Registrar compra");
    await p.getByText(/Comprado 1\/2 g · Pendiente 5\/6 g/).waitFor();
    await click("Excluir de esta lista");
    await see("0 de 0 comprados");
    await click("Volver a incluir");
    await see("0 de 1 comprados");
    await p.getByRole("button", { name: "Perfil y preferencias" }).click();
    await click("Respaldo JSON");
    const download = p.waitForEvent("download");
    await click("Exportar JSON");
    const path = await (await download).path();
    await p.locator("input[type=file]").setInputFiles(path);
    await click("Confirmar importación");
    await see("Copias guardadas localmente.");
    assert.deepEqual(requests, []);
    let lost,
      replayed = false;
    await p.route("**/sync/push", async (route) => {
      const op = route
        .request()
        .postDataJSON()
        .operations.find((r) => r.entity === "shopping");
      if (lost && op?.operationId === lost.operationId) {
        assert.deepEqual(op, lost);
        replayed = true;
      }
      if (op && !lost) {
        lost = op;
        await route.fetch();
        return route.abort();
      }
      return route.continue();
    });
    await c.setOffline(false);
    await p
      .getByText("Sincronizado", { exact: true })
      .first()
      .waitFor({ timeout: 35000 });
    assert.ok(lost && replayed);
    await p.reload();
    await click("Planes");
    await p.getByText("Año completo", { exact: true }).nth(1).waitFor();
    await click("Año completo");
    await click("Lista de compras y PDF");
    await see("0 de 2 comprados");
  },
);
