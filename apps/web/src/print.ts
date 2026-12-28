import {
  recipeGroups,
  selectedEntries,
  canonical,
  scale,
  units,
  calories,
  categories,
  type Plan,
  type Snapshot,
} from "@mise/validation";
export function printPlan(
  p: Plan,
  start: string,
  end: string,
  lines: string[],
  enabled: boolean[],
  lifetime: AbortController,
  authorized: () => boolean,
) {
  const root = document.createElement("div");
  root.id = "print-plan";
  let size = 0;
  function append(tag: string, text: string) {
    if ((size += text.length) > 2000000 || root.childElementCount >= 20000)
      throw new RangeError();
    const e = document.createElement(tag);
    e.textContent = text;
    root.append(e);
  }
  append("h1", p.name);
  append("p", start + " – " + end + " · " + p.people + " personas");
  const entries = selectedEntries(p.entries, start, end);
  const cards = new Map<string, Snapshot>();
  const cardIds = new Map<number, number>();
  for (const e of entries) {
    if (cardIds.has(e.snapshot)) continue;
    const s = p.snapshots[e.snapshot]!,
      key = canonical(s);
    if (!cards.has(key)) cards.set(key, s);
    cardIds.set(e.snapshot, [...cards.keys()].indexOf(key) + 1);
  }
  if (enabled[0]) {
    append("h2", "Calendario");
    for (const [date, day] of Object.entries(
      Object.groupBy(entries, (e) => e.date),
    )) {
      append(
        "h3",
        date +
          " · " +
          calories(day!.map((e) => p.snapshots[e.snapshot]!.calories)),
      );
      for (const e of day!)
        append(
          "p",
          categories[e.meal] +
            " · " +
            p.snapshots[e.snapshot]!.name +
            (enabled[2] ? " · ficha " + cardIds.get(e.snapshot) : ""),
        );
    }
    append(
      "p",
      "Intervalo · " +
        calories(entries.map((e) => p.snapshots[e.snapshot]!.calories)),
    );
  }
  if (enabled[1]) {
    append("h2", "Lista de compras");
    for (const line of lines) append("p", line);
  }
  if (enabled[2]) {
    append("h2", "Recetas");
    for (const [index, s] of [...cards.values()].entries()) {
      append(
        "h3",
        index +
          1 +
          ". " +
          s.name +
          " · " +
          p.people +
          " porciones · " +
          calories([s.calories]),
      );
      for (const group of recipeGroups(s)) {
        if (group.name) append("h4", group.name);
        for (const line of group.ingredients)
          append(
            "p",
            [
              s.names[line.position],
              line.quantity
                ? scale(line.quantity, s.portions, p.people) +
                  " " +
                  units[line.unit]
                : "Al gusto",
              line.note,
            ]
              .filter(Boolean)
              .join(" · "),
          );
        if (group.steps.length) append("h4", "Preparación");
        for (const [index, step] of group.steps.entries())
          append("p", index + 1 + ". " + step.instruction);
      }
    }
  }
  const { signal } = lifetime;
  if (signal.aborted || !authorized()) return;
  const dispose = () => lifetime.abort();
  let started = false;
  signal.addEventListener("abort", () => root.remove(), { once: true });
  // afterprint has no document identifier. Only accept it during this call.
  // For asynchronous dialogs, retire the document on return to the app.
  window.addEventListener("afterprint", dispose, { signal });
  window.addEventListener("pagehide", dispose, { signal });
  window.addEventListener("pointerdown", dispose, { signal, capture: true });
  window.addEventListener("keydown", dispose, { signal, capture: true });
  window.addEventListener(
    "beforeprint",
    () => {
      started = true;
      if (!authorized()) dispose();
    },
    { signal },
  );
  document.body.append(root);
  try {
    window.print();
  } catch (error) {
    dispose();
    throw error;
  } finally {
    window.removeEventListener("afterprint", dispose);
    if (started) dispose();
  }
}
