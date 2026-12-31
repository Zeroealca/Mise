import { AppShell, type Visit } from "./shell";
import type { RangeChoice } from "./shopping";
import { recipeErrors, explain } from "./recipe-errors";
import { lazy, Suspense, useContext, useEffect, useState, useRef } from "react";
import {
  Engine,
  parseAccess,
  valid,
  StaleResolution,
  type References,
  type Revision,
  LocalStore,
  liveQuery,
  scope,
  storageMessage,
  type State,
} from "@mise/sync";
import {
  movementSchema,
  shoppingSchema,
  recipeSchema,
  recipeGroups,
  planSchema,
  rules,
  ingredientSchema,
  categories,
  units,
  type Access,
} from "@mise/validation";
import {
  allowed,
  grants,
  validated,
  AuthorizationLifetime,
  type Denial,
} from "./access";
import { request } from "./session";

import { useKitchenLock } from "./kitchen-transition";
const Kitchen = lazy(() => import("./kitchen"));
const Pantry = lazy(() => import("./pantry"));
const Planner = lazy(() => import("./plans"));
const BackupPanel = lazy(() => import("./backup"));
const Cookbook = lazy(() => import("./recipes"));
const contentNames: Record<string, string> = {
  ingredient: "Ingrediente",
  recipe: "Receta",
  plan: "Plan",
  shopping: "Compra",
  pantry: "Movimiento de despensa",
};
const labels: Record<State, string> = {
  invalid: "No se pudo validar el envío. Se conservan tus cambios.",
  changed: "Cambió el acceso a tu cocina",
  forbidden: "Acceso prohibido",
  missing: "Espacio no disponible",
  upgrade: "Actualiza Mise para sincronizar",
  limited: "Demasiadas solicitudes. Reintentaremos en breve.",
  offline: "Sin conexión",
  busy: "Sincronizando…",
  ready: "Sincronizado",
  unavailable: "Servidor temporalmente no disponible",
  error: "Error de sincronización",
  auth: "Sesión que requiere autenticación",
  storage: "Error de almacenamiento",
};
export function SyncPanel({
  account,
  changedKitchen,
  stop,
  logout,
  onChange,
  onInvalid,
  onRenew,
  onResult,
  outcome,
}: {
  account: Access;
  changedKitchen: boolean;
  stop: { current: () => void };
  logout: (
    db: LocalStore,
    count: number | null,
    dirty: boolean,
  ) => Promise<void>;

  onChange: () => void;
  onResult: (message: string) => void;
  outcome: string;
  onRenew: (fresh: Access) => void;
  onInvalid: (reason: Denial) => void;
}) {
  const reasons: Record<string, string> = {
    ...recipeErrors,
    forbidden:
      "No puedes modificar este elemento. Tu edición sigue guardada en este dispositivo.",
    "alias-changed":
      "Otro dispositivo cambió un ingrediente. Revisa los nombres antes de confirmar de nuevo.",
    conversion:
      "No se aplicó la conversión. Revisa el acompañamiento y el plato antes de reintentar.",
    "missing-source":
      "Sincroniza las recetas e ingredientes pendientes o sustituye los platos afectados.",
    "locked-entry":
      "La versión del servidor tiene un plato bloqueado. Compara ambas versiones antes de elegir. Para sustituirlo, conserva primero su ficha al desbloquearlo y después cambia el plato.",
    "invalid-data": "Los datos no son válidos.",
    "invalid-version": "La versión no es válida.",
    "too-large": "La operación supera el tamaño permitido.",
    "wrong-entity": "El identificador pertenece a otro tipo de elemento.",
    "id-reused": "El identificador de operación ya está en uso.",
    "restore-required": "El elemento fue eliminado.",
    "not-deleted": "El elemento ya está activo.",
    "already-prepared": "Otra persona ya registró esta comida.",
    "already-added":
      "Ya se incorporó esta compra. Revisa la entrada pendiente.",
    insufficient: "Las existencias cambiaron. No se aplicó el descuento.",
    "minimum-changed": "El mínimo cambió en otro dispositivo.",
    "invalid-purchase":
      "La compra cambió. Revisa el total antes de incorporarla.",
    "meal-changed": "Cambió la comida o el saldo. Vuelve a revisar el consumo.",
    unsupported: "Actualiza Mise para continuar.",
  };
  const lifetime = useContext(AuthorizationLifetime);
  const [db] = useState(() => {
    const mounted = { ...account };
    return new LocalStore(
      mounted,
      undefined,
      () => !!lifetime && !lifetime.aborted && allowed(mounted),
    );
  });
  const [review, setReview] =
    useState<Awaited<ReturnType<LocalStore["review"]>>>(null);
  const renew = useRef(onRenew);
  renew.current = onRenew;
  const [state, setState] = useState<State>("busy");
  const [backup, toggle] = useState(false);
  const [visit, setVisit] = useState<Visit>({ page: "Hoy" });
  const [preferred, prefer] = useState("");
  const [lastList, rememberList] = useState("");
  const ranges = useRef(new Map<string, RangeChoice>());
  function go(next: Visit) {
    if (visit.page === next.page && !next.id && !next.create) return;
    if (dirty && !confirm("¿Descartar los cambios sin guardar?")) return;
    setVisit(next);
    window.scrollTo(0, 0);
    document.querySelector(".shell")?.scrollTo(0, 0);
    document
      .querySelector<HTMLElement>(".content")
      ?.focus({ preventScroll: true });
  }
  const [dirty, setDirty] = useState(false);
  const { root, exclusive } = useKitchenLock(dirty);
  const publish = useRef<(fresh: Access) => Promise<void>>(async () => {});
  const setShopping = useRef<(open: boolean) => void>(() => {});
  const engineRef = useRef<Engine | null>(null);
  useEffect(() => {
    if (!dirty) return;
    let release: () => void;
    const editing = new Promise<void>((resolve) => {
      release = resolve;
    });
    void navigator.locks.request(
      "mise-update",
      { mode: "shared" },
      () => editing,
    );
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      release();
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty]);
  const [notice, dismiss] = useState(changedKitchen);
  const [warning, setWarning] = useState("");
  const [pending, setPending] = useState<number | null>(null);
  const [copyCount, setCopyCount] = useState(0);
  const [issues, setIssues] = useState<
    (Revision & {
      id: string;
      local: string;
      hasPayload: boolean;
      entity: string;
      remote: string;
      status: string;
      deleted: boolean;
      reason: string;
    })[]
  >([]);
  const retry = useRef<() => void>(() => {});
  const invalid = useRef(onInvalid);
  invalid.current = onInvalid;
  useEffect(() => {
    if (state === "upgrade" && !dirty) void invalid.current("upgrade");
  }, [state, dirty]);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => {
    let alive = true;
    const fail = (e: unknown) => setWarning(storageMessage(e));
    const sub = liveQuery(async () => {
      const count = await db.outbox.count();
      const entries = await db.outbox
        .where("state")
        .anyOf(["conflict", "rejected", "incompatible"])
        .limit(20)
        .toArray();
      const names = new Map<string, string>();
      const plans = new Map<string, string>();
      const recipes = new Map<string, string>();
      if (entries.length) {
        const blocked = await db.blockedIngredients();
        for (const row of await db.visible()) {
          if (row.entity === "recipe")
            recipes.set(row.aggregateId, String(row.payload?.name));
          if (row.entity === "plan")
            plans.set(row.aggregateId, String(row.payload?.name));
          if (row.entity === "ingredient" && !blocked.has(row.aggregateId))
            names.set(row.aggregateId, String(row.payload?.name));
        }
      }
      const display = (value: unknown, refs?: References) => {
        if (!value) return "Eliminado";
        const item = ingredientSchema.safeParse(value);
        if (item.success)
          return [
            item.data.name,
            ...(item.data.aliasIds ?? []).map(
              (id) => "Alias · " + (names.get(id) ?? id),
            ),
          ].join("\n");
        const plan = planSchema.safeParse(value);
        if (plan.success) {
          const p = plan.data;
          return [
            p.name,
            p.people + " personas · " + rules[p.rule],
            ...p.entries.map(
              (e) =>
                e.date +
                " · " +
                categories[e.meal] +
                " · " +
                p.snapshots[e.snapshot]!.name +
                " [" +
                (e.snapshot + 1) +
                "]" +
                (e.locked ? " (bloqueado)" : ""),
            ),
            ...p.snapshots.map((s, k) =>
              [
                "[" +
                  (k + 1) +
                  "] " +
                  s.name +
                  " · v" +
                  s.version +
                  " · " +
                  s.portions +
                  " porciones · " +
                  (s.calories ?? "—") +
                  " kcal por persona",
                ...recipeGroups(s).flatMap((group) => [
                  ...(group.name ? [group.name] : []),
                  ...group.ingredients.map((i) =>
                    [s.names[i.position], i.quantity, units[i.unit], i.note]
                      .filter(Boolean)
                      .join(" "),
                  ),
                  ...group.steps.map(
                    (step, index) => index + 1 + ". " + step.instruction,
                  ),
                ]),
              ].join("\n"),
            ),
          ].join("\n");
        }
        const movement = movementSchema.safeParse(value);
        if (movement.success)
          return [
            movement.data.label,
            ...movement.data.lines.map(
              (l) =>
                (names.get(l.ingredientId) ?? "Ingrediente") +
                " · " +
                (l.out ? "−" : "+") +
                l.quantity +
                " " +
                units[l.unit],
            ),
          ].join("\n");
        const purchase = shoppingSchema.safeParse(value);
        if (purchase.success) {
          const r = purchase.data;
          return [
            r.name,
            r.start + " – " + r.end,
            (r.ingredientId ? "Del plan " : "Manual · ") +
              (plans.get(r.planId) ?? "Plan no disponible") +
              " · ref. " +
              r.planId.slice(-8),
            r.excluded ? "Excluido" : "",
            r.quantity,
            typeof r.bought === "boolean"
              ? r.bought
                ? "Comprado"
                : "Pendiente"
              : "Comprado " + r.bought,
            r.ingredientId ? units[r.unit] : r.unit,
            r.note,
          ]
            .filter(Boolean)
            .join(" · ");
        }
        const recipe = recipeSchema.safeParse(value);
        if (!recipe.success) return JSON.stringify(value);
        const r = recipe.data;
        return [
          r.name,
          ...(r.isSide ? ["Acompañamiento"] : []),
          ...(r.sideIds ?? []).map(
            (id) => "Acompañamiento · " + (recipes.get(id) ?? id),
          ),
          ...(r.pendingReview ? [r.pendingReview] : []),
          r.categories.map((c) => categories[c]).join(", "),
          r.portions + " porciones",
          r.calories === null
            ? "Sin kcal indicadas"
            : r.calories + " kcal por persona",
          ...recipeGroups(r).flatMap((group) => [
            ...(group.name ? [group.name] : []),
            ...group.ingredients.map((i) =>
              [
                names.get(i.ingredientId) ??
                  (refs?.[i.id]?.ingredientId === i.ingredientId
                    ? refs[i.id]!.name + " (no disponible)"
                    : i.ingredientId),
                i.quantity,
                units[i.unit],
                i.note,
              ]
                .filter(Boolean)
                .join(" "),
            ),
            ...group.steps.map(
              (step, index) => index + 1 + ". " + step.instruction,
            ),
          ]),
        ].join("\n");
      };
      const issues = await Promise.all(
        entries
          .filter((e) => e.state !== "pending")
          .map(async (e) => {
            const id = e.op.aggregateId;
            const draft = await db.drafts.get(id);
            const remote = await db.remote.get(id);
            return {
              id,
              draftId: draft?.draftId ?? "",
              localVersion: draft?.version ?? 0,
              remoteVersion: remote?.version ?? 0,
              operationId: e.op.operationId,
              status: e.state,
              entity: e.op.entity,
              hasPayload: !!draft?.payload,
              local: display(
                draft ? draft.payload : e.op.payload,
                draft?.references,
              ),
              deleted: !!remote?.deletedAt,
              reason: e.result?.reason ?? "",
              remote: remote
                ? display(remote.payload)
                : "No existe una versión en el servidor.",
            };
          }),
      );
      return {
        issues,
        count,
        copyCount: await db.recovery.count(),
        review: await db.review(),
      };
    }).subscribe({
      next: ({ issues, count, copyCount, review }) => {
        setReview(review);
        setCopyCount(copyCount);
        setPending(count);
        setIssues(issues);
      },
      error: fail,
    });
    publish.current = async (a) => {
      const fresh = validated(a);
      const unchanged = (old: Access) =>
        old.expiresAt === a.expiresAt &&
        old.workspace.sharingMode === a.workspace.sharingMode &&
        old.workspace.name === a.workspace.name &&
        old.workspace.hasOtherMembers === a.workspace.hasOtherMembers &&
        old.user.name === a.user.name &&
        old.user.email === a.user.email;
      const changed = await grants.transaction(
        "rw",
        grants.access,
        async () => {
          const current = await grants.access.get("active");
          if (
            !alive ||
            !current ||
            !allowed(db.account) ||
            !allowed(current) ||
            current.context !== a.context ||
            scope(current) !== scope(a)
          )
            throw new Error("Account changed");
          if (a.workspace.role === "OWNER" && unchanged(current)) return false;
          await grants.access.put({ ...current, ...fresh }, "active");
          db.assertActive();
          return true;
        },
      );
      if (!alive || (!changed && unchanged(db.account))) return;
      db.assertActive();
      Object.assign(db.account, fresh);
      renew.current(fresh);
    };
    const engine = new Engine(db, request, publish.current);
    engineRef.current = engine;
    const control = engine.start((s, e) => {
      if (!alive) return;
      if (s === "auth" || s === "forbidden" || s === "missing")
        return invalid.current(s);
      try {
        if (s === "changed" || !allowed(db.account)) {
          change.current();
          return;
        }
      } catch {
        change.current();
        return;
      }
      setState(s);
      if (s === "storage") fail(e);
    });
    setShopping.current = control.setShopping;
    stop.current = control.stop;
    retry.current = control.sync;
    return () => {
      alive = false;
      control.stop();
      sub.unsubscribe();
      db.close({ disableAutoOpen: false });
    };
  }, [db, stop]);
  useEffect(() => {
    setShopping.current(visit.page === "Compras" || visit.page === "Despensa");
  }, [visit.page, account.workspace.hasOtherMembers, db, stop]);
  return (
    <AppShell
      root={root}
      canManage={
        !!account.workspace.sharingMode &&
        account.workspace.sharingMode !== "closed"
      }
      kitchen={
        <Suspense fallback="Abriendo cocina…">
          <Kitchen
            db={db}
            dirty={dirty}
            pending={pending}
            exclusive={exclusive}
            refresh={async (signal) => {
              await navigator.locks.request(db.name, { signal }, async () => {
                db.assertActive();
                const fresh = parseAccess(
                  await request("/workspaces/access", undefined, signal),
                );
                db.assertActive();
                if (
                  !valid(fresh) ||
                  scope(fresh) !== scope(db.account) ||
                  fresh.context !== db.account.context
                ) {
                  onChange();
                  signal.throwIfAborted();
                  return;
                }
                await publish.current(fresh);
              });
            }}
            rediscover={onChange}
            report={onResult}
            sync={async (signal) => {
              const engine = engineRef.current;
              if (!engine) throw new Error();
              await engine.run(signal);
            }}
          />
        </Suspense>
      }
      name={account.user.name}
      workspace={account.workspace.name}
      shared={
        account.workspace.role === "MEMBER" || account.workspace.hasOtherMembers
      }
      page={visit.page}
      go={go}
      pending={pending}
      status={
        state === "ready" && pending ? "Cambios pendientes" : labels[state]
      }
      actions={
        <>
          <button
            disabled={state === "busy" || state === "upgrade"}
            onClick={(e) => {
              e.currentTarget.closest("dialog")?.close();
              setWarning("");
              retry.current();
            }}
          >
            Sincronizar ahora
          </button>
          {(issues.length > 0 || copyCount > 0) && (
            <button
              className="secondary"
              onClick={(e) => {
                e.currentTarget.closest("dialog")?.close();
                const recovery = document.getElementById("recovery");
                recovery?.focus({ preventScroll: true });
                recovery?.scrollIntoView({ block: "start" });
              }}
            >
              Revisar cambios y recuperación
            </button>
          )}
          {account.workspace.role === "OWNER" && (
            <Suspense fallback="Abriendo respaldo…">
              <button
                className="secondary"
                aria-expanded={backup}
                onClick={() => toggle(!backup)}
              >
                Respaldo JSON
              </button>
              {backup && <BackupPanel db={db} pending={pending} />}
            </Suspense>
          )}
          <button
            className="danger"
            onClick={(e) => {
              e.currentTarget.closest("dialog")?.close();
              void logout(db, pending, dirty);
            }}
          >
            Cerrar sesión
          </button>
        </>
      }
    >
      {state === "upgrade" && dirty && (
        <p role="alert">
          Se necesita actualizar Mise. Guarda o cancela la edición antes de
          continuar.
        </p>
      )}
      {outcome && (
        <div role="status">
          {outcome} Cocina activa · {account.workspace.name}
          <button className="secondary" onClick={() => onResult("")}>
            Entendido
          </button>
        </div>
      )}
      {notice && (
        <div role="status">
          Cambió tu acceso. Los cambios de la cocina anterior se conservan por
          separado.
          <button className="secondary" onClick={() => dismiss(false)}>
            Entendido
          </button>
        </div>
      )}
      {review && warning && <p role="alert">{warning}</p>}
      {review && (
        <section role="status" className="grid gap-2">
          <h3>Recupera los cambios de tu cocina</h3>
          <p>
            Cambios guardados: {review.count}. Con otra versión en el servidor:{" "}
            {review.changed}. Se reanudará toda la cola, incluidos los cambios
            que dependen de otros. Algún cambio puede haberse guardado ya en el
            servidor sin que llegara la respuesta. Los conflictos y rechazos
            requieren tu decisión.
          </p>
          <ol className="list-decimal pl-5">
            {review.items.map((item, i) => (
              <li key={i}>
                {contentNames[item.entity] ?? "Cambio"}
                {item.name && " · " + item.name}
                {item.state === "waiting"
                  ? " · En espera"
                  : item.state === "pending"
                    ? item.base !== item.remote &&
                      " · Versión local de partida " +
                        item.base +
                        ", servidor " +
                        item.remote
                    : " · Requiere revisión"}
                {item.dependencies && " · Con dependencias"}
              </li>
            ))}
          </ol>
          <button
            onClick={() => {
              if (!allowed(account)) return change.current();
              const accepted = confirm(
                "¿Reanudar toda la cola de tu cocina con las versiones originales?",
              );
              // Native dialogs can suspend timers and storage events.
              if (!allowed(account)) return change.current();
              if (!accepted) return;
              setWarning("");
              void db
                .resume(review)
                .then(() => retry.current())
                .catch((e) => {
                  if (lifetime?.aborted) return;
                  if (!allowed(account)) return change.current();
                  setWarning(
                    e instanceof StaleResolution
                      ? "Los cambios pendientes se actualizaron. Revísalos nuevamente antes de continuar."
                      : explain(e),
                  );
                });
            }}
          >
            Reanudar cambios de mi cocina
          </button>
        </section>
      )}
      <Suspense
        fallback={<p role="status">Preparando {visit.page.toLowerCase()}…</p>}
      >
        {visit.page === "Despensa" ? (
          <Pantry db={db} report={setDirty} />
        ) : visit.page === "Recetas" ? (
          <Cookbook db={db} report={setDirty} />
        ) : (
          <Planner
            key={[visit.page, visit.id, visit.create].join("-")}
            db={db}
            report={setDirty}
            {...{ visit, go, preferred, prefer, lastList, rememberList }}
            ranges={ranges.current}
          />
        )}
      </Suspense>
      <div
        data-editing={dirty || undefined}
        id="recovery"
        tabIndex={-1}
        className="grid gap-3"
      >
        {!review && warning && <p role="alert">{warning}</p>}
        {copyCount > 0 && <RecoveryArchive db={db} count={copyCount} />}
        {issues.length > 0 && (
          <h3>Conflictos pendientes o cambios rechazados</h3>
        )}
        {issues.map((i) => (
          <section key={i.id} className="grid gap-2">
            <strong>
              {i.status === "conflict"
                ? "Conflicto"
                : i.status === "incompatible"
                  ? "Operación incompatible. Conserva los datos del navegador hasta disponer de una versión compatible."
                  : "Rechazado"}
            </strong>
            {i.entity === "plan" ? (
              (
                [
                  ["Local", i.local],
                  ["Servidor", i.remote],
                ] as const
              ).map(([label, value]) => (
                <details key={label}>
                  <summary>
                    {label} · {value.split("\n")[0]}
                  </summary>
                  <p className="whitespace-pre-wrap">{value}</p>
                </details>
              ))
            ) : (
              <>
                <p className="whitespace-pre-wrap">Local: {i.local}</p>
                <p className="whitespace-pre-wrap">Servidor: {i.remote}</p>
              </>
            )}
            {i.entity === "shopping" && i.remoteVersion > 0 && (
              <small>
                Conservar tu edición enviará la compra local. Aceptar la versión
                del servidor sustituirá los cambios locales de este producto.
              </small>
            )}
            {i.reason && (
              <p>{reasons[i.reason] ?? "Revisa los datos de la operación."}</p>
            )}
            {i.status === "rejected" && !i.remoteVersion && i.hasPayload && (
              <p>
                {i.entity === "pantry"
                  ? "Movimiento sin aplicar. Revisa las existencias compartidas y descarta la copia rechazada antes de volver a registrarlo."
                  : i.entity === "shopping"
                    ? "Revisa el plan y sus ingredientes antes de reintentar."
                    : i.entity === "plan"
                      ? "Revisa las dependencias y usa «Conservar mi edición» para reintentar el plan."
                      : i.entity === "recipe"
                        ? "Edita la receta en el recetario y guarda las correcciones. Después elige «Conservar mi edición» para volver a enviarla."
                        : "Corrige el nombre en Ingredientes o reemplaza el ingrediente en las recetas vinculadas antes de descartar el alta."}
              </p>
            )}
            {i.status !== "incompatible" &&
              (["local", i.remoteVersion ? "remote" : "discard"] as const)
                .filter(
                  (choice) =>
                    choice !== "local" ||
                    (i.entity !== "pantry" &&
                      (i.hasPayload || (!i.deleted && i.remoteVersion > 0))),
                )
                .map((choice) => (
                  <button
                    className={choice === "local" ? undefined : "secondary"}
                    key={choice}
                    onClick={() => {
                      if (
                        allowed(account) &&
                        confirm(
                          choice === "discard"
                            ? "¿Descartar «" +
                                i.local.split("\n")[0] +
                                "»? Se eliminarán la única copia local activa y todos sus cambios pendientes. No existe una versión en el servidor. Quedará una copia de recuperación sin enviar." +
                                (i.entity === "ingredient"
                                  ? " Las recetas vinculadas conservarán sus líneas y necesitarán un reemplazo."
                                  : "")
                            : "¿Resolver todas las ediciones pendientes de este elemento?",
                        )
                      )
                        void db
                          .resolve(
                            i.id,
                            choice === "local" && i.deleted
                              ? "restore"
                              : choice,
                            i,
                          )
                          .then(() => retry.current())
                          .catch((e) =>
                            setWarning(
                              e instanceof StaleResolution
                                ? "El elemento cambió. Revisa ambas versiones otra vez."
                                : explain(e),
                            ),
                          );
                    }}
                  >
                    {choice === "local"
                      ? i.deleted
                        ? "Restaurar explícitamente"
                        : "Conservar mi edición"
                      : choice === "discard"
                        ? i.entity === "shopping"
                          ? "Descartar producto local"
                          : i.entity === "plan"
                            ? "Descartar plan local"
                            : i.entity === "recipe"
                              ? "Descartar receta local"
                              : "Descartar ingrediente local"
                        : i.deleted
                          ? "Aceptar eliminación remota"
                          : "Aceptar versión del servidor"}
                  </button>
                ))}
          </section>
        ))}
      </div>
    </AppShell>
  );
}

const pageSize = 20;

function RecoveryArchive({ db, count }: { db: LocalStore; count: number }) {
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const pages = Math.ceil(count / pageSize);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        Copias locales sin enviar ({count}). Revisa el contenido antes de volver
        a editar.
      </summary>
      {open && (
        <>
          {pages > 1 && (
            <div className="grid gap-2">
              <p role="status">
                Página {page + 1} de {pages}
              </p>
              <button disabled={page === 0} onClick={() => setPage(page - 1)}>
                Página anterior
              </button>
              <button
                disabled={page + 1 >= pages}
                onClick={() => setPage(page + 1)}
              >
                Siguiente página
              </button>
            </div>
          )}
          <RecoveryPage key={page} db={db} page={page} />
        </>
      )}
    </details>
  );
}

function RecoveryPage({ db, page }: { db: LocalStore; page: number }) {
  const [copies, setCopies] = useState<string[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    // Recovery is append-only and ordered by its auto-incrementing primary key.
    const sub = liveQuery(() =>
      db.recovery
        .offset(page * pageSize)
        .limit(pageSize)
        .toArray(),
    ).subscribe({
      next: (rows) => setCopies(rows.map((row) => JSON.stringify(row))),
      error: (e) => setError(storageMessage(e)),
    });
    return () => sub.unsubscribe();
  }, [db, page]);
  if (error) return <p role="alert">{error}</p>;
  return copies.map((copy, index) => (
    <pre className="whitespace-pre-wrap break-all" key={index}>
      {copy}
    </pre>
  ));
}
