/**
 * On-device prayer calculation (P0-1/P0-2).
 *
 * Uses the `adhan` package (MIT, batoulapps/adhan-js) — pure JS, works in
 * Expo Go, no network. When the user's coordinates are known, prayer times
 * are calculated here and the coordinates never leave the phone. The
 * Aladhan API is only used as a city-name fallback (see src/api.ts), which
 * sends a city/country string, never precise GPS.
 */
import {
  CalculationMethod, CalculationParameters, Coordinates, HighLatitudeRule,
  Madhab, PolarCircleResolution, PrayerTimes, Qibla, SunnahTimes,
} from 'adhan';
import { formatHHMMInZone, resolveTimeZone } from './region';

export type PrayerName = 'Fajr' | 'Sunrise' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';
/** The five obligatory prayers (alerts/tracker rows; Sunrise is a marker). */
export type ObligatoryPrayer = Exclude<PrayerName, 'Sunrise'>;

export type MadhabSetting = 'standard' | 'hanafi';
export type HighLatitudeSetting =
  | 'recommended' | 'middleofthenight' | 'seventhofthenight' | 'twilightangle';
export type TimeFormatSetting = '12h' | '24h';
export type PrayerAdjustments = Record<PrayerName, number>;

export const DEFAULT_ADJUSTMENTS: PrayerAdjustments = {
  Fajr: 0, Sunrise: 0, Dhuhr: 0, Asr: 0, Maghrib: 0, Isha: 0,
};

export type PrayerCalcOptions = {
  /** Aladhan-compatible method id (see METHODS in src/store.tsx). */
  method: number;
  madhab: MadhabSetting;
  highLatitude: HighLatitudeSetting;
  adjustments: PrayerAdjustments;
  /** IANA timezone of the place (wall-clock display + Hijri date).
   *  Defaults to the phone's — correct when GPS-synced, wrong for a
   *  manual city elsewhere, which is why the place stores its own. */
  timeZone?: string;
};

export const DEFAULT_CALC_OPTIONS: PrayerCalcOptions = {
  method: 3, madhab: 'standard', highLatitude: 'twilightangle',
  adjustments: DEFAULT_ADJUSTMENTS,
};

/**
 * Map Aladhan method ids to adhan calculation parameters. Ids are kept
 * stable with the values already stored in user settings / used by the
 * city fallback API:
 *   1 Karachi · 2 ISNA · 3 MWL · 4 Umm Al-Qura · 5 Egyptian · 7 Tehran
 *   9 Kuwait · 10 Qatar · 11 Singapore · 12 UOIF (France) · 13 Diyanet
 *   15 Moonsighting Committee · 16 Dubai (UAE) · 17 JAKIM (Malaysia)
 *   18 Tunisia · 19 Algeria · 20 Indonesia · 21 Morocco · 22 Portugal
 *   23 Jordan · 8 Gulf · 14 Russia · 0 Shia Ithna-Ansari
 * Methods without an adhan preset are built as custom angles (the
 * published Fajr/Isha angles for that authority).
 * Unknown ids fall back to Muslim World League rather than failing.
 */
function methodParameters(method: number): CalculationParameters {
  switch (method) {
    case 1: return CalculationMethod.Karachi();
    case 2: return CalculationMethod.NorthAmerica();
    case 4: return CalculationMethod.UmmAlQura();
    case 5: return CalculationMethod.Egyptian();
    case 7: return CalculationMethod.Tehran();
    case 9: return CalculationMethod.Kuwait();
    case 10: return CalculationMethod.Qatar();
    case 11: return CalculationMethod.Singapore();
    case 12: return new CalculationParameters('Other', 12, 12);
    case 13: return CalculationMethod.Turkey();
    case 15: return CalculationMethod.MoonsightingCommittee();
    case 16: return CalculationMethod.Dubai();
    case 0: return new CalculationParameters('Other', 16, 14, 0, 4); // Ithna-Ansari Maghrib angle 4°
    case 8: { const g = new CalculationParameters('Other', 19.5, 0); g.ishaInterval = 90; return g; }
    case 14: return new CalculationParameters('Other', 16, 15);
    case 17: return new CalculationParameters('Other', 20, 18);
    case 18: return new CalculationParameters('Other', 18, 18);
    case 19: return new CalculationParameters('Other', 18, 17);
    case 20: return new CalculationParameters('Other', 20, 18);
    case 21: return new CalculationParameters('Other', 19, 17);
    case 22: return new CalculationParameters('Other', 18, 17);
    case 23: return new CalculationParameters('Other', 18, 18);
    case 3:
    default: return CalculationMethod.MuslimWorldLeague();
  }
}

export type ComputedPrayerDay = {
  /** Exact local Date per prayer (adjustments already applied). */
  times: Record<PrayerName, Date>;
  /** "HH:MM" 24h strings — the shape the rest of the app already consumes. */
  timings: Record<PrayerName, string>;
  sunnah: {
    /** Middle of the night (Maghrib → Fajr midpoint). */
    middleOfNight: Date;
    /** Start of the last third of the night — Tahajjud time tonight. */
    tahajjud: Date;
    /** Duha begins shortly after sunrise; +15 min is the common convention. */
    duha: Date;
  };
};

const clampAdjustment = (n: number) =>
  Math.max(-60, Math.min(60, Math.round(Number.isFinite(n) ? n : 0)));

/** True only for a real place on Earth — NaN/out-of-range coords make
 *  adhan produce Invalid Dates, which used to render as "NaN:NaN". */
export function isValidCoords(
  coords: { latitude: number; longitude: number } | null | undefined,
): coords is { latitude: number; longitude: number } {
  return !!coords
    && Number.isFinite(coords.latitude) && Number.isFinite(coords.longitude)
    && Math.abs(coords.latitude) <= 90 && Math.abs(coords.longitude) <= 180;
}

const HIGH_LATITUDE_RULES: HighLatitudeSetting[] = [
  'recommended', 'middleofthenight', 'seventhofthenight', 'twilightangle',
];

function computePrayerDayUncached(
  coords: { latitude: number; longitude: number },
  date: Date,
  opts: PrayerCalcOptions,
): ComputedPrayerDay {
  if (!isValidCoords(coords)) throw new Error('Invalid coordinates');
  const when = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const options: PrayerCalcOptions = { ...DEFAULT_CALC_OPTIONS, ...(opts ?? {}) };
  const coordinates = new Coordinates(coords.latitude, coords.longitude);
  const params = methodParameters(options.method);
  params.madhab = options.madhab === 'hanafi' ? Madhab.Hanafi : Madhab.Shafi;
  // A corrupt/legacy stored value here makes adhan throw an opaque
  // error; whitelist it and fall back to the default rule.
  const highLatitude = HIGH_LATITUDE_RULES.includes(options.highLatitude)
    ? options.highLatitude : DEFAULT_CALC_OPTIONS.highLatitude;
  params.highLatitudeRule = highLatitude === 'recommended'
    ? HighLatitudeRule.recommended(coordinates)
    : highLatitude;
  // Inside the polar circles the sun may not rise or set for weeks
  // (Tromsø in June/December): adhan's default "Unresolved" yields
  // Invalid Dates and SunnahTimes then throws, taking the whole
  // prayer screen + notification schedule down. AqrabBalad (times of
  // the nearest place where the sun does rise/set) is the widely
  // followed resolution and only ever engages in polar day/night.
  params.polarCircleResolution = PolarCircleResolution.AqrabBalad;
  // Umm Al-Qura Isha is Maghrib + 90 min, but + 120 min in Ramadan.
  // adhan's preset is a flat 90, so Ramadan evenings were 30 min
  // early on-device (and disagreed with the city fallback).
  if (options.method === 4 && hijriFromDate(when, options.timeZone)?.monthNumber === 9) {
    params.ishaInterval = 120;
  }
  const adj = { ...DEFAULT_ADJUSTMENTS, ...(options.adjustments ?? {}) };
  params.adjustments = {
    fajr: clampAdjustment(adj.Fajr),
    sunrise: clampAdjustment(adj.Sunrise),
    dhuhr: clampAdjustment(adj.Dhuhr),
    asr: clampAdjustment(adj.Asr),
    maghrib: clampAdjustment(adj.Maghrib),
    isha: clampAdjustment(adj.Isha),
  };

  // adhan works in the device's local timezone for the given calendar date.
  const day = new Date(when.getFullYear(), when.getMonth(), when.getDate());
  const pt = new PrayerTimes(coordinates, day, params);
  const sunnah = new SunnahTimes(pt);

  const times: Record<PrayerName, Date> = {
    Fajr: pt.fajr, Sunrise: pt.sunrise, Dhuhr: pt.dhuhr,
    Asr: pt.asr, Maghrib: pt.maghrib, Isha: pt.isha,
  };
  if (Object.values(times).some(t => !Number.isFinite(t.getTime()))) {
    throw new Error('Prayer times could not be calculated for this place');
  }
  // Wall-clock strings in the PLACE's timezone: the instants above are
  // absolute, but "Fajr 05:34" must read as it does in Makkah even
  // when the phone (or a manual-city user) is in Dublin.
  const tz = resolveTimeZone(options.timeZone);
  const timings = Object.fromEntries(
    (Object.entries(times) as [PrayerName, Date][]).map(([k, v]) => [k, formatHHMMInZone(v, tz)]),
  ) as Record<PrayerName, string>;

  return {
    times,
    timings,
    sunnah: {
      middleOfNight: sunnah.middleOfTheNight,
      tahajjud: sunnah.lastThirdOfTheNight,
      duha: new Date(pt.sunrise.getTime() + 15 * 60_000),
    },
  };
}

/* v32: memoised — Home, Prayer, calendar, Ramadan and the 30-day
 * notification schedule all ask for the same days. Keyed by rounded
 * coords + calendar date + options; small LRU, results treated as
 * read-only by callers. */
const prayerDayCache = new Map<string, ComputedPrayerDay>();
export function computePrayerDay(
  coords: { latitude: number; longitude: number },
  date: Date,
  opts: PrayerCalcOptions,
): ComputedPrayerDay {
  const when = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const key = [
    coords?.latitude?.toFixed(4), coords?.longitude?.toFixed(4),
    when.getFullYear(), when.getMonth(), when.getDate(),
    JSON.stringify(opts ?? {}),
  ].join('|');
  const hit = prayerDayCache.get(key);
  if (hit) { prayerDayCache.delete(key); prayerDayCache.set(key, hit); return hit; }
  const result = computePrayerDayUncached(coords, date, opts);
  prayerDayCache.set(key, result);
  if (prayerDayCache.size > 96) {
    const oldest = prayerDayCache.keys().next().value;
    if (oldest !== undefined) prayerDayCache.delete(oldest);
  }
  return result;
}

/** Qibla bearing in degrees clockwise from true north — computed locally.
 *  NaN for invalid coords (callers must treat it as "unknown", never
 *  render it); otherwise normalised to [0, 360). */
export function qiblaBearing(coords: { latitude: number; longitude: number }): number {
  if (!isValidCoords(coords)) return NaN;
  const deg = Qibla(new Coordinates(coords.latitude, coords.longitude));
  return Number.isFinite(deg) ? ((deg % 360) + 360) % 360 : NaN;
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

const pad = (n: number) => String(n).padStart(2, '0');

/** Canonical internal form: 24h "HH:MM". Display formatting is separate.
 *  Invalid dates format as '' rather than "NaN:NaN". */
export function toHHMM(d: Date): string {
  if (!(d instanceof Date) || !Number.isFinite(d.getTime())) return '';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatTime(d: Date, format: TimeFormatSetting): string {
  if (!(d instanceof Date) || !Number.isFinite(d.getTime())) return '';
  if (format === '24h') return toHHMM(d);
  const h24 = d.getHours();
  const suffix = h24 < 12 ? 'AM' : 'PM';
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h}:${pad(d.getMinutes())} ${suffix}`;
}

/** Format an internal "HH:MM" (possibly with trailing zone text) for display. */
export function formatTiming(timing: string | undefined, format: TimeFormatSetting): string {
  if (!timing || typeof timing !== 'string') return '';
  const m = timing.match(/(\d{1,2}):(\d{2})/);
  if (!m) return '';
  const h = Number(m[1]); const min = Number(m[2]);
  // "25:70" from a malformed payload must not silently roll over to
  // 02:10 the next day via Date arithmetic.
  if (h > 23 || min > 59) return '';
  const d = new Date();
  d.setHours(h, min, 0, 0);
  return formatTime(d, format);
}

/* ------------------------------------------------------------------ */
/* Hijri date — local via Intl islamic calendar, no network.           */
/* ------------------------------------------------------------------ */

export type HijriDate = {
  day: string; monthEn: string; monthAr: string; year: string; weekdayEn: string;
  /** Numeric fields (month 1–12) so callers never parse month names —
   *  "Rabiʻ II" vs "Rabi al-thani" string matching misfires. Optional
   *  in the type for older object literals; hijriFromDate always sets
   *  them. */
  dayNumber?: number; monthNumber?: number; yearNumber?: number;
};

/**
 * Returns null when the runtime's Intl lacks the islamic calendar (the
 * resolved calendar silently falls back to gregory) so callers can use
 * their fallback instead of showing a wrong "Hijri" date.
 *
 * Uses islamic-umalqura (the Saudi civil calendar Aladhan and most
 * printed calendars follow) when available: the plain 'islamic'
 * arithmetic calendar drifts a day away from it for much of the year,
 * which made the Hijri date jump depending on which code path
 * (on-device vs city fallback) produced it.
 */
export function hijriFromDate(date: Date, timeZone?: string): HijriDate | null {
  const tz = timeZone ? resolveTimeZone(timeZone) : undefined;
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return null;
  for (const calendar of ['islamic-umalqura', 'islamic']) {
    try {
      const en = new Intl.DateTimeFormat(`en-u-ca-${calendar}`, {
        day: 'numeric', month: 'long', year: 'numeric', weekday: 'long',
        ...(tz ? { timeZone: tz } : {}),
      });
      if (!en.resolvedOptions().calendar.startsWith('islamic')) continue;
      const parts = Object.fromEntries(
        en.formatToParts(date).map(p => [p.type, p.value]),
      );
      const numeric = Object.fromEntries(
        new Intl.DateTimeFormat(`en-u-ca-${calendar}`, {
          day: 'numeric', month: 'numeric', year: 'numeric',
          ...(tz ? { timeZone: tz } : {}),
        }).formatToParts(date).map(p => [p.type, p.value]),
      );
      const dayNumber = Number(String(numeric.day ?? '').replace(/[^\d]/g, ''));
      const monthNumber = Number(String(numeric.month ?? '').replace(/[^\d]/g, ''));
      const yearNumber = Number(String(numeric.year ?? '').replace(/[^\d]/g, ''));
      if (!parts.day || !parts.month || !parts.year) continue;
      if (!(dayNumber >= 1 && dayNumber <= 30)
        || !(monthNumber >= 1 && monthNumber <= 12) || !(yearNumber > 0)) continue;
      let monthAr = '';
      try {
        monthAr = new Intl.DateTimeFormat(`ar-u-ca-${calendar}`, { month: 'long', ...(tz ? { timeZone: tz } : {}) }).format(date);
      } catch { /* Arabic month is decorative; English still works */ }
      return {
        day: String(dayNumber),
        monthEn: parts.month,
        monthAr,
        year: String(yearNumber),
        weekdayEn: parts.weekday ?? '',
        dayNumber, monthNumber, yearNumber,
      };
    } catch { /* try the next calendar variant */ }
  }
  return null;
}
