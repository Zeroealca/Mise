import { looksLikeHeading, sectionMatch } from "./section-review";
import { useState, useEffect, useRef } from "react";
import {
  categories,
  units,
  normalizeName,
  parseSteps,
  parseIngredients,
  importRecipeSchema,
  importGroup,
  type ImportedRecipe,
} from "@mise/validation";
export type Target = {
  kind: "steps" | "ingredients" | "json";
  sectionId: string;
  title: string;
};
type Group = Pick<ImportedRecipe, "steps" | "ingredients">;
const labels = {
  steps: "Pegar pasos",
  ingredients: "Pegar ingredientes",
  json: "Importar receta JSON",
};
export function QuickEntry({
  titles,
  aliases,
  target,
  names,
  close,
  apply,
}: {
  titles: string[];
  aliases: Map<string, string>;
  target: Target;
  names: Map<string, string>;
  close: () => void;
  apply: (recipe: ImportedRecipe) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [source, setSource] = useState("");
  const [preview, setPreview] = useState<ImportedRecipe>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const json = target.kind === "json";
  const catalog = new Set([...names.values()].map(normalizeName));
  function review() {
    setError("");
    if (json) {
      try {
        const result = importRecipeSchema.safeParse(JSON.parse(source));
        if (!result.success) {
          setError(
            "Revisa el formato de " +
              (result.error.issues[0]?.path.join(".") || "la receta") +
              ".",
          );
          return;
        }
        setPreview(result.data);
      } catch {
        setError("JSON inválido. Pega solo el objeto de una receta.");
      }
    } else {
      const steps = target.kind === "steps" ? parseSteps(source) : [];
      const ingredients =
        target.kind === "ingredients" ? parseIngredients(source) : [];
      if (!steps.length && !ingredients.length) {
        setError("Escribe una línea por elemento.");
        return;
      }
      setPreview({
        name: "",
        categories: [],
        portions: 0,
        calories: null,
        sections: [],
        steps,
        ingredients,
      });
    }
  }
  function group(g: Group, update: (value: Group) => void) {
    return (
      <>
        {g.ingredients.map((line, i) => {
          function change(patch: Partial<typeof line>) {
            update({
              ...g,
              ingredients: g.ingredients.map((item, j) =>
                i === j ? { ...item, ...patch } : item,
              ),
            });
          }
          return (
            <article key={i}>
              <label>
                Ingrediente {i + 1}
                <input
                  value={line.name}
                  onChange={(e) => change({ name: e.target.value })}
                />
              </label>
              <small>
                {[...aliases].some(
                  ([alias]) =>
                    normalizeName(alias) === normalizeName(line.name),
                )
                  ? "Alias del catálogo"
                  : catalog.has(normalizeName(line.name))
                    ? "Del catálogo"
                    : "Nuevo en el catálogo"}
              </small>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  Cantidad
                  <input
                    disabled={line.quantity === null}
                    value={line.quantity ?? ""}
                    onChange={(e) => change({ quantity: e.target.value })}
                  />
                </label>
                <label>
                  Unidad
                  <select
                    value={line.unit}
                    onChange={(e) => {
                      const unit = e.target.value as typeof line.unit;
                      change({
                        unit,
                        quantity:
                          unit === "pending" || unit === "taste"
                            ? null
                            : (line.quantity ?? ""),
                      });
                    }}
                  >
                    {Object.entries(units).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {line.unit === "pending" && (
                <small>
                  Revisa el nombre y la medida. Sin cantidad quedará como
                  borrador.
                </small>
              )}
              <label>
                Nota
                <input
                  value={line.note ?? ""}
                  onChange={(e) => change({ note: e.target.value || null })}
                />
              </label>
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  update({
                    ...g,
                    ingredients: g.ingredients.filter((_, j) => i !== j),
                  })
                }
              >
                Quitar ingrediente {i + 1}
              </button>
            </article>
          );
        })}
        {g.steps.map((step, i) => (
          <article key={i}>
            <label>
              Paso {i + 1}
              <textarea
                value={step}
                onChange={(e) =>
                  update({
                    ...g,
                    steps: g.steps.map((s, j) =>
                      i === j ? e.target.value : s,
                    ),
                  })
                }
              />
            </label>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                update({ ...g, steps: g.steps.filter((_, j) => i !== j) })
              }
            >
              Quitar paso {i + 1}
            </button>
          </article>
        ))}
      </>
    );
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="quick-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        className="book"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          if (!preview) {
            review();
            return;
          }
          const result = json
            ? importRecipeSchema.safeParse(preview)
            : importGroup.safeParse({
                steps: preview.steps,
                ingredients: preview.ingredients,
              });
          if (!result.success) {
            setError(
              "Revisa nombres, categorías, porciones, cantidades positivas y pasos. Campo " +
                result.error.issues[0]?.path.join("."),
            );
            return;
          }
          const groups = [preview, ...preview.sections];
          const headings = json ? preview.sections.map((s) => s.name) : titles;
          for (const line of groups.flatMap((g) => g.ingredients)) {
            if (line.unit !== "pending") continue;
            if (/[:：]$/u.test(line.name.trim())) {
              setError(
                "«" +
                  line.name +
                  "» parece un encabezado. Quita esa línea y usa Agregar sección, o corrige el nombre.",
              );
              return;
            }
            if (
              (looksLikeHeading(line.name) ||
                sectionMatch(line.name, headings)) &&
              !confirm(
                "«" +
                  line.name +
                  "» parece una sección. ¿Confirmas que es un ingrediente del catálogo?",
              )
            )
              return;
          }
          setBusy(true);
          try {
            await apply({ ...preview, ...result.data });
            close();
          } catch (err) {
            setError(err instanceof Error ? err.message : "No se pudo añadir.");
            setBusy(false);
          }
        }}
      >
        <fieldset className="book" disabled={busy}>
          <h2 id="quick-title">
            {preview ? "Vista previa" : labels[target.kind]} · {target.title}
          </h2>
          {!preview ? (
            <>
              {json && (
                <label>
                  Abrir archivo JSON
                  <input
                    type="file"
                    disabled={busy}
                    accept=".json,application/json"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      if (
                        source &&
                        !window.confirm(
                          "¿Reemplazar el texto pegado por el archivo?",
                        )
                      ) {
                        e.target.value = "";
                        return;
                      }
                      setBusy(true);
                      try {
                        setSource(await file.text());
                      } catch {
                        setError("No se pudo leer el archivo.");
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                </label>
              )}
              <label>
                {json ? "Pega una receta JSON" : "Una línea por elemento"}
                <textarea
                  disabled={busy}
                  rows={8}
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  placeholder={
                    json
                      ? '{"name":"Pan","categories":["BREAKFAST"],"portions":2,"steps":["Amasar"]}'
                      : target.kind === "steps"
                        ? "1. Mezclar\n2. Servir"
                        : "½ taza de harina\n2 huevos\nSal al gusto"
                  }
                />
              </label>
              <button disabled={busy}>Ver vista previa</button>
            </>
          ) : (
            <>
              {json && (
                <>
                  <label>
                    Nombre
                    <input
                      value={preview.name}
                      onChange={(e) =>
                        setPreview({ ...preview, name: e.target.value })
                      }
                    />
                  </label>
                  {!preview.isSide && (
                    <fieldset className="choices">
                      <legend>Categorías</legend>
                      {(
                        Object.keys(categories) as ImportedRecipe["categories"]
                      ).map((key) => (
                        <label key={key}>
                          <input
                            type="checkbox"
                            checked={preview.categories.includes(key)}
                            onChange={(e) =>
                              setPreview({
                                ...preview,
                                categories: e.target.checked
                                  ? [...preview.categories, key]
                                  : preview.categories.filter((k) => k !== key),
                              })
                            }
                          />
                          {categories[key]}
                        </label>
                      ))}
                    </fieldset>
                  )}
                  <label>
                    Porciones
                    <input
                      type="number"
                      min="1"
                      required
                      value={preview.portions || ""}
                      onChange={(e) =>
                        setPreview({
                          ...preview,
                          portions: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    kcal por persona
                    <input
                      type="number"
                      min="0"
                      value={preview.calories ?? ""}
                      onChange={(e) =>
                        setPreview({
                          ...preview,
                          calories:
                            e.target.value === ""
                              ? null
                              : Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  {preview.isSide && <p>Tipo · Acompañamiento</p>}
                  {preview.sides?.length ? (
                    <p>
                      Acompañamientos vinculados · {preview.sides.join(", ")}
                    </p>
                  ) : null}
                  <h3>General</h3>
                </>
              )}
              {group(preview, (g) => setPreview({ ...preview, ...g }))}
              {preview.sections.map((part, i) => {
                function update(patch: Partial<typeof part>) {
                  setPreview({
                    ...preview!,
                    sections: preview!.sections.map((s, j) =>
                      i === j ? { ...part, ...patch } : s,
                    ),
                  });
                }
                return (
                  <section key={i} className="book">
                    <label>
                      Sección {i + 1}
                      <input
                        value={part.name}
                        onChange={(e) => update({ name: e.target.value })}
                      />
                    </label>
                    {group(part, update)}
                  </section>
                );
              })}
              <p>
                Al confirmar se añaden los elementos al borrador. Los
                ingredientes nuevos se guardan en el catálogo aunque canceles la
                receta.
              </p>
              <button
                disabled={
                  busy ||
                  (!json &&
                    !preview.steps.length &&
                    !preview.ingredients.length)
                }
              >
                Añadir al borrador
              </button>
              <button
                disabled={busy}
                type="button"
                className="secondary"
                onClick={() => {
                  setPreview(undefined);
                  setError("");
                }}
              >
                Volver al original y descartar ajustes
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button
            disabled={busy}
            type="button"
            className="secondary"
            onClick={close}
          >
            Cancelar
          </button>
        </fieldset>
      </form>
    </dialog>
  );
}
