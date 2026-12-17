// Service Worker: App offline verfügbar machen und Videos aus dem Teilen-Menü annehmen.
//
// - App-Dateien (HTML, CSS, JS, Icons): zuerst aus dem Netz, damit eine neue Version sofort gilt;
//   ohne Netz aus dem Zwischenspeicher.
// - MediaPipe und Schriften (groß, ändern sich nur mit neuem Ordnernamen): zuerst aus dem
//   Zwischenspeicher.
// - Teilen (Android): Das geteilte Video kommt als POST an ./teilen, wird kurz zwischengelagert
//   und von der Seite unter ./?geteilt abgeholt.

const SHELL = 'kv-app';
const ASSETS = 'kv-assets-v2';
const SHARED = 'kv-geteilt';
const SCOPE = new URL('./', self.location).href;

const isAsset = (url) => /\/(mp|fonts)\//.test(new URL(url).pathname);

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(SHELL).then((c) => c.add(SCOPE)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (![SHELL, ASSETS, SHARED].includes(k)) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method === 'POST' && url.href === SCOPE + 'teilen') return e.respondWith(receiveShare(req));
  if (req.method !== 'GET' || req.headers.has('range')) return;
  e.respondWith(isAsset(req.url) ? cacheFirst(req) : networkFirst(req));
});

async function cacheFirst(req) {
  const hit = await caches.match(req, { cacheName: ASSETS });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(ASSETS)).put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  const key = req.mode === 'navigate' ? SCOPE : req; // alle Seitenaufrufe zeigen dieselbe App
  try {
    // Beim Server nachfragen, ob es eine neuere Version gibt (der HTTP-Cache von GitHub Pages
    // hält Dateien sonst 10 Minuten)
    const fresh = req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache' }) : fetch(req, { cache: 'no-cache' });
    const res = await Promise.race([
      fresh,
      new Promise((_, reject) => setTimeout(() => reject(new Error('langsam')), 6000)),
    ]);
    if (res.ok && !res.redirected) cache.put(key, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

async function receiveShare(req) {
  try {
    const data = await req.formData();
    const file = data.getAll('datei').find((f) => f && typeof f !== 'string');
    if (file) {
      const cache = await caches.open(SHARED);
      await cache.put(
        SCOPE + 'geteilte-datei',
        new Response(file, {
          headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Name': encodeURIComponent(file.name || 'video') },
        }),
      );
    }
  } catch {}
  return Response.redirect(SCOPE + '?geteilt', 303);
}

// Die Seite meldet nach dem Start, welche Dateien sie geladen hat; die kommen in den Speicher,
// damit die App beim nächsten Mal auch ohne Netz vollständig startet (inkl. Modell).
self.addEventListener('message', (e) => {
  const urls = e.data?.cache;
  if (!Array.isArray(urls)) return;
  e.waitUntil(
    (async () => {
      for (const u of urls) {
        if (new URL(u).origin !== self.location.origin) continue;
        const name = isAsset(u) ? ASSETS : SHELL;
        const cache = await caches.open(name);
        if (await cache.match(u)) continue;
        try {
          await cache.add(u);
        } catch {}
      }
      e.source?.postMessage({ cached: true });
    })(),
  );
});
