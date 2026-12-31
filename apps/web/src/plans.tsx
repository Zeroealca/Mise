import { recipeGroups } from "@mise/validation";
import { Icon, type Visit } from "./shell";
import { project, Prepare } from "./pantry";
import type { RangeChoice } from "./shopping";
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
  recipeSchema,
  withSides,
  catalogLinks,
  ingredientSchema,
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
    // Conflicting local alias graphs cannot be used to generate new plans.
    let roots: Map<string, string>;
    try {
      roots = catalogLinks(
        rows
          .filter((r) => r.entity === "ingredient")
          .map((r) => ({
            id: r.aggregateId,
            data: ingredientSchema.parse(r.payload),
          })),
      );
    } catch {
      roots = new Map();
      names.clear();
    }
    const recipes = new Map(
      rows
        .filter((r) => r.entity === "recipe" && !issues.has(r.aggregateId))
        .map((r) => [r.aggregateId, recipeSchema.parse(r.payload)]),
    );
    const pool: Snapshot[] = [];
    const plans = [];
    for (const row of rows) {
      const id = row.aggregateId;
      if (row.entity === "recipe" && !issues.has(id)) {
        const source = recipes.get(id)!;
        if (source.isSide) continue;
        const resolved = withSides(source, recipes);
        const value = plannableRecipeSchema.safeParse({
          ...resolved,
          ingredients: resolved.ingredients.map((i) => ({
            ...i,
            ingredientId: roots.get(i.ingredientId) ?? i.ingredientId,
          })),
        });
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
    return {
      stock: project(rows),
      pool,
      plans: plans.sort((a, b) => b.time.localeCompare(a.time)),
    };
  });
}
type Item = Awaited<ReturnType<typeof read>>["plans"][number];
type Editor = { context: EditContext; original?: Plan; values: Config };
function settings({ name, start, weeks, meals, people, rule }: Config) {
  return { name, start, weeks, meals, people, rule };
}
export default function Planner({
  db,
  visit,
  go,
  preferred,
  prefer,
  lastList,
  rememberList,
  ranges,
  report,
}: {
  visit: Visit;
  go: (v: Visit) => void;
  preferred: string;
  prefer: (id: string) => void;
  lastList: string;
  rememberList: (id: string) => void;
  ranges: Map<string, RangeChoice>;
  db: LocalStore;
  report: (dirty: boolean) => void;
}) {
  const [{ stock, pool, plans }, view] = useState<
    Awaited<ReturnType<typeof read>>
  >({
    stock: null,
    pool: [],
    plans: [],
  });
  const today = useToday();
  const [loaded, ready] = useState(false);
  const shopping = visit.page === "Compras";
  const [selected, select] = useState(visit.id ?? "");
  const [historyQuery, search] = useState("");
  const [success, announce] = useState("");
  const [changed, highlight] = useState<number[]>([]);
  const [week, move] = useState(0);
  const [editor, edit] = useState<Editor | undefined>(() =>
    visit.create
      ? { context: db.create("plan"), values: defaults() }
      : undefined,
  );
  useEffect(() => {
    if (visit.page !== "Planes" || !loaded) return;
    const heading = document.querySelector<HTMLElement>(".content .book h2");
    heading?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    document.querySelector(".shell")?.scrollTo(0, 0);
  }, [selected, editor?.context.aggregateId, visit.page, loaded]);
  const [dirty, mark] = useState(false);
  const [message, tell] = useState("");
  const [busy, setBusy] = useState(false);
  const writable = allowed(db.account);
  useEffect(() => {
    const sub = liveQuery(() => read(db)).subscribe({
      next: (data) => {
        view(data);
        ready(true);
      },
      error: (e) => tell(explain(e)),
    });
    return () => sub.unsubscribe();
  }, [db]);
  useEffect(() => {
    report(dirty);
    return () => report(false);
  }, [dirty, report]);
  const item = plans.find((r) => r.id === selected);
  const current = plans.filter(({ p }) =>
    p.entries.some((e) => e.date === today),
  );
  const active =
    current.length === 1 ? current[0] : current.find((r) => r.id === preferred);
  // Keep an open interval stable across midnight and live updates.
  const choice = selected
    ? item
    : (plans.find((r) => r.id === lastList) ??
      active ??
      (plans.length === 1 ? plans[0] : undefined));
  useEffect(() => {
    if (shopping && choice) {
      select(choice.id);
      rememberList(choice.id);
    }
  }, [shopping, choice, rememberList]);
  function open(id: string) {
    select(id);
    if (id !== selected) move(0);
    highlight([]);
    announce("");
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
    announce("");
    tell("");
    try {
      const next = make();
      if (!allowed(db.account)) throw new Error("expired");
      await db.write(
        ctx,
        next ? (ctx.baseVersion ? "update" : "create") : "delete",
        next,
      );
      if (editor || !next) open(next ? ctx.aggregateId : "");
      const changes =
        next && item && !editor
          ? next.entries.flatMap((e, i) =>
              next.snapshots[e.snapshot]!.recipeId !==
              item.p.snapshots[item.p.entries[i]!.snapshot]!.recipeId
                ? [i]
                : [],
            )
          : [];
      highlight(changes);
      announce(
        notice() ||
          (changes.length ? "Platos cambiados: " + changes.length + "." : ""),
      );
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
        <h2 tabIndex={-1}>{original ? "Ajustar plan" : "Nuevo plan"}</h2>
        <form
          className="config surface"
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
            </>
          )}{" "}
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
          {!original && (
            <>
              {" "}
              <fieldset className="choices">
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
          {original && (
            <small>
              {interval(original)} ·{" "}
              {original.meals.map((m) => categories[m]).join(" · ")}
            </small>
          )}
          {feedback}
          <div className="actions">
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
          </div>
        </form>
      </section>
    );
  }
  if (!loaded) return <p role="status">{message || "Preparando tu cocina…"}</p>;
  const createButton = writable && (
    <button onClick={() => go({ page: "Planes", create: true })}>
      Crear un plan
    </button>
  );
  if (visit.page === "Hoy") {
    const future = plans
      .filter((r) => r.p.start > today)
      .sort((a, b) => a.p.start.localeCompare(b.p.start))[0];
    return (
      <section className="today">
        <p className="eyebrow">
          {new Date(today + "T12:00").toLocaleDateString("es", {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </p>
        <h2>¿Qué comemos hoy?</h2>
        {current.length > 1 && (
          <label>
            Menú de hoy
            <select
              value={active?.id ?? ""}
              onChange={(e) => {
                prefer(e.target.value);
                rememberList(e.target.value);
              }}
            >
              <option value="">Elige un plan</option>
              {current.map(({ p, id }, i) => (
                <option key={id} value={id}>
                  {i + 1}. {p.name} · {p.people} pers. · {interval(p)}
                </option>
              ))}
            </select>
          </label>
        )}
        {active ? (
          <Today db={db} stock={stock} item={active} today={today} go={go} />
        ) : !current.length ? (
          <article className="empty">
            <Icon name="bowl" />
            <h3>Todavía no tienes un menú para hoy</h3>
            {future && (
              <p>
                Próximo plan · {future.p.name}, desde el{" "}
                {dateLabel(future.p.start)}
              </p>
            )}
            <p>
              {pool.length
                ? "Elige tus comidas y comprueba cuántas recetas necesitas al crear el plan."
                : "Para empezar, completa una receta con ingredientes, cantidades y preparación."}
            </p>
            <div className="actions">
              {createButton}
              <button
                className="secondary"
                onClick={() => go({ page: "Recetas" })}
              >
                Ver mis recetas
              </button>
              {!!plans.length && (
                <button
                  className="secondary"
                  onClick={() => go({ page: "Planes" })}
                >
                  Mis planes
                </button>
              )}
            </div>
          </article>
        ) : (
          <p>Hay varios planes para hoy. Elige cuál quieres consultar.</p>
        )}
      </section>
    );
  }
  if (shopping) {
    return (
      <section className="book planner">
        <div className="basket-heading">
          <h2>Compras</h2>
          {choice && (
            <button
              className="secondary"
              onClick={() => go({ page: "Planes", id: choice.id })}
            >
              Volver al plan
            </button>
          )}
        </div>
        {selected && !item && (
          <p role="alert">Este plan ya no está disponible.</p>
        )}
        {!plans.length ? (
          <>
            <p>Crea un plan para preparar tu lista.</p>
            {createButton}
          </>
        ) : (
          <label>
            Plan de compras
            <select
              value={choice?.id ?? ""}
              onChange={(e) => {
                if (!dirty || confirm("¿Descartar los cambios sin guardar?"))
                  select(e.target.value);
              }}
            >
              <option value="" disabled>
                Elige un plan
              </option>
              {plans.map(({ p, id }, i) => (
                <option key={id} value={id}>
                  {i + 1}. {p.name} · {interval(p)}
                </option>
              ))}
            </select>
          </label>
        )}
        {choice && (
          <>
            <Suspense fallback="Preparando lista…">
              <Shopping
                key={choice.id}
                dirty={dirty}
                ranges={ranges}
                report={mark}
                db={db}
                p={choice.p}
                id={choice.id}
              />
            </Suspense>
          </>
        )}
      </section>
    );
  }
  const matchingPlans = plans.filter(({ p }) =>
    (p.name + " " + interval(p))
      .toLocaleLowerCase("es")
      .includes(historyQuery.trim().toLocaleLowerCase("es")),
  );
  if (!item)
    return (
      <section className="book library">
        <div className="toolbar">
          <h2 tabIndex={-1}>Mis planes</h2>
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
        </div>
        {(plans.length > 1 || historyQuery) && (
          <label>
            Buscar plan
            <input
              type="search"
              value={historyQuery}
              onChange={(e) => search(e.target.value)}
              placeholder="Nombre o fecha"
            />
          </label>
        )}
        {feedback}
        {!plans.length && (
          <p>
            Aún no tienes planes. Crea recetas y organiza tu primera semana.
          </p>
        )}
        <div className="collection history">
          {matchingPlans.map((r) => (
            <article key={r.id}>
              <span className="eyebrow">
                {r.p.start > today
                  ? "Próximo"
                  : r.p.entries.at(-1)!.date < today
                    ? "Finalizado"
                    : "En curso"}
              </span>
              <button
                className="dish-title secondary"
                onClick={() => open(r.id)}
              >
                {r.p.name}
              </button>
              <p>{interval(r.p)}</p>
              <p>
                {r.p.people} personas · Semanas: {r.p.weeks} · {r.status}
              </p>
              <small>
                Actualizado el {new Date(r.time).toLocaleString("es")}
              </small>
              {writable && (
                <button
                  className="secondary remove"
                  aria-description={r.p.name}
                  onClick={() => remove(r)}
                >
                  Eliminar plan
                </button>
              )}
            </article>
          ))}
        </div>
        {!!historyQuery && !matchingPlans.length && (
          <p role="status">No hay planes con ese nombre o fecha.</p>
        )}
      </section>
    );
  const { p, context } = item;
  const count = p.meals.length,
    offset = week * 7 * count;
  const source = (i: number) => p.snapshots[p.entries[i]!.snapshot]!;
  const total = (from: number, n: number) =>
    calories(
      p.entries
        .slice(from, from + n)
        .map((e) => p.snapshots[e.snapshot]!.calories),
    );
  function changeWeek(value: number) {
    move(value);
    document.getElementById("week-start")?.scrollIntoView({ block: "start" });
  }
  function regenerate(from: number, n: number, scope: string) {
    if (
      !confirm(
        "¿Regenerar " + scope + "? Se conservarán los platos bloqueados.",
      )
    )
      return;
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
    <section className="book planner agenda">
      <div className="toolbar">
        <button className="secondary" onClick={() => open("")}>
          Mis planes
        </button>

        <button onClick={() => go({ page: "Compras", id: selected })}>
          Lista de compras y PDF
        </button>
      </div>
      <h2 tabIndex={-1}>{p.name}</h2>
      <small>
        {interval(p)} · {item.status}
        <br />
        {p.people} personas · {rules[p.rule]}
      </small>
      {writable && (
        <div className="plan-tools">
          <button
            className="secondary"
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
            onClick={() => regenerate(0, p.entries.length, "todo el plan")}
          >
            Regenerar plan
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              regenerate(offset, 7 * count, "la semana " + (week + 1))
            }
          >
            Regenerar semana
          </button>
        </div>
      )}
      <div id="week-start">
        <div className="weekbar">
          <button
            className="secondary"
            aria-label="Anterior"
            disabled={!week}
            onClick={() => changeWeek(week - 1)}
          >
            ←
          </button>
          <label className="week-choice">
            <strong>
              Semana {week + 1} de {p.weeks}
            </strong>
            <select
              aria-label="Elegir semana"
              value={week}
              onChange={(e) => changeWeek(Number(e.target.value))}
            >
              {Array.from({ length: p.weeks }, (_, i) => (
                <option value={i} key={i}>
                  Semana {i + 1} · {dateLabel(calendar(p.start, i * 7))}
                </option>
              ))}
            </select>
          </label>
          <button
            className="secondary"
            aria-label="Siguiente"
            disabled={week + 1 >= p.weeks}
            onClick={() => changeWeek(week + 1)}
          >
            →
          </button>
        </div>
        <small>
          {dateLabel(p.entries[offset]!.date)} –{" "}
          {dateLabel(p.entries[offset + 7 * count - 1]!.date)} ·{" "}
          {total(offset, 7 * count)}
        </small>
        {(message || success) && (
          <div className="plan-feedback surface">
            {feedback}
            {success && <span role="status">{success}</span>}
            <button
              className="secondary"
              onClick={() => {
                tell("");
                announce("");
                highlight([]);
              }}
            >
              Cerrar aviso
            </button>
          </div>
        )}
        <div className="days">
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
                    <div className="meal-row" key={e.id}>
                      <strong className="eyebrow">
                        <Icon name={e.meal} />
                        {categories[e.meal]}
                        {e.locked
                          ? " · Bloqueado"
                          : changed.includes(i)
                            ? " · Cambió"
                            : ""}
                      </strong>
                      <Dish s={s} people={p.people} />
                      <Prepare
                        db={db}
                        state={stock}
                        p={p}
                        entry={e}
                        id={context.aggregateId}
                      />
                      {s.calories != null && (
                        <small>{calories([s.calories])}</small>
                      )}
                      {writable && (
                        <>
                          <div className="meal-controls">
                            <button
                              aria-description={[
                                s.name,
                                categories[e.meal],
                                dateLabel(e.date),
                              ].join(" · ")}
                              className="secondary"
                              aria-pressed={e.locked}
                              disabled={busy}
                              onClick={() =>
                                save(context, () => ({
                                  ...p,
                                  entries: p.entries.map((row) =>
                                    row === e
                                      ? { ...e, locked: !e.locked }
                                      : row,
                                  ),
                                }))
                              }
                            >
                              {e.locked ? "Desbloquear" : "Bloquear"}
                            </button>
                            {!e.locked && (
                              <details>
                                <summary
                                  aria-description={
                                    s.name + " · " + dateLabel(e.date)
                                  }
                                >
                                  Cambiar
                                </summary>
                                <button
                                  aria-description={[
                                    s.name,
                                    categories[e.meal],
                                    dateLabel(e.date),
                                  ].join(" · ")}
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
                                        options.filter(
                                          (r) => r.recipeId === id,
                                        ),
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
                              </details>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
                {writable && (
                  <button
                    disabled={busy}
                    className="secondary"
                    aria-description={dateLabel(p.entries[first]!.date)}
                    onClick={() =>
                      regenerate(
                        first,
                        count,
                        dateLabel(p.entries[first]!.date),
                      )
                    }
                  >
                    Regenerar día
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </div>
      {writable && (
        <button className="secondary remove" onClick={() => remove(item)}>
          Eliminar plan
        </button>
      )}
    </section>
  );
}

function Dish({ s, people }: { s: Snapshot; people: number }) {
  return (
    <details>
      <summary className="cursor-pointer font-semibold underline">
        {s.name}
      </summary>
      <p>
        {s.categories.map((c) => categories[c]).join(" · ")} · Base para{" "}
        {s.portions}
      </p>
      {recipeGroups(s).map((group, index) => (
        <div key={index}>
          {group.name && <h4>{group.name}</h4>}{" "}
          <ul className="my-3">
            {group.ingredients.map((line) => (
              <li key={line.id}>
                {s.names[line.position]} ·{" "}
                {scale(line.quantity, s.portions, people)}{" "}
                {line.quantity && units[line.unit]} {line.note}
              </li>
            ))}
          </ul>
          <ol className="list-inside list-decimal">
            {group.steps.map((step) => (
              <li key={step.id}>{step.instruction}</li>
            ))}
          </ol>
        </div>
      ))}{" "}
    </details>
  );
}
function useToday() {
  const [day, set] = useState(() => defaults().start);
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      set(defaults().start);
      const now = new Date();
      timer = window.setTimeout(
        refresh,
        new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() + 1,
        ).getTime() - now.getTime(),
      );
    }
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return day;
}

function Today({
  db,
  stock,
  item: { p, id },
  today,
  go,
}: {
  db: LocalStore;
  stock: ReturnType<typeof project>;
  item: Item;
  today: string;
  go: (v: Visit) => void;
}) {
  return (
    <>
      <p className="context">
        {p.name} · {p.people} {p.people === 1 ? "persona" : "personas"}
      </p>
      <div className="meals">
        {meals.map((meal) => {
          const entry = p.entries.find(
            (e) => e.date === today && e.meal === meal,
          );
          if (!entry) return null;
          const s = p.snapshots[entry.snapshot]!;
          return (
            <article key={entry.id}>
              <h3>
                <Icon name={meal} />
                {categories[meal]}
              </h3>
              <Dish s={s} people={p.people} />
              <Prepare db={db} state={stock} p={p} entry={entry} id={id} />
              <p>
                {p.people} {p.people === 1 ? "porción" : "porciones"}
                {s.calories != null &&
                  " · ≈ " + s.calories + " kcal por persona"}
              </p>
            </article>
          );
        })}
      </div>
      <div className="actions">
        <button onClick={() => go({ page: "Planes", id })}>
          Ver planificación
        </button>
        <button
          className="secondary"
          onClick={() => go({ page: "Compras", id })}
        >
          Lista de compras
        </button>
      </div>
    </>
  );
}
