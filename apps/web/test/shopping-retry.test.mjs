import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright-core";
import { build } from "vite";

async function limitedShopping(t) {
  const [bundle] = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      lib: {
        entry: "apps/web/test/retry-client.mjs",
        formats: ["iife"],
        name: "RetryLab",
      },
    },
  });
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext();
  context.setDefaultTimeout(4500);
  const now = Date.now();
  await context.clock.install({ time: now });
  const account = {
    user: { id: crypto.randomUUID(), name: "Ana", email: "a@example.org" },
    workspace: {
      id: crypto.randomUUID(),
      membershipId: crypto.randomUUID(),
      role: "OWNER",
      name: "Casa",
      hasOtherMembers: true,
    },
    protocol: 3,
    context: "test",
    grantExpiresAt: new Date(now + 600000).toISOString(),
    expiresAt: new Date(now + 600000).toISOString(),
  };
  const paths = [];
  let limited = false;
  let gate;
  await context.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<body>Lab</body>",
      });
    if (!path.startsWith("/api/")) return route.abort();
    paths.push(path);
    if (path === "/api/workspaces/access") {
      if (gate) await gate(route.request().frame().page());
      return route.fulfill({ json: account });
    }
    if (limited)
      return route.fulfill({
        status: 429,
        headers: { "Retry-After": "120" },
      });
    return route.fulfill({
      json: { records: [], nextCursor: "initial", hasMore: false },
    });
  });
  const state = (p, s) =>
    p.waitForFunction((value) => window.states.at(-1) === value, s, {
      polling: "raf",
    });
  const locks = (p, count) =>
    p.waitForFunction(async (expected) => {
      const { held, pending } = await navigator.locks.query();
      const poll = (l) => l.name.startsWith("shopping-poll:");
      return (
        held.filter(poll).length === 1 &&
        pending.filter(poll).length === expected
      );
    }, count);
  const open = async () => {
    const p = await context.newPage();
    await p.goto("http://127.0.0.1/");
    await p.addScriptTag({ content: bundle.output[0].code });
    await p.evaluate((a) => window.start(a), account);
    await state(p, "ready");
    return p;
  };
  const a = await open();
  await locks(a, 0);
  const b = await open();
  await locks(b, 1);
  const c = await open();
  await locks(c, 2);
  const turn = ["/api/workspaces/access", "/api/sync/pull"];
  paths.length = 0;
  limited = true;
  await context.clock.fastForward(31000);
  await state(a, "limited");
  assert.deepEqual(paths, turn);
  return {
    a,
    b,
    c,
    context,
    account,
    now,
    state,
    locks,
    paths,
    turn,
    resume: () => {
      limited = false;
    },
    hold: (fn) => {
      gate = fn;
    },
  };
}

test(
  "F8.3.1: Retry-After survives focus, hidden leader and closed successor",
  { timeout: 30000 },
  async (t) => {
    const { a, b, c, context, account, state, locks, paths, turn, resume } =
      await limitedShopping(t);
    await a.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await locks(c, 1);
    await b.close();
    await locks(c, 0);
    await context.clock.fastForward(117000);
    await c.evaluate(async () => {
      window.states.length = 0;
      dispatchEvent(new Event("focus"));
    });
    await state(c, "limited");
    assert.deepEqual(paths, turn);
    resume();
    await context.clock.fastForward(3100);
    await state(c, "ready");
    await state(a, "ready");
    await c.waitForTimeout(200);
    assert.deepEqual(paths, [...turn, ...turn]);

    // F81-02: an ordinary focus while access is running still requests
    // another validation, even after a shared retry has completed.
    const entered = Promise.withResolvers(),
      release = Promise.withResolvers();
    await c.route(
      "**/workspaces/access",
      async (route) => {
        entered.resolve();
        await release.promise;
        await route.fulfill({ json: account });
      },
      { times: 1 },
    );
    const focus = () => c.evaluate(() => dispatchEvent(new Event("focus")));
    await focus();
    await entered.promise;
    await c.route("**/workspaces/access", (route) => route.abort(), {
      times: 1,
    });
    await focus();
    release.resolve();
    await state(c, "offline");
  },
);

for (const first of ["direct", "poll"]) {
  test(
    "F8.3.2: one retry in Chrome with " + first + " first",
    { timeout: 30000 },
    async (t) => {
      const { a, b, context, now, paths, turn, resume, hold } =
        await limitedShopping(t);
      await context.clock.fastForward(115000);
      assert.equal(
        await b.evaluate(() => window.direct().catch((e) => e.status)),
        429,
      );
      assert.deepEqual(paths, turn);
      resume();
      const entered = Promise.withResolvers(),
        release = Promise.withResolvers();
      const winner = first === "direct" ? b : a;
      hold(async (p) => {
        entered.resolve(p);
        await release.promise;
      });
      // Move wall time past the deadline before firing the leader's timer.
      if (first === "direct") await context.clock.setFixedTime(now + 155000);
      else await context.clock.fastForward(6000);
      const direct = () => b.evaluate(() => window.direct());
      let drain;
      try {
        if (first === "direct") drain = direct();
        assert.ok((await entered.promise) === winner);
        if (first === "direct") await context.clock.fastForward(6000);
        else drain = direct();
        await a.waitForFunction(async () =>
          (await navigator.locks.query()).pending.some(
            (l) => l.name === window.turnLock,
          ),
        );
      } finally {
        release.resolve();
      }
      await drain;
      await a.evaluate(() =>
        navigator.locks.request(window.turnLock, () => {}),
      );
      assert.deepEqual(paths, [...turn, ...turn]);
      // A fresh transition still needs its own authorization.
      await direct();
      assert.deepEqual(paths, [...turn, ...turn, ...turn]);
    },
  );
}
