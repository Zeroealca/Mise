export const normalizeName = (name: string) =>
  name.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();

function rational(value: string) {
  if (!/^\d{1,12}(?:[.,/]\d{1,12})?$/.test(value)) return null;
  const [whole, part = ""] = value.split(/[.,/]/);
  const fraction = value.includes("/");
  const n = BigInt(fraction ? whole! : whole + part);
  const d = fraction ? BigInt(part) : 10n ** BigInt(part.length);
  return n && d ? { n, d } : null;
}
export const validQuantity = (value: string) => !!rational(value);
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
  let a = n,
    b = d;
  while (b) [a, b] = [b, a % b];
  return d === a ? String(n / a) : String(n / a) + "/" + String(d / a);
}
export * from "./planner.js";
