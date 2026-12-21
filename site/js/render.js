// Screen rendering. Pure string builders plus thin DOM writers; imports cleanly in Node (no DOM at top level).
import { chunk, escapeHtml, isNew } from "./format.js";

export const PHOTO_FAIL = "Fotoğraf şu an açılmıyor";
const PAGE = 30;
const STRIP_MAX = 8;

const BACK_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const HEART_PATH = "M12 20.5s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 8a4.3 4.3 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10z";
const HEART_FILLED = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${HEART_PATH}"/></svg>`;

const failCard = `<div class="photo-fail">${PHOTO_FAIL}</div>`;
// a photo that will not open becomes the dark card and the tile stays in the grid
const onTileError = `onerror="if(this.parentNode)this.outerHTML='${failCard.replace(/"/g, "&quot;")}'"`;
const onCoverError = `onerror="if(this.parentNode)this.outerHTML='<div class=&quot;ph-empty&quot;></div>'"`;

const coverUrl = (r) => {
  const u = r && r.photos && r.photos[0] && r.photos[0].url;
  return typeof u === "string" && /^https?:\/\//.test(u) ? u : "";
};

/** One square tile. Used by the grids and by the "Yeni gelenler" strip. */
export function gridTileHtml(record, { favourite = false, now = Date.now() } = {}) {
  const url = coverUrl(record);
  const photo = url
    ? `<img loading="lazy" src="${escapeHtml(url)}" alt="" ${onTileError}>`
    : failCard;
  const badges =
    (isNew(record, now) ? '<span class="new">YENİ</span>' : "") +
    (record.tunisian ? '<span class="tun">1 şiş</span>' : "") +
    (favourite ? `<span class="fav">${HEART_FILLED}</span>` : "");
  return `<a class="thumb" href="#model-${encodeURIComponent(record.id)}" title="${escapeHtml(record.title)}">${photo}${badges}</a>`;
}

/** Categories screen: "Yeni gelenler" strip (when there is anything new) then 2-column tiles. */
export function categoriesHtml(index, newItems, now = Date.now()) {
  const cats = (index && index.categories) || [];
  const fresh = (Array.isArray(newItems) ? newItems : []).slice(0, STRIP_MAX);
  const strip = fresh.length
    ? `<h2 class="section-title">Yeni gelenler</h2><div class="strip">${fresh
        .map((r) => gridTileHtml(r, { now }))
        .join("")}</div>`
    : "";
  const tiles = cats
    .map((c) => {
      const cover = typeof c.cover === "string" && /^https?:\/\//.test(c.cover) ? c.cover : "";
      const ph = cover
        ? `<img class="ph" loading="lazy" src="${escapeHtml(cover)}" alt="" ${onCoverError}>`
        : '<div class="ph-empty"></div>';
      return `<a class="tile" href="#kat-${escapeHtml(c.key)}">${ph}<span class="band"><span class="name">${escapeHtml(
        c.name
      )}</span><span class="count">${Number(c.count) || 0} model</span></span></a>`;
    })
    .join("");
  return `${strip}<h2 class="section-title">Kategoriler</h2><div class="grid">${tiles}</div>`;
}

export function renderCategories(root, index, newItems) {
  root.innerHTML = categoriesHtml(index, newItems);
}

const titlebar = (title, backHash) =>
  `<div class="titlebar"><a class="back" href="${escapeHtml(backHash)}" aria-label="Geri">${BACK_SVG}</a><h1>${escapeHtml(
    title
  )}</h1></div>`;

/** Header plus an empty grid shell (or the empty text). Tiles are appended by renderGrid. */
export function gridHtml(records, { title, backHash, emptyText }) {
  const head = titlebar(title, backHash);
  if (!records.length) return `${head}<div class="empty"><p>${escapeHtml(emptyText)}</p></div>`;
  return `${head}<div class="thumbs"></div><div class="sentinel" aria-hidden="true"></div>`;
}

let activeObserver = null;

/**
 * 3-column square grid, 30 tiles at a time. more() appends the next 30 and returns
 * true while there was something to add, false when the list is used up.
 */
export function renderGrid(root, records, opts) {
  const { isFavourite = () => false, now } = opts;
  if (activeObserver) {
    activeObserver.disconnect();
    activeObserver = null;
  }
  root.innerHTML = gridHtml(records, opts);
  if (!records.length) return { more: () => false };

  const grid = root.querySelector(".thumbs");
  const sentinel = root.querySelector(".sentinel");
  const next = chunk(records, PAGE);
  let done = false;
  let observer = null;

  const more = () => {
    if (done) return false;
    const part = next();
    if (!part.length) {
      done = true;
      if (observer) observer.disconnect();
      return false;
    }
    grid.insertAdjacentHTML(
      "beforeend",
      part.map((r) => gridTileHtml(r, { favourite: isFavourite(r), now })).join("")
    );
    if (observer) {
      // re-arm: if the sentinel is still on screen the observer reports it again
      observer.unobserve(sentinel);
      observer.observe(sentinel);
    }
    return true;
  };

  more();
  if (typeof IntersectionObserver !== "undefined" && sentinel) {
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) more();
      },
      { rootMargin: "600px 0px" }
    );
    activeObserver = observer;
    observer.observe(sentinel);
  }
  return { more };
}
