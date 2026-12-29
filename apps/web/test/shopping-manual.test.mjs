import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  options,
  setup,
  openList,
  click,
  field,
  see,
  amount,
} from "./shopping-fixture.mjs";
const manual = (p) =>
  p.locator("article").filter({ hasText: "· Manual" }).first();
const input = (p, name) => manual(p).locator('input[name="' + name + '"]');
const values = (p) =>
  manual(p)
    .locator("form")
    .last()
    .evaluate((f) => Object.fromEntries(new FormData(f)));
const open = (p) => manual(p).locator("summary").click();
async function pair(t, port, remote = false) {
  const env = await setup(t, port);
  const { p, c, url, browser, login, credentials } = env;
  await p.getByText("Producto adicional", { exact: true }).click();
  await field(p, "Producto").fill("Aceite");
  await field(p, "Cantidad opcional").fill("2");
  await field(p, "Unidad opcional").fill("L");
  await click(p, "Añadir producto");
  await see(p, "Opciones de Aceite");
  await see(p, "Sincronizado");
  const device = remote ? await browser.newContext() : c;
  if (remote) await login(device, credentials, false);
  const q = await device.newPage();
  await q.goto(url);
  await openList(q);
  for (const page of [p, q]) await open(page);
  if (!remote) await c.setOffline(true);
  return { ...env, q };
}
test(
  "F5-05 offline manual fields and partial proposal survive another purchase and reconnect",
  options,
  async (t) => {
    const { p, q, c } = await pair(t, 51601);
    for (const v of ["500", "650"]) {
      await amount(q).fill(v);
      await click(
        q.locator("article").filter({ hasText: "Opciones de Pollo" }),
        "Registrar compra",
      );
      await p.getByText(new RegExp("Comprado " + v + " g")).waitFor();
    }
    await input(p, "quantity").fill("3");
    await input(p, "note").fill("Botella retornable");
    await input(p, "amount").fill("1/2");
    const proposal = {
      name: "Aceite",
      quantity: "3",
      unit: "L",
      note: "Botella retornable",
    };
    assert.deepEqual(await values(p), proposal);
    await input(q, "amount").fill("1");
    await click(manual(q), "Registrar compra");
    await manual(p)
      .getByText(/Comprado 1 L/)
      .waitFor();
    assert.equal(await input(p, "amount").inputValue(), "1/2");
    assert.deepEqual(await values(p), proposal);
    await see(p, "Pendientes: 3");
    await click(p, "Guardar producto");
    await see(p, "Pendientes: 4");
    await manual(q)
      .getByText(/3 L · Comprado 1 L · Pendiente 2 L · Botella retornable/)
      .waitFor();
    await c.setOffline(false);
    await see(p, "Pendientes: 0");
    assert.deepEqual(await values(p), proposal);
    assert.equal(await input(p, "amount").inputValue(), "1/2");
  },
);
async function decide(p, name, accept, pattern) {
  const dialog = p.waitForEvent("dialog");
  const action = click(p, name);
  const d = await dialog;
  const message = d.message();
  if (accept) await d.accept();
  else await d.dismiss();
  await action;
  assert.match(message, pattern);
}
test(
  "F5.2 divergent fields require review, including subsequent edits, and deletion preserves the proposal",
  options,
  async (t) => {
    const { p, q } = await pair(t, 51602);
    for (const [k, a, b] of [
      ["name", "Oliva", "Girasol"],
      ["quantity", "3", "5"],
      ["note", "Retornable", "Grande"],
    ]) {
      await input(p, k).fill(a);
      await input(q, k).fill(b);
    }
    const proposal = await values(p);
    await click(q, "Guardar producto");
    await see(p, "Opciones de Girasol");
    assert.deepEqual(await values(p), proposal);
    await decide(
      p,
      "Guardar producto",
      false,
      /Girasol · 5 L · Grande[\s\S]*Oliva · 3 L · Retornable/,
    );
    await see(p, "Pendientes: 1");
    assert.deepEqual(await values(p), proposal);
    await input(q, "note").fill("Otra");
    await click(q, "Guardar producto");
    await manual(p).locator("p").first().filter({ hasText: /Otra/ }).waitFor();
    await decide(p, "Guardar producto", true, /Otra/);
    await see(q, "Opciones de Oliva");
    assert.deepEqual(await values(q), proposal);
    await input(p, "note").fill("Propuesta privada");
    await decide(q, "Eliminar producto", true, /Oliva/);
    await p.getByText(/Producto eliminado.*Propuesta privada/).waitFor();
    assert.equal(await manual(p).count(), 0);
    await click(p, "Descartar cambios");
    assert.equal(await p.getByText(/Propuesta privada/).count(), 0);
    await see(p, "Pendientes: 4");
  },
);
test(
  "F5.2 a pending unit change cannot reinterpret a concurrent purchase or replace a different measure",
  options,
  async (t) => {
    const { p, q } = await pair(t, 51603);
    await input(p, "unit").fill("ml");
    await input(q, "amount").fill("1/3");
    await click(manual(q), "Registrar compra");
    await manual(p)
      .getByText(/Comprado 1\/3 L/)
      .waitFor();
    await decide(p, "Guardar producto", false, /1\/3 L[\s\S]*reinicia/);
    assert.equal(await input(p, "unit").inputValue(), "ml");
    await click(p, "Descartar cambios");
    assert.equal(await input(p, "unit").inputValue(), "L");
    await input(p, "quantity").fill("4");
    await input(q, "unit").fill("ml");
    await decide(q, "Guardar producto", true, /reinicia/);
    await manual(p)
      .getByText(/Comprado 0 ml/)
      .waitFor();
    await decide(p, "Guardar producto", false, /2 ml[\s\S]*4 L/);
    assert.equal(await input(p, "quantity").inputValue(), "4");
    await click(p, "Descartar cambios");
    assert.equal(await input(p, "unit").inputValue(), "ml");
  },
);
test(
  "F5.2 name and new product survive filters, sorting, independent checks and plan recalculation",
  options,
  async (t) => {
    const { p, q } = await pair(t, 51604);
    const create = p
      .locator("details")
      .filter({ hasText: "Producto adicional" })
      .last()
      .locator("input[name=name]");
    await create.fill("Pan");
    await input(p, "name").fill("Zumo");
    await q.getByRole("checkbox", { name: "Sal", exact: true }).click();
    await see(p, "1 de 3 comprados");
    assert.equal(await input(p, "name").inputValue(), "Zumo");
    await p
      .getByRole("combobox", { name: "Mostrar" })
      .selectOption("Pendientes");
    await manual(q).getByRole("checkbox").click();
    await manual(p).waitFor({ state: "detached" });
    await p.getByRole("combobox", { name: "Mostrar" }).selectOption("Todos");
    await open(p);
    assert.equal(await input(p, "name").inputValue(), "Zumo");
    await click(q, "Volver al plan");
    await click(q, "Ajustar plan");
    await field(q, "Personas").fill("4");
    await click(q, "Guardar ajustes");
    await p.getByText(/8\/5 kg/).waitFor();
    assert.equal(await input(p, "name").inputValue(), "Zumo");
    await click(p, "Guardar producto");
    await see(p, "Opciones de Zumo");
    assert.match(await p.locator("article").last().innerText(), /Zumo/);
    assert.equal(await create.inputValue(), "Pan");
    await manual(p)
      .getByText(/Comprado 2 L/)
      .waitFor();
  },
);
test(
  "F5.2 remote pull merges disjoint edits and exact bought amounts with one shopping push",
  options,
  async (t) => {
    const { p, q } = await pair(t, 51605, true);
    const ops = [];
    p.on("request", (r) => {
      if (r.url().endsWith("/sync/push"))
        ops.push(...r.postDataJSON().operations);
    });
    await input(p, "quantity").fill("3");
    await input(p, "note").fill("Botella");
    await input(q, "name").fill("Vinagre");
    await click(q, "Guardar producto");
    await see(q, "Opciones de Vinagre");
    await see(q, "Sincronizado");
    await open(q);
    await open(q);
    await input(q, "amount").fill("1/3");
    await click(manual(q), "Registrar compra");
    await manual(q)
      .getByText(/Comprado 1\/3 L/)
      .waitFor();
    await see(q, "Sincronizado");
    await p.getByRole("button", { name: "Perfil y preferencias" }).click();
    await click(p, "Sincronizar ahora");
    await manual(p)
      .getByText(/Comprado 1\/3 L/)
      .waitFor();
    assert.equal(await input(p, "note").inputValue(), "Botella");
    assert.equal(ops.length, 0);
    await click(p, "Guardar producto");
    await manual(p)
      .locator("p")
      .first()
      .filter({ hasText: /Botella/ })
      .waitFor();
    await see(p, "Sincronizado");
    assert.equal(ops.length, 1);
    assert.equal(ops[0].entity, "shopping");
    assert.equal(ops[0].baseVersion, 3);
    assert.equal(ops[0].payload.bought, "1/3");
    assert.ok(!("snapshots" in ops[0].payload));
    await q.getByRole("button", { name: "Perfil y preferencias" }).click();
    await click(q, "Sincronizar ahora");
    await manual(q)
      .locator("p")
      .first()
      .filter({ hasText: /Botella/ })
      .waitFor();
    assert.deepEqual(await values(q), {
      name: "Vinagre",
      quantity: "3",
      unit: "L",
      note: "Botella",
    });
    await t.test(
      "V83-02 opening the total before the rename receipt keeps the exact proposal",
      async () => {
        const held = Promise.withResolvers();
        const release = Promise.withResolvers();
        await q.route(
          "**/sync/push",
          async (route) => {
            const response = await route.fetch();
            assert.ok(response.ok());
            held.resolve();
            await release.promise;
            await route.fulfill({ response });
          },
          { times: 1 },
        );
        await input(q, "name").fill("Vinagre blanco");
        await click(q, "Guardar producto");
        await see(q, "Opciones de Vinagre blanco");
        await held.promise;
        await open(q);
        await open(q);
        await input(q, "amount").fill("2/3");
        release.resolve();
        await see(q, "Sincronizado");
        assert.equal(await input(q, "amount").inputValue(), "2/3");
        await click(manual(q), "Registrar compra");
        await manual(q)
          .getByText(/Comprado 2\/3 L/)
          .waitFor();
        assert.equal(
          await manual(q)
            .getByText(/La compra cambió/)
            .count(),
          0,
        );
      },
    );
  },
);
