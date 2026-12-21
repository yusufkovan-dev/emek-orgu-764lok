// Nightly runner: Ravelry only (the feed list is empty), budget-safe, then merge and write.
// Credentials come from the environment only and are never logged.

import { pathToFileURL } from "node:url";
import { CATEGORY_KEYS, CATEGORIES } from "./dictionary.js";
import { createRavelryClient } from "./ravelry.js";
import { ravelryToRecord } from "./normalize.js";
import { FEEDS, fetchFeed, feedItemToRecord } from "./feeds.js";
import { loadStore, mergeRecords, writeStore } from "./store.js";

/** Stops all Ravelry work; carries the status text for the summary. */
class StopRavelry extends Error {
  constructor(status) {
    super(`stop ${status}`);
    this.status = status;
  }
}

/**
 * Options beyond the obvious: flushEvery / flushMs write the store midway (every N new records or
 * every flushMs milliseconds of `now()`), so a long run can be pushed before it ends; onFlush({ added,
 * reason }) is awaited after each write (reason "count" | "time" | "end"); signal (an AbortSignal)
 * ends the Ravelry work early, the run then writes what it has and reports stopped=signal.
 */
export async function collect({
  client, fetch, dataDir, today, addedAt = today, log = console.log, seedPages = 1, perCategoryNew = 30, sort = "date",
  flushEvery = 100, flushMs = 300000, now = Date.now, onFlush, signal,
}) {
  const store = await loadStore(dataDir);
  let collected = []; // new records not yet merged into the store
  const seen = new Set(); // ids already fetched this run (kept or not)
  let requests = 0;
  let stopped = null;
  let added = 0;
  let lastFlush = now();

  // Merges what is pending and writes the whole store (atomically, file by file).
  async function flush(reason) {
    added += mergeRecords(store, collected, today).added;
    collected = [];
    await writeStore(dataDir, store, { today });
    lastFlush = now();
    await onFlush?.({ added, reason });
  }

  // Called after each new record: flush on the count or on the clock.
  async function afterRecord() {
    if (collected.length >= flushEvery) await flush("count");
    else if (now() - lastFlush >= flushMs) await flush("time");
  }

  // 1. Feeds: switched off (FEEDS is empty); dormant code, no budget, a failing feed never stops anything.
  for (const feed of FEEDS) {
    const items = await fetchFeed(feed, { fetch });
    for (const item of items) {
      const record = feedItemToRecord(item, feed, today);
      if (record && !store.ids.has(record.id) && !seen.has(record.id)) {
        seen.add(record.id);
        collected.push(record);
        await afterRecord();
      }
    }
  }

  // Any client failure ends Ravelry work; what we have is still written.
  async function call(fn) {
    if (signal?.aborted) throw new StopRavelry("signal");
    requests += 1;
    try {
      return await fn();
    } catch (err) {
      const status = typeof err?.status === "number" ? err.status : "network";
      if (status === 0) requests -= 1; // budget exhausted: no request was made
      throw new StopRavelry(String(status));
    }
  }

  // Handles the hits of one search; returns how many new records it added.
  async function takeHits(hits, key, room) {
    let taken = 0;
    for (const hit of hits) {
      if (taken >= room) break;
      const id = `ravelry:${hit.id}`;
      if (store.ids.has(id) || seen.has(id)) continue;
      seen.add(id);
      const pattern = await call(() => client.getPattern(hit.id));
      const record = ravelryToRecord(pattern, key, addedAt);
      if (record) {
        collected.push(record);
        taken += 1;
        await afterRecord();
      }
    }
    return taken;
  }

  // 2. Ravelry. The Tunisian pass runs first, so a budget stop in the main
  // loop never starves those items.
  try {
    for (const key of CATEGORY_KEYS) {
      const pc = CATEGORIES[key].ravelry.pc;
      if (pc.length === 0) continue;
      const res = await call(() => client.searchPatterns({ pc: pc[0], pa: "tunisian", craft: "crochet", sort, page: 1 }));
      await takeHits(res.patterns, key, perCategoryNew);
    }
    // Main pass, per category.
    for (const key of CATEGORY_KEYS) {
      const spec = CATEGORIES[key].ravelry;
      const filters = spec.pc.length > 0
        ? spec.pc.map((pc) => ({ pc }))
        : [spec.query ? { query: spec.query } : { pa: spec.pa }];
      let got = 0;
      for (const filter of filters) {
        for (const craft of spec.crafts) {
          for (let page = 1; page <= seedPages && got < perCategoryNew; page++) {
            const res = await call(() => client.searchPatterns({ ...filter, craft, sort, pageSize: 50, page }));
            got += await takeHits(res.patterns, key, perCategoryNew - got);
            if (res.paginator?.last_page !== undefined && page >= res.paginator.last_page) break;
          }
        }
      }
    }
  } catch (err) {
    if (!(err instanceof StopRavelry)) throw err;
    stopped = err.status;
  }

  // 4. Merge and write what is left.
  await flush("end");
  log(`added=${added} requests=${requests} stopped=${stopped ?? "none"}`);
  return { added, requests, stopped };
}

const DEFAULT_PER_CATEGORY = 30;

/** CLI flags win over env; env wins over defaults. Pure: nothing is read from process. */
// a valid ISO date-time, else undefined (an empty workflow input arrives as "")
const isoOrUndefined = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined);

export function parseArgs(argv, env = {}) {
  const posInt = (v) => {
    const n = Number.parseInt(v ?? "", 10);
    return n > 0 ? n : null;
  };
  const out = {
    seed: 1,
    data: "site/data",
    perCategory: posInt(env.RAVELRY_PER_CATEGORY) ?? DEFAULT_PER_CATEGORY,
    sort: env.RAVELRY_SORT || "recently-popular",
    addedAt: isoOrUndefined(env.RAVELRY_ADDED_AT),
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--seed") out.seed = Math.max(1, Number.parseInt(argv[++i], 10) || 1);
    else if (argv[i] === "--data") out.data = argv[++i];
    else if (argv[i] === "--per-category") out.perCategory = posInt(argv[++i]) ?? DEFAULT_PER_CATEGORY;
    else if (argv[i] === "--sort") out.sort = argv[++i] || out.sort;
  }
  return out;
}

async function main() {
  const { RAVELRY_USER: user, RAVELRY_PASS: pass, RAVELRY_BUDGET } = process.env;
  if (!user || !pass) {
    console.log("Ravelry anahtarı yok (RAVELRY_USER / RAVELRY_PASS).");
    process.exit(2);
  }
  const args = parseArgs(process.argv.slice(2), process.env);
  const budget = Number.parseInt(RAVELRY_BUDGET ?? "", 10);
  const client = createRavelryClient({ user, pass, ...(budget > 0 ? { budget } : {}) });
  console.log(`budget=${budget > 0 ? budget : "default"} seed=${args.seed} perCategory=${args.perCategory} sort=${args.sort}`);
  // SIGINT / SIGTERM: finish the request in flight, write what is collected, print the summary, exit 0.
  const abort = new AbortController();
  for (const name of ["SIGINT", "SIGTERM"]) process.once(name, () => abort.abort());
  await collect({
    client, fetch: globalThis.fetch, dataDir: args.data,
    today: new Date().toISOString(), seedPages: args.seed,
    perCategoryNew: args.perCategory, sort: args.sort, signal: abort.signal,
    ...(args.addedAt ? { addedAt: args.addedAt } : {}),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`Hata: ${err?.name ?? "Error"}`);
    process.exit(1);
  });
}
