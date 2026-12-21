import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FEEDS, parseFeed, cleanTitle, feedItemToRecord, fetchFeed } from "../feeds.js";

const fx = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

// The Turkish feeds are switched off (Ravelry is the only source); the parser stays as dormant code.
const MIMUU = { source: "mimuu", url: "https://mimuu.com/feed/", requireCategory: "Örgü Modelleri" };
const TGRT = { source: "tgrt", url: "https://www.tgrthaber.com/rss/orgu" };

test("FEEDS is empty: Ravelry is the only source", () => {
  assert.deepEqual(FEEDS, []);
});

test("parseFeed reads mimuu (RSS 2.0, CDATA categories)", () => {
  const items = parseFeed(fx("mimuu.xml"));
  assert.ok(items.length >= 1);
  const knit = items.find((i) => i.categories.includes("Örgü Modelleri"));
  assert.ok(knit, "an item in category Örgü Modelleri");
  assert.ok(knit.title && knit.link.startsWith("http") && knit.id);
  // the mimuu feed carries no image: the item exists but yields no record
  assert.equal(feedItemToRecord(knit, MIMUU, "2026-12-22"), null);
});

test("parseFeed reads Atom (edantel fixture, not a live feed): categories and an image", () => {
  const items = parseFeed(fx("edantel.xml"));
  assert.ok(items.length >= 1);
  assert.ok(items.some((i) => i.categories.length > 0));
  assert.ok(items.some((i) => i.image && i.image.startsWith("http")));
  assert.ok(items.every((i) => i.link.startsWith("http")));
});

test("parseFeed Atom fixture: image is the full content img, not the s72 thumbnail crop", () => {
  const items = parseFeed(fx("edantel.xml")).filter((i) => i.image);
  assert.ok(items.length >= 1);
  for (const i of items) {
    assert.ok(i.image.startsWith("http"), i.image);
    assert.ok(!i.image.includes("/s72-"), i.image);
  }
});

test("parseFeed reads tgrt: image from media:content", () => {
  const items = parseFeed(fx("tgrt.xml"));
  assert.ok(items.length >= 1);
  for (const i of items) assert.match(i.image, /^https:\/\/i\.tgrthaber\.com\/images\//);
});

test("parseFeed: image fallbacks, entities, CDATA", () => {
  const xml = `<rss><channel><item>
    <title>A &amp; B &#8217;s &#x41; &quot;q&quot; &apos;a&apos; &#39;b&#39; &lt;x&gt;</title>
    <link>https://x/1</link><guid>g1</guid>
    <category><![CDATA[Örgü]]></category><category>Şal</category>
    <description><![CDATA[<p><img alt="a" src="https://x/d.jpg?a=1&amp;b=2"></p>]]></description>
  </item><item>
    <title>T2</title><link>https://x/2</link><guid>g2</guid>
    <enclosure url="https://x/e.png" type="image/png"/>
    <media:thumbnail url="https://x/t.jpg"/>
  </item><item>
    <title>T3</title><link>https://x/3</link><guid>g3</guid>
    <enclosure url="https://x/a.mp3" type="audio/mpeg"/>
    <content:encoded><![CDATA[<img src='https://x/c.jpg'>]]></content:encoded>
  </item><item>
    <title>T4</title><link>https://x/4</link><guid>g4</guid>
    <media:thumbnail url="https://x/t4.jpg"/>
    <description>&lt;img src="https://x/d4.jpg"&gt;</description>
    <media:content url="https://x/m4.jpg"/>
  </item></channel></rss>`;
  const [a, b, c, d] = parseFeed(xml);
  assert.equal(a.title, `A & B \u2019s A "q" 'a' 'b' <x>`);
  assert.equal(a.id, "g1");
  assert.deepEqual(a.categories, ["Örgü", "Şal"]);
  assert.equal(a.image, "https://x/d.jpg?a=1&b=2");
  assert.equal(b.image, "https://x/t.jpg");
  assert.equal(c.image, "https://x/c.jpg");
  // order: media:content, then <img> in content, then thumbnail, then enclosure
  assert.equal(d.image, "https://x/m4.jpg");
  const [e] = parseFeed(`<rss><channel><item><title>T5</title><link>https://x/5</link><guid>g5</guid>
    <media:thumbnail url="https://x/t5.jpg"/><enclosure url="https://x/e5.png" type="image/png"/>
    <description>&lt;img src="https://x/d5.jpg"&gt;</description></item></channel></rss>`);
  assert.equal(e.image, "https://x/d5.jpg");
});

test("cleanTitle removes filler words and years", () => {
  assert.equal(cleanTitle("Keçe ipten yapılan en iyi örgü yolluk modelleri 2026"), "Keçe ipten yapılan en iyi örgü yolluk");
  assert.equal(cleanTitle("Kare Motifli Şal Nasıl Örülür?"), "Kare Motifli Şal");
  assert.equal(cleanTitle("PATİK NASIL YAPILIR"), "PATİK");
  assert.equal(cleanTitle("Modeller ve Tarifiyle"), "Modeller ve Tarifiyle");
  assert.equal(cleanTitle("Boyunluk modelleri! Hazır"), "Boyunluk! Hazır");
});

const item = { id: "1", title: "Tunus işi bebek patiği yapımı", link: "https://x/p", categories: [], image: "https://x/y.jpg" };

test("feedItemToRecord builds a record", () => {
  const r = feedItemToRecord(item, TGRT, "2026-12-21");
  assert.equal(r.id, "tgrt:1");
  assert.equal(r.source, "tgrt");
  assert.deepEqual(r.categories, ["patik"]);
  assert.equal(r.tunisian, true);
  assert.equal(r.craft, "tunus");
  assert.equal(r.title, "Tunus işi bebek patiği");
  assert.deepEqual(r.photos, [{ url: "https://x/y.jpg" }]);
  assert.equal(r.sourceUrl, "https://x/p");
  assert.equal(r.addedAt, "2026-12-21");
  assert.deepEqual(r.colors, []);
  assert.deepEqual(r.labels.ozellikler, []);
});

test("feedItemToRecord: craft and colours", () => {
  const r = feedItemToRecord({ ...item, title: "Mavi Kırmızı tığ işi şal" }, TGRT, "d");
  assert.equal(r.craft, "tig");
  assert.equal(r.tunisian, false);
  assert.deepEqual(r.colors, ["Mavi", "Kırmızı"]);
  assert.equal(feedItemToRecord({ ...item, title: "Şiş ile yelek" }, TGRT, "d").craft, "sis");
  const u = feedItemToRecord({ ...item, title: "Örgü yelek" }, TGRT, "d");
  assert.equal(u.craft, "bilinmiyor");
  assert.ok(!("teknik" in u.labels));
});

test("feedItemToRecord skips items without image, category or required category", () => {
  assert.equal(feedItemToRecord({ ...item, image: undefined }, TGRT, "d"), null);
  assert.equal(feedItemToRecord({ ...item, title: "Makyaj önerileri" }, TGRT, "d"), null);
  assert.equal(feedItemToRecord({ ...item, categories: ["Güzellik"] }, MIMUU, "d"), null);
  assert.ok(feedItemToRecord({ ...item, categories: ["Örgü Modelleri"] }, MIMUU, "d"));
});

test("fetchFeed: non-2xx or network error gives [] and one warning", async () => {
  const warns = [];
  const orig = console.warn;
  console.warn = (m) => warns.push(m);
  try {
    assert.deepEqual(await fetchFeed(MIMUU, { fetch: async () => new Response("", { status: 403 }) }), []);
    assert.deepEqual(await fetchFeed(MIMUU, { fetch: async () => { throw new Error("down"); } }), []);
  } finally {
    console.warn = orig;
  }
  assert.equal(warns.length, 2);
});

test("fetchFeed: parses a 200 response and sends the User-Agent", async () => {
  let seen;
  const out = await fetchFeed(TGRT, {
    fetch: async (url, opts) => { seen = { url, opts }; return new Response(fx("tgrt.xml"), { status: 200 }); },
  });
  assert.equal(seen.url, TGRT.url);
  assert.equal(seen.opts.headers["User-Agent"], "EmekOrgu/1.0");
  assert.ok(out.length >= 1);
});
