// Cache first, refreshed in the background: the game starts offline, and a
// newly published version shows up on the launch after the one that fetched it.
const CACHE = 'parasim-v1';
const FILES = ['/', '/manifest.webmanifest', '/logo.svg', '/icons/icon-32.png',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const path = url.pathname === '/index.html' ? '/' : url.pathname;
  if (!FILES.includes(path)) return;
  const fresh = (async () => {
    const res = await fetch(path, { cache: 'no-cache' });
    if (res.ok && !res.redirected) await (await caches.open(CACHE)).put(path, res.clone());
    return res;
  })();
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith((async () => await (await caches.open(CACHE)).match(path) || fresh)());
});
