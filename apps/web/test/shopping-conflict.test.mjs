import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  options,
  setup,
  openList,
  amount,
  click,
  see,
} from "./shopping-fixture.mjs";

test(
  "F5-04 identifies the plan and both totals before resolving a purchase",
  options,
  async (t) => {
    const { p, c, browser, login, credentials, url } = await setup(t, 51607);
    const other = await browser.newContext();
    await login(other, credentials, false);
    const q = await other.newPage();
    await q.goto(url);
    await openList(q);
    await c.setOffline(true);
    await amount(p).fill("120");
    await click(p, "Registrar compra");
    await see(p, "Pendientes: 1");
    await amount(q).fill("160");
    await click(q, "Registrar compra");
    await q.getByText(/Comprado 160 g/).waitFor();
    await see(q, "Sincronizado");
    await c.setOffline(false);
    await see(p, "Conflicto");
    await click(p, "Perfil y preferencias");
    await click(p, "Revisar cambios y recuperación");
    const panel = p.locator("#recovery");
    assert.ok(await panel.evaluate((node) => node === document.activeElement));
    const text = await panel.innerText();
    assert.match(
      text,
      /Local: Pollo .*\d{4}-\d{2}-\d{2} .*Del plan Menú privado .*Comprado 120 .*g/,
    );
    assert.match(
      text,
      /Servidor: Pollo .*Del plan Menú privado .*Comprado 160 .*g/,
    );
    if (process.env.MISE_SHOPPING_SHOTS)
      await p.screenshot({
        path: process.env.MISE_SHOPPING_SHOTS + "/conflicto.png",
      });
    p.once("dialog", (d) => d.accept());
    await click(p, "Aceptar versión del servidor");
    await p
      .getByText(/Comprado 160 g/)
      .first()
      .waitFor();
    await see(p, "Pendientes: 0");
  },
);
