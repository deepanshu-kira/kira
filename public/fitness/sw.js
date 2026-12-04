// Only the app shell is cached. /app/* (your data) always goes to the network, so nothing private is ever stored by the service worker.
const SHELL = ['/fitness/', '/fitness/fit.js', '/fitness/fit.css', '/fitness/manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open('kira-fit-1').then((c) => c.addAll(SHELL))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== 'kira-fit-1').map((k) => caches.delete(k))))));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !SHELL.includes(u.pathname)) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
