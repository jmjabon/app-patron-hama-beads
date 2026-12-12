const CACHE_NAME = 'hama-mini-v1';

const APP_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-hama.jpeg',
  './css/tokens.css',
  './css/layout.css',
  './css/components.css',
  './data/hama-mini-palette.json',
  './js/app.js',
  './js/core/store.js',
  './js/core/history.js',
  './js/core/storage-idb.js',
  './js/core/export-service.js',
  './js/engine/worker-client.js',
  './js/engine/image-worker.js',
  './js/engine/background.js',
  './js/engine/simplify.js',
  './js/engine/quantizer.js',
  './js/canvas/viewport.js',
  './js/canvas/renderer.js',
  './js/canvas/tools.js',
  './js/ui/router.js',
  './js/ui/screen-menu.js',
  './js/ui/screen-setup.js',
  './js/ui/screen-editor.js',
  './js/ui/screen-guide.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (!response || response.status !== 200 || response.type !== 'basic') {
          return response;
        }
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        return response;
      });
    })
  );
});