/**
 * Worldwide region logic — pure, no React Native imports, unit-tested
 * by scripts/check-location.mjs.
 *
 * One saved place drives everything: prayer times, qibla, nearby
 * masjids/halal, Ramadan, Hijri calendar, notifications and reminders.
 * A place is coordinates + city/country + IANA timezone. The timezone
 * matters as much as the coordinates: solar maths yields an absolute
 * instant, but the wall-clock time a user reads ("Fajr 05:34") is that
 * instant in the *place's* timezone — which differs from the phone's
 * whenever a manual city is elsewhere, or the phone's clock has not
 * caught up after a flight. All conversions here go through Intl, so
 * DST transitions in both hemispheres are handled by the platform's
 * tz database, never by fixed offsets.
 */

export type CivilDate = { year: number; month: number; day: number };

/* Intl.DateTimeFormat construction is comparatively expensive and
 * zonedParts() sits in hot paths (every prayer row, and repeatedly
 * inside zonedWallToInstant's offset search), so formatters are
 * cached per timezone. Both caches are bounded — timezone strings
 * can come from saved/manual places, so they must not grow without
 * limit; the oldest entry is evicted first. */
const MAX_CACHED_ZONES = 32;
const zonedFormatters = new Map<string, Intl.DateTimeFormat>();
const validTimeZones = new Map<string, boolean>();

function evictOldest<K, V>(cache: Map<K, V>) {
  while (cache.size > MAX_CACHED_ZONES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function zonedFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = zonedFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23', weekday: 'short',
    });
    zonedFormatters.set(timeZone, fmt);
    evictOldest(zonedFormatters);
  }
  return fmt;
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  const cached = validTimeZones.get(tz);
  if (cached !== undefined) return cached;
  let valid: boolean;
  try {
    Intl.DateTimeFormat('en-GB', { timeZone: tz });
    valid = true;
  } catch {
    valid = false;
  }
  validTimeZones.set(tz, valid);
  evictOldest(validTimeZones);
  return valid;
}

export function deviceTimeZone(): string {
  try {
    // Deliberately not cached: a formatter's zone is fixed at
    // construction, and the phone's zone can change mid-session
    // (flight, manual clock change) — this must stay current.
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** The place's timezone when known and valid, else the phone's. */
export function resolveTimeZone(tz: string | null | undefined): string {
  return isValidTimeZone(tz) ? tz : deviceTimeZone();
}

type ZonedParts = CivilDate & { hour: number; minute: number; second: number; weekday: number };

const WEEKDAYS: Record<string, number> = {
  Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
};

/** Calendar/clock fields of an instant as seen in `timeZone`. */
export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const tz = resolveTimeZone(timeZone);
  const parts = Object.fromEntries(zonedFormatter(tz)
    .formatToParts(date).map(p => [p.type, p.value]));
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour) % 24, minute: Number(parts.minute),
    second: Number(parts.second), weekday: WEEKDAYS[parts.weekday] ?? 0,
  };
}

/** Today's calendar date in the place (may differ from the phone's). */
export function civilToday(timeZone: string, now = new Date()): CivilDate {
  const p = zonedParts(now, timeZone);
  return { year: p.year, month: p.month, day: p.day };
}

export function addCivilDays(date: CivilDate, days: number): CivilDate {
  const d = new Date(Date.UTC(date.year, date.month - 1, date.day + days, 12));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** Weekday (0=Sun..6=Sat) of a civil date — timezone-independent. */
export function civilWeekday(date: CivilDate): number {
  return new Date(Date.UTC(date.year, date.month - 1, date.day, 12)).getUTCDay();
}

/**
 * A Date whose *device-local* Y/M/D equals the civil date (noon, so no
 * DST edge can shift it). The solar library reads Y/M/D from the Date,
 * so this is how a place-local date is fed to it from any phone tz.
 */
export function civilDateToLocalDate(date: CivilDate): Date {
  return new Date(date.year, date.month - 1, date.day, 12, 0, 0, 0);
}

function zoneOffsetMs(timeZone: string, atMs: number): number {
  const p = zonedParts(new Date(atMs), timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(atMs / 1000) * 1000;
}

/**
 * Instant of a wall-clock time in a timezone. Two-pass offset lookup
 * so DST boundaries resolve correctly; a wall time inside the
 * spring-forward gap lands on the first valid instant after it, and
 * an ambiguous autumn time picks its first occurrence.
 */
export function zonedWallToInstant(
  date: CivilDate, hour: number, minute: number, timeZone: string,
): Date {
  const tz = resolveTimeZone(timeZone);
  const guess = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
  const wallMs = (ms: number) => ms + zoneOffsetMs(tz, ms);
  const cands = [-12, -2, 0, 2, 12].map(h => guess - zoneOffsetMs(tz, guess + h * 3600_000));
  const exact = [...new Set(cands)].filter(ms => wallMs(ms) === guess).sort((a,b)=>a-b);
  if (exact.length) return new Date(exact[0]); // ambiguous: first occurrence
  // Gap: first instant whose wall time reaches/passes the request.
  let lo = guess - 14 * 3600_000, hi = guess + 14 * 3600_000;
  while (hi - lo > 1000) { const mid = Math.floor((lo+hi)/2); if (wallMs(mid) >= guess) hi = mid; else lo = mid; }
  return new Date(hi);
}

/** "HH:MM" wall clock of an instant in the place's timezone. */
export function formatHHMMInZone(date: Date, timeZone: string): string {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return '';
  const p = zonedParts(date, timeZone);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Calculation method by region                                        */
/* ------------------------------------------------------------------ */

/**
 * The convention most masjids in each country actually publish.
 * Ids match METHODS in src/store.tsx. Only ever a suggestion applied
 * while "auto method" is on — a manual choice always wins and turns
 * auto off, so travelling never silently overrides the user's madhab
 * of calculation.
 */
const METHOD_BY_COUNTRY_CODE: Record<string, number> = {
  SA: 4, // Umm Al-Qura
  EG: 5, SD: 5, LY: 5, // Egyptian
  PK: 1, IN: 1, BD: 1, AF: 1, LK: 1, NP: 1, // Karachi
  US: 2, CA: 2, MX: 2, // ISNA
  TR: 13, // Diyanet
  FR: 12, // UOIF
  AE: 16, OM: 16, // Dubai / UAE
  QA: 10, BH: 8, // Qatar / Gulf
  KW: 9, // Kuwait
  IR: 7, // Tehran
  SG: 11, // Singapore
  MY: 17, BN: 17, // JAKIM
  ID: 20, // Indonesia (Kemenag)
  MA: 21, // Morocco
  DZ: 19, // Algeria
  TN: 18, // Tunisia
  JO: 23, PS: 23, LB: 23, SY: 23, IQ: 23, // Jordan / Levant
  PT: 22, // Portugal
  RU: 14, KZ: 14, UZ: 14, KG: 14, TJ: 14, TM: 14, AZ: 14, // Russia / Central Asia
  GB: 3, IE: 3, DE: 3, NL: 3, BE: 3, ES: 3, IT: 3, SE: 3, NO: 3,
  DK: 3, FI: 3, CH: 3, AT: 3, PL: 3, // Europe: Muslim World League
  AU: 3, NZ: 3, ZA: 3, NG: 3, KE: 3, GH: 3, ET: 3, SO: 3,
  CN: 3, JP: 3, KR: 3, TH: 3, PH: 3, VN: 3, KH: 3, MM: 3,
  BR: 3, AR: 3, CL: 3, CO: 3, PE: 3,
};

const METHOD_BY_COUNTRY_NAME: Record<string, number> = {
  'saudi arabia': 4, egypt: 5, pakistan: 1, india: 1, bangladesh: 1,
  afghanistan: 1, 'united states': 2, usa: 2, canada: 2, mexico: 2,
  turkey: 13, 'türkiye': 13, turkiye: 13, france: 12,
  'united arab emirates': 16, uae: 16, qatar: 10, kuwait: 9, iran: 7,
  singapore: 11, malaysia: 17, indonesia: 20, morocco: 21, algeria: 19,
  tunisia: 18, jordan: 23, palestine: 23, lebanon: 23, syria: 23,
  iraq: 23, portugal: 22, russia: 14, kazakhstan: 14,
  ireland: 3, 'united kingdom': 3, uk: 3, germany: 3, netherlands: 3,
  australia: 3, 'new zealand': 3, 'south africa': 3, nigeria: 3,
};

/**
 * Suggested method for a place. Country (code first, then name) beats
 * geography; coordinates are the last resort (Americas → ISNA,
 * South/Southeast Asia boxes → Karachi/Singapore, Arabia → Umm
 * Al-Qura, everywhere else → Muslim World League, the global default).
 */
export function suggestedMethodForPlace(place: {
  countryCode?: string | null;
  country?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}): number {
  const code = (place.countryCode ?? '').trim().toUpperCase();
  if (code && METHOD_BY_COUNTRY_CODE[code] !== undefined) {
    return METHOD_BY_COUNTRY_CODE[code];
  }
  const name = (place.country ?? '').trim().toLowerCase();
  if (name && METHOD_BY_COUNTRY_NAME[name] !== undefined) {
    return METHOD_BY_COUNTRY_NAME[name];
  }
  const lat = place.latitude, lng = place.longitude;
  if (typeof lat === 'number' && typeof lng === 'number'
    && Number.isFinite(lat) && Number.isFinite(lng)) {
    if (lng <= -30 && lat >= 7) return 2; // North America
    if (lat >= 12 && lat <= 32 && lng >= 34 && lng <= 60) return 4; // Arabia
    if (lat >= 5 && lat <= 37 && lng >= 60 && lng <= 98) return 1; // South Asia
    if (lat >= -11 && lat <= 7 && lng >= 95 && lng <= 141) return 20; // Indonesia/Malaysia
    if (lat >= 24 && lat <= 40 && lng >= 44 && lng <= 64) return 7; // Iran area
  }
  return 3;
}

/** Distance in km between two coordinates (haversine, clamped). */
export function distanceKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const R = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.latitude * Math.PI) / 180) *
      Math.cos((b.latitude * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, Math.max(0, s))));
}
