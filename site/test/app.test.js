import { test } from "node:test";
import assert from "node:assert/strict";
import { stripRecords, reloadOnTakeover } from "../js/app.js";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const H = 3600 * 1000;
const mk = (id, ageH) => ({ id, addedAt: new Date(NOW - ageH * H).toISOString() });
const index = { categories: [{ key: "a" }, { key: "b" }] };
const catA = Array.from({ length: 10 }, (_, i) => mk("a:" + i, 100 + i));
const catB = [mk("a:0", 100), ...Array.from({ length: 10 }, (_, i) => mk("b:" + i, 200 + i))]; // a:0 is a duplicate

test("stripRecords: something new -> only new items, max 8, no category load", async () => {
  let loaded = 0;
  const loader = { loadCategory: async () => (loaded++, []) };
  const fresh = [mk("n:1", 1), mk("o:1", 90), ...Array.from({ length: 9 }, (_, i) => mk("n:x" + i, 2 + i))];
  const out = await stripRecords(loader, index, fresh, NOW);
  assert.equal(out.length, 8);
  assert.ok(out.every((r) => r.id.startsWith("n:")));
  assert.equal(loaded, 0);
});

test("stripRecords: nothing new -> empty strip, no category load", async () => {
  let loads = 0;
  const loader = { loadCategory: async () => { loads += 1; return catA; } };
  assert.deepEqual(await stripRecords(loader, index, [mk("o:1", 90)], NOW), []);
  assert.equal(loads, 0);
});

test("stripRecords: no data -> empty", async () => {
  const loader = { loadCategory: async () => { throw new Error("offline"); } };
  assert.deepEqual(await stripRecords(loader, index, [], NOW), []);
  assert.deepEqual(await stripRecords(loader, index, undefined, NOW), []);
});

// ---------- interleave in the strip ----------
const mkc = (id, cat, ageH) => ({ id, categories: [cat], addedAt: new Date(NOW - ageH * H).toISOString() });
const cat0 = (r) => r.categories[0];

test("stripRecords: new items from several categories are interleaved, newest first inside each group, max 8", async () => {
  const loader = { loadCategory: async () => [] };
  const fresh = [
    ...Array.from({ length: 6 }, (_, i) => mkc("a:" + i, "atki", 1 + i)),
    mkc("p:0", "patik", 10),
    mkc("s:0", "sal", 11),
  ];
  const out = await stripRecords(loader, index, fresh, NOW);
  assert.equal(out.length, 8);
  assert.deepEqual(out.slice(0, 3).map(cat0), ["patik", "atki", "sal"]);
  assert.deepEqual(out.filter((r) => cat0(r) === "atki").map((r) => r.id), ["a:0", "a:1", "a:2", "a:3", "a:4", "a:5"]);
});


// ---------- reload once on SW takeover ----------
function fakeWin(controller) {
  const handlers = [];
  const win = {
    reloads: 0,
    location: { reload() { win.reloads++; } },
    navigator: { serviceWorker: { controller, addEventListener: (t, fn) => handlers.push([t, fn]) } },
    fire: () => handlers.filter(([t]) => t === "controllerchange").forEach(([, fn]) => fn()),
  };
  return win;
}

test("reloadOnTakeover: page had a controller -> reloads once, never loops", () => {
  const win = fakeWin({});
  reloadOnTakeover(win);
  win.fire();
  win.fire();
  assert.equal(win.reloads, 1);
});

test("reloadOnTakeover: first install (no controller) -> no reload; no service worker support is safe", () => {
  const win = fakeWin(null);
  reloadOnTakeover(win);
  win.fire();
  assert.equal(win.reloads, 0);
  assert.doesNotThrow(() => reloadOnTakeover({ navigator: {}, location: {} }));
});
