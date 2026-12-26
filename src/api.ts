import { currentLanguage, localeTag } from './i18n';
import AsyncStorage from './storage';
import { Directory, File, Paths } from 'expo-file-system';
import { readLocalSurah } from './downloads';
import { fetchWithTimeout, isOnline } from './net';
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
 *  at once on a cold start). Subscribers keep their own cancel
 *  signal: cancelling rejects that caller immediately, and the
 *  shared fetch is aborted only once every subscriber has cancelled
 *  (a subscriber with no signal keeps it alive). */
type InFlight = {
  promise: Promise<unknown>;
  controller: AbortController;
  subscribers: Set<AbortSignal>;
  unsignalled: boolean;
};
const inFlight = new Map<string, InFlight>();
/** In-memory layer: repeat reads skip AsyncStorage + JSON.parse. */
const memCache = new Map<string,{t:number;v:unknown}>();

const abortErr = (): Error => {
  const e = new Error('Aborted'); e.name = 'AbortError'; return e;
};
const safeValid = (valid: ((j: any) => boolean) | undefined, j: unknown): boolean => {
  if (!valid) return j != null;
  try { return !!valid(j); } catch { return false; }
};

/** Join a shared job honouring this caller's cancel signal. */
function joinJob<T>(job: InFlight, signal?: AbortSignal): Promise<T> {
  if (!signal) { job.unsignalled = true; return job.promise as Promise<T>; }
  if (signal.aborted) return Promise.reject(abortErr());
  job.subscribers.add(signal);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      if (!job.unsignalled
        && [...job.subscribers].every(sig => sig.aborted)) {
        job.controller.abort();
      }
      reject(abortErr());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    (job.promise as Promise<T>).then(
      v => { signal.removeEventListener('abort', onAbort); resolve(v); },
      e => { signal.removeEventListener('abort', onAbort); reject(e); },
    );
  });
}

/**
 * Cache-first GET with shape validation BEFORE anything is
 * persisted (and on every read): a malformed/error-shaped 200 is
 * never stored, a poisoned entry is evicted and refetched, and the
 * offline stale fallback is bounded in age and must also validate —
 * stale beats nothing, but not forever and not when corrupt.
 *
 * Stale-while-revalidate: every payload cached here is static per
 * key (surah/ayah/tafsir text, a dated prayer day whose key carries
 * the date and calc options), so a stale-but-valid entry is served
 * IMMEDIATELY and refreshed in the background (deduped through the
 * same in-flight map, throttled after a failed attempt) instead of
 * making the screen wait on the network to show what it already
 * has. The next read gets the refreshed copy. With no usable cache
 * and a definitively-offline device, fail fast rather than sitting
 * out the fetch timeout — callers already have offline fallbacks
 * (bundled surah metadata, partial Ask answers, retry states).
 */
/** Last background-refresh attempt per key, so a failing upstream
 *  is retried at most once a minute per key, not on every screen. */
const bgRefreshAt = new Map<string, number>();
const BG_REFRESH_MIN_INTERVAL_MS = 60 * 1000;

async function cached<T>(
  key: string, url: string, ttlMs = 1000 * 60 * 60 * 24 * 7,
  valid?: (j: any) => boolean, signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) throw abortErr();
  const now = Date.now();
  const staleLimitMs = Math.min(
    Math.max(ttlMs * 4, 1000 * 60 * 60 * 24 * 7), 1000 * 60 * 60 * 24 * 180);
  let stale: { t: number; v: T } | null = null;
  const consider = (entry: { t: number; v: unknown } | null): T | undefined => {
    if (!entry) return undefined;
    // A timestamp in the future (clock change) is not "fresh forever".
    if (entry.t > now || !safeValid(valid, entry.v)) {
      memCache.delete(key);
      AsyncStorage.removeItem(key).catch(() => {});
      return undefined;
    }
    if (now - entry.t < ttlMs) return entry.v as T;
    if (now - entry.t <= staleLimitMs) stale = entry as { t: number; v: T };
    else AsyncStorage.removeItem(key).catch(() => {}); // too old to serve
    return undefined;
  };

  /** Start (or join) the one shared fetch for this key. A stale
   *  fallback rides along for foreground callers; background
   *  refreshes simply keep the stale copy on failure. */
  const startFetch = (): InFlight => {
    const existing = inFlight.get(key);
    if (existing && !existing.controller.signal.aborted) return existing;
    const controller = new AbortController();
    const fallback = stale;
    const job: InFlight = {
      controller, subscribers: new Set(), unsignalled: false,
      promise: (async (): Promise<T> => {
        try {
          const res = await fetchWithTimeout(url, { timeoutMs: 12000, signal: controller.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const json = await res.json();
          if (!safeValid(valid, json)) throw new Error('Response did not load in full');
          if (memCache.size > 120) memCache.clear();
          const t = Date.now();
          memCache.set(key, { t, v: json });
          AsyncStorage.setItem(key, JSON.stringify({ t, v: json })).catch(() => {});
          return json as T;
        } catch (e) {
          // Cancelled by every subscriber: no stale consolation prize.
          if (controller.signal.aborted) throw e;
          if (fallback) return fallback.v;
          throw e;
        }
      })().finally(() => { if (inFlight.get(key) === job) inFlight.delete(key); }),
    };
    inFlight.set(key, job);
    return job;
  };

  /** Serve stale now; refresh behind the caller's back. The refresh
   *  is unsignalled — the caller already has its answer, so its
   *  cancel signal must not kill the refresh for everyone else. */
  const serveStale = (): T => {
    const value = (stale as { v: T }).v;
    if (isOnline() && !inFlight.has(key)
      && now - (bgRefreshAt.get(key) ?? 0) >= BG_REFRESH_MIN_INTERVAL_MS) {
      if (bgRefreshAt.size > 120) bgRefreshAt.clear();
      bgRefreshAt.set(key, now);
      const job = startFetch();
      job.unsignalled = true; // a later joiner cancelling must not kill it
      job.promise.catch(() => { /* stale stays; retried later */ });
    }
    return value;
  };

  const fromMem = consider(memCache.get(key) ?? null);
  if (fromMem !== undefined) return fromMem;
  // Memory already holds a usable stale copy: no disk read, no wait.
  if (stale) return serveStale();
  const hit = await readCache<T>(key);
  if (hit) memCache.set(key, hit);
  const fromDisk = consider(hit);
  if (fromDisk !== undefined) return fromDisk;
  if (stale) return serveStale();

  // Nothing usable cached: offline means fail now, not in 12s.
  // isOnline() is only false on a definitive NetInfo "no connection"
  // (unknown-at-launch counts as online), so this cannot strand a
  // connected user. An in-flight fetch started while online is
  // still joined — it may yet land.
  if (!isOnline() && !inFlight.has(key)) throw new Error('offline');
  return joinJob<T>(startFetch(), signal);
}

/** cached() with a required shape validator (see cached). */
async function cachedValid<T>(
  key: string, url: string, valid: (j: any) => boolean, ttlMs?: number,
): Promise<T> {
  return cached<T>(key, url, ttlMs, valid);
}

export function clearApiCaches(){
  memCache.clear();
  bgRefreshAt.clear();
  inFlight.forEach(job => job.controller.abort());
  inFlight.clear();
}

/* Shared shape helpers for response mappers: remote JSON is never
 * trusted to match its TypeScript type. */
const isObj = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const asStr = (v: unknown, max = 1000): string =>
  typeof v === 'string' ? v.slice(0, max) : '';
const isIntIn = (v: unknown, lo: number, hi: number): boolean =>
  Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
/** A timings-style record: string values only, bounded size. */
function asStringRecord(v: unknown, maxKeys = 20, maxLen = 64): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObj(v)) return out;
  for (const [k, val] of Object.entries(v).slice(0, maxKeys)) {
    if (typeof val === 'string') out[k.slice(0, 32)] = val.slice(0, maxLen);
  }
  return out;
}
const validStringRecord = (v: unknown): boolean =>
  isObj(v) && Object.keys(v).length <= 20
  && Object.values(v).every(x => typeof x === 'string' && x.length <= 64);

const validSurahList = (j: any) => Array.isArray(j?.data) && j.data.length === 114
  && j.data.every((x: any, i: number) => isObj(x) && x.number === i + 1
    && typeof x.name === 'string' && x.name.length <= 200
    && typeof x.englishName === 'string' && x.englishName.length <= 200
    && typeof x.englishNameTranslation === 'string'
    && typeof x.revelationType === 'string'
    && isIntIn(x.numberOfAyahs, 1, 286));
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
  const surahs: SurahMeta[] = (j.data as any[]).slice(0, 114)
    .filter((x: any) => isObj(x) && isIntIn(x.number, 1, 114)
      && typeof x.name === 'string' && typeof x.englishName === 'string'
      && typeof x.englishNameTranslation === 'string'
      && typeof x.revelationType === 'string'
      && isIntIn(x.numberOfAyahs, 1, 286))
    .map((x: any) => ({
      number: x.number, name: asStr(x.name, 200),
      englishName: asStr(x.englishName, 200),
      englishNameTranslation: asStr(x.englishNameTranslation, 200),
      revelationType: asStr(x.revelationType, 64),
      numberOfAyahs: x.numberOfAyahs,
    }));
  if (surahs.length !== 114) throw new Error('Surah list incomplete');
  return surahs;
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
    return Array.isArray(ar?.ayahs) && ar.ayahs.length > 0 && ar.number === n
      && ar.ayahs.length === ar.numberOfAyahs && ar.ayahs.length <= 286
      && typeof ar.name === 'string' && typeof ar.englishName === 'string'
      && typeof ar.englishNameTranslation === 'string'
      && typeof ar.revelationType === 'string'
      && Array.isArray(en?.ayahs) && en.ayahs.length === ar.ayahs.length
      && !ar.ayahs.some((a: any, i: number) =>
        a?.numberInSurah !== i + 1 || typeof a?.text !== 'string' || !a.text
        || a.text.length > 10000 || !isIntIn(a?.number, 1, 6236)
        || !isIntIn(a?.juz, 1, 30)
        || typeof en.ayahs[i]?.text !== 'string'
        || en.ayahs[i].text.length > 10000);
  };
  const j = await cachedValid<any>(`alqiraa:surah:v2:${n}:${translation}`, url, validSurah);
  const [ar, en] = j.data;
  const ayahs: Ayah[] = ar.ayahs.map((a: any, i: number) => ({
    number: a.number,
    numberInSurah: a.numberInSurah,
    arabic: a.text,
    translation: asStr(en.ayahs[i]?.text, 10000),
    juz: isIntIn(a.juz, 1, 30) ? a.juz : 1,
    page: isIntIn(a.page, 1, 604) ? a.page : undefined,
  }));
  return {
    meta: {
      number: ar.number, name: asStr(ar.name, 200),
      englishName: asStr(ar.englishName, 200),
      englishNameTranslation: asStr(ar.englishNameTranslation, 200),
      revelationType: asStr(ar.revelationType, 64),
      numberOfAyahs: ar.numberOfAyahs,
    },
    ayahs,
  };
}

export async function fetchAyah(globalNumber: number, translation: string): Promise<{ arabic: string; translation: string; surahName: string; surahNumber: number; numberInSurah: number }> {
  const url = `https://api.alquran.cloud/v1/ayah/${globalNumber}/editions/quran-uthmani,${translation}`;
  const j = await cachedValid<any>(`alqiraa:ayah:${globalNumber}:${translation}`, url, (x: any) => {
    const [a, e] = Array.isArray(x?.data) ? x.data : [];
    return typeof a?.text === 'string' && a.text.length <= 10000
      && typeof e?.text === 'string' && e.text.length <= 10000
      && typeof a?.surah?.englishName === 'string'
      && isIntIn(a?.surah?.number, 1, 114)
      && isIntIn(a?.numberInSurah, 1, 286);
  });
  const [ar, en] = j.data;
  return { arabic: ar.text, translation: en.text, surahName: asStr(ar.surah.englishName, 200), surahNumber: ar.surah.number, numberInSurah: ar.numberInSurah };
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
  const j = await cached<any>(key, url, 1000 * 60 * 60 * 12, (x: any) => {
    const d = x?.data;
    return validStringRecord(d?.timings)
      && typeof d.timings.Fajr === 'string' && typeof d.timings.Maghrib === 'string'
      && isObj(d?.date?.hijri) && typeof d.date.readable === 'string'
      && isObj(d?.meta) && typeof d.meta.timezone === 'string'
      && d.meta.timezone.length <= 64
      && Number.isFinite(d.meta.latitude) && Math.abs(d.meta.latitude) <= 90
      && Number.isFinite(d.meta.longitude) && Math.abs(d.meta.longitude) <= 180;
  });
  const d = j?.data;
  if (!isObj(d?.timings) || !isObj(d?.date?.hijri) || !isObj(d?.meta)) {
    throw new Error('Prayer times unavailable');
  }
  const timings = asStringRecord(d.timings);
  const sunrise = (timings.Sunrise ?? '').match(/(\d{1,2}):(\d{2})/);
  const duha = sunrise
    ? toHHMM(new Date(2000, 0, 1, Number(sunrise[1]), Number(sunrise[2]) + 15))
    : undefined;
  return {
    timings,
    // Prefer the local Hijri date for consistency with the device path.
    hijri: hijriFromDate(date, asStr(d.meta.timezone, 64)) ?? {
      day: asStr(String(d.date.hijri.day ?? ''), 8),
      monthEn: asStr(d.date.hijri.month?.en, 64),
      monthAr: asStr(d.date.hijri.month?.ar, 64),
      year: asStr(String(d.date.hijri.year ?? ''), 8),
      weekdayEn: asStr(d.date.hijri.weekday?.en, 64),
    },
    readable: asStr(d.date.readable, 64),
    latitude: d.meta.latitude, longitude: d.meta.longitude,
    timezone: asStr(d.meta.timezone, 64),
    source: 'city',
    sunnah: timings.Lastthird ? {
      tahajjud: timings.Lastthird.slice(0, 5),
      middleOfNight: (timings.Midnight ?? '').slice(0, 5),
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
    (x: any) => Array.isArray(x?.data) && x.data.length >= 1 && x.data.length <= 31
      && x.data.every((d: any) => isObj(d) && validStringRecord(d.timings)
        && isObj(d.date?.gregorian)),
  );
  const out: Record<string, Record<string, string>> = {};
  for (const d of (Array.isArray(j?.data) ? j.data : []).slice(0, 31)) {
    if (!isObj(d)) continue;
    const g = d.date?.gregorian;
    if (!isObj(g) || !isIntIn(g.month?.number, 1, 12)
      || !isIntIn(Number(g.day), 1, 31) || !isIntIn(Number(g.year), 1900, 2200)) continue;
    out[`${Number(g.year)}-${g.month.number}-${Number(g.day)}`] =
      asStringRecord(d.timings);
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
    if (!surah || typeof surah.e !== 'string' || surah.e.length > 200
      || typeof surah.a !== 'string' || surah.a.length > 200
      || !Array.isArray(surah.t) || surah.t.length === 0
      || surah.t.length > 286) return null;
    for (let a = 0; a < surah.t.length; a++) {
      const text = surah.t[a];
      if (typeof text !== 'string' || !text || text.length > 10000) return null;
      const normalized = normalizeArabicForSearch(text);
      entries.push({
        number: entries.length + 1,
        text,
        surahNumber: s + 1,
        surahName: surah.e,
        surahNameArabic: surah.a,
        numberInSurah: a + 1,
        page: isIntIn(surah.p?.[a], 1, 604) ? (surah.p[a] as number) : undefined,
        juz: isIntIn(surah.j?.[a], 1, 30) ? (surah.j[a] as number) : undefined,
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
    // Real index is ~2 MB; anything far larger is corrupt/hostile
    // and must not be read whole into memory.
    if (!file.exists || file.size === 0 || file.size > 20 * 1024 * 1024) {
      if (file.exists && file.size > 20 * 1024 * 1024) file.delete();
      return null;
    }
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
  // No stored index (checked by the caller) and definitively
  // offline: fail now so search falls back immediately instead of
  // sitting out the long download timeout.
  if (!isOnline()) throw new Error('offline');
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
          || typeof a?.text !== 'string' || !a.text || a.text.length > 10000)) {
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

/** Repeat searches (history/suggested chips, Ask re-asks) share one
 *  in-flight request and reuse the result briefly instead of
 *  re-hammering the free API; failures are never cached. */
const searchCache = new Map<string, { t: number; v: SearchMatch[] }>();
const searchInFlight = new Map<string, Promise<SearchMatch[]>>();
const SEARCH_CACHE_TTL_MS = 1000 * 60 * 10;

async function searchOnline(q: string, translation: string): Promise<SearchMatch[]> {
  const arabic = hasArabic(q);
  const edition = arabic ? 'quran-uthmani' : translation;
  const cacheKey = `${edition}:${q.trim().toLowerCase()}`;
  const hit = searchCache.get(cacheKey);
  if (hit && Date.now() - hit.t < SEARCH_CACHE_TTL_MS) return hit.v;
  const existing = searchInFlight.get(cacheKey);
  if (existing) return existing;
  if (!isOnline()) {
    // Offline: an expired-but-real result beats an error, and with
    // nothing cached fail fast instead of timing out (Ask then
    // answers from its local duas / offline index right away).
    if (hit) return hit.v;
    throw new Error('offline');
  }
  const job = (async (): Promise<SearchMatch[]> => {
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
    const matches = (Array.isArray(j?.data?.matches) ? j.data.matches : [])
      // At most one match per ayah can be real; cap before mapping.
      .slice(0, TOTAL_AYAHS)
      .filter((m: any) => isObj(m) && typeof m.text === 'string'
        && m.text.length <= 10000 && isIntIn(m.number, 1, TOTAL_AYAHS)
        && isIntIn(m.surah?.number, 1, 114) && isIntIn(m.numberInSurah, 1, 286))
      .map((m: any) => ({
        number: m.number,
        text: m.text,
        surahNumber: m.surah.number,
        surahName: typeof m.surah.englishName === 'string'
          ? m.surah.englishName.slice(0, 200) : `Surah ${m.surah.number}`,
        surahNameArabic: typeof m.surah.name === 'string'
          ? m.surah.name.slice(0, 200) : undefined,
        numberInSurah: m.numberInSurah,
        page: isIntIn(m.page, 1, 604) ? m.page : undefined,
        juz: isIntIn(m.juz, 1, 30) ? m.juz : undefined,
        arabic,
        highlights: arabic ? findArabicHighlights(m.text, queryNormalized) : undefined,
      }));
    if (searchCache.size > 50) searchCache.clear();
    searchCache.set(cacheKey, { t: Date.now(), v: matches });
    return matches;
  })().finally(() => {
    if (searchInFlight.get(cacheKey) === job) searchInFlight.delete(cacheKey);
  });
  searchInFlight.set(cacheKey, job);
  return job;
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

/** Strip tags in one linear scan (the old /<[^>]+>/g was quadratic
 *  on unterminated '<' runs in remote text), input capped first and
 *  non-strings treated as empty rather than crashing the mapper. */
const stripHtml = (input: unknown): string => {
  if (typeof input !== 'string') return '';
  const s = input.slice(0, 200000);
  let out = '';
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { out += s.slice(i); break; }
    out += s.slice(i, lt);
    const gt = s.indexOf('>', lt + 1);
    if (gt < 0) { out += s.slice(lt); break; } // unterminated: keep as text
    out += ' ';
    i = gt + 1;
  }
  return out
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
};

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
    `https://api.quran.com/api/v4/tafsirs/${id}/by_ayah/${surah}:${ayah}`,
    undefined,
    (x: any) => typeof x?.tafsir?.text === 'string'
      && x.tafsir.text.trim().length > 0 && x.tafsir.text.length <= 200000);
  return stripHtml(j?.tafsir?.text);
}

export type Word = { arabic: string; translation: string; transliteration: string };
export async function fetchWords(surah: number, ayah: number): Promise<Word[]> {
  const j = await cached<any>(`alqiraa:wbw:${surah}:${ayah}`,
    `https://api.quran.com/api/v4/verses/by_key/${surah}:${ayah}?words=true&word_fields=text_uthmani`,
    undefined,
    (x: any) => Array.isArray(x?.verse?.words)
      && x.verse.words.length >= 1 && x.verse.words.length <= 300
      && x.verse.words.every((w: any) => isObj(w)));
  return (Array.isArray(j?.verse?.words) ? j.verse.words : [])
    .slice(0, 300)
    .filter((w: any) => isObj(w) && w.char_type_name === 'word'
      && typeof (w.text_uthmani ?? w.text) === 'string')
    .map((w: any) => ({
      arabic: asStr(w.text_uthmani ?? w.text, 200),
      translation: asStr(w.translation?.text, 500),
      transliteration: asStr(w.transliteration?.text, 500),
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
      1000 * 60 * 60 * 24 * 30,
      (x: any) => Array.isArray(x?.audio_files) && x.audio_files.length <= 4
        && (x.audio_files.length === 0
          || (Array.isArray(x.audio_files[0]?.segments)
            && x.audio_files[0].segments.length <= 300)));
    const raw = j?.audio_files?.[0]?.segments;
    if (!Array.isArray(raw) || raw.length === 0) return null;
    const segments: WordSegment[] = [];
    for (const seg of raw.slice(0, 300)) {
      if (!Array.isArray(seg) || seg.length < 3) return null;
      const [word, startMs, endMs] = seg.slice(0, 3).map(Number);
      if (![word, startMs, endMs].every(Number.isFinite)
        || word < 0 || word > 300 || startMs < 0 || endMs < startMs
        || endMs > 1000 * 60 * 60) return null;
      segments.push({ word, startMs, endMs });
    }
    return segments;
  } catch { return null; }
}

export type Name99 = { number: number; name: string; transliteration: string; meaning: string };
export async function fetchNames(): Promise<Name99[]> {
  const j = await cached<any>('alqiraa:names99', 'https://api.aladhan.com/v1/asmaAlHusna',
    1000*60*60*24*90,
    (x: any) => Array.isArray(x?.data) && x.data.length >= 90 && x.data.length <= 120
      && x.data.every((n: any) => isObj(n) && isIntIn(n.number, 1, 99)
        && typeof n.name === 'string' && n.name.length <= 200));
  if (!Array.isArray(j?.data)) throw new Error('Names unavailable');
  return j.data.slice(0, 99)
    .filter((n: any) => isObj(n) && isIntIn(n.number, 1, 99)
      && typeof n.name === 'string')
    .map((n: any) => ({
      number: n.number, name: asStr(n.name, 200),
      transliteration: asStr(n.transliteration, 200),
      meaning: asStr(n.en?.meaning, 500),
    }));
}

export type HijriDay = { gregorian: string; hijriDay: string; hijriMonth: string; hijriYear: string; weekday: string; fajr: string; maghrib: string };
export async function fetchHijriMonth(city: string, country: string, method: number, hYear: number, hMonth: number): Promise<HijriDay[]> {
  const j = await cached<any>(`alqiraa:hcal:${city}:${country}:${method}:${hYear}:${hMonth}`,
    `https://api.aladhan.com/v1/hijriCalendarByCity/${hYear}/${hMonth}?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=${method}`,
    1000*60*60*24*7,
    (x: any) => Array.isArray(x?.data) && x.data.length >= 1 && x.data.length <= 31
      && x.data.every((d: any) => isObj(d) && isObj(d.date?.hijri)
        && validStringRecord(d.timings)));
  return (Array.isArray(j?.data) ? j.data : []).slice(0, 31)
    .filter((d: any) => isObj(d) && isObj(d.date?.hijri) && isObj(d.timings))
    .map((d: any) => ({
      gregorian: asStr(d.date.readable, 64),
      hijriDay: asStr(String(d.date.hijri.day ?? ''), 8),
      hijriMonth: asStr(d.date.hijri.month?.en, 64),
      hijriYear: asStr(String(d.date.hijri.year ?? ''), 8),
      weekday: asStr(d.date.hijri.weekday?.en, 64),
      fajr: asStr(d.timings.Fajr, 32), maghrib: asStr(d.timings.Maghrib, 32),
    }));
}

export async function fetchJuzSurahs(juz: number): Promise<number[]> {
  const j = await cached<any>(`alqiraa:juz:${juz}`,
    `https://api.alquran.cloud/v1/juz/${juz}/quran-uthmani`, undefined,
    (x: any) => isObj(x?.data?.surahs)
      && Object.keys(x.data.surahs).length >= 1
      && Object.keys(x.data.surahs).length <= 114);
  const set = new Set<number>();
  Object.keys(isObj(j?.data?.surahs) ? j.data.surahs : {}).slice(0, 114)
    .forEach(k => { const n = Number(k); if (isIntIn(n, 1, 114)) set.add(n); });
  return [...set].sort((a, b) => a - b);
}

/** First ayah on a Madani mushaf page (1-604) — for "go to page". */
export async function fetchPageStart(page: number): Promise<{ surah: number; ayah: number }> {
  if (!Number.isInteger(page) || page < 1 || page > 604) throw new Error('page not found');
  const j = await cached<any>(`alqiraa:page:${page}`,
    `https://api.alquran.cloud/v1/page/${page}/quran-uthmani`,
    1000 * 60 * 60 * 24 * 90,
    (x: any) => Array.isArray(x?.data?.ayahs)
      && x.data.ayahs.length >= 1 && x.data.ayahs.length <= 50
      && isIntIn(x.data.ayahs[0]?.surah?.number, 1, 114)
      && isIntIn(x.data.ayahs[0]?.numberInSurah, 1, 286));
  const first = Array.isArray(j?.data?.ayahs) ? j.data.ayahs[0] : undefined;
  if (!isIntIn(first?.surah?.number, 1, 114)
    || !isIntIn(first?.numberInSurah, 1, 286)) throw new Error('page not found');
  return { surah: first.surah.number, ayah: first.numberInSurah };
}

export type SurahInfo = { short: string; text: string; source: string };
/** About-this-surah (name, revelation, themes) — Quran.com chapter
 *  info, Maududi's Tafhim introduction, credited in the UI. */
export async function fetchSurahInfo(surah: number): Promise<SurahInfo> {
  const j = await cached<any>(`alqiraa:surahinfo:${surah}`,
    `https://api.quran.com/api/v4/chapters/${surah}/info?language=en`,
    1000 * 60 * 60 * 24 * 90,
    (x: any) => isObj(x?.chapter_info)
      && typeof x.chapter_info.short_text === 'string'
      && typeof x.chapter_info.text === 'string'
      && (x.chapter_info.short_text.trim().length > 0
        || x.chapter_info.text.trim().length > 0)
      && x.chapter_info.text.length <= 200000);
  const info = isObj(j?.chapter_info) ? j.chapter_info : {};
  return {
    short: stripHtml(info.short_text),
    text: stripHtml(info.text),
    source: asStr(info.source, 500),
  };
}
