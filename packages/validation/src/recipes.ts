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
function validMeasure(i: { quantity: string | null; unit: string }) {
  return (i.quantity === null) === (i.unit === "taste" || i.unit === "pending");
}
const line = z
  .strictObject({
    id,
    position,
    sectionId: id.exactOptional(),
    ingredientId: id,
    unit: z.enum(
      Object.keys(units) as [keyof typeof units, ...(keyof typeof units)[]],
    ),
    quantity: z.string().refine(validQuantity).nullable(),
    note: z.string().trim().max(300).nullable(),
  })
  .refine(validMeasure);
const step = z.strictObject({
  id,
  position,
  sectionId: id.exactOptional(),
  instruction: z.string().trim().min(1).max(2000),
});
const ordered = (rows: { id: string; position: number }[]) =>
  rows.every((r, i) => r.position === i) &&
  new Set(rows.map((r) => r.id)).size === rows.length;
const baseRecipe = z.strictObject({
  sections: z
    .array(z.strictObject({ id, name, position }))
    .refine(ordered)
    .exactOptional(),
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
export type Recipe = z.infer<typeof baseRecipe>;
function validSections(recipe: Recipe) {
  const ids = new Set(recipe.sections?.map((s) => s.id));
  return [...recipe.ingredients, ...recipe.steps].every(
    (row) => !row.sectionId || ids.has(row.sectionId),
  );
}
export const recipeSchema = baseRecipe.refine(validSections);

// Keep global positions for snapshot ingredient names, even after grouping.
export function recipeGroups(recipe: Recipe) {
  const group = (name: string) => ({
    name,
    ingredients: [] as Recipe["ingredients"],
    steps: [] as Recipe["steps"],
  });
  const general = group(recipe.sections?.length ? "General" : "");
  const groups = new Map(recipe.sections?.map((s) => [s.id, group(s.name)]));
  for (const line of recipe.ingredients)
    (line.sectionId ? groups.get(line.sectionId)! : general).ingredients.push(
      line,
    );
  for (const step of recipe.steps)
    (step.sectionId ? groups.get(step.sectionId)! : general).steps.push(step);
  return general.ingredients.length || general.steps.length || !groups.size
    ? [general, ...groups.values()]
    : [...groups.values()];
}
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
export const plannableRecipeSchema = baseRecipe
  .omit({ pendingReview: true })
  .extend({
    ingredients: z
      .array(line.refine((i) => i.unit !== "pending"))
      .min(1)
      .refine(ordered),
    steps: z.array(step).min(1).refine(ordered),
  })
  .refine(validSections);

export const importGroup = z.strictObject({
  ingredients: z
    .array(
      z
        .strictObject({
          name,
          quantity: line.shape.quantity,
          unit: line.shape.unit,
          note: line.shape.note.default(null),
        })
        .refine(validMeasure),
    )
    .default([]),
  steps: z.array(step.shape.instruction).default([]),
});
export const importRecipeSchema = importGroup.extend({
  ...baseRecipe.pick({ name: true, categories: true, portions: true }).shape,
  calories: baseRecipe.shape.calories.default(null),
  sections: z.array(importGroup.extend({ name })).default([]),
});
export type ImportedRecipe = z.infer<typeof importRecipeSchema>;
export { parseIngredients, parseSteps } from "@mise/domain";
