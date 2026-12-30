// Keeps the app usable with no internet: try the network, fall back to the saved copy.
const CACHE = 'ready-3';
const FILES = ['/', '/style.css', '/data.js', '/picks.js', '/app.js', '/icon.svg', '/manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/raw')) return;
  const net = fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  });
  const slow = new Promise((_, no) => setTimeout(no, 3000));
  e.respondWith(Promise.race([net, slow]).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || net));
});
