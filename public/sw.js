/*
 * ProductShell service worker: lets the installed app open offline without ever restoring
 * transactional UI.
 *
 *  - Never handled (always network): non-GET requests, /api/*, cross-origin requests (speech
 *    recognition, anything remote), and every checkout route (/checkout itself, /checkout/summary,
 *    /checkout/success) and /dev/*. Those pages depend on live state and never come from a cache.
 *  - Never stored: responses marked Cache-Control no-store or private, partial and opaque ones.
 *  - Navigations: network first; offline falls back to the cached page, then to the home shell.
 *    Pages hold no user data: the cart lives in localStorage, the conversation in memory.
 *  - /_next/static (content-hashed, immutable): cache first.
 *  - Product and brand imagery: stale-while-revalidate.
 *
 * The cache is named after the build (`/sw.js?v=<build id>`), so a deploy installs a new worker
 * that deletes the previous build's cache on activation.
 */
const BUILD = new URL(self.location.href).searchParams.get("v") || "dev";
const CACHE = `productshell-${BUILD}`;
const SHELL = ["/", "/manifest.webmanifest"];
const NEVER = /^\/(?:api|checkout|dev)(?:\/|$)/;
const IMMUTABLE = /^\/_next\/static\//;
const IMAGES = /^\/(?:catalog|figma|images|lottie|icons)\/|^\/_next\/image/;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("productshell-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function put(request, response) {
  if (!response.ok || response.status !== 200 || response.type === "opaque") return;
  if (/no-store|private/i.test(response.headers.get("Cache-Control") || "")) return;
  const copy = response.clone();
  caches.open(CACHE).then((cache) => cache.put(request, copy));
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER.test(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          put(request, response);
          return response;
        })
        .catch(
          async () =>
            (await caches.match(request, { ignoreSearch: true })) ??
            (await caches.match("/")) ??
            Response.error(),
        ),
    );
    return;
  }

  if (IMMUTABLE.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            put(request, response);
            return response;
          }),
      ),
    );
    return;
  }

  if (IMAGES.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            put(request, response);
            return response;
          })
          .catch(() => cached ?? Response.error());
        return cached ?? network;
      }),
    );
  }
});
