import { LocalStore, Engine, Grants } from "@mise/sync";
import { request } from "../src/session.ts";
import { noteSchema } from "../../../packages/validation/test/note.mjs";
window.openStore = async () => {
  const grants = new Grants(),
    a = await grants.access.get("active");
  const reg = new Map([["note", { schema: noteSchema, canWrite: () => true }]]);
  window.db = new LocalStore(a, reg);
  window.run = () =>
    new Engine(db, request, async () => {}).run().then(
      () => "ok",
      (e) => e.status ?? e.name,
    );
  await db.open();
};
