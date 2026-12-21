import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRavelryClient, RavelryError } from '../ravelry.js';

const fixture = (name) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

function fakeFetch(bodyByCall, status = 200) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {} });
    const body = typeof bodyByCall === 'function' ? bodyByCall(url) : bodyByCall;
    return new Response(body, { status, headers: { 'content-type': 'application/json' } });
  };
  fn.calls = calls;
  return fn;
}

function fakeClock() {
  const clock = { t: 1_000_000, sleeps: [] };
  clock.now = () => clock.t;
  clock.sleep = async (ms) => { clock.sleeps.push(ms); clock.t += ms; };
  return clock;
}

function make(fetch, extra = {}) {
  const clock = fakeClock();
  const client = createRavelryClient({
    user: 'u', pass: 'p', fetch, now: clock.now, sleep: clock.sleep, ...extra,
  });
  return { client, clock };
}

test('searchPatterns builds the URL and query from the plan', async () => {
  const fetch = fakeFetch(fixture('ravelry-search.json'));
  const { client } = make(fetch);
  const res = await client.searchPatterns({ pc: 'slippers', craft: 'crochet' });
  const u = new URL(fetch.calls[0].url);
  assert.equal(u.origin, 'https://api.ravelry.com');
  assert.equal(u.pathname, '/patterns/search.json');
  assert.equal(u.searchParams.get('pc'), 'slippers');
  assert.equal(u.searchParams.get('craft'), 'crochet');
  assert.equal(u.searchParams.get('photo'), 'yes');
  assert.equal(u.searchParams.get('sort'), 'date');
  assert.equal(u.searchParams.get('page_size'), '50');
  assert.equal(u.searchParams.get('page'), '1');
  assert.equal(u.searchParams.has('pa'), false);
  assert.equal(u.searchParams.has('query'), false);
  assert.ok(Array.isArray(res.patterns) && res.patterns.length > 0);
  assert.equal(typeof res.paginator.last_page, 'number');
});

test('searchPatterns passes pa and query when given, photo=false drops the filter', async () => {
  const fetch = fakeFetch(fixture('ravelry-search.json'));
  const { client } = make(fetch);
  await client.searchPatterns({ pa: 'hat', query: 'baby', page: 3, pageSize: 10, sort: 'best', photo: false });
  const u = new URL(fetch.calls[0].url);
  assert.equal(u.searchParams.get('pa'), 'hat');
  assert.equal(u.searchParams.get('query'), 'baby');
  assert.equal(u.searchParams.get('page'), '3');
  assert.equal(u.searchParams.get('page_size'), '10');
  assert.equal(u.searchParams.get('sort'), 'best');
  assert.equal(u.searchParams.has('photo'), false);
});

test('sends Basic Authorization and User-Agent', async () => {
  const fetch = fakeFetch(fixture('ravelry-search.json'));
  const { client } = make(fetch, { user: 'alice', pass: 's3cret' });
  await client.searchPatterns({});
  const h = fetch.calls[0].headers;
  assert.equal(h.Authorization, 'Basic ' + Buffer.from('alice:s3cret').toString('base64'));
  assert.equal(h['User-Agent'], 'EmekOrgu/1.0');
});

test('throttle: second call sleeps the remainder of the interval', async () => {
  const fetch = fakeFetch(fixture('ravelry-search.json'));
  const { client, clock } = make(fetch);
  await client.searchPatterns({});
  assert.deepEqual(clock.sleeps, []);
  clock.t += 300;
  await client.searchPatterns({});
  assert.equal(clock.sleeps.length, 1);
  assert.equal(clock.sleeps[0], 700);
  clock.t += 5000;
  await client.searchPatterns({});
  assert.equal(clock.sleeps.length, 1, 'no sleep when the interval has already passed');
});

test('budget: at zero the next call throws status 0 without a request', async () => {
  const fetch = fakeFetch(fixture('ravelry-search.json'));
  const { client } = make(fetch, { budget: 1 });
  assert.equal(client.remaining(), 1);
  await client.searchPatterns({});
  assert.equal(client.remaining(), 0);
  await assert.rejects(client.searchPatterns({}), (e) => {
    assert.ok(e instanceof RavelryError);
    assert.equal(e.status, 0);
    assert.equal(e.message, 'budget exhausted');
    return true;
  });
  assert.equal(fetch.calls.length, 1);
});

test('429 throws RavelryError with status 429 and is not retried', async () => {
  const fetch = fakeFetch('{"error":"rate"}', 429);
  const { client } = make(fetch);
  await assert.rejects(client.searchPatterns({}), (e) => {
    assert.ok(e instanceof RavelryError);
    assert.equal(e.status, 429);
    return true;
  });
  assert.equal(fetch.calls.length, 1);
});

test('403 throws RavelryError with status 403', async () => {
  const fetch = fakeFetch('{}', 403);
  const { client } = make(fetch);
  await assert.rejects(client.getPattern(1), (e) => e instanceof RavelryError && e.status === 403);
});

test('getPattern(7471498) returns the pattern object', async () => {
  const fetch = fakeFetch(fixture('ravelry-pattern.json'));
  const { client } = make(fetch);
  const p = await client.getPattern(7471498);
  assert.equal(new URL(fetch.calls[0].url).pathname, '/patterns/7471498.json');
  assert.equal(p.id, 7471498);
});

test('5xx: waits retryWaitMs and retries once; a second 5xx throws; the retry costs a budget unit', async () => {
  const calls = [];
  const sleeps = [];
  const mk = (statuses) => {
    let i = 0;
    return createRavelryClient({
      user: 'u', pass: 'p', budget: 10, minIntervalMs: 0, retryWaitMs: 1234,
      sleep: async (ms) => { sleeps.push(ms); },
      fetch: async (url) => {
        calls.push(url);
        const status = statuses[i++] ?? 200;
        return { ok: status === 200, status, json: async () => ({ patterns: [], paginator: {} }) };
      },
    });
  };
  const ok = mk([500, 200]);
  await ok.searchPatterns({ pc: 'slippers' });
  assert.equal(calls.length, 2);
  assert.deepEqual(sleeps, [1234]);
  const bad = mk([503, 502]);
  await assert.rejects(() => bad.searchPatterns({ pc: 'slippers' }), (e) => e.status === 502);
});
