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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Writes a file so a reader (or a crash) never sees a half-written one: the content goes to a temp
 * file in the same directory, which is then renamed over the target. A temp file never stays behind.
 * On Windows a rename can fail briefly while a reader holds the target open, so it is retried.
 */
async function writeFileAtomic(file, content) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await fs.writeFile(tmp, content);
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(tmp, file);
        return;
      } catch (err) {
        if (attempt >= 5 || !["EPERM", "EBUSY", "EACCES"].includes(err?.code)) throw err;
        await sleep(50 * (attempt + 1));
      }
    }
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

const time = (record) => {
  const t = Date.parse(record.addedAt);
  return Number.isNaN(t) ? 0 : t;
};

/** Stable sort, newest addedAt first. */
// equal times (a whole seed shares one) fall back to an id hash: a stable mix instead of one query's batch in a row
const idHash = (r) => { let h = 2166136261; for (const c of String(r.id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const newestFirst = (list) => [...list].sort((a, b) => time(b) - time(a) || idHash(a) - idHash(b));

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

// ---------- live covers ----------
// Copies of site/js/format.js hashString + mulberry32 (the site cannot be imported from here).

const COVER_COUNT = 6;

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
 * Up to n distinct cover urls (first photos of distinct records) for a category tile that cycles
 * through them. Records with 2+ photos come first; the order is a seeded shuffle of dayKey and
 * salt (the category key), so a rerun on the same day gives the same list. No pictures -> [].
 */
export function coverPlan(records, dayKey, n = COVER_COUNT, salt = "") {
  const rand = mulberry32(hashString(`${dayKey}|${salt}`));
  const withPhoto = (records ?? []).filter((r) => typeof r?.photos?.[0]?.url === "string" && r.photos[0].url);
  const multi = withPhoto.filter((r) => r.photos.length >= 2);
  const single = withPhoto.filter((r) => r.photos.length < 2);
  const urls = [];
  const used = new Set();
  for (const r of [...shuffled(multi, rand), ...shuffled(single, rand)]) {
    const url = r.photos[0].url;
    if (!used.has(url)) {
      used.add(url);
      urls.push(url);
      if (urls.length >= n) break;
    }
  }
  return urls;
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
    await writeFileAtomic(path.join(dir, `${key}.json`), serialise(list.map(canonicalRecord)));
    const covers = coverPlan(list, istanbulDayKey(now), COVER_COUNT, key);
    const cover = covers[0] ?? null;
    categories.push({ key, name: CATEGORIES[key].name, count: list.length, cover, covers });
    for (const r of list) {
      if (time(r) >= cutoff && !seen.has(r.id)) {
        seen.add(r.id);
        recent.push(r);
      }
    }
  }
  const fresh = pickFresh(recent, newMax);
  await writeFileAtomic(path.join(dir, "new.json"), serialise(fresh.map(canonicalRecord)));
  const index = { updatedAt: new Date(now).toISOString(), categories, newCount: fresh.length };
  await writeFileAtomic(path.join(dir, "index.json"), serialise(index));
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
