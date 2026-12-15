import assert from "node:assert/strict";
import test from "node:test";
import { testDatabaseUrl } from "../src/database/test-url.ts";

test("test connections allow only the dedicated local database", () => {
  const local = "postgresql://127.0.0.1:55438/mise_test";
  assert.equal(testDatabaseUrl(local), local);
  for (const value of [
    undefined,
    "invalid",
    "postgresql://example.neon.tech/mise_test",
    "postgresql://localhost/mise",
    local + "?host=example.neon.tech",
    "https://localhost/mise_test",
  ]) {
    assert.throws(() => testDatabaseUrl(value), /TEST_DATABASE_URL/);
  }
});
