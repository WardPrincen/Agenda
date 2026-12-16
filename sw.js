/* Service worker van Tweespan: bewaart de app op de gsm, zodat ze ook zonder internet opent.
   VERSIE wordt ingevuld door tools/versie.py; voer dat uit na elke aanpassing aan de app. */
const VERSIE = "tweespan-2444ba0b185d";
const BESTANDEN = ["./", "./app.css", "./core.js", "./sync.js", "./app.js", "./manifest.webmanifest", "./fonts/schibsted-grotesk.woff2",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png", "./icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSIE).then(c => c.addAll(BESTANDEN.map(b => new Request(b, { cache: "reload" })))));
});
/* ruimt alleen eigen oude versies op: op github.io delen al je apps dezelfde opslagruimte */
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith("tweespan-") && k !== VERSIE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("message", e => { if (e.data === "vernieuw") self.skipWaiting(); });
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSIE).then(c => c.match(r.mode === "navigate" ? "./" : r, { ignoreSearch: true })).then(hit => hit || fetch(r)));
});
