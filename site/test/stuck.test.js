import { test } from "node:test";
import assert from "node:assert/strict";
import { checkStuck, sisterUrl } from "../js/stuck.js";

const A = "https://images4-a.ravelrycache.com/uploads/x/1/p_small.jpg";
const fakeImg = (src, complete = false) => ({ src, complete, getAttribute() { return this.src; } });

test("sisterUrl: b, then c, then none; other hosts have none", () => {
  assert.equal(sisterUrl(A, 0), A.replace("images4-a", "images4-b"));
  assert.equal(sisterUrl(A, 1), A.replace("images4-a", "images4-c"));
  assert.equal(sisterUrl(A, 2), "");
  assert.equal(sisterUrl("https://farm6.static.flickr.com/1.jpg", 0), "");
});

test("checkStuck: moves a photo pending 8 s, once more after 12 s, then leaves it", () => {
  const img = fakeImg(A); const state = new WeakMap(); const on = () => true;
  checkStuck([img], state, 0, on);
  checkStuck([img], state, 7000, on);
  assert.equal(img.src, A);
  checkStuck([img], state, 8000, on);
  assert.match(img.src, /images4-b/);
  checkStuck([img], state, 19000, on);
  assert.match(img.src, /images4-b/);
  checkStuck([img], state, 20000, on);
  assert.match(img.src, /images4-c/);
  checkStuck([img], state, 90000, on);
  assert.match(img.src, /images4-c/);
});

test("checkStuck: loaded and off-screen photos are left alone; a new photo starts its own clock", () => {
  const done = fakeImg(A, true); const off = fakeImg(A); const state = new WeakMap();
  for (const t of [0, 9000, 30000]) checkStuck([done, off], state, t, (i) => i !== off);
  assert.equal(done.src, A); assert.equal(off.src, A);
  const img = fakeImg(A); const other = A.replace("p_small", "q_small");
  checkStuck([img], state, 0, () => true);
  img.src = other;
  checkStuck([img], state, 8500, () => true);
  assert.equal(img.src, other);
});
