const APP_CACHE = 'diwan-app-v2';
const DATA_CACHE = 'diwan-data-v1';

const APP_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

const DATA_ASSETS = [
  './meta.json',
  './fonts/arabtype.ttf',
  './fonts/amiri.ttf',
  './fonts/andalus.ttf',
  './fonts/aref_ruqaa.ttf',
  './fonts/thuluth.ttf'
];

function isDataRequest(url) {
  const p = url.pathname;
  return p.includes('/data/') || p.includes('/fonts/') || p.endsWith('/meta.json');
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    Promise.all([
      caches.open(APP_CACHE).then((cache) => cache.addAll(APP_ASSETS)),
      caches.open(DATA_CACHE).then(async (cache) => {
        for (const asset of DATA_ASSETS) {
          const exists = await cache.match(asset);
          if (!exists) {
            try { await cache.add(asset); } catch (e) {}
          }
        }
      })
    ])
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Migrate previously downloaded poems/fonts from legacy v1 cache so users don't re-download 39 MB
    const keys = await caches.keys();
    if (keys.includes('diwan-al-arab-v1')) {
      try {
        const oldCache = await caches.open('diwan-al-arab-v1');
        const dataCache = await caches.open(DATA_CACHE);
        const reqs = await oldCache.keys();
        for (const req of reqs) {
          const u = new URL(req.url);
          if (isDataRequest(u)) {
            const already = await dataCache.match(req);
            if (!already) {
              const resp = await oldCache.match(req);
              if (resp) await dataCache.put(req, resp);
            }
          }
        }
      } catch (e) {}
    }
    // Remove only obsolete caches; always keep APP_CACHE and DATA_CACHE
    await Promise.all(
      keys
        .filter((k) => k !== APP_CACHE && k !== DATA_CACHE)
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // Poems, fonts, and metadata: cache-first in persistent DATA_CACHE
  if (isDataRequest(url)) {
    event.respondWith(
      caches.open(DATA_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((resp) => {
            if (resp && resp.status === 200) {
              cache.put(event.request, resp.clone());
            }
            return resp;
          });
        })
      )
    );
    return;
  }

  // App HTML navigation: network-first so UI updates arrive immediately when online, offline falls back to APP_CACHE
  if (event.request.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/')) {
    event.respondWith(
      fetch(event.request)
        .then((resp) => {
          if (resp && resp.status === 200) {
            const copy = resp.clone();
            caches.open(APP_CACHE).then((cache) => cache.put(event.request, copy));
          }
          return resp;
        })
        .catch(() => caches.match(event.request).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Other app shell assets: cache-first in APP_CACHE
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((resp) => {
        if (resp && resp.status === 200) {
          const copy = resp.clone();
          caches.open(APP_CACHE).then((cache) => cache.put(event.request, copy));
        }
        return resp;
      });
    })
  );
});
