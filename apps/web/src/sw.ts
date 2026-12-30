/// <reference lib="webworker" />
export {};
declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: { url: string; integrity?: string; revision?: string }[];
};

const files = self.__WB_MANIFEST;
const assets = new Set(
  files.map(({ url }) => new URL(url, self.location.href).href),
);
const prefix = "mise-shell-";
const cacheName = crypto.subtle
  .digest("SHA-256", new TextEncoder().encode(JSON.stringify(files)))
  .then((hash) => prefix + btoa(String.fromCharCode(...new Uint8Array(hash))));

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(await cacheName);
      // addAll commits atomically. Fetch checks the build digest even for a 200 HTML fallback.
      await cache.addAll(
        files.map(
          ({ url, integrity }) =>
            new Request(url, {
              cache: "reload",
              redirect: "error",
              credentials: "omit",
              integrity: integrity ?? "",
            }),
        ),
      );
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const current = await cacheName;
      await self.clients.claim();
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && name !== current)
          await caches.delete(name).catch(() => false);
      }
    })(),
  );
});

// A missing vote (including a legacy or suspended client) is a veto.
async function activateTogether() {
  const windows = () =>
    self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const peers = await windows();
  const ports: MessagePort[] = [];
  let committed = false;
  const deadline = Date.now() + 3000;
  try {
    const votes = await Promise.all(
      peers.map(
        (client) =>
          new Promise<boolean>((resolve) => {
            const { port1, port2 } = new MessageChannel();
            ports.push(port1);
            const timer = setTimeout(() => resolve(false), 3000);
            port1.onmessage = (e) => {
              clearTimeout(timer);
              resolve(e.data === "ready");
            };
            client.postMessage({ type: "MISE_FREEZE", deadline }, [port2]);
          }),
      ),
    );
    if (!votes.length || votes.includes(false)) return;
    const current = await windows();
    if (
      current.length !== peers.length ||
      current.some((c) => !peers.some((p) => p.id === c.id)) ||
      Date.now() >= deadline
    )
      return;
    await self.skipWaiting();
    committed = true;
    return true;
  } finally {
    for (const port of ports) {
      port.postMessage(committed ? "activating" : "deferred");
      port.close();
    }
  }
}

self.addEventListener("message", (event) => {
  if (
    (event.data?.type === "MISE_ACTIVATE" ||
      event.data?.type === "SKIP_WAITING") &&
    event.source &&
    "id" in event.source
  ) {
    const sender = event.source;
    const reply = (ok: boolean) => {
      event.ports[0]?.postMessage(ok ? "activating" : "deferred");
      if (!ok && event.data.type === "SKIP_WAITING")
        sender.postMessage({ type: "MISE_UPDATE_BUSY" });
    };
    event.waitUntil(
      navigator.locks
        .request("mise-update", { ifAvailable: true }, async (lock) => {
          return lock && (await activateTogether());
        })
        .then(
          (ok) => reply(!!ok),
          () => reply(false),
        ),
    );
  }

  if (
    event.data?.type === "MISE_PREPARE_UPGRADE" &&
    event.source &&
    "id" in event.source
  ) {
    const sender = event.source.id;
    event.waitUntil(
      (async () => {
        const windows = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        const alone = windows.length === 1 && windows[0]?.id === sender;
        event.ports[0]?.postMessage(alone ? "ready" : "busy");
      })(),
    );
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const navigation =
    !assets.has(url.href) &&
    request.mode === "navigate" &&
    !/^\/(api|health)(\/|$)/i.test(url.pathname);
  if (!navigation && !assets.has(url.href)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(await cacheName);
      return (
        (await cache.match(navigation ? "index.html" : request)) ??
        fetch(request)
      );
    })(),
  );
});
