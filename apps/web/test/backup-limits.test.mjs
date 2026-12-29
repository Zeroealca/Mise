import { test } from "node:test";
import assert from "node:assert/strict";
import { exportBackup, parseBackup, maxBackup } from "@mise/sync";

test("F5-03 backup limits distinguish byte size and records before download", async () => {
  const db = {
    account: { workspace: { role: "OWNER" } },
    assertActive() {},
    visible: async () =>
      Array.from({ length: 5001 }, () => ({
        entity: "ingredient",
        aggregateId: crypto.randomUUID(),
        payload: {},
      })),
  };
  await assert.rejects(exportBackup(db), {
    name: "RangeError",
    message: "5000 registros",
  });
  await assert.rejects(parseBackup("á".repeat(maxBackup / 2 + 1)), {
    name: "RangeError",
    message: "10 MB",
  });
});
