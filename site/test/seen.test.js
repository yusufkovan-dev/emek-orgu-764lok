import { test } from "node:test";
import assert from "node:assert/strict";
import { openSeen } from "../js/seen.js";

const fakeStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
};

test("openSeen: empty storage -> nothing seen; add persists and survives a reload", () => {
  const st = fakeStorage();
  const s = openSeen(st);
  assert.equal(s.has("ravelry:1"), false);
  s.add("ravelry:1");
  s.add("ravelry:2");
  assert.equal(s.size(), 2);
  const again = openSeen(st);
  assert.equal(again.has("ravelry:1"), true);
  assert.equal(again.has("ravelry:3"), false);
});

test("openSeen: corrupt storage reads as empty; a missing storage still works for the visit", () => {
  assert.equal(openSeen(fakeStorage({ "emek.seen": "{not json" })).size(), 0);
  const s = openSeen(null);
  s.add("x");
  assert.equal(s.has("x"), true);
});

test("openSeen: cap keeps the newest 4000; a re-added id counts as newest; junk ids are ignored", () => {
  const s = openSeen(fakeStorage());
  s.add("first");
  for (let i = 0; i < 4000; i++) s.add("m:" + i);
  assert.equal(s.size(), 4000);
  assert.equal(s.has("first"), false);
  assert.equal(s.has("m:0"), true);
  s.add("m:1"); // now newest, so the next eviction takes m:0
  s.add("fresh");
  assert.equal(s.has("m:1"), true);
  assert.equal(s.has("m:0"), false);
  assert.equal(s.has("m:2"), true);
  s.add(""); s.add(undefined); s.add(5);
  assert.equal(s.size(), 4000);
});

test("openSeen: snapshot is a copy that later adds do not change", () => {
  const s = openSeen(fakeStorage());
  s.add("a");
  const snap = s.snapshot();
  s.add("b");
  assert.equal(snap.has("a"), true);
  assert.equal(snap.has("b"), false);
  assert.equal(s.has("b"), true);
});
