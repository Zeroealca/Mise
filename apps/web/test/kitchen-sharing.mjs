import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { click, field, options, see } from "./shopping-fixture.mjs";
import { waitForLock } from "./observe.mjs";
import {
  start,
  issue,
  preview,
  profile,
  back,
  access,
  shot,
  lose,
} from "./kitchen-sharing-fixture.mjs";
test(
  "F8.2B on demand, private code, two profiles, dirty peer, lost join and leave, eviction and original",
  options,
  async (t) => {
    const { url, a, b, c, second, lists, posts } = await start(t, 51872);
    const original = await access(second, url);
    await click(b, "Recetas");
    await click(b, "Nueva receta");
    await field(b, "Nombre de la receta").fill("Tarta de la casa");
    await field(b, "Desayuno").check();
    await click(b, "Guardar receta");
    await see(b, "Tarta de la casa");
    await see(b, "Sincronizado");
    await profile(a);
    await click(a, "Renombrar cocina");
    await field(a, "Nombre de la cocina").fill("La mesa del domingo");
    await shot(a, "nombre");
    await lose(a, "rename");
    await click(a, "Guardar nombre");
    await see(a, "Nombre actualizado.");
    assert.deepEqual(lists, []);
    await click(a, "Ver miembros");
    await see(a, "Eva (tú)");
    assert.deepEqual(lists, ["members"]);
    await back(a);
    await shot(a, "titular");
    await a.evaluate(() => {
      Object.defineProperty(navigator, "share", {
        value: async ({ text }) => {
          window.shared = text;
        },
      });
    });
    await c.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: url,
    });
    const code = await issue(a);
    assert.deepEqual(lists, ["members", "invites"]);
    await click(a, "Copiar código");
    await see(a, "Código copiado.");
    assert.ok(
      await a.evaluate(
        async () =>
          (await navigator.clipboard.readText()) ===
          document.querySelector("code").textContent,
      ),
    );
    await click(a, "Compartir");
    await a.waitForFunction(
      () => window.shared === document.querySelector("code").textContent,
    );
    await click(a, "Cerrar");
    await a.locator(".kitchen").waitFor({ state: "detached" });
    assert.ok(
      await a.evaluate(
        (s) =>
          ![
            document.body.textContent,
            JSON.stringify(localStorage),
            JSON.stringify(sessionStorage),
            location.href,
          ].some((v) => v.includes(s)),
        code,
      ),
    );
    await profile(b);
    await preview(b, code);
    await shot(b, "incorporacion");
    const peer = await second.newPage();
    await peer.goto(url);
    await see(peer, "Sincronizado");
    await click(peer, "Recetas");
    await click(peer, "Nueva receta");
    await field(peer, "Nombre de la receta").fill("Sin guardar");
    await waitForLock(peer, "mise-update");
    await click(b, "Confirmar incorporación");
    await b.getByText(/ediciones de todas/).waitFor();
    assert.equal(posts.includes("accept"), false);
    assert.equal(
      await field(peer, "Nombre de la receta").inputValue(),
      "Sin guardar",
    );
    await field(peer, "Nombre de la receta").fill("");
    await waitForLock(peer, "mise-update", false);
    // A profile draft is independent of the recipe editor's mise-update lock.
    // A blocked writer must release even while the peer keeps editing.
    await profile(peer);
    await click(peer, "Renombrar cocina");
    await field(peer, "Nombre de la cocina").fill("Sin confirmar");
    const blocked = b.waitForResponse((r) => r.url().includes("/sync/pull?"));
    await click(b, "Confirmar incorporación");
    await blocked;
    await b.getByText(/ediciones de todas/).waitFor();
    assert.equal(posts.includes("accept"), false);
    assert.equal(
      await field(peer, "Nombre de la cocina").inputValue(),
      "Sin confirmar",
    );
    peer.once("dialog", (d) => d.accept());
    await click(peer, "Cerrar");
    await peer.locator(".kitchen").waitFor({ state: "detached" });
    await lose(b, "invites/accept");
    await click(b, "Confirmar incorporación");
    for (const p of [b, peer]) await see(p, "La mesa del domingo");
    assert.equal(posts.filter((x) => x === "accept").length, 1);
    const joined = await access(second, url);
    assert.equal(joined.workspace.role, "MEMBER");
    await peer.close();
    await click(b, "Entendido");
    await profile(b);
    await shot(b, "miembro");
    assert.equal(await b.getByText("Invitaciones").count(), 0);
    await click(b, "Ver miembros");
    await see(b, "Inés (tú)");
    assert.equal(await b.getByText("Expulsar").count(), 0);
    await back(b);
    await click(b, "Abandonar cocina");
    await shot(b, "salida");
    await lose(b, "leave");
    await click(b, "Confirmar salida");
    await b
      .locator("header .kitchen-name")
      .getByText("Mi cocina", { exact: true })
      .waitFor();
    await click(b, "Recetas");
    await see(b, "Tarta de la casa");
    assert.equal(
      (await access(second, url)).workspace.id,
      original.workspace.id,
    );
    await profile(a);
    const next = await issue(a);
    await back(a);
    await profile(b);
    await preview(b, next);
    await click(b, "Confirmar incorporación");
    await see(b, "La mesa del domingo");
    assert.notEqual(
      (await access(second, url)).workspace.membershipId,
      joined.workspace.membershipId,
    );
    await b.getByText(/Te uniste a la cocina/).waitFor();
    await click(a, "Ver miembros");
    await see(a, "Inés");
    await see(a, "Titular · Compartida");
    await shot(a, "miembros");
    await lose(a, "remove");
    a.once("dialog", (d) => d.accept());
    await click(a, "Expulsar a Inés");
    await see(a, "Acceso retirado.");
    await b.evaluate(() => dispatchEvent(new Event("focus")));
    await click(b, "Recetas");
    await see(b, "Tarta de la casa");
    assert.equal(await b.getByText(/Te uniste a la cocina/).count(), 0);
    assert.equal((await access(second, url)).workspace.role, "OWNER");
  },
);

test(
  "F8.2B lost issuance and revoke, quota, invalid cursor, offline administration",
  options,
  async (t) => {
    const { a, c, lists, posts } = await start(t, 51873);
    await profile(a);
    await c.setOffline(true);
    await a.getByText(/Puedes seguir trabajando/).waitFor();
    assert.ok(
      await a.getByRole("button", { name: "Ver miembros" }).isDisabled(),
    );
    await c.setOffline(false);
    await click(a, "Invitaciones");
    await click(a, "Nueva invitación");
    await shot(a, "invitar");
    await lose(a, "invites");
    await click(a, "Generar código");
    await a.getByText(/No se recuperó/).waitFor();
    assert.equal(posts.filter((x) => x === "invites").length, 1);
    await lose(a, "invites/revoke");
    a.once("dialog", (d) => d.accept());
    await a.getByRole("button", { name: /Revocar/ }).click();
    await a.getByText(/Revocada ·/).waitFor();
    await see(a, "Invitación revocada.");
    await shot(a, "invitaciones");
    await back(a);
    await a.route(
      "**/workspaces/members?*",
      (r) =>
        r.fulfill({ json: { items: [], nextCursor: crypto.randomUUID() } }),
      { times: 1 },
    );
    await click(a, "Ver miembros");
    await a.route(
      "**/workspaces/members?*",
      (r) => r.fulfill({ status: 410, json: { reason: "invalid-cursor" } }),
      { times: 1 },
    );
    await click(a, "Siguiente página");
    await see(a, "Eva (tú)");
    await a.route(
      "**/workspaces/members?*",
      (r) => r.fulfill({ status: 429, json: { reason: "quota" } }),
      { times: 1 },
    );
    await click(a, "Actualizar lista");
    await see(
      a,
      "Demasiadas solicitudes. Espera un minuto antes de reintentar.",
    );
    assert.equal(lists.filter((x) => x === "members").length, 4);
  },
);

test(
  "F6.6 invitation issuance explains the hourly window",
  options,
  async (t) => {
    const { a } = await start(t, 51783);
    await profile(a);
    await click(a, "Invitaciones");
    await click(a, "Nueva invitación");
    await a.route(
      "**/workspaces/invites",
      (r) => r.fulfill({ status: 429, json: { reason: "quota" } }),
      { times: 1 },
    );
    await click(a, "Generar código");
    await a.getByText(/diez códigos por hora/).waitFor();
  },
);
