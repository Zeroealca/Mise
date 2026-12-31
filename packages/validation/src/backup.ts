import { inventory, movementSchema } from "./pantry.js";
import { z } from "zod";
import { planSchema } from "./plans.js";
import { catalogLinks, recipeSchema, ingredientSchema } from "./recipes.js";
import { shoppingSchema } from "./shopping.js";
const id = z.uuid().toLowerCase();
const row = z.strictObject({ id });
export const backupSchema = z
  .strictObject({
    format: z.literal("mise-workspace-v1"),
    ingredients: z.array(row.extend({ data: ingredientSchema })),
    recipes: z.array(row.extend({ data: recipeSchema })),
    plans: z.array(row.extend({ data: planSchema })),
    pantry: z.array(row.extend({ data: movementSchema })).exactOptional(),
    shopping: z.array(row.extend({ data: shoppingSchema })),
    archivedIngredients: z.array(id),
    archivedRecipes: z.array(id),
  })
  .refine((b) => {
    const ids = [
      ...b.ingredients,
      ...b.recipes,
      ...b.plans,
      ...b.shopping,
      ...(b.pantry ?? []),
    ]
      .map((r) => r.id)
      .concat(b.archivedIngredients, b.archivedRecipes);
    if (ids.length > 5000 || new Set(ids).size !== ids.length) return false;
    const ingredients = new Set(b.ingredients.map((r) => r.id)),
      recipes = new Set(b.recipes.map((r) => r.id));
    if (
      new Set(b.ingredients.map((r) => r.data.normalizedName)).size !==
        ingredients.size ||
      b.recipes.some((r) =>
        r.data.ingredients.some((i) => !ingredients.has(i.ingredientId)),
      )
    )
      return false;
    try {
      catalogLinks(b.ingredients);
      inventory([
        ...b.ingredients.map((r) => ({
          entity: "ingredient",
          aggregateId: r.id,
          payload: r.data,
        })),
        ...(b.pantry ?? []).map((r) => ({
          entity: "pantry",
          aggregateId: r.id,
          payload: r.data,
        })),
      ]);
    } catch {
      return false;
    }
    const sides = new Set(
      b.recipes.filter((r) => r.data.isSide).map((r) => r.id),
    );
    if (b.recipes.some((r) => r.data.sideIds?.some((id) => !sides.has(id))))
      return false;
    const plans = new Map(b.plans.map((r) => [r.id, r.data]));
    const missingIngredients = new Set<string>(),
      missingRecipes = new Set<string>();
    for (const { data: p } of b.plans)
      for (const s of p.snapshots) {
        if (!recipes.has(s.recipeId)) missingRecipes.add(s.recipeId);
        for (const i of s.ingredients)
          if (!ingredients.has(i.ingredientId))
            missingIngredients.add(i.ingredientId);
      }
    for (const { data: r } of b.shopping) {
      const p = plans.get(r.planId);
      if (!p || r.start < p.start || r.end > p.entries.at(-1)!.date)
        return false;
      if (r.ingredientId && !ingredients.has(r.ingredientId))
        missingIngredients.add(r.ingredientId);
    }
    return (
      missingIngredients.size === b.archivedIngredients.length &&
      b.archivedIngredients.every((i) => missingIngredients.has(i)) &&
      missingRecipes.size === b.archivedRecipes.length &&
      b.archivedRecipes.every((i) => missingRecipes.has(i))
    );
  });
export type Backup = z.infer<typeof backupSchema>;
