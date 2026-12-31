// Keeps the app, the place lists and a saved map usable without a connection.
// Personal data (reports, family positions, SOS requests) is never stored here.
const APP = 'trinetra-app-v1';
const MAP = 'trinetra-map-v2';
const LIMIT = { [APP]: 150, [MAP]: 2500 };
const ANY_ORIGIN = { ignoreVary: true }; // the server adds "Vary: Origin", which would hide saved files
const API = ['/api/event', '/api/places', '/api/camps'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(APP).then((cache) => cache.addAll(['/', '/favicon.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('trinetra-') && !LIMIT[name]) await caches.delete(name);
  await self.clients.claim();
})()));

// Tile addresses carry the weekly map version. Without it, a saved map keeps opening after the next map update.
const mapKey = (url) => url.origin + url.pathname.replace(/^\/planet\/[^/]+\/(\d+\/\d+\/\d+\.pbf)$/, '/planet/$1');

async function store(name, key, reply) {
  const cache = await caches.open(name);
  const files = await cache.keys();
  if (files.length >= LIMIT[name]) await cache.delete(files[0]);
  await cache.put(key, reply);
}

async function savedFirst(name, request, key = request) {
  const saved = request.cache !== 'reload' && await (await caches.open(name)).match(key, ANY_ORIGIN);
  if (saved) return saved;
  const reply = await fetch(request);
  if (reply.ok) await store(name, key, reply.clone());
  return reply;
}

async function networkFirst(name, request, key) {
  try {
    const reply = await fetch(request);
    if (reply.ok) await store(name, key, reply.clone());
    return reply;
  } catch (error) {
    const saved = await (await caches.open(name)).match(key, ANY_ORIGIN);
    if (saved) return saved;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.hostname === 'tiles.openfreemap.org') {
    // The style and the tile list name the current map version, so they must not go stale.
    const changes = url.pathname === '/planet' || url.pathname.startsWith('/styles/');
    event.respondWith(changes ? networkFirst(MAP, request, mapKey(url)) : savedFirst(MAP, request, mapKey(url)));
  }
  else if (url.origin !== location.origin) return;
  else if (request.mode === 'navigate') event.respondWith(networkFirst(APP, request, '/'));
  else if (url.pathname.startsWith('/assets/') || url.pathname === '/favicon.png') event.respondWith(savedFirst(APP, request));
  else if (API.includes(url.pathname)) event.respondWith(networkFirst(APP, request, url.pathname + url.search));
});
