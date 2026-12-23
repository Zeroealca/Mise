import "../../api/test/setup.mjs";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import { click, field, see } from "./shopping-fixture.mjs";

const profile = async (p) => {
  await click(p, "Perfil y preferencias");
  await click(p, "Mi cocina");
  await see(p, "Ver miembros");
};
const back = (p) => click(p, "Volver a Mi cocina");
const access = async (c, url) =>
  (
    await c.request.get(url + "/api/workspaces/access", {
      headers: { "x-mise-sync": "3" },
    })
  ).json();
async function shot(p, name) {
  if (!process.env.MISE_SHOTS) return;
  await p.evaluate(() => document.fonts.ready.then(() => true));
  for (const [width, height, theme] of [
    [390, 844, "light"],
    [1366, 900, "dark"],
  ]) {
    await p.setViewportSize({ width, height });
    await p.emulateMedia({ colorScheme: theme });
    await p.locator("dialog").evaluate((d) => (d.scrollTop = 0));
    assert.ok(
      await p.locator("dialog").evaluate((d) => d.scrollWidth <= d.clientWidth),
    );
    await p.screenshot({
      path: process.env.MISE_SHOTS + "/" + name + "-" + width + ".png",
      animations: "disabled",
    });
  }
}
async function lose(p, path) {
  await p.route(
    "**/workspaces/" + path,
    async (route) => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
}
async function issue(p) {
  await click(p, "Invitaciones");
  await click(p, "Nueva invitación");
  await click(p, "Generar código");
  return p.locator(".kitchen code").innerText();
}
async function preview(p, code) {
  await click(p, "Unirme con código");
  await field(p, "Código de invitación").fill(code);
  await click(p, "Previsualizar cocina");
  await see(p, "Confirmar incorporación");
}
async function start(t, port) {
  const { url, browser, c, login } = await fixture(t, port);
  const second = await browser.newContext();
  second.setDefaultTimeout(7000);
  await login(second, {
    name: "Inés",
    email: crypto.randomUUID() + "@example.org",
    password: crypto.randomUUID(),
  });
  const a = await c.newPage(),
    b = await second.newPage();
  const lists = [],
    posts = [];
  for (const p of [a, b]) {
    p.on("request", (r) => {
      const path = new URL(r.url()).pathname;
      if (r.method() === "GET" && /workspaces\/(members|invites)$/.test(path))
        lists.push(path.split("/").pop());
      if (r.method() === "POST" && path.includes("/workspaces/"))
        posts.push(path.split("/").pop());
    });
    await p.goto(url);
    await see(p, "Sincronizado");
  }
  return { url, a, b, c, second, posts, lists };
}

export { start, issue, preview, profile, back, access, shot, lose };
