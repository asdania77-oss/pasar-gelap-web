// Service worker PASAR GELAP: cache kulit aplikasi saja.
// Data toko selalu diambil segar dari server (tidak di-cache),
// supaya harga/stok/pesanan tidak basi.
const CACHE = "pasar-gelap-web-v2";
const SHELL = [
  "./", "./index.html", "./style.css", "./app.js",
  "./manifest.webmanifest", "./favicon.png",
  "./icon-192.png", "./icon-512.png", "./logo-pg.webp"
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // API server toko: selalu jaringan, jangan cache.
  if (url.hostname.endsWith("supabase.co")) return;
  if (e.request.method !== "GET") return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).catch(() => caches.match("./index.html")));
    return;
  }
  // Kulit aplikasi (html/css/js): jaringan dulu supaya tampilan baru
  // langsung kepakai sesudah update, cache cuma cadangan offline.
  const shell = /\.(?:html|css|js|webmanifest)$/.test(url.pathname);
  if (shell) {
    e.respondWith(
      fetch(e.request).then((res) => {
        const copy = res.clone();
        if (url.origin === location.origin && res.ok) {
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      }).catch(() => caches.match(e.request, { ignoreSearch: true }))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      const copy = res.clone();
      if (url.origin === location.origin && res.ok) {
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }))
  );
});
