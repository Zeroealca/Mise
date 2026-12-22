import "../../api/test/setup.mjs";
import test from "node:test";
import { build } from "vite";

import { createServer } from "../../api/dist/server.js";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
test(
  "F3.1 Chrome recovery and privacy",
  { skip: !process.env.TEST_DATABASE_URL, timeout: 60000 },
  async (t) => {
    const url = "http://127.0.0.1:51585";
    Object.assign(process.env, {
      BETTER_AUTH_URL: url,
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    });
    const app = await createServer();
    app.use((req, res, next) =>
      req.url.startsWith("/api/")
        ? next()
        : res.sendFile(req.url === "/" ? "index.html" : req.url.slice(1), {
            root: resolve("apps/web/dist"),
          }),
    );
    await app.listen(51585, "127.0.0.1");
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(async () => {
      await browser.close();
      await app.close();
    });
    const c = await browser.newContext({
      viewport: { width: 375, height: 812 },
    });
    c.setDefaultTimeout(6500);
    const credentials = {
      name: "Eva",
      email: crypto.randomUUID() + "@example.org",
      password: crypto.randomUUID(),
    };
    async function login(context, data, signup = true) {
      const res = await context.request.post(
        url + "/api/auth/" + (signup ? "sign-up" : "sign-in") + "/email",
        { headers: { origin: url }, data },
      );
      assert.ok(res.ok(), String(res.status()));
    }
    await login(c, credentials);
    const p = await c.newPage();
    const button = (name, page = p) =>
      page.getByRole("button", { name, exact: true }).click();
    const text = (name, page = p) =>
      page.getByText(name, { exact: true }).first().waitFor();
    const field = (label, page = p) => page.getByLabel(label, { exact: true });
    const { SyncService } = await import("../../api/dist/sync/sync.service.js");
    const sync = app.get(SyncService);
    const a = await (
      await c.request.get(url + "/api/workspaces/access", {
        headers: { "x-mise-sync": "3" },
      })
    ).json();
    const push = (ops) =>
      sync.push(a.user.id, a.workspace.id, ops, a.workspace);
    const uuid = () => crypto.randomUUID();
    const catalog = (names) =>
      names.map((name) => ({
        operationId: uuid(),
        aggregateId: uuid(),
        baseVersion: 0,
        entity: "ingredient",
        format: 1,
        type: "create",
        payload: { name, normalizedName: name.toLowerCase() },
      }));
    const items = catalog(["Comino", "Canela"]);
    const replacements = catalog(["Comino molido", "Canela molida"]);
    await push([...items, ...replacements]);
    const b = await browser.newContext();
    await login(b, credentials, false);
    const q = await b.newPage();
    for (const page of [p, q]) {
      page.setDefaultTimeout(7000);
      await page.goto(url);
      await page.getByRole("button", { name: "Recetas", exact: true }).click();
      await text("Sincronizado", page);
      await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      await page.context().setOffline(true);
    }
    async function cook(page, title, names, create) {
      await button("Nueva receta", page);
      await field("Nombre de la receta", page).fill(title);
      await field("Almuerzo", page).check();
      for (const [index, name] of names.entries()) {
        if (create) {
          await field("Buscar o crear ingrediente", page).fill(name);
          await button("Crear y añadir «" + name + "»", page);
        } else await button("Añadir " + name, page);
        await field("Cantidad", page)
          .nth(index)
          .fill(index ? "3" : "1/3");
      }
      await field("Paso 1", page).fill("Mezclar");
      await button("Guardar receta", page);
      await text(title, page);
    }
    const table = (page, key) =>
      page.evaluate(
        async ({ key, name }) => {
          const db = await new Promise((r) => {
            const req = indexedDB.open(name);
            req.onsuccess = () => r(req.result);
          });
          const data = await new Promise((r) => {
            const req = db.transaction(key).objectStore(key).getAll();
            req.onsuccess = () => r(req.result);
          });
          db.close();
          return data;
        },
        { key, name: "mise:" + a.user.id + ":" + a.workspace.id },
      );
    async function observeIdentity(page) {
      await page.evaluate(() => {
        const marker = () =>
          document.cookie
            .split("; ")
            .find((c) => c.startsWith("mise-continuity="));
        const original = marker();
        window.exposed = false;
        const check = () => {
          if (marker() === original) return;
          const content = [
            document.body?.innerText,
            ...Array.from(
              document.querySelectorAll("input,textarea"),
              (e) => e.value,
            ),
          ].join(" ");
          if (
            /Archivo privado|Sopa verde|Sopa roja|Hola, Eva|Texto privado|Tomate|Pimiento|Ajo|Pendientes: 1|Rechazado/.test(
              content,
            )
          )
            window.exposed = true;
        };
        new MutationObserver(check).observe(document, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
        });
      });
    }
    await t.test("Tombstones, offline reorder and lost receipt", async () => {
      await cook(p, "Salsa", ["Comino", "Canela"], false);
      const recipe = (await table(p, "drafts"))[0];
      const before = (await table(p, "outbox"))[0].op;
      await push(
        items.map((i) => ({
          ...i,
          operationId: uuid(),
          type: "delete",
          baseVersion: 1,
          payload: null,
        })),
      );
      await c.setOffline(false);
      await text("Rechazado");
      await text("Cambios pendientes");
      await c.setOffline(true);
      await p.reload();
      await p.getByRole("button", { name: "Recetas", exact: true }).click();
      await text("Rechazado");
      assert.deepEqual((await table(p, "outbox"))[0].op, before);
      assert.equal(
        await p.getByText("Aceptar versión del servidor").count(),
        0,
      );
      await p.getByText("Salsa", { exact: true }).click();
      assert.match(
        await p.locator("ul").innerText(),
        /Comino .*1\/3 g\s+Canela .*3 g/,
      );
      await button("Editar");
      await button("Subir ingrediente 2");
      const selects = p.locator('select[name$="ingredientId"]');
      await selects.first().waitFor();
      assert.match(
        await selects.first().locator("option:checked").innerText(),
        /Canela/,
      );
      await selects.first().selectOption({ label: "Canela molida" });
      await button("Guardar receta");
      await p.getByRole("alert").first().waitFor();
      assert.deepEqual((await table(p, "drafts"))[0].payload, recipe.payload);
      await selects.last().selectOption({ label: "Comino molido" });
      await button("Guardar receta");
      await text("Pendientes: 2");
      const expected = {
        ...recipe.payload,
        ingredients: recipe.payload.ingredients
          .map((line, i) => ({
            ...line,
            ingredientId: replacements[i].aggregateId,
            position: 1 - i,
          }))
          .reverse(),
      };
      assert.deepEqual((await table(p, "drafts"))[0].payload, expected);
      await p.reload();
      await p.getByRole("button", { name: "Recetas", exact: true }).click();
      await text("Rechazado");
      p.once("dialog", (d) => d.accept());
      await button("Conservar mi edición");
      await text("Pendientes: 1");
      const [retry] = await table(p, "outbox");
      assert.notEqual(retry.op.operationId, before.operationId);
      assert.deepEqual(retry.op.payload, expected);
      const sent = [];
      await p.route("**/api/sync/push", async (route) => {
        sent.push(route.request().postDataJSON().operations);
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        if (sent.length === 1) return route.abort();
        await route.fulfill({ response });
      });
      await c.setOffline(false);
      await text("Sincronizado");
      assert.deepEqual(sent, [[retry.op], [retry.op]]);
      await p.unroute("**/api/sync/push");
      const remote = (
        await sync.read(a.user.id, a.workspace.id, undefined, a.workspace)
      ).records.find((r) => r.aggregateId === recipe.aggregateId);
      assert.deepEqual(remote.payload, expected);
      assert.equal(remote.version, 1);
    });
    await t.test(
      "Two duplicate ingredients, independent progress and safe discard",
      async () => {
        await c.setOffline(true);
        await button("Recetario");
        const pair = ["Tomate", "Pimiento"];
        await cook(p, "Sopa roja", pair, true);
        await cook(q, "Sopa verde", pair, true);
        await button("Volver al recetario", q);
        // A second recipe shares both local IDs. Repair it independently.
        await cook(q, "Sopa blanca", pair, false);
        await button("Volver al recetario", q);
        await button("Ingredientes", q);
        await button("Nuevo ingrediente", q);
        await field("Nombre del ingrediente", q).fill("Ajo");
        await button("Guardar ingrediente", q);
        await text("Pendientes: 5", q);
        await c.setOffline(false);
        await text("Sincronizado");
        await b.setOffline(false);
        await q.getByText("Rechazado", { exact: true }).nth(3).waitFor();
        await text("Cambios pendientes", q);
        const queue = await table(q, "outbox");
        assert.deepEqual(
          queue.map((e) => e.result.reason),
          [
            "duplicate",
            "duplicate",
            "missing-ingredient",
            "missing-ingredient",
          ],
        );
        assert.ok(
          (await table(q, "remote")).some((r) => r.payload?.name === "Ajo"),
        );
        for (const n of [3, 2]) {
          q.once("dialog", (d) => d.accept());
          await q
            .getByRole("button", { name: "Descartar ingrediente local" })
            .first()
            .click();
          await text("Pendientes: " + n, q);
        }
        await q.reload();
        await q.getByRole("button", { name: "Recetas", exact: true }).click();
        await q.getByText("Sopa blanca", { exact: true }).click();
        await button("Editar", q);
        const selectors = q.locator('select[name$="ingredientId"]');
        for (const [i, name] of pair.entries())
          await selectors.nth(i).selectOption({ label: name });
        await button("Guardar receta", q);
        await text("Pendientes: 3", q);
        const corrected = queue[3].op;
        const expected = structuredClone(corrected.payload);
        const catalogRows = (await table(q, "remote")).filter(
          (r) => r.entity === "ingredient",
        );
        for (const line of expected.ingredients) {
          const local = queue.find(
            (e) => e.op.aggregateId === line.ingredientId,
          );
          line.ingredientId = catalogRows.find(
            (r) => r.payload?.name === local.op.payload.name,
          ).aggregateId;
        }
        const issue = q
          .locator("section")
          .filter({ has: q.getByText(/^Local: Sopa blanca/) })
          .last();
        q.once("dialog", (d) => d.accept());
        await issue
          .getByRole("button", { name: "Conservar mi edición" })
          .click();
        await text("Pendientes: 1", q);
        const applied = (
          await sync.read(a.user.id, a.workspace.id, undefined, a.workspace)
        ).records.find((r) => r.aggregateId === corrected.aggregateId);
        assert.deepEqual(applied.payload, expected);
        await button("Volver al recetario", q);
        await q.getByText("Sopa verde", { exact: true }).click();
        assert.match(
          await q.locator("ul").innerText(),
          /Tomate .*1\/3 g\s+Pimiento .*3 g/,
        );
        assert.deepEqual(
          (await table(q, "drafts"))[0].payload,
          queue[2].op.payload,
        );
        assert.equal(
          await q.getByText("Aceptar versión del servidor").count(),
          0,
        );
        let warning = "";
        q.once("dialog", (d) => {
          warning = d.message();
          return d.dismiss();
        });
        await button("Descartar receta local", q);
        assert.match(warning, /única copia local/);
        assert.deepEqual(await table(q, "outbox"), [queue[2]]);
        await button("Editar", q);
        const fields = q.locator('select[name$="ingredientId"]');
        await fields.first().selectOption({ label: "Tomate" });
        q.once("dialog", (d) => d.accept());
        await button("Cancelar", q);
        assert.deepEqual(
          (await table(q, "drafts"))[0].payload,
          queue[2].op.payload,
        );
      },
    );
    await t.test(
      "Observe list, detail, search, editor, catalog and rejected work across identity changes",
      async () => {
        const pages = [q];
        for (let n = 0; n < 4; n++) {
          const page = await b.newPage();
          page.setDefaultTimeout(8000);
          await page.goto(url);
          await page
            .getByRole("button", { name: "Recetas", exact: true })
            .click();
          await text("Rechazado", page);
          pages.push(page);
        }
        const [, list, search, editor, catalogPage] = pages;
        await text("Sopa verde", list);
        await field("Buscar por nombre o ingrediente", search).fill(
          "Sopa verde",
        );
        await text("Sopa verde", search);
        await editor.getByText("Sopa verde", { exact: true }).click();
        await button("Editar", editor);
        await field("Paso 1", editor).fill("Texto privado");
        await button("Ingredientes", catalogPage);
        await text("Ajo", catalogPage);
        await text("Pendientes: 1", q);
        const sends = [];
        b.on("request", (r) => {
          if (r.url().endsWith("/sync/push"))
            sends.push(r.postDataJSON().operations);
        });
        const previous = (await table(q, "outbox"))[0].op;
        for (const page of pages) await observeIdentity(page);
        await login(b, {
          ...credentials,
          name: "Luis",
          email: uuid() + "@example.org",
        });
        for (const page of pages) {
          await text("Hola, Luis", page);
          await text("Pendientes: 0", page);
          assert.equal(await page.evaluate(() => window.exposed), false);
        }
        assert.deepEqual(sends, []);
        for (const page of pages.slice(1)) await page.close();
        await login(b, credentials, false);
        await text("Hola, Eva", q);
        await text("Rechazado", q);
        assert.deepEqual((await table(q, "outbox"))[0].op, previous);
        q.once("dialog", (d) => d.accept());
        await button("Descartar receta local", q);
        await text("Pendientes: 0", q);
        await q.reload();
        await q.getByRole("button", { name: "Recetas", exact: true }).click();
        await text("Sincronizado", q);
        const copy = (await table(q, "recovery")).find(
          (r) => r.aggregateId === previous.aggregateId,
        );
        assert.deepEqual(copy.payload, previous.payload);
        assert.deepEqual(copy.original.chain[0].op, previous);
        assert.equal((await table(q, "drafts")).length, 0);
        assert.deepEqual(sends, []);
      },
    );
    await t.test(
      "Browse every archived copy offline across account changes",
      async (t) => {
        t.after(() => b.setOffline(false));
        const copies = await table(q, "recovery");
        assert.equal(copies.length, 3);
        // Extend the real ingredient and recipe archive without replaying its operations.
        const [bundle] = await build({
          configFile: false,
          logLevel: "error",
          build: {
            write: false,
            lib: {
              entry: "packages/sync/dist/store.js",
              formats: ["iife"],
              name: "ArchiveLab",
              fileName: () => "archive.js",
            },
          },
        });
        const peer = await b.newPage();
        await peer.goto(url);
        await text("Sincronizado", peer);
        await peer.addScriptTag({ content: bundle.output[0].code });
        async function extend(size, reload = true) {
          await peer.evaluate(
            async ({ account, copies, size }) => {
              const db = new window.ArchiveLab.LocalStore(account);
              const count = await db.recovery.count();
              await db.recovery.bulkAdd(
                Array.from({ length: size - count }, (_, index) => {
                  const i = count + index + 1;
                  const row = structuredClone(copies[i % 2 ? 2 : 0]);
                  row.payload.name = "Archivo privado " + i;
                  row.original.draft.updatedAt = "2026-12-17T00:00:00.000Z";
                  return row;
                }),
              );
              db.close();
            },
            { account: a, copies, size },
          );
          assert.equal((await table(q, "recovery")).length, size);
          if (!reload) return;
          await q.reload();
          await text("Pendientes: 0", q);
          await q.locator("summary").click();
        }
        await b.setOffline(true);
        await extend(21);
        const rows = q.locator("details pre");
        await rows.nth(19).waitFor();
        assert.equal(await rows.count(), 20);
        const next = q.getByRole("button", { name: "Siguiente página" });
        assert.ok(
          await next.isVisible(),
          "21 archived rows but only 20 reachable",
        );
        await next.click();
        await rows.filter({ hasText: "Archivo privado 21" }).waitFor();
        await extend(41);
        let expected = await table(q, "recovery");
        const readPage = async (start) => {
          await rows
            .filter({ hasText: expected[start].payload.name })
            .first()
            .waitFor();
          assert.deepEqual(
            (await rows.allTextContents()).map((s) => JSON.parse(s)),
            expected.slice(start, start + 20),
          );
        };
        await readPage(0);
        await next.click();
        await readPage(20);
        await next.click();
        await readPage(40);
        await button("Página anterior", q);
        await readPage(20);
        await extend(100);
        expected = await table(q, "recovery");
        const requests = [];
        const track = (r) => {
          if (new URL(r.url()).pathname.startsWith("/api/"))
            requests.push(r.method());
        };
        b.on("request", track);
        for (let first = 0; first < 100; first += 20) {
          if (first) await next.click();
          await readPage(first);
        }
        assert.ok(await next.isDisabled());
        await button("Página anterior", q);
        await readPage(60);
        await extend(101, false);
        await text("Página 4 de 6", q);
        expected = await table(q, "recovery");
        await readPage(60);
        await next.click();
        await readPage(80);
        await next.click();
        await readPage(100);
        assert.deepEqual(requests, []);
        b.off("request", track);
        assert.deepEqual(
          await peer.evaluate(async (account) => {
            const db = new window.ArchiveLab.LocalStore({
              ...account,
              workspace: { ...account.workspace, id: crypto.randomUUID() },
            });
            const count = await db.recovery.count();
            await db.recovery.add({
              aggregateId: crypto.randomUUID(),
              payload: null,
              original: null,
            });
            const after = await db.recovery.count();
            db.close();
            return [count, after];
          }, a),
          [0, 1],
        );
        await peer.close();
        const pushes = [];
        q.on("request", (r) => {
          if (r.url().endsWith("/sync/push"))
            pushes.push(r.postDataJSON().operations);
        });
        await b.setOffline(false);
        await text("Sincronizado", q);
        await observeIdentity(q);
        await login(b, {
          ...credentials,
          name: "Ana",
          email: uuid() + "@example.org",
        });
        await text("Hola, Ana", q);
        await text("Sincronizado", q);
        assert.equal(await q.locator("summary").count(), 0);
        assert.equal(await q.evaluate(() => window.exposed), false);
        await login(b, credentials, false);
        await text("Hola, Eva", q);
        await text("Sincronizado", q);
        await q.locator("summary").click();
        await readPage(0);
        await next.click();
        await readPage(20);
        await next.click();
        await readPage(40);
        await next.click();
        await readPage(60);
        await next.click();
        await readPage(80);
        await next.click();
        await readPage(100);
        const archived = JSON.parse(await rows.first().textContent());
        assert.deepEqual(pushes, []);
        await b.setOffline(true);
        await button("Recetas", q);
        await cook(
          q,
          archived.payload.name,
          archived.payload.ingredients.map(
            (line) => archived.original.draft.references[line.id].name,
          ),
          false,
        );
        await text("Pendientes: 1", q);
        await b.setOffline(false);
        await text("Sincronizado", q);
        assert.equal(pushes.flat().length, 1);
        assert.equal(pushes[0][0].type, "create");
        assert.equal(pushes[0][0].payload.name, archived.payload.name);
        assert.deepEqual(await table(q, "recovery"), expected);
        await button("Volver al recetario", q);
      },
    );
    await t.test(
      "Voluntary logout, cancellation, offline queue and forced revocation",
      async () => {
        const prompts = [];
        let accept = false;
        p.on("dialog", (d) => {
          prompts.push(d.message());
          return accept ? d.accept() : d.dismiss();
        });
        await button("Editar");
        await field("Paso 1").fill("Modificado");
        await p.getByRole("button", { name: "Perfil y preferencias" }).click();
        await button("Cerrar sesión");
        assert.match(prompts[0], /sin guardar/);
        assert.doesNotMatch(prompts[0], /pendiente/);
        assert.equal(await field("Paso 1").inputValue(), "Modificado");
        await c.setOffline(true);
        await button("Guardar receta");
        await text("Pendientes: 1");
        const [pending] = await table(p, "outbox");
        await button("Ingredientes");
        await button("Nuevo ingrediente");
        await field("Nombre del ingrediente").fill("Sin guardar");
        await p.getByRole("button", { name: "Perfil y preferencias" }).click();
        await button("Cerrar sesión");
        assert.match(prompts[1], /sin guardar.*pendiente/);
        assert.equal(
          await field("Nombre del ingrediente").inputValue(),
          "Sin guardar",
        );
        accept = true;
        await p.getByRole("button", { name: "Perfil y preferencias" }).click();
        await button("Cerrar sesión");
        // Hiding the account precedes the IndexedDB logout transaction.
        // Keep the context offline until local blocking has completed.
        await p.getByText(/Acceso local bloqueado/).waitFor();
        assert.equal(await p.getByText("Hola, Eva").count(), 0);
        assert.equal(prompts.length, 3);
        assert.deepEqual((await table(p, "outbox"))[0].op, pending.op);
        const signout = p.waitForResponse((r) =>
          r.url().endsWith("/api/auth/sign-out"),
        );
        await c.setOffline(false);
        assert.ok((await signout).ok());
        await p.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
        assert.equal(
          (
            await c.request.get(url + "/api/workspaces/access", {
              headers: { "x-mise-sync": "3" },
            })
          ).status(),
          401,
        );
        await login(c, credentials, false);
        await p.reload();
        await p.getByRole("button", { name: "Recetas", exact: true }).click();
        await text("Sincronizado");
        await p.getByText("Sopa roja", { exact: true }).click();
        await button("Editar");
        await field("Paso 1").fill("Bloquear");
        await p.route("**/api/workspaces/access", (r) =>
          r.fulfill({ status: 401 }),
        );
        await p.getByRole("button", { name: "Perfil y preferencias" }).click();
        await button("Sincronizar ahora");
        await p.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
        assert.equal(prompts.length, 3);
        assert.equal(await field("Paso 1").count(), 0);
        const clean = [];
        q.on("dialog", (d) => {
          clean.push(d.message());
          return d.dismiss();
        });
        await button("Recetas", q);
        await button("Nueva receta", q);
        await q.getByRole("button", { name: "Perfil y preferencias" }).click();
        await button("Cerrar sesión", q);
        await q.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
        assert.deepEqual(clean, []);
      },
    );
  },
);
