import { useLayoutEffect, useState, useRef, type ReactNode } from "react";

const paths = {
  Hoy: "M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0 M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0",
  Recetas: "M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15",
  Planes:
    "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M8 3v4m8-4v4M3 10h18M8 15h3",
  Compras: "M2 10h20l-3 10H5ZM6 10l4-7m8 7-4-7m-4 11v2m4-2v2",
  Despensa: "M5 3h14v18H5zM5 11h14M9 7v1m0 6v3",
};
export type Page = keyof typeof paths;
export type Visit = { page: Page; id?: string; create?: boolean };
const icons = {
  ...paths,
  BREAKFAST: "M3 17h18M6 20h12M7 17a5 5 0 0 1 10 0M12 4v4m-8 1 2 2m14-2-2 2",
  LUNCH:
    "M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  DINNER: "M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12M17 3v6m-3-3h6",
  ready: "M5 17a5 5 0 0 1 1-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8M8 15l3 3 5-6",
  bowl: "M2 12h20q-2 9-10 9T2 12M7 9q-2-2 0-5m5 5q-2-2 0-6m5 6q-2-2 0-5",
};
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
export function AppShell({
  page,
  go,
  name,
  workspace,
  shared,
  status,
  pending,
  actions,
  root,
  canManage,
  kitchen,
  children,
}: {
  page: Page;
  go: (visit: Visit) => void;
  name: string;
  workspace: string;
  shared: boolean;
  status: string;
  pending: number | null;
  actions: ReactNode;
  root: React.RefObject<HTMLDivElement | null>;
  canManage: boolean;
  kitchen: ReactNode;
  children: ReactNode;
}) {
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = nav.current!;
    const observer = new ResizeObserver(() =>
      bar.parentElement?.style.setProperty(
        "--nav-height",
        bar.offsetHeight + "px",
      ),
    );
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  const panel = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  const [manage, setManage] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function discard() {
    return (
      !panel.current?.querySelector("[data-unsaved]") ||
      confirm("¿Descartar los cambios sin guardar de Mi cocina?")
    );
  }
  function back() {
    if (!discard()) return;
    setManage(false);
    requestAnimationFrame(() => trigger.current?.focus());
  }
  const quiet = status === "Sincronizado";
  return (
    <div ref={root} className="shell">
      <div className="brand">
        <Icon name="bowl" />
        <div>
          Mise<small>Todo en su lugar</small>
        </div>
      </div>
      <nav ref={nav} aria-label="Principal">
        {(Object.keys(paths) as Page[]).map((dest) => (
          <button
            key={dest}
            aria-current={dest === page ? "page" : undefined}
            onClick={() => go({ page: dest })}
          >
            <Icon name={dest} />
            {dest}
          </button>
        ))}
      </nav>
      <header>
        {!opened && <span className="kitchen-name">{workspace}</span>}
        <button
          className="indicator"
          onClick={() => panel.current?.showModal()}
          title="Sincronización"
        >
          {quiet && <Icon name="ready" />}
          <span role="status">
            <strong className={quiet ? "sr-only" : ""}>{status}</strong>
            <span className={pending ? "block" : "sr-only"}>
              Pendientes: {pending ?? "…"}
            </span>
          </span>
        </button>
        <button
          className="avatar"
          aria-label="Perfil y preferencias"
          aria-describedby="greeting"
          aria-haspopup="dialog"
          onClick={() => panel.current?.showModal()}
        >
          <span id="greeting" className="sr-only">
            Hola, {name}
          </span>
          {name.slice(0, 1).toUpperCase()}
          <span className="profile-label">Perfil</span>
        </button>
      </header>
      <dialog
        onToggle={(e) => setOpened(e.currentTarget.open)}
        onClose={() => setManage(false)}
        onCancel={(e) => {
          if (!discard()) e.preventDefault();
        }}
        ref={panel}
        aria-labelledby="profile-title"
      >
        <div className="profile-grid">
          <div className="profile-heading flex items-center justify-between gap-3">
            <h2 id="profile-title">{manage ? "Mi cocina" : "Mi cuenta"}</h2>
            <button
              className="secondary w-auto"
              onClick={() => {
                if (discard()) panel.current?.close();
              }}
            >
              Cerrar
            </button>
          </div>
          {manage ? (
            <>
              {kitchen}
              <button className="secondary profile-back" onClick={back}>
                Volver al perfil
              </button>
            </>
          ) : (
            <>
              <p className="account-card">
                <strong>{name}</strong>
                <br />
                {shared ? "Cocina compartida" : "Tu espacio personal"} ·{" "}
                {opened && <span className="kitchen-name">{workspace}</span>}
              </p>
              {opened && canManage && (
                <button ref={trigger} onClick={() => setManage(true)}>
                  Mi cocina
                </button>
              )}
              <label className="appearance">
                Apariencia
                <select
                  defaultValue={
                    document.documentElement.dataset.theme ?? "system"
                  }
                  onChange={(e) => {
                    const value = e.target.value;
                    document.documentElement.dataset.theme = value;
                    try {
                      localStorage.setItem("mise-theme", value);
                    } catch {
                      /* This session still follows the selection. */
                    }
                  }}
                >
                  <option value="system">Sistema</option>
                  <option value="light">Claro</option>
                  <option value="dark">Oscuro</option>
                </select>
              </label>
              {opened && (
                <p className="sync-state">
                  {status} · {pending ?? "…"}{" "}
                  {pending === 1 ? "cambio pendiente" : "cambios pendientes"}
                  {!!pending && (
                    <small className="block mt-1">
                      Guardados en este dispositivo.{" "}
                      {status === "Sin conexión"
                        ? "Se enviarán al recuperar la conexión."
                        : "Si hay conflictos, revisa las versiones antes de elegir."}
                    </small>
                  )}
                </p>
              )}
              {actions}
            </>
          )}
        </div>
      </dialog>
      <div className="content" tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}
