/* DeepWork Service Worker — cache-first offline strategy for the app shell */
/*
 * Every URL here is relative to *this file*, which is the one thing that makes
 * the app work in both places it is served from: a domain root (the desktop
 * webview, `ng serve`) and a sub-path (GitHub Pages serves the web build from
 * `/deepwork/`). Root-absolute paths are what broke it on the deployed site:
 * `/manifest.webmanifest` there is a 404 on somebody else's site, `addAll()`
 * rejects when any request fails, and a service worker that never finishes
 * installing is one of the reasons Chrome and Edge offered no install icon.
 *
 * Only same-origin requests are handled. Third-party traffic (analytics,
 * GoatCounter statistics, hCaptcha, the GitHub release API) goes straight to
 * the network: a cache-first worker would freeze update checks and visitor
 * stats on the first response and grow Cache Storage with responses DeepWork
 * does not own.
 */
const CACHE = 'deepwork-v4';

/* Where this worker is served from — `/deepwork/` or `/`. */
const SHELL = new URL('./', self.location.href).href;
const SHELL_MANIFEST = new URL('manifest.webmanifest', SHELL).href;

/* ── Install: pre-cache app shell ── */
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll([SHELL, SHELL_MANIFEST]))
      .then(() => self.skipWaiting()),
  );
});

/* ── Activate: purge old caches ── */
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/* ── Fetch: serve same-origin assets from cache, fall back to network ── */
self.addEventListener('fetch', (e) => {
  const { request } = e;

  /* Only handle same-origin GET over http(s). */
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!url.protocol.startsWith('http')) return;
  if (url.origin !== self.location.origin) return;

  /* Navigation requests (HTML pages): network-first, fallback to cached shell */
  if (request.mode === 'navigate') {
    e.respondWith(
      fetch(request)
        .then((res) => {
          /*
           * 404 is not an error here, it is how the host answers a deep link:
           * GitHub Pages has no file at `/deepwork/tasks` and replies with the
           * site's own 404.html — the shell again, published under that name by
           * `npm run build:github`. Answer from the pre-cached shell instead, so
           * what gets stored is a real page with a real status rather than a 404
           * document the next offline visit would be handed.
           */
          if (res.status === 404) {
            return caches.match(SHELL).then((cached) => cached ?? res);
          }
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(request, clone));
          }
          return res;
        })
        .catch(() => caches.match(SHELL).then((cached) => cached ?? Response.error())),
    );
    return;
  }

  /* Same-origin static assets (JS, CSS, images, fonts): cache-first */
  e.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => {
        if (res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(request, clone));
        }
        return res;
      });
    }),
  );
});
