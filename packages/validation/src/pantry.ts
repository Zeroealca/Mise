import { z } from "zod";
import { multiplyAmount, addAmounts, balance, consolidate } from "@mise/domain";
import { catalogLinks, ingredientSchema } from "./recipes.js";
import type { Purchase } from "./shopping.js";
import type { Plan } from "./plans.js";

const id = z.uuid().toLowerCase();
const amount = z
  .string()
  .max(6000)
  .regex(/^(0|[1-9]\d*(\/[1-9]\d*)?)$/);
export const stockUnit = z.enum([
  "g",
  "ml",
  "unit",
  "cup",
  "tsp",
  "tbsp",
  "clove",
  "pinch",
]);
const line = z.strictObject({
  ingredientId: id,
  unit: stockUnit,
  quantity: amount,
  out: z.boolean(),
  minimum: amount.nullable().exactOptional(),
  purchase: id.exactOptional(),
  total: amount.exactOptional(),
});
export const movementSchema = z
  .strictObject({
    order: z.int().positive().max(2147483647),
    at: z.iso.datetime(),
    restored: z.literal(true).exactOptional(),
    previousMinimum: id.nullable().exactOptional(),
    label: z.string().trim().min(1).max(240),
    meal: z
      .strictObject({
        planId: id,
        entryId: id,
        people: z.int().positive().max(2147483647),
      })
      .exactOptional(),
    reversal: id.exactOptional(),
    lines: z.array(line).max(500),
  })
  .refine((m) => {
    if (m.reversal) return !m.meal && !m.lines.length;
    if (m.meal)
      return m.lines.every(
        (l) => l.out && !l.purchase && !l.total && l.minimum === undefined,
      );
    if (!m.lines.length) return false;
    if (m.lines[0]?.purchase)
      return m.lines.every(
        (l) =>
          l.purchase &&
          l.total &&
          !l.out &&
          l.minimum === undefined &&
          l.quantity !== "0",
      );
    return (
      m.lines.length === 1 &&
      m.lines.every(
        (l) =>
          !l.purchase &&
          !l.total &&
          (l.minimum !== undefined
            ? l.quantity === "0" && !l.out && m.previousMinimum !== undefined
            : l.quantity !== "0"),
      )
    );
  });
export type Movement = z.infer<typeof movementSchema>;
export type StockLine = z.infer<typeof line>;
type Row = { aggregateId: string; entity: string; payload: unknown };
export const stockKey = (id: string, unit: string) => id + ":" + unit;
export const mealKey = (planId: string, entryId: string) =>
  planId + ":" + entryId;
export function journal(rows: Row[]) {
  return rows
    .filter((r) => r.entity === "pantry")
    .map((r) => ({ id: r.aggregateId, data: movementSchema.parse(r.payload) }))
    .sort((a, b) => a.data.order - b.data.order || (a.id < b.id ? -1 : 1));
}
export function inventory(rows: Row[]) {
  const roots = catalogLinks(
    rows
      .filter((r) => r.entity === "ingredient")
      .map((r) => ({
        id: r.aggregateId,
        data: ingredientSchema.parse(r.payload),
      })),
  );
  const stock = new Map<
    string,
    {
      ingredientId: string;
      unit: StockLine["unit"];
      quantity: string;
      minimum: string | null;
      revision: string | null;
    }
  >();
  const prepared = new Set<string>(),
    creditKeys = new Map<string, string>(),
    credited = new Map<string, string>(),
    reversed = new Set<string>();
  const history = new Map<string, Movement>();
  const key = (id: string, unit: string) => stockKey(roots.get(id) ?? id, unit);
  function apply(id: string, m: Movement) {
    const original = m.reversal ? history.get(m.reversal) : undefined;
    if (
      history.has(id) ||
      (m.reversal &&
        (!original ||
          original.reversal ||
          original.lines.some((l) => l.minimum !== undefined) ||
          reversed.has(m.reversal) ||
          original.order >= m.order))
    )
      throw new Error("duplicate");
    const source = original ?? m;
    const meal =
      source.meal && mealKey(source.meal.planId, source.meal.entryId);
    if (meal && !original && prepared.has(meal))
      throw new Error("already-prepared");
    const changes = new Map<string, ReturnType<typeof empty>>();
    const credits = new Map<string, { quantity: string; key: string }>();
    function empty(ingredientId: string, unit: StockLine["unit"]) {
      return {
        ingredientId,
        unit,
        quantity: "0",
        minimum: null as string | null,
        revision: null as string | null,
      };
    }
    for (const l of source.lines) {
      const root = roots.get(l.ingredientId);
      if (!root) throw new Error("missing-ingredient");
      const k = key(root, l.unit);
      const item = {
        ...(changes.get(k) ?? stock.get(k) ?? empty(root, l.unit)),
      };
      const out = original ? !l.out : l.out;
      if (out && balance(l.quantity, item.quantity) !== "0")
        throw new Error("insufficient");
      item.quantity = (out ? balance : addAmounts)(item.quantity, l.quantity);
      if (!original && l.minimum !== undefined) {
        item.minimum = l.minimum;
        item.revision = id;
      }
      if (l.purchase) {
        const before = credited.get(l.purchase) ?? "0";
        if (
          credits.has(l.purchase) ||
          (before !== "0" && creditKeys.get(l.purchase) !== k) ||
          (!original && before !== l.total)
        )
          throw new Error("already-added");
        credits.set(l.purchase, {
          key: k,
          quantity: original ? l.total! : addAmounts(before, l.quantity),
        });
        if (original && before !== addAmounts(l.total!, l.quantity))
          throw new Error("later-purchase");
      }
      changes.set(k, item);
    }
    for (const [k, value] of changes) stock.set(k, value);
    for (const [k, value] of credits) {
      credited.set(k, value.quantity);
      creditKeys.set(k, value.key);
    }
    if (meal) {
      if (original) prepared.delete(meal);
      else prepared.add(meal);
    }
    if (m.reversal) reversed.add(m.reversal);
    history.set(id, m);
  }
  for (const { id, data } of journal(rows)) apply(id, data);
  return {
    roots,
    stock,
    history,
    prepared,
    creditKeys,
    credited,
    reversed,
    key,
    apply,
    order: Array.from(history.values()).reduce(
      (next, m) => Math.max(next, m.order + 1),
      1,
    ),
  };
}
export type Inventory = ReturnType<typeof inventory>;
export function consumption(
  state: Inventory,
  p: Plan,
  e: Plan["entries"][number],
  people: number,
) {
  const needs = consolidate({ ...p, people, entries: [e] }, e.date, e.date);
  const remaining = new Map<string, string>();
  return needs.map((n) => {
    const unit = stockUnit.safeParse(n.unit).data;
    const k = state.key(n.ingredientId, n.unit);
    const available = remaining.get(k) ?? state.stock.get(k)?.quantity ?? "0";
    const left = balance(available, n.quantity ?? "0");
    remaining.set(k, left);
    const line: StockLine | null =
      unit && n.quantity && state.roots.has(n.ingredientId)
        ? {
            ingredientId: n.ingredientId,
            unit,
            out: true,
            quantity: balance(available, left),
          }
        : null;
    return {
      need: n,
      line,
      short: !!n.quantity && balance(n.quantity, available) !== "0",
    };
  });
}
// Free-text shopping units need an explicit equivalence before entering stock.
export function purchaseMeasure(row: Purchase) {
  if (typeof row.bought !== "string") return null;
  const raw = row.unit.trim().toLowerCase();
  const unit = stockUnit.safeParse(
    raw === "kg" ? "g" : raw === "l" ? "ml" : raw,
  ).data;
  if (!unit) return null;
  return {
    unit,
    quantity: raw === unit ? row.bought : multiplyAmount(row.bought, 1000),
  };
}
