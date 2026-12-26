/**
 * Offline packs: curated surah sets downloaded in one tap (text +
 * recitation audio for your chosen reciter), so the whole Quran, a journey, a
 * Ramadan night or a flight is covered without picking through
 * 114 rows. Packs are just lists — the files land in the same
 * per-surah store as everything else, so deleting a surah below
 * or re-running a pack (which skips what's already saved) always
 * does the obvious thing.
 */
export type OfflinePack = {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  surahs: number[];
};

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const OFFLINE_PACKS: OfflinePack[] = [
  {
    // First, and biggest: Zakaria, 2026-12-26 — users must be able
    // to install EVERYTHING as one obvious package, not hunt for
    // separate download-all buttons further down the screen.
    id: 'complete',
    title: 'Complete Quran',
    subtitle: 'Every surah — the whole Quran, text and recitation, ready offline',
    icon: 'book.pages.fill',
    surahs: range(1, 114),
  },
  {
    id: 'juz-amma',
    title: 'Juz Amma',
    subtitle: 'The last juz, An-Naba to An-Nas — short surahs for every prayer',
    icon: 'book.closed.fill',
    surahs: range(78, 114),
  },
  {
    id: 'daily',
    title: 'Daily essentials',
    subtitle: 'Al-Faatiha, Al-Kahf, Yaseen, Ar-Rahman, Al-Waqi‘ah and Al-Mulk',
    icon: 'sun.max.fill',
    surahs: [1, 18, 36, 55, 56, 67],
  },
  {
    id: 'night',
    title: 'Before sleep',
    subtitle: 'As-Sajdah, Al-Mulk, Al-Ikhlas, Al-Falaq and An-Nas',
    icon: 'moon.zzz.fill',
    surahs: [32, 67, 112, 113, 114],
  },
  {
    id: 'ramadan',
    title: 'Ramadan nights',
    subtitle: 'Al-Baqara, Al-Kahf, Yaseen, Ad-Dukhan, Al-Qadr and the short surahs',
    icon: 'moon.stars.fill',
    surahs: [2, 18, 36, 44, 97, ...range(105, 114)],
  },
  {
    id: 'travel',
    title: 'Traveller',
    subtitle: 'Al-Kahf, Yaseen, Al-Mulk and Juz Amma for the road',
    icon: 'airplane',
    surahs: [18, 36, 67, ...range(78, 114)],
  },
];

/** How much of a pack is already on the device. Audio counts only
 *  when every ayah file of the surah is present. */
export function packProgress(
  pack: OfflinePack,
  textHave: ReadonlySet<number> | ReadonlyMap<number, unknown>,
  audioFiles: ReadonlyMap<number, { files: number }>,
  ayahCounts: Record<number, number>,
): { textDone: number; audioDone: number; total: number; complete: boolean } {
  let textDone = 0;
  let audioDone = 0;
  for (const n of pack.surahs) {
    if (textHave.has(n)) textDone++;
    const a = audioFiles.get(n);
    if (a && ayahCounts[n] && a.files >= ayahCounts[n]) audioDone++;
  }
  const total = pack.surahs.length;
  return { textDone, audioDone, total, complete: textDone === total && audioDone === total };
}
