import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { readFile, readdir } from "node:fs/promises";
import { readAccess, request } from "../src/session.ts";

test("cold startup retries only a transient read, with distinct deadlines", async (t) => {
  const deadlines = [];
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, "timeout", (ms) => {
    deadlines.push(ms);
    return timeout(ms);
  });
  t.mock.method(globalThis, "setTimeout", (cb) => queueMicrotask(cb));
  let attempts = 0;
  let status = 503;
  t.mock.method(globalThis, "fetch", async () => {
    attempts++;
    if (attempts === 2) return Response.json({ ok: true });
    if (!status) throw new DOMException("Timeout", "TimeoutError");
    return new Response(null, { status });
  });
  for (status of [503, 504, 0]) {
    attempts = 0;
    assert.deepEqual(await readAccess(), { ok: true });
    assert.deepEqual(deadlines.splice(0), [95000, 70000, 70000]);
  }
  for (status of [401, 403, 404]) {
    attempts = 0;
    await assert.rejects(readAccess(), { status });
    assert.equal(attempts, 1);
  }
  status = 504;
  for (const path of ["/auth/sign-in/social", "/sync/push"]) {
    attempts = 0;
    await assert.rejects(request(path, {}), { status });
    assert.equal(attempts, 1);
  }
  assert.deepEqual(deadlines.slice(-2), [95000, 12000]);
});

const root = new URL("../dist/", import.meta.url);
test("web artifacts include font licenses and exclude server settings", async () => {
  const sw = await readFile(new URL("sw.js", root), "utf8");
  for (const font of ["inter", "lora"]) {
    const file = font + "-LICENSE.txt";
    assert.ok(sw.includes(file));
    assert.match(
      await readFile(new URL(file, root), "utf8"),
      /SIL OPEN FONT LICENSE/i,
    );
  }
  for (const name of await readdir(root, { recursive: true })) {
    if (!/\.(html|js|css|json|map|webmanifest)$/.test(name)) continue;
    const asset = await readFile(new URL(name, root), "utf8");
    assert.ok(
      !/ALLOWED_EMAILS|MISE_PROXY_SECRET|GOOGLE_CLIENT_SECRET|BETTER_AUTH_SECRET|postgresql:\/\//.test(
        asset,
      ),
    );
    for (const key of [
      "ALLOWED_EMAILS",
      "GOOGLE_CLIENT_SECRET",
      "BETTER_AUTH_SECRET",
      "MISE_PROXY_SECRET",
    ]) {
      if (process.env[key]) assert.ok(!asset.includes(process.env[key]));
    }
  }
});
test("Chrome cold first access keeps waiting past 12s and offers only Google", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block" });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/workspaces/access") {
      await gate;
      return route.fulfill({ status: 401 });
    }
    if (path === "/api/providers")
      return route.fulfill({ json: { google: true, googleOnly: true } });
    if (path.startsWith("/assets/") || path === "/registro")
      return route.fulfill({
        path: "apps/web/dist" + (path === "/registro" ? "/index.html" : path),
      });
    return route.abort();
  });
  await page.goto("https://mise.example/registro");
  await page.getByText(/El servidor puede estar iniciándose/).waitFor();
  await new Promise((resolve) => setTimeout(resolve, 10000));
  assert.ok(
    await page.getByText(/El servidor puede estar iniciándose/).isVisible(),
  );
  release();
  await page.getByText("Continuar con Google").waitFor({ timeout: 5000 });
  assert.equal(new URL(page.url()).pathname, "/ingresar");
  assert.equal(await page.locator("input, a[href='/registro']").count(), 0);
});

test("mobile Google recovery starts a fresh sign-in on explicit retry", async (t) => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({
    serviceWorkers: "block",
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  let starts = 0;
  await page.route("**/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/workspaces/access")
      return route.fulfill({ status: 401 });
    if (path === "/api/providers")
      return route.fulfill({ json: { google: true, googleOnly: true } });
    if (path === "/api/auth/sign-in/social") {
      starts++;
      return route.fulfill({
        json: { url: "https://accounts.google.com/mock" },
      });
    }
    if (path === "/mock") return route.fulfill({ body: "Google" });
    if (path.startsWith("/assets/") || path === "/ingresar")
      return route.fulfill({
        path: "apps/web/dist" + (path === "/ingresar" ? "/index.html" : path),
      });
    return route.abort();
  });
  await page.goto("https://mise.example/ingresar?error=state_mismatch");
  await page.getByText(/ya no es válido/).waitFor({ timeout: 5000 });
  assert.equal(starts, 0);
  await page.getByRole("button", { name: "Reintentar con Google" }).tap();
  await page.waitForURL("https://accounts.google.com/mock", { timeout: 5000 });
  assert.equal(starts, 1);
});
