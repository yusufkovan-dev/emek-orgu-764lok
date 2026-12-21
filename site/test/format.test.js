import { test } from "node:test";
import assert from "node:assert/strict";
import { difficultyWord, dateTr, chunk, escapeHtml, isNew, isSizeText } from "../js/format.js";

test("difficultyWord maps 1-2 Kolay, 3 Orta, 4-5 Zor", () => {
  assert.equal(difficultyWord(1), "Kolay");
  assert.equal(difficultyWord(2), "Kolay");
  assert.equal(difficultyWord(3), "Orta");
  assert.equal(difficultyWord(4), "Zor");
  assert.equal(difficultyWord(5), "Zor");
});

test("dateTr writes day and Turkish month", () => {
  assert.equal(dateTr("2026-12-21"), "21 Aralık");
  assert.equal(dateTr("2026-01-05"), "5 Ocak");
  assert.equal(dateTr("2026-12-21T22:30:00.000Z"), "22 Aralık"); // Istanbul is UTC+3
  assert.equal(dateTr("x"), "");
});

test("chunk yields successive slices then an empty array", () => {
  const next = chunk(Array.from({ length: 70 }, (_, i) => i + 1), 30);
  assert.equal(next().length, 30);
  assert.equal(next().length, 30);
  assert.equal(next().length, 10);
  assert.equal(next().length, 0);
  assert.equal(next().length, 0);
});

test("chunk returns the items in order", () => {
  const next = chunk([1, 2, 3, 4, 5], 2);
  assert.deepEqual(next(), [1, 2]);
  assert.deepEqual(next(), [3, 4]);
  assert.deepEqual(next(), [5]);
});

test("escapeHtml escapes the five special characters", () => {
  assert.equal(escapeHtml("<b>&"), "&lt;b&gt;&amp;");
  assert.equal(escapeHtml(`"a" 'b'`), "&quot;a&quot; &#39;b&#39;");
  assert.equal(escapeHtml(undefined), "");
});

test("isNew is true inside 24 hours only", () => {
  const now = Date.parse("2026-12-22T12:00:00.000Z");
  const h = 60 * 60 * 1000;
  assert.equal(isNew({ addedAt: new Date(now - 23 * h).toISOString() }, now), true);
  assert.equal(isNew({ addedAt: new Date(now - 25 * h).toISOString() }, now), false);
  assert.equal(isNew({ addedAt: "x" }, now), false);
  assert.equal(isNew({}, now), false);
});

test("isSizeText is true only for size codes and numbers", () => {
  for (const t of ["UK 3 (4) 5 (6) 7 (8) / EU 36 (37) 38", "S, M, L, XL", "36-46", "9", "38/39/40", "EU 39–40", "XS, S, M, L", "2XL, 3xl", "10 cm", "EU 34-46 / US 4-12", "36…"]) {
    assert.equal(isSizeText(t), true, t);
  }
});

test("isSizeText is false for free English text, empty and non-strings", () => {
  for (const t of ["5 adult sizes between EU 34-46 or US 4-12", "Sm, med, lg", "One size", "Universal", "Baby 18-21, Kids 22-25, Adults 36-46", "EU", "cm", "", "   ", undefined, null, 42]) {
    assert.equal(isSizeText(t), false, String(t));
  }
});

// ---------- daily rotation ----------
import { dailyOrder, dailyPick, dayKeyOf } from "../js/format.js";

const T0 = Date.parse("2026-12-22T12:00:00Z");
const HR = 3600 * 1000;
const many = (n, ageH = 100) =>
  Array.from({ length: n }, (_, i) => ({ id: "r:" + i, addedAt: new Date(T0 - (ageH + i) * HR).toISOString() }));
const ids = (a) => a.map((r) => r.id);

test("dayKeyOf: local day in Istanbul", () => {
  assert.equal(dayKeyOf(Date.parse("2026-12-21T22:30:00Z")), "2026-12-22"); // UTC+3
  assert.equal(dayKeyOf(Date.parse("2026-12-21T20:59:00Z")), "2026-12-21");
});

test("dailyOrder: same dayKey and salt give the identical order", () => {
  const recs = many(30);
  const a = dailyOrder(recs, { dayKey: "2026-12-22", salt: "atki", now: T0 });
  const b = dailyOrder(recs, { dayKey: "2026-12-22", salt: "atki", now: T0 });
  assert.deepEqual(ids(a), ids(b));
  assert.equal(a.length, 30);
  assert.deepEqual(ids(a).sort(), ids(recs).sort());
});

test("dailyOrder: a different day (or salt) gives a different order for 10+ items", () => {
  const recs = many(20);
  const a = dailyOrder(recs, { dayKey: "2026-12-22", salt: "atki", now: T0 });
  const b = dailyOrder(recs, { dayKey: "2026-12-23", salt: "atki", now: T0 });
  const c = dailyOrder(recs, { dayKey: "2026-12-22", salt: "sal", now: T0 });
  assert.notDeepEqual(ids(a), ids(b));
  assert.notDeepEqual(ids(a), ids(c));
});

test("dailyOrder: new items come first, newest addedAt first; the rest follow", () => {
  const recs = [
    ...many(15),
    { id: "n:old", addedAt: new Date(T0 - 2 * HR).toISOString() },
    { id: "n:newest", addedAt: new Date(T0 - 1 * HR).toISOString() },
    { id: "n:mid", addedAt: new Date(T0 - 5 * HR).toISOString() },
  ];
  const out = dailyOrder(recs, { dayKey: "2026-12-22", salt: "x", now: T0 });
  assert.deepEqual(ids(out).slice(0, 3), ["n:newest", "n:old", "n:mid"]);
  assert.equal(out.length, 18);
});

test("dailyOrder: input array and items are not mutated; empty and bad input are safe", () => {
  const recs = many(12);
  const copy = JSON.stringify(recs);
  dailyOrder(recs, { dayKey: "d", now: T0 });
  assert.equal(JSON.stringify(recs), copy);
  assert.deepEqual(dailyOrder([], { dayKey: "d", now: T0 }), []);
  assert.deepEqual(dailyOrder(undefined, { dayKey: "d", now: T0 }), []);
});

test("dailyPick: first n of dailyOrder", () => {
  const recs = many(20);
  const opts = { dayKey: "2026-12-22", salt: "seçki", now: T0 };
  const pick = dailyPick(recs, 8, opts);
  assert.equal(pick.length, 8);
  assert.deepEqual(ids(pick), ids(dailyOrder(recs, opts).slice(0, 8)));
  assert.equal(dailyPick(many(3), 8, opts).length, 3);
});
