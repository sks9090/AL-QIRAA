/** Playback queue item: one surah or ayah range in a user playlist
 *  (or a single surah). There are no premade playlists. */

export type QueueItem = {
  /** Surah number, 1–114. */
  surah: number;
  name: string;
  arabic: string;
  /** First ayah (default 1). */
  from?: number;
  /** Last ayah (default: end of the surah). */
  to?: number;
  /** Optional note shown in the queue. */
  note?: string;
};


/** Ayahs per surah, 1–114 (sums to 6,236). Lets the player address
 *  per-ayah audio offline, without fetching the surah list first. */
export const AYAH_COUNTS = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99,
  128, 111, 110, 98, 135, 112, 78, 118, 64, 77, 227, 93, 88, 69, 60,
  34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38,
  29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18,
  12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29,
  19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8, 19, 5, 8, 8,
  11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
] as const;

const OFFSETS: number[] = (() => {
  const out: number[] = [];
  let seen = 0;
  for (const n of AYAH_COUNTS) { out.push(seen); seen += n; }
  return out;
})();

/** Global ayah number (1–6,236) for a surah/ayah pair. */
export function globalAyah(surah: number, ayah: number): number {
  const s = Math.min(114, Math.max(1, Math.round(surah) || 1));
  const a = Math.min(AYAH_COUNTS[s - 1], Math.max(1, Math.round(ayah) || 1));
  return OFFSETS[s - 1] + a;
}

export const itemFrom = (item: QueueItem) => item.from ?? 1;
export const itemTo = (item: QueueItem) =>
  Math.min(item.to ?? AYAH_COUNTS[item.surah - 1], AYAH_COUNTS[item.surah - 1]);
export const itemAyahCount = (item: QueueItem) =>
  Math.max(0, itemTo(item) - itemFrom(item) + 1);

/** "36 · 83 ayahs" / "2:255" — the queue row's quiet metadata. */
export function itemMeta(item: QueueItem): string {
  const from = itemFrom(item);
  const to = itemTo(item);
  if (from === 1 && to === AYAH_COUNTS[item.surah - 1]) {
    return `Surah ${item.surah} · ${to} ayahs`;
  }
  return from === to
    ? `Surah ${item.surah} · ayah ${from}`
    : `Surah ${item.surah} · ayahs ${from}–${to}`;
}

