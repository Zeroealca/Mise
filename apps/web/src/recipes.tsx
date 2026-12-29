import { QuickEntry, type Target } from "./quick-entry";
import type { ImportedRecipe } from "@mise/validation";
import { recipeGroups } from "@mise/validation";
import { Icon } from "./shell";
import { useEffect, useState } from "react";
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
import { allowed } from "./access";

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
async function save(db: LocalStore, ctx: EditContext, value: Payload | null) {
  if (!allowed(db.account)) throw new Error("expired");
  await db.write(
    ctx,
    value ? (ctx.baseVersion ? "update" : "create") : "delete",
    value,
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
  const names: Catalog = new Map();
  const recipes = rows.flatMap((row) => {
    if (row.entity === "ingredient") {
      const result = ingredientSchema.safeParse(row.payload);
      if (result.success) names.set(row.aggregateId, result.data.name);
    }
    if (row.entity !== "recipe") return [];
    const result = recipeSchema.safeParse(row.payload);
    if (!result.success) return [];
    return [
      {
        ...result.data,
        references: "references" in row ? row.references : undefined,
        id: row.aggregateId,
        time: row.updatedAt ?? "",
        pending: "draftId" in row,
      },
    ];
  });
  const uses = new Map<string, Set<string>>();
  if (catalog)
    for (const r of recipes)
      for (const { ingredientId } of r.ingredients) {
        const linked = uses.get(ingredientId) ?? new Set<string>();
        linked.add(r.name);
        uses.set(ingredientId, linked);
      }
  const available = new Map([...names].filter(([id]) => !blocked.has(id)));
  const current = recipes.find((r) => r.id === detail);
  const match = (text: string) =>
    normalizeName(text).includes(normalizeName(query));
  const results = recipes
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
      <RecipeForm {...{ db, editor, names: available, done, cancel, report }} />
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
                ? [...names.values()].filter(match).length + " ingredientes"
                : results.length + " de " + recipes.length + " recetas"}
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
            {(query || filter || draftsOnly) && (
              <button className="secondary" onClick={reset}>
                Limpiar filtros
              </button>
            )}
          </div>
          <div className="collection">
            {catalog ? (
              <>
                {!names.size && (
                  <p>Crea tu primer ingrediente aquí o desde una receta.</p>
                )}
                {names.size > 0 && ![...names.values()].some(match) && (
                  <p>No hay coincidencias.</p>
                )}
                {[...names]
                  .filter(([, name]) => match(name))
                  .sort((a, b) => a[1].localeCompare(b[1], "es"))
                  .map(([id, name]) => (
                    <article className="catalog-row" key={id}>
                      <div>
                        <strong>{name}</strong>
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
                    {recipes.length
                      ? "Prueba otro nombre o categoría."
                      : "Aún no hay recetas. Crea la primera con los ingredientes que tengas a mano."}
                  </p>
                )}
                {results.map((r) => (
                  <button
                    className="tile text-left"
                    key={r.id}
                    onClick={() => {
                      notify("");
                      setDetail(r.id);
                    }}
                  >
                    <span className="eyebrow">
                      <Icon name={r.categories[0]!} />
                      {r.categories.map((c) => categories[c]).join(" · ")}
                    </span>
                    <span className="dish-title">{r.name}</span>
                    <DraftNotice recipe={r} />
                    <span className="block font-normal">
                      {r.portions} {r.portions === 1 ? "porción" : "porciones"}
                      {r.pending ? " · Pendiente" : ""}
                    </span>
                  </button>
                ))}
              </>
            )}
          </div>
        </>
      )}
    </section>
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
        {r.categories.map((c) => categories[c]).join(" · ")} ·{" "}
        {r.pending ? "Pendiente de sincronizar" : "Sincronizada"}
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
          await save(db, editor.context, ingredient(name));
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
  editor,
  names,
  report,
  done,
  cancel,
}: Props & { names: Catalog }) {
  const [target, setTarget] = useState<Target>();
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState("");
  const [error, setError] = useState("");
  const {
    register,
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
  const edited = isDirty || Object.values(queries).some(Boolean);
  useDirty(report, edited || !!target);
  const lines = useFieldArray({ control, name: "ingredients", keyName: "key" });
  const steps = useFieldArray({ control, name: "steps", keyName: "key" });
  const sections = useFieldArray({ control, name: "sections", keyName: "key" });
  const titles = watch("sections");
  async function applyImport(data: ImportedRecipe) {
    if (!target) return;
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
        let ingredientId = ids.get(key);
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
        { ...data, sections: groups, ingredients, steps: instructions },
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
    const ctx = db.create("ingredient");
    try {
      await save(db, ctx, ingredient(search));
      add(ctx.aggregateId, sectionId);
    } catch (e) {
      setError(explain(e));
    }
  }
  const submit = handleSubmit(async (data) => {
    const { pendingReview, sections: groups, ...fields } = data;
    const order = new Map(groups?.map((g, index) => [g.id, index]));
    const compare = (a: { sectionId?: string }, b: { sectionId?: string }) =>
      (order.get(a.sectionId ?? "") ?? -1) -
      (order.get(b.sectionId ?? "") ?? -1);
    const parsed = recipeSchema.safeParse({
      ...fields,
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
      await save(db, editor.context, parsed.data);
      done();
    } catch (e) {
      setError(explain(e));
    }
  });
  function removeSection(index: number, discard: boolean) {
    const id = sections.fields[index]!.id;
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
        <label>
          Nombre de la receta
          <input maxLength={120} {...register("name")} />
        </label>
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
        {sections.fields.map((section, index) => (
          <details open key={section.key} className="recipe-part">
            <summary>{titles?.[index]?.name || "Nueva sección"}</summary>
            <label>
              Nombre de la sección{" "}
              <input maxLength={120} {...register(`sections.${index}.name`)} />
            </label>
            <Order
              label="sección"
              index={index}
              count={sections.fields.length}
              move={sections.move}
              remove={() => setRemoving(section.id)}
            />
            {removing === section.id && (
              <div className="book" role="group" aria-label="Eliminar sección">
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
        ))}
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
