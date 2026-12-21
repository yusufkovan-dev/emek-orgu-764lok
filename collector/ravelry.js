// Read-only Ravelry client: Basic Auth, <=1 request/second, per-run budget, no retries.

const BASE_URL = 'https://api.ravelry.com';

export class RavelryError extends Error {
  constructor(status, message) {
    super(message ?? `Ravelry HTTP ${status}`);
    this.name = 'RavelryError';
    this.status = status;
  }
}

export function createRavelryClient({
  user,
  pass,
  fetch = globalThis.fetch,
  budget = 300,
  minIntervalMs = 1000,
  now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
} = {}) {
  const authorization = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
  let left = budget;
  let lastAt = null;

  async function get(path, params) {
    if (left <= 0) throw new RavelryError(0, 'budget exhausted');
    if (lastAt !== null) {
      const wait = minIntervalMs - (now() - lastAt);
      if (wait > 0) await sleep(wait);
    }
    left -= 1;
    lastAt = now();

    const url = new URL(path, BASE_URL);
    for (const [k, v] of Object.entries(params ?? {})) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
    const res = await fetch(url.toString(), {
      headers: { Authorization: authorization, 'User-Agent': 'EmekOrgu/1.0' },
    });
    if (!res.ok) throw new RavelryError(res.status);
    return res.json();
  }

  return {
    async searchPatterns({
      pc, craft, pa, query, page = 1, pageSize = 50, sort = 'date', photo = true,
    } = {}) {
      const body = await get('/patterns/search.json', {
        pc, craft, pa, query,
        photo: photo ? 'yes' : undefined,
        sort, page, page_size: pageSize,
      });
      return { patterns: body.patterns ?? [], paginator: body.paginator ?? {} };
    },
    async getPattern(id) {
      const body = await get(`/patterns/${encodeURIComponent(id)}.json`);
      return body.pattern;
    },
    remaining: () => left,
  };
}
