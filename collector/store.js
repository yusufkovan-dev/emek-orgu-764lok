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
    categories.push({ key, name: CATEGORIES[key].name, count: list.length, cover: list[0]?.photos?.[0]?.url ?? null });
    for (const r of list) {
      if (time(r) >= cutoff && !seen.has(r.id)) {
        seen.add(r.id);
        recent.push(r);
      }
    }
  }
  const fresh = newestFirst(recent).slice(0, newMax);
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
