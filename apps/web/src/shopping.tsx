import { project, Receive } from "./pantry";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  deriveId,
  liveQuery,
  type EditContext,
  type LocalStore,
} from "@mise/sync";
import {
  calendar,
  shoppingSchema,
  listKey,
  productKey,
  consolidate,
  balance,
  addAmounts,
  scale,
  displayAmount,
  units,
  type Purchase,
  type Plan,
  type Need,
} from "@mise/validation";
import { allowed, AuthorizationLifetime } from "./access";
import { catalogOf } from "./catalog-links";
import { explain } from "./recipe-errors";

type Saved = { ack?: unknown; data: Purchase; context: EditContext };
type Row = {
  ack?: unknown;
  data: Purchase;
  context?: EditContext;
  need?: Need;
};
type AmountEdit = {
  original: Row;
  value: string;
  reviewing?: Row;
};
const rowKey = ({ data, context }: Row) =>
  data.ingredientId ? productKey(data) : context!.aggregateId;
// Demand (people, display unit, recipe) is independent of the purchase.
function sameRevision(a: Row, b: Row) {
  if (
    a.context?.draftId &&
    !b.context?.draftId &&
    b.ack === a.context.draftId &&
    b.context?.remoteVersion === a.context.baseVersion
  )
    return true;
  return (
    a.context?.baseVersion === b.context?.baseVersion &&
    a.context?.remoteVersion === b.context?.remoteVersion &&
    a.context?.draftId === b.context?.draftId
  );
}
const checked = (r: Purchase) => r.bought !== false && r.bought !== "0";
function describe({ data: r, need }: Row) {
  const required = need
    ? need.quantity
    : r.quantity
      ? scale(r.quantity, 1, 1)
      : null;
  const unit = r.ingredientId ? units[r.unit] : r.unit;
  const amount = (v: string) =>
    r.ingredientId ? displayAmount(v, unit) : (v + " " + unit).trim();
  const inactive = r.excluded
    ? "Excluido"
    : r.ingredientId && !need
      ? "Ya no se necesita"
      : "";
  const pending = required ? balance(required, String(r.bought)) : null;
  const done = pending === null ? checked(r) : pending === "0";
  const name = need?.names[0] ?? r.name;
  const detail = [
    inactive,
    required
      ? amount(required)
      : need
        ? "Al gusto"
        : r.ingredientId
          ? ""
          : unit,
    typeof r.bought === "string"
      ? "Comprado " + amount(r.bought)
      : done
        ? "Comprado"
        : "Pendiente",
    pending && !inactive ? "Pendiente " + amount(pending) : "",
    ...(need?.notes ?? []),
    r.note,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    inactive,
    name,
    done,
    detail,
    unit,
    required,
    text: (done ? "[x] " : "[ ] ") + name + " · " + detail,
  };
}
const manualFields = ["name", "quantity", "unit", "note"] as const;
type Fields = Record<(typeof manualFields)[number], string>;
type ManualEdit = { original: Row | undefined; fields: Fields };
function fieldsOf(data?: Purchase): Fields {
  return {
    name: data?.name ?? "",
    quantity: data?.quantity ?? "",
    unit: data?.unit ?? "",
    note: data?.note ?? "",
  };
}
function summary(f: Fields) {
  return [
    f.name,
    [f.quantity || "Sin cantidad", f.unit].filter(Boolean).join(" "),
    f.note || "Sin nota",
  ]
    .filter(Boolean)
    .join(" · ");
}
// Quantity and unit describe one measure. Never transfer a quantity to a
// different unit merely because both changes touched distinct inputs.
function mergeManual(edit: ManualEdit, row: Row | undefined) {
  const base = fieldsOf(edit.original?.data),
    latest = fieldsOf(row?.data);
  const next = { ...latest };
  let conflict = false;
  for (const group of [["name"], ["quantity", "unit"], ["note"]] as const) {
    if (!group.some((k) => edit.fields[k] !== base[k])) continue;
    for (const k of group) next[k] = edit.fields[k].trim();
    if (
      group.some((k) => latest[k] !== base[k]) &&
      group.some((k) => latest[k] !== next[k])
    )
      conflict = true;
  }
  return { next, conflict };
}
type Report = (dirty: boolean) => void;
export type RangeChoice = {
  mode: string;
  day: string;
  until: string;
  week: number;
};
export default function Shopping({
  dirty,
  ranges,
  report,
  db,
  p,
  id,
}: {
  dirty: boolean;
  ranges: Map<string, RangeChoice>;
  db: LocalStore;
  p: Plan;
  id: string;
  report: Report;
}) {
  const last = p.entries.at(-1)!.date;
  const canSwitch = () =>
    !dirty || confirm("¿Descartar los cambios sin guardar de esta lista?");
  const remembered = ranges.get(id);
  const [mode, choose] = useState(remembered?.mode ?? "Plan completo"),
    [day, pick] = useState(remembered?.day ?? p.start),
    [until, finish] = useState(remembered?.until ?? last),
    [week, move] = useState(remembered?.week ?? 0);
  useEffect(() => {
    ranges.set(id, { mode, day, until, week });
  }, [ranges, id, mode, day, until, week]);
  const start =
    mode === "Plan completo"
      ? p.start
      : mode === "Semana"
        ? calendar(p.start, week * 7)
        : day;
  const end =
    mode === "Plan completo"
      ? last
      : mode === "Semana"
        ? calendar(start, 6)
        : mode === "Día"
          ? day
          : until;
  const [result, view] = useState<{
    stock: ReturnType<typeof project>;
    saved: Saved[];
    catalog: ReturnType<typeof catalogOf>;
  }>();
  const saved = result?.saved;
  const [error, warn] = useState("");
  useEffect(() => {
    const sub = liveQuery(() =>
      db.transaction("r", db.remote, db.drafts, db.meta, async () => {
        const visible = await db.visible();
        const rows = visible.filter(
          (r) => r.entity === "shopping" && r.payload?.planId === id,
        );
        return {
          stock: project(visible),
          catalog: catalogOf(visible),
          saved: await Promise.all(
            rows.map(async (r) => ({
              ack: await db.meta.get("ack:" + r.aggregateId),
              data: shoppingSchema.parse(r.payload),
              context: (await db.edit(r.aggregateId)).context,
            })),
          ),
        };
      }),
    ).subscribe({ next: view, error: (e) => warn(explain(e)) });
    return () => sub.unsubscribe();
  }, [db, id]);
  const valid = start >= p.start && end <= last && start <= end && !!end;
  const key = listKey(id, start, end);
  const [current, set] = useState<{ key: string; listId: string }>();
  useEffect(() => {
    let alive = true;
    void deriveId(key)
      .then((listId) => {
        if (alive) set({ key, listId });
      })
      .catch((e) => warn(explain(e)));
    return () => {
      alive = false;
    };
  }, [key]);
  const savedRanges = new Map(saved?.map(({ data: r }) => [r.listId, r]));
  return (
    <div className="shopping">
      <h3 className="sr-only">Lista de compras</h3>
      <div className="basket-range">
        <label>
          Alcance
          <select
            value={mode}
            onChange={(e) => canSwitch() && choose(e.target.value)}
          >
            {["Plan completo", "Semana", "Día", "Intervalo"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {mode === "Semana" ? (
          <label>
            Semana del plan
            <select
              value={week}
              onChange={(e) => canSwitch() && move(Number(e.target.value))}
            >
              {Array.from({ length: p.weeks }, (_, i) => (
                <option value={i} key={i}>
                  {i + 1} · {calendar(p.start, i * 7)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          mode !== "Plan completo" && (
            <label>
              Desde
              <input
                type="date"
                min={p.start}
                max={last}
                value={day}
                onChange={(e) => canSwitch() && pick(e.target.value)}
              />
            </label>
          )
        )}
        {mode === "Intervalo" && (
          <label>
            Hasta
            <input
              type="date"
              min={day}
              max={last}
              value={until}
              onChange={(e) => canSwitch() && finish(e.target.value)}
            />
          </label>
        )}
        {savedRanges.size > 0 && (
          <label>
            Listas con cambios
            <select
              value=""
              onChange={(e) => {
                const r = savedRanges.get(e.target.value);
                if (r && canSwitch()) {
                  pick(r.start);
                  finish(r.end);
                  choose("Intervalo");
                }
              }}
            >
              <option value="">Abrir intervalo…</option>
              {[...savedRanges.values()].map((r) => (
                <option key={r.listId} value={r.listId}>
                  {r.start} – {r.end}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <small>Cada intervalo guarda su propio progreso.</small>{" "}
      {error && <p role="alert">{error}</p>}
      {!valid ? (
        <p role="alert">Elige fechas ordenadas dentro del plan.</p>
      ) : (
        current?.key === key &&
        saved && (
          <Checklist
            stock={result.stock}
            catalog={result.catalog}
            report={report}
            key={key}
            db={db}
            p={p}
            scope={{ planId: id, start, end, listId: current.listId }}
            saved={saved.filter((r) => r.data.listId === current.listId)}
          />
        )
      )}
    </div>
  );
}
type Scope = Pick<Purchase, "listId" | "planId" | "start" | "end">;
function Checklist({
  stock,
  catalog,
  report,
  db,
  p,
  scope,
  saved,
}: {
  db: LocalStore;
  p: Plan;
  stock: ReturnType<typeof project>;
  scope: Scope;
  report: Report;
  catalog: ReturnType<typeof catalogOf>;
  saved: Saved[];
}) {
  const [discount, toggle] = useState(false);
  const { start, end } = scope;
  const [filter, show] = useState("Todos"),
    [message, tell] = useState(""),
    [busy, wait] = useState(false);
  const [sections, enable] = useState([true, true, true]);
  const authorization = useContext(AuthorizationLifetime);
  const printing = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const cancel = () => printing.current?.abort();
    authorization?.addEventListener("abort", cancel);
    window.addEventListener("pagehide", cancel);
    return () => {
      window.removeEventListener("pagehide", cancel);
      authorization?.removeEventListener("abort", cancel);
      cancel();
    };
  }, [authorization, db]);
  async function print() {
    if (!authorization || authorization.aborted) return;
    printing.current?.abort();
    const lifetime = new AbortController();
    printing.current = lifetime;
    try {
      if (!allowed(db.account)) return;
      const { printPlan } = await import("./print");
      if (!lifetime.signal.aborted)
        printPlan(p, start, end, lines, sections, lifetime, () =>
          allowed(db.account),
        );
    } catch {
      if (printing.current === lifetime && !authorization.aborted)
        tell(
          "No se pudo imprimir. Reduce el intervalo (máximo 2 millones de caracteres y 20 000 bloques).",
        );
    }
  }
  const [edits, setEdits] = useState(new Map<string, AmountEdit>());
  function edit(key: string, next?: AmountEdit) {
    setEdits((previous) => {
      const result = new Map(previous);
      if (next) result.set(key, next);
      else result.delete(key);
      return result;
    });
  }
  const writable = allowed(db.account);
  const match = new Map(
    saved
      .filter((r) => r.data.ingredientId)
      .map((r) => [productKey(r.data), r]),
  );
  const rows: Row[] = saved.filter((r) => !r.data.ingredientId);
  for (const need of consolidate(p, start, end)) {
    const data = shoppingSchema.parse({
      ...scope,
      ingredientId: need.ingredientId,
      unit: need.unit,
      name: need.names[0],
      note: "",
      excluded: false,
      quantity: null,
      bought: need.quantity ? "0" : false,
    });
    const key = productKey(data);
    rows.push({ ...(match.get(key) ?? { data }), need });
    match.delete(key);
  }
  rows.push(...match.values());
  const items = rows
    .map((row) => ({ row, ...describe(row) }))
    .sort(
      (a, b) =>
        Number(!!a.inactive) - Number(!!b.inactive) ||
        a.name.localeCompare(b.name, "es"),
    );
  // Allocate a shared balance once, even when several historical aliases occur.
  const remaining = new Map<string, string>();
  const targets = new Map<string, string>();
  if (discount && stock)
    for (const item of items) {
      const { row, required, inactive } = item;
      const r = row.data;
      if (inactive || !r.ingredientId || !required) continue;
      const k = stock.key(r.ingredientId, r.unit);
      const available = remaining.get(k) ?? stock.stock.get(k)?.quantity ?? "0";
      const credited =
        stock.credited.get(row.context?.aggregateId ?? "") ?? "0";
      const bought = balance(String(r.bought), credited);
      const missing = balance(required, bought);
      const pending = balance(missing, available);
      remaining.set(k, balance(available, missing));
      targets.set(rowKey(row), addAmounts(String(r.bought), pending));
      item.done = pending === "0";
      item.detail =
        "Necesario " +
        displayAmount(required, item.unit) +
        " · Disponible " +
        displayAmount(available, item.unit) +
        " · Por comprar " +
        displayAmount(pending, item.unit) +
        " · Comprado " +
        displayAmount(String(r.bought), item.unit) +
        (credited !== "0"
          ? " · Incorporado " + displayAmount(credited, item.unit)
          : "") +
        [...(row.need?.notes ?? []), r.note]
          .filter(Boolean)
          .map((note) => " · " + note)
          .join("");
      item.text =
        (item.done ? "[x] " : "[ ] ") + item.name + " · " + item.detail;
    }
  const available = new Set(
    items.filter((i) => i.required && !i.inactive).map((i) => rowKey(i.row)),
  );
  // Group only the display. Every source retains its purchase ID, edits and exclusions.
  const groups = new Map<string, typeof items>();
  for (const i of items) {
    if (i.inactive) continue;
    const r = i.row.data;
    const root = r.ingredientId && catalog.roots.get(r.ingredientId);
    const key = root ? root + ":" + r.unit : rowKey(i.row);
    const group = groups.get(key) ?? [];
    group.push(i);
    groups.set(key, group);
  }
  const active = [...groups.values()].map((group) => {
      const first = group[0]!;
      const r = first.row.data;
      if (!r.ingredientId) return first;
      const root = catalog.roots.get(r.ingredientId);
      if (!root || (root === r.ingredientId && group.length === 1))
        return first;
      const name = catalog.names.get(root)!;
      const bought =
        typeof r.bought === "boolean"
          ? group.every((i) => i.done)
          : group.reduce(
              (sum, i) => addAmounts(sum, String(i.row.data.bought)),
              "0",
            );
      const quantity = first.required
        ? group.reduce((sum, i) => addAmounts(sum, i.required!), "0")
        : null;
      const notes = [
        ...new Set(
          group.flatMap((i) =>
            [...i.row.need!.notes, i.row.data.note].filter(Boolean),
          ),
        ),
      ];
      const row = {
        data: { ...r, name, bought, note: "" },
        need: { ...first.row.need!, notes, quantity, names: [name] },
      };
      if (discount && stock && quantity) {
        const available =
          stock.stock.get(stock.key(root, r.unit))?.quantity ?? "0";
        const outside = group.reduce(
          (sum, i) =>
            addAmounts(
              sum,
              balance(
                String(i.row.data.bought),
                stock.credited.get(i.row.context?.aggregateId ?? "") ?? "0",
              ),
            ),
          "0",
        );
        const pending = balance(balance(quantity, available), outside);
        const done = pending === "0";
        const detail =
          "Necesario " +
          displayAmount(quantity, first.unit) +
          " · Disponible " +
          displayAmount(available, first.unit) +
          " · Por comprar " +
          displayAmount(pending, first.unit);
        return {
          row,
          ...describe(row),
          done,
          detail,
          text: (done ? "[x] " : "[ ] ") + name + " · " + detail,
        };
      }
      return { row, ...describe(row) };
    }),
    count = active.filter((i) => i.done).length;
  const title = start + " – " + end + " · " + p.people + " personas";
  const lines = active.map((i) => i.text);
  async function save(
    context: EditContext | undefined,
    value: Purchase | null,
  ) {
    wait(true);
    tell("");
    try {
      const data = value && shoppingSchema.parse(value);
      const ctx = context ?? {
        ...db.create("shopping"),
        aggregateId: data?.ingredientId
          ? await deriveId(productKey(data))
          : crypto.randomUUID(),
      };
      if (!allowed(db.account) || !writable) throw new Error("expired");
      await db.write(
        ctx,
        data ? (ctx.baseVersion ? "update" : "create") : "delete",
        data,
      );
      return true;
    } catch (e) {
      tell(
        e instanceof Error && ["ZodError", "RangeError"].includes(e.name)
          ? "Revisa el nombre y la cantidad positiva (ej. 1/3)."
          : explain(e),
      );
      return false;
    } finally {
      wait(false);
    }
  }
  const [adding, setAdding] = useState(false);
  const [manuals, setManuals] = useState(new Map<string, ManualEdit>());
  const [receiving, review] = useState(false);
  const dirty =
    receiving || manuals.size > 0 || [...edits.values()].some((e) => !!e.value);
  useEffect(() => {
    report(dirty || busy);
    return () => report(false);
  }, [dirty, busy, report]);
  function changeManual(key: string, edit?: ManualEdit) {
    setManuals((previous) => {
      const result = new Map(previous);
      if (edit) result.set(key, edit);
      else result.delete(key);
      return result;
    });
  }
  function manual(row?: Row) {
    const key = row ? rowKey(row) : "new";
    const draft = manuals.get(key);
    const fields = draft?.fields ?? fieldsOf(row?.data);
    function control(k: keyof Fields) {
      return (
        <input
          name={k}
          required={k === "name"}
          maxLength={
            k === "name"
              ? 120
              : k === "unit"
                ? 30
                : k === "note"
                  ? 300
                  : undefined
          }
          disabled={busy}
          value={fields[k]}
          onChange={(e) => {
            const original = draft?.original ?? row;
            const updated = { ...fields, [k]: e.target.value };
            const base = fieldsOf(original?.data);
            changeManual(
              key,
              manualFields.some((f) => updated[f] !== base[f])
                ? { original, fields: updated }
                : undefined,
            );
          }}
        />
      );
    }
    return (
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!draft || busy) return;
          const { next, conflict } = mergeManual(draft, row);
          const old = row?.data;
          const quantity = next.quantity || null;
          const compatible =
            old && old.unit === next.unit && !!old.quantity === !!quantity;
          if (
            conflict &&
            old &&
            !confirm(
              [
                "El producto cambió.",
                "Actual · " + summary(fieldsOf(old)),
                "Al guardar · " + summary(next),
                "¿Aplicar estos cambios? Cancelar conserva el borrador.",
              ].join("\n"),
            )
          )
            return;
          if (
            old &&
            !compatible &&
            checked(old) &&
            !confirm(
              describe({ data: old }).detail +
                "\nCambiar la unidad o el tipo de cantidad reinicia la compra. ¿Continuar?",
            )
          )
            return;
          if (
            await save(row?.context, {
              ...scope,
              ...next,
              quantity,
              ingredientId: null,
              bought: compatible ? old.bought : quantity ? "0" : false,
              excluded: false,
            })
          )
            changeManual(key);
        }}
      >
        <label>Producto{control("name")}</label>
        <label>Cantidad opcional{control("quantity")}</label>
        <label>Unidad opcional{control("unit")}</label>
        <label>Nota opcional{control("note")}</label>
        {draft?.original && row && !sameRevision(draft.original, row) && (
          <p role="status">Datos actuales · {summary(fieldsOf(row.data))}</p>
        )}
        <button disabled={busy || !draft}>
          {row ? "Guardar producto" : "Añadir producto"}
        </button>
        {draft && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => changeManual(key)}
          >
            Descartar cambios
          </button>
        )}
      </form>
    );
  }
  const present = new Set(rows.map(rowKey));
  return (
    <>
      <label>
        <input
          type="checkbox"
          disabled={!stock}
          checked={discount}
          onChange={(e) => toggle(e.target.checked)}
        />{" "}
        Descontar existencias
      </label>
      {stock && writable && (
        <Receive
          onReview={review}
          db={db}
          state={stock}
          catalog={catalog}
          saved={saved}
        />
      )}
      <div className="basket-status" data-editing={dirty || busy || undefined}>
        <div>
          <p>
            {new Intl.DateTimeFormat("es", {
              day: "numeric",
              month: "short",
              year: "numeric",
              timeZone: "UTC",
            }).formatRange(new Date(start), new Date(end))}{" "}
            · {p.people} {p.people === 1 ? "persona" : "personas"}
          </p>
          <p aria-live="polite">
            {count} de {active.length} comprados
          </p>
          <progress
            className="w-full "
            aria-label="Progreso de compras"
            max={active.length || 1}
            value={count}
          />
        </div>
        <label>
          Mostrar
          <select value={filter} onChange={(e) => show(e.target.value)}>
            {["Todos", "Pendientes", "Comprados"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="basket-tools">
        {writable && (
          <details onToggle={(e) => setAdding(e.currentTarget.open)}>
            <summary className="cursor-pointer">Producto adicional</summary>
            {adding && manual()}
          </details>
        )}
        <button
          className="secondary"
          onClick={() =>
            void Promise.resolve()
              .then(() =>
                navigator.clipboard.writeText(
                  [p.name, title, ...lines].join("\n"),
                ),
              )
              .then(
                () => tell("Lista copiada."),
                () => tell("Revisa el permiso del portapapeles."),
              )
          }
        >
          Copiar lista
        </button>
        <details className="pdf-options">
          <summary>Configurar PDF</summary>
          <div>
            {["Calendario", "Compras", "Recetas"].map((name, i) => (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={sections[i]}
                  onChange={() =>
                    enable(sections.map((v, j) => (i === j ? !v : v)))
                  }
                />
                {name}
              </label>
            ))}
            <p>
              Se genera en este dispositivo con los datos guardados del
              intervalo. Elige «Guardar como PDF», A4 y sin encabezados del
              navegador.
            </p>
          </div>
        </details>
        <button disabled={!sections.some(Boolean)} onClick={() => void print()}>
          Imprimir o guardar PDF
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {[...manuals].map(
        ([key, draft]) =>
          draft.original &&
          !present.has(key) && (
            <div key={key} role="alert">
              Producto eliminado. Cambios sin guardar · {summary(draft.fields)}
              <button type="button" onClick={() => changeManual(key)}>
                Descartar cambios
              </button>
            </div>
          ),
      )}
      {[...edits].map(([key, editing]) => {
        if (!editing.value || available.has(key)) return null;
        const original = describe(editing.original);
        return (
          <section key={key} role="alert">
            {original.name} ya no admite esta compra. Tu cantidad sin guardar es{" "}
            {editing.value} {original.unit}.
            <button className="secondary" onClick={() => edit(key)}>
              Descartar cantidad
            </button>
          </section>
        );
      })}
      {active.some((i) => !items.includes(i)) && (
        <details open>
          <summary>Totales consolidados</summary>
          {active
            .filter((i) => !items.includes(i))
            .map((i) => (
              <p key={rowKey(i.row)}>{i.text}</p>
            ))}
          <small>
            Ajusta las compras y exclusiones por ingrediente de origen.
          </small>
        </details>
      )}
      {items
        .filter(
          (i) =>
            filter === "Todos" ||
            (!i.inactive && i.done === (filter === "Comprados")),
        )
        .map(({ row, name, detail, done, inactive, required, unit }) => {
          const { data: r, context, need } = row;
          const key = rowKey(row);
          const editing = edits.get(key);
          const reviewing =
            editing?.reviewing && sameRevision(editing.reviewing, row)
              ? editing.reviewing
              : undefined;
          const compatible = !editing || editing.original.data.unit === r.unit;
          return (
            <article key={key} className={done ? "purchased" : undefined}>
              <label>
                <input
                  type="checkbox"
                  disabled={
                    busy ||
                    !!inactive ||
                    !writable ||
                    (discount && done && r.bought === "0")
                  }
                  checked={done}
                  onChange={() =>
                    void save(context, {
                      ...r,
                      name,
                      bought: required
                        ? done
                          ? "0"
                          : (targets.get(key) ?? required)
                        : !done,
                    })
                  }
                />
                <strong>{name}</strong>
                {!r.ingredientId && " · Manual"}
              </label>
              <p>{detail}</p>
              {need && need.names.length > 1 && (
                <p>Nombres históricos · {need.names.join(", ")}</p>
              )}
              {writable && (
                <details
                  onToggle={(e) => {
                    if (!required || inactive) return;
                    if (e.currentTarget.open) {
                      if (!editing) edit(key, { original: row, value: "" });
                    } else if (!editing?.value) edit(key);
                  }}
                >
                  <summary className="cursor-pointer">
                    Opciones de {name}
                  </summary>
                  {required && !inactive && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!editing || busy) return;
                        const value = editing.value.trim();
                        let bought: string;
                        try {
                          bought = value === "0" ? "0" : scale(value, 1, 1);
                        } catch {
                          tell("Usa una cantidad positiva, una fracción o 0.");
                          return;
                        }
                        if (
                          !sameRevision(editing.original, row) &&
                          !reviewing
                        ) {
                          edit(key, { ...editing, reviewing: row });
                          return;
                        }
                        if (!compatible) return;
                        const base = reviewing ?? row;
                        if (await save(base.context, { ...r, name, bought }))
                          edit(key);
                      }}
                    >
                      <label>
                        Total comprado{" "}
                        {editing ? describe(editing.original).unit : unit}
                        <input
                          required
                          name="amount"
                          disabled={busy}
                          placeholder={String(r.bought)}
                          value={editing?.value ?? ""}
                          onKeyDown={(e) => {
                            if (reviewing && e.key === "Enter")
                              e.preventDefault();
                          }}
                          onChange={(e) =>
                            edit(key, {
                              original: editing?.original ?? row,
                              value: e.target.value,
                            })
                          }
                        />
                      </label>
                      {reviewing && editing ? (
                        <>
                          <p role="alert">
                            La compra cambió. Total actual {String(r.bought)}{" "}
                            {unit}. Tu propuesta es {editing.value}{" "}
                            {describe(editing.original).unit}.
                            {compatible
                              ? " Aplicar tu cantidad reemplaza el total actual."
                              : " La unidad cambió. Vuelve a introducir el total en la unidad actual."}
                          </p>
                          <button
                            type="button"
                            className="secondary"
                            disabled={busy}
                            onClick={() => edit(key)}
                          >
                            Conservar compra actual
                          </button>
                          {compatible && (
                            <button disabled={busy}>Aplicar mi cantidad</button>
                          )}
                        </>
                      ) : (
                        <button disabled={busy}>Registrar compra</button>
                      )}
                    </form>
                  )}
                  {r.ingredientId ? (
                    need && (
                      <button
                        className="secondary mt-2"
                        disabled={busy}
                        onClick={() =>
                          void save(context, {
                            ...r,
                            name,
                            excluded: !r.excluded,
                          })
                        }
                      >
                        {r.excluded
                          ? "Volver a incluir"
                          : "Excluir de esta lista"}
                      </button>
                    )
                  ) : (
                    <>
                      {manual(row)}
                      <button
                        disabled={busy}
                        className="secondary mt-2"
                        onClick={() =>
                          confirm("¿Eliminar " + name + "?") &&
                          void save(context, null)
                        }
                      >
                        Eliminar producto
                      </button>
                    </>
                  )}
                </details>
              )}
            </article>
          );
        })}
    </>
  );
}
