/**
 * Made For You mixes — curated listening queues in ALQIRAA's own
 * identity. A mix is simply an ordered queue of surahs (or a short
 * ayah range, for passages like Ayat al-Kursi); playback streams the
 * same per-ayah recitation the reader already uses, in the reciter
 * the user last selected. Everything here is free, like the rest of
 * ALQIRAA — no paywall, no ads, no tracking.
 *
 * Artwork is drawn in code (see MosqueArtwork in app/now-playing.tsx)
 * from each mix's palette — no copied or hotlinked imagery.
 */

export type MixItem = {
  /** Surah number, 1–114. */
  surah: number;
  name: string;
  arabic: string;
  /** First ayah (default 1). */
  from?: number;
  /** Last ayah (default: end of the surah). */
  to?: number;
  /** Why this sits in the mix — one calm line, shown in the queue. */
  note?: string;
};

export type Mix = {
  id: string;
  title: string;
  /** Short line for cards. */
  tagline: string;
  /** Longer line for the mix screen. */
  description: string;
  /** SF Symbol name — must exist in src/icons.ts. */
  icon: string;
  /** Arabic word shown large in the artwork. */
  arabic: string;
  /** [deep, deeper, accent] — drawn-art palette, logo-green family. */
  palette: [string, string, string];
  items: MixItem[];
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

export const itemFrom = (item: MixItem) => item.from ?? 1;
export const itemTo = (item: MixItem) =>
  Math.min(item.to ?? AYAH_COUNTS[item.surah - 1], AYAH_COUNTS[item.surah - 1]);
export const itemAyahCount = (item: MixItem) =>
  Math.max(0, itemTo(item) - itemFrom(item) + 1);
export const mixAyahCount = (mix: Mix) =>
  mix.items.reduce((sum, item) => sum + itemAyahCount(item), 0);

/** "36 · 83 ayahs" / "2:255" — the queue row's quiet metadata. */
export function itemMeta(item: MixItem): string {
  const from = itemFrom(item);
  const to = itemTo(item);
  if (from === 1 && to === AYAH_COUNTS[item.surah - 1]) {
    return `Surah ${item.surah} · ${to} ayahs`;
  }
  return from === to
    ? `Surah ${item.surah} · ayah ${from}`
    : `Surah ${item.surah} · ayahs ${from}–${to}`;
}

/** Juz Amma (78–114) names, in order. */
const JUZ_AMMA: [string, string][] = [
  ['An-Naba', 'النبأ'], ['An-Naazi‘aat', 'النازعات'], ['‘Abasa', 'عبس'],
  ['At-Takweer', 'التكوير'], ['Al-Infitaar', 'الانفطار'],
  ['Al-Mutaffifeen', 'المطففين'], ['Al-Inshiqaaq', 'الانشقاق'],
  ['Al-Burooj', 'البروج'], ['At-Taariq', 'الطارق'], ['Al-A‘laa', 'الأعلى'],
  ['Al-Ghaashiyah', 'الغاشية'], ['Al-Fajr', 'الفجر'], ['Al-Balad', 'البلد'],
  ['Ash-Shams', 'الشمس'], ['Al-Layl', 'الليل'], ['Ad-Duhaa', 'الضحى'],
  ['Ash-Sharh', 'الشرح'], ['At-Teen', 'التين'], ['Al-‘Alaq', 'العلق'],
  ['Al-Qadr', 'القدر'], ['Al-Bayyinah', 'البينة'], ['Az-Zalzalah', 'الزلزلة'],
  ['Al-‘Aadiyaat', 'العاديات'], ['Al-Qaari‘ah', 'القارعة'],
  ['At-Takaathur', 'التكاثر'], ['Al-‘Asr', 'العصر'], ['Al-Humazah', 'الهمزة'],
  ['Al-Feel', 'الفيل'], ['Quraysh', 'قريش'], ['Al-Maa‘oon', 'الماعون'],
  ['Al-Kawthar', 'الكوثر'], ['Al-Kaafiroon', 'الكافرون'], ['An-Nasr', 'النصر'],
  ['Al-Masad', 'المسد'], ['Al-Ikhlaas', 'الإخلاص'], ['Al-Falaq', 'الفلق'],
  ['An-Naas', 'الناس'],
];

export const MIXES: Mix[] = [
  {
    id: 'sleep',
    title: 'Sleep',
    tagline: 'Wind down with the night surahs',
    description: 'The surahs read before sleep, in a gentle order — Al-Mulk first, then the short protectors to close the night.',
    icon: 'moon.zzz.fill',
    arabic: 'النوم',
    palette: ['#0B3D2C', '#04180F', '#E3C878'],
    items: [
      { surah: 67, name: 'Al-Mulk', arabic: 'الملك', note: 'Read every night' },
      { surah: 36, name: 'Ya-Sin', arabic: 'يس', note: 'The heart of the Quran' },
      { surah: 2, name: 'Ayat al-Kursi', arabic: 'آية الكرسي', from: 255, to: 255, note: 'Protection through the night' },
      { surah: 112, name: 'Al-Ikhlaas', arabic: 'الإخلاص' },
      { surah: 113, name: 'Al-Falaq', arabic: 'الفلق' },
      { surah: 114, name: 'An-Naas', arabic: 'الناس' },
    ],
  },
  {
    id: 'study',
    title: 'For Study',
    tagline: 'Focus, patience and understanding',
    description: 'Verses on knowledge and perseverance to listen to before and between study sessions — beginning with the first word revealed: Read.',
    icon: 'book.pages.fill',
    arabic: 'العلم',
    palette: ['#0A5C3F', '#052E20', '#35D48C'],
    items: [
      { surah: 96, name: 'Al-‘Alaq', arabic: 'العلق', note: '“Read, in the name of your Lord”' },
      { surah: 20, name: 'Ta-Ha', arabic: 'طه', note: '“My Lord, increase me in knowledge”' },
      { surah: 18, name: 'Al-Kahf', arabic: 'الكهف', note: 'Patience on the long road' },
      { surah: 55, name: 'Ar-Rahmaan', arabic: 'الرحمن', note: 'Taught the Quran, created man' },
    ],
  },
  {
    id: 'morning',
    title: 'Morning',
    tagline: 'Start the day in remembrance',
    description: 'A bright, short opening for the day — Al-Faatiha, Ayat al-Kursi and the closing surahs of protection.',
    icon: 'sunrise.fill',
    arabic: 'الصباح',
    palette: ['#0E6B45', '#07301F', '#E3C878'],
    items: [
      { surah: 1, name: 'Al-Faatiha', arabic: 'الفاتحة', note: 'The Opening' },
      { surah: 2, name: 'Ayat al-Kursi', arabic: 'آية الكرسي', from: 255, to: 255 },
      { surah: 59, name: 'Al-Hashr', arabic: 'الحشر', from: 22, to: 24, note: 'The closing verses' },
      { surah: 112, name: 'Al-Ikhlaas', arabic: 'الإخلاص' },
      { surah: 113, name: 'Al-Falaq', arabic: 'الفلق' },
      { surah: 114, name: 'An-Naas', arabic: 'الناس' },
    ],
  },
  {
    id: 'heart-soothers',
    title: 'Heart Soothers',
    tagline: 'For heavy days',
    description: 'The surahs people return to when the heart is heavy — consolation, nearness, and the promise that ease follows hardship.',
    icon: 'heart.fill',
    arabic: 'القلب',
    palette: ['#124A36', '#06231A', '#E0BE6E'],
    items: [
      { surah: 94, name: 'Ash-Sharh', arabic: 'الشرح', note: '“With hardship comes ease”' },
      { surah: 93, name: 'Ad-Duhaa', arabic: 'الضحى', note: '“Your Lord has not forsaken you”' },
      { surah: 13, name: 'Ar-Ra‘d', arabic: 'الرعد', from: 27, to: 29, note: '“In the remembrance of Allah do hearts find rest”' },
      { surah: 2, name: 'Al-Baqarah', arabic: 'البقرة', from: 285, to: 286, note: '“Allah does not burden a soul beyond its capacity”' },
      { surah: 55, name: 'Ar-Rahmaan', arabic: 'الرحمن' },
    ],
  },
  {
    id: 'short-surahs',
    title: 'Short Surahs',
    tagline: 'A few quiet minutes',
    description: 'The shortest surahs, back to back — a complete listen in a few minutes, perfect for a pause in the day.',
    icon: 'sparkles',
    arabic: 'القصار',
    palette: ['#0B6B4F', '#04241A', '#7BE3B0'],
    items: [
      { surah: 108, name: 'Al-Kawthar', arabic: 'الكوثر' },
      { surah: 110, name: 'An-Nasr', arabic: 'النصر' },
      { surah: 103, name: 'Al-‘Asr', arabic: 'العصر' },
      { surah: 106, name: 'Quraysh', arabic: 'قريش' },
      { surah: 105, name: 'Al-Feel', arabic: 'الفيل' },
      { surah: 112, name: 'Al-Ikhlaas', arabic: 'الإخلاص' },
      { surah: 113, name: 'Al-Falaq', arabic: 'الفلق' },
      { surah: 114, name: 'An-Naas', arabic: 'الناس' },
    ],
  },
  {
    id: 'night-prayer',
    title: 'Night Prayer',
    tagline: 'For tahajjud and quiet hours',
    description: 'Surahs of the night vigil — Al-Muzzammil wrapped in stillness, As-Sajdah, and Al-Mulk to close.',
    icon: 'moon.stars.fill',
    arabic: 'الليل',
    palette: ['#083B2A', '#03130C', '#A9CBBB'],
    items: [
      { surah: 73, name: 'Al-Muzzammil', arabic: 'المزمل', note: 'Rise in the night' },
      { surah: 32, name: 'As-Sajdah', arabic: 'السجدة' },
      { surah: 76, name: 'Al-Insaan', arabic: 'الإنسان' },
      { surah: 67, name: 'Al-Mulk', arabic: 'الملك' },
    ],
  },
  {
    id: 'friday',
    title: 'Friday Light',
    tagline: 'Al-Kahf and Jumu‘ah',
    description: 'The Friday surah with Al-Jumu‘ah — light between the two Fridays, as the Prophet ﷺ taught.',
    icon: 'sun.max.fill',
    arabic: 'الجمعة',
    palette: ['#0A5C3F', '#052E20', '#E3C878'],
    items: [
      { surah: 18, name: 'Al-Kahf', arabic: 'الكهف', note: 'The Friday surah' },
      { surah: 62, name: 'Al-Jumu‘ah', arabic: 'الجمعة' },
      { surah: 63, name: 'Al-Munaafiqoon', arabic: 'المنافقون' },
    ],
  },
  {
    id: 'juz-amma',
    title: 'Juz Amma',
    tagline: 'The thirtieth juz, complete',
    description: 'Every surah of the final juz, from An-Naba to An-Naas — the part most of us memorised first, in full.',
    icon: 'text.book.closed.fill',
    arabic: 'عمّ',
    palette: ['#0E4D33', '#04180F', '#35D48C'],
    items: JUZ_AMMA.map(([name, arabic], i) => ({ surah: 78 + i, name, arabic })),
  },
];

export const mixById = (id: string | undefined): Mix | undefined =>
  MIXES.find(m => m.id === id);
