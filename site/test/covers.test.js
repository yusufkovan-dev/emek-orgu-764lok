import { test } from "node:test";
import assert from "node:assert/strict";
import { startCovers } from "../js/covers.js";

const urls = ["https://c/0.jpg", "https://c/1.jpg", "https://c/2.jpg"];

function fakeImg(src = "", on = false) {
  const set = new Set(on ? ["on"] : []);
  return { src, classList: { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c) } };
}
function fakeTile(list = urls) {
  const a = fakeImg(list[0], true);
  const b = fakeImg("", false);
  return { a, b, getAttribute: (n) => (n === "data-covers" ? JSON.stringify(list) : null), querySelectorAll: () => [a, b] };
}
function env({ tiles, hidden = false, reduced = false } = {}) {
  const timers = new Map();
  let id = 0;
  const preloads = [];
  const listeners = {};
  const doc = {
    hidden,
    addEventListener: (t, f) => (listeners[t] = f),
    removeEventListener: (t, f) => listeners[t] === f && delete listeners[t],
  };
  const e = {
    doc,
    win: { matchMedia: () => ({ matches: reduced }) },
    setTimeout: (f, ms) => (timers.set(++id, { f, ms }), id),
    clearTimeout: (i) => timers.delete(i),
    createImage: () => {
      const img = { src: "" };
      preloads.push(img);
      return img;
    },
    rand: () => 0.5,
  };
  const root = { querySelectorAll: () => tiles };
  return { e, root, timers, preloads, listeners, doc };
}
const fireFirst = (timers) => {
  const [id, t] = [...timers.entries()][0];
  timers.delete(id);
  t.f();
};

test("startCovers: one timer per cycling tile, 4-6 s, staggered by 700 ms", () => {
  const tiles = [fakeTile(), fakeTile(), fakeTile()];
  const { e, root, timers } = env({ tiles });
  e.rand = () => 0; // shortest interval
  startCovers(root, e);
  assert.deepEqual([...timers.values()].map((t) => t.ms), [4000, 4700, 5400]);
  const r = env({ tiles: [fakeTile()] });
  r.e.rand = () => 0.999999;
  startCovers(r.root, r.e);
  assert.ok([...r.timers.values()][0].ms <= 6000);
});

test("startCovers: preloads the next cover, swaps layers only after load, then schedules again", () => {
  const t = fakeTile();
  const { e, root, timers, preloads } = env({ tiles: [t] });
  startCovers(root, e);
  fireFirst(timers);
  assert.equal(preloads.length, 1);
  assert.equal(preloads[0].src, urls[1]);
  assert.equal(t.b.src, ""); // not yet
  assert.ok(t.a.classList.contains("on"));
  preloads[0].onload();
  assert.equal(t.b.src, urls[1]);
  assert.ok(t.b.classList.contains("on") && !t.a.classList.contains("on"));
  assert.equal(timers.size, 1); // next step scheduled
  fireFirst(timers);
  assert.equal(preloads[1].src, urls[2]);
  preloads[1].onload();
  assert.equal(t.a.src, urls[2]); // roles swapped: a is hidden now and takes the next
  assert.ok(t.a.classList.contains("on") && !t.b.classList.contains("on"));
  fireFirst(timers);
  assert.equal(preloads[2].src, urls[0]); // wraps
});

test("startCovers: a failed image is skipped, the next one is tried", () => {
  const t = fakeTile();
  const { e, root, timers, preloads } = env({ tiles: [t] });
  startCovers(root, e);
  fireFirst(timers);
  preloads[0].onerror();
  assert.equal(preloads[1].src, urls[2]);
  preloads[1].onload();
  assert.equal(t.b.src, urls[2]);
  assert.ok(t.b.classList.contains("on"));
});

test("startCovers: when every image fails the tile stays and tries again later", () => {
  const t = fakeTile();
  const { e, root, timers, preloads } = env({ tiles: [t] });
  startCovers(root, e);
  fireFirst(timers);
  preloads[0].onerror();
  preloads[1].onerror();
  assert.equal(preloads.length, 2); // n - 1 candidates, no endless loop
  assert.ok(t.a.classList.contains("on"));
  assert.equal(timers.size, 1);
});

test("startCovers: stop clears timers and ignores a load that finishes afterwards", () => {
  const t = fakeTile();
  const { e, root, timers, preloads, listeners } = env({ tiles: [t, fakeTile()] });
  const stop = startCovers(root, e);
  fireFirst(timers);
  stop();
  assert.equal(timers.size, 0);
  assert.deepEqual(Object.keys(listeners), []);
  preloads[0].onload();
  assert.equal(t.b.src, "");
  assert.equal(timers.size, 0);
});

test("startCovers: hidden page pauses, visible again resumes", () => {
  const { e, root, timers, listeners, doc } = env({ tiles: [fakeTile(), fakeTile()] });
  startCovers(root, e);
  assert.equal(timers.size, 2);
  doc.hidden = true;
  listeners.visibilitychange();
  assert.equal(timers.size, 0);
  doc.hidden = false;
  listeners.visibilitychange();
  assert.equal(timers.size, 2);
  listeners.visibilitychange(); // a repeated event must not double the timers
  assert.equal(timers.size, 2);
});

test("startCovers: a page that starts hidden waits for visible", () => {
  const { e, root, timers, listeners, doc } = env({ tiles: [fakeTile()], hidden: true });
  startCovers(root, e);
  assert.equal(timers.size, 0);
  doc.hidden = false;
  listeners.visibilitychange();
  assert.equal(timers.size, 1);
});

test("startCovers: reduced motion and single-cover tiles stay static", () => {
  const r = env({ tiles: [fakeTile()], reduced: true });
  startCovers(r.root, r.e);
  assert.equal(r.timers.size, 0);
  const one = env({ tiles: [fakeTile(["https://c/0.jpg"]), fakeTile([])] });
  startCovers(one.root, one.e);
  assert.equal(one.timers.size, 0);
});

test("startCovers: a malformed cover list is ignored", () => {
  const bad = { getAttribute: () => "{nope", querySelectorAll: () => [fakeImg(), fakeImg()] };
  const { e, root, timers } = env({ tiles: [bad] });
  startCovers(root, e);
  assert.equal(timers.size, 0);
});
