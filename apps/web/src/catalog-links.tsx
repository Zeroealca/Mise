import { useState } from "react";
import { catalogLinks, ingredientSchema, type Recipe } from "@mise/validation";
import type { LocalStore } from "@mise/sync";
import { allowed } from "./access";
import { explain } from "./recipe-errors";

type Rows = Awaited<ReturnType<LocalStore["visible"]>>;
export function catalogOf(rows: Rows) {
  const items = rows
    .filter((r) => r.entity === "ingredient")
    .map((r) => ({
      id: r.aggregateId,
      data: ingredientSchema.parse(r.payload),
    }));
  const names = new Map(items.map((r) => [r.id, r.data.name]));
  try {
    const roots = catalogLinks(items);
    const aliases = new Map<string, string>();
    for (const [id, root] of roots)
      if (root !== id) aliases.set(names.get(id)!, root);
    for (const id of roots.keys()) if (roots.get(id) !== id) names.delete(id);
    return { names, aliases, roots };
  } catch {
    // A conflicting local merge must remain reviewable, never pick a winner.
    return {
      names,
      aliases: new Map<string, string>(),
      roots: new Map<string, string>(),
    };
  }
}

export function Merge({
  db,
  names,
  recipes,
  rows,
  notify,
}: {
  db: LocalStore;
  names: Map<string, string>;
  recipes: Recipe[];
  rows: Rows;
  notify: (s: string) => void;
}) {
  const [opened, show] = useState(false);
  const [ids, select] = useState<string[]>([]);
  const [target, keep] = useState("");
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const affected = recipes.filter((r) =>
    r.ingredients.some(
      (i) => i.ingredientId !== target && ids.includes(i.ingredientId),
    ),
  );
  async function merge() {
    if (ids.length < 2 || !ids.includes(target)) return;
    if (
      !confirm(
        "¿Fusionar en «" +
          names.get(target) +
          "» y conservar los otros nombres como alias?",
      )
    )
      return;
    wait(true);
    try {
      await db.transaction("rw", db.tables, async () => {
        if (!allowed(db.account)) throw new Error("expired");
        const current = await db.visible();
        for (const id of ids) {
          const before = rows.find((r) => r.aggregateId === id),
            after = current.find((r) => r.aggregateId === id);
          if (
            !before ||
            !after ||
            before.version !== after.version ||
            before.payload?.name !== after.payload?.name
          )
            throw new Error("changed");
        }
        const { context, payload } = await db.edit(target);
        const data = ingredientSchema.parse(payload);
        await db.write(context, "update", {
          ...data,
          aliasIds: [
            ...(data.aliasIds ?? []),
            ...ids.filter((i) => i !== target),
          ],
        });
      });
      select([]);
      keep("");
      warn("");
      notify("Fusión guardada en este dispositivo.");
    } catch (e) {
      warn(
        e instanceof Error && e.message === "changed"
          ? "El catálogo cambió. Revisa tu selección."
          : explain(e),
      );
    } finally {
      wait(false);
    }
  }
  return (
    <details
      onToggle={(e) => {
        show(e.currentTarget.open);
        if (!e.currentTarget.open) {
          select([]);
          keep("");
        }
      }}
    >
      <summary>Fusionar ingredientes</summary>
      {opened && (
        <fieldset
          className="book"
          disabled={busy}
          data-editing={ids.length > 0 || undefined}
        >
          <legend>Selecciona dos o más ingredientes</legend>
          {[...names].map(([id, name]) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={ids.includes(id)}
                onChange={(e) => {
                  select(
                    e.target.checked
                      ? [...ids, id]
                      : ids.filter((i) => i !== id),
                  );
                  if (id === target) keep("");
                }}
              />
              {name}
            </label>
          ))}
          {ids.length >= 2 && (
            <label>
              Conservar
              <select
                aria-label="Conservar"
                value={target}
                onChange={(e) => keep(e.target.value)}
              >
                <option value="">Elige un ingrediente</option>
                {ids.map((id) => (
                  <option key={id} value={id}>
                    {names.get(id)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {target && ids.length >= 2 && (
            <>
              <p>
                Alias nuevos ·{" "}
                {ids
                  .filter((i) => i !== target)
                  .map((i) => names.get(i))
                  .join(", ")}
              </p>
              <p>
                Recetas y acompañamientos afectados · {affected.length}{" "}
                {affected.map((r) => r.name).join(", ")}
              </p>
              <p>
                Se conservan las líneas, notas, cantidades y compras históricas.
              </p>
              <button
                disabled={!ids.every((i) => names.has(i))}
                onClick={() => void merge()}
              >
                Confirmar fusión
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </fieldset>
      )}
    </details>
  );
}
