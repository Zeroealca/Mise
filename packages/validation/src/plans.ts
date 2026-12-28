import { z } from "zod";
import { assign, calendar, meals, PlanningError, slots } from "@mise/domain";
import { plannableRecipeSchema as recipeSchema } from "./recipes.js";
export {
  calendar,
  meals,
  rules,
  PlanningError,
  slots,
  calories,
  type Meal,
} from "@mise/domain";
const uuid = z.uuid().toLowerCase();
const positive = z.int().positive().max(2147483647);
const snapshot = recipeSchema
  .safeExtend({
    recipeId: uuid,
    version: positive,
    names: z.array(z.string().trim().min(1).max(120)),
  })
  .refine((s) => s.names.length === s.ingredients.length);
export type Snapshot = z.infer<typeof snapshot>;
const entry = z.strictObject({
  id: uuid,
  date: z.iso.date(),
  meal: z.enum(meals),
  locked: z.boolean(),
  snapshot: z.int().nonnegative(),
});
const config = z.strictObject({
  name: z.string().trim().min(1).max(120),
  start: z.iso.date(),
  weeks: positive.max(52),
  people: positive,
  meals: recipeSchema.shape.categories,
  rule: z.enum(["NO_REPEAT_WEEK", "NO_REPEAT_PLAN", "ALLOW_REPEAT"]),
});
export type Config = z.infer<typeof config>;
export const planSchema = config
  .extend({
    snapshots: z.array(snapshot).min(1).max(1092),
    entries: z.array(entry).min(1).max(1092),
  })
  .refine((p) => {
    if (
      p.entries.length !== p.weeks * 7 * p.meals.length ||
      new Set(p.entries.map((e) => e.id)).size !== p.entries.length ||
      new Set(p.entries.map((e) => e.snapshot)).size !== p.snapshots.length
    )
      return false;
    const used = new Set<string>();
    try {
      return p.entries.every((e, i) => {
        const s = p.snapshots[e.snapshot];
        if (
          !s?.categories.includes(e.meal) ||
          e.meal !== p.meals[i % p.meals.length] ||
          e.date !== calendar(p.start, Math.floor(i / p.meals.length))
        )
          return false;
        if (p.rule === "NO_REPEAT_WEEK" && i % (7 * p.meals.length) === 0)
          used.clear();
        if (p.rule !== "ALLOW_REPEAT" && used.has(s.recipeId)) return false;
        used.add(s.recipeId);
        return true;
      });
    } catch {
      return false;
    }
  });
export type Plan = z.infer<typeof planSchema>;
export function generate(
  settings: Config,
  pool: Snapshot[],
  random: () => number,
  uuid: () => string,
  old?: Plan,
  within?: (index: number) => boolean,
) {
  if (!settings.meals.length)
    throw new PlanningError("Selecciona al menos una comida.");
  const c = config.parse(settings);
  const entries = old?.entries ?? slots(c.start, c.weeks, c.meals, uuid);
  const previous = old?.entries.map((e) => old.snapshots[e.snapshot]!) ?? [];
  const choices = assign(
    entries,
    pool.filter((s) => snapshot.safeParse(s).success),
    c.rule,
    c.meals.length * 7,
    random,
    previous,
    within,
  );
  const snapshots: Snapshot[] = [];
  const ids = new Map<string, number>();
  return planSchema.parse({
    ...c,
    entries: entries.map((e, i) => {
      const s = choices[i]!;
      const key = JSON.stringify(s);
      if (!ids.has(key)) ids.set(key, snapshots.push(s) - 1);
      return { ...e, snapshot: ids.get(key) };
    }),
    snapshots,
  });
}
export function alternatives(p: Plan, index: number, pool: Snapshot[]) {
  const entry = p.entries[index]!;
  if (entry.locked) return [];
  const week = (i: number) => Math.floor(i / (7 * p.meals.length));
  const used = new Set(
    p.entries.flatMap((e, i) =>
      i === index ||
      p.rule === "NO_REPEAT_PLAN" ||
      (p.rule === "NO_REPEAT_WEEK" && week(i) === week(index))
        ? [p.snapshots[e.snapshot]!.recipeId]
        : [],
    ),
  );
  return pool.filter(
    (r) =>
      r.categories.includes(entry.meal) &&
      !used.has(r.recipeId) &&
      snapshot.safeParse(r).success,
  );
}
export function replace(
  p: Plan,
  index: number,
  pool: Snapshot[],
  random: () => number,
) {
  const options = alternatives(p, index, pool);
  if (!options.length)
    throw new PlanningError(
      "No hay una alternativa compatible. Revisa la regla o añade recetas.",
    );
  const { entries, name, start, weeks, people, meals, rule } = p;
  const config = { name, start, weeks, people, meals, rule };
  return generate(
    config,
    options,
    random,
    () => entries[index]!.id,
    p,
    (i) => i === index,
  );
}
