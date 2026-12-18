export const meals = ["BREAKFAST", "LUNCH", "DINNER"] as const;
export type Meal = (typeof meals)[number];
export const rules = {
  NO_REPEAT_WEEK: "Sin repetir en la semana",
  NO_REPEAT_PLAN: "Sin repetir en todo el plan",
  ALLOW_REPEAT: "Permitir repeticiones",
};
type Rule = keyof typeof rules;
type Slot = { id: string; date: string; meal: Meal; locked: boolean };
type Candidate = { recipeId: string; categories: Meal[] };
export class PlanningError extends Error {}
export function calendar(start: string, offset: number) {
  const date = new Date(start + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() > 9999 ||
    date.getUTCFullYear() < 1
  )
    throw new PlanningError(
      "El intervalo debe quedar entre los años 1 y 9999.",
    );
  return date.toISOString().slice(0, 10);
}
export function slots(
  start: string,
  weeks: number,
  selected: Meal[],
  uuid: () => string,
) {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52 || !selected.length)
    throw new PlanningError(
      "Selecciona de 1 a 52 semanas y al menos una comida.",
    );
  return Array.from({ length: weeks * 7 }, (_, i) =>
    selected.map((meal) => ({
      id: uuid(),
      date: calendar(start, i),
      meal,
      locked: false,
    })),
  ).flat();
}
export function calories(values: (number | null)[]) {
  const known = values.filter((v) => v !== null);
  return known.length
    ? "≈ " +
        known.reduce((a, b) => a + b, 0) +
        " kcal por persona" +
        (known.length < values.length ? " (parcial)" : "")
    : "Sin datos de calorías";
}
const bit = (meal: Meal) => 1 << meals.indexOf(meal);
const masks = [1, 2, 4, 3, 5, 6, 7];
const labels = ["Desayuno", "Almuerzo", "Merienda"];
export function assign<T extends Candidate>(
  entries: Slot[],
  pool: T[],
  rule: Rule,
  perWeek: number,
  random: () => number,
  previous: T[] = [],
  within: (index: number) => boolean = () => true,
) {
  const result = previous.slice();
  const span = rule === "NO_REPEAT_WEEK" ? perWeek : entries.length;
  const unique = rule !== "ALLOW_REPEAT";
  const catalog = [...new Map(pool.map((r) => [r.recipeId, r])).values()];
  for (let start = 0; start < entries.length; start += span) {
    const fixed = new Set<string>(),
      open: number[] = [];
    for (let i = start; i < Math.min(start + span, entries.length); i++) {
      if (!entries[i]!.locked && within(i)) open.push(i);
      else if (unique) {
        const id = previous[i]!.recipeId;
        if (fixed.has(id))
          throw new PlanningError(
            "Hay platos repetidos entre los que se conservan. Revisa los bloqueos.",
          );
        fixed.add(id);
      }
    }
    if (!open.length) continue;
    const buckets = Array.from({ length: 8 }, () => [] as T[]);
    for (const r of catalog)
      if (!fixed.has(r.recipeId))
        buckets[r.categories.reduce((m, c) => m | bit(c), 0)]!.push(r);
    // Hall's condition collapses to seven subsets because slots of one meal share neighbors.
    const slack = [0];
    for (const m of masks) {
      const need = open.filter((i) => bit(entries[i]!.meal) & m).length;
      const have = buckets.reduce((n, b, k) => n + (k & m ? b.length : 0), 0);
      slack[m] = have - need;
      if (need && (unique ? have < need : !have))
        throw new PlanningError(
          meals.flatMap((c, i) => (bit(c) & m ? [labels[i]] : [])).join(" + ") +
            ": " +
            have +
            " recetas disponibles para " +
            need +
            " platos. Añade recetas o revisa la regla y los bloqueos.",
        );
    }
    for (let j = open.length - 1; j > 0; j--) {
      const k = Math.floor(random() * (j + 1));
      [open[j], open[k]] = [open[k]!, open[j]!];
    }
    for (const i of open) {
      const meal = bit(entries[i]!.meal);
      // Do not consume the last candidate of a tight subset outside this meal.
      const valid = masks.filter(
        (k) =>
          k & meal &&
          buckets[k]!.length &&
          (!unique ||
            !masks.some((m) => !(m & meal) && m & k && slack[m] === 0)),
      );
      const old = previous[i]?.recipeId;
      const count = valid.reduce((n, k) => n + buckets[k]!.length, 0);
      const excluded =
        old && count > 1
          ? valid.find((k) => buckets[k]!.some((r) => r.recipeId === old))
          : undefined;
      let pick = Math.floor(random() * (count - (excluded ? 1 : 0)));
      for (const k of valid) {
        const list = buckets[k]!;
        const size = list.length - Number(k === excluded);
        if (pick >= size) {
          pick -= size;
          continue;
        }
        if (k === excluded && pick >= list.findIndex((r) => r.recipeId === old))
          pick++;
        result[i] = list[pick]!;
        if (unique) {
          list[pick] = list.at(-1)!;
          list.pop();
          for (const m of masks)
            slack[m] = slack[m]! + Number(!!(m & meal)) - Number(!!(m & k));
        }
        break;
      }
    }
  }
  return result;
}
