import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { collect, parseArgs } from "../run.js";
import { RavelryError } from "../ravelry.js";

const FIX = new URL("./fixtures/", import.meta.url);
const pattern = JSON.parse(await fs.readFile(new URL("ravelry-pattern.json", FIX), "utf8"));
const pat = pattern.pattern ?? pattern;
const mimuuXml = await fs.readFile(new URL("mimuu.xml", FIX), "utf8");

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), "emek-run-"));
const quiet = () => {};

/** Fake client: every search returns 2 fresh hits, getPattern returns the fixture with the asked id. */
function fakeClient({ failOnCall = 0 } = {}) {
  let calls = 0;
  let hit = 1000;
  const searches = [];
  const step = () => {
    calls += 1;
    if (failOnCall && calls === failOnCall) throw new RavelryError(429, "rate");
  };
  return {
    calls: () => calls,
    searches,
    remaining: () => 300 - calls,
    async searchPatterns(args) {
      searches.push(args);
      step();
      return { patterns: [{ id: ++hit }, { id: ++hit }], paginator: { page: 1, last_page: 1, results: 2 } };
    },
    async getPattern(id) {
      step();
      return { ...structuredClone(pat), id };
    },
  };
}

const feedsOk = async () => new Response(mimuuXml, { status: 200 });
const feeds403 = async () => new Response("", { status: 403 });

test("normal run writes records and index.json", async () => {
  const dir = await tmp();
  const res = await collect({
    client: fakeClient(), fetch: feedsOk, dataDir: dir,
    today: "2026-12-22T00:05:00.000Z", log: quiet, perCategoryNew: 2,
  });
  assert.ok(res.added >= 2, `added ${res.added}`);
  assert.equal(res.stopped, null);
  assert.ok(res.requests > 0);
  const index = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
  assert.equal(index.categories.length, 9);
  assert.ok(index.categories.some((c) => c.count > 0));
});

test("429 on the 3rd call stops Ravelry work but still writes index.json", async () => {
  const dir = await tmp();
  const res = await collect({
    client: fakeClient({ failOnCall: 3 }), fetch: feeds403, dataDir: dir,
    today: "2026-12-22T00:05:00.000Z", log: quiet,
  });
  assert.equal(res.stopped, "429");
  assert.ok(res.added >= 1, `added ${res.added}`);
  await fs.access(path.join(dir, "index.json"));
});

test("feeds answering 403 leave Ravelry records only", async () => {
  const dir = await tmp();
  const res = await collect({
    client: fakeClient(), fetch: feeds403, dataDir: dir,
    today: "2026-12-22T00:05:00.000Z", log: quiet, perCategoryNew: 2,
  });
  assert.ok(res.added >= 2);
  assert.equal(res.stopped, null);
  const all = [];
  for (const f of await fs.readdir(dir)) {
    if (f === "index.json" || f === "new.json") continue;
    all.push(...JSON.parse(await fs.readFile(path.join(dir, f), "utf8")));
  }
  assert.ok(all.length > 0);
  assert.ok(all.every((r) => r.source === "ravelry"));
});

test("with FEEDS empty a run makes no feed fetch", async () => {
  let fetches = 0;
  const res = await collect({
    client: fakeClient(), fetch: async () => { fetches += 1; return new Response("", { status: 200 }); },
    dataDir: await tmp(), today: "2026-12-22T00:05:00.000Z", log: quiet, perCategoryNew: 1,
  });
  assert.equal(fetches, 0);
  assert.ok(res.added > 0);
});

test("a run logs the summary line", async () => {
  const dir = await tmp();
  const lines = [];
  const opts = (c) => ({
    client: c, fetch: feeds403, dataDir: dir, today: "2026-12-22T00:05:00.000Z",
    log: (l) => lines.push(l), perCategoryNew: 1,
  });
  const first = await collect(opts(fakeClient()));
  assert.ok(first.added > 0);
  assert.match(lines.at(-1), /^added=\d+ requests=\d+ stopped=none$/);
});

const baseOpts = (client, dir, extra = {}) => ({
  client, fetch: feeds403, dataDir: dir, today: "2026-12-22T00:05:00.000Z", log: quiet, ...extra,
});

test("sort defaults to date in every search, Tunisian pass included", async () => {
  const client = fakeClient();
  await collect(baseOpts(client, await tmp(), { perCategoryNew: 1 }));
  assert.ok(client.searches.length > 0);
  assert.ok(client.searches.every((s) => s.sort === "date"));
});

test("sort option is passed to every searchPatterns call", async () => {
  const client = fakeClient();
  await collect(baseOpts(client, await tmp(), { perCategoryNew: 1, sort: "popularity" }));
  assert.ok(client.searches.some((s) => s.pa === "tunisian"));
  assert.ok(client.searches.some((s) => s.pa !== "tunisian"));
  assert.ok(client.searches.every((s) => s.sort === "popularity"));
});

test("Tunisian searches all happen before the first non-Tunisian search", async () => {
  const client = fakeClient();
  await collect(baseOpts(client, await tmp(), { perCategoryNew: 1 }));
  const flags = client.searches.map((s) => s.pa === "tunisian");
  const firstMain = flags.indexOf(false);
  const lastTunisian = flags.lastIndexOf(true);
  assert.ok(lastTunisian >= 0, "no Tunisian search");
  assert.ok(firstMain > lastTunisian, `first main ${firstMain}, last Tunisian ${lastTunisian}`);
  assert.ok(client.searches.slice(0, firstMain).every((s) => s.pc && s.craft === "crochet" && s.page === 1));
});

test("a budget stop in the main loop does not starve the Tunisian pass", async () => {
  const client = fakeClient({ failOnCall: 25 });
  const res = await collect(baseOpts(client, await tmp(), { perCategoryNew: 1 }));
  assert.equal(res.stopped, "429");
  assert.ok(client.searches.filter((s) => s.pa === "tunisian").length >= 8);
  assert.ok(client.searches.some((s) => s.pa !== "tunisian"), "stop must land in the main pass");
});

test("parseArgs: defaults (sort recently-popular)", () => {
  assert.deepEqual(parseArgs([], {}), { seed: 1, data: "site/data", perCategory: 30, sort: "recently-popular", addedAt: undefined });
  assert.equal(parseArgs([], { RAVELRY_ADDED_AT: "2026-12-20T16:00:00Z" }).addedAt, "2026-12-20T16:00:00.000Z");
  assert.equal(parseArgs([], { RAVELRY_ADDED_AT: "" }).addedAt, undefined);
  assert.equal(parseArgs([], { RAVELRY_ADDED_AT: "junk" }).addedAt, undefined);
});

test("parseArgs: --per-category and --sort flags", () => {
  const a = parseArgs(["--per-category", "200", "--sort", "popularity", "--seed", "3"], {});
  assert.equal(a.perCategory, 200);
  assert.equal(a.sort, "popularity");
  assert.equal(a.seed, 3);
});

test("parseArgs: env RAVELRY_PER_CATEGORY and RAVELRY_SORT; flags win", () => {
  const env = { RAVELRY_PER_CATEGORY: "75", RAVELRY_SORT: "best" };
  const e = parseArgs([], env);
  assert.equal(e.perCategory, 75);
  assert.equal(e.sort, "best");
  const f = parseArgs(["--per-category", "10", "--sort", "date"], env);
  assert.equal(f.perCategory, 10);
  assert.equal(f.sort, "date");
});

test("parseArgs: junk per-category falls back to 30", () => {
  assert.equal(parseArgs(["--per-category", "abc"], {}).perCategory, 30);
  assert.equal(parseArgs([], { RAVELRY_PER_CATEGORY: "0" }).perCategory, 30);
});

// ---------- incremental flush ----------

/** Fake client with `total` fresh patterns spread over search pages of 50; then searches come back empty. */
function bigClient(total, { onGetPattern } = {}) {
  let next = 5000;
  let handed = 0;
  return {
    async searchPatterns() {
      const patterns = [];
      while (patterns.length < 50 && handed < total) {
        patterns.push({ id: ++next });
        handed += 1;
      }
      return { patterns, paginator: { page: 1, last_page: 1, results: patterns.length } };
    },
    async getPattern(id) {
      onGetPattern?.(id);
      return { ...structuredClone(pat), id };
    },
  };
}

async function idsOnDisk(dir) {
  const all = [];
  for (const f of await fs.readdir(dir)) {
    if (f === "index.json" || f === "new.json") continue;
    assert.ok(f.endsWith(".json"), `stray file ${f}`);
    for (const r of JSON.parse(await fs.readFile(path.join(dir, f), "utf8"))) all.push(r.id);
  }
  return all;
}

test("250 new records with flushEvery 100 flush at least twice before the end and lose nothing", async () => {
  const dir = await tmp();
  const flushes = [];
  const res = await collect(baseOpts(bigClient(250), dir, {
    perCategoryNew: 1000, flushEvery: 100,
    onFlush: async (info) => {
      const index = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
      flushes.push({ ...info, counted: index.categories.reduce((n, c) => n + c.count, 0), on: (await idsOnDisk(dir)).length });
    },
  }));
  assert.equal(res.added, 250);
  const midway = flushes.filter((f) => f.reason !== "end");
  assert.ok(midway.length >= 2, `mid-run flushes ${midway.length}`);
  assert.equal(midway[0].reason, "count");
  assert.ok(midway[0].on > 0 && midway[0].on < 250, `first flush had ${midway[0].on} on disk`);
  assert.ok(midway[1].on > midway[0].on);
  assert.equal(flushes.at(-1).reason, "end");
  const ids = await idsOnDisk(dir);
  assert.equal(new Set(ids).size, ids.length, "duplicates on disk");
  for (let i = 5001; i <= 5250; i++) assert.ok(ids.includes(`ravelry:${i}`), `missing ${i}`);
});

test("a second run on the flushed data adds nothing and duplicates nothing", async () => {
  const dir = await tmp();
  const opts = () => baseOpts(bigClient(120), dir, { perCategoryNew: 1000, flushEvery: 50 });
  const first = await collect(opts());
  assert.equal(first.added, 120);
  const before = (await idsOnDisk(dir)).length;
  const second = await collect(opts());
  assert.equal(second.added, 0);
  assert.equal((await idsOnDisk(dir)).length, before);
});

test("the time-based flush fires on a fake clock, even when the count never does", async () => {
  const dir = await tmp();
  let t = Date.parse("2026-12-22T01:00:00.000Z");
  const reasons = [];
  const res = await collect(baseOpts(
    bigClient(30, { onGetPattern: () => { t += 60_000; } }), // each record takes one minute
    dir,
    { perCategoryNew: 1000, flushEvery: 1000, flushMs: 5 * 60_000, now: () => t, onFlush: ({ reason }) => reasons.push(reason) },
  ));
  assert.equal(res.added, 30);
  assert.ok(reasons.filter((r) => r === "time").length >= 3, `time flushes ${reasons.filter((r) => r === "time").length}`);
  assert.equal(reasons.at(-1), "end");
  assert.ok(!reasons.includes("count"));
});

test("without a clock tick and under flushEvery only the final write happens", async () => {
  const reasons = [];
  await collect(baseOpts(bigClient(30), await tmp(), {
    perCategoryNew: 1000, now: () => 0, onFlush: ({ reason }) => reasons.push(reason),
  }));
  assert.deepEqual(reasons, ["end"]);
});

test("an abort signal stops the run, writes what was collected, and reports stopped=signal", async () => {
  const dir = await tmp();
  const lines = [];
  const ac = new AbortController();
  let got = 0;
  const res = await collect(baseOpts(
    bigClient(250, { onGetPattern: () => { if (++got === 40) ac.abort(); } }),
    dir,
    { perCategoryNew: 1000, signal: ac.signal, log: (l) => lines.push(l) },
  ));
  assert.equal(res.stopped, "signal");
  assert.ok(res.added >= 40 && res.added < 250, `added ${res.added}`);
  assert.equal((await idsOnDisk(dir)).length >= res.added, true);
  assert.match(lines.at(-1), /^added=\d+ requests=\d+ stopped=signal$/);
});

test("collect: addedAt option stamps the new records, today still drives the files", async () => {
  const dir = await tmp();
  await collect({
    client: fakeClient(), fetch: feedsOk, dataDir: dir, log: quiet, perCategoryNew: 2,
    today: "2026-12-22T00:05:00.000Z", addedAt: "2026-12-20T16:00:00.000Z",
  });
  const patik = JSON.parse(await fs.readFile(path.join(dir, "patik.json"), "utf8"));
  assert.ok(patik.length > 0);
  assert.ok(patik.every((r) => r.addedAt === "2026-12-20T16:00:00.000Z"));
  const index = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
  assert.equal(index.updatedAt, "2026-12-22T00:05:00.000Z");
});
