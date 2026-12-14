// SelfChess Service Worker: App offline verfügbar machen, ohne den Sync zu stören.
// Die Version kommt aus der Registrierung (sw.js?v=<Build>), damit jedes Update alte Caches leert
const VERSION = `selfchess-${new URL(self.location.href).searchParams.get('v') || 'dev'}`;
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Server-Schnittstellen (Sync, Lichess-Live-Kanäle, Tutor …) nie aus dem Cache bedienen
  if (url.origin !== location.origin || url.pathname.includes('/sync/') || url.pathname.startsWith('/api/')) return;

  // Seite selbst: erst Netz (für Updates), sonst Cache
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put('index.html', copy));
          return res;
        })
        .catch(() => caches.match('index.html')),
    );
    return;
  }

  // Statische Dateien (Assets, Engine, Figuren, Aufgaben, Töne): Cache zuerst, dann nachladen
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
