import test from "node:test";
import assert from "node:assert/strict";
import {
  CATEGORY_KEYS, CATEGORIES, AGE_ATTRIBUTE_CATEGORIES, craftLabel, yarnWeightLabel,
  needleLabel, attributeLabels, difficultyLevel, colorFamilyLabel,
  categoriesFromTitle, extraCategoriesFromAttributes, PC_TO_KEY, categoryFromPatternCategories,
} from "../dictionary.js";

test("CATEGORY_KEYS has the ten categories in plan order", () => {
  assert.equal(CATEGORY_KEYS.length, 10);
  assert.deepEqual(CATEGORY_KEYS, ["patik", "dantel", "paspas", "lif", "yelek", "sapka", "cetik", "atki", "sal", "cocuk"]);
});

test("CATEGORIES carry name, ravelry filters and keywords", () => {
  for (const key of CATEGORY_KEYS) {
    const c = CATEGORIES[key];
    assert.equal(typeof c.name, "string", key);
    assert.deepEqual(c.ravelry.crafts, ["crochet", "knitting"], key);
    assert.ok(Array.isArray(c.ravelry.pc), key);
    assert.ok(c.keywords.length > 0, key);
  }
  assert.deepEqual(CATEGORIES.patik.ravelry.pc, ["slippers"]);
  assert.deepEqual(CATEGORIES.cetik.ravelry.pc, []);
  assert.equal(CATEGORIES.cetik.ravelry.query, "çetik");
  assert.deepEqual(CATEGORIES.dantel.ravelry.pc, ["doily", "tablerunner", "tablecloth", "placemat"]);
  assert.deepEqual(CATEGORIES.lif.ravelry.pc, ["washcloth", "bathmitt", "scrubber"]);
  assert.deepEqual(CATEGORIES.sal.ravelry.pc, ["shawl-wrap"]);
  assert.deepEqual(CATEGORIES.cocuk.ravelry.pc, []);
  assert.equal(CATEGORIES.cocuk.ravelry.pa, "child");
  assert.deepEqual(CATEGORIES.cocuk.keywords, ["çocuk", "cocuk", "kız", "erkek çocuk"]);
  assert.equal(CATEGORIES.sapka.name, "Şapka");
  assert.equal(CATEGORIES.atki.name, "Atkı");
  assert.equal(CATEGORIES.cocuk.name, "Çocuk");
});

test("craftLabel", () => {
  assert.deepEqual(craftLabel("Crochet", false), { craft: "tig", teknik: "Tığ" });
  assert.deepEqual(craftLabel("Knitting", false), { craft: "sis", teknik: "Şiş" });
  assert.equal(craftLabel("Knitting", true).craft, "tunus");
  assert.equal(craftLabel("Crochet", true).teknik, "Tunus işi, gagalı şiş");
  assert.deepEqual(craftLabel(undefined, false), { craft: "bilinmiyor" });
});

test("yarnWeightLabel", () => {
  assert.equal(yarnWeightLabel("Super Bulky"), "Çok kalın");
  assert.equal(yarnWeightLabel("Thread"), "İplik (dantel ipi)");
  assert.equal(yarnWeightLabel("Jumbo"), "Çok kalın (jumbo)");
  assert.equal(yarnWeightLabel("Nonsense"), undefined);
  assert.equal(yarnWeightLabel(undefined), undefined);
});

test("needleLabel", () => {
  // real Ravelry shape: metric is a number, pretty_metric has no unit, hook is a letter
  const crochet = { metric: 8, pretty_metric: "8", hook: "L", crochet: true, knitting: false };
  assert.equal(needleLabel(crochet, false), "8.0 mm tığ");
  assert.equal(needleLabel(crochet, true), "8.0 mm gagalı şiş");
  assert.equal(needleLabel({ metric: 8, pretty_metric: "8", hook: "L", knitting: true, crochet: false }, false), "8.0 mm şiş");
  assert.equal(needleLabel({ metric: 3.5, pretty_metric: "3.5", knitting: true, crochet: false }, false), "3.5 mm şiş");
  assert.equal(needleLabel({ metric: 3.5, crochet: true, knitting: false }, false), "3.5 mm tığ");
  assert.equal(needleLabel({ metric: 2.25, knitting: true }, false), "2.25 mm şiş");
  assert.equal(needleLabel({ metric: 4, knitting: true }, false), "4.0 mm şiş");
  assert.equal(needleLabel({ pretty_metric: "5", hook: "H" }, false), "5 mm tığ");
  assert.equal(needleLabel({ pretty_metric: "5" }, false), "5 mm şiş");
  assert.equal(needleLabel({ metric: 0 }, false), undefined);
  assert.equal(needleLabel({ hook: "L" }, false), undefined);
  assert.equal(needleLabel(undefined, false), undefined);
});

test("PC_TO_KEY maps Ravelry pattern categories to our keys", () => {
  assert.deepEqual(PC_TO_KEY, {
    slippers: "patik", doily: "dantel", tablerunner: "dantel", tablecloth: "dantel", placemat: "dantel",
    rug: "paspas", washcloth: "lif", bathmitt: "lif", scrubber: "lif", vest: "yelek", hat: "sapka",
    scarf: "atki", "shawl-wrap": "sal",
  });
});

test("categoryFromPatternCategories uses own permalink or any ancestor's", () => {
  const slippers = [{ permalink: "slippers", parent: { permalink: "feet-legs", parent: { permalink: "accessories" } } }];
  assert.equal(categoryFromPatternCategories(slippers), "patik");
  const beanie = [{ permalink: "beanie-toque", parent: { permalink: "hat", parent: { permalink: "head" } } }];
  assert.equal(categoryFromPatternCategories(beanie), "sapka");
  assert.equal(categoryFromPatternCategories([{ permalink: "sweater", parent: { permalink: "clothing" } }]), undefined);
  assert.equal(categoryFromPatternCategories([{ permalink: "sweater" }, { permalink: "scarf" }]), "atki");
  assert.equal(categoryFromPatternCategories([]), undefined);
  assert.equal(categoryFromPatternCategories(undefined), undefined);
});

test("attributeLabels drops unknown, keeps order, no duplicates", () => {
  assert.deepEqual(attributeLabels(["unisex", "chart", "felted", "felted"]), ["Unisex", "Keçeleştirilmiş"]);
  assert.deepEqual(attributeLabels(["stripes-colorwork", "stripes"]), ["Çizgili"]);
  assert.deepEqual(attributeLabels(["written-pattern", "video-tutorial", "pdf"]), []);
});

test("attributes dictionary has exactly 36 entries", () => {
  const all = [
    "unisex","adult","baby","child","female","male","teen","seamed","seamless","felted",
    "stripes-colorwork","stripes","lace","cables","worked-flat","in-the-round","top-down",
    "bottom-up","one-piece","textured","ribbed","bobbles","fair-isle","intarsia",
    "granny-square","motif","tunisian","filet","thread-crochet","reversible","pompom",
    "tassels","fringe","buttoned","hooded","pockets",
  ];
  assert.equal(all.length, 36);
  const labels = attributeLabels(all);
  // 36 permalinks, two map to "Çizgili" and collapse by de-duplication.
  assert.equal(labels.length, 35);
  assert.equal(attributeLabels(["pockets"])[0], "Cepli");
  assert.equal(attributeLabels(["fair-isle"])[0], "Fair Isle (renkli)");
});

test("difficultyLevel", () => {
  assert.equal(difficultyLevel(2.68), 1);
  assert.equal(difficultyLevel(5), 3);
  assert.equal(difficultyLevel(9.9), 5);
  assert.equal(difficultyLevel(0), undefined);
  assert.equal(difficultyLevel(undefined), undefined);
});

test("colorFamilyLabel (ids unverified)", () => {
  assert.equal(colorFamilyLabel(1), "Kırmızı");
  assert.equal(colorFamilyLabel(12), "Doğal / krem");
  assert.equal(colorFamilyLabel(14), "Gökkuşağı");
  assert.equal(colorFamilyLabel(99), undefined);
  assert.equal(colorFamilyLabel(undefined), undefined);
});

test("categoriesFromTitle", () => {
  assert.deepEqual(categoriesFromTitle("Kolay Bebek Patiği Yapımı"), ["patik"]);
  assert.deepEqual(categoriesFromTitle("Salata tarifi"), []);
  assert.deepEqual(categoriesFromTitle("Şal ve Atkı Modelleri"), ["atki", "sal"]);
  assert.deepEqual(categoriesFromTitle("Çocuk Yeleği"), ["yelek", "cocuk"]);
  assert.deepEqual(categoriesFromTitle("Erkek Çocuk Hırkası"), ["cocuk"]);
  assert.deepEqual(categoriesFromTitle("İNCE ŞAL"), ["sal"]);
  assert.deepEqual(categoriesFromTitle(""), []);
});

test("extraCategoriesFromAttributes", () => {
  assert.deepEqual(AGE_ATTRIBUTE_CATEGORIES, { child: "cocuk" });
  assert.deepEqual(extraCategoriesFromAttributes(["child", "unisex"]), ["cocuk"]);
  assert.deepEqual(extraCategoriesFromAttributes(["adult"]), []);
});
