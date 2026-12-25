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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchWithTimeout, friendlyMessage } from './net';
import { distanceKm } from './location';
import { isValidCoords } from './prayerCalc';

export type PlaceKind = 'mosque' | 'halal';

export type NearbyPlace = {
  /** Stable id from the map data (node/way/relation + id). */
  id: string;
  kind: PlaceKind;
  name: string;
  latitude: number;
  longitude: number;
  /** Straight-line distance from the search centre, km. */
  distanceKm: number;
  address?: string;
  /** Halal food only: cuisine tag, prettified. */
  cuisine?: string;
  /** What it is, when the tags say (Restaurant, Bakery, Butcher…). */
  category?: string;
  openingHours?: string;
  phone?: string;
  website?: string;
};

export type PlacesResult = {
  places: NearbyPlace[];
  /** True when served from the on-device cache (fresh or stale). */
  fromCache: boolean;
  /** True when the cache is past its day and the network failed —
   *  the UI says "showing saved results" instead of pretending. */
  stale: boolean;
  fetchedAt: number;
};

/**
 * Primary + one public mirror, both free and keyless. The primary
 * is a shared community service and can take 30s+ under load
 * (measured 27–35s for a 5 km city search), so a single endpoint
 * would make first searches feel broken; the mirror is only tried
 * when the primary fails or times out, never in parallel.
 */
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PLACES = 40;

/** ~100 m rounding: enough for nearby search + cache sharing,
 *  not enough to pinpoint where someone lives. */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function formatDistance(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 0.1) return 'Under 100 m';
  if (km < 1) return `${Math.round(km * 1000 / 50) * 50} m`;
  return `${km.toFixed(km < 10 ? 1 : 0)} km`;
}

/** Universal maps link — opens the phone's maps app. The query is
 *  the place name + coordinates so the pin is labelled, not bare. */
export function mapsUrl(place: NearbyPlace): string {
  const q = encodeURIComponent(`${place.name} ${place.latitude},${place.longitude}`);
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}

/**
 * Overpass QL. `nwr` = nodes/ways/relations, `out center` gives
 * ways/relations a centre point. Mosques: Muslim places of worship
 * plus buildings tagged as mosques (some are mapped that way only).
 * Halal: anything tagged diet:halal=yes|only — restaurants, cafés,
 * fast food, bakeries, butchers, supermarkets. A bare `diet:halal`
 * with other values ("limited" etc.) is deliberately excluded:
 * the screen must not imply more than the data says.
 */
function buildQuery(kind: PlaceKind, lat: number, lng: number, radiusM: number): string {
  const around = `(around:${radiusM},${lat},${lng})`;
  const body = kind === 'mosque'
    ? [
        `nwr["amenity"="place_of_worship"]["religion"="muslim"]${around};`,
        `nwr["building"="mosque"]${around};`,
      ]
    : [
        `nwr["diet:halal"~"^(yes|only)$"]${around};`,
      ];
  return `[out:json][timeout:25];(${body.join('')});out center tags 120;`;
}

const CATEGORIES: Record<string, string> = {
  restaurant: 'Restaurant', fast_food: 'Fast food', cafe: 'Café',
  bakery: 'Bakery', butcher: 'Butcher', supermarket: 'Supermarket',
  convenience: 'Grocery', marketplace: 'Market', food_court: 'Food court',
  place_of_worship: 'Mosque',
};

const clean = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t ? t.slice(0, 200) : undefined;
};

function parsePlaces(json: unknown, kind: PlaceKind,
  centre: { latitude: number; longitude: number }): NearbyPlace[] {
  const elements = (json as { elements?: unknown })?.elements;
  if (!Array.isArray(elements)) throw new Error('Places did not load in full');
  const seen = new Set<string>();
  const out: NearbyPlace[] = [];
  for (const el of elements) {
    if (!el || typeof el !== 'object') continue;
    const e = el as {
      type?: string; id?: number; lat?: number; lon?: number;
      center?: { lat?: number; lon?: number };
      tags?: Record<string, unknown>;
    };
    const lat = typeof e.lat === 'number' ? e.lat : e.center?.lat;
    const lng = typeof e.lon === 'number' ? e.lon : e.center?.lon;
    if (!isValidCoords({ latitude: lat ?? NaN, longitude: lng ?? NaN })) continue;
    const tags = e.tags ?? {};
    // Unnamed pins are useless in a list ("Mosque, 0.4 km" five
    // times) — but a nameless mosque is still a mosque someone may
    // need, so keep those with a plain label; drop nameless food.
    const name = clean(tags.name) ?? clean(tags['name:en'])
      ?? (kind === 'mosque' ? 'Mosque' : undefined);
    if (!name) continue;
    const id = `${e.type ?? 'node'}/${e.id ?? `${lat},${lng}`}`;
    // The same mosque mapped as a building way AND a worship node
    // appears twice with different ids; name + ~50 m dedupes it.
    const dupeKey = `${name.toLowerCase()}@${lat!.toFixed(3)},${lng!.toFixed(3)}`;
    if (seen.has(id) || seen.has(dupeKey)) continue;
    seen.add(id); seen.add(dupeKey);

    const street = [clean(tags['addr:housenumber']), clean(tags['addr:street'])]
      .filter(Boolean).join(' ');
    const address = [street || undefined, clean(tags['addr:city'])]
      .filter(Boolean).join(', ') || undefined;
    const cuisineRaw = clean(tags.cuisine);
    const amenity = clean(tags.amenity) ?? clean(tags.shop);
    out.push({
      id, kind, name,
      latitude: lat!, longitude: lng!,
      distanceKm: distanceKm(centre, { latitude: lat!, longitude: lng! }),
      address,
      cuisine: cuisineRaw
        ? cuisineRaw.split(';').map(c => c.trim().replace(/_/g, ' '))
            .filter(Boolean).slice(0, 3)
            .map(c => c.charAt(0).toUpperCase() + c.slice(1)).join(' · ')
        : undefined,
      category: amenity ? CATEGORIES[amenity] : undefined,
      openingHours: clean(tags.opening_hours),
      phone: clean(tags.phone) ?? clean(tags['contact:phone']),
      website: clean(tags.website) ?? clean(tags['contact:website']),
    });
  }
  return out
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, MAX_PLACES);
}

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
    parsed.places = parsed.places.filter(p => p && typeof p.name === 'string'
      && isValidCoords(p) && Number.isFinite(p.distanceKm));
    return parsed;
  } catch {
    AsyncStorage.removeItem(key).catch(() => {});
    return null;
  }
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
  const key = `alqiraa:places:v1:${kind}:${centre.latitude},${centre.longitude}:${radius}`;

  const cached = await readCache(key);
  if (cached && cached.t <= Date.now() && Date.now() - cached.t < CACHE_TTL_MS) {
    return { places: cached.places, fromCache: true, stale: false, fetchedAt: cached.t };
  }
  const existing = inFlight.get(key);
  if (existing) return existing;

  const job = (async (): Promise<PlacesResult> => {
    try {
      const query = buildQuery(kind, centre.latitude, centre.longitude, radius);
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
      const places = parsePlaces(json, kind, centre);
      const t = Date.now();
      AsyncStorage.setItem(key, JSON.stringify({ t, places })).catch(() => {});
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
