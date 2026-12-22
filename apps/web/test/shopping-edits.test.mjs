import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  options,
  setup,
  amount,
  openList,
  click,
  field,
  see,
  button,
} from "./shopping-fixture.mjs";
test(
  "F5.1 two offline tabs retain a divergent total and require an explicit decision",
  options,
  async (t) => {
    const { p, c, url } = await setup(t, 51582);
    const q = await c.newPage();
    await q.goto(url);
    await openList(q);
    await c.setOffline(true);
    await amount(p).fill("200");
    await amount(q).fill("500");
    await click(q, "Registrar compra");
    await p.getByText(/Comprado 500 g/).waitFor();
    await click(p, "Registrar compra");
    await see(p, "Aplicar mi cantidad");
    assert.match(await p.locator("body").innerText(), /Comprado 500 g/);
    assert.equal(await amount(p).inputValue(), "200");
    await click(p, "Aplicar mi cantidad");
    await q.getByText(/Comprado 200 g/).waitFor();
  },
);

test(
  "F5.1 device pull, successive revisions and explicit choice keep totals independent",
  options,
  async (t) => {
    const { p, browser, login, credentials, url } = await setup(t, 51588);
    const other = await browser.newContext();
    await login(other, credentials, false);
    const q = await other.newPage();
    await q.goto(url);
    await openList(q);
    const pushes = [];
    p.on("request", (r) => {
      if (r.url().endsWith("/sync/push"))
        pushes.push(r.postDataJSON().operations);
    });
    await amount(p).fill("200");
    async function remote(value) {
      await amount(q).fill(value);
      const response = q.waitForResponse((r) => r.url().endsWith("/sync/push"));
      await click(q, "Registrar compra");
      assert.equal((await (await response).json())[0].status, "applied");
      await see(q, "Sincronizado");
      await p.getByRole("button", { name: "Perfil y preferencias" }).click();
      await click(p, "Sincronizar ahora");
      await p
        .getByText(new RegExp("Comprado " + value + " g"))
        .first()
        .waitFor();
    }
    await remote("500");
    await click(p, "Registrar compra");
    await see(p, "Aplicar mi cantidad");
    await remote("600");
    assert.equal(await button(p, "Aplicar mi cantidad").count(), 0);
    await click(p, "Registrar compra");
    await click(p, "Conservar compra actual");
    assert.equal(await amount(p).inputValue(), "");
    assert.equal(pushes.length, 0);
    await amount(p).fill("1/3");
    await p.getByRole("checkbox", { name: "Sal", exact: true }).click();
    await see(p, "1 de 2 comprados");
    await see(p, "Sincronizado");
    await click(p, "Registrar compra");
    await p.getByText(/Comprado 1\/3 g/).waitFor();
    await see(p, "Sincronizado");
    assert.deepEqual(
      pushes.flat().map((op) => [op.entity, op.payload.bought, op.baseVersion]),
      [
        ["shopping", true, 0],
        ["shopping", "1/3", 2],
      ],
    );
  },
);
test(
  "F5.1 changed demand keeps the purchase revision, exclusions preserve unsubmitted values",
  options,
  async (t) => {
    const { p, c, url } = await setup(t, 51589);
    const q = await c.newPage();
    await q.goto(url);
    await openList(q);
    await c.setOffline(true);
    await amount(p).fill("500");
    await click(q, "Volver al plan");
    await click(q, "Ajustar plan");
    await field(q, "Personas").fill("4");
    await click(q, "Guardar ajustes");
    await p.getByText(/8\/5 kg/).waitFor();
    await click(p, "Registrar compra");
    await p.getByText(/Comprado 500 g/).waitFor();
    await amount(p).fill("2/3");
    await click(q, "Lista de compras y PDF");
    await q
      .getByRole("combobox", { name: "Alcance" })
      .selectOption({ label: "Día" });
    await q.getByText("Opciones de Pollo", { exact: true }).click();
    await click(q, "Excluir de esta lista");
    await p.getByText(/sin guardar es 2\/3 g/).waitFor();
    await click(q, "Volver a incluir");
    await amount(p).waitFor();
    assert.equal(await amount(p).inputValue(), "2/3");
    await click(p, "Registrar compra");
    await click(p, "Conservar compra actual");
    await p.reload();
    await openList(p);
    await p.getByText(/Comprado 500 g/).waitFor();
    await see(p, "Pendientes: 4");
  },
);
test(
  "F5.1 manual unit changes and deletion keep the old amount available without reinterpreting it",
  options,
  async (t) => {
    const { p, c, url } = await setup(t, 51590);
    await p.getByText("Producto adicional", { exact: true }).click();
    await field(p, "Producto").fill("Aceite");
    await field(p, "Cantidad opcional").fill("2");
    await field(p, "Unidad opcional").fill("L");
    const created = p.waitForResponse((r) => r.url().endsWith("/sync/push"));
    await click(p, "Añadir producto");
    const [{ record }] = await (await created).json();
    assert.equal(record.payload.name, "Aceite");
    await see(p, "Opciones de Aceite");
    await see(p, "Sincronizado");
    const q = await c.newPage();
    await q.goto(url);
    await openList(q);
    await c.setOffline(true);
    for (const page of [p, q])
      await page.getByText("Opciones de Aceite", { exact: true }).click();
    await field(p, "Total comprado L").fill("1/2");
    await field(q, "Unidad opcional").fill("ml");
    await click(q, "Guardar producto");
    await p.getByText(/Comprado 0 ml/).waitFor();
    const item = p.locator("article").filter({ hasText: "Opciones de Aceite" });
    await item.getByRole("button", { name: "Registrar compra" }).click();
    await p.getByText(/La unidad cambió/).waitFor();
    assert.equal(await button(p, "Aplicar mi cantidad").count(), 0);
    await click(p, "Conservar compra actual");
    await field(p, "Total comprado ml").fill("25");
    q.on("dialog", (d) => d.accept());
    await click(q, "Eliminar producto");
    await p.getByText(/sin guardar es 25 ml/).waitFor();
    await see(p, "0 de 2 comprados");
    await c.setOffline(false);
    await see(p, "Pendientes: 0");
    const { workspace, context } = await (
      await c.request.get(url + "/api/workspaces/access", {
        headers: { "x-mise-sync": "3" },
      })
    ).json();
    const restore = await c.request.post(url + "/api/sync/push", {
      headers: { origin: url, "x-mise-sync": "3", "x-mise-context": context },
      data: {
        workspaceId: workspace.id,
        membershipId: workspace.membershipId,
        operations: [
          {
            entity: "shopping",
            operationId: crypto.randomUUID(),
            aggregateId: record.aggregateId,
            format: 1,
            type: "restore",
            baseVersion: 3,
            payload: { ...record.payload, unit: "ml", bought: "1" },
          },
        ],
      },
    });
    assert.equal((await restore.json())[0].status, "applied");
    await p.getByRole("button", { name: "Perfil y preferencias" }).click();
    await click(p, "Sincronizar ahora");
    await p.getByText("Opciones de Aceite", { exact: true }).click();
    assert.equal(await field(p, "Total comprado ml").inputValue(), "25");
    await item.getByRole("button", { name: "Registrar compra" }).click();
    await item.getByText(/Total actual 1 ml/).waitFor();
    await click(p, "Conservar compra actual");
    await item.getByText(/Comprado 1 ml/).waitFor();
  },
);
