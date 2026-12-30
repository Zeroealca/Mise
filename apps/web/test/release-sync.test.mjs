import "../../api/test/setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./recipe-fixture.mjs";
test(
  "F6.6 simultaneous visible and focus share one validation before dispatch",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const { url, c } = await fixture(t, 51782);
    const page = await c.newPage();
    await page.goto(url);
    const ready = page.getByText("Sincronizado", { exact: true });
    await ready.waitFor();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    const paths = [],
      sizes = [];
    page.on("requestfinished", (req) => {
      const path = new URL(req.url()).pathname;
      if (!path.startsWith("/api/")) return;
      paths.push(path);
      sizes.push(
        req.sizes().then((s) => Object.values(s).reduce((a, b) => a + b, 0)),
      );
    });
    const pull = page.waitForResponse((r) => r.url().includes("/sync/pull"));
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await pull;
    await ready.waitFor();
    await page.waitForTimeout(500);
    console.log(
      "HTTP bytes",
      (await Promise.all(sizes)).reduce((a, b) => a + b, 0),
      paths,
    );
    assert.deepEqual(paths, ["/api/workspaces/access", "/api/sync/pull"]);
  },
);
