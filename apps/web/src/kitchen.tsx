import { useLayoutEffect, useRef, useState } from "react";
import type { LocalStore } from "@mise/sync";
import {
  inviteCodeSchema,
  type SharingResponse,
} from "@mise/validation/sharing";
import { ApiError, WorkspaceError } from "./session";
import { command, describe, invalidCode } from "./sharing";
import { transition, TransitionBlocked } from "./kitchen-transition";
import { Icon } from "./shell";

type Props = {
  db: LocalStore;
  dirty: boolean;
  pending: number | null;
  sync: (signal: AbortSignal) => Promise<void>;
  refresh: (signal: AbortSignal) => Promise<void>;
  exclusive: (work: () => Promise<void>) => Promise<void>;
  rediscover: () => void;
  report: (message: string) => void;
};
type List = "members" | "invites";
type View = List | "home" | "rename" | "join" | "leave" | "issue" | "code";
const reference = (id: string) =>
  "Invitación n.º " +
  parseInt(id.replaceAll("-", "").slice(-10), 16)
    .toString()
    .padStart(13, "0")
    .replace(/(\d)(?=(\d{3})+$)/g, "$1 ");
const states = {
  used: "Utilizada",
  pending: "Disponible",
  expired: "Vencida",
  revoked: "Revocada",
};
const date = (value: string) =>
  new Date(value).toLocaleString("es", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const uncertain = (e: unknown) => !(e instanceof ApiError) || e.status >= 500;
function stale(e: unknown) {
  return (
    e instanceof ApiError &&
    ([401, 403].includes(e.status) ||
      (e.status === 409 &&
        (!(e instanceof WorkspaceError) || e.reason === "stale-membership")))
  );
}

export default function Kitchen({
  db,
  dirty,
  pending,
  sync,
  refresh,
  exclusive,
  rediscover,
  report,
}: Props) {
  const account = db.account;
  const { workspace } = account;
  const active = workspace.sharingMode === "active";
  const owner = workspace.role === "OWNER";
  const [view, show] = useState<View>("home");
  const unavailable =
    workspace.sharingMode === "closed" ||
    (!active && ["rename", "issue", "join", "code"].includes(view));
  const [online, connect] = useState(navigator.onLine);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [message, tell] = useState("");
  const [expected, expect] = useState(workspace.name);
  const [name, rename] = useState(expected);
  const [members, setMembers] = useState<SharingResponse<"members">>();
  const [invites, setInvites] = useState<SharingResponse<"invites">>();
  const [issued, setIssued] = useState<SharingResponse<"issue">>();
  const [preview, setPreview] = useState<SharingResponse<"preview">>();
  const [code, setCode] = useState("");
  const root = useRef<HTMLElement>(null);
  const controller = useRef<AbortController | null>(null);
  const key = "mise-emission-" + workspace.membershipId;
  const [lost, identify] = useState(() => sessionStorage.getItem(key));
  const unsaved =
    (view === "rename" && name !== expected) || (view === "join" && !!code);
  useLayoutEffect(() => {
    const current = new AbortController();
    controller.current = current;
    const update = () => connect(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      current.abort();
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useLayoutEffect(() => {
    root.current?.closest("dialog")?.scrollTo(0, 0);
    root.current?.focus({ preventScroll: true });
  }, [view, preview, error]);
  useLayoutEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  function check() {
    controller.current!.signal.throwIfAborted();
    db.assertActive();
    if (!root.current?.closest("dialog")?.open)
      throw new DOMException("Closed", "AbortError");
    if (!navigator.onLine)
      throw new TransitionBlocked(
        "Necesitas conexión para administrar la cocina.",
      );
  }
  function go(next: View) {
    show(next);
    fail("");
    tell("");
    setCode("");
    setPreview(undefined);
    setIssued(undefined);
    if (next === "rename") {
      expect(workspace.name);
      rename(workspace.name);
    }
  }
  function run(work: (signal: AbortSignal) => Promise<unknown>) {
    if (busy) return;
    const signal = controller.current!.signal;
    wait(true);
    fail("");
    tell("");
    void Promise.resolve()
      .then(() => {
        check();
        return work(signal);
      })
      .catch((e) => {
        if (signal.aborted) return;
        if (stale(e)) return rediscover();
        fail(describe(e));
      })
      .finally(() => {
        if (!signal.aborted) wait(false);
      });
  }
  async function page(
    list: List,
    signal: AbortSignal,
    cursor?: string,
    removed?: string,
  ): Promise<boolean> {
    const params = cursor ? { cursor } : {};
    try {
      if (list === "members") {
        const result = await command(account, "members", params, signal);
        check();
        if (
          !cursor &&
          owner &&
          result.items.some((m) => !m.isSelf) !==
            account.workspace.hasOtherMembers
        ) {
          await refresh(signal);
          check();
        }
        setMembers(result);
        return (
          !result.nextCursor &&
          !result.items.some((m) => m.membershipId === removed)
        );
      } else {
        const result = await command(account, "invites", params, signal);
        check();
        setInvites(result);
        const id = sessionStorage.getItem(key);
        if (
          id &&
          result.items.some((i) => i.id === id && i.state !== "pending")
        )
          remember(null);
        return result.items.some(
          (i) => i.id === removed && i.state === "revoked",
        );
      }
    } catch (e) {
      if (cursor && e instanceof ApiError && e.status === 410) {
        check();
        return page(list, signal);
      }
      throw e;
    }
  }
  function open(list: List) {
    go(list);
    setMembers(undefined);
    setInvites(undefined);
    run((signal) => page(list, signal));
  }
  function remember(id: string | null) {
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
    identify(id);
  }
  function issue() {
    if (
      lost &&
      !confirm(
        "Quedó una emisión sin confirmar. ¿Revisaste la lista y quieres reemplazar la referencia guardada?",
      )
    )
      return;
    run(async (signal) => {
      const id = crypto.randomUUID();
      remember(id);
      try {
        const result = await command(
          account,
          "issue",
          { id, confirmShare: true },
          signal,
        );
        check();
        if (result.id !== id) throw new Error();
        remember(null);
        go("code");
        setIssued(result);
      } catch (e) {
        if (
          !uncertain(e) &&
          !(e instanceof WorkspaceError && e.reason === "already-issued")
        ) {
          remember(null);
          throw e;
        }
        check();
        go("invites");
        setInvites(undefined);
        await page("invites", signal);
      }
    });
  }
  function updateName() {
    run(async (signal) => {
      let problem: unknown;
      try {
        await command(
          account,
          "rename",
          { expectedName: expected, name: name.trim() },
          signal,
        );
      } catch (e) {
        if (
          !uncertain(e) &&
          !(e instanceof WorkspaceError && e.reason === "name-changed")
        )
          throw e;
        problem = e;
      }
      check();
      await refresh(signal);
      check();
      if (account.workspace.name === name.trim()) {
        go("home");
        tell("Nombre actualizado.");
      } else {
        expect(account.workspace.name);
        fail(describe(problem));
      }
    });
  }
  function remove(list: List, id: string, label: string) {
    if (
      !confirm(
        list === "members"
          ? "¿Retirar el acceso de " +
              label +
              "? Sus aportes se conservarán. Si está sin conexión, podrá conservar acceso temporalmente."
          : "¿Revocar esta invitación? El código dejará de funcionar.",
      )
    )
      return;
    run(async (signal) => {
      let problem: unknown;
      try {
        if (list === "members")
          await command(account, "remove", { targetMembershipId: id }, signal);
        else await command(account, "revoke", { inviteId: id }, signal);
      } catch (e) {
        if (!uncertain(e) && !(e instanceof ApiError && e.status === 404))
          throw e;
        problem = e;
      }
      check();
      if (list === "members") {
        setMembers(undefined);
        await refresh(signal);
        check();
        if (account.workspace.sharingMode === "closed") {
          go("home");
          tell("Acceso retirado.");
          return;
        }
      } else {
        go("invites");
        setInvites(undefined);
        if (!problem && id === lost) remember(null);
      }
      const confirmed = await page(list, signal, undefined, id);
      if (problem && !confirmed)
        fail(
          "Se actualizó la lista. Comprueba el estado antes de repetir la operación.",
        );
      else
        tell(list === "members" ? "Acceso retirado." : "Invitación revocada.");
    });
  }
  function change() {
    const joining = view === "join";
    if (joining && !preview) return;
    report("");
    run(async (signal) => {
      await sync(signal);
      check();
      if (joining && account.workspace.hasOtherMembers)
        throw new TransitionBlocked("Tu cocina ya tiene miembros.");
      await exclusive(() =>
        transition(
          db,
          check,
          rediscover,
          async () => {
            if (joining && preview)
              await command(account, "accept", {
                code,
                inviteId: preview.inviteId,
                expectedName: preview.name,
                confirmJoin: true,
                revokeOwnInvites: true,
              });
            else await command(account, "leave", { confirmLeave: true });
            report(
              joining
                ? "Te uniste a la cocina."
                : "Saliste de la cocina compartida.",
            );
          },
          (e) =>
            report(
              uncertain(e)
                ? "Se perdió la respuesta. Verifica la cocina activa antes de repetir la operación."
                : describe(e),
            ),
        ),
      );
    });
  }
  const list = view === "members" || view === "invites" ? view : null;
  const cursor = list === "members" ? members?.nextCursor : invites?.nextCursor;
  return (
    <section
      className="kitchen"
      data-view={view}
      ref={root}
      tabIndex={-1}
      data-editing={busy || unsaved || issued ? true : undefined}
      data-unsaved={unsaved || undefined}
    >
      <div className="kitchen-card">
        <Icon name="bowl" />
        <div>
          <small>
            {owner ? "Titular" : "Miembro"} ·{" "}
            {workspace.hasOtherMembers || !owner ? "Compartida" : "Personal"}
          </small>
          <h3 className="kitchen-name">{workspace.name}</h3>
        </div>
      </div>
      {!owner && (
        <small>
          Acceso sin conexión hasta el {date(account.grantExpiresAt)}.
        </small>
      )}
      {!online && (
        <p role="status">
          Sin conexión. Puedes seguir trabajando. Conéctate para administrar tu
          cocina.
        </p>
      )}
      {busy && <p role="status">Comprobando…</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {unavailable && <p>Esta acción ya no está disponible.</p>}
      <fieldset
        hidden={unavailable}
        disabled={busy || !online || unavailable}
        className={unavailable ? "hidden" : "grid gap-3"}
      >
        {view === "home" && (
          <>
            <button onClick={() => open("members")}>Ver miembros</button>
            {owner ? (
              <>
                {active && (
                  <button className="secondary" onClick={() => go("rename")}>
                    Renombrar cocina
                  </button>
                )}
                <button className="secondary" onClick={() => open("invites")}>
                  Invitaciones
                </button>
                {active &&
                  (workspace.hasOtherMembers ? (
                    <p>
                      Para unirte a otra cocina, primero deben salir los
                      miembros de la tuya o debes retirarles el acceso.
                    </p>
                  ) : (
                    <button className="secondary" onClick={() => go("join")}>
                      Unirme con código
                    </button>
                  ))}
              </>
            ) : (
              <button className="danger" onClick={() => go("leave")}>
                Abandonar cocina
              </button>
            )}
          </>
        )}
        {view === "rename" && (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              updateName();
            }}
          >
            <label>
              Nombre de la cocina
              <input
                required
                maxLength={100}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            <button disabled={!name.trim() || name.trim() === expected}>
              Guardar nombre
            </button>
          </form>
        )}
        {view === "members" && (
          <>
            <h3>Miembros</h3>
            {members?.items.map((m) => (
              <div className="kitchen-row" key={m.membershipId}>
                <div>
                  <strong>
                    {m.name}
                    {m.isSelf && " (tú)"}
                  </strong>
                  <br />
                  <small>{m.role === "OWNER" ? "Titular" : "Miembro"}</small>
                </div>
                {owner && !m.isSelf && m.role === "MEMBER" && (
                  <button
                    className="danger"
                    aria-label={"Expulsar a " + m.name}
                    onClick={() => remove("members", m.membershipId, m.name)}
                  >
                    Expulsar
                  </button>
                )}
              </div>
            ))}
          </>
        )}
        {view === "invites" && (
          <>
            <h3>Invitaciones</h3>
            {lost && (
              <p role="alert">
                No se recuperó el código de la solicitud {reference(lost)}.
                Busca esa referencia y revócala si está disponible antes de
                generar otro.
              </p>
            )}
            {active && (
              <button onClick={() => go("issue")}>Nueva invitación</button>
            )}
            {invites && !invites.items.length && (
              <p>Todavía no hay invitaciones.</p>
            )}
            {invites?.items.map((i) => (
              <div className="kitchen-row" key={i.id}>
                <div>
                  <strong>
                    {states[i.state]} · {reference(i.id)}
                  </strong>
                  <br />
                  <small>
                    Creada el {date(i.createdAt)}
                    {i.state === "pending" && (
                      <>
                        <br />
                        Vence el {date(i.expiresAt)}
                      </>
                    )}
                  </small>
                </div>
                {i.state === "pending" && (
                  <button
                    className="danger"
                    aria-label={"Revocar " + reference(i.id)}
                    onClick={() => remove("invites", i.id, "")}
                  >
                    Revocar
                  </button>
                )}
              </div>
            ))}
          </>
        )}
        {list && (
          <div className="flex gap-2">
            <button className="secondary" onClick={() => open(list)}>
              Actualizar lista
            </button>
            {cursor && (
              <button
                onClick={() => run((signal) => page(list, signal, cursor))}
              >
                Siguiente página
              </button>
            )}
          </div>
        )}
        {view === "issue" && (
          <>
            <h3>Invita a alguien de confianza</h3>
            <p>
              Podrá ver el historial sincronizado y ver, editar o eliminar
              recetas, borradores, planes y compras.
            </p>
            <p>
              Tu archivo de recuperación, sesiones y credenciales quedan fuera.
              El código no sustituye la autorización de tu cuenta de Google en
              Mise.
            </p>
            <strong>Un solo uso · Válido por 24 horas</strong>
            <button onClick={issue}>Generar código</button>
          </>
        )}
        {view === "code" && issued && (
          <>
            <h3>Tu código de invitación</h3>
            <code>{issued.code}</code>
            <small>
              Vence el {date(issued.expiresAt)}. Solo se muestra ahora. El canal
              que elijas puede guardar una copia.
            </small>
            <button
              onClick={() =>
                run(async () => {
                  try {
                    await navigator.clipboard.writeText(issued.code);
                    tell("Código copiado.");
                  } catch {
                    fail(
                      "No se pudo copiar. Selecciona el código y cópialo manualmente.",
                    );
                  }
                })
              }
            >
              Copiar código
            </button>
            {typeof navigator.share === "function" && (
              <button
                className="secondary"
                onClick={() =>
                  run(async () => {
                    try {
                      await navigator.share({ text: issued.code });
                    } catch (e) {
                      if (!(
                        e instanceof DOMException && e.name === "AbortError"
                      ))
                        fail(
                          "No se pudo compartir. Copia el código manualmente.",
                        );
                    }
                  })
                }
              >
                Compartir
              </button>
            )}
            <button
              className="danger"
              onClick={() => remove("invites", issued.id, "")}
            >
              Revocar invitación
            </button>
          </>
        )}
        {view === "join" && !preview && (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!inviteCodeSchema.safeParse(code).success) {
                fail(invalidCode);
                return;
              }
              run(async (signal) => {
                const result = await command(
                  account,
                  "preview",
                  { code },
                  signal,
                );
                check();
                setPreview(result);
              });
            }}
          >
            <label>
              Código de invitación
              <input
                required
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <small>
              26 caracteres en mayúsculas y números del 2 al 7, sin espacios.
            </small>
            <button>Previsualizar cocina</button>
          </form>
        )}
        {(view === "leave" || preview) && (
          <>
            {preview ? (
              <>
                <h3>Unirme a «{preview.name}»</h3>
                <small>
                  Invitación válida hasta el {date(preview.expiresAt)}
                </small>
                <p>
                  Tu cocina quedará inactiva, sin trasladar datos. La
                  recuperarás al salir.
                </p>
                <strong>
                  {preview.revokesPending
                    ? "Tienes invitaciones pendientes. "
                    : ""}
                  Se revocarán todos tus códigos pendientes.
                </strong>
              </>
            ) : (
              <>
                <h3>¿Abandonar esta cocina?</h3>
                <p>
                  Recuperarás tu cocina original. Tus aportes quedarán aquí.
                  Para volver necesitarás otra invitación.
                </p>
              </>
            )}
            <p>
              Sincroniza tus otros equipos. Los cambios locales no se trasladan.{" "}
              {preview
                ? "El archivo de recuperación de tu cocina quedará inaccesible mientras esté inactiva."
                : "Dejarás de tener acceso al archivo de recuperación de esta membresía."}
            </p>
            {dirty ? (
              <p role="alert">
                Guarda o cancela el formulario abierto antes de continuar.
              </p>
            ) : (
              <small>
                {pending ? pending + " cambios pendientes. " : ""}
                Sincronizaremos antes de continuar.
              </small>
            )}
            {!!pending && !dirty && (
              <button
                className="secondary"
                onClick={() =>
                  run(async (signal) => {
                    await sync(signal);
                    check();
                    tell(
                      (await db.outbox.count())
                        ? "Revisa los cambios que requieren tu atención."
                        : "Sincronización completada.",
                    );
                  })
                }
              >
                Sincronizar antes de continuar
              </button>
            )}
            <button
              className={preview ? undefined : "confirm-danger"}
              disabled={dirty || pending === null}
              onClick={change}
            >
              {preview ? "Confirmar incorporación" : "Confirmar salida"}
            </button>
          </>
        )}
      </fieldset>
      {view !== "home" && (
        <button
          disabled={busy}
          className="secondary"
          onClick={() => {
            if (
              !unsaved ||
              confirm("¿Descartar los cambios sin guardar de Mi cocina?")
            )
              go("home");
          }}
        >
          Volver a Mi cocina
        </button>
      )}
    </section>
  );
}
