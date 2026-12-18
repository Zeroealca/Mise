import { z } from "zod";
import { validQuantity, normalizeName } from "@mise/domain";
export { scale, normalizeName } from "@mise/domain";
export const categories = {
  BREAKFAST: "Desayuno",
  LUNCH: "Almuerzo",
  DINNER: "Merienda",
};
export const units = {
  g: "g",
  kg: "kg",
  ml: "ml",
  l: "L",
  unit: "Unidades",
  tsp: "Cucharaditas",
  tbsp: "Cucharadas",
  cup: "Tazas",
  clove: "Dientes",
  pinch: "Pizcas",
  pending: "Cantidad pendiente",
  taste: "Al gusto",
};
const name = z.string().trim().min(1).max(120);
export const ingredientSchema = z
  .strictObject({ name, normalizedName: z.string() })
  .refine((i) => normalizeName(i.name) === i.normalizedName);
const id = z.uuid().toLowerCase();
const position = z.int().nonnegative();
const line = z
  .strictObject({
    id,
    position,
    ingredientId: id,
    unit: z.enum(
      Object.keys(units) as [keyof typeof units, ...(keyof typeof units)[]],
    ),
    quantity: z.string().refine(validQuantity).nullable(),
    note: z.string().trim().max(300).nullable(),
  })
  .refine(
    (i) =>
      (i.quantity === null) === (i.unit === "taste" || i.unit === "pending"),
  );
const step = z.strictObject({
  id,
  position,
  instruction: z.string().trim().min(1).max(2000),
});
const ordered = (rows: { id: string; position: number }[]) =>
  rows.every((r, i) => r.position === i) &&
  new Set(rows.map((r) => r.id)).size === rows.length;
export const recipeSchema = z.strictObject({
  name,
  categories: z
    .array(z.enum(["BREAKFAST", "LUNCH", "DINNER"]))
    .min(1)
    .refine((a) => new Set(a).size === a.length),
  portions: z.int().positive().max(2147483647),
  calories: z.int().nonnegative().max(2147483647).nullable(),
  pendingReview: z.string().trim().min(1).max(2000).exactOptional(),
  ingredients: z.array(line).refine(ordered),
  steps: z.array(step).refine(ordered),
});
export type Recipe = z.infer<typeof recipeSchema>;
export type Ingredient = z.infer<typeof ingredientSchema>;

export function missingRecipeInfo(recipe: Recipe) {
  const missing: string[] = [];
  if (!recipe.ingredients.length) missing.push("ingredientes");
  if (recipe.ingredients.some((i) => i.unit === "pending"))
    missing.push("cantidades");
  if (!recipe.steps.length) missing.push("preparación");
  if (recipe.pendingReview) missing.push("revisión");
  return missing;
}
// Keep historical plan snapshots strict even when the editable contract expands.
export const plannableRecipeSchema = recipeSchema
  .omit({ pendingReview: true })
  .extend({
    ingredients: z
      .array(line.refine((i) => i.unit !== "pending"))
      .min(1)
      .refine(ordered),
    steps: z.array(step).min(1).refine(ordered),
  });
