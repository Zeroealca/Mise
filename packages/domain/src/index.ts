import { rational } from "./quantity.js";
export { validQuantity } from "./quantity.js";
export const normalizeName = (name: string) =>
  name.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();

export function scale(value: string | null, base: number, target: number) {
  if (value === null) return "Al gusto";
  const ratio = rational(value);
  if (
    !ratio ||
    !Number.isSafeInteger(base) ||
    !Number.isSafeInteger(target) ||
    base < 1 ||
    target < 1
  )
    throw new RangeError();
  const n = ratio.n * BigInt(target),
    d = ratio.d * BigInt(base);
  return reduced(n, d);
}
export * from "./planner.js";

function reduced(n: bigint, d: bigint) {
  let a = n,
    b = d;
  while (b) [a, b] = [b, a % b];
  return a === d ? String(n / a) : String(n / a) + "/" + String(d / a);
}
function exact(value: string) {
  const [n, d = "1"] = value.split("/");
  return { n: BigInt(n!), d: BigInt(d) };
}
export function balance(needed: string, bought: string) {
  const a = exact(needed),
    b = exact(bought);
  const delta = a.n * b.d - b.n * a.d;
  return delta <= 0n ? "0" : reduced(delta, a.d * b.d);
}
export type Need = {
  ingredientId: string;
  unit: string;
  names: string[];
  notes: string[];
  quantity: string | null;
};
type Source = {
  portions: number;
  names: string[];
  ingredients: {
    ingredientId: string;
    unit: string;
    quantity: string | null;
    note: string | null;
  }[];
};
export function selectedEntries<T extends { date: string }>(
  entries: T[],
  start: string,
  end: string,
) {
  if (
    start > end ||
    !entries.some((e) => e.date === start) ||
    !entries.some((e) => e.date === end)
  )
    throw new RangeError();
  return entries.filter((e) => e.date >= start && e.date <= end);
}
export function consolidate(
  p: {
    people: number;
    entries: { date: string; snapshot: number }[];
    snapshots: Source[];
  },
  start: string,
  end: string,
) {
  const groups = new Map<string, Need>();
  const counts = new Map<number, number>();
  for (const e of selectedEntries(p.entries, start, end))
    counts.set(e.snapshot, (counts.get(e.snapshot) ?? 0) + 1);
  for (const [index, count] of counts) {
    const s = p.snapshots[index]!;
    for (const [i, line] of s.ingredients.entries()) {
      const { ingredientId, note } = line;
      const unit =
        line.unit === "kg" ? "g" : line.unit === "l" ? "ml" : line.unit;
      const key = ingredientId + ":" + unit;
      const row: Need = groups.get(key) ?? {
        ingredientId,
        unit,
        names: [],
        notes: [],
        quantity: null,
      };
      const name = s.names[i]!;
      if (!row.names.includes(name)) row.names.push(name);
      if (note && !row.notes.includes(note)) row.notes.push(note);
      if (line.quantity !== null) {
        const a = exact(row.quantity ?? "0"),
          b = exact(scale(line.quantity, s.portions, p.people));
        row.quantity = reduced(
          a.n * b.d +
            b.n * a.d * BigInt(count) * (unit === line.unit ? 1n : 1000n),
          a.d * b.d,
        );
      }
      groups.set(key, row);
    }
  }
  return [...groups.values()];
}
export function displayAmount(value: string, unit: string) {
  const { n, d } = exact(value);
  if ((unit === "g" || unit === "ml") && n >= 1000n * d)
    return reduced(n, d * 1000n) + " " + (unit === "g" ? "kg" : "L");
  return (value + " " + unit).trim();
}
export * from "./quick-entry.js";
export function addAmounts(left: string, right: string) {
  const a = exact(left),
    b = exact(right);
  return reduced(a.n * b.d + b.n * a.d, a.d * b.d);
}
export function multiplyAmount(value: string, factor: number) {
  const { n, d } = exact(value);
  return reduced(n * BigInt(factor), d);
}
