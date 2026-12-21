import { test } from "node:test";
import assert from "node:assert/strict";
import { difficultyWord, dateTr, chunk, escapeHtml, isNew, isSizeText, dayNumber, coverFor } from "../js/format.js";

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

// ---------- interleave by category ----------
import { interleaveByCategory, CATEGORY_ORDER } from "../js/format.js";

const ic = (id, ...categories) => ({ id, categories });

test("CATEGORY_ORDER matches the collector's category list", () => {
  assert.deepEqual(CATEGORY_ORDER, ["patik", "dantel", "paspas", "lif", "yelek", "sapka", "cetik", "atki", "sal", "cocuk"]);
});

test("interleaveByCategory: 5,1,1 items -> the first three come from three different categories; input unchanged", () => {
  const recs = [
    ic("a1", "atki"), ic("a2", "atki"), ic("a3", "atki"), ic("a4", "atki"), ic("a5", "atki"),
    ic("p1", "patik"), ic("s1", "sal"),
  ];
  const before = JSON.stringify(recs);
  const out = interleaveByCategory(recs);
  assert.equal(JSON.stringify(recs), before);
  assert.notEqual(out, recs);
  assert.equal(out.length, 7);
  assert.equal(new Set(out.slice(0, 3).map((r) => r.categories[0])).size, 3);
  assert.deepEqual(ids(out), ["p1", "a1", "s1", "a2", "a3", "a4", "a5"]); // order: patik, atki, sal
});

test("interleaveByCategory: keeps each group's incoming order; unknown keys after the known, first-seen order", () => {
  const recs = [ic("z1", "zzz"), ic("c1", "cocuk"), ic("y1", "yyy"), ic("c2", "cocuk"), ic("z2", "zzz"), ic("n1")];
  assert.deepEqual(ids(interleaveByCategory(recs)), ["c1", "z1", "y1", "n1", "c2", "z2"]);
});

test("interleaveByCategory: a multi-category record belongs to its first category; empty and bad input are safe", () => {
  const out = interleaveByCategory([ic("m1", "sal", "patik"), ic("p1", "patik")]);
  assert.deepEqual(ids(out), ["p1", "m1"]);
  assert.deepEqual(interleaveByCategory([]), []);
  assert.deepEqual(interleaveByCategory(undefined), []);
});

test("interleaveByCategory: a custom order is honoured", () => {
  const out = interleaveByCategory([ic("a", "atki"), ic("p", "patik")], ["atki", "patik"]);
  assert.deepEqual(ids(out), ["a", "p"]);
});

import { dailyInterleave } from "../js/format.js";

test("dailyInterleave: each category group is daily-ordered, then interleaved; input unchanged; stable within the day", () => {
  const recs = [
    ...Array.from({ length: 6 }, (_, i) => ({ id: "a:" + i, categories: ["atki"], addedAt: new Date(T0 - (100 + i) * HR).toISOString() })),
    { id: "p:0", categories: ["patik"], addedAt: new Date(T0 - 100 * HR).toISOString() },
    { id: "s:0", categories: ["sal"], addedAt: new Date(T0 - 100 * HR).toISOString() },
  ];
  const before = JSON.stringify(recs);
  const opts = { dayKey: "2026-12-22", salt: "yeni", now: T0 };
  const a = dailyInterleave(recs, opts);
  assert.equal(JSON.stringify(recs), before);
  assert.equal(a.length, 8);
  assert.deepEqual(ids(a), ids(dailyInterleave(recs, opts)));
  assert.deepEqual(a.slice(0, 3).map((r) => r.categories[0]), ["patik", "atki", "sal"]);
  assert.deepEqual(dailyInterleave(undefined, opts), []);
});

test("dayNumber: days since 1970-01-01 as seen in Istanbul", () => {
  assert.equal(dayNumber(Date.parse("2026-12-22T00:00:00+03:00")), Date.parse("2026-12-22T00:00:00Z") / 86400000);
  assert.equal(dayNumber(Date.parse("2026-12-21T21:00:00Z")), dayNumber(Date.parse("2026-12-22T12:00:00Z"))); // 00:00 vs 15:00 Istanbul
  assert.equal(dayNumber(Date.parse("2026-12-21T20:59:00Z")) + 1, dayNumber(Date.parse("2026-12-21T21:00:00Z")));
});

test("coverFor: picks covers[dayNumber % 7], falls back to cover", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const d = dayNumber(now);
  const covers = Array.from({ length: 7 }, (_, i) => `https://c/${i}.jpg`);
  const cat = { cover: "https://c/old.jpg", covers };
  assert.equal(coverFor(cat, now), covers[d % 7]);
  assert.equal(coverFor(cat, now + 86400000), covers[(d + 1) % 7]);
  assert.equal(coverFor({ cover: "https://c/old.jpg" }, now), "https://c/old.jpg");
  assert.equal(coverFor({ cover: "https://c/old.jpg", covers: [] }, now), "https://c/old.jpg");
  assert.equal(coverFor({ cover: "https://c/old.jpg", covers: covers.slice(0, 3) }, now), "https://c/old.jpg");
  assert.equal(coverFor({ cover: null, covers: [] }, now), null);
  assert.equal(coverFor(null, now), null);
});
