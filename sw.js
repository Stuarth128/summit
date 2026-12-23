/* Summit service worker: keeps the app shell available offline. Bump VERSION when the app files change. */
const VERSION = 'summit-v3';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/core.js', 'js/ui.js', 'js/widgets.js', 'js/views.js', 'js/pages.js', 'js/main.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'reminders.ics', 'widget.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; /* sync calls go straight to the network */
  /* network first, so an update shows up on the next open; the cache answers when offline */
  e.respondWith(
    caches.open(VERSION).then(cache =>
      fetch(e.request).then(res => { if (res && res.ok) cache.put(e.request, res.clone()); return res; })
        .catch(() => cache.match(e.request, { ignoreSearch: true }).then(hit => hit || Response.error()))
    )
  );
});
