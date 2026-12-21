// Service worker: shell cache-first, data network-first with cache fallback,
// cross-origin requests (photos, fonts) pass straight through and are never cached.
//
// BUMP VERSION whenever any shell file (html, css, js, icons, manifest) changes:
// the shell is served cache-first, so an unchanged VERSION keeps the old files on the phone.
const VERSION = "v12";
const SHELL_CACHE = `emek-shell-${VERSION}`;
const DATA_CACHE = "emek-data"; // same name data.js writes to; never deleted on activate

const SHELL = [
  "./",
  "index.html",
  "css/app.css",
  "js/app.js",
  "js/covers.js",
  "js/data.js",
  "js/format.js",
  "js/render.js",
  "js/seen.js",
  "js/stuck.js",
  "js/favorites.js", // added by Task 10
  "js/viewer.js",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // one missing file must not block the install
      Promise.allSettled(SHELL.map((url) => cache.add(url)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("emek-shell-") && k !== SHELL_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // photos, fonts: passthrough

  if (/\/data\/[^/]+\.json$/.test(url.pathname)) {
    event.respondWith(networkFirst(req));
    return;
  }
  event.respondWith(cacheFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return marked(hit);
    throw err;
  }
}

// tell the page this answer came from the cache, so it can show the offline notice
function marked(res) {
  const headers = new Headers(res.headers);
  headers.set("x-emek-cache", "1");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function cacheFirst(req) {
  const hit = await caches.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    return await fetch(req);
  } catch (err) {
    if (req.mode === "navigate") {
      const shell = await caches.match("index.html");
      if (shell) return shell;
    }
    throw err;
  }
}
