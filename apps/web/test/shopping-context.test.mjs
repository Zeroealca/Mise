import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { PrismaService } from "../../api/dist/database/prisma.module.js";

import {
  options,
  setup,
  observe,
  documentReady,
  click,
  see,
  assertClean,
  openList,
} from "./shopping-fixture.mjs";
test(
  "F5.1 backend outage allows print, known revocation removes it",
  options,
  async (t) => {
    const { p } = await setup(t, 51585);
    let status = 503;
    await p.route("**/api/workspaces/access", (r) =>
      r.fulfill({ status, body: "{}" }),
    );
    await p.getByRole("button", { name: "Perfil y preferencias" }).click();
    await click(p, "Sincronizar ahora");
    await see(p, "Servidor temporalmente no disponible");
    await p.getByText("Producto adicional", { exact: true }).click();
    await p.getByLabel("Nota opcional", { exact: true }).fill("Nota privada");
    await observe(p);
    await documentReady(p);
    status = 401;
    await p.evaluate(() => dispatchEvent(new Event("focus")));
    await p.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
    await assertClean(p);
    assert.equal(await p.locator("input[name=note]").count(), 0);
  },
);
test(
  "F5.1 offline expiry clears print without afterprint or interaction",
  options,
  async (t) => {
    const { p, c } = await setup(t, 51586);
    await c.setOffline(true);
    await p.evaluate(async () => {
      const req = indexedDB.open("mise-access");
      await new Promise((resolve) => {
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction("access", "readwrite"),
            table = tx.objectStore("access"),
            read = table.get("active");
          read.onsuccess = () =>
            table.put(
              {
                ...read.result,
                expiresAt: new Date(Date.now() + 5000).toISOString(),
              },
              "active",
            );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      });
    });
    await p.reload();
    await openList(p);
    await p.getByText("Producto adicional", { exact: true }).click();
    await p.getByLabel("Nota opcional", { exact: true }).fill("Nota privada");
    await observe(p);
    await documentReady(p);
    await p.getByText(/Tu sesión venció/).waitFor();
    await assertClean(p);
    assert.equal(await p.locator("input[name=note]").count(), 0);
  },
);
test(
  "F5.1 a different workspace invalidates the previous print",
  options,
  async (t) => {
    const { p, c, url } = await setup(t, 51587);
    await p.getByText("Producto adicional", { exact: true }).click();
    await p.getByLabel("Nota opcional", { exact: true }).fill("Nota privada");
    await observe(p);
    await documentReady(p);
    const access = await (
      await c.request.get(url + "/api/workspaces/access", {
        headers: { "x-mise-sync": "3" },
      })
    ).json();
    const { workspace, user } = access;
    const db = new PrismaService();
    t.after(() => db.$disconnect());
    // Keep the same session. A real external grant must block the legacy client.
    const host = await db.user.create({
      data: { email: crypto.randomUUID() + "@example.org", name: "Host" },
      include: { personalWorkspace: true },
    });
    const workspaceId = host.personalWorkspace.id;
    await db.workspace.update({
      where: { id: workspaceId },
      data: { name: "Otra cocina" },
    });
    const member = await db.workspaceMember.create({
      data: { workspaceId, userId: user.id, role: "MEMBER" },
    });
    const endpoint = url + "/api/workspaces/access";
    assert.equal((await c.request.get(endpoint)).status(), 426);
    const active = await (
      await c.request.get(endpoint, { headers: { "x-mise-sync": "3" } })
    ).json();
    assert.equal(active.user.id, user.id);
    assert.equal(active.workspace.membershipId, member.membershipId);
    const refresh = () => p.evaluate(() => dispatchEvent(new Event("focus")));
    await refresh();
    await p
      .getByText("Otra cocina", { exact: true })
      .waitFor({ state: "attached" });
    await click(p, "Perfil y preferencias");
    await see(p, "Otra cocina");
    assert.equal(await p.getByText("Respaldo JSON").count(), 0);
    await p.keyboard.press("Escape");
    await see(p, "Sincronizado");
    await assertClean(p);
    assert.equal(await p.locator("input[name=note]").count(), 0);
    await db.workspaceMember.delete({
      where: { membershipId: member.membershipId },
    });

    const restored = (
      await (
        await c.request.get(endpoint, { headers: { "x-mise-sync": "3" } })
      ).json()
    ).workspace;
    assert.notEqual(restored.membershipId, workspace.membershipId);
    assert.deepEqual(restored, {
      ...workspace,
      membershipId: restored.membershipId,
    });
    await refresh();
    await p
      .getByText(workspace.name, { exact: true })
      .waitFor({ state: "attached" });
    await click(p, "Perfil y preferencias");
    await see(p, workspace.name);
    await p.keyboard.press("Escape");
    await openList(p);
    await documentReady(p);
    await p.evaluate(() => dispatchEvent(new Event("afterprint")));
    assert.equal(await p.locator("#print-plan").count(), 1);
  },
);
test(
  "F5.1 native Chrome print leaves no private root after logout",
  options,
  async (t) => {
    const { p } = await setup(t, 51591);
    await p.evaluate(() => {
      window.nativePrint = window.print;
    });
    await observe(p);
    await p.evaluate(() => {
      window.print = window.nativePrint;
      window.printEvents = [];
      for (const type of ["beforeprint", "afterprint"])
        addEventListener(type, () =>
          window.printEvents.push([
            type,
            !!document.querySelector("#print-plan"),
          ]),
        );
    });
    await click(p, "Imprimir o guardar PDF");
    await p.waitForFunction(() => window.printEvents.length > 0);
    const events = await p.evaluate(() => window.printEvents);
    console.log("Native Chrome print events", events);
    assert.deepEqual(events[0], ["beforeprint", true]);
    await p.getByRole("button", { name: "Perfil y preferencias" }).click();
    await click(p, "Cerrar sesión");
    await p.getByRole("heading", { name: "Iniciar sesión" }).waitFor();
    await assertClean(p);
    assert.equal(await p.locator("input[name=note]").count(), 0);
  },
);
