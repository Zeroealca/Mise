import { useContext, useEffect, useRef, useState } from "react";
import {
  commitImport,
  exportBackup,
  maxBackup,
  preview,
  type LocalStore,
} from "@mise/sync";
import { allowed, AuthorizationLifetime } from "./access";
export default function BackupPanel({
  db,
  pending,
}: {
  db: LocalStore;
  pending: number | null;
}) {
  const [batch, set] = useState<Awaited<ReturnType<typeof preview>>>();
  const [busy, wait] = useState(false);
  const [message, tell] = useState("");
  const lifetime = useContext(AuthorizationLifetime);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const authorized = () =>
    mounted.current &&
    !!lifetime &&
    !lifetime.aborted &&
    allowed(db.account) &&
    db.account.workspace.role === "OWNER";
  async function run(
    action: "exportar" | "importar",
    work: () => Promise<void>,
  ) {
    wait(true);
    tell("");
    set(undefined);
    try {
      if (!authorized()) throw new Error();
      await work();
    } catch (error) {
      const reason =
        error instanceof RangeError &&
        ["10 MB", "5000 registros"].includes(error.message)
          ? "Se superó el límite de " + error.message + "."
          : "Revisa la sesión, el formato, el espacio y las referencias.";
      tell(
        "No se pudo " +
          action +
          " el respaldo. " +
          reason +
          (action === "importar" ? " No se importaron cambios." : ""),
      );
    } finally {
      wait(false);
    }
  }
  if (!authorized()) return null;
  return (
    <section
      className="grid gap-2 backup-panel"
      data-editing={busy || !!batch || undefined}
    >
      <p>
        Copia privada de {db.account.workspace.name} con los datos locales
        guardados y visibles. No incluye sesiones, bajas, compras de planes
        eliminados, recuperación ni versiones remotas en conflicto.
      </p>
      {!!pending && (
        <strong>
          Hay {pending} operaciones pendientes o en conflicto. La cola y su
          historial no se exportan.
        </strong>
      )}
      <button
        disabled={busy}
        onClick={() =>
          void run("exportar", async () => {
            const text = await exportBackup(db);
            if (!authorized()) throw new Error();
            const link = document.createElement("a");
            link.href = URL.createObjectURL(
              new Blob([text], { type: "application/json" }),
            );
            link.download = "mise.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
          })
        }
      >
        Exportar JSON
      </button>
      {db.account.workspace.role === "OWNER" && (
        <label>
          Importar JSON (10 MB, 5000 registros)
          <input
            type="file"
            accept=".json"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file)
                void run("importar", async () => {
                  if (file.size > maxBackup) throw new RangeError("10 MB");
                  const plan = await preview(
                    db,
                    new TextDecoder("utf-8", { fatal: true }).decode(
                      await file.arrayBuffer(),
                    ),
                  );
                  if (authorized()) set(plan);
                });
            }}
          />
        </label>
      )}
      {batch && (
        <>
          <p>
            Se crearán copias con identificadores nuevos. Repetir la importación
            duplica datos. Los ingredientes coincidentes se renombran. La
            sincronización posterior puede tener conflictos.
          </p>
          {Object.entries({
            ingredient: "Ingredientes",
            recipe: "Recetas",
            plan: "Planes",
            shopping: "Productos",
            pantry: "Movimientos de despensa",
          }).map(([key, label]) => (
            <p key={key}>
              {label} ·{" "}
              {batch.rows.filter((r) => !r.archive && r.entity === key).length}
            </p>
          ))}
          <p>
            Referencias históricas de alta y baja ·{" "}
            {batch.rows.filter((r) => r.archive).length}
          </p>
          {batch.renamed.length > 0 && (
            <p>Renombrados · {batch.renamed.join(", ")}</p>
          )}
          <details>
            <summary>Revisar datos</summary>
            <ul>
              {batch.rows
                .filter((r) => !r.archive)
                .map((r) => (
                  <li key={r.id}>{String(r.data.name)}</li>
                ))}
            </ul>
          </details>
          <button
            disabled={busy || !batch.rows.length}
            onClick={() =>
              void run("importar", async () => {
                await commitImport(batch, authorized);
                tell("Copias guardadas localmente.");
              })
            }
          >
            Confirmar importación
          </button>
          <button className="secondary" onClick={() => set(undefined)}>
            Cancelar importación
          </button>
        </>
      )}
      <p role="status">{busy ? "Procesando…" : message}</p>
    </section>
  );
}
