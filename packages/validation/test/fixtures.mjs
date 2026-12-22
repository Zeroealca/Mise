import { noteSchema } from "./note.mjs";
import "fake-indexeddb/auto";
import { z } from "zod";
import { LocalStore } from "../../sync/dist/index.js";
const canWrite = (role) => role === "OWNER";
export const fixtures = new Map([
  ["note", { schema: noteSchema, canWrite }],
  [
    "pair",
    {
      schema: z.strictObject({ values: z.tuple([z.int(), z.int()]) }),
      canWrite,
    },
  ],
]);
export class FixtureStore extends LocalStore {
  constructor(account) {
    super(account, fixtures);
    // Browser grants are normally published by prepareOwner.
    if (account.workspace.role === "OWNER" && account.workspace.membershipId)
      this.on("populate", (tx) =>
        tx.table("meta").put(account.workspace.membershipId, "owner"),
      );
  }
  async note(text, id) {
    const context = id ? (await this.edit(id)).context : this.create("note");
    return this.write(
      context,
      text === null ? "delete" : id ? "update" : "create",
      text === null ? null : { text },
    );
  }
}

const schema = z.strictObject({
  name: z.string().min(1),
  categories: z.array(z.enum(["breakfast", "lunch"])).nonempty(),
  portions: z.int().positive(),
  ingredients: z.array(
    z.strictObject({ id: z.uuid(), qty: z.number().positive() }),
  ),
  steps: z.array(z.string().min(1)).nonempty(),
});
fixtures.set("sample", { schema, canWrite: (r) => r === "OWNER" });
