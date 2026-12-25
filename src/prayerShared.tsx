import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from './TText';
import {
  Animated, StyleSheet, View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from './storage';
import { countdown, fetchPrayer, PrayerData } from './api';
import {
  requestNotificationPermission,
  schedulePrayerNotifications as scheduleNotifications,
} from './notifications';
import { isValidCoords, PrayerCalcOptions } from './prayerCalc';
import { detectPlace, placeSettingsPatch } from './location';
import { resolveTimeZone } from './region';
import { DEFAULT_SETTINGS, Settings, useColors } from './store';
import { radius, space, type } from './theme';
import { useReduceMotion } from './ui';

/* v32: extracted from the Prayer tab so Home (and onboarding) don't
 * import the whole Prayer screen — qibla sensors, magvar and all —
 * for location sync + the countdown pill. */
/**
 * Back-compat wrapper for onboarding's dynamic import. Scheduling itself
 * lives in src/notifications.ts (per-prayer modes, 30 days, on-device).
 */
export async function schedulePrayerNotifications(city: string, country: string, method: number) {
  if (!(await requestNotificationPermission())) return false;
  let settings = DEFAULT_SETTINGS;
  try {
    const raw = await AsyncStorage.getItem('alqiraa:settings');
    if (raw) settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* defaults */ }
  settings = { ...settings, city, country, method, notifications: true };
  const stored = { latitude: settings.latitude ?? NaN, longitude: settings.longitude ?? NaN };
  const coords = isValidCoords(stored) ? stored : null;
  const count = await scheduleNotifications(settings, {
    city, country, coords, timezone: settings.timezone,
  }).catch(() => -1);
  return count >= 0;
}

export const calcOptionsFrom = (settings: Settings): PrayerCalcOptions => ({
  method: settings.method, madhab: settings.madhab,
  highLatitude: settings.highLatitude, adjustments: settings.adjustments,
  timeZone: resolveTimeZone(settings.timezone),
});

/* ------------------------------------------------------------------ */
/* Location sync: prayer times for where the user actually is.        */
/* With coords, times are calculated on-device (src/prayerCalc.ts)    */
/* and the coordinates never leave the phone; city-only falls back    */
/* to Aladhan by city name.                                           */
/* ------------------------------------------------------------------ */

export type Coords = { latitude: number; longitude: number };
export type ResolvedLocation = { coords: Coords | null; city: string; country: string; synced: boolean; timezone: string };

export const fetchPrayerAt = (
  city: string, country: string, method: number, date: Date, coords: Coords | null,
  calc?: Partial<PrayerCalcOptions>,
): Promise<PrayerData> => fetchPrayer(city, country, method, date, coords, calc);

const haversineKm = (a: Coords, b: Coords) => {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad, dLng = (b.longitude - a.longitude) * rad;
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  // Clamp: asin(>1) is NaN, and NaN > 2km is false — a real move
  // would silently never update the stored place.
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, Math.max(0, s))));
};

// One GPS fix serves Home + Prayer (and pull-to-refresh) for a few minutes,
// so navigating between tabs never re-pings the GPS or re-renders the tree.
let syncCache: { at: number; result: ResolvedLocation } | null = null;
// Home and Prayer mount together and both resolve: share one in-flight
// fix instead of two GPS reads racing to write settings.
const resolveInFlight = new Map<string, Promise<ResolvedLocation>>();
// Bumped when the user turns location off, so a fix already in flight
// cannot resurrect useLocation after they switched it off.
let locationGeneration = 0;
/** Turning location off must invalidate any in-flight/cached fix. */
export function invalidateLocationSync() { syncCache = null; locationGeneration++; }

/**
 * Resolve where prayer times should be calculated for.
 * - useLocation on + permission granted: real coords (last-known first for
 *   speed, fresh balanced fix if stale), reverse-geocoded city/country,
 *   settings updated when moved >2km or the city changed.
 * - `request: true` (the "Use my location" switch) prompts for permission.
 * - Anything unavailable/denied: graceful fallback to the manual city.
 */
export function resolveLocation(
  settings: Settings,
  update: (p: Partial<Settings>) => void,
  opts?: { request?: boolean },
): Promise<ResolvedLocation> {
  const key = opts?.request ? 'request' : 'sync';
  const existing = resolveInFlight.get(key);
  if (existing) return existing;
  const run = resolveLocationNow(settings, update, opts)
    .finally(() => { resolveInFlight.delete(key); });
  resolveInFlight.set(key, run);
  return run;
}

async function resolveLocationNow(
  settings: Settings,
  update: (p: Partial<Settings>) => void,
  opts?: { request?: boolean },
): Promise<ResolvedLocation> {
  const generation = locationGeneration;
  const storedCoords = { latitude: settings.latitude ?? NaN, longitude: settings.longitude ?? NaN };
  const manual: ResolvedLocation = {
    coords: isValidCoords(storedCoords) ? storedCoords : null,
    city: settings.city, country: settings.country, synced: false,
    timezone: resolveTimeZone(settings.timezone),
  };
  if (!settings.useLocation && !opts?.request) return manual;
  try {
    if (!opts?.request && syncCache && Date.now() - syncCache.at < 5 * 60_000) {
      return syncCache.result;
    }
    const place = await detectPlace(!!opts?.request);
    if (!place) {
      // GPS unavailable: the stored place (last sync or manual city)
      // still beats a name-only lookup.
      if (manual.coords && settings.useLocation) {
        return { ...manual, synced: true };
      }
      return manual;
    }
    if (generation !== locationGeneration) return manual;
    const coords: Coords = { latitude: place.latitude, longitude: place.longitude };
    const city = place.city || settings.city;
    const country = place.country || settings.country;
    const stored = { latitude: settings.latitude ?? NaN, longitude: settings.longitude ?? NaN };
    const moved = !isValidCoords(stored) || haversineKm(stored, coords) > 2;
    if (moved || city !== settings.city || country !== settings.country
      || place.timezone !== settings.timezone || !settings.useLocation) {
      update(placeSettingsPatch({ ...place, city, country }, settings, true));
    }
    const result: ResolvedLocation = {
      coords, city, country, synced: true,
      timezone: resolveTimeZone(place.timezone ?? settings.timezone),
    };
    syncCache = { at: Date.now(), result };
    return result;
  } catch {
    return manual;
  }
}

/* ------------------------------------------------------------------ */
/* Countdown leaf: ticks every second WITHOUT re-rendering the screen */
/* ------------------------------------------------------------------ */

export const CountdownPill = memo(function CountdownPill({ at, fallback }: { at: Date | null; fallback: string }) {
  const colors = useColors();
  const [, setNow] = useState(() => Date.now());
  const [focused, setFocused] = useState(true);
  const pulse = useRef(new Animated.Value(1)).current;
  const reducedMotion = useReduceMotion();
  const atMs = at?.getTime() ?? null;

  // Tabs stay mounted in Expo Router: without this the 1s tick and the
  // pulse loop keep running on Home/Prayer while the user is elsewhere.
  useFocusEffect(useCallback(() => {
    setFocused(true);
    setNow(Date.now());
    return () => setFocused(false);
  }, []));

  useEffect(() => {
    if (atMs === null || !focused) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [atMs, focused]);

  useEffect(() => {
    if (!focused || reducedMotion) { pulse.setValue(1); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.45, duration: 900, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse, focused, reducedMotion]);

  const scale = useMemo(
    () => pulse.interpolate({ inputRange: [0.45, 1], outputRange: [0.8, 1.25] }), [pulse]);

  // No accessibilityLiveRegion: this text changes every second, and a
  // polite live region makes screen readers announce it constantly.
  // VoiceOver gets one grouped stop with a minute-granular label —
  // the visible seconds are noise read aloud.
  const due = at !== null && at.getTime() <= Date.now();
  const minsLeft = at ? Math.max(0, Math.round((at.getTime() - Date.now()) / 60000)) : null;
  const a11yLabel = at === null ? fallback
    : due ? 'Prayer time is now'
    : minsLeft !== null && minsLeft >= 60
      ? `In ${Math.floor(minsLeft / 60)} hour${Math.floor(minsLeft / 60) === 1 ? '' : 's'} ${minsLeft % 60} minutes`
      : `In ${minsLeft} minute${minsLeft === 1 ? '' : 's'}`;
  return (
    <View accessible accessibilityLabel={a11yLabel}
      style={[s.countdownPill, { backgroundColor: colors.primarySoft }]}>
      <Animated.View style={[s.countdownDot, { backgroundColor: colors.primary, opacity: pulse,
        transform: [{ scale }] }]} />
      <Text maxFontSizeMultiplier={1.4} style={[s.countdownText, { color: colors.primary }]}>
        {at ? (due ? 'now' : `in ${countdown(at)}`) : fallback}
      </Text>
    </View>
  );
});


const s = StyleSheet.create({
  countdownPill: {
    flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start',
    borderRadius: radius.pill, paddingHorizontal: space.lg, paddingVertical: space.sm, minHeight: 40,
  },
  countdownDot: { width: 8, height: 8, borderRadius: 4 },
  countdownText: { ...type.callout, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
