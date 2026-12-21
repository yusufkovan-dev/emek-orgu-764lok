// Live covers: category tiles with 2+ covers cross-fade through them (two stacked <img> layers,
// the hidden one preloads the next url, then CSS fades it in). Pure DOM glue, no top-level DOM use,
// so it imports cleanly in Node; every browser dependency can be injected for tests.
import { nextCoverIndex } from "./format.js";

export const COVER_MIN_MS = 4000; // per-tile interval is 4-6 s
export const COVER_SPAN_MS = 2000;
export const COVER_STAGGER_MS = 700; // tile k starts k * 700 ms later than tile 0

function parseList(tile) {
  try {
    const list = JSON.parse(tile.getAttribute("data-covers") || "[]");
    return Array.isArray(list) ? list.filter((u) => typeof u === "string" && u) : [];
  } catch {
    return [];
  }
}

/**
 * Starts the cycling on every `.cover[data-covers]` under root. Returns stop(): clears all timers
 * and listeners, and makes any load still in flight do nothing. Call it when the view changes.
 */
export function startCovers(root, env = {}) {
  const doc = env.doc ?? (typeof document !== "undefined" ? document : null);
  const win = env.win ?? (typeof window !== "undefined" ? window : null);
  const setT = env.setTimeout ?? ((f, ms) => setTimeout(f, ms));
  const clearT = env.clearTimeout ?? ((id) => clearTimeout(id));
  const createImage = env.createImage ?? (() => new Image());
  const rand = env.rand ?? Math.random;
  const noop = () => {};
  if (!root || !doc) return noop;
  if (win && typeof win.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)").matches) return noop;

  let stopped = false;
  const states = [];
  let k = 0;
  for (const el of root.querySelectorAll(".cover[data-covers]")) {
    const list = parseList(el);
    const layers = el.querySelectorAll("img");
    if (list.length < 2 || layers.length < 2) continue;
    states.push({
      list,
      front: layers[0], // the visible layer
      back: layers[1], // the hidden layer that takes the next picture
      index: 0,
      interval: COVER_MIN_MS + Math.floor(rand() * COVER_SPAN_MS),
      first: k++ * COVER_STAGGER_MS,
      timer: null,
      loading: false,
      img: null,
    });
  }

  const schedule = (s, delay) => {
    if (stopped || doc.hidden || s.timer !== null || s.loading) return;
    s.timer = setT(() => {
      s.timer = null;
      step(s, nextCoverIndex(s.index, s.list.length), 1);
    }, delay);
  };

  // try the candidate; a failed image is skipped, at most n - 1 of them in a row
  function step(s, candidate, tried) {
    if (stopped) return;
    s.loading = true;
    const img = createImage();
    s.img = img; // keep a reference while the load is pending
    img.onload = () => {
      s.loading = false;
      if (stopped) return;
      s.back.src = s.list[candidate];
      s.back.classList.add("on");
      s.front.classList.remove("on");
      [s.front, s.back] = [s.back, s.front];
      s.index = candidate;
      schedule(s, s.interval);
    };
    img.onerror = () => {
      if (stopped) {
        s.loading = false;
        return;
      }
      if (tried < s.list.length - 1) step(s, nextCoverIndex(candidate, s.list.length), tried + 1);
      else {
        s.loading = false;
        schedule(s, s.interval);
      }
    };
    img.src = s.list[candidate];
  }

  const onVisibility = () => {
    if (stopped) return;
    if (doc.hidden) {
      for (const s of states) {
        if (s.timer !== null) clearT(s.timer);
        s.timer = null;
      }
    } else {
      states.forEach((s) => schedule(s, s.interval + s.first));
    }
  };
  doc.addEventListener("visibilitychange", onVisibility);
  states.forEach((s) => schedule(s, s.interval + s.first));

  return function stop() {
    stopped = true;
    doc.removeEventListener("visibilitychange", onVisibility);
    for (const s of states) {
      if (s.timer !== null) clearT(s.timer);
      s.timer = null;
    }
  };
}
