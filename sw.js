const CACHE_NAME = "stock-valuator-v15";
const ASSETS = ["./", "./index.html", "./manifest.json"];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = event.request.url;
  if (
    url.includes("alphavantage.co") ||
    url.includes("twelvedata.com") ||
    url.includes("finnhub.io") ||
    url.includes("financialmodelingprep.com") ||
    url.includes("tmx.com") ||
    url.includes("stooq.com") ||
    url.includes("corsproxy.io") ||
    url.includes("allorigins.win") ||
    url.includes("yahoo.com") ||
    url.includes("workers.dev")
  ) {
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
