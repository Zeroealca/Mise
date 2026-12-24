import { readOutbox } from "./read-outbox.mjs";
import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  setup,
  amount,
  click,
  see,
  openList,
  options,
} from "./shopping-fixture.mjs";
import { profile, issue, preview, access } from "./kitchen-sharing-fixture.mjs";

const pull = (p) =>
  p.waitForResponse((r) => r.url().includes("/sync/pull?"), { timeout: 35000 });
const leader = (p, n) =>
  p.waitForFunction(
    async (n) =>
      (await navigator.locks.query()).held.filter((l) =>
        l.name.startsWith("shopping-poll:"),
      ).length === n,
    n,
  );
test(
  "F8.3 shared shopping, two users, handoff, offline conflict and removal",
  { ...options, timeout: 150000 },
  async (t) => {
    const { p: a, browser, login, url, c } = await setup(t, 51883);
    await leader(a, 0);
    const second = await browser.newContext();
    second.setDefaultTimeout(8000);
    await login(second, {
      name: "Inés",
      email: crypto.randomUUID() + "@example.org",
      password: crypto.randomUUID(),
    });
    const b = await second.newPage();
    await b.goto(url);
    await see(b, "Sincronizado");
    await profile(a);
    const code = await issue(a);
    await click(a, "Cerrar");
    await profile(b);
    await preview(b, code);
    await click(b, "Confirmar incorporación");
    await click(b, "Entendido");
    await openList(b);
    await a.evaluate(() => dispatchEvent(new Event("focus")));
    await leader(a, 1);
    await leader(b, 1);
    const peer = await second.newPage();
    await peer.goto(url);
    await openList(peer);
    await peer.waitForFunction(async () =>
      (await navigator.locks.query()).pending.some((l) =>
        l.name.startsWith("shopping-poll:"),
      ),
    );
    for (const p of [a, b, peer]) await see(p, "Sincronizado");
    const start = Date.now();
    const rows = [];
    let measuring = true;
    for (const [i, p] of [a, b, peer].entries())
      p.on("requestfinished", (r) => {
        const path = new URL(r.url()).pathname;
        if (measuring && path.startsWith("/api/"))
          rows.push(
            r
              .sizes()
              .then((s) => [
                i,
                path,
                Date.now() - start,
                s.requestHeadersSize + s.requestBodySize,
                s.responseHeadersSize + s.responseBodySize,
              ]),
          );
      });
    await Promise.all([pull(a), pull(b)]);
    await see(b, "Sincronizado");
    await new Promise((resolve) => setTimeout(resolve, 400));
    measuring = false;
    const traffic = await Promise.all(rows);
    t.diagnostic(JSON.stringify(traffic));
    assert.deepEqual(traffic.map((r) => r[1]).sort(), [
      "/api/sync/pull",
      "/api/sync/pull",
      "/api/workspaces/access",
      "/api/workspaces/access",
    ]);
    await amount(peer).fill("334");
    await b.close();
    await leader(peer, 1);
    await amount(a).fill("200");
    await Promise.all([
      click(a, "Registrar compra"),
      peer.getByRole("checkbox", { name: "Sal", exact: true }).click(),
    ]);
    await see(peer, "Sincronizado");
    await peer.getByText(/Comprado 200 g/).waitFor({ timeout: 35000 });
    await a
      .getByRole("checkbox", { name: "Sal", exact: true, checked: true })
      .waitFor({ timeout: 35000 });
    assert.equal(await amount(peer).inputValue(), "334");
    await click(peer, "Registrar compra");
    await click(peer, "Conservar compra actual");
    await c.setOffline(true);
    await second.setOffline(true);
    await leader(peer, 0);
    await Promise.all(
      [a, peer].map(async (p, i) => {
        await amount(p).fill(i ? "440" : "330");
        await click(p, "Registrar compra");
        await p.getByText(i ? /Comprado 440 g/ : /Comprado 330 g/).waitFor();
      }),
    );
    await c.setOffline(false);
    await see(a, "Sincronizado");
    await second.setOffline(false);
    await see(peer, "Conflicto");
    await leader(peer, 1);
    await a.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await leader(a, 0);
    await a.evaluate(() => {
      delete document.visibilityState;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await leader(a, 1);
    await click(a, "Recetas");
    await leader(a, 0);
    await profile(a);
    await click(a, "Ver miembros");
    a.once("dialog", (d) => d.accept());
    const member = await access(second, url);
    const pending = await readOutbox(peer, member);
    assert.ok(pending.some((row) => row.state === "conflict"));
    await click(a, "Expulsar a Inés");
    await see(a, "Acceso retirado.");
    await peer
      .getByText("Opciones de Pollo")
      .waitFor({ state: "detached", timeout: 35000 });
    await leader(peer, 0);
    assert.equal((await access(second, url)).workspace.role, "OWNER");
    assert.deepEqual(await readOutbox(peer, member), pending);
  },
);
