// Keeps the app, the place list and saved map pictures usable without a connection.
// Personal data (reports, family positions, medical requests) is never stored here.
const APP = 'trinetra-app-v1';
const MAP = 'trinetra-map-v1';
const MAX_MAP_FILES = 2500;
const OFFLINE_API = ['/api/map/places'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(APP).then((cache) => cache.addAll(['/', '/logo.webp'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== APP && n !== MAP).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(name, request) {
  const cache = await caches.open(name);
  const saved = await cache.match(request);
  if (saved) return saved;
  const reply = await fetch(request);
  if (reply.ok) {
    if (name === MAP) {
      const files = await cache.keys();
      if (files.length >= MAX_MAP_FILES) await cache.delete(files[0]);
    }
    await cache.put(request, reply.clone());
  }
  return reply;
}

async function networkFirst(request, key) {
  const cache = await caches.open(APP);
  try {
    const reply = await fetch(request);
    if (reply.ok) await cache.put(key, reply.clone());
    return reply;
  } catch (error) {
    const saved = await cache.match(key);
    if (saved) return saved;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.hostname === 'tiles.openfreemap.org') event.respondWith(cacheFirst(MAP, request));
  else if (url.origin !== location.origin) return;
  else if (request.mode === 'navigate') event.respondWith(networkFirst(request, '/'));
  else if (url.pathname.startsWith('/assets/')) event.respondWith(cacheFirst(APP, request));
  else if (OFFLINE_API.includes(url.pathname)) event.respondWith(networkFirst(request, url.pathname));
});
