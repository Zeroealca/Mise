import { MultiPicker } from "./multi-picker";
import { looksLikeHeading, sectionMatch } from "./section-review";
import { QuickEntry, type Target } from "./quick-entry";
import type { ImportedRecipe } from "@mise/validation";
import { catalogOf, Merge } from "./catalog-links";
import { recipeGroups, withSides, extractSide } from "@mise/validation";
import { Icon } from "./shell";
import {
  useContext,
  useLayoutEffect,
  useRef,
  useEffect,
  useState,
} from "react";
import { useFieldArray, useForm } from "react-hook-form";
import {
  liveQuery,
  LocalStore,
  type EditContext,
  type References,
} from "@mise/sync";
import {
  categories,
  units,
  ingredientSchema,
  recipeSchema,
  missingRecipeInfo,
  normalizeName,
  scale,
  type Recipe,
  type Payload,
} from "@mise/validation";
import { AuthorizationLifetime, allowed } from "./access";

import { explain } from "./recipe-errors";
type Catalog = Map<string, string>;
type Editor = {
  references?: References;
  context: EditContext;
  payload: Payload | null;
};
type Rows = Awaited<ReturnType<LocalStore["visible"]>>;
function ingredient(name: string) {
  return ingredientSchema.parse({ name, normalizedName: normalizeName(name) });
}
async function save(
  db: LocalStore,
  ctx: EditContext,
  value: Payload | null,
  conversionId?: string,
) {
  if (!allowed(db.account)) throw new Error("expired");
  return db.write(
    ctx,
    value ? (ctx.baseVersion ? "update" : "create") : "delete",
    value,
    conversionId,
  );
}
type Dirty = (value: boolean) => void;
function useDirty(report: Dirty, value: boolean) {
  useEffect(() => {
    report(value);
    return () => report(false);
  }, [value, report]);
}
function missingName(
  line: Recipe["ingredients"][number],
  references: References | undefined,
) {
  const original = references?.[line.id];
  const name =
    original?.ingredientId === line.ingredientId
      ? original.name
      : line.ingredientId;
  return name + " (no disponible)";
}
function DownloadCookbook({
  db,
  cards,
  names,
  onError,
}: {
  db: LocalStore;
  cards: (Recipe & { id: string })[];
  names: Catalog;
  onError: (error: string) => void;
}) {
  const lifetime = useContext(AuthorizationLifetime);
  const [busy, wait] = useState(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const active = () =>
    mounted.current && !!lifetime && !lifetime.aborted && allowed(db.account);
  async function download() {
    if (busy || !active()) return;
    wait(true);
    onError("");
    try {
      const { cookbookPdf } = await import("./cookbook-pdf");
      const bytes = await cookbookPdf(cards, names, active);
      if (!active()) return;
      const link = document.createElement("a");
      link.download = "Mise - Mi recetario.pdf";
      link.href = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
      );
      try {
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }
    } catch {
      if (active())
        onError(
          "No se pudo generar el PDF del recetario. Vuelve a intentarlo.",
        );
    } finally {
      if (mounted.current) wait(false);
    }
  }
  return (
    <button
      className="secondary"
      aria-busy={busy}
      data-editing={busy || undefined}
      disabled={busy}
      onClick={() => void download()}
    >
      {busy ? "Preparando PDF…" : "Descargar recetario PDF"}
    </button>
  );
}
export default function Cookbook({
  db,
  report,
}: {
  db: LocalStore;
  report: Dirty;
}) {
  const [{ rows, blocked }, setView] = useState<{
    rows: Rows;
    blocked: Set<string>;
  }>({ rows: [], blocked: new Set() });
  const [notice, notify] = useState("");
  const [includeSides, setIncludeSides] = useState(false);
  const [draftsOnly, showDrafts] = useState(false);
  const [catalog, setCatalog] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [recent, setRecent] = useState(true);
  const [detail, setDetail] = useState("");
  const [editor, setEditor] = useState<Editor>();
  const [error, setError] = useState("");
  useEffect(() => {
    const sub = liveQuery(() =>
      db.transaction("r", db.remote, db.drafts, db.outbox, async () => ({
        rows: await db.visible(),
        blocked: await db.blockedIngredients(),
      })),
    ).subscribe({
      next: setView,
      error: (e) => setError(explain(e)),
    });
    return () => sub.unsubscribe();
  }, [db]);
  useEffect(() => {
    const heading = document.querySelector<HTMLElement>(".content .book h2");
    heading?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    document.querySelector(".shell")?.scrollTo(0, 0);
  }, [catalog, editor, detail]);
  const { names, aliases, roots } = catalogOf(rows);
  const raw = rows.flatMap((row) => {
    if (row.entity !== "recipe") return [];
    const result = recipeSchema.safeParse(row.payload);
    if (!result.success) return [];
    return [
      {
        ...result.data,
        ingredients: result.data.ingredients.map((i) => ({
          ...i,
          ingredientId: roots.get(i.ingredientId) ?? i.ingredientId,
        })),
        references: "references" in row ? row.references : undefined,
        id: row.aggregateId,
        time: row.updatedAt ?? "",
        pending: "draftId" in row,
      },
    ];
  });
  const lookup = new Map(raw.map((r) => [r.id, r]));
  const recipes = raw.map((r) => ({ ...r, ...withSides(r, lookup) }));
  const uses = new Map<string, Set<string>>();
  if (catalog)
    for (const r of recipes)
      for (const { ingredientId } of r.ingredients) {
        const linked = uses.get(ingredientId) ?? new Set<string>();
        linked.add(r.name);
        uses.set(ingredientId, linked);
      }
  const sectionNames = catalog
    ? recipes.flatMap((r) => r.sections?.map((s) => s.name) ?? [])
    : [];
  const available = new Map([...names].filter(([id]) => !blocked.has(id)));
  const current = recipes.find((r) => r.id === detail);
  const match = (text: string) =>
    normalizeName(text).includes(normalizeName(query));
  const matchingNames = [...names].filter(
    ([id, name]) =>
      match(name) ||
      [...aliases].some(([alias, root]) => root === id && match(alias)),
  );
  const visibleRecipes = includeSides
    ? recipes
    : recipes.filter((r) => !r.isSide);
  const results = visibleRecipes
    .filter(
      (r) =>
        (!draftsOnly || missingRecipeInfo(r).length > 0) &&
        (!filter || r.categories.some((c) => c === filter)) &&
        (match(r.name) ||
          r.ingredients.some((i) =>
            match(
              available.get(i.ingredientId) ?? missingName(i, r.references),
            ),
          )),
    )
    .sort((a, b) =>
      recent
        ? b.time.localeCompare(a.time)
        : a.name.localeCompare(b.name, "es"),
    );
  const writable = allowed(db.account);
  function reset() {
    setError("");
    notify("");
    showDrafts(false);
    setIncludeSides(false);
    setQuery("");
    setDetail("");
    setFilter("");
    setEditor(undefined);
  }
  async function open(id: string, remove = false) {
    setError("");
    try {
      const snapshot = await db.edit(id);
      if (!snapshot.payload) {
        setError("Este elemento ya fue eliminado.");
        return;
      }
      if (remove) {
        if (confirm("¿Eliminar «" + String(snapshot.payload.name) + "»?")) {
          await save(db, snapshot.context, null);
          reset();
          notify("Eliminado en este dispositivo.");
        }
      } else {
        notify("");
        if (snapshot.context.entity === "recipe") {
          const r = recipeSchema.parse(snapshot.payload);
          snapshot.payload = {
            ...r,
            ingredients: r.ingredients.map((i) => ({
              ...i,
              ingredientId: roots.get(i.ingredientId) ?? i.ingredientId,
            })),
          };
        }
        setEditor(snapshot);
      }
    } catch (e) {
      setError(explain(e));
    }
  }
  const actions = (id: string, name: string) =>
    writable && (
      <div className="flex gap-2">
        <button
          aria-description={name}
          className="secondary"
          onClick={() => open(id)}
        >
          Editar
        </button>
        <button
          aria-description={name}
          className="secondary remove"
          onClick={() => open(id, true)}
        >
          Eliminar
        </button>
      </div>
    );
  const done = () => {
    setEditor(undefined);
    setError("");
    notify("Guardado en este dispositivo.");
    if (catalog) setQuery("");
    if (editor?.context.entity === "recipe")
      setDetail(editor.context.aggregateId);
  };
  const cancel = () => {
    if (
      confirm(
        "¿Descartar los cambios del formulario? Los ingredientes creados se conservarán.",
      )
    )
      setEditor(undefined);
  };
  if (editor)
    return editor.context.entity === "recipe" ? (
      <RecipeForm
        {...{
          db,
          editor,
          names: available,
          aliases,
          sides: raw.filter((r) => r.isSide),
          done,
          cancel,
          report,
        }}
      />
    ) : (
      <IngredientForm {...{ db, editor, done, cancel, report }} />
    );
  return (
    <section className="book library">
      <nav aria-label="Recetario y catálogo" className="flex gap-2">
        {["Recetario", "Ingredientes"].map((title, i) => (
          <button
            key={title}
            aria-pressed={catalog === !!i}
            className={catalog === !!i ? "" : "secondary"}
            onClick={() => {
              reset();
              setCatalog(!!i);
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      {notice && <small role="status">{notice}</small>}
      {error && <p role="alert">{error}</p>}
      {current ? (
        <>
          <div className="toolbar">
            <button
              className="secondary"
              onClick={() => {
                notify("");
                setDetail("");
              }}
            >
              Volver al recetario
            </button>
            {actions(current.id, current.name)}
          </div>
          <Detail
            key={current.id + current.time}
            recipe={current}
            names={available}
          />
        </>
      ) : (
        <>
          <div className="toolbar">
            <h2 tabIndex={-1}>
              {catalog ? "Catálogo de ingredientes" : "Mi recetario"}
            </h2>
            {!catalog && writable && raw.length > 0 && (
              <DownloadCookbook
                db={db}
                cards={raw}
                names={available}
                onError={setError}
              />
            )}
            {writable && (
              <button
                onClick={() => {
                  setError("");
                  setEditor({
                    context: db.create(catalog ? "ingredient" : "recipe"),
                    payload: null,
                  });
                }}
              >
                {catalog ? "Nuevo ingrediente" : "Nueva receta"}
              </button>
            )}
          </div>
          <div className="searchbar">
            <label>
              {catalog
                ? "Buscar ingrediente"
                : "Buscar por nombre o ingrediente"}
              <input
                type="search"
                placeholder={catalog ? "Ej. Harina" : "Ej. Tortilla o maíz"}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            {!catalog && (
              <div className="grid grid-cols-2 gap-2">
                <label>
                  Categoría
                  <select
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="">Todas</option>
                    {Object.entries(categories).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Orden
                  <select
                    value={recent ? "recent" : "name"}
                    onChange={(e) => setRecent(e.target.value === "recent")}
                  >
                    <option value="recent">Recientes</option>
                    <option value="name">A – Z</option>
                  </select>
                </label>
              </div>
            )}
          </div>
          <div className="toolbar">
            <small role="status">
              {catalog
                ? matchingNames.length + " ingredientes"
                : results.length + " de " + visibleRecipes.length + " recetas"}
            </small>
            {!catalog && (
              <label className="chip">
                <input
                  type="checkbox"
                  checked={draftsOnly}
                  onChange={(e) => showDrafts(e.target.checked)}
                />{" "}
                Solo borradores
              </label>
            )}
            {!catalog && (
              <label className="chip">
                <input
                  type="checkbox"
                  checked={includeSides}
                  onChange={(e) => setIncludeSides(e.target.checked)}
                />
                Mostrar acompañamientos
              </label>
            )}
            {(query || filter || draftsOnly || includeSides) && (
              <button className="secondary" onClick={reset}>
                Limpiar filtros
              </button>
            )}
          </div>
          <div className="collection">
            {catalog ? (
              <>
                {writable && available.size >= 2 && (
                  <Merge
                    db={db}
                    names={available}
                    recipes={raw}
                    rows={rows}
                    notify={notify}
                  />
                )}
                {!names.size && (
                  <p>Crea tu primer ingrediente aquí o desde una receta.</p>
                )}
                {names.size > 0 && !matchingNames.length && (
                  <p>No hay coincidencias.</p>
                )}
                {matchingNames
                  .sort((a, b) => a[1].localeCompare(b[1], "es"))
                  .map(([id, name]) => (
                    <article className="catalog-row" key={id}>
                      <div>
                        <strong>{name}</strong>
                        {[...aliases]
                          .filter(([, root]) => root === id)
                          .map(([alias]) => (
                            <small key={alias}> · Alias {alias}</small>
                          ))}
                        {(looksLikeHeading(name) ||
                          sectionMatch(name, sectionNames)) && (
                          <details>
                            <summary>Revisar posible encabezado</summary>
                            <p>
                              Puede ser un ingrediente legítimo. Conserva el
                              registro si tienes dudas.
                            </p>
                            {uses.has(id) ? (
                              <p>
                                Revisa las recetas indicadas y quita solo las
                                líneas erróneas antes de eliminarlo.
                              </p>
                            ) : (
                              <p>
                                Sin recetas activas. Verifica el respaldo antes
                                de eliminarlo.
                              </p>
                            )}
                          </details>
                        )}
                        {uses.has(id) && (
                          <details>
                            <summary>En recetas</summary>
                            <ul>
                              {[...uses.get(id)!].map((title) => (
                                <li key={title}>{title}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                        {blocked.has(id) && (
                          <p>
                            Alta pendiente de corrección. No se puede elegir en
                            recetas.
                          </p>
                        )}
                      </div>
                      {actions(id, name)}
                    </article>
                  ))}
              </>
            ) : (
              <>
                {!results.length && (
                  <p>
                    {recipes.length && !visibleRecipes.length
                      ? "Activa «Mostrar acompañamientos» para ver tus recetas guardadas."
                      : recipes.length
                        ? "Prueba otro nombre o categoría."
                        : "Aún no hay recetas. Crea la primera con los ingredientes que tengas a mano."}
                  </p>
                )}
                {results.map((r) => (
                  <article className="recipe-tile" key={r.id}>
                    <button
                      className="tile text-left"
                      onClick={() => {
                        notify("");
                        setDetail(r.id);
                      }}
                    >
                      <span className="eyebrow">
                        <Icon name={r.isSide ? "bowl" : r.categories[0]!} />
                        {r.isSide
                          ? "Acompañamiento"
                          : r.categories.map((c) => categories[c]).join(" · ")}
                      </span>
                      <span className="dish-title">{r.name}</span>

                      <DraftNotice recipe={r} />
                      <span className="block font-normal">
                        {r.portions}{" "}
                        {r.portions === 1 ? "porción" : "porciones"}
                        {r.pending ? " · Pendiente" : ""}
                      </span>
                    </button>
                    {writable && !r.isSide && (
                      <QuickCategories db={db} recipe={r} onSaved={notify} />
                    )}
                  </article>
                ))}
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function QuickCategories({
  db,
  recipe,
  onSaved,
}: {
  db: LocalStore;
  recipe: Recipe & { id: string };
  onSaved: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function toggle(category: keyof typeof categories, checked: boolean) {
    setBusy(true);
    setError("");
    onSaved("");
    try {
      const { context, payload } = await db.edit(recipe.id);
      const current = recipeSchema.safeParse(payload);
      if (!current.success || current.data.isSide) {
        setError("La receta cambió. Revisa el recetario.");
        return;
      }
      const selected = current.data.categories;
      if (selected.includes(category) === checked) return;
      const next = checked
        ? [...selected, category]
        : selected.filter((c) => c !== category);
      if (!next.length) {
        setError("Selecciona otra categoría antes de quitar la última.");
        return;
      }
      await save(db, context, { ...current.data, categories: next });
      onSaved(
        "Categorías de «" +
          current.data.name +
          "» guardadas en este dispositivo.",
      );
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="px-4 text-sm">
      <summary aria-label={"Cambiar categorías de " + recipe.name}>
        Cambiar categorías
      </summary>
      <fieldset disabled={busy} className="choices flex-wrap pb-3">
        <legend className="sr-only">Categorías del plato</legend>
        {(Object.keys(categories) as (keyof typeof categories)[]).map((id) => {
          const checked = recipe.categories.includes(id);
          return (
            <label key={id} className="flex min-h-11 items-center gap-2">
              <input
                className="m-0 size-5"
                type="checkbox"
                checked={checked}
                disabled={checked && recipe.categories.length === 1}
                onChange={(e) => void toggle(id, e.currentTarget.checked)}
              />
              {categories[id]}
            </label>
          );
        })}
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
function SectionLinks() {
  return (
    <nav className="jump" aria-label="Secciones de la receta">
      {["Ingredientes", "Preparación"].map((label, i) => (
        <button
          type="button"
          className="secondary"
          key={label}
          onClick={() => {
            const el = document.getElementById(i ? "method" : "components");
            el?.focus({ preventScroll: true });
            el?.scrollIntoView();
          }}
        >
          Ir a {label.toLowerCase()}
        </button>
      ))}
    </nav>
  );
}
function DraftNotice({ recipe }: { recipe: Recipe }) {
  const missing = missingRecipeInfo(recipe);
  return missing.length ? (
    <span className="draft block text-sm font-medium">
      Borrador · Información pendiente de {missing.join(", ")}
    </span>
  ) : null;
}
function Detail({
  recipe: r,
  names,
}: {
  recipe: Recipe & { pending: boolean; references: References | undefined };
  names: Catalog;
}) {
  const [target, setTarget] = useState(String(r.portions));
  const valid = Number.isSafeInteger(+target) && +target > 0;
  const groups = recipeGroups(r);
  return (
    <>
      <p>
        {r.isSide
          ? "Acompañamiento"
          : r.categories.map((c) => categories[c]).join(" · ")}{" "}
        · {r.pending ? "Pendiente de sincronizar" : "Sincronizada"}
      </p>
      <h2 tabIndex={-1}>{r.name}</h2>
      <DraftNotice recipe={r} />
      {r.pendingReview && (
        <p className="whitespace-pre-wrap">{r.pendingReview}</p>
      )}
      <p>
        Porciones base · {r.portions}{" "}
        {r.calories !== null && " · " + r.calories + " kcal por persona"}
      </p>
      <div className="servings surface">
        <label htmlFor="servings">Porciones para servir</label>
        <button
          type="button"
          className="secondary"
          aria-label="Quitar una porción"
          disabled={!valid || +target <= 1}
          onClick={() => setTarget(String(+target - 1))}
        >
          −
        </button>

        <input
          type="number"
          id="servings"
          min="1"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        <button
          className="secondary"
          aria-label="Añadir una porción"
          disabled={!valid || +target >= Number.MAX_SAFE_INTEGER}
          onClick={() => setTarget(String(+target + 1))}
        >
          +
        </button>
      </div>
      {!valid && <p role="alert">Usa un número entero positivo.</p>}
      <SectionLinks />
      <div className="columns">
        <article>
          <h3 id="components" tabIndex={-1}>
            Ingredientes
          </h3>
          {!r.ingredients.length && <small>Sin ingredientes todavía.</small>}
          {groups.map(
            (g) =>
              g.ingredients.length > 0 && (
                <div key={g.ingredients[0]!.id}>
                  {g.name && <h4>{g.name}</h4>}
                  <ul>
                    {g.ingredients.map((i) => (
                      <li key={i.id}>
                        <strong>
                          {names.get(i.ingredientId) ??
                            missingName(i, r.references)}
                        </strong>{" "}
                        ·{" "}
                        {i.quantity === null
                          ? units[i.unit]
                          : (valid
                              ? scale(i.quantity, r.portions, +target)
                              : "—") +
                            " " +
                            units[i.unit]}
                        {i.note && " · " + i.note}
                      </li>
                    ))}
                  </ul>
                </div>
              ),
          )}
        </article>
        <article>
          <h3 id="method" tabIndex={-1}>
            Preparación
          </h3>
          {!r.steps.length && <small>Sin pasos todavía.</small>}
          {groups.map(
            (g) =>
              g.steps.length > 0 && (
                <div key={g.steps[0]!.id}>
                  {g.name && <h4>{g.name}</h4>}
                  <ol className="list-decimal space-y-3 pl-6">
                    {g.steps.map((s) => (
                      <li className="whitespace-pre-wrap" key={s.id}>
                        {s.instruction}
                      </li>
                    ))}
                  </ol>
                </div>
              ),
          )}
        </article>
      </div>
    </>
  );
}
type Props = {
  report: Dirty;
  db: LocalStore;
  editor: Editor;
  done: () => void;
  cancel: () => void;
};
function IngredientForm({ db, editor, done, cancel, report }: Props) {
  const [name, setName] = useState(String(editor.payload?.name ?? ""));
  useDirty(report, name !== (editor.payload?.name ?? ""));
  const [error, setError] = useState("");
  return (
    <form
      className="book"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await save(db, editor.context, {
            ...editor.payload,
            ...ingredient(name),
          });
          done();
        } catch (e) {
          setError(explain(e));
        }
      }}
    >
      <h2 tabIndex={-1}>
        {editor.payload ? "Editar ingrediente" : "Nuevo ingrediente"}
      </h2>
      <small>
        {editor.payload
          ? "El nuevo nombre aparecerá en las recetas vinculadas."
          : "Podrás usarlo en las recetas de esta cocina."}
      </small>
      <label>
        Nombre del ingrediente
        <input
          required
          pattern=".*\S.*"
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button>Guardar ingrediente</button>
        <button type="button" className="secondary" onClick={cancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
function Order({
  index,
  count,
  move,
  remove,
  label,
}: {
  index: number;
  count: number;
  move: (a: number, b: number) => void;
  remove: (i: number) => void;
  label: string;
}) {
  return (
    <div className="order">
      {["Subir", "Bajar", "Quitar"].map((text, i) => (
        <button
          className="secondary"
          type="button"
          key={text}
          aria-label={text + " " + label + " " + (index + 1)}
          disabled={i === 0 ? index === 0 : i === 1 && index === count - 1}
          onClick={() =>
            i === 2 ? remove(index) : move(index, index + (i ? 1 : -1))
          }
        >
          {["↑", "↓", "Quitar"][i]}
        </button>
      ))}
    </div>
  );
}
function RecipeForm({
  db,
  aliases,
  sides,
  editor,
  names,
  report,
  done,
  cancel,
}: Props & {
  names: Catalog;
  aliases: Catalog;
  sides: (Recipe & { id: string })[];
}) {
  type Selection = { kcal: string; subtract: boolean };
  const [conversions, convert] = useState<Record<string, Selection>>({});
  const converting = Object.keys(conversions).length > 0;
  function updateConversion(id: string, value?: Selection) {
    setError("");
    convert((previous) => {
      const next = { ...previous };
      if (value) next[id] = value;
      else delete next[id];
      return next;
    });
  }
  const [target, setTarget] = useState<Target>();
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState("");
  const [error, setError] = useState("");
  const {
    register,
    setValue,
    control,
    handleSubmit,
    reset,
    getValues,
    watch,
    formState: { isSubmitting, isDirty },
  } = useForm<Recipe>({
    defaultValues: editor.payload
      ? { sections: [], ...recipeSchema.parse(editor.payload) }
      : {
          name: "",
          categories: [],
          portions: 2,
          calories: null,
          sections: [],
          ingredients: [],
          steps: [{ id: crypto.randomUUID(), instruction: "", position: 0 }],
        },
  });
  const edited = converting || isDirty || Object.values(queries).some(Boolean);
  useDirty(report, edited || !!target);
  const lines = useFieldArray({ control, name: "ingredients", keyName: "key" });
  const steps = useFieldArray({ control, name: "steps", keyName: "key" });
  const sections = useFieldArray({ control, name: "sections", keyName: "key" });
  const titles = watch("sections");
  const isSide = watch("isSide");
  const linked = watch("sideIds") ?? [];
  const matches = (name: string) =>
    [...aliases].find(([a]) => normalizeName(a) === normalizeName(name))?.[1];
  async function applyImport(data: ImportedRecipe) {
    if (!target) return;
    const { sides: requested, ...base } = data;
    const sideIds = (requested ?? []).map((name) => {
      const options = sides.filter(
        (s) => normalizeName(s.name) === normalizeName(name),
      );
      if (options.length !== 1)
        throw new Error("Acompañamiento inexistente o ambiguo · " + name);
      return options[0]!.id;
    });
    if (new Set(sideIds).size !== sideIds.length)
      throw new Error("Acompañamiento repetido.");
    const ids = new Map(
      [...names].map(([id, name]) => [normalizeName(name), id]),
    );
    const ingredients: Recipe["ingredients"] = [];
    const instructions: Recipe["steps"] = [];
    const groups: NonNullable<Recipe["sections"]> = [];
    async function appendGroup(
      group: Pick<ImportedRecipe, "ingredients" | "steps">,
      sectionId: string,
    ) {
      const ref = sectionId ? { sectionId } : {};
      for (const { name, ...line } of group.ingredients) {
        const key = normalizeName(name);
        let ingredientId = ids.get(key) ?? matches(name);
        if (!ingredientId) {
          const ctx = db.create("ingredient");
          try {
            await save(db, ctx, ingredient(name));
          } catch (e) {
            throw new Error(explain(e));
          }
          ingredientId = ctx.aggregateId;
          ids.set(key, ingredientId);
        }
        ingredients.push({
          ...line,
          ...ref,
          ingredientId,
          id: crypto.randomUUID(),
          position: ingredients.length,
        });
      }
      for (const instruction of group.steps)
        instructions.push({
          ...ref,
          instruction,
          id: crypto.randomUUID(),
          position: instructions.length,
        });
    }
    await appendGroup(data, target.sectionId);
    for (const section of data.sections) {
      const id = crypto.randomUUID();
      groups.push({ id, name: section.name, position: groups.length });
      await appendGroup(section, id);
    }
    if (target.kind === "json") {
      reset(
        {
          ...base,
          ...(sideIds.length ? { sideIds } : {}),
          sections: groups,
          ingredients,
          steps: instructions,
        },
        { keepDefaultValues: true },
      );
    } else {
      if (ingredients.length) lines.append(ingredients, { shouldFocus: false });
      if (instructions.length) {
        const current = getValues("steps");
        const last = current.at(-1);
        if (
          last &&
          !last.instruction.trim() &&
          (last.sectionId ?? "") === target.sectionId
        )
          steps.replace([...current.slice(0, -1), ...instructions]);
        else steps.append(instructions, { shouldFocus: false });
      }
    }
    setError("");
  }
  function add(ingredientId: string, sectionId: string) {
    lines.append({
      ...(sectionId ? { sectionId } : {}),
      ingredientId,
      id: crypto.randomUUID(),
      quantity: "",
      unit: "g",
      position: lines.fields.length,
      note: null,
    });
    setQueries((q) => ({ ...q, [sectionId]: "" }));
    setError("");
  }
  async function create(search: string, sectionId: string) {
    if (
      (looksLikeHeading(search) ||
        sectionMatch(search, titles?.map((s) => s.name) ?? [])) &&
      !confirm(
        "¿Crear «" +
          search.trim() +
          "» como ingrediente del catálogo aunque parezca una sección?",
      )
    )
      return;
    const ctx = db.create("ingredient");
    try {
      await save(db, ctx, ingredient(search));
      add(ctx.aggregateId, sectionId);
    } catch (e) {
      setError(explain(e));
    }
  }
  const submit = handleSubmit(async (data) => {
    const { pendingReview, sections: groups, sideIds, ...fields } = data;
    const order = new Map(groups?.map((g, index) => [g.id, index]));
    const compare = (a: { sectionId?: string }, b: { sectionId?: string }) =>
      (order.get(a.sectionId ?? "") ?? -1) -
      (order.get(b.sectionId ?? "") ?? -1);
    const parsed = recipeSchema.safeParse({
      ...fields,
      ...(fields.isSide && !editor.payload ? { categories: [] } : {}),
      ...(sideIds?.length ? { sideIds } : {}),
      ...(groups?.length
        ? { sections: groups.map((g, position) => ({ ...g, position })) }
        : {}),
      ...(pendingReview?.trim() ? { pendingReview: pendingReview.trim() } : {}),
      ingredients: data.ingredients.sort(compare).map((i, position) => ({
        ...i,
        position,
        note: i.note?.trim() || null,
        quantity:
          i.unit === "taste" || i.unit === "pending"
            ? null
            : i.quantity?.trim(),
      })),
      steps: data.steps
        .sort(compare)
        .filter((s) => s.instruction.trim())
        .map((s, position) => ({ ...s, position })),
    });
    if (!parsed.success) {
      const [field, index] = parsed.error.issues[0]!.path;
      const message = {
        name: "Escribe un nombre de hasta 120 caracteres.",
        sections: "Escribe un nombre para cada sección.",
        categories: "Selecciona al menos una categoría.",
        portions: "Usa porciones enteras positivas.",
        calories: "Usa calorías enteras desde cero o deja el campo vacío.",
        ingredients:
          typeof index === "number"
            ? "Revisa el ingrediente " +
              (index + 1) +
              ". Usa una cantidad positiva como 0,5 o 1/2, o selecciona Al gusto."
            : "Añade al menos un ingrediente.",
        steps:
          typeof index === "number"
            ? "Completa el paso " + (index + 1) + "."
            : "Añade al menos un paso.",
      };
      setError(message[field as keyof typeof message] ?? "Revisa los campos.");
      return;
    }
    try {
      if (converting) {
        const selected = (parsed.data.sections ?? []).filter(
          (section) => conversions[section.id],
        );
        if (selected.length > 19) {
          setError("Convierte hasta 19 secciones por guardado.");
          return;
        }
        let main = parsed.data;
        let remaining = main.calories;
        const additions: { ctx: EditContext; side: Recipe }[] = [];
        for (const section of selected) {
          const { kcal, subtract } = conversions[section.id]!;
          const value = kcal === "" ? null : Number(kcal);
          if (subtract && value !== null && remaining !== null) {
            remaining -= value;
            if (remaining < 0) {
              setError(
                "Las kcal que elegiste restar superan el total del plato.",
              );
              return;
            }
          }
          const ctx = db.create("recipe");
          const result = extractSide(
            main,
            section.id,
            ctx.aggregateId,
            value,
            subtract,
          );
          main = result.main;
          additions.push({ ctx, side: result.side });
        }
        await db.transaction("rw", db.tables, async () => {
          const conversionId = crypto.randomUUID();
          const operations = [];
          for (const { ctx, side } of additions)
            operations.push(await save(db, ctx, side, conversionId));
          operations.push(await save(db, editor.context, main, conversionId));
          if (
            new TextEncoder().encode(JSON.stringify(operations)).length > 63800
          )
            throw new Error("conversion-size");
        });
      } else await save(db, editor.context, parsed.data);
      done();
    } catch (e) {
      setError(explain(e));
    }
  });
  function removeSection(index: number, discard: boolean) {
    const id = sections.fields[index]!.id;
    updateConversion(id);
    for (const field of ["ingredients", "steps"] as const) {
      const rows = getValues(field);
      const indexes = rows.flatMap((r, i) => (r.sectionId === id ? [i] : []));
      const array = field === "ingredients" ? lines : steps;
      if (discard) array.remove(indexes);
      else for (const i of indexes) transfer(field, i, "");
    }
    sections.remove(index);
    setRemoving("");
    setQueries((q) => ({ ...q, [id]: "" }));
  }
  function transfer(
    field: "ingredients" | "steps",
    index: number,
    target: string,
  ) {
    const destination = target ? { sectionId: target } : {};
    if (field === "ingredients") {
      const row = { ...getValues(`ingredients.${index}`) };
      delete row.sectionId;
      lines.update(index, { ...row, ...destination });
    } else {
      const row = { ...getValues(`steps.${index}`) };
      delete row.sectionId;
      steps.update(index, { ...row, ...destination });
    }
  }
  function content(sectionId: string) {
    const title =
      titles?.find((t) => t.id === sectionId)?.name ||
      (sectionId ? "Nueva sección" : "General");
    const quick = (kind: "ingredients" | "steps") => (
      <button
        type="button"
        className="secondary"
        onClick={() => setTarget({ kind, sectionId, title })}
      >
        {kind === "steps" ? "Pegar pasos" : "Pegar ingredientes"}
      </button>
    );
    const search = queries[sectionId] ?? "";
    const linesRows = lines.fields.flatMap((row, index) =>
      (row.sectionId ?? "") === sectionId ? [{ row, index }] : [],
    );
    const stepsRows = steps.fields.flatMap((row, index) =>
      (row.sectionId ?? "") === sectionId ? [{ row, index }] : [],
    );
    function destination(field: "ingredients" | "steps", index: number) {
      return (
        sections.fields.length > 0 && (
          <label>
            Mover a
            <select
              value={sectionId}
              onChange={(e) => transfer(field, index, e.target.value)}
            >
              <option value="">General</option>
              {sections.fields.map((g, i) => (
                <option key={g.id} value={g.id}>
                  {titles?.[i]?.name || "Sección " + (i + 1)}
                </option>
              ))}
            </select>
          </label>
        )
      );
    }
    return (
      <>
        {!sections.fields.length && <SectionLinks />}
        <div className="columns">
          <section className="book">
            <h3 tabIndex={-1} id={sectionId || "components"}>
              Ingredientes
            </h3>
            {quick("ingredients")}
            {linesRows.map(({ row, index }, local) => {
              const selected =
                watch(`ingredients.${index}.ingredientId`) ?? row.ingredientId;
              const missing = !names.has(selected);
              return (
                <article className="line" key={row.key}>
                  <label>
                    {missing ? "Reemplazar ingrediente" : "Ingrediente"}{" "}
                    {local + 1}
                    <select
                      value={selected}
                      {...register(`ingredients.${index}.ingredientId`)}
                    >
                      {missing && (
                        <option disabled value={selected}>
                          {missingName(
                            { ...row, ingredientId: selected },
                            editor.references,
                          )}
                        </option>
                      )}
                      {[...names].map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      Cantidad
                      <input
                        placeholder="1/2"
                        maxLength={25}
                        disabled={["taste", "pending"].includes(
                          watch(`ingredients.${index}.unit`),
                        )}
                        {...register(`ingredients.${index}.quantity`)}
                      />
                    </label>
                    <label>
                      Unidad
                      <select {...register(`ingredients.${index}.unit`)}>
                        {Object.entries(units).map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label>
                    <span className="sr-only">Nota opcional</span>
                    <input
                      placeholder="Nota opcional"
                      maxLength={300}
                      {...register(`ingredients.${index}.note`)}
                    />
                  </label>
                  {destination("ingredients", index)}
                  <Order
                    index={local}
                    label="ingrediente"
                    count={linesRows.length}
                    move={(a, b) =>
                      lines.swap(linesRows[a]!.index, linesRows[b]!.index)
                    }
                    remove={() => lines.remove(index)}
                  />
                </article>
              );
            })}
            <label>
              Buscar o crear ingrediente
              <input
                type="search"
                maxLength={120}
                placeholder="Ej. Harina"
                value={search}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.preventDefault();
                }}
                onChange={(e) =>
                  setQueries({ ...queries, [sectionId]: e.target.value })
                }
              />
            </label>
            <div className="suggestions">
              {matches(search) && names.has(matches(search)!) && (
                <button
                  type="button"
                  onClick={() => add(matches(search)!, sectionId)}
                >
                  Añadir {names.get(matches(search)!)} (alias)
                </button>
              )}
              {[...names]
                .filter(([, n]) =>
                  normalizeName(n).includes(normalizeName(search)),
                )
                .slice(0, 6)
                .map(([id, n]) => (
                  <button
                    type="button"
                    className="secondary"
                    key={id}
                    onClick={() => add(id, sectionId)}
                  >
                    Añadir {n}
                  </button>
                ))}
              {search.trim() &&
                !matches(search) &&
                ![...names.values()].some(
                  (n) => normalizeName(n) === normalizeName(search),
                ) && (
                  <button
                    type="button"
                    onClick={() => create(search, sectionId)}
                  >
                    Crear y añadir «{search.trim()}»
                  </button>
                )}
            </div>
          </section>
          <section className="book">
            <h3 tabIndex={-1} id={sectionId ? sectionId + "-method" : "method"}>
              Preparación
            </h3>
            {quick("steps")}
            {stepsRows.map(({ row, index }, local) => (
              <article key={row.key}>
                <label>
                  Paso {local + 1}
                  <textarea
                    maxLength={2000}
                    rows={2}
                    {...register(`steps.${index}.instruction`)}
                  />
                </label>
                {destination("steps", index)}
                <Order
                  index={local}
                  label="paso"
                  count={stepsRows.length}
                  move={(a, b) =>
                    steps.swap(stepsRows[a]!.index, stepsRows[b]!.index)
                  }
                  remove={() => steps.remove(index)}
                />
              </article>
            ))}
            <button
              className="secondary"
              type="button"
              onClick={() =>
                steps.append({
                  ...(sectionId ? { sectionId } : {}),
                  id: crypto.randomUUID(),
                  position: steps.fields.length,
                  instruction: "",
                })
              }
            >
              Añadir paso
            </button>
          </section>
        </div>
      </>
    );
  }
  return (
    <>
      {target && (
        <QuickEntry
          aliases={aliases}
          titles={titles?.map((s) => s.name) ?? []}
          target={target}
          names={names}
          close={() => setTarget(undefined)}
          apply={applyImport}
        />
      )}
      <form className="book library composer" onSubmit={submit}>
        <h2 tabIndex={-1}>
          {editor.payload ? "Editar receta" : "Nueva receta"}
        </h2>
        {!editor.payload &&
          (edited ? (
            <small>Para importar JSON abre una receta nueva vacía.</small>
          ) : (
            <button
              type="button"
              className="secondary"
              onClick={() =>
                setTarget({
                  kind: "json",
                  title: "Nueva receta",
                  sectionId: "",
                })
              }
            >
              Importar receta JSON
            </button>
          ))}
        {!editor.payload && !linked.length && !converting && (
          <label>
            Tipo de receta
            <select
              value={isSide ? "side" : "main"}
              onChange={(e) => {
                setError("");
                const values = getValues();
                if (e.target.value === "side") values.isSide = true;
                else delete values.isSide;
                reset(values, { keepDefaultValues: true });
              }}
            >
              <option value="main">Plato principal</option>
              <option value="side">Acompañamiento</option>
            </select>
          </label>
        )}
        <label>
          Nombre de la receta
          <input maxLength={120} {...register("name")} />
        </label>
        {!isSide && (
          <fieldset className="choices">
            <legend>Categorías</legend>
            <div className="flex flex-wrap gap-1">
              {Object.entries(categories).map(([id, label]) => (
                <label key={id} className="flex items-center gap-2 py-2">
                  <input
                    className="m-0 size-5"
                    type="checkbox"
                    value={id}
                    {...register("categories")}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label>
            Porciones base
            <input
              type="number"
              min={1}
              {...register("portions", { valueAsNumber: true })}
            />
          </label>
          <label>
            kcal por persona
            <input
              type="number"
              min={0}
              placeholder="Opcional"
              {...register("calories", {
                setValueAs: (v) => (v === "" || v === null ? null : Number(v)),
              })}
            />
          </label>
        </div>
        <small>
          Sin ingredientes, pasos o cantidades se guarda como borrador y queda
          fuera de los planes. Si falta una medida, elige «Cantidad pendiente».
        </small>
        {isSide ? (
          <small>
            Acompañamiento · Solo se planifica como parte de un plato.
          </small>
        ) : (
          (sides.length > 0 || linked.length > 0) && (
            <fieldset className="book">
              <legend>Acompañamientos</legend>
              <MultiPicker
                kind="acompañamientos"
                items={sides}
                selected={linked}
                change={(ids) =>
                  setValue("sideIds", ids, { shouldDirty: true })
                }
              />
              <small>
                Las kcal del plato principal deben excluir los acompañamientos
                vinculados.
              </small>
            </fieldset>
          )
        )}
        {!!editor.payload?.pendingReview && (
          <label>
            Información por revisar
            <textarea
              rows={4}
              maxLength={2000}
              {...register("pendingReview")}
            />
            Borra esta nota cuando hayas resuelto las dudas.
          </label>
        )}
        {sections.fields.length > 0 && <h3>General</h3>}
        {content("")}
        {sections.fields.map((section, index) => {
          const choice = conversions[section.id];
          return (
            <details open key={section.key} className="recipe-part">
              <summary>{titles?.[index]?.name || "Nueva sección"}</summary>
              <label>
                Nombre de la sección{" "}
                <input
                  maxLength={120}
                  {...register(`sections.${index}.name`)}
                />
              </label>
              {!isSide && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!choice}
                    onChange={(e) =>
                      updateConversion(
                        section.id,
                        e.target.checked
                          ? { kcal: "", subtract: true }
                          : undefined,
                      )
                    }
                  />
                  Convertir en acompañamiento al guardar
                </label>
              )}
              {choice && (
                <>
                  <label>
                    kcal del acompañamiento por persona (opcional)
                    <input
                      type="number"
                      min="0"
                      max="2147483647"
                      value={choice.kcal}
                      onChange={(e) =>
                        updateConversion(section.id, {
                          ...choice,
                          kcal: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={choice.subtract}
                      onChange={(e) =>
                        updateConversion(section.id, {
                          ...choice,
                          subtract: e.target.checked,
                        })
                      }
                    />{" "}
                    Restar estas kcal del total del plato
                  </label>
                  <small>
                    {!choice.subtract
                      ? "Las kcal de este acompañamiento se sumarán al servir el plato."
                      : choice.kcal === ""
                        ? "Sin esta cantidad, las kcal del plato principal quedarán sin determinar."
                        : "Marca esta opción si el total ya incluye este acompañamiento."}
                  </small>
                </>
              )}
              <Order
                label="sección"
                index={index}
                count={sections.fields.length}
                move={sections.move}
                remove={() => setRemoving(section.id)}
              />
              {removing === section.id && (
                <div
                  className="book"
                  role="group"
                  aria-label="Eliminar sección"
                >
                  <p>
                    ¿Qué quieres hacer con los ingredientes y pasos de esta
                    sección?
                  </p>
                  <button
                    type="button"
                    onClick={() => removeSection(index, false)}
                  >
                    Mover a General y quitar sección
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => removeSection(index, true)}
                  >
                    Eliminar sección y contenido
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setRemoving("")}
                  >
                    Cancelar
                  </button>
                </div>
              )}
              {content(section.id)}
            </details>
          );
        })}
        <button
          type="button"
          className="secondary"
          onClick={() =>
            sections.append({
              id: crypto.randomUUID(),
              name: "",
              position: sections.fields.length,
            })
          }
        >
          + Agregar sección
        </button>
        <div className="savebar">
          {error && <p role="alert">{error}</p>}
          <button disabled={isSubmitting}>Guardar receta</button>
          <button type="button" className="secondary" onClick={cancel}>
            Cancelar
          </button>
        </div>
      </form>
    </>
  );
}
