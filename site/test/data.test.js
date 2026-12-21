import { test } from "node:test";
import assert from "node:assert/strict";
import { createLoader } from "../js/data.js";

function okFetch(payload, calls = []) {
  return async (url, opts) => {
    calls.push({ url, opts });
    return {
      ok: true,
      status: 200,
      clone() { return this; },
      async json() { return payload; },
    };
  };
}
const failFetch = async () => { throw new TypeError("Failed to fetch"); };

function fakeCaches(store = new Map(), puts = []) {
  return {
    puts,
    async open(name) {
      assert.equal(name, "emek-data");
      return {
        async put(key, res) { puts.push(key); store.set(key, res); },
        async match(key) { return store.get(key); },
      };
    },
  };
}

test("network ok: returns JSON, asks for no-cache, and puts the clone in emek-data", async () => {
  const calls = [];
  const caches = fakeCaches();
  const loader = createLoader({ fetch: okFetch({ categories: [] }, calls), caches });
  assert.deepEqual(await loader.loadIndex(), { categories: [] });
  assert.equal(calls[0].url, "data/index.json");
  assert.deepEqual(calls[0].opts, { cache: "no-cache" });
  assert.equal(caches.puts.length, 1);
});

test("loadCategory and loadNew read the right files", async () => {
  const calls = [];
  const loader = createLoader({ fetch: okFetch([], calls), caches: fakeCaches() });
  await loader.loadCategory("atki");
  await loader.loadNew();
  assert.deepEqual(calls.map((c) => c.url), ["data/atki.json", "data/new.json"]);
});

test("network throws: returns the cached JSON", async () => {
  const caches = fakeCaches();
  await createLoader({ fetch: okFetch([{ id: "a" }]), caches }).loadCategory("sal");
  const loader = createLoader({ fetch: failFetch, caches });
  assert.deepEqual(await loader.loadCategory("sal"), [{ id: "a" }]);
});

test("onCacheFallback fires only when the cache answered", async () => {
  const caches = fakeCaches();
  const seen = [];
  await createLoader({ fetch: okFetch([1]), caches, onCacheFallback: (f) => seen.push(f) }).loadNew();
  assert.deepEqual(seen, []);
  await createLoader({ fetch: failFetch, caches, onCacheFallback: (f) => seen.push(f) }).loadNew();
  assert.deepEqual(seen, ["new.json"]);
});

test("an answer the service worker marked as cached counts as a fallback and is not re-cached", async () => {
  const caches = fakeCaches();
  const seen = [];
  const marked = async () => ({ ok: true, status: 200, headers: new Headers({ "x-emek-cache": "1" }), clone() { return this; }, async json() { return [7]; } });
  const out = await createLoader({ fetch: marked, caches, onCacheFallback: (f) => seen.push(f) }).loadNew();
  assert.deepEqual(out, [7]);
  assert.deepEqual(seen, ["new.json"]);
  assert.equal(caches.puts.length, 0);
});

test("HTTP error status counts as a failure and falls back to cache", async () => {
  const caches = fakeCaches();
  await createLoader({ fetch: okFetch([{ id: "a" }]), caches }).loadCategory("sal");
  const bad = async () => ({ ok: false, status: 404, clone() { return this; }, async json() { return {}; } });
  assert.deepEqual(await createLoader({ fetch: bad, caches }).loadCategory("sal"), [{ id: "a" }]);
});

test("both fail: rejects with message offline", async () => {
  const loader = createLoader({ fetch: failFetch, caches: fakeCaches() });
  await assert.rejects(loader.loadIndex(), { message: "offline" });
});

test("caches undefined and network ok: still returns JSON", async () => {
  const loader = createLoader({ fetch: okFetch({ a: 1 }), caches: undefined });
  assert.deepEqual(await loader.loadNew(), { a: 1 });
});

test("caches undefined and network fails: rejects with offline", async () => {
  const loader = createLoader({ fetch: failFetch, caches: undefined });
  await assert.rejects(loader.loadNew(), { message: "offline" });
});

test("a failing cache write does not break a good network answer", async () => {
  const caches = { async open() { throw new Error("quota"); } };
  const loader = createLoader({ fetch: okFetch({ ok: 1 }), caches });
  assert.deepEqual(await loader.loadIndex(), { ok: 1 });
});

test("a custom base is used", async () => {
  const calls = [];
  const loader = createLoader({ fetch: okFetch([], calls), caches: undefined, base: "x/" });
  await loader.loadNew();
  assert.equal(calls[0].url, "x/new.json");
});
