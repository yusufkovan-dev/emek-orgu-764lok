import { test } from "node:test";
import assert from "node:assert/strict";
import { gridTileHtml, categoriesHtml, gridHtml, renderGrid, renderCategories } from "../js/render.js";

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

test("gridTileHtml: link, cover, 1 şiş pill, escaped title, no heart", () => {
  const html = gridTileHtml(rec({ tunisian: true, title: "<b>" }), { favourite: false, now: NOW });
  assert.match(html, /href="#model-ravelry%3A1"/);
  assert.ok(html.includes("https://p/1.jpg"));
  assert.ok(html.includes("1 şiş"));
  assert.ok(!html.includes('class="fav"'));
  assert.ok(html.includes("&lt;b&gt;"));
  assert.ok(!html.includes("<b>"));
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

test("gridTileHtml: broken photo swaps to the dark card (onerror path), lazy img", () => {
  const html = gridTileHtml(rec(), { now: NOW });
  assert.match(html, /<img[^>]*loading="lazy"/);
  assert.match(html, /onerror="/);
  assert.ok(html.includes("Fotoğraf şu an açılmıyor"));
  assert.ok(html.includes("photo-fail"));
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
  const fresh = Array.from({ length: 12 }, (_, i) => rec({ id: "x:" + i }));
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
