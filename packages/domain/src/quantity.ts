export function rational(value: string) {
  if (!/^\d{1,12}(?:[.,/]\d{1,12})?$/.test(value)) return null;
  const [whole, part = ""] = value.split(/[.,/]/);
  const fraction = value.includes("/");
  const n = BigInt(fraction ? whole! : whole + part);
  const d = fraction ? BigInt(part) : 10n ** BigInt(part.length);
  return n && d ? { n, d } : null;
}
export const validQuantity = (value: string) => !!rational(value);
