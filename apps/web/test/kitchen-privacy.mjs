import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
import { click, field, see } from "./shopping-fixture.mjs";
import { PrismaService } from "../../api/dist/database/prisma.module.js";

// Same workspace and user, two different admissions, followed by a cookie
// change while a response for the previous identity is held in transit.
test("F8.1B continuous DOM isolation on direct readmission and late access", async (t) => {
  const { url, c, login } = await fixture(t, 51687);
  const db = new PrismaService();
  t.after(() => db.$disconnect());
  const a = await (
    await c.request.get(url + "/api/workspaces/access", {
      headers: { "X-Mise-Sync": "3" },
    })
  ).json();
  const host = await db.user.create({
    data: { name: "Test", email: crypto.randomUUID() + "@example.org" },
    include: { personalWorkspace: true },
  });
  const workspaceId = host.personalWorkspace.id,
    userId = a.user.id;
  async function admit(name) {
    await db.workspace.update({ where: { id: workspaceId }, data: { name } });
    return db.workspaceMember.create({
      data: { workspaceId, userId, role: "MEMBER" },
    });
  }
  const first = await admit("Cocina inicial");
  const p = await c.newPage();
  const sends = [];
  c.on("request", (r) => {
    if (r.url().endsWith("/sync/push")) sends.push(r.postDataJSON());
  });
  await p.goto(url);
  await see(p, "Sincronizado");
  await p
    .getByText("Cocina inicial", { exact: true })
    .waitFor({ state: "attached" });
  await c.setOffline(true);
  await click(p, "Recetas");
  await click(p, "Nueva receta");
  await field(p, "Nombre de la receta").fill("Pendiente anterior");
  await field(p, "Desayuno").check();
  await click(p, "Guardar receta");
  await see(p, "Pendiente anterior");
  await click(p, "Editar");
  await field(p, "Nombre de la receta").fill("Campo anterior");
  await p.evaluate(() => {
    window.exposures = [];
    let stage = 0;
    new MutationObserver((records) => {
      const text = document.body.textContent;
      if (text.includes("Cocina renovada")) stage = Math.max(stage, 1);
      if (text.includes("Hola, Luis")) stage = 2;
      const fields = [...document.querySelectorAll("input,textarea")].map(
        (n) => n.value,
      );
      const added = records.flatMap((r) =>
        [...r.addedNodes].map((n) => n.textContent),
      );
      const values = [text, ...fields, ...added].join(" ");
      if (
        stage &&
        /Pendiente anterior|Campo anterior|Cocina inicial/.test(values)
      )
        window.exposures.push("old grant");
      if (stage === 2 && /Cocina renovada|Hola, Eva/.test(values))
        window.exposures.push("old user");
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  });
  await db.workspaceMember.delete({
    where: { membershipId: first.membershipId },
  });
  const next = await admit("Cocina renovada");
  assert.notEqual(next.membershipId, first.membershipId);
  await c.setOffline(false);
  await p
    .getByText("Cocina renovada", { exact: true })
    .waitFor({ state: "attached" });
  await see(p, "Sincronizado");
  await click(p, "Recetas");
  assert.equal(await p.getByText("Pendiente anterior").count(), 0);
  const held = Promise.withResolvers(),
    release = Promise.withResolvers(),
    done = Promise.withResolvers();
  await p.route(
    "**/api/workspaces/access",
    async (r) => {
      const response = await r.fetch();
      assert.equal(
        (await response.json()).workspace.membershipId,
        next.membershipId,
      );
      held.resolve();
      await release.promise;
      await r.fulfill({ response }).catch(() => {});
      done.resolve();
    },
    { times: 1 },
  );
  await p.evaluate(() => dispatchEvent(new Event("focus")));
  await held.promise;
  await login(c, {
    email: crypto.randomUUID() + "@example.org",
    name: "Luis",
    password: crypto.randomUUID(),
  });
  await see(p, "Hola, Luis");
  release.resolve();
  await done.promise;
  await see(p, "Sincronizado");
  assert.deepEqual(await p.evaluate(() => window.exposures), []);
  assert.equal(sends.length, 0);
});
