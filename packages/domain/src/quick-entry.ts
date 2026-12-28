import { validQuantity } from "./quantity.js";

function rows(text: string) {
  return text
    .split(/\r\n?|\n/)
    .map((s) => s.trim().replace(/^[-*•–]\s+/u, ""))
    .filter(Boolean);
}
export function parseSteps(text: string) {
  return rows(text)
    .map((s) =>
      s
        .replace(
          /^(?:paso\s+\d+\s*[:.)-]?\s+|\(\d+\)\s*|\d+\s*(?:[.)](?!\d)\s*-?|[:–-](?!\d))\s*)/iu,
          "",
        )
        .trim(),
    )
    .filter(Boolean);
}
const aliases = {
  g: "g gr gramo gramos",
  kg: "kg kilo kilos kilogramo kilogramos",
  ml: "ml mililitro mililitros",
  l: "l lt litro litros",
  tbsp: "tbsp cda cdas cucharada cucharadas",
  tsp: "tsp cdta cdtas cucharadita cucharaditas",
  cup: "cup taza tazas",
  pinch: "pizca pizcas",
  clove: "diente dientes",
  unit: "u ud uds und unidad unidades",
};
const measures = new Map<string, keyof typeof aliases>();
for (const key of Object.keys(aliases) as (keyof typeof aliases)[])
  for (const alias of aliases[key].split(" ")) measures.set(alias, key);
const fractions: Record<string, string> = {
  "½": "1/2",
  "¼": "1/4",
  "¾": "3/4",
  "⅓": "1/3",
  "⅔": "2/3",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
};
function parseLine(raw: string) {
  const pending = {
    name: raw,
    unit: "pending" as const,
    quantity: null,
    note: null,
  };
  const taste = raw.match(/^(.+?)(?:,|:|\s)\s*al gusto\.?$/iu);
  if (taste && /^\p{L}/u.test(raw))
    return { ...pending, name: taste[1]!.trim(), unit: "taste" as const };
  const text = raw.replace(/[½¼¾⅓⅔⅛⅜⅝⅞]/gu, (c) => " " + fractions[c]).trim();
  const match = text.match(
    /^(?:(\d{1,12})\s+(\d{1,12})\s*\/\s*(\d{1,12})|(\d+(?:\s*\/\s*\d+|[.,]\d+)?))(.*)$/u,
  );
  if (!match || taste) return pending;
  const [, whole, n, d, simple, rest] = match;
  const quantity =
    simple?.replace(/\s/g, "") ??
    String(BigInt(whole!) * BigInt(d!) + BigInt(n!)) + "/" + d;
  if ((whole && BigInt(n!) >= BigInt(d!)) || !validQuantity(quantity))
    return pending;
  const words = rest!.trim().split(/\s+/);
  const measure = measures.get(words[0]!.toLowerCase().replace(/\.$/, ""));
  if (measure) words.shift();
  else if (!/^\s/u.test(rest!) || words[1]?.toLowerCase() === "de")
    return pending;
  if (measure && words[0]?.toLowerCase() === "de") words.shift();
  const name = words.join(" ");
  // Keep the original phrase when a range, alternative or second measure remains.
  if (
    !/^\p{L}/u.test(name) ||
    /^(?:a|o|y|de|hasta|entre)(?:\s|$)/iu.test(name) ||
    /\b(?:o|u|y|hasta|más|a)\s+(?:\d|(?:un[ao]?|dos|tres|cuatro|cinco|medi[oa])\b)/iu.test(
      name,
    )
  )
    return pending;
  return { name, quantity, unit: measure ?? ("unit" as const), note: null };
}
export const parseIngredients = (text: string) => rows(text).map(parseLine);
