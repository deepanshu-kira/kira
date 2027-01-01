// Only the app shell is cached. API calls (/app/*) always go to the network, so nothing private is ever stored by the service worker.
const CACHE = 'kira-shell-41';
const SHELL = ['/dashboard/', '/dashboard/dash.js', '/dashboard/youtube.js', '/dashboard/instagram.js', '/dashboard/growth.js', '/dashboard/remix.js', '/dashboard/pipelines.js', '/dashboard/dash.css', '/dashboard/theme.js', '/dashboard/manifest.webmanifest',
  '/dashboard/fonts/inter-400.woff', '/dashboard/fonts/inter-500.woff', '/dashboard/fonts/inter-600.woff', '/dashboard/fonts/inter-700.woff',
  '/dashboard/fonts/poppins-400.woff', '/dashboard/fonts/poppins-500.woff', '/dashboard/fonts/poppins-700.woff'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !SHELL.includes(u.pathname)) return;
  // Fonts never change: serve them from the cache first. Code and styles: network first, cache when offline.
  if (u.pathname.includes('/fonts/')) { e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request))); return; }
  e.respondWith(fetch(e.request).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => undefined); return res; }).catch(() => caches.match(e.request)));
});
