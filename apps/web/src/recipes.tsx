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
  const available = new Map([...names].filter(([id]) => !blocked.has(id)));
  const current = recipes.find((r) => r.id === detail);
  const match = (text: string) =>
    normalizeName(text).includes(normalizeName(query));
  const results = recipes
    .filter(
      (r) =>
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
  const writable = db.account.workspace.role === "OWNER";
  function reset() {
    setError("");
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
        }
      } else setEditor(snapshot);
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
    reset();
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
    <section className="book">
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
      {error && <p role="alert">{error}</p>}
      {current ? (
        <>
          <Detail
            key={current.id + current.time}
            recipe={current}
            names={available}
          />
          {actions(current.id, current.name)}
          <button className="secondary" onClick={() => setDetail("")}>
            Volver al recetario
          </button>
        </>
      ) : (
        <>
          <h2>{catalog ? "Catálogo de ingredientes" : "Mi recetario"}</h2>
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
          <label>
            {catalog ? "Buscar ingrediente" : "Buscar por nombre o ingrediente"}
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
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
                  <article key={id}>
                    <strong>{name}</strong>
                    {blocked.has(id) && (
                      <p>
                        Alta pendiente de corrección. No se puede elegir en
                        recetas.
                      </p>
                    )}
                    {actions(id, name)}
                  </article>
                ))}
            </>
          ) : (
            <>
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
              {!results.length && (
                <p>
                  {recipes.length
                    ? "Prueba otro nombre o categoría."
                    : "Aún no hay recetas. Crea la primera con los ingredientes que tengas a mano."}
                </p>
              )}
              {results.map((r) => (
                <button
                  className="secondary text-left"
                  key={r.id}
                  onClick={() => setDetail(r.id)}
                >
                  <span className="block text-sm font-normal">
                    {r.categories.map((c) => categories[c]).join(" · ")}
                  </span>
                  <span className="text-xl">{r.name}</span>
                  <DraftNotice recipe={r} />
                  <span className="block font-normal">
                    {r.portions} {r.portions === 1 ? "porción" : "porciones"}
                    {r.pending ? " · Pendiente" : ""}
                  </span>
                </button>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
function DraftNotice({ recipe }: { recipe: Recipe }) {
  const missing = missingRecipeInfo(recipe);
  return missing.length ? (
    <span className="block text-sm font-medium">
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
  return (
    <>
      <p>
        {r.categories.map((c) => categories[c]).join(" · ")} ·{" "}
        {r.pending ? "Pendiente de sincronizar" : "Sincronizada"}
      </p>
      <h2>{r.name}</h2>
      <DraftNotice recipe={r} />
      {r.pendingReview && (
        <p className="whitespace-pre-wrap">{r.pendingReview}</p>
      )}
      <p>
        Porciones base · {r.portions}{" "}
        {r.calories !== null && " · " + r.calories + " kcal por persona"}
      </p>
      <label>
        Porciones para servir
        <input
          type="number"
          min="1"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
      </label>
      {!valid && <p role="alert">Usa un número entero positivo.</p>}
      <h3>Ingredientes</h3>
      <ul>
        {r.ingredients.map((i) => (
          <li key={i.id}>
            <strong>
              {names.get(i.ingredientId) ?? missingName(i, r.references)}
            </strong>{" "}
            ·{" "}
            {i.quantity === null
              ? units[i.unit]
              : (valid ? scale(i.quantity, r.portions, +target) : "—") +
                " " +
                units[i.unit]}
            {i.note && " · " + i.note}
          </li>
        ))}
      </ul>
      <h3>Preparación</h3>
      <ol className="list-decimal space-y-3 pl-6">
        {r.steps.map((s) => (
          <li className="whitespace-pre-wrap" key={s.id}>
            {s.instruction}
          </li>
        ))}
      </ol>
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
      <button>Guardar ingrediente</button>
      <button type="button" className="secondary" onClick={cancel}>
        Cancelar
      </button>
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
    <div className="flex gap-1">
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
          {text}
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
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const {
    register,
    control,
    handleSubmit,
    watch,
    formState: { isSubmitting, isDirty },
  } = useForm<Recipe>({
    defaultValues: editor.payload
      ? recipeSchema.parse(editor.payload)
      : {
          name: "",
          categories: [],
          portions: 2,
          calories: null,
          ingredients: [],
          steps: [{ id: crypto.randomUUID(), instruction: "", position: 0 }],
        },
  });
  useDirty(report, isDirty || !!search);
  const lines = useFieldArray({ control, name: "ingredients", keyName: "key" });
  const steps = useFieldArray({ control, name: "steps", keyName: "key" });
  function add(ingredientId: string) {
    lines.append({
      ingredientId,
      id: crypto.randomUUID(),
      quantity: "",
      unit: "g",
      position: lines.fields.length,
      note: null,
    });
    setSearch("");
    setError("");
  }
  async function create() {
    const ctx = db.create("ingredient");
    try {
      await save(db, ctx, ingredient(search));
      add(ctx.aggregateId);
    } catch (e) {
      setError(explain(e));
    }
  }
  const submit = handleSubmit(async (data) => {
    const { pendingReview, ...fields } = data;
    const parsed = recipeSchema.safeParse({
      ...fields,
      ...(pendingReview?.trim() ? { pendingReview: pendingReview.trim() } : {}),
      ingredients: data.ingredients.map((i, position) => ({
        ...i,
        position,
        note: i.note?.trim() || null,
        quantity:
          i.unit === "taste" || i.unit === "pending"
            ? null
            : i.quantity?.trim(),
      })),
      steps: data.steps
        .filter((s) => s.instruction.trim())
        .map((s, position) => ({ ...s, position })),
    });
    if (!parsed.success) {
      const [field, index] = parsed.error.issues[0]!.path;
      const message = {
        name: "Escribe un nombre de hasta 120 caracteres.",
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
  return (
    <form className="book" onSubmit={submit}>
      <h2>{editor.payload ? "Editar receta" : "Nueva receta"}</h2>
      <label>
        Nombre de la receta
        <input maxLength={120} {...register("name")} />
      </label>
      <fieldset>
        <legend>Categorías</legend>
        <div className="flex flex-wrap gap-3">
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
      <p>
        Puedes guardar un borrador sin ingredientes o pasos. Si desconoces una
        cantidad, elige «Cantidad pendiente» en Unidad. Los borradores quedan
        fuera de los planes.
      </p>
      {!!editor.payload?.pendingReview && (
        <label>
          Información por revisar
          <textarea rows={4} maxLength={2000} {...register("pendingReview")} />
          Borra esta nota cuando hayas resuelto las dudas.
        </label>
      )}
      <h3>Ingredientes</h3>
      {lines.fields.map((row, index) => {
        const selected =
          watch(`ingredients.${index}.ingredientId`) ?? row.ingredientId;
        const missing = !names.has(selected);
        return (
          <article key={row.key}>
            <label>
              {missing ? "Reemplazar ingrediente" : "Ingrediente"} {index + 1}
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
              Nota opcional
              <input
                maxLength={300}
                {...register(`ingredients.${index}.note`)}
              />
            </label>
            <Order
              index={index}
              label="ingrediente"
              count={lines.fields.length}
              move={lines.move}
              remove={lines.remove}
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
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {[...names]
        .filter(([, n]) => normalizeName(n).includes(normalizeName(search)))
        .slice(0, 6)
        .map(([id, n]) => (
          <button
            type="button"
            className="secondary"
            key={id}
            onClick={() => add(id)}
          >
            Añadir {n}
          </button>
        ))}
      {search.trim() &&
        ![...names.values()].some(
          (n) => normalizeName(n) === normalizeName(search),
        ) && (
          <button type="button" onClick={create}>
            Crear y añadir «{search.trim()}»
          </button>
        )}
      <h3>Preparación</h3>
      {steps.fields.map((row, index) => (
        <article key={row.key}>
          <label>
            Paso {index + 1}
            <textarea
              maxLength={2000}
              rows={3}
              {...register(`steps.${index}.instruction`)}
            />
          </label>
          <Order
            index={index}
            label="paso"
            count={steps.fields.length}
            move={steps.move}
            remove={steps.remove}
          />
        </article>
      ))}
      <button
        className="secondary"
        type="button"
        onClick={() =>
          steps.append({
            id: crypto.randomUUID(),
            position: steps.fields.length,
            instruction: "",
          })
        }
      >
        Añadir paso
      </button>
      {error && <p role="alert">{error}</p>}
      <button disabled={isSubmitting}>Guardar receta</button>
      <button type="button" className="secondary" onClick={cancel}>
        Cancelar
      </button>
    </form>
  );
}
