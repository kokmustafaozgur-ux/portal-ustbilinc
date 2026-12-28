const prefix = 'portal-ustbilinc-';
const version = prefix + 'v2';
const base = self.registration.scope;
const home = new URL('./', base).href;
const essential = ['./', 'assets/system.css','assets/system.js','assets/layout/layout.css',
  'assets/layout/layout.js','assets/motion/motion.css','assets/motion/motion.js',
  'assets/ui/cards.css','assets/icons/icon.css','assets/moments/lib.js','assets/moments/moments.js',
  'assets/moments/word-highlight/moment.js','assets/data/latest.json','assets/data/search-index.json',
  'assets/data/aphorisms.json','assets/data/youtube.json','assets/data/media-links.json'];
async function save(key, response) {
  if (response.status !== 200 || response.redirected || response.headers.get('cache-control')?.includes('no-store')) return;
  try {
    const copy = response.clone();
    if (key.endsWith('.json')) await copy.clone().json();
    const cache = await caches.open(version);
    await cache.put(key, copy);
  } catch { /* Quota or storage failures must not block a successful network response. */ }
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    await Promise.allSettled(essential.map(async path => {
      const key = new URL(path, base).href;
      await save(key, await fetch(key, {cache:'no-cache', signal:AbortSignal.timeout(7000)}));
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith(prefix) && k !== version).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || !url.href.startsWith(base) || req.headers.has('range')) return;
  const path = url.pathname.slice(new URL(base).pathname.length);
  if (path && !['index.html','credits.html','manifest.json','favicon.svg'].includes(path) && !path.startsWith('assets/')) return;
  // Searches share one HTML document. Never persist search words as cache keys.
  const key = !path || path === 'index.html' ? home : url.origin + url.pathname;
  const network = fetch(req, {cache:'no-cache',signal:AbortSignal.timeout(8000)});
  event.waitUntil(network.then(res => save(key,res)).catch(() => {}));
  event.respondWith((async () => {
    let response;
    try {
      response = await network;
      if (response.status < 500) {
        if (response.ok && key.endsWith('.json')) await response.clone().json();
        return response;
      }
    } catch { /* Try the last good response. */ }
    const hit = await caches.match(key,{cacheName:version}).catch(() => null);
    return hit || response || Response.error();
  })());
});
