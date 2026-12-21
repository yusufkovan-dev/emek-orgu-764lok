import { test } from "node:test";
import assert from "node:assert/strict";
import { stripRecords } from "../js/app.js";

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

test("stripRecords: nothing new -> 8 from all categories, deduped, stable within the day", async () => {
  const loader = { loadCategory: async (k) => (k === "a" ? catA : catB) };
  const a = await stripRecords(loader, index, [mk("o:1", 90)], NOW);
  const b = await stripRecords(loader, index, [mk("o:1", 90)], NOW);
  assert.equal(a.length, 8);
  assert.equal(new Set(a.map((r) => r.id)).size, 8);
  assert.deepEqual(a.map((r) => r.id), b.map((r) => r.id));
  const next = await stripRecords(loader, index, [mk("o:1", 90)], NOW + 24 * H);
  assert.notDeepEqual(a.map((r) => r.id), next.map((r) => r.id));
});

test("stripRecords: category load fails -> pick from new.json, never blank; no data -> empty", async () => {
  const loader = { loadCategory: async () => { throw new Error("offline"); } };
  const old = Array.from({ length: 12 }, (_, i) => mk("o:" + i, 90 + i));
  const out = await stripRecords(loader, index, old, NOW);
  assert.equal(out.length, 8);
  assert.deepEqual(await stripRecords(loader, index, [], NOW), []);
  assert.deepEqual(await stripRecords(loader, index, undefined, NOW), []);
});
