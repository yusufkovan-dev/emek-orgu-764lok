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
