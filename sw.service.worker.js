const CACHE_NAME = 'sunclock-cache-v2';
const CORE_ASSETS = [
  './',
  './index.html',
  './world.html',
  './posizione.html',
  './manifest.json',
  './pwa-manifest.js',
  './IMG_20260808_102945.jpg'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // addAll con gestione errori singoli per non bloccare l'installazione se un file manca
      return Promise.allSettled(
        CORE_ASSETS.map((url) => cache.add(url))
      );
    })
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;

  e.respondWith(
    fetch(e.request)
      .then((networkResponse) => {
        // Aggiorna la cache con la versione più recente scaricata dalla rete
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const copy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(e.request, copy));
        }
        return networkResponse;
      })
      .catch(() => {
        // Se sei offline, usa la versione salvata in cache
        return caches.match(e.request, { ignoreSearch: true });
      })
  );
});
