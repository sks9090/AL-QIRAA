/**
 * Nearby places — pure query/parse logic (no RN imports, tested by
 * scripts/check-location.mjs). Fetching/caching lives in places.ts.
 */
import { distanceKm } from './region';
import { isValidCoords } from './prayerCalc';

const MAX_PLACES = 40;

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
export function buildPlacesQuery(kind: PlaceKind, lat: number, lng: number, radiusM: number): string {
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

export function parsePlaces(json: unknown, kind: PlaceKind,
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

