// Screen rendering. Pure string builders plus thin DOM writers; imports cleanly in Node (no DOM at top level).
import { chunk, difficultyWord, escapeHtml, interleaveByCategory, isNew, isSizeText, photoVariant } from "./format.js";
import { openViewer, isTap } from "./viewer.js";

export const PHOTO_FAIL = "Fotoğraf şu an açılmıyor";
const PAGE = 30;
const STRIP_MAX = 8;

const BACK_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const HEART_PATH = "M12 20.5s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 8a4.3 4.3 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10z";
const HEART_FILLED = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${HEART_PATH}"/></svg>`;

const failCard = `<div class="photo-fail">${PHOTO_FAIL}</div>`;
/**
 * A tile photo that failed to load: the first three times the answer is "retry" (the caller reloads it
 * after a pause: mobile networks drop lazy images on fast scrolls), the third time "fail" (the card).
 * Keeps the count on img.dataset.retry.
 */
export function tileErrorStep(img, maxRetries = 3) {
  const n = Number(img.dataset.retry || 0);
  if (n >= maxRetries) return "fail";
  img.dataset.retry = String(n + 1);
  return "retry";
}
/** The url to reload a failed photo from: the original plus a cache-busting r=<n>. */
export function retryUrl(url, n) {
  return url + (url.includes("?") ? "&" : "?") + "r=" + n;
}
const onCoverError = `onerror="if(this.parentNode)this.outerHTML='<div class=&quot;ph-empty&quot;></div>'"`;

const coverUrl = (r) => {
  const u = r && r.photos && r.photos[0] && r.photos[0].url;
  return typeof u === "string" && /^https?:\/\//.test(u) ? u : "";
};

/** One square tile. Used by the grids and by the "Yeni gelenler" strip. */
export function gridTileHtml(record, { favourite = false, now = Date.now() } = {}) {
  const url = coverUrl(record);
  const photo = url
    ? `<img loading="lazy" src="${escapeHtml(photoVariant(url, "small"))}" data-src="${escapeHtml(url)}" alt="">`
    : failCard;
  const badges =
    (isNew(record, now) ? '<span class="new">YENİ</span>' : "") +
    (record.tunisian ? '<span class="tun">1 şiş</span>' : "") +
    (favourite ? `<span class="fav">${HEART_FILLED}</span>` : "");
  return `<a class="thumb" href="#model-${encodeURIComponent(record.id)}">${photo}${badges}</a>`;
}

// http(s) cover urls of a category: its covers list, else the plain cover
const coversOf = (c) => {
  const ok = (u) => typeof u === "string" && /^https?:\/\//.test(u);
  const list = Array.isArray(c && c.covers) ? [...new Set(c.covers.filter(ok))] : [];
  return list.length ? list : ok(c && c.cover) ? [c.cover] : [];
};

/** Categories screen: strip ("Yeni gelenler" when some item is new, else "Bugünün seçkisi") then 2-column tiles. */
export function categoriesHtml(index, newItems, now = Date.now(), isFavourite = () => false) {
  const cats = (index && index.categories) || [];
  const items = Array.isArray(newItems) ? newItems : [];
  const news = items
    .filter((r) => isNew(r, now))
    .sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));
  const fresh = (news.length ? interleaveByCategory(news) : items).slice(0, STRIP_MAX);
  const stripTitle = news.length ? "Yeni gelenler" : "Bugünün seçkisi";
  const strip = fresh.length
    ? `<h2 class="section-title">${stripTitle}</h2><div class="strip">${fresh
        .map((r) => gridTileHtml(r, { now, favourite: isFavourite(r) }))
        .join("")}</div>`
    : "";
  const tiles = cats
    .map((c) => {
      const covers = coversOf(c).map((u) => photoVariant(u, "medium"));
      // 2+ covers: two stacked layers the page script cross-fades; the second one gets its picture later
      const ph =
        covers.length >= 2
          ? `<span class="cover" data-covers="${escapeHtml(JSON.stringify(covers))}"><img class="cv on" src="${escapeHtml(
              covers[0]
            )}" alt=""><img class="cv" alt="" aria-hidden="true"></span>`
          : covers.length
            ? `<img class="ph" loading="lazy" src="${escapeHtml(covers[0])}" alt="" ${onCoverError}>`
            : '<div class="ph-empty"></div>';
      return `<a class="tile" href="#kat-${escapeHtml(c.key)}">${ph}<span class="band"><span class="name">${escapeHtml(
        c.name
      )}</span><span class="count">${Number(c.count) || 0} model</span></span></a>`;
    })
    .join("");
  return `${strip}<h2 class="section-title">Kategoriler</h2><div class="grid">${tiles}</div>`;
}

export function renderCategories(root, index, newItems, isFavourite = () => false) {
  root.innerHTML = categoriesHtml(index, newItems, Date.now(), isFavourite);
}

const titlebar = (title, backHash) =>
  `<div class="titlebar"><a class="back" href="${escapeHtml(backHash)}" aria-label="Geri">${BACK_SVG}</a>${
    title ? `<h1>${escapeHtml(title)}</h1>` : ""
  }</div>`;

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

// ---------- Task 10: Model screen, favourites, hidden export ----------

const HOOK_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 20L17 9"/><path d="M17 9c1.5-1.5 1.5-3.5 0-4.5"/></svg>';
const ARROW_L =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const ARROW_R =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';

const isHttp = (u) => typeof u === "string" && /^https?:\/\//.test(u);

/** Swipeable photo set: one slide per usable photo; arrows and dots only for 2 or more. */
export function galleryHtml(photos) {
  const urls = (Array.isArray(photos) ? photos : []).map((p) => p && p.url).filter(isHttp);
  if (!urls.length) return `<div class="gallery"><div class="model-fail">${PHOTO_FAIL}</div></div>`;
  const slides = urls
    .map((u, i) => `<div class="slide"><img src="${escapeHtml(u)}" alt=""${i ? ' loading="lazy"' : ""} decoding="async"></div>`)
    .join("");
  const many = urls.length > 1;
  const controls = many
    ? `<button class="arrow" type="button" data-dir="-1" aria-label="Önceki fotoğraf">${ARROW_L}</button>` +
      `<button class="arrow" type="button" data-dir="1" aria-label="Sonraki fotoğraf">${ARROW_R}</button>` +
      `<div class="dots"${urls.length > 10 ? " data-many" : ""} aria-hidden="true">${urls.map((_, i) => `<span class="dot"${i ? "" : ' aria-current="true"'}></span>`).join("")}</div>`
    : "";
  return `<div class="gallery"><div class="gtrack" tabindex="0" aria-label="Fotoğraflar, ${urls.length} adet">${slides}</div>${controls}</div>`;
}

const row = (label, valueHtml) =>
  `<div class="drow"><span class="dlabel">${label}</span><span class="dval">${valueHtml}</span></div>`;
const meter = (n) =>
  `<span class="meter" aria-hidden="true">${[1, 2, 3, 4, 5].map((i) => (i <= n ? '<i class="on"></i>' : "<i></i>")).join("")}</span>`;

/** Detail block: the big Tek şişle badge when tunisian, then a row only for each label that exists. */
export function detailRowsHtml(record) {
  const l = (record && record.labels) || {};
  const colors = Array.isArray(record && record.colors) ? record.colors.filter(Boolean) : [];
  const feats = Array.isArray(l.ozellikler) ? l.ozellikler.filter(Boolean) : [];
  const z = Number(l.zorluk);
  let h = "";
  if (record && record.tunisian) h += `<div class="tunus-big">${HOOK_SVG}Tek şişle örülür</div>`;
  if (l.teknik) h += row("Teknik", escapeHtml(l.teknik));
  if (l.ipKalinligi) h += row("İp kalınlığı", escapeHtml(l.ipKalinligi));
  if (l.tigSis) h += row("Tığ / Şiş", escapeHtml(l.tigSis));
  if (l.ipAdi) h += row("İp", escapeHtml(l.ipAdi));
  if (l.iplik) h += row("İplik", escapeHtml(l.iplik));
  if (colors.length) h += row("Renk", escapeHtml(colors.join(", ")));
  if (feats.length)
    h += `<div class="drow stack"><span class="dlabel">Özellikler</span><div class="dchips">${feats
      .map((f) => `<span class="chip">${escapeHtml(f)}</span>`)
      .join("")}</div></div>`;
  if (isSizeText(l.beden)) h += row("Beden", escapeHtml(l.beden));
  if (z >= 1 && z <= 5) h += row("Zorluk", meter(z) + escapeHtml(difficultyWord(z)));
  return h ? `<div class="details">${h}</div>` : "";
}

const heartHtml = (on) =>
  `<button class="heart${on ? " on" : ""}" type="button" aria-pressed="${on ? "true" : "false"}" aria-label="${
    on ? "Beğenmekten vazgeç" : "Beğen"
  }"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="h-fill" d="${HEART_PATH}"/><path class="h-line" d="${HEART_PATH}"/></svg></button>`;

/** emek-orgu-begendiklerim-<YYYY-MM-DD>.json (the day as seen in Istanbul). */
export function exportFileName(now = new Date()) {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(now);
  return `emek-orgu-begendiklerim-${day}.json`;
}

let keyCleanup = null;

function wireGallery(root) {
  const track = root.querySelector(".gtrack");
  if (!track) return;
  const gal = root.querySelector(".gallery");
  const reduce =
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const slides = () => [...track.children];
  const index = () => Math.round(track.scrollLeft / Math.max(1, track.clientWidth));

  function update() {
    const n = slides().length;
    const i = Math.min(n - 1, Math.max(0, index()));
    gal.querySelectorAll(".dot").forEach((d, k) => {
      if (k === i) d.setAttribute("aria-current", "true");
      else d.removeAttribute("aria-current");
    });
    gal.querySelectorAll(".arrow").forEach((a) => {
      const dir = Number(a.dataset.dir);
      a.disabled = (dir < 0 && i <= 0) || (dir > 0 && i >= n - 1);
    });
  }
  function step(dir) {
    const n = slides().length;
    const i = Math.min(n - 1, Math.max(0, index() + dir));
    track.scrollTo({ left: i * track.clientWidth, behavior: reduce ? "auto" : "smooth" });
  }
  function dropSlide(img) {
    const slide = img.closest(".slide");
    if (!slide) return;
    const all = slides();
    if (all.length <= 1) {
      gal.innerHTML = `<div class="model-fail">${PHOTO_FAIL}</div>`;
      return;
    }
    const k = all.indexOf(slide);
    slide.remove();
    const dots = gal.querySelectorAll(".dot");
    if (dots[k]) dots[k].remove();
    if (slides().length <= 1) gal.querySelectorAll(".arrow, .dots").forEach((el) => el.remove());
    update();
  }

  // a photo that will not open is skipped: its slide and its dot go away
  track.addEventListener(
    "error",
    (e) => {
      if (e.target && e.target.tagName === "IMG") dropSlide(e.target);
    },
    true
  );
  track.querySelectorAll("img").forEach((img) => {
    if (img.complete && img.naturalWidth === 0 && img.getAttribute("src")) dropSlide(img);
  });
  gal.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest(".arrow");
    if (a && !a.disabled) step(Number(a.dataset.dir));
  });

  // a tap (not a swipe) on a photo opens it fullscreen; the track's own swipe is left alone
  let down = null;
  track.addEventListener("pointerdown", (e) => {
    const img = e.target.closest && e.target.closest("img");
    down = img && e.isPrimary ? { x: e.clientX, y: e.clientY, t: Date.now(), img } : null;
  });
  track.addEventListener("pointerup", (e) => {
    const d = down;
    down = null;
    if (!d || !e.isPrimary || !isTap(e.clientX - d.x, e.clientY - d.y, Date.now() - d.t)) return;
    const urls = [...track.querySelectorAll("img")].map((im) => im.getAttribute("src"));
    const at = urls.indexOf(d.img.getAttribute("src"));
    if (urls.length && at >= 0) openViewer(urls, at, { failText: PHOTO_FAIL });
  });
  track.addEventListener("pointercancel", () => (down = null));
  // Android Chrome cancels pointer events on a scroll container at the slightest jitter, so a
  // plain click (which a swipe never produces) is the reliable path for a tap on a photo.
  let lastOpen = 0;
  track.addEventListener("click", (e) => {
    const img = e.target.closest && e.target.closest("img");
    if (!img) return;
    const now = Date.now();
    if (now - lastOpen < 500) return;
    lastOpen = now;
    const urls = [...track.querySelectorAll("img")].map((im) => im.getAttribute("src"));
    const at = urls.indexOf(img.getAttribute("src"));
    if (urls.length && at >= 0) openViewer(urls, at, { failText: PHOTO_FAIL });
  });
  track.addEventListener("scroll", update, { passive: true });
  update();

  const doc = root.ownerDocument;
  if (keyCleanup) keyCleanup();
  const onKey = (e) => {
    if (!track.isConnected) return keyCleanup && keyCleanup();
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      step(1);
    }
  };
  doc.addEventListener("keydown", onKey);
  keyCleanup = () => {
    doc.removeEventListener("keydown", onKey);
    keyCleanup = null;
  };
}

/**
 * Model screen: back arrow, gallery with the heart on it, detail block.
 * Nothing about the source (title, designer, link) is shown.
 */
export async function renderModel(root, record, { favorites, backHash = "#kategoriler", heading = "" } = {}) {
  let saved = false;
  try {
    saved = favorites ? await favorites.has(record.id) : false;
  } catch {
    saved = false;
  }
  root.innerHTML =
    titlebar(heading, backHash) +
    `<div class="gwrap">${galleryHtml(record.photos)}${heartHtml(saved)}</div>` +
    detailRowsHtml(record);
  wireGallery(root);

  const btn = root.querySelector(".heart");
  let busy = false;
  btn.addEventListener("click", async () => {
    if (busy || !favorites) return;
    busy = true;
    try {
      const was = btn.getAttribute("aria-pressed") === "true";
      if (was) await favorites.remove(record.id);
      else await favorites.add(record);
      btn.classList.toggle("on", !was);
      btn.setAttribute("aria-pressed", was ? "false" : "true");
      btn.setAttribute("aria-label", was ? "Beğen" : "Beğenmekten vazgeç");
    } catch {
      // the store failed: leave the heart as it was
    } finally {
      busy = false;
    }
  });
}

const LONG_PRESS_MS = 600;

/** Beğendiklerim: the saved models as a grid; a long press on the title reveals "Yedek al". */
export async function renderFavorites(root, favorites) {
  const list = await favorites.list();
  const grid = renderGrid(root, list, {
    title: "Beğendiklerim",
    backHash: "#kategoriler",
    emptyText: "Henüz beğendiğin model yok. Bir modelin kalbine bas.",
    isFavourite: () => true,
  });
  const title = root.querySelector(".titlebar h1");
  const bar = root.querySelector(".titlebar");
  if (!title || !bar) return grid;
  const doc = root.ownerDocument;
  let timer = null;
  const cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  const reveal = () => {
    if (root.querySelector(".backup")) return;
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "backup";
    b.textContent = "Yedek al";
    b.addEventListener("click", async () => {
      const text = await favorites.exportJson();
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = doc.createElement("a");
      a.href = url;
      a.download = exportFileName();
      doc.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    });
    bar.insertAdjacentElement("afterend", b);
  };
  title.classList.add("hold");
  title.addEventListener("pointerdown", () => {
    cancel();
    timer = setTimeout(reveal, LONG_PRESS_MS);
  });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) title.addEventListener(ev, cancel);
  title.addEventListener("contextmenu", (e) => e.preventDefault());
  return grid;
}
