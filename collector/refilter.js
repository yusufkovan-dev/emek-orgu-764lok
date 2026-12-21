// One-off purge: keep only Ravelry records that still pass the quality gates.
// Usage: node collector/refilter.js [--data site/data]
// Needs RAVELRY_USER / RAVELRY_PASS (never logged); RAVELRY_BUDGET caps requests (default 300).

import { pathToFileURL } from "node:url";
import { createRavelryClient } from "./ravelry.js";
import { ravelryToRecord } from "./normalize.js";
import { loadStore, replaceRecords, writeStore } from "./store.js";

export async function refilter({ client, dataDir, today, log = console.log }) {
  const store = await loadStore(dataDir);

  // One entry per id (a record sits in every file of its categories), in store order.
  const unique = new Map();
  for (const list of store.byCategory.values()) {
    for (const r of list) if (!unique.has(r.id)) unique.set(r.id, r);
  }

  const kept = [];
  let dropped = 0;
  let requests = 0;
  let stopped = null;

  for (const record of unique.values()) {
    if (stopped !== null) { kept.push(record); continue; } // not checked: unchanged
    if (record.source !== "ravelry") { dropped += 1; continue; }
    requests += 1;
    let pattern;
    try {
      pattern = await client.getPattern(String(record.id).replace(/^ravelry:/, ""));
    } catch (err) {
      const status = typeof err?.status === "number" ? err.status : "network";
      if (status === 0) { requests -= 1; stopped = "budget"; } else stopped = String(status);
      kept.push(record);
      continue;
    }
    const fresh = pattern ? ravelryToRecord(pattern, record.categories?.[0], record.addedAt) : null;
    if (fresh) kept.push({ ...fresh, categories: record.categories, addedAt: record.addedAt });
    else dropped += 1;
  }

  replaceRecords(store, kept, today);
  await writeStore(dataDir, store, { today });
  log(`kept=${kept.length} dropped=${dropped} requests=${requests} stopped=${stopped ?? "none"}`);
  return { kept: kept.length, dropped, requests, stopped };
}

async function main() {
  const { RAVELRY_USER: user, RAVELRY_PASS: pass, RAVELRY_BUDGET } = process.env;
  if (!user || !pass) {
    console.log("Ravelry anahtarı yok (RAVELRY_USER / RAVELRY_PASS).");
    process.exit(2);
  }
  const argv = process.argv.slice(2);
  const at = argv.indexOf("--data");
  const dataDir = at >= 0 && argv[at + 1] ? argv[at + 1] : "site/data";
  const budget = Number.parseInt(RAVELRY_BUDGET ?? "", 10);
  const client = createRavelryClient({ user, pass, budget: budget > 0 ? budget : 300 });
  await refilter({ client, dataDir, today: new Date().toISOString() });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`Hata: ${err?.name ?? "Error"}`);
    process.exit(1);
  });
}
