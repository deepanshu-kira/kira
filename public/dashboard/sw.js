// Only the app shell is cached. API calls (/app/*) always go to the network, so nothing private is ever stored by the service worker.
const SHELL = ['/dashboard/', '/dashboard/dash.js', '/dashboard/dash.css', '/dashboard/manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open('kira-shell-5').then((c) => c.addAll(SHELL))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== 'kira-shell-5').map((k) => caches.delete(k))))));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !SHELL.includes(u.pathname)) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
