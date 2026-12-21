// Stuck photos: now and then the connection to the photo host freezes and a photo neither arrives nor
// fails (seen 2026-12-22 over HTTP/3), so the error retry never runs and the tile stays blank. A photo
// on screen that is still pending after a while is asked for again from a sister host of the same CDN,
// which opens a connection of its own.

const HOST = /^(https:\/\/images4-)([a-z])(\.ravelrycache\.com\/)/;
const WAIT_MS = [8000, 12000]; // before the first and the second move; after that the photo is left alone

/** The same photo on the next sister host (b, then c); "" when the url has none. */
export function sisterUrl(url, attempt) {
  if (typeof url !== "string" || !HOST.test(url)) return "";
  const letter = ["b", "c"][attempt];
  return letter ? url.replace(HOST, `$1${letter}$3`) : "";
}

/** One look at the photos: moves those pending too long. state: WeakMap img -> {src, since, moves}. */
export function checkStuck(images, state, now, isOnScreen) {
  for (const img of images) {
    const src = img.getAttribute("src");
    if (!src || img.complete || !isOnScreen(img)) {
      state.delete(img);
      continue;
    }
    const s = state.get(img);
    if (!s || s.src !== src) {
      state.set(img, { src, since: now, moves: 0 });
      continue;
    }
    if (s.moves >= WAIT_MS.length || now - s.since < WAIT_MS[s.moves]) continue;
    const url = sisterUrl(src, s.moves);
    if (!url) continue;
    state.set(img, { src: url, since: now, moves: s.moves + 1 });
    img.src = url;
  }
}

export function watchStuck(win, doc) {
  const state = new WeakMap();
  const onScreen = (img) => {
    const r = img.getBoundingClientRect();
    return r.bottom > 0 && r.top < win.innerHeight && r.right > 0 && r.left < win.innerWidth;
  };
  return win.setInterval(() => {
    if (!doc.hidden) checkStuck(doc.images, state, Date.now(), onScreen);
  }, 1000);
}
