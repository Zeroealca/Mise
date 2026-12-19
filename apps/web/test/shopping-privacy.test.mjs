import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  options,
  setup,
  observe,
  documentReady,
  click,
  field,
  see,
  assertClean,
  print,
  openList,
} from "./shopping-fixture.mjs";
test(
  "F5.1 print without afterprint cannot cross logout and account change",
  options,
  async (t) => {
    const { p } = await setup(t, 51581);
    await p.getByText("Producto adicional", { exact: true }).click();
    await field(p, "Producto").fill("Aceite");
    await click(p, "Añadir producto");
    await p.getByText("Opciones de Aceite", { exact: true }).click();
    await see(p, "Sincronizado");
    const note = p
      .locator("article")
      .filter({ hasText: "Opciones de Aceite" })
      .locator("input[name=note]");
    await note.fill("Nota privada");
    const warning = p.waitForEvent("dialog");
    await p.getByRole("button", { name: "Perfil y preferencias" }).click();
    const attempt = click(p, "Cerrar sesión");
    const dialog = await warning;
    await dialog.dismiss();
    await attempt;
    assert.match(dialog.message(), /sin guardar/);
    assert.equal(await note.inputValue(), "Nota privada");
    await observe(p);
    await print(p);
    await p.locator("#print-plan").waitFor({ state: "attached" });
    p.once("dialog", (d) => d.accept());
    await p.getByRole("button", { name: "Perfil y preferencias" }).click();
    await click(p, "Cerrar sesión");
    await p.getByText("Crea tu cuenta").click();
    await field(p, "Nombre").fill("Bea");
    await field(p, "Correo electrónico").fill(
      crypto.randomUUID() + "@example.org",
    );
    await field(p, "Contraseña (mínimo 8 caracteres)").fill(
      crypto.randomUUID(),
    );
    await click(p, "Crear cuenta");
    await see(p, "Hola, Bea");
    assert.equal(await p.locator("input[name=note]").count(), 0);
    await p.emulateMedia({ media: "print" });
    await assertClean(p);
  },
);
test(
  "F5.1 repeated print, late events and offline logout across tabs",
  options,
  async (t) => {
    const { p, c, url } = await setup(t, 51583);
    const q = await c.newPage();
    await q.goto(url);
    await openList(q);
    await c.setOffline(true);
    await observe(q);
    await documentReady(q);
    await q.evaluate(() => {
      window.oldPrint = document.querySelector("#print-plan");
    });
    await documentReady(q);
    assert.deepEqual(
      await q.evaluate(() => {
        dispatchEvent(new Event("afterprint"));
        return [
          window.oldPrint.isConnected,
          window.printCount,
          document.querySelectorAll("#print-plan").length,
        ];
      }),
      [false, 2, 1],
    );
    // Resume in the page after a cancelled dialog that emitted no afterprint.
    await q.keyboard.press("Escape");
    assert.equal(await q.locator("#print-plan").count(), 0);
    await documentReady(q);
    await p.getByRole("button", { name: "Perfil y preferencias" }).click();
    await click(p, "Cerrar sesión");
    await q
      .getByText(/Acceso local bloqueado|primer acceso requiere conexión/i)
      .first()
      .waitFor();
    await assertClean(q);
  },
);
test(
  "F5.1 delayed print module cannot publish after changing identity",
  options,
  async (t) => {
    const { browser, credentials, login, url } = await setup(t, 51584);
    const device = await browser.newContext({ serviceWorkers: "block" });
    await login(device, credentials, false);
    const q = await device.newPage();
    await q.goto(url);
    await openList(q);
    await observe(q);
    await q.getByText("Producto adicional", { exact: true }).click();
    await field(q, "Nota opcional").fill("Nota privada");
    const held = Promise.withResolvers();
    const release = Promise.withResolvers();
    await q.route("**/assets/print-*.js", async (route) => {
      held.resolve();
      await release.promise;
      await route.continue();
    });
    await print(q);
    await held.promise;
    await login(device, {
      ...credentials,
      name: "Bea",
      email: crypto.randomUUID() + "@example.org",
    });
    await q.evaluate(() => dispatchEvent(new Event("focus")));
    await see(q, "Hola, Bea");
    const loaded = q.waitForEvent("requestfinished", (r) =>
      r.url().includes("/assets/print-"),
    );
    release.resolve();
    await loaded;
    await q.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    assert.equal(await q.evaluate(() => window.printCount), 0);
    assert.equal(await q.locator("input[name=note]").count(), 0);
    await assertClean(q);
  },
);
