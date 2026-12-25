import { currentLanguage, localeTag } from './i18n';
import AsyncStorage from './storage';
import { Directory, File, Paths } from 'expo-file-system';
import { readLocalSurah } from './downloads';
import { fetchWithTimeout } from './net';
import { reciterAudioUrl } from './reciters';
import { fuzzyRank, SURAH_ALIASES } from './fuzzy';
import {
  computePrayerDay, DEFAULT_CALC_OPTIONS, hijriFromDate, qiblaBearing, toHHMM,
  PrayerCalcOptions,
} from './prayerCalc';
import { civilDateToLocalDate, civilToday, formatHHMMInZone, resolveTimeZone, zonedParts, zonedWallToInstant } from './region';

export type SurahMeta = {
  number: number; name: string; englishName: string;
  englishNameTranslation: string; revelationType: string; numberOfAyahs: number;
};
export type Ayah = {
  number: number; numberInSurah: number; arabic: string; translation: string; juz: number;
  /** Madani mushaf page (1–604) from the API; absent in old downloads. */
  page?: number;
};
export type PrayerData = {
  timings: Record<string, string>;
  hijri: { day: string; monthEn: string; monthAr: string; year: string; weekdayEn: string };
  readable: string; latitude: number; longitude: number; timezone: string;
  /** 'device' = calculated on-device from coords (nothing sent anywhere);
   *  'city' = Aladhan city-name fallback (no precise coords sent). */
  source: 'device' | 'city';
  /** HH:MM 24h. Tahajjud = start of last third of tonight. */
  sunnah?: { tahajjud: string; middleOfNight: string; duha: string };
};

/** Read one cache entry; anything malformed is evicted, never
 *  thrown — a corrupt entry used to make the offline fallback throw
 *  a raw SyntaxError and then poison every later load the same way. */
async function readCache<T>(key: string): Promise<{ t: number; v: T } | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Number.isFinite(parsed.t)
      || !('v' in parsed) || parsed.v == null) {
      AsyncStorage.removeItem(key).catch(() => {});
      return null;
    }
    return parsed as { t: number; v: T };
  } catch {
    AsyncStorage.removeItem(key).catch(() => {});
    return null;
  }
}

/** Identical in-flight requests share one fetch (the Quran tab, the
 *  reader's next-surah name and Downloads all ask for the surah list
 *  at once on a cold start). */
const inFlight = new Map<string, Promise<unknown>>();
/** In-memory layer: repeat reads skip AsyncStorage + JSON.parse. */
const memCache = new Map<string,{t:number;v:unknown}>();

async function cached<T>(key: string, url: string, ttlMs = 1000 * 60 * 60 * 24 * 7): Promise<T> {
  const mem = memCache.get(key);
  if (mem && mem.t <= Date.now() && Date.now() - mem.t < ttlMs) return mem.v as T;
  const hit = await readCache<T>(key);
  if (hit) memCache.set(key, hit);
  const now = Date.now();
  // A timestamp in the future (clock change) is not "fresh forever".
  if (hit && hit.t <= now && now - hit.t < ttlMs) return hit.v;
  const existing = inFlight.get(key);
  if (existing) return existing as Promise<T>;
  const job = (async (): Promise<T> => {
    try {
      const res = await fetchWithTimeout(url, { timeoutMs: 12000 });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json == null) throw new Error('Empty response');
      if (memCache.size > 120) memCache.clear();
      memCache.set(key, { t: Date.now(), v: json });
      AsyncStorage.setItem(key, JSON.stringify({ t: Date.now(), v: json })).catch(() => {});
      return json as T;
    } catch (e) {
      // Offline fallback: stale cache beats nothing.
      const stale = await readCache<T>(key);
      if (stale) return stale.v;
      throw e;
    }
  })().finally(() => { if (inFlight.get(key) === job) inFlight.delete(key); });
  inFlight.set(key, job);
  return job;
}

/** cached(), but a payload that fails validation is evicted and
 *  refetched once — otherwise a poisoned cache entry would fail
 *  validation on every load until its TTL expired, retry included. */
async function cachedValid<T>(
  key: string, url: string, valid: (j: any) => boolean, ttlMs?: number,
): Promise<T> {
  const j = await cached<any>(key, url, ttlMs);
  if (valid(j)) return j as T;
  memCache.delete(key); inFlight.delete(key);
  await AsyncStorage.removeItem(key).catch(() => {});
  const retry = await cached<any>(key, url, ttlMs);
  if (!valid(retry)) throw new Error('Response did not load in full');
  return retry as T;
}

export function clearApiCaches(){ memCache.clear(); inFlight.clear(); }
const validSurahList = (j: any) => Array.isArray(j?.data) && j.data.length === 114;
export async function fetchSurahs(): Promise<SurahMeta[]> {
  let j: any;
  try {
    j = await cachedValid<any>('alqiraa:surahs', 'https://api.alquran.cloud/v1/surah', validSurahList);
  } catch {
    // First launch offline: bundled metadata keeps Quran browsable.
    const { BUNDLED_SURAHS } = await import('./surahMeta');
    return BUNDLED_SURAHS;
  }
  // A malformed payload must fail as "could not load", not crash the
  // list screens on .filter/.reduce of a non-array.
  if (!Array.isArray(j?.data)) throw new Error('Surah list unavailable');
  const surahs = j.data.filter((x: any) =>
    x && Number.isInteger(x.number) && x.number >= 1 && x.number <= 114
    && typeof x.name === 'string' && typeof x.englishName === 'string'
    && Number.isInteger(x.numberOfAyahs));
  if (surahs.length !== 114) throw new Error('Surah list incomplete');
  return surahs as SurahMeta[];
}

export async function fetchSurah(n: number, translation: string): Promise<{ meta: SurahMeta; ayahs: Ayah[] }> {
  // Downloaded text first: instant, fully offline, no TTL surprises.
  const local = await readLocalSurah(n, translation);
  if (local) return local;
  const url = `https://api.alquran.cloud/v1/surah/${n}/editions/quran-uthmani,${translation}`;
  // Both editions, complete and in order — anything else is a failed
  // load (retry state), never a silently truncated/blank reader.
  const validSurah = (j: any) => {
    const [ar, en] = Array.isArray(j?.data) ? j.data : [];
    return !!ar?.ayahs?.length && ar.number === n
      && ar.ayahs.length === ar.numberOfAyahs
      && !!en?.ayahs && en.ayahs.length === ar.ayahs.length
      && !ar.ayahs.some((a: any, i: number) =>
        a?.numberInSurah !== i + 1 || typeof a?.text !== 'string' || !a.text
        || !Number.isInteger(a?.number));
  };
  const j = await cachedValid<any>(`alqiraa:surah:v2:${n}:${translation}`, url, validSurah);
  const [ar, en] = j.data;
  const ayahs: Ayah[] = ar.ayahs.map((a: any, i: number) => ({
    number: a.number,
    numberInSurah: a.numberInSurah,
    arabic: a.text,
    translation: en.ayahs[i]?.text ?? '',
    juz: a.juz,
    page: typeof a.page === 'number' ? a.page : undefined,
  }));
  return {
    meta: {
      number: ar.number, name: ar.name, englishName: ar.englishName,
      englishNameTranslation: ar.englishNameTranslation,
      revelationType: ar.revelationType, numberOfAyahs: ar.numberOfAyahs,
    },
    ayahs,
  };
}

export async function fetchAyah(globalNumber: number, translation: string): Promise<{ arabic: string; translation: string; surahName: string; numberInSurah: number }> {
  const url = `https://api.alquran.cloud/v1/ayah/${globalNumber}/editions/quran-uthmani,${translation}`;
  const j = await cachedValid<any>(`alqiraa:ayah:${globalNumber}:${translation}`, url, (x: any) => {
    const [a, e] = Array.isArray(x?.data) ? x.data : [];
    return typeof a?.text === 'string' && typeof e?.text === 'string'
      && typeof a?.surah?.englishName === 'string' && Number.isInteger(a?.numberInSurah);
  });
  const [ar, en] = j.data;
  return { arabic: ar.text, translation: en.text, surahName: ar.surah.englishName, numberInSurah: ar.numberInSurah };
}

export const audioUrl = reciterAudioUrl;

const fmt = (d: Date) =>
  `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;

export type Coords = { latitude: number; longitude: number };

const readableDate = (date: Date, timeZone?: string) =>
  date.toLocaleDateString(localeTag(currentLanguage()), {
    day: 'numeric', month: 'short', year: 'numeric',
    ...(timeZone ? { timeZone: resolveTimeZone(timeZone) } : {}),
  });

/** Aladhan query params so madhab/adjustments/high-latitude also apply to
 *  the city fallback. tune order: Imsak,Fajr,Sunrise,Dhuhr,Asr,Maghrib,
 *  Sunset,Isha,Midnight. latitudeAdjustmentMethod: 1 middle-of-night,
 *  2 one-seventh, 3 angle-based ('recommended' = API default). */
function aladhanCalcParams(opts: PrayerCalcOptions): string {
  const a = opts.adjustments;
  const tune = [0, a.Fajr, a.Sunrise, a.Dhuhr, a.Asr, a.Maghrib, 0, a.Isha, 0].join(',');
  const latAdj = { middleofthenight: 1, seventhofthenight: 2, twilightangle: 3 } as const;
  const lat = opts.highLatitude === 'recommended'
    ? '' : `&latitudeAdjustmentMethod=${latAdj[opts.highLatitude]}`;
  return `&school=${opts.madhab === 'hanafi' ? 1 : 0}&tune=${tune}${lat}`;
}

const calcKey = (opts: PrayerCalcOptions) =>
  `${opts.method}:${opts.madhab}:${opts.highLatitude}:${Object.values(opts.adjustments).join(',')}:${opts.timeZone ?? ''}`;

/**
 * Prayer times, local-first:
 * - coords known → calculated on-device (src/prayerCalc.ts). No network,
 *   no GPS sent anywhere; Hijri date from the local Intl islamic calendar.
 * - city only → Aladhan timingsByCity with the city/country string only
 *   (never precise coordinates).
 */
export async function fetchPrayer(
  city: string, country: string, method: number, date = new Date(),
  coords?: Coords | null, calc?: Partial<PrayerCalcOptions>,
): Promise<PrayerData> {
  const opts: PrayerCalcOptions = {
    ...DEFAULT_CALC_OPTIONS, ...calc, method,
    adjustments: { ...DEFAULT_CALC_OPTIONS.adjustments, ...calc?.adjustments },
  };

  if (coords) {
    const tz = resolveTimeZone(opts.timeZone);
    const day = computePrayerDay(coords, civilDateToLocalDate(civilToday(tz, date)), { ...opts, timeZone: tz });
    let hijri = hijriFromDate(date, tz);
    if (!hijri) {
      // Runtime lacks the islamic calendar: borrow the Hijri date from a
      // cached city-name call (still no precise coords sent).
      hijri = await fetchPrayer(city, country, method, date, null, opts)
        .then(p => p.hijri)
        .catch(() => ({ day: '', monthEn: '', monthAr: '', year: '', weekdayEn: '' }));
    }
    return {
      timings: day.timings,
      hijri,
      readable: readableDate(date, tz),
      latitude: coords.latitude, longitude: coords.longitude,
      // The place's timezone, not the phone's: timings above are wall
      // times there, and countdown maths converts with this zone.
      timezone: tz,
      source: 'device',
      sunnah: {
        tahajjud: formatHHMMInZone(day.sunnah.tahajjud, tz),
        middleOfNight: formatHHMMInZone(day.sunnah.middleOfNight, tz),
        duha: formatHHMMInZone(day.sunnah.duha, tz),
      },
    };
  }

  const url = `https://api.aladhan.com/v1/timingsByCity/${fmt(date)}?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=${method}${aladhanCalcParams(opts)}`;
  const key = `alqiraa:prayer:${city}:${country}:${calcKey(opts)}:${fmt(date)}`;
  const j = await cached<any>(key, url, 1000 * 60 * 60 * 12);
  const d = j?.data;
  if (!d?.timings || !d?.date?.hijri || !d?.meta) throw new Error('Prayer times unavailable');
  const sunrise = String(d.timings.Sunrise ?? '').match(/(\d{1,2}):(\d{2})/);
  const duha = sunrise
    ? toHHMM(new Date(2000, 0, 1, Number(sunrise[1]), Number(sunrise[2]) + 15))
    : undefined;
  return {
    timings: d.timings,
    // Prefer the local Hijri date for consistency with the device path.
    hijri: hijriFromDate(date, d.meta.timezone) ?? {
      day: String(d.date.hijri.day ?? ''), monthEn: d.date.hijri.month?.en ?? '',
      monthAr: d.date.hijri.month?.ar ?? '',
      year: String(d.date.hijri.year ?? ''), weekdayEn: d.date.hijri.weekday?.en ?? '',
    },
    readable: d.date.readable,
    latitude: d.meta.latitude, longitude: d.meta.longitude, timezone: d.meta.timezone,
    source: 'city',
    sunnah: d.timings.Lastthird ? {
      tahajjud: String(d.timings.Lastthird).slice(0, 5),
      middleOfNight: String(d.timings.Midnight ?? '').slice(0, 5),
      duha: duha ?? '',
    } : undefined,
  };
}

/**
 * A month of city-fallback timings in one call (notification scheduling
 * when only a city is known). Sends city/country only, never coordinates.
 * Returns a map of local-date key (YYYY-MM-DD) → timings record.
 */
export async function fetchPrayerMonthByCity(
  city: string, country: string, calcIn: PrayerCalcOptions, year: number, month: number,
): Promise<Record<string, Record<string, string>>> {
  const calc: PrayerCalcOptions = {
    ...DEFAULT_CALC_OPTIONS, ...calcIn,
    adjustments: { ...DEFAULT_CALC_OPTIONS.adjustments, ...calcIn?.adjustments },
  };
  const url = `https://api.aladhan.com/v1/calendarByCity/${year}/${month}?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=${calc.method}${aladhanCalcParams(calc)}`;
  const j = await cached<any>(
    `alqiraa:prayermonth:${city}:${country}:${calcKey(calc)}:${year}-${month}`,
    url, 1000 * 60 * 60 * 24,
  );
  const out: Record<string, Record<string, string>> = {};
  for (const d of j.data ?? []) {
    const g = d.date?.gregorian;
    if (!g) continue;
    if (d.timings && g.month?.number) out[`${g.year}-${g.month.number}-${Number(g.day)}`] = d.timings;
  }
  return out;
}

/** Qibla bearing — calculated on-device; coordinates never leave the phone. */
export async function fetchQibla(lat: number, lng: number): Promise<number> {
  return qiblaBearing({ latitude: lat, longitude: lng });
}

export const PRAYERS = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const;

export function nextPrayer(timings: Record<string, string>, now = new Date(), timeZone?: string): { name: string; at: Date } | null {
  // By clock time, not list order: at high latitudes Fajr can fall late
  // in the evening, after Dhuhr/Asr on the clock.
  let best: { name: string; at: Date } | null = null;
  for (const name of PRAYERS) {
    if (name === 'Sunrise') continue;
    // City-fallback timings can carry a timezone suffix ("05:12 (EET)")
    // — parse HH:MM only, never Number() the whole tail into NaN.
    const match = (timings[name] ?? '').match(/(\d{1,2}):(\d{2})/);
    if (!match) continue;
    const h = Number(match[1]); const m = Number(match[2]);
    if (h > 23 || m > 59) continue;
    // Wall time in the place's timezone → absolute instant.
    const at = timeZone
      ? zonedWallToInstant(zonedParts(now, timeZone), h, m, timeZone)
      : (() => { const d = new Date(now); d.setHours(h, m, 0, 0); return d; })();
    if (at > now && (!best || at < best.at)) best = { name, at };
  }
  return best; // null after Isha: caller shows tomorrow's Fajr
}

export function countdown(to: Date, now = new Date()): string {
  const raw = Math.floor((to.getTime() - now.getTime()) / 1000);
  const s = Number.isFinite(raw) ? Math.max(0, raw) : 0;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(sec).padStart(2, '0')}s`;
}

export type SearchHighlight = { start: number; end: number };
export type SearchMatch = {
  number: number; text: string; surahNumber: number; surahName: string;
  surahNameArabic?: string; numberInSurah: number;
  /** Madani mushaf page (1–604) and juz (1–30), when the source knows them. */
  page?: number; juz?: number;
  /** True when `text` is Arabic (Uthmani) rather than a translation. */
  arabic?: boolean;
  /** Ranges in `text` to emphasise. Arabic matches need these: the
   *  typed query rarely appears verbatim under the diacritics. */
  highlights?: SearchHighlight[];
};
export type SearchSource = 'offline-arabic' | 'online';
export type SearchResult = {
  matches: SearchMatch[]; total: number; source: SearchSource;
  /** Arabic query answered by the online exact-match API because the
   *  offline text could not be downloaded. Undiacritised queries may
   *  miss verses in that mode, and the UI must say so. */
  degraded?: boolean;
};
export type SearchPhase = 'downloading-arabic' | 'searching';

const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s);
export const isArabicQuery = (q: string) => hasArabic(q);

/* ------------------------------------------------------------------ */
/* Arabic normalisation                                                */
/*                                                                     */
/* People type Arabic without diacritics and in imla'i spelling; the */
/* Uthmani text is fully vocalised with its own spellings (ٱلصَّلَوٰة, */
/* ٱلسَّمَٰوَٰت). Matching therefore happens on a folded form: marks   */
/* stripped, hamza seats and teh marbuta / alef maksura folded, so    */
/* الرحمن, الرَّحْمَٰن and الرحمان (via the skeleton below) all find   */
/* the same verses.                                                    */
/* ------------------------------------------------------------------ */

const ARABIC_FOLD: Record<string, string> = {
  'آ': 'ا', 'أ': 'ا', 'إ': 'ا', 'ٱ': 'ا', 'ٲ': 'ا', 'ٳ': 'ا',
  'ؤ': 'و', 'ئ': 'ي', 'ة': 'ه', 'ى': 'ي',
  // Persian/Urdu keyboard variants people actually type.
  'ی': 'ي', 'ک': 'ك', 'ھ': 'ه', 'ے': 'ي',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

/** Harakat, tanwin, shadda, superscript alef, tatweel and the Quranic
 *  annotation marks (U+06D6–U+06ED) carry no search meaning. */
function isStrippedMark(code: number): boolean {
  return code === 0x0640 // tatweel
    || (code >= 0x064b && code <= 0x065f) // tanwin, harakat, shadda, maddah…
    || code === 0x0670 // superscript alef
    || code === 0x0674 // high hamza
    || (code >= 0x06d6 && code <= 0x06ed) // Quranic annotation marks
    || (code >= 0x0610 && code <= 0x061a)
    || code === 0x08e2;
}

/** Folded text plus, for each folded character, its index in the
 *  original — so a match in folded space can be highlighted in the
 *  vocalised original. */
function normalizeArabicWithMap(input: string): { text: string; map: number[] } {
  let text = '';
  const map: number[] = [];
  let pendingSpace = false;
  const push = (ch: string, at: number) => {
    if (pendingSpace && text) { text += ' '; map.push(at); }
    pendingSpace = false;
    text += ch; map.push(at);
  };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (isStrippedMark(input.charCodeAt(i))) continue;
    if (ch === '\uFDF2') { for (const c of 'الله') push(c, i); continue; } // ﷲ
    const folded = ARABIC_FOLD[ch];
    if (folded) { push(folded, i); continue; }
    if (/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(ch)) { push(ch, i); continue; }
    if (/[a-zA-Z0-9]/.test(ch)) { push(ch.toLowerCase(), i); continue; }
    pendingSpace = true; // punctuation and spaces separate words
  }
  return { text, map };
}

export function normalizeArabicForSearch(input: string): string {
  return normalizeArabicWithMap(input).text;
}

/** Consonant skeleton for spelling variants the fold alone misses:
 *  imla'i الصلاة / السماوات / الرحمان / آيات against Uthmani الصلوة /
 *  السموت / الرحمن / ءايت. Long alefs and standalone hamza drop out,
 *  and the Uthmani و that stands for a long a before ة (الصلوة,
 *  صلوته) drops too. Applied to both sides, so it can only merge
 *  spellings of the same word — at the cost of also merging a few
 *  close relatives (كتاب also finds الكتب), which reads as helpful
 *  stemming rather than a wrong result. */
function skeletonArabic(normalized: string): string {
  return normalized
    .replace(/ربوا(?= |$)/g, 'ربا') // الربوا is الربا in Uthmani spelling
    // صلوته / صلواتهم — but never بيوت or السموت, hence the pronoun.
    .replace(/وا?(?=ت(?:ه|ها|هم|هن|ك|كم|كن|نا|ي)(?: |$))/g, '')
    .replace(/وه(?= |$)/g, 'ه') // الصلوة، الزكوة، الحيوة
    .replace(/[اء]/g, '');
}

/** Skeleton phrase match on word boundaries. A match may sit behind
 *  the definite article or a conjunction prefix (searching صلاة finds
 *  الصلوة, searching الصلاة finds والصلاة), but never inside an
 *  unrelated longer word. */
function skeletonMatchAt(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const prefixes = ['وال', 'بال', 'كال', 'فال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل', 'ك'];
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return false;
    const end = at + needle.length;
    const endOk = end === haystack.length || haystack[end] === ' ';
    let startOk = at === 0 || haystack[at - 1] === ' ';
    if (!startOk) {
      for (const p of prefixes) {
        if (at >= p.length && haystack.slice(at - p.length, at) === p
          && (at === p.length || haystack[at - p.length - 1] === ' ')) {
          startOk = true; break;
        }
      }
    }
    if (startOk && endOk) return true;
    from = at + 1;
  }
}

function rangeFromNormalized(
  original: string, map: number[], start: number, end: number,
): SearchHighlight {
  const s = map[start] ?? 0;
  let e = (map[end - 1] ?? s) + 1;
  // Include the vowel marks of the last matched letter.
  while (e < original.length && isStrippedMark(original.charCodeAt(e))) e++;
  return { start: s, end: e };
}

function tokenVariantMatch(queryToken: string, ayahToken: string): boolean {
  if (queryToken === ayahToken) return true;
  const qs = skeletonArabic(queryToken);
  const as = skeletonArabic(ayahToken);
  if (qs === as) return true;
  // صلاة against الصلوة, الصلاة against والصلاة.
  for (const p of ['وال', 'بال', 'كال', 'فال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل', 'ك']) {
    if (as.startsWith(p) && as.slice(p.length) === qs) return true;
  }
  return false;
}

/** Highlight ranges in the vocalised original for a folded query:
 *  exact folded occurrences first, otherwise the token sequence that
 *  matched by spelling variant. Empty when neither can be located —
 *  the row then simply shows no emphasis rather than a wrong one. */
function findArabicHighlights(text: string, queryNormalized: string): SearchHighlight[] {
  if (!queryNormalized) return [];
  const { text: normalized, map } = normalizeArabicWithMap(text);
  const ranges: SearchHighlight[] = [];
  let from = 0;
  while (ranges.length < 6) {
    const at = normalized.indexOf(queryNormalized, from);
    if (at < 0) break;
    ranges.push(rangeFromNormalized(text, map, at, at + queryNormalized.length));
    from = at + queryNormalized.length;
  }
  if (ranges.length) return ranges;

  const queryTokens = queryNormalized.split(' ').filter(Boolean);
  const tokens: { text: string; start: number; end: number }[] = [];
  let i = 0;
  while (i < normalized.length) {
    if (normalized[i] === ' ') { i++; continue; }
    const start = i;
    while (i < normalized.length && normalized[i] !== ' ') i++;
    tokens.push({ text: normalized.slice(start, i), start, end: i });
  }
  for (let t = 0; t + queryTokens.length <= tokens.length; t++) {
    if (queryTokens.every((qt, k) => tokenVariantMatch(qt, tokens[t + k].text))) {
      return tokens.slice(t, t + queryTokens.length)
        .map(tok => rangeFromNormalized(text, map, tok.start, tok.end));
    }
  }
  return [];
}

/* ------------------------------------------------------------------ */
/* Offline Arabic index                                                */
/*                                                                     */
/* The complete Uthmani text is downloaded once from the same API    */
/* the reader already uses, then stored compactly as a file (texts   */
/* + page/juz per surah — the raw API JSON is ~2.5 MB with per-ayah  */
/* metadata search does not need). After                             */
/* that first download Arabic search is instant and fully offline.   */
/* Nothing is downloaded until the user searches in Arabic or taps   */
/* "Enable offline Arabic search".                                   */
/* ------------------------------------------------------------------ */

type StoredArabicIndex = {
  v: 1;
  surahs: { e: string; a: string; t: string[]; p: (number | null)[]; j: (number | null)[] }[];
};
type IndexedAyah = {
  number: number; text: string; surahNumber: number; surahName: string;
  surahNameArabic: string; numberInSurah: number;
  page?: number; juz?: number; normalized: string; skeleton: string;
};

const TOTAL_AYAHS = 6236;

/** The index is a file, not an AsyncStorage blob — same rule as
 *  downloads.ts: no per-value size cap, and existence on disk is the
 *  truth the UI reports, with no separate meta key to drift. */
function arabicIndexFile(): File {
  return new File(new Directory(Paths.document, 'alqiraa', 'search'), 'uthmani-v1.json');
}

function buildArabicIndex(stored: StoredArabicIndex): IndexedAyah[] | null {
  if (!stored || stored.v !== 1 || !Array.isArray(stored.surahs)
    || stored.surahs.length !== 114) return null;
  const entries: IndexedAyah[] = [];
  for (let s = 0; s < 114; s++) {
    const surah = stored.surahs[s];
    if (!surah || typeof surah.e !== 'string' || typeof surah.a !== 'string'
      || !Array.isArray(surah.t) || surah.t.length === 0) return null;
    for (let a = 0; a < surah.t.length; a++) {
      const text = surah.t[a];
      if (typeof text !== 'string' || !text) return null;
      const normalized = normalizeArabicForSearch(text);
      entries.push({
        number: entries.length + 1,
        text,
        surahNumber: s + 1,
        surahName: surah.e,
        surahNameArabic: surah.a,
        numberInSurah: a + 1,
        page: Number.isInteger(surah.p?.[a]) ? (surah.p[a] as number) : undefined,
        juz: Number.isInteger(surah.j?.[a]) ? (surah.j[a] as number) : undefined,
        normalized,
        skeleton: skeletonArabic(normalized),
      });
    }
  }
  // A partial text must never pose as the whole Quran.
  return entries.length === TOTAL_AYAHS ? entries : null;
}

async function readStoredArabicIndex(): Promise<IndexedAyah[] | null> {
  try {
    const file = arabicIndexFile();
    if (!file.exists || file.size === 0) return null;
    const built = buildArabicIndex(JSON.parse(await file.text()));
    if (!built) throw new Error('corrupt index');
    return built;
  } catch {
    // Evict anything unreadable so the next attempt re-downloads
    // instead of failing the same way forever.
    try { const file = arabicIndexFile(); if (file.exists) file.delete(); } catch { /* ignore */ }
    return null;
  }
}

async function downloadArabicIndex(): Promise<IndexedAyah[]> {
  // One larger download: give slow connections a fair chance.
  const res = await fetchWithTimeout(
    'https://api.alquran.cloud/v1/quran/quran-uthmani', { timeoutMs: 45000 });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  const surahs: any[] = Array.isArray(j?.data?.surahs) ? j.data.surahs : [];
  if (surahs.length !== 114) throw new Error('Arabic text incomplete');
  let expectedGlobal = 1;
  const stored: StoredArabicIndex = {
    v: 1,
    surahs: surahs.map((surah: any, s: number) => {
      const ayahs: any[] = Array.isArray(surah?.ayahs) ? surah.ayahs : [];
      if (surah?.number !== s + 1 || typeof surah.englishName !== 'string'
        || typeof surah.name !== 'string'
        || ayahs.length !== surah.numberOfAyahs || ayahs.length === 0
        || ayahs.some((a: any, i: number) =>
          a?.numberInSurah !== i + 1 || a?.number !== expectedGlobal + i
          || typeof a?.text !== 'string' || !a.text)) {
        throw new Error('Arabic text incomplete');
      }
      expectedGlobal += ayahs.length;
      return {
        e: surah.englishName,
        a: surah.name,
        t: ayahs.map((a: any) => a.text),
        p: ayahs.map((a: any) => (Number.isInteger(a.page) ? a.page : null)),
        j: ayahs.map((a: any) => (Number.isInteger(a.juz) ? a.juz : null)),
      };
    }),
  };
  const built = buildArabicIndex(stored);
  if (!built) throw new Error('Arabic text incomplete');
  try {
    const file = arabicIndexFile();
    const dir = file.parentDirectory;
    if (!dir.exists) dir.create({ intermediates: true });
    // Write-then-move, like downloads.ts: a crash mid-write leaves a
    // .part file, never a truncated index posing as the whole text.
    const tmp = new File(dir, 'uthmani-v1.json.part');
    if (tmp.exists) tmp.delete();
    tmp.create();
    await tmp.write(JSON.stringify(stored));
    if (file.exists) file.delete();
    await tmp.move(file);
  } catch {
    // Storage full/unavailable: search still works this session from
    // memory; it simply downloads again next launch, and the UI
    // never claims offline search is ready when nothing was stored.
  }
  return built;
}

let arabicIndexPromise: Promise<IndexedAyah[]> | null = null;

function ensureArabicIndex(
  onPhase?: (phase: SearchPhase) => void,
): Promise<IndexedAyah[]> {
  if (arabicIndexPromise) return arabicIndexPromise;
  const job = (async (): Promise<IndexedAyah[]> => {
    const stored = await readStoredArabicIndex();
    if (stored) return stored;
    onPhase?.('downloading-arabic');
    return downloadArabicIndex();
  })();
  arabicIndexPromise = job;
  // A failed download must not latch: the next search retries.
  job.catch(() => { if (arabicIndexPromise === job) arabicIndexPromise = null; });
  return job;
}

/** Download (or load) the offline Arabic text now — the explicit
 *  "Enable offline Arabic search" action. Idempotent and shared with
 *  any Arabic search already in flight. */
export async function downloadArabicSearchIndex(
  onPhase?: (phase: SearchPhase) => void,
): Promise<void> {
  await ensureArabicIndex(onPhase);
}

/** Whether Arabic search can already run offline. Checks only that
 *  the index file exists; its contents are validated on first use,
 *  and a corrupt copy transparently re-downloads then. */
export async function isArabicSearchReady(): Promise<boolean> {
  if (arabicIndexPromise) {
    try { await arabicIndexPromise; return true; } catch { return false; }
  }
  try { const file = arabicIndexFile(); return file.exists && file.size > 0; }
  catch { return false; }
}

function searchArabicIndex(index: IndexedAyah[], q: string): SearchMatch[] {
  const queryNormalized = normalizeArabicForSearch(q);
  if (queryNormalized.length < 2) return [];
  const querySkeleton = skeletonArabic(queryNormalized);
  // Skeleton matching only for queries long enough that merging
  // spellings cannot turn a short word into a different one
  // (قال/قول, وجه/وجوه stay exact-only).
  const useSkeleton = queryNormalized.length >= 4 && querySkeleton.length >= 2;
  const matches: SearchMatch[] = [];
  for (const entry of index) {
    if (!entry.normalized.includes(queryNormalized)
      && !(useSkeleton && skeletonMatchAt(entry.skeleton, querySkeleton))) {
      continue;
    }
    matches.push({
      number: entry.number,
      text: entry.text,
      surahNumber: entry.surahNumber,
      surahName: entry.surahName,
      surahNameArabic: entry.surahNameArabic,
      numberInSurah: entry.numberInSurah,
      page: entry.page,
      juz: entry.juz,
      arabic: true,
      highlights: findArabicHighlights(entry.text, queryNormalized),
    });
  }
  return matches;
}

/* ------------------------------------------------------------------ */
/* Online search (translations, and Arabic fallback)                   */
/* ------------------------------------------------------------------ */

async function searchOnline(q: string, translation: string): Promise<SearchMatch[]> {
  const arabic = hasArabic(q);
  const edition = arabic ? 'quran-uthmani' : translation;
  const res = await fetchWithTimeout(
    `https://api.alquran.cloud/v1/search/${encodeURIComponent(q)}/all/${edition}`,
    { timeoutMs: 12000 });
  // The search API answers 404 when nothing matches — that is an
  // honest "no matches", not a connection failure.
  if (res.status === 404) return [];
  // Other failures throw (don't fake "no results") so the UI can show
  // a calm offline/retry state instead of pretending nothing matched.
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  const queryNormalized = arabic ? normalizeArabicForSearch(q) : '';
  return (Array.isArray(j.data?.matches) ? j.data.matches : [])
    .filter((m: any) => m && typeof m.text === 'string'
      && Number.isInteger(m.surah?.number) && Number.isInteger(m.numberInSurah))
    .map((m: any) => ({
      number: m.number,
      text: m.text,
      surahNumber: m.surah.number,
      surahName: typeof m.surah.englishName === 'string' ? m.surah.englishName : `Surah ${m.surah.number}`,
      surahNameArabic: typeof m.surah.name === 'string' ? m.surah.name : undefined,
      numberInSurah: m.numberInSurah,
      page: Number.isInteger(m.page) ? m.page : undefined,
      juz: Number.isInteger(m.juz) ? m.juz : undefined,
      arabic,
      highlights: arabic ? findArabicHighlights(m.text, queryNormalized) : undefined,
    }));
}

/** Search every verse, returning the full result set — the UI pages
 *  through it client-side, so there is no 120-result ceiling.
 *  Arabic queries run on the offline index (downloading it once if
 *  needed, diacritic-insensitive); everything else searches the
 *  chosen translation online. `total` counts results the user can
 *  actually reach, never a larger number the API merely claims. */
export async function searchQuran(
  q: string,
  translation: string,
  options?: { onPhase?: (phase: SearchPhase) => void },
): Promise<SearchResult> {
  const query = q.trim();
  if (hasArabic(query)) {
    if (normalizeArabicForSearch(query).length < 2) {
      return { matches: [], total: 0, source: 'online' };
    }
    try {
      const index = await ensureArabicIndex(options?.onPhase);
      options?.onPhase?.('searching');
      const matches = searchArabicIndex(index, query);
      return { matches, total: matches.length, source: 'offline-arabic' };
    } catch {
      // The one-time download failed (offline, slow, storage): fall
      // back to online exact matching and flag it, so the UI can
      // warn that undiacritised queries may miss verses. If the
      // online search also fails, its error propagates to the
      // retry state — never a fake "no matches".
      options?.onPhase?.('searching');
      const matches = await searchOnline(query, translation);
      return { matches, total: matches.length, source: 'online', degraded: true };
    }
  }
  options?.onPhase?.('searching');
  const matches = await searchOnline(query, translation);
  return { matches, total: matches.length, source: 'online' };
}

/* ------------------------------------------------------------------ */
/* Reference jump: "2:255", "2 255", "Al-Kahf 10", "kahf:10",        */
/* "surah 18 ayah 10"                                                  */
/* ------------------------------------------------------------------ */

export type AyahReference = { surah: number; ayah: number; surahName: string };

const normaliseName = (s: string) => s
  .toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/^surah\s+/, '')
  .replace(/^(al|an|ar|as|at|az|ash|adh)[-\s]+/, '')
  .replace(/[^a-z0-9]/g, '')
  // Fold long vowels so the spellings people actually type match the
  // API's: "An-Nas 1", "Ikhlas 1", "Ya-Sin 36", "Rahman 13" all work
  // against An-Naas / Al-Ikhlaas / Yaa-Seen / Ar-Rahmaan.
  .replace(/aa+/g, 'a').replace(/ee+/g, 'i').replace(/oo+/g, 'u')
  .replace(/ii+/g, 'i').replace(/uu+/g, 'u');

/** Parse a verse reference against the surah list. Returns null when
 *  the text is not a reference or the ayah is out of range, so the
 *  search UI can simply not offer a jump card. */
export function parseReference(query: string, surahs: SurahMeta[]): AyahReference | null {
  const q = query.trim();
  if (!q || surahs.length === 0) return null;

  const check = (surah: SurahMeta | undefined, ayah: number): AyahReference | null =>
    surah && ayah >= 1 && ayah <= surah.numberOfAyahs
      ? { surah: surah.number, ayah, surahName: surah.englishName }
      : null;

  // Numeric forms: 2:255 · 2.255 · 2/255 · 2 255 · surah 2 ayah 255
  const numeric = q.match(/^(?:surah\s+)?(\d{1,3})\s*[:.\/\s]\s*(?:ayah\s+|verse\s+)?(\d{1,3})$/i);
  if (numeric) {
    return check(surahs.find(s => s.number === Number(numeric[1])), Number(numeric[2]));
  }

  // Named forms: Al-Kahf 10 · kahf:10 · Al Kahf ayah 10
  const named = q.match(/^(.+?)[\s:]+(?:ayah\s+|verse\s+)?(\d{1,3})$/i);
  if (named) {
    const wanted = normaliseName(named[1]);
    if (wanted.length >= 3) {
      const surah = surahs.find(s =>
        normaliseName(s.englishName) === wanted
        || normaliseName(s.englishNameTranslation) === wanted)
        ?? surahs.find(s => normaliseName(s.englishName).startsWith(wanted))
        // Forgiving: "kaf 10" / "yasin 5" still jump.
        ?? fuzzyRank(named[1], surahs, s => [
          s.englishName, s.englishNameTranslation, ...(SURAH_ALIASES[s.number] ?? []),
        ]).find(h => h.score >= 0.7)?.item;
      return check(surah, Number(named[2]));
    }
  }
  return null;
}

const stripHtml = (s: string) => s
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
  .replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

/**
 * Tafsirs offered in the reader. Every id was verified returning
 * real text for ayah 2:255 from the same free source already in
 * use, 2026-12-25. (No Jalalayn is offered by that source; Muyassar
 * and Sa'di are the short Arabic options.) The first entry is the
 * long-standing default — existing callers that pass no id keep
 * getting exactly what they got before.
 */
export const TAFSIRS: { id: number; label: string; language: string }[] = [
  { id: 169, label: 'Ibn Kathir (abridged)', language: 'English' },
  { id: 168, label: "Ma'arif al-Qur'an", language: 'English' },
  { id: 817, label: 'Tazkirul Quran · Wahiduddin Khan', language: 'English' },
  { id: 16, label: 'Tafsir Muyassar', language: 'Arabic' },
  { id: 91, label: "Tafsir as-Sa'di", language: 'Arabic' },
  { id: 14, label: 'Ibn Kathir (full)', language: 'Arabic' },
  { id: 159, label: 'Bayan ul Quran · Israr Ahmad', language: 'Urdu' },
  { id: 160, label: 'Ibn Kathir', language: 'Urdu' },
  { id: 165, label: 'Ahsanul Bayaan', language: 'Bengali' },
];
export const DEFAULT_TAFSIR_ID = TAFSIRS[0].id;

export async function fetchTafsir(
  surah: number, ayah: number, tafsirId: number = DEFAULT_TAFSIR_ID,
): Promise<string> {
  // Unknown ids (corrupt settings, newer app version) fall back to
  // the default rather than fetching a 404 into the cache.
  const id = TAFSIRS.some(t => t.id === tafsirId) ? tafsirId : DEFAULT_TAFSIR_ID;
  // The default keeps its pre-existing cache key, so tafsir already
  // saved on the phone for offline reading stays valid.
  const key = id === DEFAULT_TAFSIR_ID
    ? `alqiraa:tafsir:${surah}:${ayah}`
    : `alqiraa:tafsir:${id}:${surah}:${ayah}`;
  const j = await cached<any>(key,
    `https://api.quran.com/api/v4/tafsirs/${id}/by_ayah/${surah}:${ayah}`);
  return stripHtml(j.tafsir?.text ?? '');
}

export type Word = { arabic: string; translation: string; transliteration: string };
export async function fetchWords(surah: number, ayah: number): Promise<Word[]> {
  const j = await cached<any>(`alqiraa:wbw:${surah}:${ayah}`,
    `https://api.quran.com/api/v4/verses/by_key/${surah}:${ayah}?words=true&word_fields=text_uthmani`);
  return (Array.isArray(j.verse?.words) ? j.verse.words : [])
    .filter((w: any) => w?.char_type_name === 'word'
      && typeof (w.text_uthmani ?? w.text) === 'string')
    .map((w: any) => ({
      arabic: w.text_uthmani ?? w.text,
      translation: typeof w.translation?.text === 'string' ? w.translation.text : '',
      transliteration: typeof w.transliteration?.text === 'string' ? w.transliteration.text : '',
    }));
}

/** Per-word timing segments for follow-along highlighting, from the
 *  Quran.com v4 recitations API. Only reciters whose Quran.com
 *  recitation id is known are mapped; everyone else honestly falls
 *  back to ayah-level highlighting in the reader. Segments are
 *  [wordIndex, startMs, endMs] triples; anything unexpected in the
 *  response shape yields null rather than wrong highlighting. */
const QURAN_COM_RECITATIONS: Record<string, number> = {
  'ar.alafasy': 7,
  'ar.husary': 6,
  'ar.abdulbasitmurattal': 2,
  'ar.abdurrahmaansudais': 3,
};
export type WordSegment = { word: number; startMs: number; endMs: number };
export async function fetchWordSegments(
  reciter: string, surah: number, ayah: number,
): Promise<WordSegment[] | null> {
  const recitation = QURAN_COM_RECITATIONS[reciter];
  if (!recitation) return null;
  try {
    const j = await cached<any>(`alqiraa:segments:${recitation}:${surah}:${ayah}`,
      `https://api.quran.com/api/v4/recitations/${recitation}/by_ayah/${surah}:${ayah}`,
      1000 * 60 * 60 * 24 * 30);
    const raw = j.audio_files?.[0]?.segments;
    if (!Array.isArray(raw) || raw.length === 0) return null;
    const segments: WordSegment[] = [];
    for (const seg of raw) {
      if (!Array.isArray(seg) || seg.length < 3) return null;
      const [word, startMs, endMs] = seg.map(Number);
      if (![word, startMs, endMs].every(Number.isFinite)) return null;
      segments.push({ word, startMs, endMs });
    }
    return segments;
  } catch { return null; }
}

export type Name99 = { number: number; name: string; transliteration: string; meaning: string };
export async function fetchNames(): Promise<Name99[]> {
  const j = await cached<any>('alqiraa:names99', 'https://api.aladhan.com/v1/asmaAlHusna', 1000*60*60*24*90);
  if (!Array.isArray(j?.data)) throw new Error('Names unavailable');
  return j.data
    .filter((n: any) => n && Number.isInteger(n.number) && typeof n.name === 'string')
    .map((n: any) => ({
      number: n.number, name: n.name,
      transliteration: typeof n.transliteration === 'string' ? n.transliteration : '',
      meaning: typeof n.en?.meaning === 'string' ? n.en.meaning : '',
    }));
}

export type HijriDay = { gregorian: string; hijriDay: string; hijriMonth: string; hijriYear: string; weekday: string; fajr: string; maghrib: string };
export async function fetchHijriMonth(city: string, country: string, method: number, hYear: number, hMonth: number): Promise<HijriDay[]> {
  const j = await cached<any>(`alqiraa:hcal:${city}:${country}:${method}:${hYear}:${hMonth}`,
    `https://api.aladhan.com/v1/hijriCalendarByCity/${hYear}/${hMonth}?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=${method}`,
    1000*60*60*24*7);
  return (Array.isArray(j?.data) ? j.data : [])
    .filter((d: any) => d?.date?.hijri && d?.timings)
    .map((d: any) => ({
      gregorian: d.date.readable ?? '', hijriDay: String(d.date.hijri.day ?? ''),
      hijriMonth: d.date.hijri.month?.en ?? '',
      hijriYear: String(d.date.hijri.year ?? ''), weekday: d.date.hijri.weekday?.en ?? '',
      fajr: d.timings.Fajr ?? '', maghrib: d.timings.Maghrib ?? '',
    }));
}

export async function fetchJuzSurahs(juz: number): Promise<number[]> {
  const j = await cached<any>(`alqiraa:juz:${juz}`, `https://api.alquran.cloud/v1/juz/${juz}/quran-uthmani`);
  const set = new Set<number>();
  Object.keys(j.data?.surahs ?? {}).forEach(k => { const n = Number(k); if (n >= 1 && n <= 114) set.add(n); });
  return [...set].sort((a, b) => a - b);
}

/** First ayah on a Madani mushaf page (1-604) — for "go to page". */
export async function fetchPageStart(page: number): Promise<{ surah: number; ayah: number }> {
  if (!Number.isInteger(page) || page < 1 || page > 604) throw new Error('page not found');
  const j = await cached<any>(`alqiraa:page:${page}`,
    `https://api.alquran.cloud/v1/page/${page}/quran-uthmani`,
    1000 * 60 * 60 * 24 * 90);
  const first = j.data?.ayahs?.[0];
  if (!first?.surah?.number || !Number.isInteger(first.numberInSurah)) throw new Error('page not found');
  return { surah: first.surah.number, ayah: first.numberInSurah };
}

export type SurahInfo = { short: string; text: string; source: string };
/** About-this-surah (name, revelation, themes) — Quran.com chapter
 *  info, Maududi's Tafhim introduction, credited in the UI. */
export async function fetchSurahInfo(surah: number): Promise<SurahInfo> {
  const j = await cached<any>(`alqiraa:surahinfo:${surah}`,
    `https://api.quran.com/api/v4/chapters/${surah}/info?language=en`,
    1000 * 60 * 60 * 24 * 90);
  const info = j.chapter_info ?? {};
  return {
    short: stripHtml(info.short_text ?? ''),
    text: stripHtml(info.text ?? ''),
    source: typeof info.source === 'string' ? info.source : '',
  };
}
