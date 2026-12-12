// Arena: guarda la página en la tablet para que abra aunque no haya internet.
const CACHE = "arena-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return; // los datos (Supabase) no pasan por aquí
  if (url.pathname === "/index.html") return; // revisión de versión nueva: siempre a internet
  if (req.mode === "navigate") {
    // Página: primero internet; si no hay, la copia guardada
    e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put("/index.html", c)); return r; })
      .catch(() => caches.match("/index.html")));
    return;
  }
  // Archivos de la app (llevan un código en el nombre): copia guardada primero
  e.respondWith(caches.match(req).then((m) => m || fetch(req).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(req, c)); }
    return r;
  })));
});
