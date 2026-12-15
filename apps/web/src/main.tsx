import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, useLocation } from "react-router";
import "./styles.css";

import { AuthForm } from "./auth-form";
import {
  redirectFor,
  restore,
  request,
  errorText,
  type SessionState,
} from "./session";

function Account() {
  const [state, setState] = useState<SessionState>({ kind: "loading" });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    if (state.kind !== "loading") return;
    let active = true;
    void restore().then((result) => {
      if (active) setState(result);
    });
    return () => {
      active = false;
    };
  }, [state.kind]);
  const refresh = () => {
    setMessage("");
    setState({ kind: "loading" });
  };
  async function logout() {
    setBusy(true);
    try {
      await request("/auth/sign-out", {});
      refresh();
    } catch (e) {
      setMessage("No se confirmó el cierre de sesión. " + errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const redirect = redirectFor(state, pathname);
  if (redirect) return <Navigate replace to={redirect} />;
  if (state.kind === "active")
    return (
      <section>
        <h2>Hola, {state.user.name}</h2>
        <p>Tu espacio personal</p>
        <strong className="mb-6 block text-xl">{state.workspace.name}</strong>
        <button disabled={busy} onClick={logout}>
          {busy ? "Cerrando…" : "Cerrar sesión"}
        </button>
        {message && <p role="alert">{message}</p>}
      </section>
    );
  if (state.kind === "guest")
    return (
      <AuthForm
        key={pathname}
        signup={pathname === "/registro"}
        google={state.google}
        refresh={refresh}
      />
    );
  if (state.kind === "unavailable")
    return (
      <section>
        <p role="alert">No pudimos comprobar tu sesión. Revisa tu conexión.</p>
        <button onClick={refresh}>Reintentar</button>
      </section>
    );
  return <p role="status">Comprobando sesión…</p>;
}

function Welcome() {
  return (
    <main className="grid min-h-dvh content-center justify-items-center bg-orange-50 p-6 text-center text-stone-900 dark:bg-stone-950 dark:text-orange-50">
      <svg
        aria-hidden="true"
        className="mx-auto mb-5 size-16 text-orange-700 dark:text-orange-400"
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
      <div className="mt-7 w-full max-w-sm rounded-3xl bg-white p-6 text-left shadow-sm dark:bg-stone-900 wrap-anywhere">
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
