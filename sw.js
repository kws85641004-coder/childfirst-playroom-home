const CACHE_NAME = "ifirst-playroom-home-v5";
const CORE_FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icon.svg",
  "./apps/class-timer/index.html",
  "./apps/class-timer/styles.css",
  "./apps/class-timer/app.js",
  "./apps/stopwatch/index.html",
  "./apps/stopwatch/styles.css",
  "./apps/stopwatch/app.js",
  "./apps/dice/index.html",
  "./apps/dice/styles.css",
  "./apps/dice/app.js",
  "./apps/draw-team/index.html",
  "./apps/draw-team/styles.css",
  "./apps/draw-team/app.js",
  "./apps/reaction/index.html",
  "./apps/reaction/styles.css",
  "./apps/reaction/app.js",
  "./apps/bomb/index.html",
  "./apps/bomb/styles.css",
  "./apps/bomb/app.js",
  "./apps/vehicle-tracker/index.html",
  "./apps/vehicle-tracker/styles.css",
  "./apps/vehicle-tracker/app.js",
  "./apps/wifi-qr/index.html",
  "./apps/wifi-qr/styles.css",
  "./apps/wifi-qr/app.js",
  "./apps/interval/index.html",
  "./apps/interval/styles.css",
  "./apps/interval/app.js",
  "./apps/circuit/index.html",
  "./apps/circuit/styles.css",
  "./apps/circuit/app.js",
  "./apps/shuttle-run/index.html",
  "./apps/shuttle-run/styles.css",
  "./apps/shuttle-run/app.js",
  "./apps/king-of-kings/index.html",
  "./apps/king-of-kings/styles.css",
  "./apps/king-of-kings/app.js",
  "./apps/roulette/index.html",
  "./apps/roulette/styles.css",
  "./apps/roulette/app.js",
  "./assets/poomsae/poomsae-data.js",
  "./apps/basic-motions/index.html",
  "./apps/basic-motions/styles.css",
  "./apps/basic-motions/app.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_FILES)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
