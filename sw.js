const CACHE_NAME = "stock-valuator-v7";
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
    )
  );
});

self.addEventListener("fetch", (event) => {
  const url = event.request.url;
  if (
    url.includes("alphavantage.co") ||
    url.includes("finnhub.io") ||
    url.includes("twelvedata.com") ||
    url.includes("financialmodelingprep.com") ||
    url.includes("allorigins.win") ||
    url.includes("corsproxy.io") ||
    url.includes("codetabs.com") ||
    url.includes("yahoo.com")
  ) {
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
