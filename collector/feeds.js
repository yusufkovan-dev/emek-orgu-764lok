import { categoriesFromTitle, craftLabel } from "./dictionary.js";

export const FEEDS = [
  { source: "mimuu", url: "https://mimuu.com/feed/", requireCategory: "Örgü Modelleri" },
  { source: "edantel", url: "https://e-dantel.blogspot.com/feeds/posts/default?max-results=50" },
  { source: "tgrt", url: "https://www.tgrthaber.com/rss/orgu" },
];

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(code); } catch { return m; }
    }
    return ENTITIES[e];
  });
}

// Text of an element body: CDATA sections are literal, the rest has entities decoded.
function text(raw) {
  return raw
    .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
    .map((part, i) => (i % 2 ? part.slice(9, -3) : decode(part)))
    .join("")
    .trim();
}

function attr(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? decode(m[1] ?? m[2]) : undefined;
}

// All occurrences of <name ...>body</name> or <name .../>; returns {tag, body|undefined}.
function elements(block, name) {
  const re = new RegExp(`<${name}(?=[\\s/>])([^>]*?)(/?)>(?:([\\s\\S]*?)</${name}>)?`, "g");
  const out = [];
  let m;
  while ((m = re.exec(block))) {
    if (m[2]) { out.push({ tag: m[1], body: undefined }); re.lastIndex = m.index + m[0].length; continue; }
    out.push({ tag: m[1], body: m[3] });
  }
  return out;
}

function firstText(block, name) {
  const el = elements(block, name).find((e) => e.body !== undefined);
  return el ? text(el.body) : undefined;
}

function findLink(block) {
  for (const { tag, body } of elements(block, "link")) {
    const href = attr(tag, "href");
    if (href) {
      const rel = attr(tag, "rel");
      if (!rel || rel === "alternate") return href;
    } else if (body !== undefined) {
      return text(body);
    }
  }
  return "";
}

function imgFromHtml(html) {
  const m = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(html);
  return m ? decode(m[1] ?? m[2]) : undefined;
}

// Order: media:content, first <img> in the item's HTML, media:thumbnail, image enclosure.
function findImage(block) {
  for (const { tag } of elements(block, "media:content")) {
    const url = attr(tag, "url");
    if (url) return url;
  }
  for (const name of ["content:encoded", "content", "description"]) {
    for (const { body } of elements(block, name)) {
      if (body === undefined) continue;
      const url = imgFromHtml(text(body));
      if (url) return url;
    }
  }
  for (const { tag } of elements(block, "media:thumbnail")) {
    const url = attr(tag, "url");
    if (url) return url;
  }
  for (const { tag } of elements(block, "enclosure")) {
    const url = attr(tag, "url");
    if (url && /^image\//i.test(attr(tag, "type") ?? "")) return url;
  }
  return undefined;
}

export function parseFeed(xml) {
  const items = [];
  const re = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/g;
  let m;
  while ((m = re.exec(xml))) {
    const block = m[2];
    const link = findLink(block);
    const categories = elements(block, "category")
      .map(({ tag, body }) => attr(tag, "term") ?? (body !== undefined ? text(body) : ""))
      .filter(Boolean);
    const item = {
      id: firstText(block, "guid") ?? firstText(block, "id") ?? link,
      title: firstText(block, "title") ?? "",
      link,
      categories,
    };
    const published = firstText(block, "pubDate") ?? firstText(block, "published") ?? firstText(block, "updated");
    if (published) item.published = published;
    const image = findImage(block);
    if (image) item.image = image;
    items.push(item);
  }
  return items;
}

const FILLER = "nasıl\\s+yapılır|nasıl\\s+örülür|yapımı|yapılışı|anlatımlı|modelleri|modeli|tarifi";
const WORD_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${FILLER})(?![\\p{L}\\p{N}])|(?<!\\d)(?:19|20)\\d{2}(?!\\d)`, "giu");

export function cleanTitle(t) {
  // match on the Turkish-lowercased text (same length), cut from the original
  const lower = t.toLocaleLowerCase("tr");
  const src = lower.length === t.length ? lower : t;
  let out = "";
  let last = 0;
  for (const m of src.matchAll(WORD_RE)) {
    out += t.slice(last, m.index) + " ";
    last = m.index + m[0].length;
  }
  out += t.slice(last);
  return out.replace(/\s+/g, " ").replace(/ ([!?.,;:])/g, "$1").replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "");
}

const COLORS = ["kırmızı", "mavi", "yeşil", "sarı", "mor", "pembe", "siyah", "beyaz", "gri", "kahverengi", "bej", "krem", "lacivert", "turuncu", "bordo"];

function capitalise(w) {
  return w.charAt(0).toLocaleUpperCase("tr") + w.slice(1);
}

export function feedItemToRecord(item, feed, addedAt) {
  if (!item.image) return null;
  const categories = categoriesFromTitle(`${item.title} ${item.categories.join(" ")}`);
  if (categories.length === 0) return null;
  if (feed.requireCategory && !item.categories.includes(feed.requireCategory)) return null;
  const lower = item.title.toLocaleLowerCase("tr");
  const tunisian = /tunus/.test(lower);
  const craft = tunisian ? "tunus" : /tığ|tig işi/.test(lower) ? "tig" : /şiş/.test(lower) ? "sis" : "bilinmiyor";
  const { teknik } = craftLabel(craft === "tig" ? "Crochet" : craft === "sis" ? "Knitting" : undefined, tunisian);
  const labels = { ozellikler: [] };
  if (teknik) labels.teknik = teknik;
  const words = lower.split(/[^\p{L}\p{N}]+/u);
  const colors = [...new Set(words.filter((w) => COLORS.includes(w)))].map(capitalise);
  return {
    id: `${feed.source}:${item.id}`,
    source: feed.source,
    categories,
    tunisian,
    craft,
    title: cleanTitle(item.title),
    labels,
    colors,
    photos: [{ url: item.image }],
    sourceUrl: item.link,
    addedAt,
  };
}

export async function fetchFeed(feed, { fetch = globalThis.fetch } = {}) {
  try {
    const res = await fetch(feed.url, { headers: { "User-Agent": "EmekOrgu/1.0" } });
    if (!res.ok) {
      console.warn(`feed ${feed.source}: HTTP ${res.status}`);
      return [];
    }
    return parseFeed(await res.text());
  } catch (err) {
    console.warn(`feed ${feed.source}: ${err.message}`);
    return [];
  }
}
