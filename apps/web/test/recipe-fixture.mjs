import { createServer } from "../../api/dist/server.js";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
export async function fixture(t, port) {
  const url = "http://127.0.0.1:" + port;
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
  await app.listen(port, "127.0.0.1");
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
  return { url, browser, c, credentials, login };
}
