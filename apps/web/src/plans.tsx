import { lazy, Suspense, useEffect, useState } from "react";
import { LocalStore, liveQuery, type EditContext } from "@mise/sync";
import {
  alternatives,
  calendar,
  calories,
  canonical,
  categories,
  generate,
  meals,
  planSchema,
  PlanningError,
  plannableRecipeSchema,
  replace,
  rules,
  scale,
  units,
  type Config,
  type Plan,
  type Snapshot,
} from "@mise/validation";
import { allowed } from "./access";
import { explain } from "./recipe-errors";

const Shopping = lazy(() => import("./shopping"));
const uuid = () => crypto.randomUUID();
const dateLabel = (value: string) =>
  new Date(value + "T00:00Z").toLocaleDateString("es", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const interval = (p: Plan) =>
  dateLabel(p.start) + " – " + dateLabel(p.entries.at(-1)!.date);
function defaults(): Config {
  const today = new Date();
  return {
    name: "",
    start: [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-"),
    weeks: 1,
    people: 2,
    meals: [...meals],
    rule: "NO_REPEAT_WEEK",
  };
}
async function read(db: LocalStore) {
  return db.transaction("r", db.remote, db.drafts, db.outbox, async () => {
    const rows = await db.visible();
    const issues = new Set(
      (
        await db.outbox
          .where("state")
          .anyOf(["conflict", "rejected", "incompatible"])
          .toArray()
      ).map((e) => e.op.aggregateId),
    );
    const names = new Map(
      rows
        .filter((r) => r.entity === "ingredient" && !issues.has(r.aggregateId))
        .map((r) => [r.aggregateId, String(r.payload?.name)]),
    );
    const pool: Snapshot[] = [];
    const plans = [];
    for (const row of rows) {
      const id = row.aggregateId;
      if (row.entity === "recipe" && !issues.has(id)) {
        const value = plannableRecipeSchema.safeParse(row.payload);
        if (
          value.success &&
          value.data.ingredients.every((i) => names.has(i.ingredientId))
        )
          pool.push({
            ...value.data,
            recipeId: id,
            version: row.version,
            names: value.data.ingredients.map((i) =>
              names.get(i.ingredientId)!,
            ),
          });
      }
      if (row.entity === "plan") {
        const p = planSchema.parse(row.payload);
        plans.push({
          id,
          p,
          context: (await db.edit(id)).context,
          time: row.updatedAt ?? "",
          status: issues.has(id)
            ? "Revisar sincronización"
            : "draftId" in row
              ? "Pendiente"
              : "Sincronizado",
        });
      }
    }
    return { pool, plans: plans.sort((a, b) => b.time.localeCompare(a.time)) };
  });
}
type Item = Awaited<ReturnType<typeof read>>["plans"][number];
type Editor = { context: EditContext; original?: Plan; values: Config };
function settings({ name, start, weeks, meals, people, rule }: Config) {
  return { name, start, weeks, meals, people, rule };
}
export default function Planner({
  db,
  report,
}: {
  db: LocalStore;
  report: (dirty: boolean) => void;
}) {
  const [{ pool, plans }, view] = useState<Awaited<ReturnType<typeof read>>>({
    pool: [],
    plans: [],
  });
  const [shopping, shop] = useState(false);
  const [selected, select] = useState("");
  const [week, move] = useState(0);
  const [editor, edit] = useState<Editor>();
  const [dirty, mark] = useState(false);
  const [message, tell] = useState("");
  const [busy, setBusy] = useState(false);
  const writable = db.account.workspace.role === "OWNER";
  useEffect(() => {
    const sub = liveQuery(() => read(db)).subscribe({
      next: view,
      error: (e) => tell(explain(e)),
    });
    return () => sub.unsubscribe();
  }, [db]);
  useEffect(() => {
    report(dirty);
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    if (dirty) window.addEventListener("beforeunload", warn);
    return () => {
      report(false);
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, report]);
  const item = plans.find((r) => r.id === selected);
  function open(id: string) {
    shop(false);
    select(id);
    move(0);
    edit(undefined);
    mark(false);
    tell("");
  }
  async function save(
    ctx: EditContext,
    make: () => Plan | null,
    notice = () => "",
  ) {
    setBusy(true);
    try {
      const next = make();
      if (!allowed(db.account)) throw new Error("expired");
      await db.write(
        ctx,
        next ? (ctx.baseVersion ? "update" : "create") : "delete",
        next,
      );
      if (editor || !next) open(next ? ctx.aggregateId : "");
      tell(notice());
    } catch (e) {
      tell(
        e instanceof PlanningError
          ? e.message
          : e instanceof Error && e.message === "too-large"
            ? "El plan supera 1 MB. Reduce la duración o el tamaño de las recetas."
            : explain(e),
      );
    } finally {
      setBusy(false);
    }
  }
  const remove = (r: Item) => {
    if (confirm("¿Eliminar el plan «" + r.p.name + "»?"))
      void save(r.context, () => null);
  };
  const feedback = message && <p role="alert">{message}</p>;
  if (editor) {
    const { values: v, context, original } = editor;
    function patch(change: Partial<Config>) {
      mark(true);
      tell("");
      edit({ ...editor!, values: { ...v, ...change } });
    }
    const config = {
      ...v,
      name: v.name.trim() || "Menú del " + dateLabel(v.start),
    };
    const incompatible =
      original && !planSchema.safeParse({ ...original, rule: v.rule }).success;
    return (
      <section className="book">
        <h2>{original ? "Ajustar plan" : "Nuevo plan"}</h2>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save(context, () =>
              original && !incompatible
                ? { ...original, ...config }
                : generate(config, pool, Math.random, uuid, original),
            );
          }}
        >
          <label>
            Nombre del plan (opcional)
            <input
              maxLength={120}
              value={v.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          {!original && (
            <>
              <label>
                Fecha de inicio
                <input
                  type="date"
                  required
                  min="0001-01-01"
                  max="9999-12-31"
                  value={v.start}
                  onChange={(e) => patch({ start: e.target.value })}
                />
              </label>
              <label>
                Semanas
                <input
                  type="number"
                  required
                  min={1}
                  max={52}
                  value={v.weeks || ""}
                  onChange={(e) => patch({ weeks: Number(e.target.value) })}
                />
              </label>
              <fieldset>
                <legend>Comidas y recetas disponibles</legend>
                {meals.map((m) => (
                  <label key={m} className="flex items-center gap-2 py-2">
                    <input
                      className="w-auto"
                      type="checkbox"
                      checked={v.meals.includes(m)}
                      onChange={(e) =>
                        patch({
                          meals: meals.filter((c) =>
                            c === m ? e.target.checked : v.meals.includes(c),
                          ),
                        })
                      }
                    />
                    {categories[m]} (
                    {pool.filter((s) => s.categories.includes(m)).length})
                  </label>
                ))}
              </fieldset>
              <p>
                {v.weeks * 7} días · {v.weeks * 7 * v.meals.length} platos
              </p>
            </>
          )}
          <label>
            Personas
            <input
              type="number"
              required
              min={1}
              max={2147483647}
              value={v.people || ""}
              onChange={(e) => patch({ people: Number(e.target.value) })}
            />
          </label>
          <label>
            Repetición
            <select
              value={v.rule}
              onChange={(e) =>
                patch({ rule: e.target.value as Config["rule"] })
              }
            >
              {Object.entries(rules).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {incompatible && (
            <p>
              Hay recetas repetidas. Para aplicar esta regla se regenerarán los
              platos sin bloqueo.
            </p>
          )}
          {feedback}
          <button disabled={busy}>
            {original
              ? incompatible
                ? "Regenerar y aplicar regla"
                : "Guardar ajustes"
              : "Generar plan"}
          </button>
          <button
            className="secondary"
            type="button"
            onClick={() => {
              if (!dirty || confirm("¿Descartar los cambios sin guardar?"))
                open(selected);
            }}
          >
            Cancelar
          </button>
        </form>
      </section>
    );
  }
  if (!item)
    return (
      <section className="book">
        <h2>Mis planes</h2>
        {writable && (
          <button
            onClick={() => {
              tell("");
              edit({ context: db.create("plan"), values: defaults() });
            }}
          >
            Nuevo plan
          </button>
        )}
        {feedback}
        {!plans.length && (
          <p>
            Aún no tienes planes. Crea recetas y organiza tu primera semana.
          </p>
        )}
        {plans.map((r) => (
          <article key={r.id}>
            <button onClick={() => open(r.id)}>{r.p.name}</button>
            <p>{interval(r.p)}</p>
            <p>
              {r.p.people} personas · Semanas: {r.p.weeks} · {r.status}
            </p>
            <small>
              Actualizado el {new Date(r.time).toLocaleString("es")}
            </small>
            {writable && (
              <button className="secondary" onClick={() => remove(r)}>
                Eliminar plan
              </button>
            )}
          </article>
        ))}
      </section>
    );
  const { p, context } = item;
  if (shopping)
    return (
      <section className="book planner">
        <button
          className="secondary"
          onClick={() => {
            if (!dirty || confirm("¿Descartar los cambios sin guardar?"))
              shop(false);
          }}
        >
          Volver al plan
        </button>
        <h2>{p.name}</h2>
        <Suspense fallback="Preparando lista…">
          <Shopping report={mark} db={db} p={p} id={selected} />
        </Suspense>
      </section>
    );
  const count = p.meals.length,
    offset = week * 7 * count;
  const source = (i: number) => p.snapshots[p.entries[i]!.snapshot]!;
  const total = (from: number, n: number) =>
    calories(
      p.entries
        .slice(from, from + n)
        .map((e) => p.snapshots[e.snapshot]!.calories),
    );
  function regenerate(from: number, n: number) {
    let notice = "";
    void save(
      context,
      () => {
        const next = generate(
          settings(p),
          pool,
          Math.random,
          uuid,
          p,
          (i) => i >= from && i < from + n,
        );
        if (
          next.entries.every(
            (e, i) =>
              next.snapshots[e.snapshot]!.recipeId === source(i).recipeId,
          )
        ) {
          if (canonical(next) === canonical(p))
            throw new PlanningError(
              "No se encontraron platos distintos. Se conserva el plan.",
            );
          notice =
            "Se actualizaron las fichas sin cambiar las recetas seleccionadas.";
        }
        return next;
      },
      () => notice,
    );
  }
  return (
    <section className="book planner">
      <button className="secondary" onClick={() => open("")}>
        Mis planes
      </button>
      <h2>{p.name}</h2>
      <button onClick={() => shop(true)}>Lista de compras y PDF</button>
      <p>
        {interval(p)} · {item.status}
      </p>
      <p>
        {p.people} personas · {rules[p.rule]}
      </p>
      {writable && (
        <div className="flex gap-2">
          <button
            onClick={() => {
              tell("");
              edit({ context, original: p, values: settings(p) });
            }}
          >
            Ajustar plan
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => regenerate(0, p.entries.length)}
          >
            Regenerar plan
          </button>
        </div>
      )}
      <div className="flex items-center gap-3">
        <button
          className="secondary"
          disabled={!week}
          onClick={() => move(week - 1)}
        >
          Anterior
        </button>
        <strong className="shrink-0">
          Semana {week + 1} de {p.weeks}
        </strong>
        <button
          className="secondary"
          disabled={week + 1 >= p.weeks}
          onClick={() => move(week + 1)}
        >
          Siguiente
        </button>
      </div>
      <p>
        {dateLabel(p.entries[offset]!.date)} –{" "}
        {dateLabel(p.entries[offset + 7 * count - 1]!.date)} ·{" "}
        {total(offset, 7 * count)}
      </p>
      {writable && (
        <button disabled={busy} onClick={() => regenerate(offset, 7 * count)}>
          Regenerar semana
        </button>
      )}
      {message && (
        <div className="sticky top-2 z-10 rounded-xl bg-white p-2 dark:bg-stone-900">
          {feedback}
          <button className="secondary" onClick={() => tell("")}>
            Cerrar aviso
          </button>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 7 }, (_, d) => {
          const first = offset + d * count;
          return (
            <article className="content-start" key={first}>
              <h3>{dateLabel(calendar(p.start, 7 * week + d))}</h3>
              <small>{total(first, count)}</small>
              {p.entries.slice(first, first + count).map((e, j) => {
                const i = first + j,
                  s = source(i);
                const options = alternatives(p, i, pool);
                return (
                  <div
                    className="grid min-w-0 gap-2 border-t border-stone-400 pt-3"
                    key={e.id}
                  >
                    <strong>
                      {categories[e.meal]} · {e.locked ? "Bloqueado" : "Libre"}
                    </strong>
                    <details>
                      <summary className="cursor-pointer font-semibold underline">
                        {s.name}
                      </summary>
                      <p>
                        {s.categories.map((c) => categories[c]).join(" · ")} ·
                        Base para {s.portions}
                      </p>
                      <ul className="my-3">
                        {s.ingredients.map((line, k) => (
                          <li key={line.id}>
                            {s.names[k]} ·{" "}
                            {scale(line.quantity, s.portions, p.people)}{" "}
                            {line.quantity && units[line.unit]} {line.note}
                          </li>
                        ))}
                      </ul>
                      <ol className="list-inside list-decimal">
                        {s.steps.map((step) => (
                          <li key={step.id}>{step.instruction}</li>
                        ))}
                      </ol>
                    </details>
                    <small>{calories([s.calories])}</small>
                    {writable && (
                      <>
                        <div className="flex gap-2">
                          <button
                            className="secondary"
                            disabled={busy}
                            onClick={() =>
                              save(context, () => ({
                                ...p,
                                entries: p.entries.map((row) =>
                                  row === e ? { ...e, locked: !e.locked } : row,
                                ),
                              }))
                            }
                          >
                            {e.locked ? "Desbloquear" : "Bloquear"}
                          </button>
                          {!e.locked && (
                            <button
                              className="secondary"
                              disabled={busy}
                              onClick={() =>
                                save(context, () =>
                                  replace(p, i, pool, Math.random),
                                )
                              }
                            >
                              Al azar
                            </button>
                          )}
                        </div>
                        {!e.locked && (
                          <select
                            disabled={busy}
                            aria-label={
                              "Sustituir " +
                              s.name +
                              " " +
                              e.date +
                              " " +
                              categories[e.meal]
                            }
                            value=""
                            onChange={(ev) => {
                              const id = ev.target.value;
                              void save(context, () =>
                                replace(
                                  p,
                                  i,
                                  options.filter((r) => r.recipeId === id),
                                  Math.random,
                                ),
                              );
                            }}
                          >
                            <option value="" disabled>
                              {options.length
                                ? "Sustituir por…"
                                : "Sin alternativas compatibles"}
                            </option>
                            {options.map((r) => (
                              <option key={r.recipeId} value={r.recipeId}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
              {writable && (
                <button
                  disabled={busy}
                  onClick={() => regenerate(first, count)}
                >
                  Regenerar día
                </button>
              )}
            </article>
          );
        })}
      </div>
      {writable && (
        <button className="secondary" onClick={() => remove(item)}>
          Eliminar plan
        </button>
      )}
    </section>
  );
}
