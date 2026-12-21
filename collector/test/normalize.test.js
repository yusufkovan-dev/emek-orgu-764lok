import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ravelryToRecord } from "../normalize.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/ravelry-pattern.json", import.meta.url), "utf8"));
const base = () => structuredClone(fixture.pattern);

test("fixture pattern becomes a full record", () => {
  const r = ravelryToRecord(base(), "patik", "2026-12-21");
  assert.equal(r.id, "ravelry:7471498");
  assert.equal(r.source, "ravelry");
  assert.deepEqual(r.categories, ["patik"]);
  assert.equal(r.tunisian, false);
  assert.equal(r.craft, "sis");
  assert.equal(r.labels.teknik, "Şiş");
  assert.equal(r.labels.ipKalinligi, "Çok kalın");
  assert.equal(r.labels.tigSis, "8.0 mm şiş");
  assert.ok(r.labels.ipAdi.includes("DROPS Snow"));
  assert.equal(r.labels.zorluk, 1);
  assert.ok(r.labels.ozellikler.includes("Keçeleştirilmiş"));
  assert.ok(r.labels.ozellikler.includes("Çizgili"));
  assert.ok(!r.labels.ozellikler.includes("chart"));
  assert.equal("iplik" in r.labels, false);
  assert.equal(r.photos.length, 6);
  for (const p of r.photos) assert.ok(p.url.startsWith("https://"));
  assert.equal(r.addedAt, "2026-12-21");
  assert.ok(r.sourceUrl.endsWith("/sailor-slippers"));
  assert.equal(r.title, "Sailor Slippers");
});

test("beden is trimmed and cut at 60 chars with an ellipsis", () => {
  const long = ravelryToRecord(base(), "patik", "2026-12-21");
  assert.equal(long.labels.beden.length, 61);
  assert.ok(long.labels.beden.endsWith("…"));
  const p = base();
  p.sizes_available = "  S-M  ";
  assert.equal(ravelryToRecord(p, "patik", "2026-12-21").labels.beden, "S-M");
});

test("undefined label fields are omitted, not null", () => {
  const p = base();
  delete p.yarn_weight; delete p.sizes_available; delete p.packs; delete p.pattern_needle_sizes; delete p.difficulty_average;
  const r = ravelryToRecord(p, "patik", "2026-12-21");
  for (const k of ["ipKalinligi", "tigSis", "ipAdi", "beden", "zorluk", "iplik"]) assert.equal(k in r.labels, false, k);
  assert.deepEqual(r.colors, []);
});

test("no photo with a url gives null", () => {
  const p = base();
  p.photos = [];
  assert.equal(ravelryToRecord(p, "patik", "2026-12-21"), null);
  p.photos = [{ sort_order: 1 }];
  assert.equal(ravelryToRecord(p, "patik", "2026-12-21"), null);
});

test("photos are sorted by sort_order; a non-cover photo falls back to medium_url", () => {
  const p = base();
  p.photos = [
    { sort_order: 2, medium_url: "https://x/b.jpg" },
    { sort_order: 1, medium2_url: "https://x/a.jpg", medium_url: "https://x/a-small.jpg" },
  ];
  assert.deepEqual(ravelryToRecord(p, "patik", "2026-12-21").photos, [{ url: "https://x/a.jpg" }, { url: "https://x/b.jpg" }]);
});

test("gate photo: the cover (first by sort_order) must have medium2_url", () => {
  const p = base();
  p.photos = [
    { sort_order: 1, medium_url: "https://x/a.jpg" },
    { sort_order: 2, medium2_url: "https://x/b.jpg" },
  ];
  assert.equal(ravelryToRecord(p, "patik", "2026-12-21"), null);
  p.photos[0].medium2_url = "https://x/a2.jpg";
  assert.equal(ravelryToRecord(p, "patik", "2026-12-21").photos[0].url, "https://x/a2.jpg");
});

test("gate content: needs a yarn weight, needle, yarn name or at least one feature label", () => {
  const bare = () => {
    const p = base();
    delete p.yarn_weight; delete p.packs; delete p.pattern_needle_sizes; p.pattern_attributes = [];
    return p;
  };
  assert.equal(ravelryToRecord(bare(), "patik", "2026-12-21"), null);
  const w = bare(); w.yarn_weight = base().yarn_weight;
  assert.ok(ravelryToRecord(w, "patik", "2026-12-21"));
  const n = bare(); n.pattern_needle_sizes = base().pattern_needle_sizes;
  assert.ok(ravelryToRecord(n, "patik", "2026-12-21"));
  const y = bare(); y.packs = base().packs;
  assert.ok(ravelryToRecord(y, "patik", "2026-12-21"));
  const o = bare(); o.pattern_attributes = [{ permalink: "felted" }];
  assert.ok(ravelryToRecord(o, "patik", "2026-12-21"));
});

test("gate interest: projects_count and favorites_count both 0 or missing gives null", () => {
  const p = base();
  p.projects_count = 0; p.favorites_count = 0;
  assert.equal(ravelryToRecord(p, "patik", "2026-12-21"), null);
  delete p.projects_count; delete p.favorites_count;
  assert.equal(ravelryToRecord(p, "patik", "2026-12-21"), null);
  p.projects_count = 0; p.favorites_count = 1;
  assert.ok(ravelryToRecord(p, "patik", "2026-12-21"));
  p.projects_count = 3; delete p.favorites_count;
  assert.ok(ravelryToRecord(p, "patik", "2026-12-21"));
});

test("child attribute adds cocuk after the object category", () => {
  const p = base();
  p.pattern_attributes.push({ permalink: "child" });
  assert.deepEqual(ravelryToRecord(p, "patik", "2026-12-21").categories, ["patik", "cocuk"]);
});

test("categoryKey cocuk derives the object category from pattern_categories", () => {
  const p = base();
  p.pattern_attributes.push({ permalink: "child" });
  assert.deepEqual(ravelryToRecord(p, "cocuk", "2026-12-21").categories, ["cocuk", "patik"]);
  p.pattern_categories = [{ permalink: "beanie-toque", parent: { permalink: "hat", parent: { permalink: "head" } } }];
  assert.deepEqual(ravelryToRecord(p, "cocuk", "2026-12-21").categories, ["cocuk", "sapka"]);
  p.pattern_categories = [{ permalink: "sweater", parent: { permalink: "clothing" } }];
  assert.deepEqual(ravelryToRecord(p, "cocuk", "2026-12-21").categories, ["cocuk"]);
});

test("tunisian attribute", () => {
  const p = base();
  p.pattern_attributes.push({ permalink: "tunisian" });
  const r = ravelryToRecord(p, "patik", "2026-12-21");
  assert.equal(r.tunisian, true);
  assert.equal(r.craft, "tunus");
  assert.ok(!r.labels.ozellikler.includes("Tunus işi"));
  assert.equal(r.labels.tigSis, "8.0 mm gagalı şiş");
});

test("colors: mapped colour families plus non-empty colorways, unique", () => {
  const p = base();
  p.packs = [
    { yarn_name: "A", color_family_id: 1, colorway: "Poppy" },
    { yarn_name: "B", color_family_id: 1, colorway: "" },
    { yarn_name: "C", color_family_id: 99, colorway: "Poppy" },
    { yarn_name: "D", color_family_id: null, colorway: null },
  ];
  assert.deepEqual(ravelryToRecord(p, "patik", "2026-12-21").colors, ["Kırmızı", "Poppy"]);
});
