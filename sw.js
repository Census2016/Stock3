const CACHE_NAME = "stock-valuator-cache";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./tickers.js",
  "./app.js",
  "./manifest.json"
];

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
    event.request.method !== "GET" ||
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

  // Network-first strategy: always fetches latest files when online, falls back to cache offline
  event.respondWith(
    fetch(event.request)
      .then((networkRes) => {
        if (networkRes && networkRes.status === 200 && networkRes.type === "basic") {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkRes;
      })
      .catch(() => caches.match(event.request))
  );
});
