/// <reference types="vite-plugin-pwa/client" />
import { registerSW } from "virtual:pwa-register";
import { scope, storageMessage, type LocalStore } from "@mise/sync";
import {
  AuthorizationLifetime,
  channel,
  gateKey,
  invalidate,
  loadAccess,
  allowed,
  type Denial,
} from "./access";
import { SyncPanel } from "./sync-panel";
import { StrictMode, useRef, useEffect, useState, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, useLocation } from "react-router";
import "./styles.css";

import { redirectFor, ApiError, type SessionState } from "./session";

const AuthForm = lazy(async () => ({
  default: (await import("./auth-form")).AuthForm,
}));

let reloading = false;
function reloadOnce() {
  if (reloading) return;
  reloading = true;
  location.reload();
}
async function activateUpdate() {
  const registration = await navigator.serviceWorker.getRegistration();
  const worker = registration?.waiting ?? registration?.installing;
  if (!worker) {
    if (registration?.active) reloadOnce();
    return;
  }
  // A waiting worker can be classified as external after a navigation.
  // Observe native activation too, without depending on Workbox event flags.
  const activated = () => {
    if (worker.state === "activated") reloadOnce();
  };
  worker.addEventListener("statechange", activated);
  navigator.serviceWorker.addEventListener("controllerchange", reloadOnce, {
    once: true,
  });
  worker.postMessage({ type: "SKIP_WAITING" });
  activated();
}
registerSW({
  onNeedReload: reloadOnce,
  onNeedRefresh() {
    if (
      confirm(
        "Hay una nueva versión de Mise. Los cambios guardados se conservarán. ¿Actualizar ahora?",
      )
    )
      void activateUpdate();
  },
});
const messages: Record<string, string> = {
  closing:
    "Acceso local bloqueado. Conéctate para terminar de cerrar la sesión.",
  auth: "Sesión que requiere autenticación. Vuelve a iniciar sesión.",
  forbidden: "Acceso prohibido. Revisa los permisos del espacio.",
  missing: "El espacio no está disponible o ya no tienes acceso.",
  upgrade:
    "Actualiza Mise para seguir sincronizando. Se conservaron los cambios.",
  offline: "Sin conexión. El primer acceso requiere conexión.",
  expired:
    "Tu sesión venció. Vuelve a iniciar sesión para acceder a tus datos.",
};
function Account() {
  const [state, setState] = useState<SessionState>({ kind: "loading" });
  const [lifetime, setLifetime] = useState<AbortSignal | null>(null);
  const [message, setMessage] = useState("");
  const [attempt, retry] = useState(0);
  const { pathname } = useLocation();
  const stop = useRef<() => void>(() => {});
  const manual = useRef(false);
  const current = useRef<AbortController | null>(null);
  function hide() {
    current.current?.abort();
    stop.current();
    setState({ kind: "loading" });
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
      .then((result) => {
        if (signal.aborted) return;

        if (result.kind === "active" && !allowed(result)) {
          refresh();
          return;
        }
        if (result.kind === "active") {
          setLifetime(signal);
          setMessage("");
        }
        setState(result);
      })
      .catch((e) => {
        if (signal.aborted) return;
        if (e instanceof ApiError) {
          void deny(e.status === 403 ? "forbidden" : "missing");
          return;
        }
        if (e instanceof Error && e.name === "AbortError") {
          refresh();
          return;
        }
        fail(
          e instanceof Error && Object.hasOwn(messages, e.message)
            ? e.message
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
    const leave = () => hide();
    const show = (e: PageTransitionEvent) => {
      if (e.persisted) refresh();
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
            Math.min(
              2147483647,
              Math.max(0, Date.parse(state.expiresAt) - Date.now()),
            ),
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
      <section>
        <AuthorizationLifetime.Provider value={lifetime}>
          <SyncPanel
            key={scope(state)}
            account={state}
            logout={logout}
            stop={stop}
            onChange={() => {
              hide();
              try {
                if (allowed(state)) localStorage.setItem(gateKey, "checking");
                refresh();
              } catch (e) {
                fail(storageMessage(e));
              }
            }}
            onInvalid={deny}
          />
        </AuthorizationLifetime.Provider>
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
        ? "El servidor puede estar iniciándose. Espera hasta dos minutos…"
        : "Comprobando sesión…"}
    </p>
  );
}

function Welcome() {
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
        <Account />
      </div>
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing root element");
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <Welcome />
    </BrowserRouter>
  </StrictMode>,
);
