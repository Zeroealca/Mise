import { z } from "zod";
import { validQuantity } from "@mise/domain";
export {
  addAmounts,
  balance,
  consolidate,
  displayAmount,
  selectedEntries,
  type Need,
} from "@mise/domain";
const id = z.uuid().toLowerCase();
const common = z.strictObject({
  planId: id,
  listId: id,
  start: z.iso.date(),
  end: z.iso.date(),
  name: z.string().trim().min(1).max(120),
  note: z.string().trim().max(300),
  excluded: z.boolean(),
  bought: z.union([
    z.boolean(),
    z
      .string()
      .max(6000)
      .regex(/^(0|[1-9]\d*(\/[1-9]\d*)?)$/),
  ]),
});
export const shoppingSchema = z
  .union([
    common.extend({
      ingredientId: id,
      unit: z.enum([
        "g",
        "ml",
        "unit",
        "cup",
        "tsp",
        "tbsp",
        "clove",
        "pinch",
        "taste",
      ]),
      quantity: z.null(),
    }),
    common.extend({
      ingredientId: z.null(),
      unit: z.string().trim().max(30),
      quantity: z.string().refine(validQuantity).nullable(),
      excluded: z.literal(false),
    }),
  ])
  .refine(
    (r) =>
      r.start <= r.end &&
      (typeof r.bought === "boolean") ===
        (r.ingredientId === null ? r.quantity === null : r.unit === "taste"),
  );
export type Purchase = z.infer<typeof shoppingSchema>;
export const listKey = (planId: string, start: string, end: string) =>
  [planId, start, end].join(":");
export const productKey = (
  r: Pick<Purchase, "listId" | "ingredientId" | "unit">,
) => [r.listId, r.ingredientId, r.unit].join(":");
// UUIDv8, first 128 bits of SHA-256 with version and variant reserved.
export function shoppingId(hash: string) {
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    "8" + hash.slice(13, 16),
    "a" + hash.slice(17, 20),
    hash.slice(20, 32),
  ].join("-");
}
