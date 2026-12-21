import { test } from "node:test";
import assert from "node:assert/strict";
import { openFavorites } from "../js/favorites.js";

const rec = (id, over = {}) => ({ id, title: "t " + id, photos: [{ url: "https://p/" + id + ".jpg" }], ...over });

test("favourites (memory path): add, has, list with savedAt, export, remove", async () => {
  const fav = await openFavorites({ indexedDB: undefined });
  assert.equal(await fav.has("ravelry:1"), false);
  await fav.add(rec("ravelry:1"));
  assert.equal(await fav.has("ravelry:1"), true);
  const list = await fav.list();
  assert.equal(list.length, 1);
  assert.match(list[0].savedAt, /^\d{4}-\d\d-\d\dT/);
  assert.equal(list[0].title, "t ravelry:1");
  assert.equal(JSON.parse(await fav.exportJson()).length, 1);
  await fav.remove("ravelry:1");
  assert.equal(await fav.has("ravelry:1"), false);
  assert.deepEqual(await fav.list(), []);
});

test("favourites: list is newest saved first; adding twice keeps one entry", async () => {
  let t = Date.parse("2026-12-22T10:00:00Z");
  const fav = await openFavorites({ indexedDB: undefined, now: () => new Date((t += 1000)) });
  await fav.add(rec("a"));
  await fav.add(rec("b"));
  await fav.add(rec("c"));
  await fav.add(rec("a"));
  assert.deepEqual((await fav.list()).map((r) => r.id), ["a", "c", "b"]);
});

test("favourites: export is indented JSON of the list", async () => {
  const fav = await openFavorites({ indexedDB: undefined });
  await fav.add(rec("x"));
  const text = await fav.exportJson();
  assert.equal(text, JSON.stringify(await fav.list(), null, 1));
});

test("favourites: a stored copy is independent of the caller's object", async () => {
  const fav = await openFavorites({ indexedDB: undefined });
  const r = rec("x");
  await fav.add(r);
  r.title = "changed";
  assert.equal((await fav.list())[0].title, "t x");
});

test("favourites: an IndexedDB that cannot open falls back to memory", async () => {
  const broken = {
    open() {
      const req = {};
      setTimeout(() => req.onerror && req.onerror({}), 0);
      return req;
    },
  };
  const fav = await openFavorites({ indexedDB: broken });
  await fav.add(rec("x"));
  assert.equal(await fav.has("x"), true);
});
