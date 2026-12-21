// Seen models: the ids of the models opened on this phone, kept in localStorage (newest last, capped).
// The grids put models that were never opened first, so the same ones do not come up again and again.

const KEY = "emek.seen";
const CAP = 4000;

export function openSeen(storage) {
  let ids = [];
  try {
    const raw = storage && storage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) ids = arr.filter((x) => typeof x === "string");
  } catch {
    ids = [];
  }
  const set = new Set(ids);
  const save = () => {
    try {
      if (storage) storage.setItem(KEY, JSON.stringify([...set]));
    } catch {
      // storage full or blocked: the set still works for this visit
    }
  };
  return {
    has: (id) => set.has(id),
    size: () => set.size,
    snapshot: () => new Set(set),
    add(id) {
      if (typeof id !== "string" || !id) return;
      set.delete(id); // re-adding moves it to the newest end
      set.add(id);
      while (set.size > CAP) set.delete(set.values().next().value);
      save();
    },
  };
}
