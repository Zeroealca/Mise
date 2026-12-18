import { normalizeName, type Recipe } from "@mise/validation";
type Unit = Recipe["ingredients"][number]["unit"];
export const key = (s: string) =>
  normalizeName(s.normalize("NFKC")).normalize("NFD").replace(/\p{M}/gu, "");
const units = new Map<string, Unit>();
function register(unit: Unit, words: string) {
  for (const word of words.split(" ")) units.set(word, unit);
}
register("g", "g gr gra gramo gramos");
register("kg", "kg kilo kilos kilogramo kilogramos");
register("ml", "ml mililitro mililitros");
register("l", "l litro litros");
register("tsp", "cdta cdtas cucharadita cucharaditas");
register("tbsp", "cda cdas cucharada cucharadas");
register(
  "unit",
  "und unds unidad unidades lata latas rebanada rebanadas rebandas",
);
register("clove", "diente dientes");
register("cup", "taza tazas");
register("pinch", "pizca pizcas");

// Closed vocabulary for the spreadsheet. Never infer a count for an unknown phrase.
const names = new Map<string, string>();
for (const group of [
  "Huevo|huevos",
  "Avena",
  "Guineo",
  "Leche",
  "Manzana|manzanas",
  "Atún",
  "Cebolla|ceolla",
  "Tomate",
  "Pimiento",
  "Pepino|pepeino",
  "Limón",
  "Plátano|plátanos",
  "Zanahoria",
  "Queso mozzarella|queso mozarella|mozarella",
  "Aguacate",
  "Pechuga de pollo",
  "Pechuga de pavo",
  "Lechuga",
  "Pan",
  "Ajo",
  "Agua",
  "Pasta de tomate",
  "Sal",
  "Pimienta",
  "Orégano",
  "Papa|papas",
  "Rúcula",
  "Yogur griego|yogurt griego",
  "Cebollín",
  "Tocineta",
  "Queso crema",
  "Pescado|pesacdo",
  "Tortilla de maíz|tortillas de maiz",
  "Arepa de maíz|arepas de maiz",
  "Paprika",
  "Champiñón|champiñones",
  "Jamón york",
  "Queso cheddar",
  "Cilantro fresco",
  "Aceite de oliva en spray",
  "Tomate cherry|tomates cherry",
  "Cebolla roja",
  "Pan de masa madre",
  "Semillas de chía",
  "Frutos rojos",
  "Aceite de oliva",
  "Espinaca fresca|espinacas frescas",
  "Tomates enteros",
  "Comino molido",
  "Pimienta molida",
  "Pimentón dulce",
  "Tostada de plátano",
  "Guacamole",
  "Tostada|tostadas",
  "Fruta",
  "Infusión",
  "Jamón",
  "Canela",
  "Polvo de hornear",
  "Spam",
  "Arroz de sushi",
  "Alga nori",
  "Salsa de soya",
  "Azúcar",
  "Vinagre de arroz",
  "Mirin",
  "Aceite de ajonjolí",
  "Ajonjolí",
  "Mayonesa|mayosesa",
]) {
  const [name, ...aliases] = group.split("|");
  for (const alias of [name!, ...aliases]) names.set(key(alias), name!);
}
export type Line = {
  raw: string;
  name: string;
  quantity: string | null;
  unit: Unit;
  note: string | null;
};
export function parseLines(input: string | null, title: string) {
  const lines: Line[] = [],
    issues: string[] = [];
  for (const raw of input
    ?.split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean) ?? []) {
    const value = normalizeName(raw);
    const taste = value.endsWith(" al gusto");
    if (/\bo\b/.test(value.split("(")[0]!)) {
      issues.push(raw);
      continue;
    }
    const parts = taste
      ? value.slice(0, -9).split(/,\s*| y /)
      : value === "sal y pimienta"
        ? ["sal", "pimienta"]
        : [value];
    for (const part of parts) {
      const match = /^(\d+(?:[.,/]\d+)?)\s*(.*)$/.exec(part);
      const quantity = match?.[1]?.replace(",", ".") ?? null;
      let rest = match?.[2] ?? part;
      const first = rest.split(" ")[0]!.replace(/\.$/, "");
      const measure = units.get(first);
      if (measure && quantity) rest = rest.replace(/^\S+\s+(?:de )?/, "");
      const note = /^(latas?|rebanadas?|rebandas)$/.test(first)
        ? [first === "rebandas" ? "rebanadas" : first]
        : [];
      if (rest === "cilantro fresco picado, para decorar") {
        rest = "cilantro fresco";
        note.push("picado, para decorar");
      }
      const detail = rest.match(
        / (\(.*|grandes|mediana|duro|des ?menuzada|rallado|pequeña, picada)$|, .+$/,
      );
      if (detail) {
        note.push(
          detail[0].trim().replace(/^, /, "").replace("gucamole", "guacamole"),
        );
        rest = rest.slice(0, detail.index);
      }
      if (rest === "pechuga" && key(title).includes("de pollo"))
        rest = "pechuga de pollo";
      const name = names.get(key(rest));
      if (
        !name ||
        (quantity && /^(?:0+(?:[.,/]0+)?|\d+\/0+)$/.test(quantity)) ||
        (taste && quantity) ||
        /\bo\b/.test(rest)
      ) {
        issues.push(raw);
        continue;
      }
      lines.push({
        raw,
        name,
        quantity,
        unit: taste ? "taste" : quantity ? (measure ?? "unit") : "pending",
        note: note.join(", ") || null,
      });
    }
  }
  return { lines, issues };
}
