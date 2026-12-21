// Turns one Ravelry pattern (full JSON) into a record of the shared shape.
import {
  craftLabel, yarnWeightLabel, needleLabel, attributeLabels, difficultyLevel,
  colorFamilyLabel, extraCategoriesFromAttributes, categoryFromPatternCategories,
} from "./dictionary.js";

const BEDEN_MAX = 60;

function unique(list) {
  return list.filter((x, i) => list.indexOf(x) === i);
}

function bedenLabel(text) {
  const t = typeof text === "string" ? text.trim() : "";
  if (!t) return undefined;
  return t.length > BEDEN_MAX ? t.slice(0, BEDEN_MAX) + "…" : t;
}

export function ravelryToRecord(pattern, categoryKey, addedAt) {
  // Quality gates: a record needs a good cover photo, real content and some public interest.
  const sorted = [...(pattern.photos ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const photos = sorted
    .map((p) => ({ url: p.medium2_url ?? p.medium_url }))
    .filter((p) => p.url);
  if (photos.length === 0) return null;
  const cover = sorted.find((p) => p.medium2_url ?? p.medium_url);
  if (!cover.medium2_url) return null; // the cover must be the large rendition
  if (!((pattern.projects_count ?? 0) > 0 || (pattern.favorites_count ?? 0) > 0)) return null;

  const permalinks = (pattern.pattern_attributes ?? []).map((a) => a.permalink);
  const tunisian = permalinks.includes("tunisian");
  const { craft, teknik } = craftLabel(pattern.craft?.name, tunisian);

  const categories = [categoryKey, ...extraCategoriesFromAttributes(permalinks)];
  if (categoryKey === "cocuk") {
    const object = categoryFromPatternCategories(pattern.pattern_categories);
    if (object) categories.push(object);
  }

  const packs = pattern.packs ?? [];
  const colors = unique([
    ...packs.map((p) => colorFamilyLabel(p.color_family_id)),
    ...packs.map((p) => (typeof p.colorway === "string" ? p.colorway.trim() : "")),
  ].filter(Boolean));

  const candidate = {
    teknik,
    ipKalinligi: yarnWeightLabel(pattern.yarn_weight?.name),
    tigSis: needleLabel(pattern.pattern_needle_sizes?.[0], tunisian),
    ipAdi: packs[0]?.yarn_name,
    beden: bedenLabel(pattern.sizes_available),
    zorluk: difficultyLevel(pattern.difficulty_average),
  };
  const labels = {};
  for (const [k, v] of Object.entries(candidate)) if (v !== undefined && v !== null && v !== "") labels[k] = v;
  labels.ozellikler = attributeLabels(permalinks).filter((l) => !(tunisian && l === "Tunus işi"));
  if (!(labels.ipKalinligi || labels.tigSis || labels.ipAdi || labels.ozellikler.length >= 1)) return null;

  return {
    id: "ravelry:" + pattern.id,
    source: "ravelry",
    categories: unique(categories),
    tunisian,
    craft,
    title: pattern.name,
    labels,
    colors,
    photos,
    sourceUrl: "https://www.ravelry.com/patterns/library/" + pattern.permalink,
    addedAt,
  };
}
