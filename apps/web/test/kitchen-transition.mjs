import "../../api/test/setup.mjs";
import test from "node:test";
import { scope } from "@mise/sync";
import assert from "node:assert/strict";
import { click, field, options, see } from "./shopping-fixture.mjs";
import {
  start,
  issue,
  preview,
  profile,
  back,
  access,
} from "./kitchen-sharing-fixture.mjs";
// Only this synthetic account is prepared directly. These states cannot all
// be produced from a healthy server (in particular, the orphan draft).
async function seed(p, account, state) {
  const { user, workspace: w } = account;
  const name = [
    "mise",
    user.id,
    w.id,
    ...(w.role === "OWNER" ? [] : [w.membershipId]),
  ].join(":");
  await p.evaluate(
    ({ name, state }) =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open(name);
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction(["drafts", "outbox"], "readwrite");
          const drafts = tx.objectStore("drafts"),
            queue = tx.objectStore("outbox");
          drafts.clear();
          queue.clear();
          const aggregateId = crypto.randomUUID(),
            operationId = crypto.randomUUID();
          if (state === "orphan")
            drafts.add({
              aggregateId,
              draftId: operationId,
              entity: "ingredient",
              version: 1,
              payload: { name: "Solo local" },
            });
          else if (state)
            queue.add({
              state,
              op: {
                aggregateId,
                operationId,
                entity: "ingredient",
                type: "create",
                format: 1,
                baseVersion: 0,
                payload: { name: "Solo local" },
              },
            });
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      }),
    { name, state },
  );
}
test(
  "F8.2B blocks both transitions on unresolved work and rediscovers after an offline restart",
  options,
  async (t) => {
    const { url, a, b, second, posts } = await start(t, 51874);
    await profile(a);
    const code = await issue(a);
    await profile(b);
    await preview(b, code);
    const original = await access(second, url);
    await b.route(
      "**/sync/pull?*",
      (r) => r.fulfill({ status: 429, json: {} }),
      { times: 1 },
    );
    await click(b, "Confirmar incorporación");
    await b.getByText(/Demasiadas solicitudes/).waitFor();
    // The next click exercises unresolved work, not the preceding 429.
    // Wait for the actual shared deadline without clearing the retry record.
    const retry = await b.evaluate(
      async ({ name, key }) => {
        const read = (request) =>
          new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
        const db = await read(indexedDB.open(name));
        try {
          const meta = db.transaction("meta").objectStore("meta");
          return JSON.parse(await read(meta.get(key)));
        } finally {
          db.close();
        }
      },
      {
        name: "mise:" + original.user.id + ":" + original.workspace.id,
        key: "sync-retry:" + scope(original),
      },
    );
    assert.equal(retry.status, 429);
    assert.equal(retry.failures, 1);
    assert.equal(posts.includes("accept"), false);
    await b.waitForFunction((due) => Date.now() >= due, retry.due);
    async function blocked(scope, button) {
      for (const state of [
        "orphan",
        "waiting",
        "conflict",
        "incompatible",
        "rejected",
      ]) {
        await seed(b, scope, state);
        const pull = b.waitForResponse((r) => r.url().includes("/sync/pull?"));
        await click(b, button);
        await pull;
        await b.getByText(/Hay cambios pendientes o en conflicto/).waitFor();
      }
      await seed(b, scope, null);
    }
    await blocked(original, "Confirmar incorporación");
    assert.equal(posts.includes("accept"), false);
    await b.waitForFunction(() => !!navigator.serviceWorker.controller);
    await b.route(
      "**/workspaces/invites/accept",
      async (r) => {
        assert.equal(await b.locator(".shell").count(), 0);
        assert.equal(
          await b.evaluate(() => localStorage.getItem("mise-access-v2")),
          "checking",
        );
        const response = await r.fetch();
        assert.equal(response.status(), 200);
        await second.setOffline(true);
        await r.abort();
      },
      { times: 1 },
    );
    await click(b, "Confirmar incorporación");
    await see(b, "Reintentar");
    await b.reload();
    await see(b, "Reintentar");
    assert.equal(await b.locator(".shell").count(), 0);
    await second.setOffline(false);
    await see(b, "Sincronizado");
    const member = await access(second, url);
    assert.equal(member.workspace.role, "MEMBER");
    await profile(b);
    await click(b, "Abandonar cocina");
    await blocked(member, "Confirmar salida");
    assert.equal(posts.includes("leave"), false);
    await click(b, "Confirmar salida");
    await b.getByText(/Saliste de la cocina/).waitFor();
    assert.equal(
      (await access(second, url)).workspace.id,
      original.workspace.id,
    );
  },
);

test(
  "F8.2B requires another preview when the destination name changes",
  options,
  async (t) => {
    const { a, b, url, second } = await start(t, 51875);
    await profile(a);
    const code = await issue(a);
    await back(a);
    await profile(b);
    await preview(b, code);
    await click(a, "Renombrar cocina");
    await field(a, "Nombre de la cocina").fill("Nuevo destino");
    await click(a, "Guardar nombre");
    await see(a, "Nombre actualizado.");
    await click(b, "Confirmar incorporación");
    await b.getByText(/Cambió el nombre de la cocina/).waitFor();
    assert.equal((await access(second, url)).workspace.role, "OWNER");
    await profile(b);
    await preview(b, code);
    await see(b, "Unirme a «Nuevo destino»");
    await click(b, "Confirmar incorporación");
    await see(b, "Nuevo destino");
    assert.equal((await access(second, url)).workspace.role, "MEMBER");
  },
);
