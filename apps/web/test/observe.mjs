// Do not pass a Promise to Playwright waitForFunction. Each
// observation finishes before the next one starts, including in background tabs.
import { setImmediate as yieldTurn } from "node:timers/promises";

export async function untilTrue(read, timeout = 5000) {
  const end = performance.now() + timeout;
  do {
    if ((await read()) === true) return;
    await yieldTurn();
  } while (performance.now() < end);
  throw new Error("Condition never became true");
}

export function waitForLock(page, name, held = true) {
  return untilTrue(() =>
    page.evaluate(
      async ({ name, held }) =>
        (await navigator.locks.query()).held.some(
          (lock) => lock.name === name,
        ) === held,
      { name, held },
    ),
  );
}

export function waiting(page) {
  return page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return r?.active?.state === "activated" && r.waiting?.state === "installed";
  });
}
