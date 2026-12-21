import { test } from "node:test";
import assert from "node:assert/strict";
import {
  gridTileHtml, categoriesHtml, gridHtml, renderGrid, renderCategories,
  detailRowsHtml, galleryHtml, exportFileName, renderModel, tileErrorStep, retryUrl, modelNavHtml, modelSwipe, smallerPhoto } from "../js/render.js";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const H = 3600 * 1000;
const rec = (over = {}) => ({
  id: "ravelry:1",
  tunisian: false,
  title: "t",
  photos: [{ url: "https://p/1.jpg" }],
  addedAt: new Date(NOW - 100 * H).toISOString(),
  ...over,
});

test("gridTileHtml: link, cover, 1 şiş pill, no heart, no title text", () => {
  const html = gridTileHtml(rec({ tunisian: true, title: "<b>" }), { favourite: false, now: NOW });
  assert.match(html, /href="#model-ravelry%3A1"/);
  assert.ok(html.includes("https://p/1.jpg"));
  assert.ok(html.includes("1 şiş"));
  assert.ok(!html.includes('class="fav"'));
  assert.ok(!html.includes("&lt;b&gt;"));
  assert.ok(!html.includes("<b>"));
});

test("gridTileHtml: the record title never reaches the tile (no title/aria-label, alt stays empty)", () => {
  const html = gridTileHtml(rec({ title: "Zz Designer Name" }), { now: NOW });
  assert.ok(!html.includes("Zz Designer Name"));
  assert.ok(!/\stitle=/.test(html));
  assert.ok(html.includes('alt=""'));
});

test("gridTileHtml: favourite shows heart, no 1 şiş when not tunisian", () => {
  const html = gridTileHtml(rec({ tunisian: false }), { favourite: true, now: NOW });
  assert.ok(!html.includes("1 şiş"));
  assert.ok(html.includes('class="fav"'));
});

test("gridTileHtml: YENİ only inside 24 hours", () => {
  const fresh = gridTileHtml(rec({ addedAt: new Date(NOW - 2 * H).toISOString() }), { now: NOW });
  assert.ok(fresh.includes("YENİ"));
  assert.ok(fresh.includes('class="new"'));
  const old = gridTileHtml(rec({ addedAt: new Date(NOW - 30 * H).toISOString() }), { now: NOW });
  assert.ok(!old.includes('class="new"'));
  assert.ok(!old.includes("YENİ"));
});

test("gridTileHtml: lazy img with data-src for the retry, no inline onerror", () => {
  const html = gridTileHtml(rec(), { now: NOW });
  assert.match(html, /<img[^>]*loading="lazy"/);
  assert.match(html, /data-src="https:\/\//);
  assert.ok(!/onerror=/.test(html));
});

test("tileErrorStep: three retries, then fail; retryUrl adds r=<n>", () => {
  const img = { dataset: {} };
  assert.equal(tileErrorStep(img), "retry");
  assert.equal(tileErrorStep(img), "retry");
  assert.equal(tileErrorStep(img), "retry");
  assert.equal(tileErrorStep(img), "fail");
  assert.equal(img.dataset.retry, "3");
  assert.equal(retryUrl("https://x/a.jpg", 1), "https://x/a.jpg?r=1");
  assert.equal(retryUrl("https://x/a.jpg?s=1", 2), "https://x/a.jpg?s=1&r=2");
});

test("gridTileHtml: a record without a usable photo gets the card directly, never an empty img", () => {
  const html = gridTileHtml(rec({ photos: [] }), { now: NOW });
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("Fotoğraf şu an açılmıyor"));
});

test("gridTileHtml: photo url is escaped inside the attribute", () => {
  const html = gridTileHtml(rec({ photos: [{ url: 'https://p/a.jpg" onload="x' }] }), { now: NOW });
  assert.ok(!html.includes('onload="x'));
});

test("categoriesHtml: strip of up to 8, tiles in index order with name and count", () => {
  const index = {
    categories: [
      { key: "patik", name: "Patik", count: 36, cover: "https://c/p.jpg" },
      { key: "paspas", name: "Paspas", count: 0, cover: null },
    ],
  };
  const fresh = Array.from({ length: 12 }, (_, i) => rec({ id: "x:" + i, addedAt: new Date(NOW - (i + 1) * H).toISOString() }));
  const html = categoriesHtml(index, fresh, NOW);
  assert.equal((html.match(/class="strip"/g) || []).length, 1);
  assert.equal((html.match(/href="#model-x%3A/g) || []).length, 8);
  assert.ok(html.indexOf('href="#kat-patik"') < html.indexOf('href="#kat-paspas"'));
  assert.ok(html.includes(">Patik<"));
  assert.ok(html.includes("36"));
  assert.ok(html.includes("ph-empty")); // paspas has no cover
  assert.ok(html.includes("Yeni gelenler"));
});

test("categoriesHtml: no new items -> no strip", () => {
  const html = categoriesHtml({ categories: [{ key: "lif", name: "Lif", count: 1, cover: null }] }, [], NOW);
  assert.ok(!html.includes('class="strip"'));
  assert.ok(html.includes('href="#kat-lif"'));
});

test("gridHtml: empty list shows the empty text, no thumbs", () => {
  const html = gridHtml([], { title: "Yeni", backHash: "#kategoriler", emptyText: "Bu hafta yeni model gelmedi." });
  assert.ok(html.includes("Bu hafta yeni model gelmedi."));
  assert.ok(html.includes('href="#kategoriler"'));
  assert.ok(!html.includes('class="thumbs"'));
});

// minimal fake DOM root: enough for renderGrid / renderCategories
function fakeRoot() {
  const grid = { parts: [], insertAdjacentHTML(_w, h) { this.parts.push(h); } };
  const sentinel = {};
  return {
    innerHTML: "",
    grid,
    querySelector(sel) {
      if (sel === ".thumbs") return grid;
      if (sel === ".sentinel") return sentinel;
      return null;
    },
  };
}

test("renderGrid: 70 records render 30 first, then 30, then 10, then more() is false", () => {
  const records = Array.from({ length: 70 }, (_, i) => rec({ id: "a:" + i }));
  const root = fakeRoot();
  const g = renderGrid(root, records, { title: "Patik", backHash: "#kategoriler", emptyText: "x", now: NOW });
  const count = () => root.grid.parts.join("").split('class="thumb"').length - 1;
  assert.equal(count(), 30);
  assert.equal(g.more(), true);
  assert.equal(count(), 60);
  assert.equal(g.more(), true);
  assert.equal(count(), 70);
  assert.equal(g.more(), false);
  assert.equal(count(), 70);
  assert.equal(g.more(), false);
});

test("renderGrid: empty list writes the empty text and more() is false", () => {
  const root = fakeRoot();
  const g = renderGrid(root, [], { title: "Yeni", backHash: "#kategoriler", emptyText: "Bu hafta yeni model gelmedi." });
  assert.ok(root.innerHTML.includes("Bu hafta yeni model gelmedi."));
  assert.equal(g.more(), false);
});

test("renderGrid: isFavourite marks hearts", () => {
  const root = fakeRoot();
  renderGrid(root, [rec()], { title: "B", backHash: "#kategoriler", emptyText: "x", isFavourite: () => true, now: NOW });
  assert.ok(root.grid.parts.join("").includes('class="fav"'));
});

test("renderCategories writes into root", () => {
  const root = fakeRoot();
  renderCategories(root, { categories: [{ key: "lif", name: "Lif", count: 1, cover: null }] }, []);
  assert.ok(root.innerHTML.includes('href="#kat-lif"'));
});

// ---------- Task 10: model screen ----------
const full = (over = {}) =>
  rec({
    tunisian: false,
    labels: { teknik: "Dantel", ipKalinligi: "Çok kalın", tigSis: "4 mm tığ", ipAdi: "Pamuk", iplik: "Pamuk ip", beden: "S, M, L, XL", zorluk: 1, ozellikler: ["Bebek", "Kolay"] },
    colors: ["Beyaz", "Pembe"],
    ...over,
  });

test("detailRowsHtml: Renk omitted when colors is empty, shown joined otherwise", () => {
  assert.ok(!detailRowsHtml(full({ colors: [] })).includes("Renk"));
  const html = detailRowsHtml(full());
  assert.ok(html.includes("Renk"));
  assert.ok(html.includes("Beyaz, Pembe"));
});

test("detailRowsHtml: Zorluk word, İp kalınlığı label, all rows in order", () => {
  const html = detailRowsHtml(full());
  assert.ok(html.includes("Kolay"));
  assert.ok(html.includes("Çok kalın"));
  const order = ["Teknik", "İp kalınlığı", "Tığ / Şiş", "İp<", "İplik", "Renk", "Özellikler", "Beden", "Zorluk"].map((s) => html.indexOf(s));
  assert.ok(order.every((n) => n >= 0), String(order));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(html.includes(">Bebek<") && html.includes(">Kolay<"));
});

test("detailRowsHtml: Beden shown only when the text reads as size codes", () => {
  const withBeden = (beden) => detailRowsHtml(full({ labels: { beden, ozellikler: [] } }));
  assert.ok(withBeden("S, M, L, XL").includes("Beden"));
  assert.ok(withBeden("36-46").includes("Beden"));
  const hidden = withBeden("5 adult sizes between EU 34-46 or US 4-12");
  assert.ok(!hidden.includes("Beden"));
  assert.ok(!hidden.includes("adult"));
  assert.ok(!withBeden("Sm, med, lg").includes("Beden"));
});

test("detailRowsHtml: five zorluk dots filled to the level", () => {
  const html = detailRowsHtml(full({ labels: { zorluk: 4, ozellikler: [] } }));
  assert.equal(html.split('<i class="on"></i>').length - 1, 4);
  assert.equal(html.split("<i></i>").length - 1, 1);
  assert.ok(html.includes("Zor"));
});

test("detailRowsHtml: Tek şişle örülür only when tunisian; rows only when present", () => {
  assert.ok(!detailRowsHtml(full({ tunisian: false })).includes("Tek şişle örülür"));
  assert.ok(detailRowsHtml(full({ tunisian: true })).includes("Tek şişle örülür"));
  const bare = detailRowsHtml(rec({ labels: { ozellikler: [] }, colors: [] }));
  for (const w of ["Teknik", "İp kalınlığı", "Tığ", "İplik", "Renk", "Özellikler", "Beden", "Zorluk"]) {
    assert.ok(!bare.includes(w), w);
  }
});

test("detailRowsHtml: values are escaped; no source anywhere", () => {
  const html = detailRowsHtml(full({ labels: { teknik: "<i>x</i>", ozellikler: [] }, sourceUrl: "https://src.example/a", source: "mimuu" }));
  assert.ok(html.includes("&lt;i&gt;x&lt;/i&gt;"));
  assert.ok(!html.includes("src.example"));
  assert.ok(!html.includes("mimuu"));
});

test("galleryHtml: one photo has no dots and no arrows", () => {
  const html = galleryHtml([{ url: "https://p/1.jpg" }]);
  assert.ok(!html.includes('class="dots"'));
  assert.ok(!html.includes('class="arrow"'));
  assert.ok(html.includes("https://p/1.jpg"));
});

test("galleryHtml: three photos give 3 dots and 2 arrows, one slide each", () => {
  const html = galleryHtml([{ url: "https://p/1.jpg" }, { url: "https://p/2.jpg" }, { url: "https://p/3.jpg" }]);
  assert.equal(html.split('class="dot"').length - 1, 3);
  assert.equal(html.split('class="arrow"').length - 1, 2);
  assert.equal(html.split('class="slide"').length - 1, 3);
  assert.ok(html.includes('class="dots"'));
});

test("galleryHtml: unusable urls are skipped; none left gives the dark card", () => {
  const html = galleryHtml([{ url: "javascript:alert(1)" }, { url: "https://p/2.jpg" }]);
  assert.ok(!html.includes("javascript:"));
  assert.ok(!html.includes('class="arrow"'));
  assert.ok(galleryHtml([]).includes("Fotoğraf şu an açılmıyor"));
});

test("exportFileName: emek-orgu-begendiklerim-<YYYY-MM-DD>.json, Istanbul day", () => {
  assert.equal(exportFileName(new Date("2026-12-22T10:00:00Z")), "emek-orgu-begendiklerim-2026-12-22.json");
  assert.equal(exportFileName(new Date("2026-12-22T22:30:00Z")), "emek-orgu-begendiklerim-2026-12-23.json");
});

test("categoriesHtml: strip tiles get the heart for saved items", () => {
  const fresh = new Date(NOW - 2 * H).toISOString();
  const html = categoriesHtml({ categories: [] }, [rec({ id: "a", addedAt: fresh }), rec({ id: "b", addedAt: fresh })], NOW, (r) => r.id === "b");
  assert.equal(html.split('class="fav"').length - 1, 1);
});

// ---------- Task 12: strip title ----------
test("categoriesHtml: no item is new -> no strip at all", () => {
  const old = Array.from({ length: 10 }, (_, i) => rec({ id: "o:" + i }));
  const html = categoriesHtml({ categories: [] }, old, NOW);
  assert.ok(!html.includes("Bugünün seçkisi"));
  assert.ok(!html.includes("Yeni gelenler"));
  assert.equal((html.match(/href="#model-o%3A/g) || []).length, 0);
});

test("categoriesHtml: some new -> Yeni gelenler with only the new ones, newest first", () => {
  const a = rec({ id: "a:1", addedAt: new Date(NOW - 5 * H).toISOString() });
  const b = rec({ id: "b:1", addedAt: new Date(NOW - 1 * H).toISOString() });
  const o = rec({ id: "o:1" });
  const html = categoriesHtml({ categories: [] }, [o, a, b], NOW);
  assert.ok(html.includes("Yeni gelenler"));
  assert.ok(!html.includes("Bugünün seçkisi"));
  assert.ok(!html.includes("o%3A1"));
  assert.ok(html.indexOf("b%3A1") < html.indexOf("a%3A1"));
});

test("renderModel: no source title, designer or model-title anywhere in the detail screen", async () => {
  const root = {
    innerHTML: "",
    querySelector(sel) {
      return sel === ".heart" ? { addEventListener() {}, getAttribute: () => "false" } : null;
    },
  };
  const record = full({
    title: "Zz Designer Name",
    designer: "Zz Designer Name",
    author: "Zz Designer Name",
    pattern_author: "Zz Designer Name",
    copyright_holder: "Zz Designer Name",
    sourceUrl: "https://src.example/zz",
  });
  await renderModel(root, record, { favorites: null, heading: "Patik" });
  assert.ok(root.innerHTML.includes("Patik"));
  assert.ok(!root.innerHTML.includes("Zz Designer Name"));
  assert.ok(!root.innerHTML.includes("src.example"));
  assert.ok(!root.innerHTML.includes('class="model-title"'));
  assert.ok(!detailRowsHtml(record).includes("Zz Designer Name"));
});

test("categoriesHtml: new items from several categories take turns in the strip", () => {
  const mk = (id, c, h) => rec({ id, categories: [c], addedAt: new Date(NOW - h * H).toISOString() });
  const items = [mk("a:1", "atki", 1), mk("a:2", "atki", 2), mk("a:3", "atki", 3), mk("p:1", "patik", 5), mk("s:1", "sal", 6)];
  const html = categoriesHtml({ categories: [] }, items, NOW);
  const at = (id) => html.indexOf(id);
  assert.ok(at("p%3A1") < at("a%3A1") && at("a%3A1") < at("s%3A1") && at("s%3A1") < at("a%3A2") && at("a%3A2") < at("a%3A3"));
});

const count = (html, re) => (html.match(re) || []).length;
const tileOf = (html, key) => html.split('<a class="tile"').find((t) => t.includes(`href="#kat-${key}"`));

test("categoriesHtml: a tile with 2+ covers has two img layers and the cover list", () => {
  const covers = Array.from({ length: 6 }, (_, i) => `https://c/${i}.jpg`);
  const html = categoriesHtml({ categories: [{ key: "lif", name: "Lif", count: 9, cover: covers[0], covers }] }, [], NOW);
  const tile = tileOf(html, "lif");
  assert.equal(count(tile, /<img /g), 2);
  assert.ok(tile.includes('class="cover"'));
  assert.ok(tile.includes("data-covers="));
  assert.ok(tile.includes(`src="${covers[0]}"`));
  assert.ok(!tile.includes(`src="${covers[1]}"`)); // the second layer loads later
  assert.ok(tile.includes('class="band"')); // name band and count stay
  assert.ok(tile.includes(">Lif<") && tile.includes("9 model"));
  // the list round-trips through the attribute
  const attr = tile.match(/data-covers="([^"]*)"/)[1].replace(/&quot;/g, '"');
  assert.deepEqual(JSON.parse(attr), covers);
});

test("categoriesHtml: a tile with 1 cover, or only cover, is static; none shows the empty card", () => {
  const html = categoriesHtml(
    {
      categories: [
        { key: "lif", name: "Lif", count: 1, cover: "https://c/a.jpg", covers: ["https://c/a.jpg"] },
        { key: "sal", name: "Şal", count: 1, cover: "https://c/s.jpg" },
        { key: "atki", name: "Atkı", count: 0, cover: null, covers: [] },
      ],
    },
    [],
    NOW,
  );
  for (const [key, src] of [["lif", "https://c/a.jpg"], ["sal", "https://c/s.jpg"]]) {
    const tile = tileOf(html, key);
    assert.equal(count(tile, /<img /g), 1);
    assert.ok(!tile.includes("data-covers"));
    assert.ok(tile.includes(`src="${src}"`));
  }
  const empty = tileOf(html, "atki");
  assert.ok(empty.includes("ph-empty") && !empty.includes("<img"));
});

test("categoriesHtml: only http(s) covers count; a bad url is dropped", () => {
  const html = categoriesHtml(
    { categories: [{ key: "lif", name: "Lif", count: 1, cover: "https://c/a.jpg", covers: ["https://c/a.jpg", "javascript:alert(1)"] }] },
    [],
    NOW,
  );
  const tile = tileOf(html, "lif");
  assert.equal(count(tile, /<img /g), 1);
  assert.ok(!tile.includes("javascript"));
});

test("gridTileHtml: the tile shows and retries the small size; covers use medium", () => {
  const html = gridTileHtml(rec({ photos: [{ url: "https://img/x_medium2.jpg" }] }), { now: NOW });
  assert.match(html, /src="https:\/\/img\/x_small\.jpg"/);
  assert.match(html, /data-src="https:\/\/img\/x_small\.jpg"/);
  const cats = categoriesHtml({ categories: [{ key: "patik", name: "Patik", count: 1, cover: "https://img/c_medium2.jpg", covers: ["https://img/c_medium2.jpg"] }] }, [], NOW);
  assert.ok(cats.includes("https://img/c_medium.jpg"), cats.slice(0, 400));
});

// ---------- seen tiles, model steps ----------
test("gridTileHtml: an opened model gets the seen class, others do not", () => {
  assert.match(gridTileHtml(rec(), { now: NOW, seen: true }), /class="thumb seen"/);
  assert.match(gridTileHtml(rec(), { now: NOW }), /class="thumb"/);
});

test("modelNavHtml: both ends disabled correctly; a list of one shows no buttons", () => {
  assert.equal(modelNavHtml({ prev: false, next: false }), "");
  const first = modelNavHtml({ prev: false, next: true });
  assert.match(first, /data-step="-1" disabled/);
  assert.ok(!/data-step="1" disabled/.test(first));
  assert.ok(first.includes("Sonraki model") && first.includes("Önceki model"));
  assert.match(modelNavHtml({ prev: true, next: false }), /data-step="1" disabled/);
});

test("modelSwipe: free outside the photos; on the photos only past the ends", () => {
  assert.equal(modelSwipe(1, { onPhotos: false, atFirst: false, atLast: false }), 1);
  assert.equal(modelSwipe(1, { onPhotos: true, atFirst: true, atLast: false }), 0);
  assert.equal(modelSwipe(1, { onPhotos: true, atFirst: false, atLast: true }), 1);
  assert.equal(modelSwipe(-1, { onPhotos: true, atFirst: true, atLast: false }), -1);
  assert.equal(modelSwipe(-1, { onPhotos: true, atFirst: false, atLast: true }), 0);
  assert.equal(modelSwipe(0, { onPhotos: true, atFirst: true, atLast: true }), 0);
});

test("smallerPhoto: medium2 -> medium -> small -> none", () => {
  assert.equal(smallerPhoto("https://x/a_medium2.jpg"), "https://x/a_medium.jpg");
  assert.equal(smallerPhoto("https://x/a_medium.JPG?r=1"), "https://x/a_small.JPG?r=1");
  assert.equal(smallerPhoto("https://x/a_small.jpg"), "");
  assert.equal(smallerPhoto(undefined), "");
});
