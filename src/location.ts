import * as Location from 'expo-location';
import type { Coords } from './api';
import { withTimeout } from './net';
import { isValidCoords } from './prayerCalc';

export type DetectedPlace = Coords & { city: string; country: string };

/** Distance in km between two coordinates (haversine). */
export function distanceKm(a: Coords, b: Coords): number {
  const R = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.latitude * Math.PI) / 180) *
      Math.cos((b.latitude * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  // Clamp: floating point can push s a hair past 1 near the antipode,
  // and asin(>1) is NaN — which then poisons every comparison using it.
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, Math.max(0, s))));
}

export async function locationPermissionGranted(): Promise<boolean> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
}

/**
 * Ask for foreground location permission, read the current position and
 * reverse-geocode it to a city/country. Returns null if permission is
 * denied or location is unavailable — callers fall back to the manual city.
 * Location is used only to calculate prayer times and qibla for where the
 * user actually is; it is never tracked or shared for advertising.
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

    const { latitude, longitude } = pos.coords;
    let city = '';
    let country = '';
    try {
      const places = await withTimeout(Location.reverseGeocodeAsync({ latitude, longitude }), 6000);
      const p = places[0];
      if (p) {
        city = p.city ?? p.subregion ?? p.region ?? '';
        country = p.country ?? '';
      }
    } catch {
      /* coordinates alone are enough for prayer calculation */
    }
    return { latitude, longitude, city, country };
  } catch {
    return null;
  }
}
