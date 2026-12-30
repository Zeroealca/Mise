import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fixture } from "./recipe-fixture.mjs";
import { waiting, untilTrue } from "./observe.mjs";
test("pre-F6.5 can update in the same tab without reinstall", async (t) => {
  let root = resolve(process.env.MISE_LEGACY_DIST);
  const { url, c } = await fixture(t, 51865, () => root);
  const p = await c.newPage();
  await p.goto(url);
  await p.getByText("Sincronizado", { exact: true }).waitFor();
  const bundle = () =>
    p.locator("script[type=module][src]").first().getAttribute("src");
  const old = await bundle();
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  root = resolve("apps/web/dist");
  await p.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await untilTrue(() => waiting(p));
  await p.getByText(/cierra todas las ventanas/).waitFor();
  await p.goto(url + "/health/actualizar.html");
  await p.getByRole("button", { name: "Actualizar Mise" }).click();
  await p.waitForURL(url + "/");
  await p.getByText("Sincronizado", { exact: true }).waitFor();
  assert.notEqual(await bundle(), old);
  assert.equal(await waiting(p), false);
});
