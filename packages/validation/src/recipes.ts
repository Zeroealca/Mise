import { z } from "zod";
import { validQuantity, normalizeName, scale } from "@mise/domain";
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
const links = z
  .array(z.uuid().toLowerCase())
  .min(1)
  .refine((ids) => new Set(ids).size === ids.length)
  .exactOptional();
const name = z.string().trim().min(1).max(120);
export const ingredientSchema = z
  .strictObject({ name, aliasIds: links, normalizedName: z.string() })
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
const mealCategories = z
  .array(z.enum(["BREAKFAST", "LUNCH", "DINNER"]))
  .refine((a) => new Set(a).size === a.length);
function hasCategory(r: { isSide?: true; categories: string[] }) {
  return r.isSide === true || r.categories.length > 0;
}
const baseRecipe = z.strictObject({
  sections: z
    .array(z.strictObject({ id, name, position }))
    .refine(ordered)
    .exactOptional(),
  name,
  categories: mealCategories.min(1),
  portions: z.int().positive().max(2147483647),
  calories: z.int().nonnegative().max(2147483647).nullable(),
  pendingReview: z.string().trim().min(1).max(2000).exactOptional(),
  ingredients: z.array(line).refine(ordered),
  steps: z.array(step).refine(ordered),
});
const editable = baseRecipe.extend({
  categories: mealCategories,
  isSide: z.literal(true).exactOptional(),
  sideIds: links,
});
export type Recipe = z.infer<typeof editable>;
function validSections(recipe: Recipe) {
  const ids = new Set(recipe.sections?.map((s) => s.id));
  return [...recipe.ingredients, ...recipe.steps].every(
    (row) => !row.sectionId || ids.has(row.sectionId),
  );
}
export const recipeSchema = editable
  .refine(hasCategory, { path: ["categories"] })
  .refine(validSections)
  .refine((r) => !(r.isSide && r.sideIds));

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
export const importRecipeSchema = importGroup
  .extend({
    isSide: z.literal(true).exactOptional(),
    sides: z.array(name).exactOptional(),
    ...baseRecipe.pick({ name: true, portions: true }).shape,
    categories: mealCategories.default([]),
    calories: baseRecipe.shape.calories.default(null),
    sections: z.array(importGroup.extend({ name })).default([]),
  })
  .refine(hasCategory, { path: ["categories"] })
  .refine((r) => !(r.isSide && r.sides?.length));
export type ImportedRecipe = z.infer<typeof importRecipeSchema>;
export { parseIngredients, parseSteps } from "@mise/domain";

// References remain stable for historical purchases and snapshots.
export function catalogLinks(rows: { id: string; data: Ingredient }[]) {
  const parents = new Map<string, string>();
  const all = new Map(rows.map((r) => [r.id, r.data.name]));
  for (const { id, data } of rows)
    for (const child of data.aliasIds ?? []) {
      if (!all.has(child) || parents.has(child))
        throw new Error("invalid-data");
      parents.set(child, id);
    }
  const canonical = new Map<string, string>();
  for (const id of all.keys()) {
    let root = id;
    const seen = new Set<string>();
    while (parents.has(root)) {
      if (seen.has(root)) throw new Error("invalid-data");
      seen.add(root);
      root = parents.get(root)!;
    }
    canonical.set(id, root);
  }
  return canonical;
}

export function withSides(recipe: Recipe, lookup: Map<string, Recipe>): Recipe {
  const { sideIds, ...main } = recipe;
  if (!sideIds) return main;
  const sections = [...(main.sections ?? [])],
    ingredients = [...main.ingredients],
    steps = [...main.steps];
  let calories = main.calories;
  for (const id of sideIds) {
    const side = lookup.get(id);
    if (
      !side?.isSide ||
      side.sideIds ||
      side.pendingReview ||
      (!side.ingredients.length && !side.steps.length)
    )
      return {
        ...main,
        pendingReview:
          "Revisa los acompañamientos incompletos o no disponibles.",
      };
    sections.push({ id, name: side.name, position: sections.length });
    for (const s of side.sections ?? [])
      sections.push({
        ...s,
        name: (side.name + " · " + s.name).slice(0, 120),
        position: sections.length,
      });
    for (const line of side.ingredients)
      ingredients.push({
        ...line,
        sectionId: line.sectionId ?? id,
        quantity:
          line.quantity === null
            ? null
            : scale(line.quantity, side.portions, main.portions),
        position: ingredients.length,
      });
    for (const step of side.steps)
      steps.push({
        ...step,
        sectionId: step.sectionId ?? id,
        position: steps.length,
      });
    calories =
      calories === null || side.calories === null
        ? null
        : calories + side.calories;
  }
  return { ...main, ingredients, steps, sections, calories };
}

export function extractSide(
  recipe: Recipe,
  sectionId: string,
  sideId: string,
  calories: number | null,
  subtract = true,
) {
  const section = recipe.sections?.find((s) => s.id === sectionId);
  if (
    !section ||
    recipe.isSide ||
    (subtract &&
      calories !== null &&
      recipe.calories !== null &&
      calories > recipe.calories)
  )
    throw new RangeError();
  const split = <T extends { sectionId?: string; position: number }>(
    rows: T[],
    side: boolean,
  ) =>
    rows
      .filter((i) => (i.sectionId === sectionId) === side)
      .map((i, position) => {
        const item = { ...i, position };
        if (side) delete item.sectionId;
        return item;
      });
  const side = recipeSchema.parse({
    name: section.name,
    isSide: true,
    portions: recipe.portions,
    categories: [],
    calories,
    ingredients: split(recipe.ingredients, true),
    steps: split(recipe.steps, true),
  });
  const main = recipeSchema.parse({
    ...recipe,
    sideIds: [...(recipe.sideIds ?? []), sideId],
    sections: recipe.sections
      ?.filter((s) => s.id !== sectionId)
      .map((s, position) => ({ ...s, position })),
    ingredients: split(recipe.ingredients, false),
    steps: split(recipe.steps, false),
    calories: !subtract
      ? recipe.calories
      : recipe.calories === null || calories === null
        ? null
        : recipe.calories - calories,
  });
  return { main, side };
}
