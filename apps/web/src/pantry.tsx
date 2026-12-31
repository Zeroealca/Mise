import { useEffect, useMemo, useState } from "react";
import { liveQuery, type LocalStore } from "@mise/sync";
import {
  inventory,
  purchaseMeasure,
  units,
  stockUnit,
  scale,
  normalizeName,
  consumption,
  mealKey,
  balance,
  displayAmount,
  type Movement,
  type Inventory,
  type Plan,
  type Purchase,
  type StockLine,
} from "@mise/validation";
import { catalogOf } from "./catalog-links";
import { allowed } from "./access";
import { explain } from "./recipe-errors";

type Rows = Awaited<ReturnType<LocalStore["visible"]>>;
type Catalog = ReturnType<typeof catalogOf>;
export function project(rows: Rows) {
  try {
    return inventory(rows);
  } catch {
    return null;
  }
}
const format = (q: string, u: StockLine["unit"]) => displayAmount(q, units[u]);
async function save(
  db: LocalStore,
  state: Inventory,
  change: Omit<Movement, "order" | "at">,
) {
  if (!allowed(db.account)) throw new Error("expired");
  await db.write(db.create("pantry"), "create", {
    ...change,
    order: state.order,
    at: new Date().toISOString(),
  });
}
function message(e: unknown) {
  if (e instanceof RangeError)
    return "Usa una cantidad positiva, por ejemplo 1/2.";
  if (e instanceof Error) {
    if (e.message === "insufficient")
      return "No hay suficiente cantidad para este ajuste.";
    if (e.message === "later-purchase")
      return "Corrige primero la compra más reciente.";
    if (e.message === "too-large")
      return "Demasiados productos. Confirma en grupos más pequeños.";
    if (e.message === "stale-stock" || e.message === "invalid-data")
      return "Revisa las cantidades y los movimientos recientes antes de confirmar.";
  }
  return explain(e);
}
export default function Pantry({
  db,
  report,
}: {
  db: LocalStore;
  report: (dirty: boolean) => void;
}) {
  const [rows, set] = useState<Rows>();
  const [historyLimit, limitHistory] = useState(80);
  const state = useMemo(() => rows && project(rows), [rows]);
  const [query, search] = useState(""),
    [filter, show] = useState("Todo"),
    [selected, select] = useState(""),
    [measure, choose] = useState("g");
  const [error, warn] = useState(""),
    [dirty, mark] = useState(false),
    [busy, wait] = useState(false);
  useEffect(() => {
    const sub = liveQuery(() => db.visible()).subscribe({
      next: set,
      error: (e) => warn(message(e)),
    });
    return () => sub.unsubscribe();
  }, [db]);
  useEffect(() => {
    report(dirty || busy);
    return () => report(false);
  }, [dirty, busy, report]);
  if (!rows) return <p>{error || "Cargando despensa…"}</p>;

  if (!state)
    return (
      <p role="alert">
        Revisa los conflictos de sincronización antes de ajustar la despensa.
      </p>
    );
  const { names, aliases } = catalogOf(rows);
  const matches = (s: string) =>
    normalizeName(s).includes(normalizeName(query));
  const ids = [...names.keys()]
    .filter(
      (id) =>
        matches(names.get(id)!) ||
        [...aliases].some(([alias, root]) => root === id && matches(alias)),
    )
    .sort((a, b) => names.get(a)!.localeCompare(names.get(b)!, "es"));
  const matchesId = new Set(ids);
  const history = state.history;
  const visibleHistory = [];
  for (const [id, m] of Array.from(history).reverse()) {
    const lines = m.reversal ? history.get(m.reversal)!.lines : m.lines;
    if (
      query &&
      !lines.some((l) => matchesId.has(state.roots.get(l.ingredientId)!))
    )
      continue;
    visibleHistory.push({ id, m, lines });
    if (visibleHistory.length > historyLimit) break;
  }
  const ingredientId = ids.includes(selected) ? selected : (ids[0] ?? "");
  const unit = stockUnit.parse(
    measure === "kg" ? "g" : measure === "l" ? "ml" : measure,
  );
  const current = state.stock.get(state.key(ingredientId, unit));
  const items = [...state.stock.values()]
    .filter(
      (i) =>
        ids.includes(i.ingredientId) &&
        (filter === "Todo" ||
          (filter === "Agotados"
            ? i.quantity === "0"
            : i.minimum && balance(i.minimum, i.quantity) !== "0")),
    )
    .sort((a, b) => ids.indexOf(a.ingredientId) - ids.indexOf(b.ingredientId));
  const writable = allowed(db.account) && !busy;
  return (
    <section className="book pantry">
      <h2>Despensa</h2>
      <label>
        Buscar ingrediente o alias
        <input
          maxLength={120}
          type="search"
          value={query}
          disabled={dirty}
          onChange={(e) => {
            limitHistory(80);
            search(e.target.value);
            select("");
          }}
        />
      </label>
      {normalizeName(query) &&
        ![...names.values(), ...aliases.keys()].some(
          (name) => normalizeName(name) === normalizeName(query),
        ) && (
          <button
            className="secondary"
            disabled={dirty || !writable}
            onClick={async () => {
              const name = query.trim();
              const context = db.create("ingredient");
              wait(true);
              warn("");
              try {
                await db.write(context, "create", {
                  name,
                  normalizedName: normalizeName(name),
                });
                select(context.aggregateId);
              } catch (e) {
                warn(explain(e));
              } finally {
                wait(false);
              }
            }}
          >
            Crear «{query.trim()}» en el catálogo
          </button>
        )}
      <label>
        Existencias
        <select value={filter} onChange={(e) => show(e.target.value)}>
          {["Todo", "Bajo el mínimo", "Agotados"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {ingredientId ? (
        <form
          key={ingredientId + measure}
          data-editing={dirty || undefined}
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fields = new FormData(form);
            const op = String(fields.get("operation"));
            const value = String(fields.get("amount")).trim();
            wait(true);
            warn("");
            try {
              const quantity =
                op === "minimum" && !value
                  ? "0"
                  : scale(value, 1, measure === unit ? 1 : 1000);
              const line: StockLine = {
                ingredientId,
                unit,
                quantity: op === "minimum" ? "0" : quantity,
                out: op === "remove",
                ...(op === "minimum"
                  ? { minimum: value ? quantity : null }
                  : {}),
              };
              await save(db, state, {
                label:
                  op === "minimum"
                    ? "Mínimo"
                    : op === "remove"
                      ? "Salida manual"
                      : "Entrada manual",
                ...(op === "minimum"
                  ? { previousMinimum: current?.revision ?? null }
                  : {}),
                lines: [line],
              });
              form.reset();
              mark(false);
            } catch (err) {
              warn(message(err));
            } finally {
              wait(false);
            }
          }}
        >
          <div className="columns">
            <label>
              Ingrediente
              <select
                value={ingredientId}
                disabled={dirty}
                onChange={(e) => select(e.target.value)}
              >
                {ids.map((id) => (
                  <option key={id} value={id}>
                    {names.get(id)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Unidad
              <select
                value={measure}
                disabled={dirty}
                onChange={(e) => choose(e.target.value)}
              >
                {[...stockUnit.options, "kg", "l"].map((u) => (
                  <option key={u} value={u}>
                    {units[u as keyof typeof units]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <small>
            Disponible · {format(current?.quantity ?? "0", unit)} · Mínimo{" "}
            {current?.minimum ? format(current.minimum, unit) : "sin definir"}
          </small>
          <div className="columns">
            <label>
              Operación
              <select name="operation">
                <option value="add">Añadir</option>
                <option value="remove">Retirar</option>
                <option value="minimum">Fijar mínimo</option>
              </select>
            </label>
            <label>
              Cantidad en {units[measure as keyof typeof units]}
              <input
                name="amount"
                onChange={(e) => mark(!!e.target.value)}
                placeholder="Ej. 1/2"
              />
            </label>
          </div>
          <small>
            Para quitar el mínimo, elige «Fijar mínimo» y deja la cantidad
            vacía.
          </small>
          <button disabled={!writable}>Guardar ajuste</button>
        </form>
      ) : (
        <p>Escribe el nombre para buscar o crear un ingrediente.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <h3>Inventario · {items.length}</h3>
      {items.map((i) => (
        <article key={state.key(i.ingredientId, i.unit)}>
          <strong>
            {names.get(i.ingredientId)} · {format(i.quantity, i.unit)}
          </strong>
          {i.minimum && (
            <small>
              Mínimo {format(i.minimum, i.unit)}{" "}
              {balance(i.minimum, i.quantity) !== "0" && " · Falta reponer"}
            </small>
          )}
          <button
            className="secondary"
            disabled={dirty}
            onClick={() => {
              select(i.ingredientId);
              choose(i.unit);
              document
                .querySelector(".pantry form")
                ?.scrollIntoView({ block: "center" });
            }}
          >
            Ajustar {names.get(i.ingredientId)}
          </button>
        </article>
      ))}
      <h3>Historial de movimientos</h3>
      {visibleHistory.slice(0, historyLimit).map(({ id, m, lines }) => {
        return (
          <article key={id}>
            <strong>
              {m.label}
              {state.reversed.has(id) ? " · Corregido" : ""}
            </strong>
            <small>
              {new Date(m.at).toLocaleString("es")}{" "}
              {m.meal && " · " + m.meal.people + " porciones"}
            </small>
            {lines.map((l, i) => (
              <p key={i}>
                {names.get(state.roots.get(l.ingredientId)!)} ·{" "}
                {l.minimum !== undefined
                  ? "Mínimo " +
                    (l.minimum ? format(l.minimum, l.unit) : "eliminado")
                  : (l.out !== !!m.reversal ? "−" : "+") +
                    format(l.quantity, l.unit)}
              </p>
            ))}
            {!m.reversal &&
              !state.reversed.has(id) &&
              !lines.some((l) => l.minimum !== undefined) && (
                <button
                  className="secondary"
                  disabled={!writable}
                  onClick={async () => {
                    if (
                      !confirm(
                        "¿Registrar el movimiento inverso de todo este registro? Se conservará el original.",
                      )
                    )
                      return;
                    wait(true);
                    warn("");
                    try {
                      await save(db, state, {
                        label: ("Corrección · " + m.label).slice(0, 240).trim(),
                        reversal: id,
                        lines: [],
                      });
                    } catch (err) {
                      warn(message(err));
                      document.querySelector(".pantry")?.scrollIntoView();
                    } finally {
                      wait(false);
                    }
                  }}
                >
                  Corregir movimiento
                </button>
              )}
          </article>
        );
      })}
      {visibleHistory.length > historyLimit && (
        <button
          className="secondary"
          onClick={() => limitHistory((n) => n + 80)}
        >
          Mostrar movimientos anteriores
        </button>
      )}
    </section>
  );
}
export function Prepare({
  db,
  state,
  p,
  id,
  entry,
}: {
  db: LocalStore;
  state: Inventory | null;
  p: Plan;
  id: string;
  entry: Plan["entries"][number];
}) {
  const [open, show] = useState(false),
    [people, set] = useState(String(p.people)),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  if (!state) return <small>Revisa la sincronización de la despensa.</small>;
  if (state.prepared.has(mealKey(id, entry.id)))
    return (
      <strong>
        Preparada ·{" "}
        {
          Array.from(state.history).find(
            ([key, m]) =>
              !state.reversed.has(key) &&
              m.meal?.planId === id &&
              m.meal.entryId === entry.id,
          )?.[1].label
        }
      </strong>
    );
  if (!open)
    return (
      <button
        className="secondary"
        onClick={() => {
          show(true);
          set(String(p.people));
        }}
      >
        Marcar como preparada
      </button>
    );
  const valid =
    Number.isInteger(+people) && +people > 0 && +people <= 2147483647;
  const preview = valid ? consumption(state, p, entry, +people) : [];
  return (
    <div className="grid gap-2" data-editing="true">
      <label>
        Porciones preparadas
        <input
          type="number"
          min="1"
          value={people}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {preview.map(({ need, line, short }, i) => (
        <p key={i}>
          {need.names.join(", ")} ·{" "}
          {line
            ? "Necesario " +
              format(need.quantity!, line.unit) +
              " · Descontar " +
              format(line.quantity, line.unit)
            : "Sin descuento"}
          {short && " · Insuficiente, solo se descuenta lo disponible"}
        </p>
      ))}
      {error && <p role="alert">{error}</p>}
      <button
        disabled={busy || !valid}
        onClick={async () => {
          wait(true);
          try {
            await save(db, state, {
              label: p.snapshots[entry.snapshot]!.name + " · " + entry.date,
              meal: { planId: id, entryId: entry.id, people: +people },
              lines: preview.flatMap((i) => (i.line ? [i.line] : [])),
            });
            show(false);
          } catch (e) {
            warn(message(e));
          } finally {
            wait(false);
          }
        }}
      >
        Confirmar consumo
      </button>
      <button className="secondary" onClick={() => show(false)}>
        Cancelar
      </button>
    </div>
  );
}
export function Receive({
  db,
  state,
  saved,
  catalog,
  onReview,
}: {
  db: LocalStore;
  state: Inventory;
  saved: { data: Purchase; context: { aggregateId: string } }[];
  catalog: Catalog;
  onReview: (active: boolean) => void;
}) {
  const [open, show] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const products = saved.flatMap(({ data: r, context }) => {
    if (typeof r.bought !== "string" || r.excluded || r.bought === "0")
      return [];
    const purchase = context.aggregateId;
    const total = state.credited.get(purchase) ?? "0";
    const measured = purchaseMeasure(r);
    if (!measured) return [];
    const { unit } = measured;

    const ingredientId =
      r.ingredientId ??
      [
        ...catalog.names,
        ...Array.from(catalog.aliases, ([name, id]) => [id, name] as const),
      ].find(([, name]) => normalizeName(name) === normalizeName(r.name))?.[0];
    if (
      !ingredientId ||
      (total !== "0" &&
        state.creditKeys.get(purchase) !== state.key(ingredientId, unit))
    )
      return [];
    const quantity = balance(measured.quantity, total);
    if (!state.roots.has(ingredientId) || quantity === "0") return [];
    return [
      {
        name: r.name,
        line: { ingredientId, unit, purchase, total, quantity, out: false },
      },
    ];
  });
  const reviewing = open && products.length > 0;
  useEffect(() => {
    onReview(reviewing);
    return () => onReview(false);
  }, [onReview, reviewing]);
  if (!products.length)
    return saved.some(
      ({ data: r }) => !r.excluded && r.bought !== false && r.bought !== "0",
    ) ? (
      <small>
        Sin entradas pendientes con cantidad y unidad compatibles. Los productos
        manuales necesitan el mismo nombre o alias del catálogo.
      </small>
    ) : null;
  if (!open)
    return (
      <button className="secondary" onClick={() => show(true)}>
        Incorporar compras a la despensa
      </button>
    );
  return (
    <form
      data-editing="true"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        wait(true);
        warn("");
        try {
          const lines = products.flatMap(({ line }) => {
            const v = String(data.get(line.purchase)).trim();
            if (!v || v === "0") return [];
            const quantity = v === line.quantity ? v : scale(v, 1, 1);
            if (balance(quantity, line.quantity) !== "0")
              throw new RangeError();
            return [{ ...line, quantity }];
          });
          if (!lines.length) throw new RangeError();
          await save(db, state, { label: "Compras", lines });
          show(false);
        } catch (e) {
          warn(
            e instanceof RangeError
              ? "Indica una cantidad hasta el máximo comprado. Deja vacío para omitir."
              : message(e),
          );
        } finally {
          wait(false);
        }
      }}
    >
      <h3>Revisar entrada</h3>
      <small>
        Solo cantidades compradas vinculadas al catálogo con unidad compatible.
        Deja vacío para omitir un producto.
      </small>
      {products.map(({ name, line }) => (
        <label key={line.purchase + line.total}>
          {name} · hasta {line.quantity} {units[line.unit]}
          <input name={line.purchase} defaultValue={line.quantity} />
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>Confirmar entrada</button>
      <button type="button" className="secondary" onClick={() => show(false)}>
        Cancelar
      </button>
    </form>
  );
}
