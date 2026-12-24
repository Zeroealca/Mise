import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { fixture } from "./recipe-fixture.mjs";
import { options, click, field, see } from "./shopping-fixture.mjs";
const name = (p) => field(p, "Nombre de la receta");
const transition = (p, event) =>
  p.evaluate(
    (type) => dispatchEvent(new PageTransitionEvent(type, { persisted: true })),
    event,
  );
test(
  "F81-02 retained access cannot restore a signed-out editor",
  options,
  async (t) => {
    const { url, c } = await fixture(t, 21837);
    const open = async () => {
      const p = await c.newPage();
      await p.goto(url);
      await see(p, "Sincronizado");
      return p;
    };
    const p = await open(),
      q = await open();
    await click(p, "Recetas");
    await click(p, "Nueva receta");
    await name(p).fill("Descartar");
    const held = Promise.withResolvers(),
      release = Promise.withResolvers(),
      done = Promise.withResolvers();
    await p.route(
      "**/workspaces/access",
      async (r) => {
        const response = await r.fetch();
        held.resolve();
        await release.promise;
        await r.fulfill({ response }).catch(() => {});
        done.resolve();
      },
      { times: 1 },
    );
    await p.evaluate(() => dispatchEvent(new Event("focus")));
    await held.promise;
    await click(p, "Perfil y preferencias");
    await transition(p, "pagehide");
    await click(q, "Perfil y preferencias");
    await click(q, "Cerrar sesión");
    await see(q, "Iniciar sesión");
    release.resolve();
    await done.promise;
    await transition(p, "pageshow");
    await see(p, "Iniciar sesión");
    await p.getByText("Crea tu cuenta").click();
    await field(p, "Nombre").fill("Luis");
    await field(p, "Correo electrónico").fill(uuid() + "@example.org");
    await field(p, "Contraseña (mínimo 8 caracteres)").fill(uuid());
    await click(p, "Crear cuenta");
    await see(p, "Hola, Luis");
    assert.equal(await name(p).count(), 0);
  },
);

test(
  "F81-02 delayed Dexie upgrade and interrupted grant publication recover without mounting early",
  options,
  async (t) => {
    const { url, c } = await fixture(t, 21838);
    const hold = await c.newPage();
    await hold.goto(url + "/mise-192.png");
    await hold.evaluate(
      () =>
        new Promise((resolve) => {
          const r = indexedDB.open("mise-access", 20);
          r.onupgradeneeded = () => r.result.createObjectStore("access");
          r.onsuccess = () => {
            window.legacy = r.result;
            window.legacy.onversionchange = () => {
              window.blocking = true;
            };
            resolve();
          };
        }),
    );
    const p = await c.newPage();
    await p.addInitScript(() => {
      window.exposed = false;
      new MutationObserver(() => {
        if (!window.published && document.body?.innerText.includes("Hola, Eva"))
          window.exposed = true;
      }).observe(document, { subtree: true, childList: true });
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (
          this.name === "access" &&
          args[1] === "active" &&
          !window.interrupted
        ) {
          window.interrupted = true;
          this.transaction.abort();
          throw new DOMException("Interrumpida", "AbortError");
        }
        return put.apply(this, args);
      };
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        set.call(this, k, v);
        if (k === "mise-access-v2" && v.length === 36) window.published = true;
      };
    });
    await p.goto(url);
    await hold.waitForFunction(() => window.blocking);
    assert.equal(await p.getByText("Hola, Eva").count(), 0);
    await p.getByText(/cierra las otras pestañas/).waitFor();
    await hold.evaluate(() => window.legacy.close());
    await see(p, "Sincronizado");
    assert.deepEqual(
      await p.evaluate(() => [
        window.interrupted,
        window.published,
        window.exposed,
      ]),
      [true, true, false],
    );
  },
);

test(
  "F81-02 delayed initial publication cannot survive another account's continuity cookie",
  options,
  async (t) => {
    const { url, c, login } = await fixture(t, 21839);
    const p = await c.newPage(),
      held = Promise.withResolvers(),
      release = Promise.withResolvers();
    await p.addInitScript(() => {
      window.old = false;
      new MutationObserver((records) => {
        if (
          records.some((r) =>
            [...r.addedNodes].some((n) => n.textContent?.includes("Hola, Eva")),
          )
        )
          window.old = true;
      }).observe(document, { childList: true, subtree: true });
    });
    await p.route(
      "**/workspaces/access",
      async (r) => {
        const response = await r.fetch();
        held.resolve();
        await release.promise;
        await r.fulfill({ response }).catch(() => {});
      },
      { times: 1 },
    );
    await p.goto(url);
    await held.promise;
    await login(c, {
      name: "Luis",
      email: uuid() + "@example.org",
      password: uuid(),
    });
    release.resolve();
    await see(p, "Hola, Luis");
    assert.equal(await p.evaluate(() => window.old), false);
  },
);
