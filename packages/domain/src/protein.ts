const families = {
  chicken: /\b(pollos?|gallinas?)\b/,
  turkey: /\bpavos?\b/,
  beef: /\b(res|vacuno|vacuna|ternera|posta negra|posta rosada)\b/,
  pork: /\b(cerdo|chancho|puerco|porcino)\b/,
  lamb: /\bcordero\b/,
  fish: /\b(pescados?|atun|salmon|merluza|reineta|jurel|sardinas?|trucha|tilapia|bacalao)\b/,
  seafood:
    /\b(mariscos?|camaron|camarones|langostinos?|calamares?|pulpo|choritos?)\b/,
  egg: /\bhuevos?\b/,
  legumes:
    /\b(lentejas?|garbanzos?|porotos?(?! verdes?\b)|frijoles?|alubias?)\b/,
  soy: /\b(tofu|tempeh|(?:soya?|soja) texturizada|carne de (?:soya?|soja))\b/,
  wheat: /\bseitan\b/,
};

function matches(name: string) {
  const text = name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (
    /\b(caldo|consome|cubito|concentrado|salsa|sabor|grasa|aceite|harina|gelatina|fondo|condimento)\b/.test(
      text,
    )
  )
    return [];
  return Object.entries(families).flatMap(([key, pattern]) =>
    pattern.test(text) ? [key] : [],
  );
}

export function mainProtein(recipe: { names?: string[]; name?: string }) {
  const found = new Set(recipe.names?.flatMap(matches));
  if (found.size === 1) return [...found][0];
  if (!found.size) return undefined;
  const named = matches(recipe.name ?? "").filter((key) => found.has(key));
  if (named.length === 1) return named[0];
  // Eggs often bind or coat the main ingredient.
  if (!named.length && found.size === 2 && found.delete("egg"))
    return [...found][0];
  return undefined;
}
