import { gateKey } from "./access";

export const updateNotice =
  "Hay una nueva versión de Mise. Guarda tus cambios y cierra todas las ventanas de la aplicación. Vuelve a abrir Mise para completar la actualización.";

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

export async function prepareShell(start: () => void, notify: () => void) {
  if (!import.meta.env.PROD || !window.indexedDB) return start();
  const workers = navigator.serviceWorker;
  // Register independently of local startup. A network failure must not
  // delay access to a current, authorized offline installation.
  void workers?.register("/sw.js").then(
    (r) => watch(r, notify),
    () => {
      /* Existing controller stays active. */
    },
  );
  try {
    if (!(await historicalGrant())) return start();
    notify();
    if (!workers) return;
    // A hard reload may be uncontrolled. An old active worker cannot
    // acknowledge this request. Closing all windows allows natural activation.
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
