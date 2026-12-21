import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampScale, nextIndex, pinchDistance, pinchScale, clampPan, zoomAt, isTap, swipeDir,
  MIN_SCALE, MAX_SCALE, DOUBLE_TAP_SCALE,
} from "../js/viewer.js";

test("clampScale keeps the scale inside 1..4", () => {
  assert.equal(clampScale(0.5), 1);
  assert.equal(clampScale(5), 4);
  assert.equal(clampScale(2), 2);
  assert.equal(clampScale(NaN), 1);
  assert.equal(MIN_SCALE, 1);
  assert.equal(MAX_SCALE, 4);
});

test("nextIndex moves by dir and never wraps", () => {
  assert.equal(nextIndex(0, -1, 3), 0);
  assert.equal(nextIndex(2, 1, 3), 2);
  assert.equal(nextIndex(1, 1, 3), 2);
  assert.equal(nextIndex(1, -1, 3), 0);
  assert.equal(nextIndex(0, 1, 1), 0);
});

test("pinchDistance is the distance between two points", () => {
  assert.equal(pinchDistance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
});

test("pinchScale scales by the ratio of distances and clamps", () => {
  assert.equal(pinchScale(1, 100, 200), 2);
  assert.equal(pinchScale(2, 100, 300), 4);
  assert.equal(pinchScale(1, 100, 50), 1);
  assert.equal(pinchScale(1, 0, 50), 1); // no start distance: unchanged
});

test("clampPan: no pan at 1x, bounded by half the extra size when zoomed", () => {
  assert.deepEqual(clampPan(50, 50, 1, 360, 800), { x: 0, y: 0 });
  assert.deepEqual(clampPan(1000, -1000, 2, 360, 800), { x: 180, y: -400 });
  assert.deepEqual(clampPan(10, -20, 2, 360, 800), { x: 10, y: -20 });
});

test("zoomAt keeps the tapped point fixed (centre origin) and clamps", () => {
  // double tap at the centre: no pan needed
  let z = zoomAt({ scale: 1, x: 0, y: 0 }, 180, 400, 2.5, 360, 800);
  assert.equal(z.scale, 2.5);
  assert.equal(z.x, 0);
  assert.equal(z.y, 0);
  // tap at the right edge point (360,400): content point at the right edge stays under the finger
  z = zoomAt({ scale: 1, x: 0, y: 0 }, 360, 400, 2, 360, 800);
  assert.equal(z.scale, 2);
  assert.equal(z.x, -180);
  // zooming out to 1 resets the pan
  z = zoomAt({ scale: 2, x: 100, y: 50 }, 100, 100, 1, 360, 800);
  assert.deepEqual(z, { scale: 1, x: 0, y: 0 });
  assert.equal(DOUBLE_TAP_SCALE, 2.5);
});

test("isTap: under 10 px and under 300 ms", () => {
  assert.equal(isTap(3, 4, 120), true);
  assert.equal(isTap(10, 0, 120), false);
  assert.equal(isTap(0, 0, 300), false);
  assert.equal(isTap(0, 12, 50), false);
});

test("swipeDir: a long, mostly horizontal move; left = next", () => {
  assert.equal(swipeDir(-80, 5), 1);
  assert.equal(swipeDir(80, -5), -1);
  assert.equal(swipeDir(20, 0), 0);
  assert.equal(swipeDir(-80, 90), 0); // mostly vertical
});
