import { z } from "zod";
const text = z
  .string()
  .refine((s) => !/[\uD800-\uDFFF]/u.test(s) && !s.includes("\0"));
export const workspaceIdSchema = z.uuid().toLowerCase();
export const stagingSchema = z.strictObject({
  format: z.literal("mise-import-staging-v1"),
  recipes: z
    .array(
      z.strictObject({
        name: text.trim().min(1).max(120),
        category: z.enum(["BREAKFAST", "LUNCH", "DINNER"]),
        suggestedServings: z
          .int()
          .positive()
          .max(2147483647)
          .nullish()
          .transform((n) => n ?? 2),
        ingredientsRaw: text.nullable(),
        preparationRaw: text.nullable(),
        source: z.strictObject({
          sheet: text.trim().min(1),
          row: z.int().positive(),
        }),
      }),
    )
    .min(1),
});
