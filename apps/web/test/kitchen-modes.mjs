import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import { profile, issue, preview, access } from "./kitchen-sharing-fixture.mjs";
import { click, see, options } from "./shopping-fixture.mjs";

test(
  "F8.4B production kitchen follows the effective API mode",
  options,
  async (t) => {
    const previous = process.env.MISE_SHARING_MODE;
    t.after(() => {
      if (previous === undefined) delete process.env.MISE_SHARING_MODE;
      else process.env.MISE_SHARING_MODE = previous;
    });
    process.env.MISE_SHARING_MODE = "closed";
    const { c, url, cutover, browser, login } = await fixture(t, 51893);
    const page = async (context) => {
      const p = await context.newPage();
      p.setDefaultTimeout(7000);
      await p.goto(url);
      await see(p, "Sincronizado");
      return p;
    };
    const absent = async (p, name) =>
      assert.equal(
        await p.getByRole("button", { name, exact: true }).count(),
        0,
      );
    const a = await page(c);
    await click(a, "Perfil y preferencias");
    await see(a, "Mi cuenta");
    await absent(a, "Mi cocina");
    const switchMode = async (mode) => {
      process.env.MISE_SHARING_MODE = mode;
      await cutover();
      const synced = a.waitForResponse(
        (r) => r.url().includes("/sync/pull?") && r.ok(),
      );
      await a.reload();
      await synced;
      await see(a, "Sincronizado");
      await profile(a);
      await absent(a, "Renombrar cocina");
      await absent(a, "Unirme con código");
    };
    await switchMode("restricted");
    await click(a, "Invitaciones");
    await see(a, "Todavía no hay invitaciones.");
    await absent(a, "Nueva invitación");
    process.env.MISE_SHARING_MODE = "active";
    await cutover();
    await a.reload();
    await see(a, "Sincronizado");
    await profile(a);
    await see(a, "Renombrar cocina");
    const code = await issue(a);
    const guest = await browser.newContext();
    await login(guest, {
      name: "Inés",
      email: crypto.randomUUID() + "@example.org",
      password: crypto.randomUUID(),
    });
    const b = await page(guest);
    await profile(b);
    await preview(b, code);
    await click(b, "Confirmar incorporación");
    await click(b, "Entendido");
    await switchMode("closed");
    assert.equal(
      (await access(guest, url)).workspace.sharingMode,
      "restricted",
    );
    await click(a, "Ver miembros");
    await see(a, "Inés");
    a.once("dialog", (d) => d.accept());
    await click(a, "Expulsar a Inés");
    await see(a, "Acceso retirado.");
    assert.equal((await access(c, url)).workspace.sharingMode, "closed");
  },
);
