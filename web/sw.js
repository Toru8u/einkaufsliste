const CACHE_NAME = "einkaufsliste-pwa-v10";
const APP_SHELL_ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=12",
  "./logic.js?v=12",
  "./todoist-api.js?v=12",
  "./app.js?v=12",
  "./catalog.json?v=12",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        APP_SHELL_ASSETS.map(async (assetUrl) => {
          const response = await fetch(new Request(assetUrl, { cache: "reload" }));
          if (!response.ok) {
            throw new Error(`Asset konnte nicht geladen werden: ${assetUrl}`);
          }
          await cache.put(assetUrl, response);
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  // Never cache Todoist API responses or cross-origin requests.
  if (url.origin !== self.location.origin || url.hostname === "api.todoist.com") {
    return;
  }

  event.respondWith(
    fetch(request.url, { cache: "no-cache" })
      .then((response) => {
        if (response && response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) {
          return cached;
        }
        if (request.mode === "navigate") {
          return caches.match("./index.html");
        }
        return Response.error();
      })
  );
});
