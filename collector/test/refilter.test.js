import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { refilter } from "../refilter.js";
import { loadStore, mergeRecords, writeStore } from "../store.js";
import { RavelryError } from "../ravelry.js";

const FIX = new URL("./fixtures/", import.meta.url);
const pat = JSON.parse(await fs.readFile(new URL("ravelry-pattern.json", FIX), "utf8")).pattern;
const TODAY = "2026-12-22T01:00:00.000Z";
const quiet = () => {};

function rec(id, categories, addedAt, source = "ravelry", extra = {}) {
  return {
    id, source, categories, tunisian: false, craft: "sis", title: `Old ${id}`,
    labels: { ozellikler: [] }, colors: [], photos: [{ url: `https://example.test/${id}.jpg` }],
    sourceUrl: `https://example.test/${id}`, addedAt, ...extra,
  };
}

async function seed(records) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "emek-refilter-"));
  const store = await loadStore(dir);
  mergeRecords(store, records, TODAY);
  await writeStore(dir, store, { today: TODAY });
  return dir;
}

/** Fake client: patterns[id] gives the pattern; a missing entry throws a RavelryError. */
function fakeClient(patterns, { failOn = null } = {}) {
  const asked = [];
  return {
    asked,
    async getPattern(id) {
      asked.push(id);
      if (failOn !== null && asked.length === failOn) throw new RavelryError(429, "rate");
      const p = patterns[id];
      if (!p) throw new RavelryError(404);
      return structuredClone(p);
    },
  };
}

const good = (id) => ({ ...structuredClone(pat), id });
const noCover = (id) => {
  const p = good(id);
  p.photos = p.photos.map((x) => ({ ...x, medium2_url: undefined }));
  return p;
};

async function readAll(dir) {
  const out = [];
  for (const f of await fs.readdir(dir)) {
    if (f === "index.json" || f === "new.json") continue;
    out.push(...JSON.parse(await fs.readFile(path.join(dir, f), "utf8")));
  }
  return out;
}

test("drops non-ravelry records without any request", async () => {
  const dir = await seed([rec("tgrt:1", ["patik"], "2026-12-20T00:00:00.000Z", "tgrt")]);
  const client = fakeClient({});
  const res = await refilter({ client, dataDir: dir, today: TODAY, log: quiet });
  assert.deepEqual(client.asked, []);
  assert.deepEqual({ kept: res.kept, dropped: res.dropped, requests: res.requests, stopped: res.stopped },
    { kept: 0, dropped: 1, requests: 0, stopped: null });
  assert.deepEqual(await readAll(dir), []);
});

test("keeps records that pass the gates, keeping original categories and addedAt; drops those that fail", async () => {
  const dir = await seed([
    rec("ravelry:1", ["atki", "sal"], "2026-12-01T00:00:00.000Z"),
    rec("ravelry:2", ["patik"], "2026-12-02T00:00:00.000Z"),
    rec("ravelry:3", ["paspas"], "2026-12-03T00:00:00.000Z"),
  ]);
  const client = fakeClient({ 1: good(1), 2: noCover(2), 3: { ...good(3), projects_count: 0, favorites_count: 0 } });
  const lines = [];
  const res = await refilter({ client, dataDir: dir, today: TODAY, log: (l) => lines.push(l) });
  assert.deepEqual([...client.asked].sort(), ["1", "2", "3"]); // the 2-category record is asked once
  assert.equal(res.kept, 1);
  assert.equal(res.dropped, 2);
  assert.equal(res.requests, 3);
  assert.equal(lines.at(-1), "kept=1 dropped=2 requests=3 stopped=none");
  const all = await readAll(dir);
  assert.deepEqual([...new Set(all.map((r) => r.id))], ["ravelry:1"]);
  const kept = all.find((r) => r.id === "ravelry:1");
  assert.deepEqual(kept.categories, ["atki", "sal"]);
  assert.equal(kept.addedAt, "2026-12-01T00:00:00.000Z");
  assert.equal(kept.title, "Sailor Slippers"); // refreshed from the pattern
  assert.equal(all.filter((r) => r.id === "ravelry:1").length, 2); // in both its category files
});

test("index counts equal file lengths and new.json is recomputed", async () => {
  const dir = await seed([
    rec("ravelry:1", ["atki"], "2026-12-21T00:00:00.000Z"),
    rec("ravelry:2", ["atki"], "2026-12-21T01:00:00.000Z"),
  ]);
  await refilter({ client: fakeClient({ 1: good(1), 2: noCover(2) }), dataDir: dir, today: TODAY, log: quiet });
  const index = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
  for (const c of index.categories) {
    const list = JSON.parse(await fs.readFile(path.join(dir, `${c.key}.json`), "utf8"));
    assert.equal(c.count, list.length);
  }
  const fresh = JSON.parse(await fs.readFile(path.join(dir, "new.json"), "utf8"));
  assert.deepEqual(fresh.map((r) => r.id), ["ravelry:1"]);
  assert.equal(index.newCount, 1);
});

test("a RavelryError stops the run and keeps the not-yet-checked records unchanged", async () => {
  const dir = await seed([
    rec("ravelry:1", ["atki"], "2026-12-03T00:00:00.000Z"),
    rec("ravelry:2", ["atki"], "2026-12-02T00:00:00.000Z"),
    rec("ravelry:3", ["atki"], "2026-12-01T00:00:00.000Z"),
    rec("tgrt:9", ["atki"], "2026-12-04T00:00:00.000Z", "tgrt"),
  ]);
  const client = fakeClient({ 1: noCover(1), 2: good(2), 3: good(3) }, { failOn: 2 });
  const lines = [];
  const res = await refilter({ client, dataDir: dir, today: TODAY, log: (l) => lines.push(l) });
  assert.equal(res.stopped, "429");
  assert.equal(res.requests, 2);
  assert.equal(lines.at(-1), "kept=2 dropped=2 requests=2 stopped=429");
  const all = await readAll(dir);
  assert.deepEqual(all.map((r) => r.id).sort(), ["ravelry:2", "ravelry:3"]);
  assert.equal(all.find((r) => r.id === "ravelry:2").title, "Old ravelry:2"); // unchanged
});

test("the summary line never carries credentials", async () => {
  const dir = await seed([rec("ravelry:1", ["atki"], "2026-12-03T00:00:00.000Z")]);
  const lines = [];
  await refilter({ client: fakeClient({ 1: good(1) }), dataDir: dir, today: TODAY, log: (l) => lines.push(l) });
  assert.match(lines.at(-1), /^kept=\d+ dropped=\d+ requests=\d+ stopped=\S+$/);
});
