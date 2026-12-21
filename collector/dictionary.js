// Fixed Turkish dictionaries: categories, craft, yarn weight, needle, attributes,
// difficulty and colour families. No AI, no network; everything the user sees
// comes from these tables.

export const CATEGORY_KEYS = ["patik", "dantel", "paspas", "lif", "yelek", "sapka", "cetik", "atki", "sal", "cocuk"];

const BOTH = ["crochet", "knitting"];

export const CATEGORIES = {
  patik: { name: "Patik", ravelry: { pc: ["slippers"], crafts: BOTH }, keywords: ["patik", "patiği"] },
  dantel: { name: "Dantel", ravelry: { pc: ["doily", "tablerunner", "tablecloth", "placemat"], crafts: BOTH }, keywords: ["dantel", "örtü", "örtüsü", "runner"] },
  paspas: { name: "Paspas", ravelry: { pc: ["rug"], crafts: BOTH }, keywords: ["paspas", "yolluk", "kilim"] },
  lif: { name: "Lif", ravelry: { pc: ["washcloth", "bathmitt", "scrubber"], crafts: BOTH }, keywords: ["lif", "lifi", "kese"] },
  yelek: { name: "Yelek", ravelry: { pc: ["vest"], crafts: BOTH }, keywords: ["yelek", "yeleği"] },
  sapka: { name: "Şapka", ravelry: { pc: ["hat"], crafts: BOTH }, keywords: ["şapka", "sapka", "bere"] },
  cetik: { name: "Çetik", ravelry: { pc: [], crafts: BOTH, query: "çetik" }, keywords: ["çetik", "cetik"] },
  atki: { name: "Atkı", ravelry: { pc: ["scarf"], crafts: BOTH }, keywords: ["atkı", "atki", "boyunluk"] },
  sal: { name: "Şal", ravelry: { pc: ["shawl-wrap"], crafts: BOTH }, keywords: ["şal", "şalı"] },
  cocuk: { name: "Çocuk", ravelry: { pc: [], crafts: BOTH, pa: "child" }, keywords: ["çocuk", "cocuk", "kız", "erkek çocuk"] },
};

export const AGE_ATTRIBUTE_CATEGORIES = { child: "cocuk" };

export function extraCategoriesFromAttributes(permalinks) {
  const out = [];
  for (const p of permalinks ?? []) {
    const key = Object.hasOwn(AGE_ATTRIBUTE_CATEGORIES, p) ? AGE_ATTRIBUTE_CATEGORIES[p] : undefined;
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

export function craftLabel(craftName, tunisian) {
  if (tunisian) return { craft: "tunus", teknik: "Tunus işi, gagalı şiş" };
  if (craftName === "Crochet") return { craft: "tig", teknik: "Tığ" };
  if (craftName === "Knitting") return { craft: "sis", teknik: "Şiş" };
  return { craft: "bilinmiyor" };
}

const YARN_WEIGHTS = {
  "Thread": "İplik (dantel ipi)",
  "Cobweb": "Çok ince",
  "Lace": "Çok ince (dantel ipi)",
  "Light Fingering": "İnce",
  "Fingering": "İnce",
  "Sport": "İnce-orta",
  "DK": "Orta ince",
  "Worsted": "Orta",
  "Aran": "Orta kalın",
  "Bulky": "Kalın",
  "Super Bulky": "Çok kalın",
  "Jumbo": "Çok kalın (jumbo)",
};

export function yarnWeightLabel(name) {
  return name !== undefined && Object.hasOwn(YARN_WEIGHTS, name) ? YARN_WEIGHTS[name] : undefined;
}

// Ravelry sends metric as a number (8) and pretty_metric without a unit ("8").
function millimetres(size) {
  if (size.metric) {
    const text = String(size.metric);
    return (text.includes(".") ? text : text + ".0") + " mm";
  }
  return size.pretty_metric ? size.pretty_metric + " mm" : undefined;
}

export function needleLabel(size, tunisian) {
  if (!size) return undefined;
  const value = millimetres(size);
  if (!value) return undefined;
  if (tunisian) return value + " gagalı şiş";
  if (size.crochet === true) return value + " tığ";
  if (size.knitting === true) return value + " şiş";
  if (size.hook) return value + " tığ";
  return value + " şiş";
}

// Ravelry pattern-category permalink -> our object category (children map via their ancestors).
export const PC_TO_KEY = {
  slippers: "patik",
  doily: "dantel", tablerunner: "dantel", tablecloth: "dantel", placemat: "dantel",
  rug: "paspas",
  washcloth: "lif", bathmitt: "lif", scrubber: "lif",
  vest: "yelek",
  hat: "sapka",
  scarf: "atki",
  "shawl-wrap": "sal",
};

export function categoryFromPatternCategories(patternCategories) {
  for (const pc of patternCategories ?? []) {
    for (let node = pc; node; node = node.parent) {
      if (Object.hasOwn(PC_TO_KEY, node.permalink)) return PC_TO_KEY[node.permalink];
    }
  }
  return undefined;
}

const ATTRIBUTES = {
  "unisex": "Unisex",
  "adult": "Yetişkin",
  "baby": "Bebek",
  "child": "Çocuk",
  "female": "Kadın",
  "male": "Erkek",
  "teen": "Genç",
  "seamed": "Dikişli",
  "seamless": "Dikişsiz",
  "felted": "Keçeleştirilmiş",
  "stripes-colorwork": "Çizgili",
  "stripes": "Çizgili",
  "lace": "Dantelli",
  "cables": "Burgulu",
  "worked-flat": "Düz örülür",
  "in-the-round": "Yuvarlak örülür",
  "top-down": "Yukarıdan aşağı",
  "bottom-up": "Aşağıdan yukarı",
  "one-piece": "Tek parça",
  "textured": "Dokulu",
  "ribbed": "Lastik örgü",
  "bobbles": "Tomurcuklu",
  "fair-isle": "Fair Isle (renkli)",
  "intarsia": "Intarsia (renkli)",
  "granny-square": "Granny kare",
  "motif": "Motifli",
  "tunisian": "Tunus işi",
  "filet": "File dantel",
  "thread-crochet": "İplik tığ işi",
  "reversible": "Çift taraflı",
  "pompom": "Ponponlu",
  "tassels": "Püsküllü",
  "fringe": "Saçaklı",
  "buttoned": "Düğmeli",
  "hooded": "Kapüşonlu",
  "pockets": "Cepli",
};

export function attributeLabels(permalinks) {
  const out = [];
  for (const p of permalinks ?? []) {
    if (!Object.hasOwn(ATTRIBUTES, p)) continue;
    const label = ATTRIBUTES[p];
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

export function difficultyLevel(avg) {
  if (!avg) return undefined;
  return Math.min(5, Math.max(1, Math.round(avg / 2)));
}

// Ids are a guess until Task 3 Step 6 verifies them against the live API.
const COLOR_FAMILIES = {
  1: "Kırmızı", 2: "Turuncu", 3: "Sarı", 4: "Yeşil", 5: "Mavi", 6: "Mor", 7: "Pembe",
  8: "Kahverengi", 9: "Siyah", 10: "Beyaz", 11: "Gri", 12: "Doğal / krem",
  13: "Çok renkli", 14: "Gökkuşağı",
};

export function colorFamilyLabel(id) {
  return id !== undefined && Object.hasOwn(COLOR_FAMILIES, id) ? COLOR_FAMILIES[id] : undefined;
}

function tokens(text) {
  return String(text ?? "").toLocaleLowerCase("tr").split(/[^\p{L}\p{M}]+/u).filter(Boolean);
}

function hasSequence(haystack, needle) {
  for (let i = 0; i + needle.length <= haystack.length; i++) {
    if (needle.every((t, j) => haystack[i + j] === t)) return true;
  }
  return false;
}

export function categoriesFromTitle(title) {
  const words = tokens(title);
  return CATEGORY_KEYS.filter((key) =>
    CATEGORIES[key].keywords.some((kw) => hasSequence(words, tokens(kw))));
}
