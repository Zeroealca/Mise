import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fixture } from "./recipe-fixture.mjs";
import { waiting, untilTrue } from "./observe.mjs";
const bundle = (p) =>
  p.locator("script[type=module][src]").first().getAttribute("src");
for (const n of [1, 2])
  test(
    "real build transition with offline outbox, tabs " + n,
    { timeout: 45000 },
    async (t) => {
      let root = resolve(process.env.MISE_PREVIOUS_DIST);
      const { url, c } = await fixture(t, 51860 + n, () => root);
      const tabs = [];
      for (let i = 0; i < n; i++) {
        const page = await c.newPage();
        tabs.push(page);
        await page.goto(url);
        await page.getByText("Sincronizado", { exact: true }).waitFor();
        await page.evaluate(async () => {
          await navigator.serviceWorker.ready;
        });
      }
      const p = tabs[0],
        q = tabs.at(-1);
      const old = await bundle(p);
      const click = (page, name) =>
        page.getByRole("button", { name, exact: true }).click();
      await click(q, "Recetas");
      await click(q, "Nueva receta");
      const field = q.getByLabel("Nombre de la receta");
      await field.fill("Trabajo local");
      await q.getByLabel("Desayuno").check();
      root = resolve("apps/web/dist");
      await p.evaluate(async () => {
        await (await navigator.serviceWorker.ready).update();
      });
      await untilTrue(() => waiting(p));
      await c.setOffline(true);
      await click(p, "Actualizar Mise");
      await p.getByText(/Actualización aplazada/).waitFor();
      await p.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
      await p.getByText(/Actualización aplazada/).waitFor();
      assert.equal(await field.inputValue(), "Trabajo local");
      if (process.env.MISE_AUTO_RETRY) await click(q, "Guardar receta");
      else
        await q
          .getByRole("button", { name: "Guardar receta", exact: true })
          .press("Enter");
      await q.getByText("Pendientes: 1", { exact: true }).waitFor();
      const reloads = tabs.map(() => 0);
      tabs.forEach((tab, i) => tab.on("domcontentloaded", () => reloads[i]++));
      if (!process.env.MISE_AUTO_RETRY) await click(p, "Actualizar Mise");
      for (const tab of tabs) {
        await tab.waitForFunction(
          (old) =>
            document
              .querySelector("script[type=module][src]")
              ?.getAttribute("src") !== old,
          old,
          { timeout: 15000 },
        );
        await tab.getByText("Pendientes: 1", { exact: true }).waitFor();
        assert.notEqual(await bundle(tab), old);
        assert.equal(await waiting(tab), false);
        await click(tab, "Recetas");
        await tab.getByText("Trabajo local", { exact: true }).first().waitFor();
      }
      assert.deepEqual(
        reloads,
        tabs.map(() => 1),
      );
    },
  );
