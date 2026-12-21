// Boot, hash routing, shell chrome. Imports cleanly in Node (no DOM at module top level).
// Every screen renders through js/render.js; favourites live in js/favorites.js.
import { createLoader } from "./data.js";
import { openFavorites } from "./favorites.js";
import { dailyInterleave, dailyOrder, dayKeyOf, escapeHtml, interleaveByCategory, isNew, unseenFirst } from "./format.js";
import { openSeen } from "./seen.js";
import { watchStuck } from "./stuck.js";
import { startCovers } from "./covers.js";
import { renderCategories, renderGrid, renderModel, renderFavorites, PHOTO_FAIL, tileErrorStep, retryUrl } from "./render.js";

export const COPY = {
  offline: "İnternet yok, son liste gösteriliyor.",
  loadFail: "Liste alınamadı. Daha sonra tekrar aç.",
  photoFail: PHOTO_FAIL,
  noFavourites: "Henüz beğendiğin model yok. Bir modelin kalbine bas.",
  emptyCategory: "Bu kategoriye henüz model gelmedi.",
  noNew: "Bu hafta yeni model gelmedi.",
  modelGone: "Bu model artık listede yok.",
};

const KEY_RE = /^[a-z0-9]+$/;

/** "#kat-atki" -> {name:"kat", key:"atki"}; unknown or malformed -> kategoriler. */
export function parseRoute(hash) {
  const h = String(hash || "").replace(/^#/, "");
  if (h === "yeni") return { name: "yeni" };
  if (h === "begendiklerim") return { name: "begendiklerim" };
  if (h.startsWith("kat-") && KEY_RE.test(h.slice(4))) return { name: "kat", key: h.slice(4) };
  if (h.startsWith("model-")) {
    try {
      const id = decodeURIComponent(h.slice(6));
      if (id) return { name: "model", id };
    } catch {
      // malformed escape: fall through to the default view
    }
  }
  return { name: "kategoriler" };
}

const WORDMARK_BRAND =
  '<h1 class="wordmark"><span class="wm-name">Emek Örgü</span></h1>';
const WORDMARK_SMALL = '<div class="wordmark small">Emek Örgü</div>';
const emptyHtml = (text, icon = "") => `<div class="empty">${icon}<p>${escapeHtml(text)}</p></div>`;

const nameOf = (index, key) =>
  ((index && index.categories) || []).find((c) => c.key === key)?.name || key;

// ---------- views ----------
// each view gets {loader, view, favorites, ids(), backHash}; the first three return a thunk
// that boot() runs only if no newer route has taken over
const favIds = async (favorites) => new Set((await favorites.list().catch(() => [])).map((r) => r.id));

const STRIP_MAX = 8;
const asList = (x) => (Array.isArray(x) ? x : []);

/**
 * What the categories strip shows. Something new in new.json -> those (renderCategories titles
 * and orders them). Nothing new -> no strip at all (owner, 2026-12-22: the fallback felt pointless). The
 * category files are loaded only then; if that fails the pick is made from new.json; no data -> [].
 */
export async function stripRecords(loader, index, fresh, now = Date.now(), salt = "") {
  const list = asList(fresh);
  if (list.some((r) => isNew(r, now))) {
    const news = list.filter((r) => isNew(r, now)).sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));
    return interleaveByCategory(news).slice(0, STRIP_MAX);
  }
  void salt; // kept for the per-visit order of a future strip variant
  return [];
}

/** The order a category is shown in during this visit: dealt by the visit's salt, never-opened first. */
const categoryOrder = (list, key, salt, seenAtStart) =>
  unseenFirst(dailyOrder(asList(list), { dayKey: dayKeyOf(), salt: key + "|" + salt }), (id) => seenAtStart.has(id));

const views = {
  async kategoriler({ loader, view, favorites, seen, nav, salt }) {
    const [index, fresh, ids] = await Promise.all([
      loader.loadIndex(),
      loader.loadNew().catch(() => []),
      favIds(favorites),
    ]);
    if (!((index && index.categories) || []).length) return emptyHtml(COPY.loadFail);
    const strip = await stripRecords(loader, index, fresh, Date.now(), salt);
    return () => {
      nav.list = strip;
      renderCategories(view, index, strip, (r) => ids.has(r.id), (r) => seen.has(r.id));
    };
  },
  async kat({ loader, view, favorites, seen, seenAtStart, nav, salt }, route) {
    const [list, index, ids] = await Promise.all([
      loader.loadCategory(route.key),
      loader.loadIndex().catch(() => null),
      favIds(favorites),
    ]);
    return () => {
      nav.list = categoryOrder(list, route.key, salt, seenAtStart);
      return renderGrid(view, nav.list, {
        title: nameOf(index, route.key),
        backHash: "#kategoriler",
        emptyText: COPY.emptyCategory,
        isFavourite: (r) => ids.has(r.id),
        isSeen: (r) => seen.has(r.id),
      });
    };
  },
  async yeni({ loader, view, favorites, seen, seenAtStart, nav, salt }) {
    const [list, ids] = await Promise.all([loader.loadNew(), favIds(favorites)]);
    return () => {
      nav.list = unseenFirst(dailyInterleave(asList(list), { dayKey: dayKeyOf(), salt: "yeni|" + salt }), (id) => seenAtStart.has(id));
      return renderGrid(view, nav.list, {
        title: "Yeni",
        backHash: "#kategoriler",
        emptyText: COPY.noNew,
        isFavourite: (r) => ids.has(r.id),
        isSeen: (r) => seen.has(r.id),
      });
    };
  },
  async begendiklerim({ view, favorites, nav }) {
    const saved = await favorites.list();
    return () => {
      nav.list = saved;
      return renderFavorites(view, favorites, saved);
    };
  },
  async model({ loader, view, favorites, backHash, seen, seenAtStart, nav, salt, step }, route) {
    seen.add(route.id); // opened once: it goes behind the never-opened ones in the grids
    const find = (list) => (Array.isArray(list) ? list.find((r) => r && r.id === route.id) : undefined);
    // the list she came from has it; else a saved model is found locally, so it opens offline too
    let hit = find(nav.list);
    if (!hit) hit = find(await favorites.list().catch(() => []));
    if (!hit) hit = find(await loader.loadNew().catch(() => []));
    let index = null;
    if (!hit) {
      index = await loader.loadIndex().catch(() => null);
      for (const c of (index && index.categories) || []) {
        hit = find(await loader.loadCategory(c.key).catch(() => []));
        if (hit) break;
      }
    }
    if (!hit) {
      return (
        `<div class="titlebar"><a class="back" href="${escapeHtml(backHash)}" aria-label="Geri"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></a></div>` +
        emptyHtml(COPY.modelGone)
      );
    }
    if (!index) index = await loader.loadIndex().catch(() => null);
    const heading = nameOf(index, (hit.categories || [])[0]);
    const cat = (hit.categories || [])[0];
    let list = nav.list;
    if (!find(list)) {
      // opened without a list (the app was reloaded on this screen): walk through its category from here on
      const rest = cat ? categoryOrder(await loader.loadCategory(cat).catch(() => []), cat, salt, seenAtStart) : [];
      list = [hit, ...rest.filter((r) => r && r.id !== hit.id)];
    }
    return () => {
      nav.list = list;
      const at = list.findIndex((r) => r && r.id === hit.id);
      const enter = nav.dir;
      nav.dir = 0;
      return renderModel(view, hit, {
        favorites,
        backHash,
        heading: cat ? heading : "",
        prev: at > 0,
        next: at >= 0 && at < list.length - 1,
        enter,
        onStep: (dir) => step(list[at + dir], dir),
      });
    };
  },
};

/**
 * A new service worker taking over means new shell files: reload once so the page runs them.
 * Only when the page already had a controller at load (first install has nothing to replace);
 * the flag keeps it from ever looping.
 */
export function reloadOnTakeover(win) {
  const sw = win.navigator && win.navigator.serviceWorker;
  if (!sw || typeof sw.addEventListener !== "function" || !sw.controller) return;
  let reloaded = false;
  sw.addEventListener("controllerchange", () => {
    if (reloaded) return;
    reloaded = true;
    win.location.reload();
  });
}

// ---------- chrome and boot ----------
function boot(doc = document, win = window) {
  const header = doc.getElementById("header");
  const notice = doc.getElementById("notice");
  const view = doc.getElementById("view");
  const tabs = [...doc.querySelectorAll(".tab")];
  let usedCache = false;
  let lastTab = "kategoriler";
  let lastHash = "#kategoriler"; // where the model's back arrow goes: the last screen that was not a model
  let token = 0;
  let stopCovers = () => {}; // stops the category-cover cycling; called on every route change
  // saved models; if IndexedDB is unusable the store runs in memory for this visit
  const favoritesReady = openFavorites().catch(() => openFavorites({ indexedDB: undefined }));
  const loader = createLoader({ onCacheFallback: () => (usedCache = true) });
  let storage = null;
  try { storage = win.localStorage; } catch { storage = null; }
  const seen = openSeen(storage);
  // the grids judge "seen" by the state at the start of the visit: a model opened just now keeps its
  // place when she comes back to the grid, and sinks only on the next opening of the app
  const seenAtStart = seen.snapshot();
  // every opening of the app deals the grids and the strip anew; within one visit the order stays
  const visitSalt = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  let lastRoute = { name: "kategoriler" };
  // the list the open model came from, in the order shown; dir: which way the last step went (for the slide-in)
  const nav = { list: [], dir: 0 };
  const step = (record, dir) => {
    if (!record) return;
    nav.dir = dir;
    // replace, not push: the phone's back key returns to the list, not through every model passed
    win.location.replace("#model-" + encodeURIComponent(record.id));
  };
  const scrollMemo = new Map(); // hash of a grid -> scrollTop when a model was opened from it

  // a photo that fails to open becomes the dark card and stays in the grid
  view.addEventListener(
    "error",
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== "IMG") return;
      if (el.closest(".cover")) return; // live covers: covers.js preloads and skips a failed url itself
      if (el.closest(".gallery")) return; // the gallery drops a missing photo and its dot itself
      const src0 = el.dataset.src;
      if (src0 && tileErrorStep(el) === "retry") {
        // a dropped lazy load (fast scroll, weak signal): load the same photo again, but only once the
        // tile is on screen, so a scroll cannot cancel the retry too
        const n = Number(el.dataset.retry);
        const reload = () => win.setTimeout(() => { if (el.isConnected) el.src = retryUrl(src0, n); }, 500 * n);
        if (typeof win.IntersectionObserver === "function") {
          const io = new win.IntersectionObserver((entries) => {
            if (entries.some((x) => x.isIntersecting)) { io.disconnect(); reload(); }
          }, { root: view, rootMargin: "200px" });
          io.observe(el);
        } else reload();
        return;
      }
      const card = doc.createElement("div");
      card.className = el.classList.contains("ph") ? "ph-empty" : "photo-fail";
      if (card.className === "photo-fail") card.textContent = COPY.photoFail;
      el.replaceWith(card);
    },
    true
  );

  function setChrome(route) {
    const brand = route.name === "kategoriler";
    header.className = brand ? "header brand" : "header";
    header.innerHTML = brand ? WORDMARK_BRAND : WORDMARK_SMALL;
    const tab = route.name === "yeni" || route.name === "begendiklerim" ? route.name
      : route.name === "model" ? lastTab : "kategoriler";
    lastTab = tab;
    for (const t of tabs) {
      if (t.dataset.tab === tab) t.setAttribute("aria-current", "page");
      else t.removeAttribute("aria-current");
    }
  }

  /** After stepping through models the last one may sit far down the list: bring its tile into view. */
  function showTile(id, grid) {
    const at = nav.list.findIndex((r) => r && r.id === id);
    if (at < 0 || !grid || typeof grid.more !== "function") return;
    const tiles = view.querySelector(".thumbs");
    if (!tiles) return;
    while (tiles.children.length <= at && grid.more());
    const tile = tiles.children[at];
    if (!tile) return;
    const t = tile.getBoundingClientRect();
    const v = view.getBoundingClientRect();
    if (t.top < v.top || t.bottom > v.bottom) view.scrollTop += t.top - v.top - (v.height - t.height) / 2;
  }

  async function render() {
    const mine = ++token;
    stopCovers();
    stopCovers = () => {};
    const route = parseRoute(win.location.hash);
    if (lastRoute.name !== "model") scrollMemo.set(lastHash, view.scrollTop);
    if (route.name !== "model") lastHash = win.location.hash || "#kategoriler";
    usedCache = false;
    setChrome(route);
    let html;
    try {
      const favorites = await favoritesReady;
      html = await views[route.name]({ loader, view, favorites, backHash: lastHash, seen, seenAtStart, nav, step, salt: visitSalt }, route);
    } catch {
      html = emptyHtml(COPY.loadFail);
      usedCache = false;
    }
    if (mine !== token) return; // a newer route took over
    // photos of the old screen still on their way are dropped: a removed <img> keeps downloading and
    // would hold up the photos of the new screen (stepping quickly through models left a queue)
    for (const img of view.querySelectorAll("img")) if (!img.complete) img.removeAttribute("src");
    let out = null;
    try {
      if (typeof html === "function") out = await html();
      else view.innerHTML = html;
    } catch {
      view.innerHTML = emptyHtml(COPY.loadFail);
      usedCache = false;
    }
    if (mine !== token) return;
    // back from a model: the grid continues where it was left, loading as many rows as that needs
    const back = route.name !== "model" && lastRoute.name === "model" ? scrollMemo.get(win.location.hash || "#kategoriler") : 0;
    if (back > 0) {
      let guard = 0;
      while (out && typeof out.more === "function" && view.scrollHeight < back + view.clientHeight && guard++ < 60 && out.more());
      view.scrollTop = back;
    } else view.scrollTop = 0;
    if (route.name !== "model" && lastRoute.name === "model") showTile(lastRoute.id, out);
    lastRoute = route;
    if (route.name === "kategoriler") stopCovers = startCovers(view, { doc, win });
    notice.textContent = COPY.offline;
    notice.hidden = !usedCache;
  }

  win.addEventListener("hashchange", render);
  render();
  watchStuck(win, doc);

  if ("serviceWorker" in win.navigator) {
    reloadOnTakeover(win);
    win.addEventListener("load", () => {
      win.navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }
}

if (typeof document !== "undefined") boot();

// Hotfix 2026-12-22: the page must never zoom (owner: "ekran hala zoomlanıyor").
// Pinch and double-tap zoom are blocked in JS as well as via the viewport meta, so a browser
// setting that forces zoom cannot stick the page. The fullscreen photo viewer (.viewer) is exempt.
if (typeof document !== "undefined") {
  document.addEventListener("touchmove", (e) => {
    if (e.touches.length > 1 && !(e.target && e.target.closest && e.target.closest(".viewer"))) e.preventDefault();
  }, { passive: false });
  document.addEventListener("gesturestart", (e) => { if (!(e.target && e.target.closest && e.target.closest(".viewer"))) e.preventDefault(); });
  let lastTouchEnd = 0;
  document.addEventListener("touchend", (e) => {
    const now = Date.now();
    if (now - lastTouchEnd < 300 && !(e.target && e.target.closest && e.target.closest(".viewer"))) e.preventDefault();
    lastTouchEnd = now;
  }, { passive: false });
}
