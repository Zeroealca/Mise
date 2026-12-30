/// <reference types="vite-plugin-pwa/client" />
import { prepareShell, applyUpdate, checking } from "./updates";
import { deadline, scope, storageMessage, type LocalStore } from "@mise/sync";
import {
  AuthorizationLifetime,
  block,
  channel,
  gateKey,
  invalidate,
  loadAccess,
  stillPublished,
  allowed,
  type Denial,
} from "./access";
import { SyncPanel } from "./sync-panel";
import {
  StrictMode,
  useLayoutEffect,
  useRef,
  useEffect,
  useState,
  lazy,
  Suspense,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, useLocation } from "react-router";
import "./styles.css";

import { redirectFor, ApiError, type SessionState } from "./session";

const AuthForm = lazy(async () => ({
  default: (await import("./auth-form")).AuthForm,
}));

const messages: Record<string, string> = {
  validationUnavailable:
    "No se pudo validar la actualización. Comprueba la conexión y reintenta en unos minutos. Tus cambios se conservan.",
  update:
    "Conéctate para completar la actualización de Mise. Tus datos y cambios guardados se conservan.",
  grantExpired:
    "El acceso sin conexión a la cocina compartida venció. Conéctate para verificar tu acceso. Tus cambios se conservan.",
  invalid: "No se pudo verificar la solicitud. Reintenta sin borrar tus datos.",
  closing:
    "Acceso local bloqueado. Conéctate para terminar de cerrar la sesión.",
  auth: "Sesión que requiere autenticación. Vuelve a iniciar sesión.",
  forbidden: "Acceso prohibido. Revisa los permisos del espacio.",
  missing: "El espacio no está disponible o ya no tienes acceso.",
  upgrade:
    "Actualiza Mise para seguir sincronizando. Guarda tus ediciones y pulsa «Actualizar Mise». Se conservaron los cambios.",
  offline: "Sin conexión. El primer acceso requiere conexión.",
  expired:
    "Tu sesión venció. Vuelve a iniciar sesión para acceder a tus datos.",
};
function Account() {
  const [state, setState] = useState<SessionState>({ kind: "loading" });
  const [lifetime, setLifetime] = useState<AbortSignal | null>(null);
  const [outcome, setOutcome] = useState<{
    context: string;
    membership?: string;
    message: string;
  }>();
  const [message, setMessage] = useState("");
  const [attempt, retry] = useState(0);
  const { pathname } = useLocation();
  const stop = useRef<() => void>(() => {});
  const manual = useRef(false);
  const current = useRef<AbortController | null>(null);
  // React owns the portal children. Only the portal host changes parents.
  // Detaching it also removes uncontrolled form fields from the document.
  const [host] = useState(() => document.createElement("div"));
  const outlet = useRef<HTMLElement>(null);
  const suspended = useRef(false);
  const restoration = useRef(0);
  useLayoutEffect(() => {
    if (state.kind !== "active" || suspended.current) return;
    outlet.current?.prepend(host);
    return () => host.remove();
  }, [host, lifetime, state.kind, pathname]);
  function hide() {
    restoration.current++;
    current.current?.abort();
    stop.current();
    // Remove inputs, dialogs and deferred views in this event, before a
    // mutation observer or the back/forward cache can snapshot the old DOM.
    const clear = () => setState({ kind: "loading" });
    if (state.kind === "active") flushSync(clear);
    else clear();
  }
  function refresh() {
    hide();
    setMessage("");
    retry((n) => n + 1);
  }
  function fail(reason: string) {
    hide();
    setMessage(messages[reason] ?? reason);
    setState({ kind: "unavailable" });
  }
  async function deny(reason: Denial) {
    // Transport incompatibility does not revoke another tab's local grant.
    if (reason === "upgrade") return fail(reason);
    setOutcome(undefined);
    hide();
    try {
      await invalidate(reason);
    } catch (e) {
      fail(storageMessage(e));
      return;
    }
    if (reason === "closing" || reason === "auth") {
      refresh();
      if (reason === "auth") setMessage(messages.auth!);
    } else fail(reason);
  }
  useEffect(() => {
    if (!navigator.locks) {
      fail(
        "Necesitas Web Locks en HTTPS o localhost para acceder de forma segura.",
      );
      return;
    }
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    const allowRetry = manual.current;
    manual.current = false;
    void loadAccess(signal, allowRetry)
      .catch((error) => {
        // A grant can change between discovery and the owner recovery snapshot.
        if (
          error instanceof ApiError &&
          error.status === 409 &&
          !signal.aborted
        )
          return loadAccess(signal, true);
        throw error;
      })
      .then((result) => {
        if (signal.aborted) return;

        if (result.kind === "active" && !allowed(result)) {
          refresh();
          return;
        }
        if (result.kind === "active") {
          setOutcome((old) =>
            old?.context === result.context &&
            (!old.membership ||
              old.membership === result.workspace.membershipId)
              ? { ...old, membership: result.workspace.membershipId }
              : undefined,
          );
          setLifetime(signal);
          setMessage("");
        }
        setState(result);
      })
      .catch((e) => {
        if (signal.aborted) return;
        if (e instanceof ApiError) {
          if (e.status === 400) return fail("invalid");
          if (e.status === 409)
            return fail(
              "Cambió tu acceso a la cocina. Vuelve a verificarlo para continuar.",
            );
          if (e.status >= 500 || e.status === 429)
            return fail("Servidor temporalmente no disponible");
          void deny(
            e.status === 426
              ? "upgrade"
              : e.status === 403
                ? "forbidden"
                : "missing",
          );
          return;
        }
        if (e instanceof Error && e.name === "AbortError") {
          refresh();
          return;
        }
        fail(
          e instanceof Error && Object.hasOwn(messages, e.message)
            ? e.message
            : e instanceof TypeError ||
                (e instanceof DOMException && e.name === "TimeoutError")
              ? "Servidor temporalmente no disponible"
              : storageMessage(e),
        );
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (e.key !== gateKey && e.key !== null) return;
      if (e.newValue === "auth") {
        fail("auth");
        return;
      }
      if (e.newValue === "checking") {
        refresh();
        return;
      }
      if (e.newValue === "forbidden" || e.newValue === "missing") {
        fail(e.newValue);
        return;
      }
      refresh();
    };
    const broadcast = (e: MessageEvent) => {
      if (e.data === "auth" || e.data === "forbidden" || e.data === "missing")
        fail(e.data);
      else refresh();
    };
    const online = () => {
      if (state.kind === "unavailable") refresh();
    };
    const resume = () => {
      if (state.kind !== "active") return;
      try {
        if (!allowed(state)) refresh();
      } catch (e) {
        fail(storageMessage(e));
      }
    };
    let profileTrigger: HTMLElement | null = null;
    const leave = (e: PageTransitionEvent) => {
      if (!e.persisted) return hide();
      restoration.current++;
      suspended.current = true;
      const profile = host.querySelector<HTMLDialogElement>(
        'dialog[aria-labelledby="profile-title"][open]',
      );
      profileTrigger = null;
      if (profile) {
        profile.close();
        profileTrigger = host.querySelector<HTMLElement>(".avatar");
      }
      host.remove();
      resume();
    };
    const show = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      if (state.kind !== "active") {
        suspended.current = false;
        refresh();
        return;
      }
      const attempt = ++restoration.current;
      const signal = current.current?.signal;
      // A pageshow on its own must not reset an editor. Keep a parked
      // portal outside the document until its original grant is verified.
      const parked = !host.isConnected;
      suspended.current = false;
      try {
        if (!allowed(state)) return refresh();
      } catch (error) {
        return fail(storageMessage(error));
      }
      void stillPublished(state)
        .then((ok) => {
          if (attempt !== restoration.current || signal?.aborted) return;
          if (!ok || !allowed(state)) return refresh();
          if (parked) {
            outlet.current?.prepend(host);
            if (
              document.activeElement === document.body &&
              profileTrigger?.isConnected
            )
              profileTrigger.focus({ preventScroll: true });
            profileTrigger = null;
          }
        })
        .catch((error) => {
          if (attempt === restoration.current && !signal?.aborted)
            fail(storageMessage(error));
        });
    };
    window.cookieStore?.addEventListener("change", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("storage", changed);
    channel?.addEventListener("message", broadcast);
    window.addEventListener("online", online);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", show);
    document.addEventListener("visibilitychange", resume);
    const timer =
      state.kind === "active"
        ? setTimeout(
            refresh,
            Math.min(2147483647, Math.max(0, deadline(state) - Date.now())),
          )
        : undefined;
    return () => {
      clearTimeout(timer);
      window.cookieStore?.removeEventListener("change", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("storage", changed);
      channel?.removeEventListener("message", broadcast);
      window.removeEventListener("online", online);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", show);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [state]);
  async function logout(db: LocalStore, count: number | null, dirty: boolean) {
    if (state.kind !== "active" || scope(state) !== scope(db.account)) return;
    const warnings = [];
    if (dirty)
      warnings.push("Se descartarán los cambios sin guardar del formulario.");
    if (count !== 0)
      warnings.push(
        (count === null
          ? "Puede haber cambios pendientes."
          : count === 1
            ? "Queda 1 cambio pendiente."
            : "Quedan " + count + " cambios pendientes.") +
          " Los cambios ya guardados se conservarán en este dispositivo.",
      );
    if (warnings.length && !confirm([...warnings, "¿Cerrar sesión?"].join(" ")))
      return;
    await deny("closing");
  }
  const redirect = redirectFor(state, pathname);
  if (redirect) return <Navigate replace to={redirect} />;
  if (state.kind === "active")
    return (
      <section ref={outlet}>
        {createPortal(
          <AuthorizationLifetime.Provider value={lifetime}>
            <SyncPanel
              key={scope(state) + state.context}
              onRenew={(fresh) => {
                if (lifetime && !lifetime.aborted && allowed(state))
                  setState((old) =>
                    old === state ? { ...state, ...fresh } : old,
                  );
              }}
              changedKitchen={!!state.changedKitchen}
              account={state}
              logout={logout}
              stop={stop}
              onChange={() => {
                hide();
                try {
                  if (allowed(state)) {
                    block("checking");
                  }
                  refresh();
                } catch (e) {
                  fail(storageMessage(e));
                }
              }}
              onResult={(message) =>
                setOutcome({ context: state.context, message })
              }
              outcome={
                outcome?.context === state.context ? outcome.message : ""
              }
              onInvalid={deny}
            />
          </AuthorizationLifetime.Provider>,
          host,
        )}
        {message && <p role="alert">{message}</p>}
      </section>
    );
  if (state.kind === "guest")
    return (
      <>
        {message && <p role="alert">{message}</p>}
        <Suspense fallback={<p role="status">Cargando formulario…</p>}>
          <AuthForm
            key={pathname}
            signup={pathname === "/registro"}
            googleOnly={state.googleOnly}
            google={state.google}
            refresh={refresh}
          />
        </Suspense>
      </>
    );
  if (state.kind === "unavailable")
    return (
      <section>
        <p role="alert">{message || "Servidor temporalmente no disponible"}</p>
        <button
          onClick={() => {
            manual.current = true;
            refresh();
          }}
        >
          Reintentar
        </button>
      </section>
    );
  return <LoadingAccess />;
}
function LoadingAccess() {
  const [slow, show] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => show(true), 3000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p role="status">
      {slow
        ? "El servidor puede estar iniciándose. Espera hasta dos minutos. Si la espera continúa, comprueba tu conexión."
        : "Comprobando sesión…"}
    </p>
  );
}

function Welcome() {
  const [ready, setReady] = useState(false);
  const [waiting, setWaiting] = useState("");
  useEffect(() => {
    if (!waiting) return;
    const bar = document.querySelector(".update-bar");
    if (!bar) return;
    const style = document.documentElement.style;
    const observer = new ResizeObserver(() =>
      style.setProperty(
        "--update-height",
        bar.getBoundingClientRect().height + "px",
      ),
    );
    observer.observe(bar);
    return () => {
      observer.disconnect();
      style.removeProperty("--update-height");
    };
  }, [waiting]);
  useEffect(() => {
    void prepareShell(() => {
      setWaiting("");
      setReady(true);
    }, setWaiting);
  }, []);
  return (
    <main className="grid min-h-dvh content-center justify-items-center  p-6 text-center ">
      <svg
        aria-hidden="true"
        className="mx-auto mb-5 size-16 "
        viewBox="0 0 64 64"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 32h52c-2 15-12 23-26 23S8 47 6 32ZM21 56h22M20 24c-7-7 6-10 0-17m12 17c-7-7 6-10 0-17m12 17c-7-7 6-10 0-17" />
      </svg>
      <h1 className="font-serif text-6xl tracking-tight">Mise</h1>
      <p className="mt-3 text-lg">Todo en su lugar</p>
      <div className="mt-7 w-full max-w-sm rounded-3xl p-6 text-left entry wrap-anywhere">
        {waiting && (
          <aside className="update-bar">
            <span role="status">{waiting}</span>
            <button
              disabled={waiting === checking}
              onClick={() => void applyUpdate(setWaiting)}
            >
              Actualizar Mise
            </button>
          </aside>
        )}
        {ready ? <Account /> : !waiting && <LoadingAccess />}
      </div>
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");
if (import.meta.env.VITE_MISE_REVISION)
  root.dataset.revision = import.meta.env.VITE_MISE_REVISION;
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <Welcome />
    </BrowserRouter>
  </StrictMode>,
);
