import { useEffect, useState, useRef } from "react";
import {
  Engine,
  StaleResolution,
  type Revision,
  LocalStore,
  liveQuery,
  scope,
  storageMessage,
  type State,
} from "@mise/sync";
import type { Access } from "@mise/validation";
import { allowed, grants, type Denial } from "./access";
import { request } from "./session";

const labels: Record<State, string> = {
  changed: "Cambio de cuenta",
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
  stop,
  logout,
  onChange,
  onInvalid,
}: {
  account: Access;
  stop: { current: () => void };
  logout: (db: LocalStore, count: number | null) => Promise<void>;

  onChange: () => void;
  onInvalid: (reason: Denial) => void;
}) {
  const reasons: Record<string, string> = {
    "invalid-data": "Los datos no son válidos.",
    "invalid-version": "La versión no es válida.",
    "too-large": "La operación supera el tamaño permitido.",
    "wrong-entity": "El identificador pertenece a otro tipo de elemento.",
    "id-reused": "El identificador de operación ya está en uso.",
    "restore-required": "El elemento fue eliminado.",
    "not-deleted": "El elemento ya está activo.",
    forbidden: "No tienes permiso para este cambio.",
    unsupported: "Actualiza Mise para continuar.",
  };
  const [db] = useState(() => new LocalStore(account));
  const [state, setState] = useState<State>("busy");
  const [warning, setWarning] = useState("");
  const [pending, setPending] = useState<number | null>(null);
  const [copies, setCopies] = useState<string[]>([]);
  const [issues, setIssues] = useState<
    (Revision & {
      id: string;
      local: string;
      remote: string;
      status: string;
      deleted: boolean;
      reason: string;
    })[]
  >([]);
  const retry = useRef<() => void>(() => {});
  const invalid = useRef(onInvalid);
  invalid.current = onInvalid;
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
      const display = (value: unknown) =>
        value ? JSON.stringify(value) : "Eliminado";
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
              local: display(draft ? draft.payload : e.op.payload),
              deleted: !!remote?.deletedAt,
              reason: e.result?.reason ?? "",
              remote: remote ? display(remote.payload) : "Sin datos",
            };
          }),
      );
      return {
        issues,
        count,
        copies: (await db.recovery.limit(20).toArray()).map((row) =>
          JSON.stringify(row),
        ),
      };
    }).subscribe({
      next: ({ issues, count, copies }) => {
        setCopies(copies);
        setPending(count);
        setIssues(issues);
      },
      error: fail,
    });
    const engine = new Engine(db, request, async (a) => {
      await grants.transaction("rw", grants.access, async () => {
        const current = await grants.access.get("active");
        if (
          !alive ||
          !current ||
          !allowed(account) ||
          !allowed(current) ||
          scope(current) !== scope(a)
        )
          throw new Error("Account changed");
        if (a.expiresAt !== current.expiresAt)
          await grants.access.put({ ...current, ...a }, "active");
      });
    });
    const control = engine.start((s, e) => {
      if (!alive) return;
      if (s === "auth" || s === "forbidden" || s === "missing")
        return invalid.current(s);
      try {
        if (s === "changed" || !allowed(account)) {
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
    stop.current = control.stop;
    retry.current = control.sync;
    return () => {
      alive = false;
      control.stop();
      sub.unsubscribe();
      db.close({ disableAutoOpen: false });
    };
  }, [db, stop, account]);
  return (
    <div className="grid gap-3">
      <div role="status">
        <strong>
          {state === "ready" && pending ? "Cambios pendientes" : labels[state]}
        </strong>
        <p>Pendientes: {pending ?? "…"}</p>
      </div>
      {warning && <p role="alert">{warning}</p>}
      {copies.length > 0 && (
        <details>
          <summary>
            Copias locales sin enviar. Revisa el contenido antes de volver a
            editar.
          </summary>
          {copies.map((copy, index) => (
            <pre className="whitespace-pre-wrap break-all" key={index}>
              {copy}
            </pre>
          ))}
        </details>
      )}
      {issues.length > 0 && <h3>Conflictos pendientes o cambios rechazados</h3>}
      {issues.map((i) => (
        <section key={i.id} className="grid gap-2">
          <strong>
            {i.status === "conflict"
              ? "Conflicto"
              : i.status === "incompatible"
                ? "Operación incompatible. Conserva los datos del navegador hasta disponer de una versión compatible."
                : "Rechazado"}
          </strong>
          <p>Local: {i.local}</p>
          <p>Servidor: {i.remote}</p>
          {i.reason && (
            <p>{reasons[i.reason] ?? "Revisa los datos de la operación."}</p>
          )}
          {i.status !== "incompatible" &&
            (["local", "remote"] as const).map((choice) => (
              <button
                key={choice}
                onClick={() => {
                  if (
                    confirm(
                      "¿Resolver todas las ediciones pendientes de este elemento?",
                    )
                  )
                    void db
                      .resolve(
                        i.id,
                        choice === "local" && i.deleted ? "restore" : choice,
                        i,
                      )
                      .then(() => retry.current())
                      .catch((e) =>
                        setWarning(
                          e instanceof StaleResolution
                            ? "El elemento cambió. Revisa ambas versiones otra vez."
                            : storageMessage(e),
                        ),
                      );
                }}
              >
                {choice === "local"
                  ? i.deleted
                    ? "Restaurar explícitamente"
                    : "Conservar mi edición"
                  : "Aceptar versión del servidor"}
              </button>
            ))}
        </section>
      ))}
      <button
        className="secondary"
        disabled={state === "busy"}
        onClick={() => {
          setWarning("");
          retry.current();
        }}
      >
        Sincronizar ahora
      </button>
      <button onClick={() => logout(db, pending)}>Cerrar sesión</button>
    </div>
  );
}
