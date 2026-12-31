import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import {
  categories,
  missingRecipeInfo,
  recipeGroups,
  units,
  type Recipe,
} from "@mise/validation";

const printUnits = {
  ...units,
  unit: "ud.",
  tsp: "cdta.",
  tbsp: "cda.",
  cup: "taza(s)",
  clove: "diente(s)",
  pinch: "pizca(s)",
};
type Card = Recipe & { id: string };
const width = 595.28,
  height = 841.89,
  margin = 46,
  right = width - margin,
  bottom = height - 61;
const pine = rgb(0.15, 0.32, 0.23),
  ink = rgb(0.14, 0.18, 0.16),
  rust = rgb(0.59, 0.26, 0.15),
  sage = rgb(0.8, 0.85, 0.79),
  muted = rgb(0.32, 0.4, 0.35);
const ordinal = (n: number) => String(n).padStart(2, "0");
const energy = (r: Recipe) =>
  r.calories === null ? "Kcal sin indicar" : r.calories + " kcal por persona";

// Raw cards only. Expanded plan snapshots would repeat side ingredients and kcal.
export async function cookbookPdf(
  cards: Card[],
  names: Map<string, string>,
  active: () => boolean,
) {
  const check = () => {
    if (!active()) throw new DOMException("Sesión cerrada", "AbortError");
  };
  check();
  const pdf = await PDFDocument.create();
  pdf.setTitle("Mi recetario · Mise");
  pdf.setCreator("Mise");
  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const ordered = [...cards].sort(
    (a, b) =>
      Number(!!a.isSide) - Number(!!b.isSide) ||
      a.name.localeCompare(b.name, "es"),
  );
  const lookup = new Map(ordered.map((r) => [r.id, r]));
  const targets = new Map<string, PDFPage>();
  const links: { page: PDFPage; top: number; end: number; id: string }[] = [];
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const charset = new Set(body.getCharacterSet());
  const supported = (text: string) =>
    Array.from(text).every((c) => charset.has(c.codePointAt(0)!));
  const style = (font: PDFFont, size: number) =>
    (font === body ? "" : "bold ") +
    size +
    "px " +
    (font === serif ? "Georgia, serif" : "Arial, sans-serif");
  const measure = (text: string, font: PDFFont, size: number) => {
    if (supported(text)) return font.widthOfTextAtSize(text, size);
    context.font = style(font, size);
    return context.measureText(text).width;
  };
  function wrap(text: string, font: PDFFont, size: number, max: number) {
    const lines: string[] = [];
    for (const paragraph of text.normalize("NFC").split(/\r?\n/)) {
      let current = "";
      for (const word of paragraph.trim().split(/\s+/)) {
        const next = current ? current + " " + word : word;
        if (measure(next, font, size) <= max) {
          current = next;
          continue;
        }
        if (current) lines.push(current);
        current = "";
        for (const char of word) {
          if (measure(current + char, font, size) > max) {
            lines.push(current);
            current = "";
          }
          current += char;
        }
      }
      lines.push(current);
    }
    return lines;
  }
  let page: PDFPage,
    top = 0,
    continuation = "ÍNDICE";
  function rule(y: number) {
    page.drawLine({
      start: { x: margin, y: height - y },
      end: { x: right, y: height - y },
      color: sage,
      thickness: 0.8,
    });
  }
  function label(
    text: string,
    x: number,
    y: number,
    size: number,
    font = bold,
    color = pine,
  ) {
    page.drawText(text, { x, y: height - y - size, font, size, color });
  }
  function start() {
    check();
    page = pdf.addPage([width, height]);
    label("Mise", margin, 24, 19, serif);
    label(
      continuation,
      right - bold.widthOfTextAtSize(continuation, 9),
      33,
      9,
      bold,
      muted,
    );
    rule(55);
    top = 76;
  }
  function space(points: number) {
    if (top + points > bottom) start();
  }
  // Standard PDF fonts keep Spanish text searchable. Only lines with other
  // glyphs need a high-resolution fallback using the device's installed fonts.
  async function line(
    text: string,
    x: number,
    size: number,
    font: PDFFont,
    color: RGB,
  ) {
    if (supported(text)) {
      label(text, x, top, size, font, color);
      return;
    }
    const w = Math.ceil(measure(text, font, size)) + 3,
      h = Math.ceil(size * 1.4);
    canvas.width = w * 3;
    canvas.height = h * 3;
    context.scale(3, 3);
    context.font = style(font, size);
    context.fillStyle =
      "rgb(" +
      [color.red, color.green, color.blue]
        .map((c) => Math.round(255 * c))
        .join(",") +
      ")";
    context.fillText(text, 1, size);
    const image = await pdf.embedPng(canvas.toDataURL("image/png"));
    page.drawImage(image, { x, y: height - top - h, width: w, height: h });
  }
  async function paragraph(
    text: string,
    indent = 0,
    font = body,
    size = 12,
    color = ink,
    prefix = "",
  ) {
    const lines = wrap(text, font, size, right - margin - indent - 4);
    const leading = Math.ceil(size * 1.45);
    space(Math.min(3, lines.length) * leading);
    for (const [i, s] of lines.entries()) {
      space(leading);
      if (i === 0 && prefix) label(prefix, margin, top + 1, 10, bold, rust);
      await line(s, margin + indent, size, font, color);
      top += leading;
    }
    top += 5;
  }
  function heading(text: string) {
    space(90);
    top += 10;
    label(text, margin, top, 10, bold, rust);
    top += 22;
  }
  async function reference(r: Card, detail = "") {
    const lines = wrap(
      r.name + (detail ? "   ·   " + detail : ""),
      body,
      12,
      right - margin - 74,
    );
    space(lines.length * 17 + 14);
    const y = top;
    for (const text of lines) {
      await line(text, margin, 12, body, pine);
      top += 17;
    }
    links.push({ page, top: y, end: top, id: r.id });
    rule(top + 4);
    top += 13;
  }
  start();
  await paragraph("Mi recetario", 0, serif, 34, pine);
  const sideCount = ordered.filter((r) => r.isSide).length;
  await paragraph(
    ordered.length -
      sideCount +
      " platos principales   /   " +
      sideCount +
      " acompañamientos",
    0,
    body,
    12,
    muted,
  );
  for (const isSide of [false, true]) {
    const group = ordered.filter((r) => !!r.isSide === isSide);
    if (!group.length) continue;
    heading(isSide ? "ACOMPAÑAMIENTOS" : "PLATOS PRINCIPALES");
    for (const r of group) await reference(r);
  }
  for (const [i, r] of ordered.entries()) {
    if (i % 10 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    continuation =
      "FICHA " +
      ordinal(i + 1) +
      "   /   " +
      (r.isSide ? "ACOMPAÑAMIENTO" : "PLATO PRINCIPAL");
    start();
    targets.set(r.id, page!);
    if (!r.isSide) {
      label(
        r.categories
          .map((c) => categories[c])
          .join("   ·   ")
          .toUpperCase(),
        margin,
        top,
        10,
        bold,
        rust,
      );
      top += 19;
    }
    await paragraph(r.name, 0, serif, 28, pine);
    await paragraph(
      r.portions +
        (r.portions === 1 ? " porción" : " porciones") +
        "   /   " +
        energy(r) +
        (r.sideIds?.length ? " sin acompañamientos" : ""),
      0,
      body,
      11,
      muted,
    );
    const missing = missingRecipeInfo(r);
    if (missing.length)
      await paragraph(
        "Borrador · Falta revisar " + missing.join(", "),
        0,
        bold,
        10,
        rust,
      );
    if (r.pendingReview) await paragraph(r.pendingReview, 0, body, 11, muted);
    if (r.sideIds?.length) {
      heading("OPCIONES DE ACOMPAÑAMIENTO");
      for (const id of r.sideIds) {
        const side = lookup.get(id);
        if (side?.isSide) await reference(side, energy(side));
        else await paragraph("Acompañamiento no disponible", 0, body, 11, rust);
      }
    }
    for (const group of recipeGroups(r)) {
      if (group.name) {
        space(114);
        top += 11;
        await paragraph(group.name, 0, serif, 19, pine);
      }
      if (group.ingredients.length) heading("INGREDIENTES");
      for (const item of group.ingredients) {
        const amount = item.quantity
          ? item.quantity + " " + printUnits[item.unit]
          : units[item.unit];
        await paragraph(
          [
            names.get(item.ingredientId) ?? "Ingrediente no disponible",
            amount,
            item.note,
          ]
            .filter(Boolean)
            .join(" · "),
          16,
          body,
          12,
          ink,
          "•",
        );
      }
      if (group.steps.length) heading("PREPARACIÓN");
      for (const [j, step] of group.steps.entries())
        await paragraph(step.instruction, 28, body, 12, ink, ordinal(j + 1));
    }
  }
  const pages = pdf.getPages();
  const numbers = new Map(pages.map((p, i) => [p, i + 1]));
  function jump(target: PDFPage, rect: number[]) {
    const link = pdf.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: rect,
      Border: [0, 0, 0],
      Dest: [target.ref, "Fit"],
    });
    page.node.addAnnot(pdf.context.register(link));
  }
  for (const ref of links) {
    page = ref.page;
    const target = targets.get(ref.id)!;
    const number = "pág. " + numbers.get(target);
    label(
      number,
      right - bold.widthOfTextAtSize(number, 10),
      ref.top + 2,
      10,
      bold,
      rust,
    );
    jump(target, [margin, height - ref.end, right, height - ref.top + 2]);
  }
  for (const [i, p] of pages.entries()) {
    page = p;
    rule(height - 45);
    label("MI RECETARIO    /    ÍNDICE", margin, height - 34, 9, bold, muted);
    if (i) jump(pages[0]!, [margin, 17, margin + 150, 40]);
    const number = i + 1 + "   /   " + pages.length;
    label(number, right - bold.widthOfTextAtSize(number, 10), height - 34, 10);
  }
  check();
  return pdf.save();
}
