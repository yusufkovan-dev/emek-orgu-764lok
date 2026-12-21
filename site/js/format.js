// Pure helpers. No DOM access, so they import cleanly in Node tests.

const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];
const DAY_MS = 24 * 60 * 60 * 1000;

/** 1-2 Kolay, 3 Orta, 4-5 Zor */
export function difficultyWord(level) {
  if (level <= 2) return "Kolay";
  if (level === 3) return "Orta";
  return "Zor";
}

/** "2026-12-21" -> "21 Aralık" (day as seen in Istanbul). Invalid date -> "". */
export function dateTr(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "numeric",
  }).formatToParts(new Date(t));
  const day = parts.find((p) => p.type === "day").value;
  const month = Number(parts.find((p) => p.type === "month").value);
  return `${Number(day)} ${MONTHS[month - 1]}`;
}

/** chunk(array, size) -> next(): successive slices, then [] forever. */
export function chunk(array, size) {
  let at = 0;
  return () => {
    const part = array.slice(at, at + size);
    at += part.length;
    return part;
  };
}

export function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** True while the record is less than 24 h old. Invalid or missing date -> false. */
export function isNew(record, now = Date.now()) {
  const t = Date.parse(record?.addedAt);
  if (Number.isNaN(t)) return false;
  return now - t < DAY_MS;
}

const SIZE_WORDS = new Set(["EU", "US", "UK", "CM", "MM", "XS", "S", "M", "L", "XL", "XXL", "XXXL"]);
const SIZE_LETTERS = new Set(["XS", "S", "M", "L", "XL", "XXL", "XXXL"]);

/**
 * True when the text reads as size codes (EU 36, S, M, L, 2XL, 36-46) and holds no free words.
 * Every letter-word must be a known code; at least one digit or size letter must be present.
 */
export function isSizeText(s) {
  if (typeof s !== "string") return false;
  const words = (s.match(/\p{L}+/gu) || []).map((w) => w.toUpperCase());
  if (!words.every((w) => SIZE_WORDS.has(w))) return false;
  return /\d/.test(s) || words.some((w) => SIZE_LETTERS.has(w));
}

// ---------- daily rotation ----------

/** Local day "YYYY-MM-DD" as seen in Istanbul. */
export function dayKeyOf(now = Date.now()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(new Date(now));
}

/** FNV-1a, 32 bit. */
function hashString(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * New records (isNew) first, newest addedAt first; the rest in a shuffle that is fixed for
 * the day (dayKey + salt) and different the next day. Returns a new array.
 */
export function dailyOrder(records, { dayKey, salt = "", now = Date.now() } = {}) {
  const list = Array.isArray(records) ? records : [];
  const fresh = [];
  const rest = [];
  list.forEach((r, i) => (isNew(r, now) ? fresh : rest).push({ r, i }));
  fresh.sort((a, b) => Date.parse(b.r.addedAt) - Date.parse(a.r.addedAt) || a.i - b.i);
  const out = rest.map((x) => x.r);
  const rand = mulberry32(hashString(`${dayKey ?? dayKeyOf(now)}|${salt}`));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return [...fresh.map((x) => x.r), ...out];
}

/** First n of dailyOrder. */
export function dailyPick(records, n, opts) {
  return dailyOrder(records, opts).slice(0, n);
}

// ---------- category interleave ----------

/** Same keys and order as the collector's category list (the site cannot import the collector). */
export const CATEGORY_ORDER = ["patik", "dantel", "paspas", "lif", "yelek", "sapka", "atki", "sal", "cocuk"];

/**
 * Groups by each record's first category key (keys outside `order` follow the known ones, in
 * first-seen order; no category counts as one unknown key), keeps each group's incoming order,
 * then deals round-robin: one from each group in turn until all are placed. Returns a new array.
 */
export function interleaveByCategory(records, order = CATEGORY_ORDER) {
  const list = Array.isArray(records) ? records : [];
  const groups = new Map();
  for (const r of list) {
    const key = (r && Array.isArray(r.categories) && r.categories[0]) || "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const keys = [
    ...order.filter((k) => groups.has(k)),
    ...[...groups.keys()].filter((k) => !order.includes(k)),
  ];
  const out = [];
  for (let round = 0; out.length < list.length; round++) {
    for (const k of keys) {
      const g = groups.get(k);
      if (round < g.length) out.push(g[round]);
    }
  }
  return out;
}

/**
 * dailyOrder per category group (same opts, so the same day gives the same order), then the
 * groups are interleaved. Returns a new array.
 */
export function dailyInterleave(records, opts, order = CATEGORY_ORDER) {
  const list = Array.isArray(records) ? records : [];
  const groups = new Map();
  for (const r of list) {
    const key = (r && Array.isArray(r.categories) && r.categories[0]) || "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const ordered = [...groups.values()].flatMap((g) => dailyOrder(g, opts));
  return interleaveByCategory(ordered, order);
}

// ---------- live category covers ----------

/** Next cover in the loop of n: the last one wraps to the first. */
export function nextCoverIndex(i, n) {
  return (i + 1) % n;
}

// ---------- photo sizes ----------

/**
 * The same Ravelry photo in another size. The store keeps the medium2 url (~640 px); the CDN serves
 * the same file as _small (240 px, ~45 KB) and _medium (500 px, ~160 KB) under the same name.
 * A url that is not a medium2 one comes back unchanged.
 */
export function photoVariant(url, size) {
  if (typeof url !== "string") return url;
  return url.replace(/_medium2(\.[A-Za-z0-9]+)(\?.*)?$/, `_${size}$1$2`);
}

// ---------- seen models ----------

/** Records not opened yet first, then the ones already seen; each half keeps its order. */
export function unseenFirst(records, isSeen) {
  const list = Array.isArray(records) ? records : [];
  const fresh = [];
  const seen = [];
  for (const r of list) (isSeen(r && r.id) ? seen : fresh).push(r);
  return [...fresh, ...seen];
}
