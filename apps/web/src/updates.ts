import { gateKey } from "./access";

const updateNotice = "Hay una nueva versión de Mise.";
export const checking = "Comprobando las pestañas…";
const deferred =
  "Actualización aplazada. Guarda o cancela las ediciones en cada pestaña. Mise reintentará automáticamente.";
let reloading = false;
let retry = 0;
let prepared: ServiceWorker | null = null;

function coordinate(notify: (message: string) => void) {
  const workers = navigator.serviceWorker;
  const reloadOnce = () => {
    if (!prepared || reloading || workers.controller !== prepared) return;
    reloading = true;
    window.clearTimeout(retry);
    location.reload();
  };
  workers.addEventListener("message", async (event) => {
    const port = event.ports[0];
    if (event.data?.type !== "MISE_FREEZE" || !port) return;
    const registration = await workers.getRegistration();
    if (
      !event.source ||
      event.source !== registration?.waiting ||
      prepared ||
      Date.now() >= event.data.deadline ||
      document.querySelector(
        "[data-editing],dialog[open],#print-plan,form.book,form.config",
      )
    ) {
      port.postMessage("busy");
      return;
    }
    prepared = registration.waiting;
    document.body.inert = true;
    const resume = () => {
      reloadOnce();
      if (reloading) return;
      prepared = null;
      document.body.inert = false;
      port.close();
      notify(deferred);
    };
    const timer = window.setTimeout(resume, 10000);
    port.onmessage = (e) => {
      if (e.data === "deferred") {
        clearTimeout(timer);
        resume();
      }
    };
    port.postMessage("ready");
  });
  workers.addEventListener("controllerchange", () => {
    reloadOnce();
  });
}

export async function applyUpdate(notify: (message: string) => void) {
  clearTimeout(retry);
  if (reloading) return;
  notify(checking);
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) {
      notify(deferred);
      return;
    }
    if (!registration.waiting) {
      await registration.update();
      const installing = registration.installing;
      if (installing)
        await new Promise<void>((resolve) => {
          const finish = () => {
            if (
              installing.state === "installed" ||
              installing.state === "redundant" ||
              installing.state === "activated"
            )
              resolve();
          };
          installing.addEventListener("statechange", finish);
          finish();
          setTimeout(resolve, 15000);
        });
    }
    const worker = registration.waiting;
    if (!worker) {
      notify(deferred);
      return;
    }
    const later = () => {
      if (reloading || registration.waiting !== worker) return;
      notify(deferred);
      clearTimeout(retry);
      retry = window.setTimeout(() => {
        if (registration.waiting === worker) void applyUpdate(notify);
      }, 5000);
    };
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => {
      channel.port1.close();
      later();
    }, 8000);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      channel.port1.close();
      if (event.data !== "activating") later();
    };
    worker.postMessage({ type: "MISE_ACTIVATE" }, [channel.port2]);
  } catch {
    notify(deferred);
  }
}

function watch(registration: ServiceWorkerRegistration, notify: () => void) {
  const observe = () => {
    const worker = registration.installing;
    if (!worker || !registration.active) return;
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed") notify();
    });
  };
  if (registration.waiting) notify();
  observe();
  registration.addEventListener("updatefound", observe);
}

// Check before opening Dexie. An older document reacts to a new generation
// by unmounting its editor, even when the user declined a navigation.
async function historicalGrant() {
  if (localStorage.getItem(gateKey)?.length !== 36) return false;
  // A versionless open never upgrades an existing database or asks older
  // editors to close. Abort creation if only the generation marker survived.
  return new Promise<boolean>((resolve, reject) => {
    const request = indexedDB.open("mise-access");
    request.onupgradeneeded = () => {
      request.transaction!.abort();
      resolve(true);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.close();
      resolve(db.version !== 30);
    };
  });
}

export async function prepareShell(
  start: () => void,
  show: (message: string) => void,
) {
  const notify = () => show(updateNotice);
  if (!import.meta.env.PROD || !window.indexedDB) return start();
  const workers = navigator.serviceWorker;
  if (workers) coordinate(show);
  // Register independently of local startup. A network failure must not
  // delay access to a current, authorized offline installation.
  void workers?.register("/sw.js", { updateViaCache: "none" }).then(
    (r) => {
      watch(r, notify);
      let last = Date.now();
      const check = () => {
        if (r.waiting) {
          if (!prepared) notify();
          return;
        }
        if (!r.installing && navigator.onLine && Date.now() - last > 60000) {
          last = Date.now();
          void r.update().catch(() => undefined);
        }
      };
      window.addEventListener("pageshow", check);
      window.addEventListener("online", check);
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) check();
      });
      window.setInterval(() => {
        if (!document.hidden) check();
      }, 900000);
    },
    () => {
      /* Existing controller stays active. */
    },
  );
  try {
    if (!(await historicalGrant())) return start();
    show(
      "Esperando una actualización compatible. Guarda tus ediciones en las demás pestañas.",
    );
    if (!workers) return;
    // A hard reload may be uncontrolled. An old active worker cannot
    // acknowledge this request. Do not open a legacy database without consent.
    const active = (await workers.ready).active;
    if (!active) return;
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => {
      channel.port1.close();
      if (event.data === "ready") start();
    };
    active.postMessage({ type: "MISE_PREPARE_UPGRADE" }, [channel.port2]);
  } catch {
    notify();
  }
}
