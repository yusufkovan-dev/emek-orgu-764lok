// Boot, hash routing, shell chrome. Imports cleanly in Node (no DOM at module top level).
// Categories, grids and Yeni render through js/render.js (Task 9); the Model and
// Beğendiklerim views below are still shell-level until Task 10.
import { createLoader } from "./data.js";
import { escapeHtml } from "./format.js";
import { renderCategories, renderGrid, PHOTO_FAIL } from "./render.js";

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
  '<h1 class="wordmark"><span class="wm-name">Emek Örgü</span><span class="wm-by">by Sevcan KOVAN</span></h1>';
const WORDMARK_SMALL = '<div class="wordmark small">Emek Örgü</div>';
const BACK_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const HEART_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 8a4.3 4.3 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10z"/></svg>';

const photoUrl = (r) => {
  const u = r && r.photos && r.photos[0] && r.photos[0].url;
  return typeof u === "string" && /^https?:\/\//.test(u) ? u : "";
};
const img = (url, cls = "") =>
  `<img${cls ? ` class="${cls}"` : ""} src="${escapeHtml(url)}" alt="" loading="lazy">`;
const emptyHtml = (text, icon = "") => `<div class="empty">${icon}<p>${escapeHtml(text)}</p></div>`;
const titlebar = (title, backHash) =>
  `<div class="titlebar"><a class="back" href="${backHash}" aria-label="Geri">${BACK_SVG}</a>${title ? `<h1>${escapeHtml(title)}</h1>` : ""}</div>`;

const nameOf = (index, key) =>
  ((index && index.categories) || []).find((c) => c.key === key)?.name || key;

// ---------- views ----------
const views = {
  // these three return a function; boot() runs it only if no newer route has taken over
  async kategoriler({ loader, view }) {
    const [index, fresh] = await Promise.all([
      loader.loadIndex(),
      loader.loadNew().catch(() => []),
    ]);
    if (!((index && index.categories) || []).length) return emptyHtml(COPY.loadFail);
    return () => renderCategories(view, index, fresh);
  },
  async kat({ loader, view }, route) {
    const [list, index] = await Promise.all([
      loader.loadCategory(route.key),
      loader.loadIndex().catch(() => null),
    ]);
    return () =>
      renderGrid(view, Array.isArray(list) ? list : [], {
        title: nameOf(index, route.key),
        backHash: "#kategoriler",
        emptyText: COPY.emptyCategory,
      });
  },
  async yeni({ loader, view }) {
    const list = await loader.loadNew();
    return () =>
      renderGrid(view, Array.isArray(list) ? list : [], {
        title: "Yeni",
        backHash: "#kategoriler",
        emptyText: COPY.noNew,
      });
  },
  async begendiklerim() {
    return (
      `<div class="titlebar nobtn"><h1>Beğendiklerim</h1></div>` +
      emptyHtml(COPY.noFavourites, HEART_SVG)
    );
  },
  async model({ loader }, route) {
    const head = titlebar("", "#kategoriler");
    const files = [() => loader.loadNew()];
    // category files come from the index when it is available
    const index = await loader.loadIndex().catch(() => null);
    for (const c of (index && index.categories) || []) files.push(() => loader.loadCategory(c.key));
    for (const get of files) {
      const list = await get().catch(() => []);
      const hit = Array.isArray(list) && list.find((r) => r.id === route.id);
      if (hit && photoUrl(hit)) return head + `<div class="thumbs single">${img(photoUrl(hit))}</div>`;
    }
    return head + emptyHtml(COPY.modelGone);
  },
};

// ---------- chrome and boot ----------
function boot(doc = document, win = window) {
  const header = doc.getElementById("header");
  const notice = doc.getElementById("notice");
  const view = doc.getElementById("view");
  const tabs = [...doc.querySelectorAll(".tab")];
  let usedCache = false;
  let lastTab = "kategoriler";
  let token = 0;
  const loader = createLoader({ onCacheFallback: () => (usedCache = true) });

  // a photo that fails to open becomes the dark card and stays in the grid
  view.addEventListener(
    "error",
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== "IMG" || el.hasAttribute("onerror")) return; // tiles carry their own handler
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

  async function render() {
    const mine = ++token;
    const route = parseRoute(win.location.hash);
    usedCache = false;
    setChrome(route);
    let html;
    try {
      html = await views[route.name]({ loader, view }, route);
    } catch {
      html = emptyHtml(COPY.loadFail);
      usedCache = false;
    }
    if (mine !== token) return; // a newer route took over
    if (typeof html === "function") html();
    else view.innerHTML = html;
    view.scrollTop = 0;
    notice.textContent = COPY.offline;
    notice.hidden = !usedCache;
  }

  win.addEventListener("hashchange", render);
  render();

  if ("serviceWorker" in win.navigator) {
    win.addEventListener("load", () => {
      win.navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }
}

if (typeof document !== "undefined") boot();
