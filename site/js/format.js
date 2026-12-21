// Pure helpers. No DOM access, so they import cleanly in Node tests.

const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];
const DAY_MS = 24 * 60 * 60 * 1000;

/** 1-2 Kolay, 3 Orta, 4-5 Zor */
export function difficultyWord(level) {
  if (level <= 2) return "Kolay";
  if (level === 3) return "Orta";
  return "Zor";
}

/** "2026-12-21" -> "21 Aralık" (day as seen in Istanbul). Invalid date -> "". */
export function dateTr(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "numeric",
  }).formatToParts(new Date(t));
  const day = parts.find((p) => p.type === "day").value;
  const month = Number(parts.find((p) => p.type === "month").value);
  return `${Number(day)} ${MONTHS[month - 1]}`;
}

/** chunk(array, size) -> next(): successive slices, then [] forever. */
export function chunk(array, size) {
  let at = 0;
  return () => {
    const part = array.slice(at, at + size);
    at += part.length;
    return part;
  };
}

export function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** True while the record is less than 24 h old. Invalid or missing date -> false. */
export function isNew(record, now = Date.now()) {
  const t = Date.parse(record?.addedAt);
  if (Number.isNaN(t)) return false;
  return now - t < DAY_MS;
}
