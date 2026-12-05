// Cache-first, so the app works with no connection.
const CACHE = "quizh2b-4-4776538de8c5";
const SHELL = ["./", "FONT-LICENSES.txt", "app.css", "app.js", "apple-touch-icon.png", "body.ttf", "boot.js", "content.js", "display.ttf", "engine.js", "extras.js", "fun.js", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "index.html", "lock.js", "manifest.webmanifest", "platform.js", "reader.js"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("quizh2b-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
