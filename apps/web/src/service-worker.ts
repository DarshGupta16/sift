/// <reference types="@sveltejs/kit" />
/**
 * @arch-archetype edge-cache
 * @arch-rule Cache only explicit read surfaces and never intercept unsafe writes.
 * @arch-summary Implements the Sift PWA cache matrix and offline navigation fallback.
 * @arch-assumes SvelteKit injects build, files, and version at compile time.
 */
import { build, files, version } from "$service-worker";
const STATIC_CACHE = `sift-static-${version}`;
const PAGE_CACHE = `sift-pages-${version}`;
const FONT_CACHE = "sift-fonts-v1";
const ASSETS = [...build, ...files];
const SWR_ROUTES = new Set(["/", "/feed", "/watchlist", "/collections", "/analytics", "/settings", "/audits"]);
const NEVER = ["/api/events", "/api/novnc/ws", "/api/health", "/api/sessions/", "/api/browser/", "/browser", "/onboarding"];
const fallbackHtml = (title: string, message: string) =>
  `<!doctype html><html><meta name="viewport" content="width=device-width"><meta name="theme-color" content="#f6f3ec"><style>body{margin:0;background:#f6f3ec;color:#1a1916;font:16px system-ui}main{max-width:38rem;margin:15vh auto;padding:2rem}h1{font:40px Georgia}a{color:#8c2d19;margin-right:1rem}</style><main><h1>${title}</h1><p>${message}</p><a href="/">Edition</a><a href="/feed">Feed</a><a href="/collections">Collections</a></main></html>`;
const fallbackResponse = () => {
  // @arch-flow-step Distinguishes browser offline state from an unreachable local server.
  const isOffline = typeof self.navigator !== "undefined" && self.navigator.onLine === false;
  const html = isOffline
    ? fallbackHtml("You're offline.", "This page isn't available in your offline cache yet.")
    : fallbackHtml("Server unreachable.", "You're online, but Sift at this address isn't responding right now. Confirm the app container or dev server is running.");
  return new Response(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
};
const isSwrRoute = (path: string) => {
  // @arch-flow-step Normalizes SvelteKit data URLs to the owning route before allowlisting.
  const normalized = path.replace(/\/__data\.json$/, "").replace(/\/$/, "") || "/";
  return SWR_ROUTES.has(normalized) || normalized.startsWith("/collections/");
};
async function purgeRouteCaches(paths?: string[]) {
  // @arch-flow-step Removes only route HTML and data cache entries affected by a mutation.
  const cache = await caches.open(PAGE_CACHE);
  if (!paths) { await cache.keys().then((keys) => Promise.all(keys.map((key) => cache.delete(key)))); return; }
  for (const path of paths) for (const key of await cache.keys()) {
    const url = new URL(key.url);
    const normalized = url.pathname.replace(/\/__data\.json$/, "").replace(/\/$/, "") || "/";
    if (path.endsWith("/*")) {
      const prefix = path.slice(0, -1);
      if (normalized.startsWith(prefix)) await cache.delete(key);
    } else if (url.pathname === path || url.pathname === `${path.replace(/\/$/, "")}/__data.json`) {
      await cache.delete(key);
    }
  }
}
function cacheFirst(event: FetchEvent, request: Request, cacheName: string) {
  return caches.open(cacheName).then(async (cache) => {
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) event.waitUntil(cache.put(request, response.clone()));
    return response;
  });
}
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => (key.startsWith("sift-static-") || key.startsWith("sift-pages-")) && key !== STATIC_CACHE && key !== PAGE_CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("message", (event: ExtendableMessageEvent) => {
  if (event.data?.type === "INVALIDATE_ROUTES") event.waitUntil(purgeRouteCaches(event.data.paths));
});
self.addEventListener("fetch", (event: FetchEvent) => {
  const request = event.request; const url = new URL(request.url);
  if (request.method !== "GET") {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok && url.origin === self.location.origin && url.pathname.startsWith("/api/")) {
        const p = url.pathname;
        const paths = p.startsWith("/api/posts/")
          ? ["/", "/feed", "/watchlist", "/audits", "/collections", "/collections/*"]
          : p.startsWith("/api/collections")
            ? ["/", "/feed", "/collections", "/collections/*"]
            : p === "/api/settings"
              ? undefined
              : p.startsWith("/api/watchlist")
                ? ["/watchlist", "/"]
                : p.startsWith("/api/brief/")
                  ? ["/"]
                  : p.startsWith("/api/profile")
                    ? ["/settings", "/audits"]
                    : p.startsWith("/api/audits/")
                      ? ["/audits", "/settings"]
                      : [];
        event.waitUntil(purgeRouteCaches(paths));
      }
      return response;
    }));
    return;
  }
  if (NEVER.some((path) => url.pathname === path || url.pathname.startsWith(path))) {
    if (url.pathname === "/browser" || url.pathname.startsWith("/onboarding")) event.respondWith(fetch(request).catch(() => fallbackResponse()));
    return;
  }
  if (url.origin === self.location.origin && (ASSETS.includes(url.pathname) || url.pathname.startsWith("/_app/immutable/"))) {
    event.respondWith(cacheFirst(event, request, STATIC_CACHE));
    return;
  }
  if (url.hostname === "fonts.gstatic.com") {
    event.respondWith(cacheFirst(event, request, FONT_CACHE));
    return;
  }
  if (url.hostname === "fonts.googleapis.com") {
    event.respondWith(caches.open(FONT_CACHE).then(async (cache) => { const cached = await cache.match(request); const update = fetch(request).then(async (r) => { if (r.ok) await cache.put(request, r.clone()); return r; }); if (cached) { event.waitUntil(update.then(() => undefined).catch(() => undefined)); return cached; } return update; }));
    return;
  }
  if (url.origin === self.location.origin && isSwrRoute(url.pathname)) {
    event.respondWith(caches.open(PAGE_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const update = fetch(request).then(async (response) => { if (response.ok) await cache.put(request, response.clone()); return response; });
      if (cached) { event.waitUntil(update.then(() => undefined).catch(() => undefined)); return cached; }
      try { return await update; } catch { if (request.mode === "navigate") return fallbackResponse(); throw new Error("Network unavailable"); }
    }));
  }
});
