// Boot, hash routing, shell chrome. Imports cleanly in Node (no DOM at module top level).
// Task 9/10 replace the simple views below with js/render.js and js/favorites.js.
import { createLoader } from "./data.js";
import { chunk, escapeHtml } from "./format.js";

export const COPY = {
  offline: "İnternet yok, son liste gösteriliyor.",
  loadFail: "Liste alınamadı. Daha sonra tekrar aç.",
  photoFail: "Fotoğraf şu an açılmıyor",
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
const STAR_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.4 6.2L21 10l-5 4.3L17.5 21 12 17.6 6.5 21 8 14.3 3 10l6.6-.8z"/></svg>';

const photoUrl = (r) => {
  const u = r && r.photos && r.photos[0] && r.photos[0].url;
  return typeof u === "string" && /^https?:\/\//.test(u) ? u : "";
};
const img = (url, cls = "") =>
  `<img${cls ? ` class="${cls}"` : ""} src="${escapeHtml(url)}" alt="" loading="lazy">`;
const emptyHtml = (text, icon = "") => `<div class="empty">${icon}<p>${escapeHtml(text)}</p></div>`;
const titlebar = (title, backHash) =>
  `<div class="titlebar"><a class="back" href="${backHash}" aria-label="Geri">${BACK_SVG}</a>${title ? `<h1>${escapeHtml(title)}</h1>` : ""}</div>`;

function thumbsHtml(records) {
  const tiles = chunk(records, 30)()
    .map((r) => {
      const url = photoUrl(r);
      return `<a class="thumb" href="#model-${encodeURIComponent(r.id)}">${
        url ? img(url) : `<div class="photo-fail">${COPY.photoFail}</div>`
      }</a>`;
    })
    .join("");
  return `<div class="thumbs">${tiles}</div>`;
}

const nameOf = (index, key) =>
  ((index && index.categories) || []).find((c) => c.key === key)?.name || key;

// ---------- simple views (shell level) ----------
const views = {
  async kategoriler({ loader }) {
    const [index, fresh] = await Promise.all([
      loader.loadIndex(),
      loader.loadNew().catch(() => []),
    ]);
    const cats = (index && index.categories) || [];
    const strip = (Array.isArray(fresh) ? fresh : [])
      .filter((r) => photoUrl(r))
      .slice(0, 8)
      .map((r) => `<a href="#model-${encodeURIComponent(r.id)}">${img(photoUrl(r))}</a>`)
      .join("");
    const tiles = cats
      .map((c) => {
        const ph = c.cover ? img(c.cover, "ph") : '<div class="ph-empty"></div>';
        return `<a class="tile" href="#kat-${escapeHtml(c.key)}">${ph}<span class="name">${escapeHtml(c.name)}</span><span class="count">${Number(c.count) || 0}</span></a>`;
      })
      .join("");
    if (!cats.length) return emptyHtml(COPY.loadFail);
    return (
      (strip ? `<h2 class="section-title">Yeni gelenler</h2><div class="strip">${strip}</div>` : "") +
      `<h2 class="section-title">Kategoriler</h2><div class="grid">${tiles}</div>`
    );
  },
  async kat({ loader }, route) {
    const [list, index] = await Promise.all([
      loader.loadCategory(route.key),
      loader.loadIndex().catch(() => null),
    ]);
    const head = titlebar(nameOf(index, route.key), "#kategoriler");
    if (!Array.isArray(list) || !list.length) return head + emptyHtml(COPY.emptyCategory);
    return head + thumbsHtml(list);
  },
  async yeni({ loader }) {
    const list = await loader.loadNew();
    const head = `<div class="titlebar nobtn"><h1>Yeni gelenler</h1></div>`;
    if (!Array.isArray(list) || !list.length) return head + emptyHtml(COPY.noNew, STAR_SVG);
    return head + thumbsHtml(list);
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
      if (!el || el.tagName !== "IMG") return;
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
      html = await views[route.name]({ loader }, route);
    } catch {
      html = emptyHtml(COPY.loadFail);
      usedCache = false;
    }
    if (mine !== token) return; // a newer route took over
    view.innerHTML = html;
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
