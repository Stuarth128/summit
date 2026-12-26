/* Summit Preview's own service worker. It keeps a copy of this site's own files so the app opens offline.
   - It answers only GET requests for the files listed below, on this site. Everything else, including every
     request to the project, passes straight through untouched and is never stored.
   - It only ever deletes caches whose names begin with "summit-b3-".
   - A new version installs beside the old one and WAITS. It takes over only when the person presses
     "Apply the update" in the app, so nothing changes underneath an edit. */
'use strict';
const VERSION = '__VERSION__', CACHE = 'summit-b3-' + VERSION, FILES = __FILES__;
const PATHS = new Set(FILES.map(f => '/' + f));
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('summit-b3-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'apply') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  const p = u.pathname === '/' ? '/index.html' : u.pathname;
  if (!PATHS.has(p)) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(p, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
