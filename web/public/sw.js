// Keeps the app, the place lists and a saved map usable without a connection.
// Personal data (reports, family positions, SOS requests) is never stored here.
const APP = 'trinetra-app-v1';
const MAP = 'trinetra-map-v1';
const LIMIT = { [APP]: 150, [MAP]: 2500 };
const ANY_ORIGIN = { ignoreVary: true }; // the server adds "Vary: Origin", which would hide saved files
const API = ['/api/event', '/api/places', '/api/camps'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(APP).then((cache) => cache.addAll(['/', '/favicon.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

async function store(name, key, reply) {
  const cache = await caches.open(name);
  const files = await cache.keys();
  if (files.length >= LIMIT[name]) await cache.delete(files[0]);
  await cache.put(key, reply);
}

async function savedFirst(name, request) {
  const saved = await (await caches.open(name)).match(request, ANY_ORIGIN);
  if (saved) return saved;
  const reply = await fetch(request);
  if (reply.ok) await store(name, request, reply.clone());
  return reply;
}

async function networkFirst(request, key) {
  try {
    const reply = await fetch(request);
    if (reply.ok) await store(APP, key, reply.clone());
    return reply;
  } catch (error) {
    const saved = await (await caches.open(APP)).match(key, ANY_ORIGIN);
    if (saved) return saved;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.hostname === 'tiles.openfreemap.org') event.respondWith(savedFirst(MAP, request));
  else if (url.origin !== location.origin) return;
  else if (request.mode === 'navigate') event.respondWith(networkFirst(request, '/'));
  else if (url.pathname.startsWith('/assets/') || url.pathname === '/favicon.png') event.respondWith(savedFirst(APP, request));
  else if (API.includes(url.pathname)) event.respondWith(networkFirst(request, url.pathname + url.search));
});
