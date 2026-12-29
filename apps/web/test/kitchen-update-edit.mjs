import { waitForLock, waiting, untilTrue } from "./observe.mjs";
// Run separately. A different real worker is staged but must never take control.
import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fixture } from "./recipe-fixture.mjs";
import { click, field, see } from "./shopping-fixture.mjs";
test("F81-02 another tab cannot activate a waiting worker over a dirty editor", async (t) => {
  assert.ok(process.env.MISE_PREVIOUS_DIST && process.env.TEST_DATABASE_URL);
  let root = resolve("apps/web/dist");
  const { url, c } = await fixture(t, 51840, () => root);
  const p = await c.newPage(),
    q = await c.newPage();
  for (const tab of [p, q]) {
    await tab.goto(url);
    await see(tab, "Sincronizado");
    await tab.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
  }
  await click(p, "Recetas");
  await click(p, "Nueva receta");
  const input = field(p, "Nombre de la receta");
  await input.fill("Sin guardar");
  await waitForLock(p, "mise-update");
  assert.equal(await waiting(q), false);
  root = resolve(process.env.MISE_PREVIOUS_DIST);
  await q.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await untilTrue(() => waiting(q));
  await q
    .getByText(/Esperando una actualización compatible|Hay una nueva versión/)
    .waitFor();
  assert.equal(await input.inputValue(), "Sin guardar");
  assert.equal(
    await p.evaluate(
      async () => !!(await navigator.serviceWorker.ready).waiting,
    ),
    true,
  );
});
