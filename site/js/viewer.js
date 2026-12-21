// Fullscreen photo viewer: pinch zoom, double-tap, swipe to the next photo.
// The helpers at the top are pure (tested in Node); the DOM code lives inside openViewer()
// and runs only when it is called, so this module imports cleanly without a browser.

export const MIN_SCALE = 1;
export const MAX_SCALE = 4;
export const DOUBLE_TAP_SCALE = 2.5;
const TAP_MOVE = 10; // px
const TAP_TIME = 300; // ms
const DOUBLE_TAP_GAP = 300; // ms between two taps
const DOUBLE_TAP_NEAR = 40; // px between two taps
const SWIPE_MIN = 50; // px

export const clampScale = (s) => (Number.isFinite(s) ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, s)) : MIN_SCALE);

/** Next photo index: i + dir, stopped at both ends (no wrap). */
export const nextIndex = (i, dir, n) => Math.min(Math.max(0, n - 1), Math.max(0, i + dir));

export const pinchDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Scale after a pinch that started at startDist with startScale and is now at dist. */
export const pinchScale = (startScale, startDist, dist) =>
  startDist > 0 ? clampScale(startScale * (dist / startDist)) : clampScale(startScale);

/** Pan limits (centre origin): the photo box always keeps covering the screen. w,h = screen size. */
export function clampPan(x, y, scale, w, h) {
  const mx = ((scale - 1) * w) / 2;
  const my = ((scale - 1) * h) / 2;
  return { x: Math.min(mx, Math.max(-mx, x)) || 0, y: Math.min(my, Math.max(-my, y)) || 0 };
}

/**
 * New {scale,x,y} after zooming to `target` so the content under screen point (px,py) stays
 * under it. Transform is translate(x,y) scale(s) with the origin at the screen centre.
 */
export function zoomAt(state, px, py, target, w, h) {
  const scale = clampScale(target);
  const cx = px - w / 2;
  const cy = py - h / 2;
  const k = scale / state.scale;
  const pan = clampPan(cx - k * (cx - state.x), cy - k * (cy - state.y), scale, w, h);
  return { scale, x: pan.x, y: pan.y };
}

export const isTap = (dx, dy, dt) => Math.hypot(dx, dy) < TAP_MOVE && dt < TAP_TIME;

/** +1 (next) after a left swipe, -1 (previous) after a right swipe, 0 when it is not a clear horizontal swipe. */
export function swipeDir(dx, dy) {
  if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}

const CLOSE_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';

let current = null;

/**
 * Open the viewer over everything. urls: the photos of one model; start: the one to show.
 * Pushes a history entry (same URL) so Back closes it; closing by the button goes back again.
 */
export function openViewer(urls, start = 0, { win = window, failText = "Fotoğraf şu an açılmıyor" } = {}) {
  if (current || !Array.isArray(urls) || !urls.length) return current;
  const doc = win.document;
  const hist = win.history;
  let index = nextIndex(start, 0, urls.length);
  let st = { scale: 1, x: 0, y: 0 };
  let w = 0;
  let h = 0;

  const root = doc.createElement("div");
  root.className = "viewer";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Fotoğraf");
  root.innerHTML =
    '<div class="viewer-stage"><img class="viewer-img" alt="" draggable="false">' +
    `<div class="viewer-fail" hidden>${failText}</div></div>` +
    `<button class="viewer-close" type="button" aria-label="Kapat">${CLOSE_SVG}</button>` +
    '<div class="viewer-count" aria-hidden="true"></div>';
  const stage = root.querySelector(".viewer-stage");
  const img = root.querySelector(".viewer-img");
  const fail = root.querySelector(".viewer-fail");
  const count = root.querySelector(".viewer-count");
  const closeBtn = root.querySelector(".viewer-close");

  const apply = (anim = false, dragX = 0) => {
    img.style.transition = anim ? "transform .2s ease-out" : "none";
    img.style.transform = `translate(${st.x + dragX}px,${st.y}px) scale(${st.scale})`;
  };
  const show = (i) => {
    index = i;
    st = { scale: 1, x: 0, y: 0 };
    apply();
    fail.hidden = true;
    img.hidden = false;
    img.src = urls[i];
    count.textContent = urls.length > 1 ? `${i + 1} / ${urls.length}` : "";
  };
  img.addEventListener("error", () => {
    img.hidden = true;
    fail.hidden = false;
  });

  // ---- pointer handling (all on the stage; the close button stays a plain button) ----
  const pts = new Map(); // pointerId -> {x,y}
  let one = null; // single-finger gesture: {x0,y0,t0,sx,sy}
  let pinch = null; // two-finger gesture: {d0,s0,mid0,x0,y0}
  let noTap = false; // this touch sequence had two fingers or moved: it is not a tap
  let lastTap = null;

  const size = () => {
    w = stage.clientWidth;
    h = stage.clientHeight;
  };
  const mid = () => {
    const [a, b] = [...pts.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const startOne = (id) => {
    const p = pts.get(id);
    one = { x0: p.x, y0: p.y, t0: Date.now(), sx: st.x, sy: st.y };
  };

  stage.addEventListener("pointerdown", (e) => {
    size();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      stage.setPointerCapture(e.pointerId);
    } catch {
      // not capturable (synthetic event): the stage still gets the moves
    }
    if (pts.size === 1) {
      noTap = false;
      pinch = null;
      startOne(e.pointerId);
    } else if (pts.size === 2) {
      noTap = true;
      one = null;
      const [a, b] = [...pts.values()];
      pinch = { d0: pinchDistance(a, b), s0: st.scale, mid0: mid(), x0: st.x, y0: st.y };
    }
  });

  stage.addEventListener("pointermove", (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pts.size === 2 && pinch) {
      const [a, b] = [...pts.values()];
      const s = pinchScale(pinch.s0, pinch.d0, pinchDistance(a, b));
      const m = mid();
      const z = zoomAt({ scale: pinch.s0, x: pinch.x0, y: pinch.y0 }, pinch.mid0.x, pinch.mid0.y, s, w, h);
      const pan = clampPan(z.x + (m.x - pinch.mid0.x), z.y + (m.y - pinch.mid0.y), s, w, h);
      st = { scale: s, x: pan.x, y: pan.y };
      apply();
    } else if (pts.size === 1 && one) {
      const dx = p.x - one.x0;
      const dy = p.y - one.y0;
      if (!isTap(dx, dy, 0)) noTap = true;
      if (st.scale > 1) {
        const pan = clampPan(one.sx + dx, one.sy + dy, st.scale, w, h);
        st.x = pan.x;
        st.y = pan.y;
        apply();
      } else if (noTap) {
        // at 1x the photo follows the finger sideways; at the ends it resists
        const dir = dx < 0 ? 1 : -1;
        const edge = nextIndex(index, dir, urls.length) === index;
        apply(false, edge ? dx / 4 : dx);
      }
    }
  });

  const release = (e, cancelled) => {
    if (!pts.has(e.pointerId)) return;
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    try {
      stage.releasePointerCapture(e.pointerId);
    } catch {
      // already released
    }
    if (pinch) {
      // one finger lifted: the other carries on as a pan from where it is now
      pinch = null;
      if (st.scale < 1.05) st = { scale: 1, x: 0, y: 0 };
      apply(true);
      if (pts.size === 1) startOne([...pts.keys()][0]);
      return;
    }
    if (!one || pts.size) return;
    const dx = p.x - one.x0;
    const dy = p.y - one.y0;
    const dt = Date.now() - one.t0;
    one = null;
    if (cancelled) return apply(true);
    if (!noTap && isTap(dx, dy, dt)) {
      const now = Date.now();
      if (lastTap && now - lastTap.t < DOUBLE_TAP_GAP && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < DOUBLE_TAP_NEAR) {
        lastTap = null;
        st = st.scale > 1 ? { scale: 1, x: 0, y: 0 } : zoomAt(st, p.x, p.y, DOUBLE_TAP_SCALE, w, h);
        apply(true);
      } else {
        lastTap = { t: now, x: p.x, y: p.y };
      }
      return;
    }
    lastTap = null;
    if (st.scale === 1) {
      const dir = swipeDir(dx, dy);
      const to = nextIndex(index, dir, urls.length);
      if (dir && to !== index) return show(to);
    }
    apply(true);
  };
  stage.addEventListener("pointerup", (e) => release(e, false));
  stage.addEventListener("pointercancel", (e) => release(e, true));

  // ---- open, close, history ----
  const onPop = () => teardown();
  const onHash = () => teardown(); // some other route took over: just go away
  const onKey = (e) => {
    if (e.key === "Escape") close();
  };
  let pushed = false;

  function teardown() {
    if (current !== api) return;
    current = null;
    win.removeEventListener("popstate", onPop);
    win.removeEventListener("hashchange", onHash);
    doc.removeEventListener("keydown", onKey);
    doc.body.classList.remove("viewer-open");
    root.remove();
  }
  function close() {
    if (current !== api) return;
    if (pushed && hist.state && hist.state.emekViewer) {
      pushed = false;
      hist.back(); // popstate then runs teardown
    } else teardown();
  }
  closeBtn.addEventListener("click", close);

  const api = { close, root };
  current = api;
  doc.body.appendChild(root);
  doc.body.classList.add("viewer-open");
  size();
  show(index);
  hist.pushState({ emekViewer: 1 }, "", win.location.href);
  pushed = true;
  win.addEventListener("popstate", onPop);
  win.addEventListener("hashchange", onHash);
  doc.addEventListener("keydown", onKey);
  closeBtn.focus({ preventScroll: true });
  return api;
}
