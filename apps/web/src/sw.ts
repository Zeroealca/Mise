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
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && name !== current)
          await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  // Even the sending window can be editing. Only the browser may activate us.
  if (event.data?.type === "SKIP_WAITING") {
    event.source?.postMessage({ type: "MISE_UPDATE_BUSY" });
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
