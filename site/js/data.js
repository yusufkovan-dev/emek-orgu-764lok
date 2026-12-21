// Data loading with cache fallback. No DOM access at module top level.
const CACHE_NAME = "emek-data";

export function createLoader({
  fetch = globalThis.fetch,
  caches = globalThis.caches,
  base = "data/",
  onCacheFallback = () => {},
} = {}) {
  async function openCache() {
    if (!caches) return null;
    try {
      return await caches.open(CACHE_NAME);
    } catch {
      return null;
    }
  }

  async function load(file) {
    const url = base + file;
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (!res || !res.ok) throw new Error("http " + (res && res.status));
      const copy = res.clone();
      const json = await res.json();
      // the service worker marks answers it served from its own cache
      const fromSw = !!(res.headers && res.headers.get && res.headers.get("x-emek-cache"));
      if (fromSw) onCacheFallback(file);
      const cache = fromSw ? null : await openCache();
      if (cache) {
        try {
          await cache.put(url, copy);
        } catch {
          // a failed cache write must never break a good answer
        }
      }
      return json;
    } catch {
      const cache = await openCache();
      const hit = cache ? await cache.match(url).catch(() => undefined) : undefined;
      if (hit) {
        onCacheFallback(file);
        return hit.json();
      }
      throw new Error("offline");
    }
  }

  return {
    loadIndex: () => load("index.json"),
    loadCategory: (key) => load(`${key}.json`),
    loadNew: () => load("new.json"),
  };
}
