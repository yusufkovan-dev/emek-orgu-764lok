import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { collect } from "../run.js";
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
  const step = () => {
    calls += 1;
    if (failOnCall && calls === failOnCall) throw new RavelryError(429, "rate");
  };
  return {
    calls: () => calls,
    remaining: () => 300 - calls,
    async searchPatterns() {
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
  assert.equal(index.categories.length, 10);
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
