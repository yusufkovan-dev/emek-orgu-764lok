// JSON store: one file per category, new.json and index.json.
// Nightly runs only add: load -> merge -> write keeps every old record. The one removal path is
// replaceRecords, used by the refilter tool.

import fs from "node:fs/promises";
import path from "node:path";
import { CATEGORY_KEYS, CATEGORIES } from "./dictionary.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const RECORD_KEYS = [
  "id", "source", "categories", "tunisian", "craft", "title", "labels",
  "colors", "photos", "sourceUrl", "addedAt",
];
const LABEL_KEYS = ["teknik", "ipKalinligi", "tigSis", "ipAdi", "iplik", "beden", "zorluk", "ozellikler"];
const PHOTO_KEYS = ["url", "w", "h"];

/** Copy of obj with the listed keys first (in that order), unknown keys after. */
function ordered(obj, keys) {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return obj;
  const out = {};
  for (const k of keys) if (Object.hasOwn(obj, k) && obj[k] !== undefined) out[k] = obj[k];
  for (const k of Object.keys(obj)) if (!Object.hasOwn(out, k) && obj[k] !== undefined) out[k] = obj[k];
  return out;
}

function canonicalRecord(record) {
  const out = ordered(record, RECORD_KEYS);
  if (out.labels) out.labels = ordered(out.labels, LABEL_KEYS);
  if (Array.isArray(out.photos)) out.photos = out.photos.map((p) => ordered(p, PHOTO_KEYS));
  return out;
}

const serialise = (value) => JSON.stringify(value, null, 1) + "\n";

const time = (record) => {
  const t = Date.parse(record.addedAt);
  return Number.isNaN(t) ? 0 : t;
};

/** Stable sort, newest addedAt first. */
const newestFirst = (list) => [...list].sort((a, b) => time(b) - time(a));

export async function loadStore(dir) {
  const byCategory = new Map();
  const ids = new Set();
  for (const key of CATEGORY_KEYS) {
    let records = [];
    try {
      records = JSON.parse(await fs.readFile(path.join(dir, `${key}.json`), "utf8"));
    } catch (err) {
      if (err?.code !== "ENOENT") throw err;
    }
    if (!Array.isArray(records)) throw new Error(`${key}.json is not an array`);
    byCategory.set(key, records);
    for (const r of records) ids.add(r.id);
  }
  return { byCategory, ids };
}

export function mergeRecords(store, records, today) {
  void today;
  const incoming = new Map(); // key -> new records, in input order
  let added = 0;
  for (const record of records) {
    if (store.ids.has(record.id)) continue;
    const keys = (record.categories ?? []).filter((k) => CATEGORY_KEYS.includes(k));
    if (keys.length === 0) continue;
    store.ids.add(record.id);
    added++;
    for (const key of new Set(keys)) {
      if (!incoming.has(key)) incoming.set(key, []);
      incoming.get(key).push(record);
    }
  }
  for (const [key, fresh] of incoming) {
    store.byCategory.set(key, newestFirst([...fresh, ...(store.byCategory.get(key) ?? [])]));
  }
  return { added };
}

/**
 * new.json list: every category with recent records is represented. Each record counts for its
 * first known category; cap per category = floor(max / categories with recent records), newest
 * first; leftover slots are filled newest-first from what was not taken. Result newest first.
 */
function pickFresh(recent, max) {
  if (!(max > 0)) return [];
  const groups = new Map();
  for (const r of newestFirst(recent)) {
    const key = (r.categories ?? []).find((k) => CATEGORY_KEYS.includes(k)) ?? "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const cap = Math.max(1, Math.floor(max / groups.size));
  const taken = new Set();
  const leftovers = [];
  for (const list of groups.values()) {
    list.forEach((r, i) => (i < cap && taken.size < max ? taken.add(r) : leftovers.push(r)));
  }
  for (const r of newestFirst(leftovers)) {
    if (taken.size >= max) break;
    taken.add(r);
  }
  return newestFirst([...taken]);
}

// ---------- daily rotating covers ----------
// Copies of site/js/format.js hashString + mulberry32 (the site cannot be imported from here).

const COVER_DAYS = 7;

/** Istanbul calendar day "YYYY-MM-DD" of an ISO date-time. */
const istanbulDayKey = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(new Date(ms));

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

function shuffled(list, rand) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * covers[d % 7] is the cover for Istanbul day number d, for the 7 days starting at `now`. Picks
 * first photos of distinct records (records with 2+ photos first), seeded by the day and category,
 * so a rerun the same day gives the same list. Fewer than 7 pictures repeat in turn; neighbours
 * differ whenever there are 2+ pictures. No pictures -> [].
 */
function buildCovers(list, key, now) {
  const dayKey = istanbulDayKey(now);
  const rand = mulberry32(hashString(`${dayKey}|${key}`));
  const withPhoto = list.filter((r) => typeof r.photos?.[0]?.url === "string" && r.photos[0].url);
  const multi = withPhoto.filter((r) => r.photos.length >= 2);
  const single = withPhoto.filter((r) => r.photos.length < 2);
  const pool = [];
  const used = new Set();
  for (const r of [...shuffled(multi, rand), ...shuffled(single, rand)]) {
    const url = r.photos[0].url;
    if (!used.has(url)) {
      used.add(url);
      pool.push(url);
    }
  }
  if (pool.length === 0) return [];
  const picks = Array.from({ length: COVER_DAYS }, (_, i) => pool[i % pool.length]);
  // the week wraps (covers[6] is followed by covers[0] a week later): keep that pair different too
  if (pool.length >= 3 && picks[COVER_DAYS - 1] === picks[0]) {
    picks[COVER_DAYS - 1] = pool.find((u) => u !== picks[0] && u !== picks[COVER_DAYS - 2]);
  }
  const start = Math.floor(Date.parse(`${dayKey}T00:00:00Z`) / DAY_MS);
  const covers = new Array(COVER_DAYS);
  picks.forEach((url, i) => (covers[(start + i) % COVER_DAYS] = url));
  return covers;
}

export async function writeStore(dir, store, { today, newDays = 7, newMax = 60 } = {}) {
  const now = Date.parse(today);
  if (Number.isNaN(now)) throw new Error("writeStore needs today as an ISO date-time");
  await fs.mkdir(dir, { recursive: true });

  const categories = [];
  const seen = new Set();
  const recent = [];
  const cutoff = now - newDays * DAY_MS;
  for (const key of CATEGORY_KEYS) {
    const list = store.byCategory.get(key) ?? [];
    await fs.writeFile(path.join(dir, `${key}.json`), serialise(list.map(canonicalRecord)));
    const covers = buildCovers(list, key, now);
    const cover = covers.length ? covers[Math.floor(Date.parse(`${istanbulDayKey(now)}T00:00:00Z`) / DAY_MS) % COVER_DAYS] : null;
    categories.push({ key, name: CATEGORIES[key].name, count: list.length, cover, covers });
    for (const r of list) {
      if (time(r) >= cutoff && !seen.has(r.id)) {
        seen.add(r.id);
        recent.push(r);
      }
    }
  }
  const fresh = pickFresh(recent, newMax);
  await fs.writeFile(path.join(dir, "new.json"), serialise(fresh.map(canonicalRecord)));
  const index = { updatedAt: new Date(now).toISOString(), categories, newCount: fresh.length };
  await fs.writeFile(path.join(dir, "index.json"), serialise(index));
}

/**
 * Rebuilds the store from exactly this list (used by the refilter tool, the one place
 * records are removed). Same rules as mergeRecords: unknown categories are skipped,
 * a repeated id is ignored, every list is newest first.
 */
export function replaceRecords(store, records, today) {
  store.byCategory = new Map(CATEGORY_KEYS.map((key) => [key, []]));
  store.ids = new Set();
  return mergeRecords(store, records, today);
}
