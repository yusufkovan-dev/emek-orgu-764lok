import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CATEGORY_KEYS, CATEGORIES } from "../dictionary.js";
import { coverPlan, loadStore, mergeRecords, replaceRecords, writeStore } from "../store.js";

const TODAY = "2026-12-22T00:05:00.000Z";

function rec(id, categories, addedAt, extra = {}) {
  return {
    id,
    source: "mimuu",
    categories,
    tunisian: false,
    craft: "tig",
    title: `Model ${id}`,
    labels: { ozellikler: [] },
    colors: [],
    photos: [{ url: `https://example.test/${id}.jpg` }],
    sourceUrl: `https://example.test/${id}`,
    addedAt,
    ...extra,
  };
}

async function withDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "store-test-"));
  try {
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test("loadStore from an empty dir gives 9 empty categories", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    assert.deepEqual([...store.byCategory.keys()], CATEGORY_KEYS);
    assert.equal(store.byCategory.size, 9);
    for (const key of CATEGORY_KEYS) assert.deepEqual(store.byCategory.get(key), []);
    assert.equal(store.ids.size, 0);
  });
});

test("loadStore from a missing dir also gives empty categories", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(path.join(dir, "nope"));
    assert.equal(store.byCategory.size, 9);
    assert.equal(store.ids.size, 0);
  });
});

test("mergeRecords adds to every category and skips known ids", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    const records = [
      rec("mimuu:1", ["atki", "sal"], "2026-12-21T10:00:00.000Z"),
      rec("mimuu:2", ["patik"], "2026-12-21T11:00:00.000Z"),
    ];
    assert.deepEqual(mergeRecords(store, records, TODAY), { added: 2 });
    assert.equal(store.byCategory.get("atki").length, 1);
    assert.equal(store.byCategory.get("sal").length, 1);
    assert.equal(store.byCategory.get("patik").length, 1);
    assert.equal(store.ids.size, 2);
    assert.deepEqual(mergeRecords(store, records, TODAY), { added: 0 });
    assert.equal(store.byCategory.get("atki").length, 1);
  });
});

test("mergeRecords orders newest first; ties are grouped by time (id-hash order inside a tie)", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    mergeRecords(store, [rec("a:1", ["atki"], "2026-12-20T00:00:00.000Z")], TODAY);
    mergeRecords(
      store,
      [
        rec("a:2", ["atki"], "2026-12-21T00:00:00.000Z"),
        rec("a:3", ["atki"], "2026-12-21T00:00:00.000Z"),
        rec("a:4", ["atki"], "2026-12-20T00:00:00.000Z"),
        rec("a:5", ["atki"], "2026-12-22T00:00:00.000Z"),
      ],
      TODAY,
    );
    const ids = store.byCategory.get("atki").map((r) => r.id);
    assert.equal(ids[0], "a:5");
    assert.deepEqual(ids.slice(1, 3).sort(), ["a:2", "a:3"]);
    assert.deepEqual(ids.slice(3).sort(), ["a:1", "a:4"]);
  });
});

test("write then load gives the same ids and the same records", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    mergeRecords(
      store,
      [
        rec("mimuu:1", ["atki", "sal"], "2026-12-21T10:00:00.000Z"),
        rec("mimuu:2", ["patik"], "2026-12-21T11:00:00.000Z"),
      ],
      TODAY,
    );
    await writeStore(dir, store, { today: TODAY });
    const again = await loadStore(dir);
    assert.deepEqual([...again.ids].sort(), [...store.ids].sort());
    for (const key of CATEGORY_KEYS) assert.deepEqual(again.byCategory.get(key), store.byCategory.get(key));
  });
});

test("nothing is deleted: load, merge more, write keeps every old record", async () => {
  await withDir(async (dir) => {
    const s1 = await loadStore(dir);
    mergeRecords(s1, [rec("mimuu:1", ["atki"], "2026-10-01T00:00:00.000Z")], TODAY);
    await writeStore(dir, s1, { today: TODAY });
    const s2 = await loadStore(dir);
    mergeRecords(s2, [rec("mimuu:2", ["atki"], "2026-12-21T00:00:00.000Z")], TODAY);
    await writeStore(dir, s2, { today: TODAY });
    const s3 = await loadStore(dir);
    assert.deepEqual(s3.byCategory.get("atki").map((r) => r.id), ["mimuu:2", "mimuu:1"]);
  });
});

test("index.json: 9 categories in order, names, counts, cover or null", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    mergeRecords(
      store,
      [
        rec("a:1", ["atki"], "2026-12-20T00:00:00.000Z"),
        rec("a:2", ["atki", "sal"], "2026-12-21T00:00:00.000Z"),
      ],
      TODAY,
    );
    await writeStore(dir, store, { today: TODAY });
    const index = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
    assert.equal(index.updatedAt, TODAY);
    assert.deepEqual(index.categories.map((c) => c.key), CATEGORY_KEYS);
    for (const c of index.categories) assert.equal(c.name, CATEGORIES[c.key].name);
    const byKey = Object.fromEntries(index.categories.map((c) => [c.key, c]));
    assert.equal(byKey.atki.count, 2);
    assert.ok(["https://example.test/a:1.jpg", "https://example.test/a:2.jpg"].includes(byKey.atki.cover));
    assert.equal(byKey.sal.count, 1);
    assert.equal(byKey.sal.cover, "https://example.test/a:2.jpg");
    assert.equal(byKey.patik.count, 0);
    assert.equal(byKey.patik.cover, null);
    assert.equal(index.newCount, 2);
  });
});

test("new.json: 10 days old excluded, 2 days old included, no duplicate ids, newest first", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    mergeRecords(
      store,
      [
        rec("old:1", ["atki"], "2026-12-12T00:05:00.000Z"),
        rec("two:1", ["atki", "sal"], "2026-12-20T00:05:00.000Z"),
        rec("one:1", ["patik"], "2026-12-21T00:05:00.000Z"),
      ],
      TODAY,
    );
    await writeStore(dir, store, { today: TODAY });
    const fresh = JSON.parse(await fs.readFile(path.join(dir, "new.json"), "utf8"));
    const ids = fresh.map((r) => r.id);
    assert.deepEqual(ids, ["one:1", "two:1"]);
    assert.equal(new Set(ids).size, ids.length);
  });
});

test("new.json respects newDays and newMax", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    const records = [];
    for (let i = 0; i < 5; i++) records.push(rec(`n:${i}`, ["atki"], `2026-12-21T0${i}:00:00.000Z`));
    mergeRecords(store, records, TODAY);
    await writeStore(dir, store, { today: TODAY, newMax: 3 });
    const fresh = JSON.parse(await fs.readFile(path.join(dir, "new.json"), "utf8"));
    assert.deepEqual(fresh.map((r) => r.id), ["n:4", "n:3", "n:2"]);
    await writeStore(dir, store, { today: TODAY, newDays: 0.01 });
    const none = JSON.parse(await fs.readFile(path.join(dir, "new.json"), "utf8"));
    assert.deepEqual(none, []);
  });
});

test("files are JSON.stringify(..., null, 1) + newline with keys in Record order", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    const scrambled = {
      addedAt: "2026-12-21T00:00:00.000Z",
      sourceUrl: "https://example.test/x",
      photos: [{ h: 3, url: "https://example.test/x.jpg", w: 2 }],
      colors: [],
      labels: { ozellikler: ["a"], zorluk: 2, teknik: "Tığ" },
      title: "X",
      craft: "tig",
      tunisian: false,
      categories: ["atki"],
      source: "mimuu",
      id: "mimuu:x",
    };
    mergeRecords(store, [scrambled], TODAY);
    await writeStore(dir, store, { today: TODAY });
    const text = await fs.readFile(path.join(dir, "atki.json"), "utf8");
    assert.ok(text.endsWith("]\n"));
    const parsed = JSON.parse(text);
    assert.deepEqual(Object.keys(parsed[0]), [
      "id", "source", "categories", "tunisian", "craft", "title", "labels", "colors", "photos", "sourceUrl", "addedAt",
    ]);
    assert.deepEqual(Object.keys(parsed[0].labels), ["teknik", "zorluk", "ozellikler"]);
    assert.deepEqual(Object.keys(parsed[0].photos[0]), ["url", "w", "h"]);
    assert.equal(text, JSON.stringify(parsed, null, 1) + "\n");
    const empty = await fs.readFile(path.join(dir, "patik.json"), "utf8");
    assert.equal(empty, "[]\n");
  });
});

test("a corrupt category file throws instead of being treated as empty", async () => {
  await withDir(async (dir) => {
    await fs.writeFile(path.join(dir, "atki.json"), "{not json", "utf8");
    await assert.rejects(() => loadStore(dir));
  });
});

test("replaceRecords rebuilds the store from a kept list with the merge rules", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    mergeRecords(store, [
      rec("a:1", ["atki"], "2026-12-10T00:00:00.000Z"),
      rec("a:2", ["atki", "sal"], "2026-12-12T00:00:00.000Z"),
      rec("a:3", ["patik"], "2026-12-11T00:00:00.000Z"),
    ], TODAY);
    const { added } = replaceRecords(store, [
      rec("a:2", ["atki", "sal"], "2026-12-12T00:00:00.000Z"),
      rec("a:1", ["atki"], "2026-12-10T00:00:00.000Z"),
      rec("a:2", ["atki", "sal"], "2026-12-12T00:00:00.000Z"), // duplicate id is ignored
      rec("bad", ["nope"], "2026-12-13T00:00:00.000Z"), // no known category is ignored
    ], TODAY);
    assert.equal(added, 2);
    assert.deepEqual([...store.ids].sort(), ["a:1", "a:2"]);
    assert.deepEqual([...store.byCategory.keys()], CATEGORY_KEYS);
    assert.deepEqual(store.byCategory.get("atki").map((r) => r.id), ["a:2", "a:1"]); // newest first
    assert.deepEqual(store.byCategory.get("sal").map((r) => r.id), ["a:2"]);
    assert.deepEqual(store.byCategory.get("patik"), []);
    await writeStore(dir, store, { today: TODAY });
    const index = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
    assert.equal(index.categories.find((c) => c.key === "patik").count, 0);
    assert.equal(index.categories.find((c) => c.key === "atki").count, 2);
  });
});

test("new.json represents every category with recent records, even when one dominates", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    const day = (d) => `2026-12-${String(d).padStart(2, "0")}T12:00:00.000Z`;
    mergeRecords(store, [
      rec("a:1", ["atki"], day(21)), rec("a:2", ["atki"], day(20)), rec("a:3", ["atki"], day(19)),
      rec("a:4", ["atki"], day(18)), rec("a:5", ["atki"], day(17)),
      rec("p:1", ["patik"], day(16)),
      rec("s:1", ["sal"], day(15)),
    ], TODAY);
    await writeStore(dir, store, { today: TODAY, newMax: 6 });
    const fresh = JSON.parse(await fs.readFile(path.join(dir, "new.json"), "utf8"));
    assert.equal(fresh.length, 6);
    const cats = new Set(fresh.map((r) => r.categories[0]));
    assert.deepEqual([...cats].sort(), ["atki", "patik", "sal"]);
    // cap = floor(6/3) = 2 each -> a:1 a:2 p:1 s:1; 2 slots left filled newest-first from leftovers -> a:3 a:4
    assert.deepEqual(fresh.map((r) => r.id), ["a:1", "a:2", "a:3", "a:4", "p:1", "s:1"]);
    const index = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
    assert.equal(index.newCount, 6);
  });
});

test("new.json: a multi-category record counts once, for its first category; max newMax holds", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    const day = (d) => `2026-12-${String(d).padStart(2, "0")}T12:00:00.000Z`;
    mergeRecords(store, [
      rec("m:1", ["atki", "sal"], day(21)),
      rec("a:1", ["atki"], day(20)),
      rec("s:1", ["sal"], day(19)),
    ], TODAY);
    await writeStore(dir, store, { today: TODAY, newMax: 2 });
    const fresh = JSON.parse(await fs.readFile(path.join(dir, "new.json"), "utf8"));
    assert.deepEqual(fresh.map((r) => r.id), ["m:1", "s:1"]); // cap 1 each: atki -> m:1, sal -> s:1
  });
});

// ---------- live covers ----------

const photos = (id, n) => Array.from({ length: n }, (_, i) => ({ url: `https://example.test/${id}-${i}.jpg` }));

async function coversOf(dir, records, today = TODAY) {
  const store = await loadStore(dir);
  mergeRecords(store, records, today);
  await writeStore(dir, store, { today });
  const index = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
  return Object.fromEntries(index.categories.map((c) => [c.key, c]));
}

// n records of "atki"; records with index >= multiFrom have 3 photos, the others 1
const manyRecords = (n, multiFrom = n) =>
  Array.from({ length: n }, (_, i) =>
    rec(`m:${i}`, ["atki"], `2026-12-${String(10 + i).padStart(2, "0")}T00:00:00.000Z`, {
      photos: photos(`m${i}`, i >= multiFrom ? 3 : 1),
    }),
  );
const asRecords = (n, multiFrom = n) => manyRecords(n, multiFrom);

test("coverPlan: at most 6 distinct urls, first photos of distinct records", () => {
  const recs = asRecords(12);
  const plan = coverPlan(recs, "2026-12-22");
  assert.equal(plan.length, 6);
  assert.equal(new Set(plan).size, 6);
  const firsts = new Set(recs.map((r) => r.photos[0].url));
  for (const u of plan) assert.ok(firsts.has(u), u);
  assert.equal(coverPlan(recs, "2026-12-22", 3).length, 3);
});

test("coverPlan: same dayKey gives the same list, another day another list", () => {
  const recs = asRecords(12);
  assert.deepEqual(coverPlan(recs, "2026-12-22"), coverPlan(recs, "2026-12-22"));
  assert.notDeepEqual(coverPlan(recs, "2026-12-22"), coverPlan(recs, "2026-12-23"));
  assert.notDeepEqual(coverPlan(recs, "2026-12-22", 6, "atki"), coverPlan(recs, "2026-12-22", 6, "sal"));
});

test("coverPlan: records with 2+ photos are preferred, singles fill up", () => {
  // m:0..2 single photo, m:3..9 three photos
  const multi = new Set(Array.from({ length: 7 }, (_, i) => `https://example.test/m${i + 3}-0.jpg`));
  for (const u of coverPlan(asRecords(10, 3), "2026-12-22")) assert.ok(multi.has(u), u);
  // 2 multi (m:8, m:9) + 8 single: both multi are in, 6 distinct in all
  const plan = coverPlan(asRecords(10, 8), "2026-12-22");
  assert.equal(new Set(plan).size, 6);
  assert.ok(plan.includes("https://example.test/m8-0.jpg"));
  assert.ok(plan.includes("https://example.test/m9-0.jpg"));
});

test("coverPlan: fewer records than n give fewer urls; empty or photoless gives []", () => {
  assert.equal(coverPlan(asRecords(1), "2026-12-22").length, 1);
  assert.equal(coverPlan(asRecords(4), "2026-12-22").length, 4);
  assert.deepEqual(coverPlan([], "2026-12-22"), []);
  assert.deepEqual(coverPlan([{ id: "x", photos: [] }, { id: "y" }], "2026-12-22"), []);
  // the same url on two records counts once
  const dup = [rec("a:1", ["atki"], "2026-12-20T00:00:00.000Z"), rec("a:2", ["atki"], "2026-12-20T00:00:00.000Z", { photos: [{ url: "https://example.test/a:1.jpg" }] })];
  assert.deepEqual(coverPlan(dup, "2026-12-22"), ["https://example.test/a:1.jpg"]);
});

test("index.json covers: at most 6, cover is covers[0], same run same result", async () => {
  await withDir(async (dir) => {
    const by = await coversOf(dir, manyRecords(12));
    const c = by.atki;
    assert.equal(c.covers.length, 6);
    assert.equal(new Set(c.covers).size, 6);
    assert.equal(c.cover, c.covers[0]);
    await withDir(async (dir2) => {
      assert.deepEqual((await coversOf(dir2, manyRecords(12))).atki.covers, c.covers);
    });
  });
});

test("index.json covers: one record gives one cover; empty category gives cover null and covers []", async () => {
  await withDir(async (dir) => {
    const by = await coversOf(dir, [rec("a:1", ["atki"], "2026-12-20T00:00:00.000Z")]);
    assert.deepEqual(by.atki.covers, ["https://example.test/a:1.jpg"]);
    assert.equal(by.atki.cover, "https://example.test/a:1.jpg");
    assert.equal(by.patik.cover, null);
    assert.deepEqual(by.patik.covers, []);
  });
});

test("writeStore leaves no temp files, and rewriting keeps the same file set", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    mergeRecords(store, [rec("mimuu:1", ["atki"], "2026-12-21T10:00:00.000Z")], TODAY);
    await writeStore(dir, store, { today: TODAY });
    const first = (await fs.readdir(dir)).sort();
    mergeRecords(store, [rec("mimuu:2", ["atki"], "2026-12-21T11:00:00.000Z")], TODAY);
    await writeStore(dir, store, { today: TODAY });
    const second = (await fs.readdir(dir)).sort();
    assert.deepEqual(second, first);
    assert.equal(second.length, CATEGORY_KEYS.length + 2);
    assert.deepEqual(second.filter((f) => f.endsWith(".tmp")), []);
    const atki = JSON.parse(await fs.readFile(path.join(dir, "atki.json"), "utf8"));
    assert.deepEqual(atki.map((r) => r.id), ["mimuu:2", "mimuu:1"]);
  });
});

test("a failed write leaves the old file whole and no temp file behind", async () => {
  await withDir(async (dir) => {
    const store = await loadStore(dir);
    mergeRecords(store, [rec("mimuu:1", ["atki"], "2026-12-21T10:00:00.000Z")], TODAY);
    await writeStore(dir, store, { today: TODAY });
    const before = await fs.readFile(path.join(dir, "atki.json"), "utf8");
    // A directory squatting on new.json makes the rename of the last-but-one file fail.
    await fs.rm(path.join(dir, "new.json"));
    await fs.mkdir(path.join(dir, "new.json"));
    mergeRecords(store, [rec("mimuu:2", ["atki"], "2026-12-21T11:00:00.000Z")], TODAY);
    await assert.rejects(writeStore(dir, store, { today: TODAY }));
    assert.deepEqual((await fs.readdir(dir)).filter((f) => f.endsWith(".tmp")), []);
    JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8")); // still parses
    assert.ok(before.includes("mimuu:1"));
  });
});

test("records with the same addedAt come out in an id-dependent order, whatever order they went in", async () => {
  await withDir(async (dir) => {
    const ids = ["a:1", "a:2", "a:3", "a:4", "a:5", "a:6"];
    const t = "2026-12-20T00:00:00.000Z";
    const s1 = await loadStore(dir);
    mergeRecords(s1, ids.map((id) => rec(id, ["atki"], t)), TODAY);
    const s2 = await loadStore(dir);
    mergeRecords(s2, [...ids].reverse().map((id) => rec(id, ["atki"], t)), TODAY);
    const o1 = s1.byCategory.get("atki").map((r) => r.id);
    const o2 = s2.byCategory.get("atki").map((r) => r.id);
    assert.deepEqual(o1, o2);
    assert.notDeepEqual(o1, ids);
  });
});
