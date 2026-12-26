/**
 * Nearby mosques & halal food — free community map data, no key,
 * no account, no paywall (ever).
 *
 * Source: the OpenStreetMap Overpass API (free, keyless). The UI
 * never names the provider; it just says listings come from
 * community map data and may be incomplete — which is the honest
 * truth: coverage is excellent in big cities, patchy in small
 * towns, and a place only appears if a mapper tagged it
 * (amenity=place_of_worship + religion=muslim for mosques,
 * diet:halal=yes/only for food). Halal tags in particular are
 * community-reported, so the screen tells users to confirm with
 * the restaurant rather than presenting a tag as certification.
 *
 * Being a good citizen of a free shared service:
 *  - coordinates are rounded to ~100 m before they leave the phone
 *    (plenty for "nearby", not a precise location trail),
 *  - results are cached on-device for a day per area/kind/radius,
 *    and a stale cache is served rather than erroring offline,
 *  - identical in-flight requests share one call, nothing retries
 *    automatically, and the query itself carries a server timeout,
 *  - result sets are capped and sorted by distance locally.
 */
import AsyncStorage from './storage';
import { fetchWithTimeout, friendlyMessage } from './net';
import { isValidCoords } from './prayerCalc';
import {
  buildPlacesQuery, parsePlaces,
  type NearbyPlace, type PlaceKind, type PlacesResult,
} from './placesCore';

export {
  buildPlacesQuery, formatDistance, mapsUrl, parsePlaces,
  type NearbyPlace, type PlaceKind, type PlacesResult,
} from './placesCore';

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_PREFIX = 'alqiraa:places:v1:';
/** Areas kept on disk; older ones are pruned on every write so
 *  travelling cannot accumulate an unbounded location history. */
const MAX_CACHED_AREAS = 20;
const MAX_CACHED_PLACES = 40;

/** ~100 m rounding: enough for nearby search + cache sharing,
 *  not enough to pinpoint where someone lives. */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

type CacheEntry = { t: number; places: NearbyPlace[] };

async function readCache(key: string): Promise<CacheEntry | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry;
    if (!parsed || !Number.isFinite(parsed.t) || !Array.isArray(parsed.places)) {
      AsyncStorage.removeItem(key).catch(() => {});
      return null;
    }
    // Re-validate rows: a poisoned entry must not crash the list.
    parsed.places = parsed.places
      .filter(p => p && typeof p.name === 'string' && p.name.length <= 200
        && isValidCoords(p) && Number.isFinite(p.distanceKm))
      .slice(0, MAX_CACHED_PLACES)
      .map(p => ({
        ...p,
        phone: typeof p.phone === 'string' ? p.phone.slice(0, 32) : undefined,
      }));
    return parsed;
  } catch {
    AsyncStorage.removeItem(key).catch(() => {});
    return null;
  }
}

/** Cap the cache on write: keep the newest areas, drop the rest
 *  (and any future-stamped entries, which would evade age pruning). */
async function prunePlacesCacheOnWrite(keepKey: string): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys())
      .filter(k => k.startsWith(CACHE_PREFIX));
    if (keys.length <= MAX_CACHED_AREAS) return;
    const now = Date.now();
    const stamped = await Promise.all(keys.slice(0, 500).map(async k => {
      try {
        const v: unknown = JSON.parse(await AsyncStorage.getItem(k) ?? 'null');
        const t = v && typeof v === 'object'
          && typeof (v as { t?: unknown }).t === 'number'
          ? (v as { t: number }).t : 0;
        return { k, t };
      } catch { return { k, t: 0 }; }
    }));
    const drop = [
      ...keys.slice(500),
      ...stamped.filter(x => x.t > now).map(x => x.k),
      ...stamped.filter(x => x.t <= now)
        .sort((a, b) => b.t - a.t).slice(MAX_CACHED_AREAS).map(x => x.k),
    ].filter(k => k !== keepKey);
    if (drop.length) await AsyncStorage.multiRemove([...new Set(drop)]);
  } catch { /* cache housekeeping is best-effort */ }
}

const inFlight = new Map<string, Promise<PlacesResult>>();

/**
 * Nearby places around a centre. Throws only when there is nothing
 * cached to fall back on; the message is already calm copy (via
 * friendlyMessage) so screens can show it directly.
 */
export async function fetchNearbyPlaces(
  centreIn: { latitude: number; longitude: number },
  kind: PlaceKind,
  radiusM: number,
): Promise<PlacesResult> {
  if (!isValidCoords(centreIn)) {
    throw new Error('We need a place to search around first.');
  }
  const centre = {
    latitude: round3(centreIn.latitude),
    longitude: round3(centreIn.longitude),
  };
  const radius = Math.min(25000, Math.max(500, Math.round(radiusM)));
  // Rounded (~100 m) fixed-format coordinates only in the key:
  // never a precise location, never float-format drift.
  const key = `${CACHE_PREFIX}${kind}:${centre.latitude.toFixed(3)},${centre.longitude.toFixed(3)}:${radius}`;

  const cached = await readCache(key);
  if (cached && cached.t <= Date.now() && Date.now() - cached.t < CACHE_TTL_MS) {
    return { places: cached.places, fromCache: true, stale: false, fetchedAt: cached.t };
  }
  const existing = inFlight.get(key);
  if (existing) return existing;

  const job = (async (): Promise<PlacesResult> => {
    try {
      const query = buildPlacesQuery(kind, centre.latitude, centre.longitude, radius);
      let json: unknown = null;
      let lastError: unknown = new Error('Places did not load');
      for (const endpoint of ENDPOINTS) {
        try {
          const res = await fetchWithTimeout(endpoint, {
            timeoutMs: 28000,
            init: {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: 'application/json',
                // Identify the app to the free service, per its usage
                // policy — no user data, just who is asking.
                'User-Agent': 'ALQIRAA (free Quran app)',
              },
              body: `data=${encodeURIComponent(query)}`,
            },
          });
          if (res.status === 429) throw new Error('rate limit');
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          json = await res.json().catch(() => null);
          if (json) break;
          throw new Error('Empty response');
        } catch (e) {
          lastError = e;
          // Offline will fail everywhere; don't burn two timeouts.
          if (e instanceof Error && /network|offline|fetch failed/i.test(e.message)) break;
        }
      }
      if (!json) throw lastError;
      const places = parsePlaces(json, kind, centre).slice(0, MAX_CACHED_PLACES);
      const t = Date.now();
      AsyncStorage.setItem(key, JSON.stringify({ t, places }))
        .then(() => prunePlacesCacheOnWrite(key))
        .catch(() => {});
      return { places, fromCache: false, stale: false, fetchedAt: t };
    } catch (e) {
      // Offline / busy / timeout: yesterday's answer beats an error.
      if (cached) {
        return { places: cached.places, fromCache: true, stale: true, fetchedAt: cached.t };
      }
      throw new Error(friendlyMessage(e,
        'Nearby places could not load just now. Check your connection and try again in a moment.'));
    }
  })().finally(() => { if (inFlight.get(key) === job) inFlight.delete(key); });
  inFlight.set(key, job);
  return job;
}
