import test from "node:test";
import assert from "node:assert/strict";
import { untilTrue } from "./observe.mjs";

test("await both false results and the asynchronous state change", async () => {
  const values = [];
  let ready = false;
  await untilTrue(async () => {
    const observed = ready;
    await Promise.resolve();
    values.push(observed);
    if (values.length === 2) ready = true;
    return observed;
  });
  assert.deepEqual(values, [false, false, true]);
});
test("an asynchronous false is never a successful observation", async () => {
  await assert.rejects(
    untilTrue(async () => false, 25),
    /never became true/,
  );
});
