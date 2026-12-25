import * as Location from 'expo-location';
import type { Coords } from './api';
import { withTimeout } from './net';
import { isValidCoords } from './prayerCalc';
import { isValidTimeZone, suggestedMethodForPlace } from './region';
import type { Settings } from './store';

/**
 * A fully-resolved place: coordinates + names + timezone. This is the
 * single source every location feature syncs to — prayer, qibla,
 * nearby masjids/halal, Ramadan, calendar, notifications, reminders.
 */
export type DetectedPlace = Coords & {
  city: string; country: string;
  countryCode: string | null; timezone: string | null;
};

export { distanceKm } from './region';

export async function locationPermissionGranted(): Promise<boolean> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
}

async function describeCoords(latitude: number, longitude: number): Promise<DetectedPlace> {
  let city = '';
  let country = '';
  let countryCode: string | null = null;
  let timezone: string | null = null;
  try {
    const places = await withTimeout(
      Location.reverseGeocodeAsync({ latitude, longitude }), 6000);
    const p = places[0];
    if (p) {
      city = p.city ?? p.subregion ?? p.region ?? '';
      country = p.country ?? '';
      countryCode = p.isoCountryCode ?? null;
      timezone = isValidTimeZone(p.timezone) ? p.timezone : null;
    }
  } catch {
    /* coordinates alone are enough for prayer calculation */
  }
  return { latitude, longitude, city, country, countryCode, timezone };
}

/**
 * Ask for foreground location permission, read the current position and
 * reverse-geocode it to a city/country/timezone. Returns null if
 * permission is denied or location is unavailable — callers fall back
 * to the manual city. Location is used only to calculate prayer times
 * and qibla for where the user actually is; it is never tracked or
 * shared for advertising.
 */
export async function detectPlace(requestPermission = true): Promise<DetectedPlace | null> {
  try {
    let granted = await locationPermissionGranted();
    if (!granted && requestPermission) {
      const res = await Location.requestForegroundPermissionsAsync();
      granted = res.status === 'granted';
    }
    if (!granted) return null;

    // Last-known first for instant sync, then a fresh balanced fix.
    // A last-known fix can be hours or days old (another city after a
    // flight): only trust it briefly when a fresh fix fails, rather
    // than silently calculating prayer times for where the user was.
    const lastKnown = await Location.getLastKnownPositionAsync().catch(() => null);
    // A GPS fix can hang indoors; never let it hang the screen.
    const fresh = await withTimeout(Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    }), 10000).catch(() => null);
    const pos = fresh ?? (lastKnown && Date.now() - lastKnown.timestamp < 30 * 60_000
      ? lastKnown : null);
    if (!pos || !isValidCoords(pos.coords)) return null;
    return describeCoords(pos.coords.latitude, pos.coords.longitude);
  } catch {
    return null;
  }
}

/**
 * Manual city search, worldwide: forward-geocode "City, Country" with
 * the phone's own geocoder (free, no key), then reverse-geocode the
 * hit so the saved place carries the canonical city/country, ISO code
 * and — crucially — that place's timezone. Without this a manual city
 * was just a name: prayer fell back to a name lookup (ambiguous —
 * Cambridge UK vs Cambridge US), and qibla/finder/Ramadan had no
 * coordinates to sync to at all.
 */
export async function geocodeCity(city: string, country: string): Promise<DetectedPlace | null> {
  const query = [city.trim(), country.trim()].filter(Boolean).join(', ');
  if (!query) return null;
  try {
    const hits = await withTimeout(Location.geocodeAsync(query), 10000);
    const hit = hits.find(h => isValidCoords(h));
    if (!hit) return null;
    const place = await describeCoords(hit.latitude, hit.longitude);
    return {
      ...place,
      // Keep what the user typed if the geocoder has no city name,
      // but prefer its canonical country when it found one.
      city: place.city || city.trim(),
      country: place.country || country.trim(),
    };
  } catch {
    return null;
  }
}

/**
 * Settings patch that syncs the whole app to a place. With auto-method
 * on, the regional calculation convention follows the place; a manual
 * method choice (methodAuto off) is never overridden by travel.
 */
export function placeSettingsPatch(
  place: DetectedPlace, settings: Pick<Settings, 'methodAuto' | 'method'>,
  useLocation: boolean,
): Partial<Settings> {
  return {
    latitude: place.latitude,
    longitude: place.longitude,
    ...(place.city ? { city: place.city } : {}),
    ...(place.country ? { country: place.country } : {}),
    countryCode: place.countryCode,
    timezone: place.timezone,
    useLocation,
    ...(settings.methodAuto
      ? { method: suggestedMethodForPlace(place) } : {}),
  };
}
