import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import { options, click, field, see } from "./shopping-fixture.mjs";
const name = (p) => field(p, "Nombre de la receta");
const transition = (p, event) =>
  p.evaluate(
    (type) => dispatchEvent(new PageTransitionEvent(type, { persisted: true })),
    event,
  );
test(
  "V81C-01 profile closes before suspension and reopens modally",
  options,
  async (t) => {
    const { url, c } = await fixture(t, 51853);
    const p = await c.newPage(),
      errors = [];
    await p.goto(url);
    await see(p, "Sincronizado");
    p.on("pageerror", (e) => errors.push(e.name));
    await click(p, "Recetas");
    await click(p, "Nueva receta");
    await name(p).fill("Sin guardar");
    const counts = () =>
      p.evaluate(() =>
        ["dialog[open]", ":modal", ".shell"].map(
          (s) => document.querySelectorAll(s).length,
        ),
      );
    const avatar = p.getByRole("button", { name: "Perfil y preferencias" });
    for (const offline of [false, true, true]) {
      await c.setOffline(offline);
      await avatar.click();
      assert.deepEqual(await counts(), [1, 1, 1]);
      await transition(p, "pagehide");
      assert.deepEqual(await counts(), [0, 0, 0]);
      await transition(p, "pageshow");
      await name(p).waitFor();
      assert.equal(await name(p).inputValue(), "Sin guardar");
      assert.deepEqual(await counts(), [0, 0, 1]);
      assert.ok(await avatar.evaluate((el) => el === document.activeElement));
      await p.keyboard.press("Enter");
      await p.keyboard.press("Tab");
      assert.ok(
        await p.evaluate(() => !!document.activeElement.closest(":modal")),
      );
      await p.keyboard.press("Escape");
      await p.locator("dialog[open]").waitFor({ state: "hidden" });
      assert.deepEqual(errors, []);
    }
    await p.route("**/workspaces/access", (r) => r.fulfill({ status: 426 }));
    await c.setOffline(false);
    await p.getByText(/Guarda o cancela la edición/).waitFor();
    assert.equal(await name(p).inputValue(), "Sin guardar");
  },
);
