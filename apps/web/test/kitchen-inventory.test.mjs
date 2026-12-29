import { readOutbox } from "./read-outbox.mjs";
import { access } from "./kitchen-sharing-fixture.mjs";
import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import { options, click, field, see } from "./shopping-fixture.mjs";
const name = (p) => field(p, "Nombre de la receta");

test(
  "VE-01 migrated offline profile retains its operation without an inventory",
  options,
  async (t) => {
    const { url, c } = await fixture(t, 51891);
    const account = await access(c, url);
    const p = await c.newPage();
    await p.goto(url);
    await see(p, "Sincronizado");
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await c.setOffline(true);
    await click(p, "Recetas");
    await click(p, "Nueva receta");
    await name(p).fill("Pendiente sin inventario");
    await field(p, "Desayuno").check();
    await click(p, "Guardar receta");
    await see(p, "Pendientes: 1");
    const before = await readOutbox(p, account);
    assert.equal(before.length, 1);
    for (const missing of [true, false]) {
      const tab = await c.newPage();
      await tab.addInitScript((missing) => {
        Object.defineProperty(indexedDB, "databases", {
          value: missing
            ? undefined
            : () => Promise.reject(new Error("inventory")),
        });
      }, missing);
      await tab.goto(url);
      await see(tab, "Pendientes: 1");
      await click(tab, "Recetas");
      await see(tab, "Pendiente sin inventario");
      assert.deepEqual(await readOutbox(tab, account), before);
      await tab.close();
    }
  },
);

test(
  "VE-01 a legacy editor receives no versionchange without inventory",
  options,
  async (t) => {
    const { url, c } = await fixture(t, 51892);
    const editor = await c.newPage();
    await editor.goto(url + "/mise-192.png");
    await editor.evaluate(
      () =>
        new Promise((resolve) => {
          localStorage.setItem("mise-access-v2", crypto.randomUUID());
          const r = indexedDB.open("mise-access", 20);
          r.onsuccess = () => {
            window.db = r.result;
            window.changed = false;
            window.db.onversionchange = () => {
              window.changed = true;
            };
            resolve();
          };
        }),
    );
    const p = await c.newPage();
    await p.addInitScript(() => {
      Object.defineProperty(indexedDB, "databases", { value: undefined });
      const post = ServiceWorker.prototype.postMessage;
      ServiceWorker.prototype.postMessage = function (data, ports) {
        if (data.type === "MISE_PREPARE_UPGRADE") {
          const channel = new MessageChannel();
          channel.port1.onmessage = (e) => {
            window.answer = e.data;
            ports[0].postMessage(e.data);
          };
          return post.call(this, data, [channel.port2]);
        }
        return post.call(this, data, ports);
      };
    });
    await p.goto(url);
    await p
      .getByText(/Esperando una actualización compatible|Hay una nueva versión/)
      .waitFor();
    await p.waitForFunction(() => window.answer === "busy");
    assert.deepEqual(
      await editor.evaluate(() => [window.db.version, window.changed]),
      [20, false],
    );
  },
);
