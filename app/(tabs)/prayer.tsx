import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, AppState, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { countdown, fetchPrayer, fetchQibla, PRAYERS, PrayerData } from '../../src/api';
import {
  cancelPrayerNotifications, PRE_REMINDER_OPTIONS, requestNotificationPermission,
  schedulePrayerNotifications as scheduleNotifications, syncPrayerNotifications,
} from '../../src/notifications';
import {
  formatTiming, HighLatitudeSetting, isValidCoords, ObligatoryPrayer, PrayerCalcOptions, PrayerName,
} from '../../src/prayerCalc';
import { withTimeout } from '../../src/net';
import { DEFAULT_SETTINGS, METHODS, PrayerAlertMode, Settings, useStore } from '../../src/store';
import { QiblaCompass } from '../../src/qibla';
import { radius, space, type } from '../../src/theme';
import { arabicText, Chip, ErrorBox, FadeIn, Group, haptic, Header, Icon, Row, SectionHeader, Segmented, SkeletonRows, SunArc, useReduceMotion } from '../../src/ui';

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
  const coords = settings.useLocation && isValidCoords(stored) ? stored : null;
  const count = await scheduleNotifications(settings, { city, country, coords }).catch(() => -1);
  return count >= 0;
}

export const calcOptionsFrom = (settings: Settings): PrayerCalcOptions => ({
  method: settings.method, madhab: settings.madhab,
  highLatitude: settings.highLatitude, adjustments: settings.adjustments,
});

/* ------------------------------------------------------------------ */
/* Location sync: prayer times for where the user actually is.        */
/* With coords, times are calculated on-device (src/prayerCalc.ts)    */
/* and the coordinates never leave the phone; city-only falls back    */
/* to Aladhan by city name.                                           */
/* ------------------------------------------------------------------ */

export type Coords = { latitude: number; longitude: number };
export type ResolvedLocation = { coords: Coords | null; city: string; country: string; synced: boolean };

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
  const manual: ResolvedLocation = { coords: null, city: settings.city, country: settings.country, synced: false };
  if (!settings.useLocation && !opts?.request) return manual;
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && opts?.request) perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return manual;
    if (!opts?.request && syncCache && Date.now() - syncCache.at < 5 * 60_000) return syncCache.result;

    const lastKnown = await Location.getLastKnownPositionAsync().catch(() => null);
    let pos = lastKnown;
    if (!pos || Date.now() - pos.timestamp > 10 * 60_000) {
      // A GPS fix can hang indoors for minutes; never hang the screen
      // (or the loading skeleton) on it.
      const fresh = await withTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        10000,
      ).catch(() => null);
      // A last-known fix older than half an hour may be another city
      // entirely (flight landed, fresh fix failing): prefer the
      // stored/manual place over calculating for where the user was.
      pos = fresh ?? (lastKnown && Date.now() - lastKnown.timestamp < 30 * 60_000
        ? lastKnown : null);
    }
    if (!pos || !isValidCoords(pos.coords)) {
      // GPS unavailable right now: last synced coords still beat a manual city.
      const stored = { latitude: settings.latitude ?? NaN, longitude: settings.longitude ?? NaN };
      if (isValidCoords(stored)) {
        // Turning the switch on must stick even when only the stored
        // fix is available — previously this path never set
        // useLocation, so the switch snapped straight back off.
        if (!settings.useLocation && generation === locationGeneration) {
          update({ useLocation: true });
        }
        return { coords: stored, city: settings.city, country: settings.country, synced: true };
      }
      return manual;
    }

    const coords: Coords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
    let city = settings.city, country = settings.country;
    try {
      const [addr] = await withTimeout(Location.reverseGeocodeAsync(coords), 6000);
      if (addr) {
        city = addr.city ?? addr.subregion ?? addr.region ?? city;
        country = addr.country ?? country;
      }
    } catch { /* keep previous city label; coords still drive the timings */ }

    if (generation !== locationGeneration) return manual;
    const stored = { latitude: settings.latitude ?? NaN, longitude: settings.longitude ?? NaN };
    const moved = !isValidCoords(stored) || haversineKm(stored, coords) > 2;
    if (moved || city !== settings.city || country !== settings.country || !settings.useLocation) {
      update({ latitude: coords.latitude, longitude: coords.longitude, city, country, useLocation: true });
    }
    const result: ResolvedLocation = { coords, city, country, synced: true };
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
  const { colors } = useStore();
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

/**
 * Instant for a wall-clock HH:MM in a given IANA timezone on a given
 * local calendar date. City-fallback timings are clock times *in that
 * city*: parsing them as device-local (the old behaviour) made the
 * countdown/next-prayer wrong by the timezone difference whenever
 * the manual city was not where the phone is. Device-calculated
 * timings already carry the device timezone, so this is a no-op then.
 */
function zonedTimeOn(date: Date, h: number, m: number, timeZone?: string): Date {
  const local = new Date(date); local.setHours(h, m, 0, 0);
  if (!timeZone) return local;
  try {
    const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!deviceTz || deviceTz === timeZone) return local;
    const offsetMs = (tz: string, at: Date) => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
      }).formatToParts(at).map(part => [part.type, part.value]));
      const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1,
        Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      return asUtc - Math.floor(at.getTime() / 1000) * 1000;
    };
    const utcGuess = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), h, m);
    let instant = utcGuess - offsetMs(timeZone, new Date(utcGuess));
    // Re-check the offset at the resolved instant (DST boundaries).
    instant = utcGuess - offsetMs(timeZone, new Date(instant));
    const resolved = new Date(instant);
    return Number.isFinite(resolved.getTime()) ? resolved : local;
  } catch {
    return local;
  }
}

const PRAYER_ICONS: Record<string, string> = {
  Fajr: 'sun.horizon', Sunrise: 'sunrise.fill', Dhuhr: 'sun.max.fill',
  Asr: 'sun.min.fill', Maghrib: 'sunset.fill', Isha: 'moon.fill',
};
const PRAYER_ARABIC: Record<string, string> = {
  Fajr: 'الفجر', Sunrise: 'الشروق', Dhuhr: 'الظهر',
  Asr: 'العصر', Maghrib: 'المغرب', Isha: 'العشاء',
};

/* ------------------------------------------------------------------ */
/* Memoised rows. They take primitives + the (identity-stable) theme  */
/* colours instead of reading the store, so a store update elsewhere  */
/* re-renders the screen shell but skips every unchanged row.          */
/* ------------------------------------------------------------------ */

type Colors = ReturnType<typeof useStore>['colors'];
/** SunArc rebuilds its SVG paths per render; memoising at the usage
 *  site (timings identity is stable between loads) keeps parent
 *  re-renders from touching it. Proper fix belongs in src/ui.tsx. */
const MemoSunArc = memo(SunArc);
const ARABIC_ROW = arabicText(21);
const ARABIC_HERO = arabicText(24);

const ALERT_LABEL: Record<PrayerAlertMode, string> = {
  notification: 'with sound', silent: 'silent', off: 'off',
};

const PrayerRow = memo(function PrayerRow({ name, displayName, time, isNext, past, alertMode, alertsEnabled, isLast, colors, onCycle }: {
  name: string; displayName: string; time: string; isNext: boolean; past: boolean;
  alertMode: PrayerAlertMode | null; alertsEnabled: boolean; isLast: boolean; colors: Colors;
  onCycle: (name: ObligatoryPrayer) => void;
}) {
  const nameColor = isNext ? colors.primary : past ? colors.muted : colors.text;
  return (
    <View style={[s.prayerRow, isNext && { backgroundColor: colors.primarySoft }]}>
      <Icon name={PRAYER_ICONS[name]} size={20} weight="medium"
        color={isNext ? colors.primary : colors.muted} />
      <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
        style={[s.prayerName, { color: nameColor }]}>
        {displayName}
      </Text>
      {isNext ? (
        <View style={[s.nextPill, { backgroundColor: colors.primary }]}>
          <Text maxFontSizeMultiplier={1.3} style={[s.nextPillText, { color: colors.onPrimary }]}>Next</Text>
        </View>
      ) : past ? (
        <Icon name="checkmark" size={14} color={colors.muted} weight="semibold" />
      ) : null}
      <View style={s.flex} />
      {/* Arabic duplicates the English name for VoiceOver — visual only. */}
      <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[ARABIC_ROW, s.prayerArabic, { color: past ? colors.muted : colors.text }]}>
        {PRAYER_ARABIC[name]}
      </Text>
      {/* Fixed 44pt slot on every row (Sunrise included) so the times
          form one straight column instead of shifting per row. */}
      {alertMode !== null ? (
        <Pressable onPress={() => onCycle(name as ObligatoryPrayer)}
          accessibilityRole="button"
          accessibilityLabel={`${displayName} reminder ${ALERT_LABEL[alertMode]}${alertsEnabled ? '' : ', reminders are off'}. Tap to change.`}
          style={({ pressed }) => [s.bellButton, pressed && { opacity: 0.5 },
            !alertsEnabled && { opacity: 0.4 }]}>
          <Icon
            name={alertMode === 'off' ? 'bell.slash' : alertMode === 'silent' ? 'bell' : 'bell.fill'}
            size={19}
            color={alertMode === 'off' || !alertsEnabled ? colors.muted : colors.primary}
          />
        </Pressable>
      ) : <View style={s.bellButton} />}
      <Text maxFontSizeMultiplier={1.3}
        style={[s.prayerTime, { color: isNext ? colors.primary : past ? colors.muted : colors.text }]}>
        {time}
      </Text>
      {!isLast && (
        <View pointerEvents="none" style={[s.rowSeparator, { backgroundColor: colors.separator }]} />
      )}
    </View>
  );
});

const TomorrowCol = memo(function TomorrowCol({ name, label, time, colors }: {
  name: string; label: string; time: string; isLast: boolean; colors: Colors;
}) {
  return (
    <View style={s.tomorrowCol} accessible accessibilityLabel={`${label}, ${time}`}>
      <Icon name={PRAYER_ICONS[name]} size={18} color={colors.muted} weight="medium" />
      <Text maxFontSizeMultiplier={1.3} numberOfLines={1}
        style={[s.tomorrowName, { color: colors.muted }]}>{label}</Text>
      <Text maxFontSizeMultiplier={1.2} numberOfLines={1}
        style={[s.tomorrowTime, { color: colors.text }]}>{time}</Text>
    </View>
  );
});

const AdjustRow = memo(function AdjustRow({ name, value, isLast, colors, onAdjust }: {
  name: string; value: number; isLast: boolean; colors: Colors;
  onAdjust: (name: string, delta: number) => void;
}) {
  return (
    <View style={s.adjustRow}>
      <Text maxFontSizeMultiplier={1.4} style={[s.adjustName, { color: colors.text }]}>{name}</Text>
      <View style={s.flex} />
      <Pressable accessibilityRole="button" disabled={value <= -30}
        accessibilityLabel={`Decrease ${name} by one minute`}
        accessibilityState={{ disabled: value <= -30 }}
        onPress={() => { haptic('selection'); onAdjust(name, -1); }}
        style={({ pressed }) => [s.stepper, { backgroundColor: colors.surface2 },
          (pressed || value <= -30) && { opacity: 0.4 }]}>
        <Icon name="minus" size={15} color={colors.primary} weight="semibold" />
      </Pressable>
      <View style={[s.adjustValuePill, value !== 0 && { backgroundColor: colors.primarySoft }]}>
        <Text maxFontSizeMultiplier={1.4} style={[s.adjustValue, { color: value !== 0 ? colors.primary : colors.muted }]}>
          {value > 0 ? '+' : ''}{value} min
        </Text>
      </View>
      <Pressable accessibilityRole="button" disabled={value >= 30}
        accessibilityLabel={`Increase ${name} by one minute`}
        accessibilityState={{ disabled: value >= 30 }}
        onPress={() => { haptic('selection'); onAdjust(name, 1); }}
        style={({ pressed }) => [s.stepper, { backgroundColor: colors.surface2 },
          (pressed || value >= 30) && { opacity: 0.4 }]}>
        <Icon name="plus" size={15} color={colors.primary} weight="semibold" />
      </Pressable>
      {!isLast && (
        <View pointerEvents="none" style={[s.adjustSeparator, { backgroundColor: colors.separator }]} />
      )}
    </View>
  );
});

const MADHAB_OPTIONS = [
  { key: 'standard' as const, label: 'Standard' },
  { key: 'hanafi' as const, label: 'Hanafi' },
];
const TIME_FORMAT_OPTIONS = [
  { key: '24h' as const, label: '24-hour' },
  { key: '12h' as const, label: '12-hour' },
];
const HIGH_LATITUDE_OPTIONS: { key: HighLatitudeSetting; label: string }[] = [
  { key: 'twilightangle', label: 'Twilight angle' },
  { key: 'seventhofthenight', label: 'Seventh of night' },
  { key: 'middleofthenight', label: 'Middle of night' },
  { key: 'recommended', label: 'Recommended' },
];
const TOMORROW_PRAYERS = PRAYERS.filter(p => p !== 'Sunrise');

export default function Prayer() {
  const { colors, settings, update } = useStore();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [today, setToday] = useState<PrayerData | null>(null);
  const [tomorrow, setTomorrow] = useState<PrayerData | null>(null);
  const [qibla, setQibla] = useState<number | null>(null);
  const [place, setPlace] = useState({ city: settings.city, country: settings.country });
  const [coords, setCoords] = useState<Coords | null>(null);
  const [synced, setSynced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const useLocation = settings.useLocation;

  const adjustmentsKey = JSON.stringify(settings.adjustments);
  // Rapid settings changes (minute steppers, bell cycling) start
  // overlapping loads; only the newest may write state, or an older
  // slower load overwrites fresher times.
  const loadGenRef = useRef(0);
  const loadedDateRef = useRef('');
  const load = useCallback(async () => {
    const gen = ++loadGenRef.current;
    setLoading(true); setError(null);
    try {
      const loc = await resolveLocation(settings, update);
      if (gen !== loadGenRef.current) return;
      setPlace({ city: loc.city, country: loc.country });
      setCoords(loc.coords);
      setSynced(loc.synced);
      const calc = calcOptionsFrom(settings);
      const nowDate = new Date();
      const tmr = new Date(nowDate); tmr.setDate(tmr.getDate() + 1);
      const [t, tm] = await Promise.all([
        fetchPrayerAt(loc.city, loc.country, settings.method, nowDate, loc.coords, calc),
        fetchPrayerAt(loc.city, loc.country, settings.method, tmr, loc.coords, calc),
      ]);
      if (gen !== loadGenRef.current) return;
      loadedDateRef.current = nowDate.toDateString();
      setToday(t); setTomorrow(tm);
      // Qibla from the real coords when synced, else the city's (on-device).
      fetchQibla(loc.coords?.latitude ?? t.latitude, loc.coords?.longitude ?? t.longitude)
        .then(deg => {
          if (gen === loadGenRef.current) {
            setQibla(Number.isFinite(deg) ? deg : null);
          }
        }).catch(() => {});
      // Top up the 30-day notification schedule on app open / any
      // location or calculation-settings change (signature-guarded).
      syncPrayerNotifications(settings, {
        city: loc.city, country: loc.country, coords: loc.coords,
      }).catch(() => {});
    } catch {
      if (gen === loadGenRef.current) {
        setError('Prayer times could not load just now. Turn on “Use my location” and they are calculated on this phone, even offline.');
      }
    } finally { if (gen === loadGenRef.current) setLoading(false); }
    // Primitive deps only: a lat/lng-only settings write from the sync itself
    // must not retrigger load (the 5-minute sync cache covers the rest).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.city, settings.country, settings.method, settings.madhab,
    settings.highLatitude, adjustmentsKey, useLocation, update]);
  useEffect(() => { load(); }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try { await load(); } finally { setRefreshing(false); }
  }, [load]);

  // Tabs stay mounted: returning tomorrow (or after midnight, or
  // after a timezone change on a flight) must not keep showing the
  // day the screen first loaded. Reload when the calendar date has
  // moved on, on focus and on returning to the foreground.
  const loadRef = useRef(load);
  loadRef.current = load;
  useFocusEffect(useCallback(() => {
    if (loadedDateRef.current && loadedDateRef.current !== new Date().toDateString()) {
      loadRef.current();
    }
  }, []));
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && loadedDateRef.current
        && loadedDateRef.current !== new Date().toDateString()) {
        loadRef.current();
      }
    });
    return () => sub.remove();
  }, []);
  // …and if the screen simply stays open across midnight.
  useEffect(() => {
    const nowDate = new Date();
    const midnight = new Date(nowDate.getFullYear(), nowDate.getMonth(),
      nowDate.getDate() + 1, 0, 0, 5);
    const id = setTimeout(() => loadRef.current(),
      Math.max(1000, midnight.getTime() - nowDate.getTime()));
    return () => clearTimeout(id);
  }, [today]);

  // Next prayer by actual clock time, not list order: at high
  // latitudes (and with large minute adjustments) Fajr can fall
  // after Dhuhr on the clock (Tromso in June: Fajr 22:54), and the
  // order-assuming lookup then pointed at Fajr all morning.
  // Memoised on the wake-up tick: unrelated re-renders (scroll-driven
  // compass state, notices) must not recompute zoned times.
  const next = useMemo(() => {
    if (!today) return null;
    const nowMs = Date.now();
    const candidates = PRAYERS
      .filter(name => name !== 'Sunrise')
      .flatMap(name => {
        const m = (today.timings[name] ?? '').match(/(\d{1,2}):(\d{2})/);
        if (!m) return [];
        const at = zonedTimeOn(new Date(), Number(m[1]), Number(m[2]), today.timezone);
        return at.getTime() > nowMs ? [{ name, at }] : [];
      })
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    const first = candidates[0];
    return first ? { name: first.name as string, at: first.at } : null;
    // tick is the deliberate re-evaluation trigger at prayer time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, tick]);

  // No per-second screen tick: wake once when the next prayer arrives so
  // rows/highlight roll over. The countdown pill ticks on its own.
  const nextAtMs = next?.at.getTime() ?? null;
  useEffect(() => {
    if (nextAtMs === null) return;
    const id = setTimeout(() => setTick(t => t + 1), Math.max(1000, nextAtMs - Date.now() + 1000));
    return () => clearTimeout(id);
  }, [nextAtMs]);

  const methodLabel = METHODS.find(m => m.id === settings.method)?.label ?? '';
  const now = new Date();

  const isPast = (name: string) => {
    if (!today || next?.name === name) return false;
    const [h, m] = (today.timings[name] ?? '').split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h > 23 || m > 59) return false;
    return zonedTimeOn(now, h, m, today.timezone) <= now;
  };

  const toggleLocation = async (on: boolean) => {
    haptic('light');
    if (!on) {
      syncCache = null;
      locationGeneration++;
      update({ useLocation: false });
      return;
    }
    if (locationBusy) return;
    setLocationBusy(true);
    try {
      const loc = await resolveLocation(settings, update, { request: true });
      if (!loc.synced) {
        Alert.alert('Location not available',
          'Allow location access for ALQIRAA in your phone settings to sync prayer times to where you are, or set your city manually in the More tab.');
      }
    } finally { setLocationBusy(false); }
    // On success settings change (useLocation/city) re-runs load() via effect.
  };

  // Latest values in refs so the callbacks handed to memoised rows keep
  // a stable identity across renders (a new closure per render would
  // defeat React.memo on every row).
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const placeRef = useRef(place);
  placeRef.current = place;
  const coordsRef = useRef(coords);
  coordsRef.current = coords;

  /** Apply a settings change and immediately rebuild the schedule. */
  const updateAndResync = useCallback((p: Partial<Settings>) => {
    const next = { ...settingsRef.current, ...p };
    update(p);
    syncPrayerNotifications(next, {
      city: placeRef.current.city, country: placeRef.current.country, coords: coordsRef.current,
    }, true).catch(() => {});
  }, [update]);

  const toggleNotifications = async (on: boolean) => {
    haptic('light');
    if (!on) {
      update({ notifications: false });
      setNotice(null);
      await cancelPrayerNotifications().catch(() => {});
      return;
    }
    setScheduling(true);
    try {
      const granted = await requestNotificationPermission();
      if (!granted) {
        Alert.alert('Permission needed',
          'Allow notifications for ALQIRAA in your phone settings to receive prayer reminders.');
        return;
      }
      const next = { ...settings, notifications: true };
      update({ notifications: true });
      const count = await scheduleNotifications(next, {
        city: place.city, country: place.country, coords,
      }).catch(() => -1);
      if (count > 0) {
        haptic('success');
        setNotice('Reminders scheduled and topped up whenever you open ALQIRAA. Tap a bell above to make a prayer silent or turn it off.');
      } else if (count === 0) {
        setNotice('Reminders are on, but every prayer bell is set to off. Tap a bell above to enable one.');
      } else {
        update({ notifications: false });
        setNotice('Reminders could not be scheduled just now. Please try again.');
      }
    } finally { setScheduling(false); }
  };

  const cycleAlert = useCallback((name: ObligatoryPrayer) => {
    const order: PrayerAlertMode[] = ['notification', 'silent', 'off'];
    const alerts = settingsRef.current.prayerAlerts;
    const current = alerts[name] ?? 'notification';
    const nextMode = order[(order.indexOf(current) + 1) % order.length];
    haptic('selection');
    updateAndResync({ prayerAlerts: { ...alerts, [name]: nextMode } });
  }, [updateAndResync]);

  const onAdjust = useCallback((name: string, delta: number) => {
    const { adjustments } = settingsRef.current;
    const current = (adjustments as Record<string, number>)[name] ?? 0;
    const value = Math.max(-30, Math.min(30, current + delta));
    updateAndResync({ adjustments: { ...adjustments, [name]: value } });
  }, [updateAndResync]);

  /* Compass runs only while focused AND near the viewport. Scroll and
   * layout handlers write refs; setState fires only on the boolean flip. */
  const [compassActive, setCompassActive] = useState(false);
  const compassActiveRef = useRef(false);
  const compassY = useRef<number | null>(null);
  const viewportH = useRef(0);
  const scrollY = useRef(0);
  const focusedRef = useRef(false);
  const updateCompassActive = useCallback(() => {
    const y = compassY.current;
    const visible = focusedRef.current && y !== null && viewportH.current > 0
      && y < scrollY.current + viewportH.current + 280
      && y + 480 > scrollY.current - 280;
    if (visible !== compassActiveRef.current) {
      compassActiveRef.current = visible;
      setCompassActive(visible);
    }
  }, []);
  useFocusEffect(useCallback(() => {
    focusedRef.current = true;
    updateCompassActive();
    return () => { focusedRef.current = false; updateCompassActive(); };
  }, [updateCompassActive]));
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
    updateCompassActive();
  }, [updateCompassActive]);
  const onViewportLayout = useCallback((e: LayoutChangeEvent) => {
    viewportH.current = e.nativeEvent.layout.height;
    updateCompassActive();
  }, [updateCompassActive]);
  const onCompassLayout = useCallback((e: LayoutChangeEvent) => {
    compassY.current = e.nativeEvent.layout.y;
    updateCompassActive();
  }, [updateCompassActive]);

  const switchTrack = useMemo(
    () => ({ false: colors.surface2, true: colors.primary }), [colors]);
  const contentStyle = useMemo(
    () => ({ paddingTop: insets.top + 8, paddingBottom: 48 }), [insets.top]);

  const fmtTime = (timing: string | undefined) => formatTiming(timing, settings.timeFormat);

  const isFriday = now.getDay() === 5;
  // Tomorrow's strip needs tomorrow's weekday: on Thursday it hid
  // Jumu'ah, on Friday it labelled Saturday's Dhuhr as Jumu'ah.
  const displayName = (name: string, dayOffset = 0) =>
    ((now.getDay() + dayOffset) % 7 === 5 && name === 'Dhuhr' ? 'Jumu‘ah' : name);
  const placeLabel = [place.city, place.country].filter(Boolean).join(', ') || 'Your city';
  const hijriLabel = today?.hijri.day && today.hijri.monthEn && today.hijri.year
    ? `${today.hijri.day} ${today.hijri.monthEn} ${today.hijri.year} AH`
    : null;
  const nextName = next ? next.name : 'Fajr';
  // After Isha the next prayer is tomorrow's Fajr: count down to its
  // real time instead of a vague "tomorrow morning".
  const tomorrowFajrAt = useMemo(() => {
    if (next || !tomorrow) return null;
    const m = (tomorrow.timings.Fajr ?? '').match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
    return zonedTimeOn(tmr, Number(m[1]), Number(m[2]), tomorrow.timezone);
  }, [next, tomorrow]);
  const heroTime = fmtTime(next ? today?.timings[next.name] : tomorrow?.timings.Fajr);
  const heroTimeParts = heroTime.match(/^(.*?)(\s?[AP]M)?$/);
  const anyAdjustment = PRAYERS.some(p => (settings.adjustments[p] ?? 0) !== 0);

  return (
    <ScrollView style={[s.screen, { backgroundColor: colors.bg }]}
      contentContainerStyle={contentStyle}
      removeClippedSubviews
      scrollEventThrottle={64}
      onScroll={onScroll}
      onLayout={onViewportLayout}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}>
      <Header title="Prayer" sub={placeLabel} />
      {error && !today && <ErrorBox message={error} onRetry={load} />}
      {error && today && (
        <Pressable onPress={load} accessibilityRole="button" accessibilityLabel="Retry loading prayer times"
          style={({ pressed }) => [s.staleBanner, { backgroundColor: colors.primarySoft }, pressed && { opacity: 0.6 }]}>
          <Icon name="arrow.clockwise" size={14} color={colors.primary} weight="semibold" />
          <Text style={[s.staleBannerText, { color: colors.primary }]}>
            Could not refresh — showing the last times. Tap to retry.
          </Text>
        </Pressable>
      )}
      {loading && !today && !error && <SkeletonRows count={6} />}

      {today && (
        <>
          <FadeIn delay={40}>
            <View style={s.wash}>
              <View style={s.heroTopRow}>
                <View style={[s.locationPill, { backgroundColor: colors.surface2 }]}
                  accessibilityLabel={synced ? `Location synced to ${placeLabel}` : placeLabel}>
                  <Icon name="location.fill" size={12} color={colors.primary} />
                  <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
                    style={[s.locationPillText, { color: colors.text }]}>
                    {placeLabel}
                  </Text>
                  {synced && <Icon name="checkmark.circle.fill" size={14} color={colors.primary} />}
                </View>
                <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                  style={[ARABIC_HERO, s.heroArabic, { color: colors.primary }]}>
                  {PRAYER_ARABIC[nextName]}
                </Text>
              </View>

              <Text maxFontSizeMultiplier={1.4} style={[s.heroDate, { color: colors.text }]}>
                {hijriLabel ?? today.readable}
                {!!hijriLabel && (
                  <Text style={[s.heroDateSub, { color: colors.muted }]}>  ·  {today.readable}</Text>
                )}
              </Text>

              <Text maxFontSizeMultiplier={1.4} style={[s.heroKicker, { color: colors.muted }]}>
                {next ? 'Next prayer' : 'Tomorrow'}
              </Text>
              <View style={s.heroRow}>
                <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit
                  minimumFontScale={0.75}
                  style={[s.heroName, { color: colors.text }]}>{displayName(nextName)}</Text>
                <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit
                  minimumFontScale={0.75} style={[s.heroTime, { color: colors.text }]}>
                  {heroTimeParts?.[1] ?? heroTime}
                  {!!heroTimeParts?.[2] && (
                    <Text style={[s.heroTimeSuffix, { color: colors.muted }]}>{heroTimeParts[2]}</Text>
                  )}
                </Text>
              </View>
              <View style={s.heroCountdownRow}>
                <CountdownPill at={next?.at ?? tomorrowFajrAt} fallback="Tomorrow morning" />
                {isFriday && nextName === 'Dhuhr' && (
                  <Text style={[s.heroNote, { color: colors.muted }]}>Friday congregational prayer</Text>
                )}
              </View>
              <View style={s.sunArcWrap}>
                <MemoSunArc timings={today.timings} color={colors.primary}
                  mutedColor={colors.separator} accentColor={colors.gold} height={74} />
                <View style={s.sunArcLabels}>
                  <Text maxFontSizeMultiplier={1.3} style={[s.sunArcLabel, { color: colors.muted }]}>Fajr {fmtTime(today.timings.Fajr)}</Text>
                  <Text maxFontSizeMultiplier={1.3} style={[s.sunArcLabel, { color: colors.muted }]}>Isha {fmtTime(today.timings.Isha)}</Text>
                </View>
              </View>
            </View>
            <Text maxFontSizeMultiplier={1.6} style={[s.provenance, { color: colors.muted }]}>
              {[methodLabel, `${settings.madhab === 'hanafi' ? 'Hanafi' : 'Standard'} Asr`,
                today.source === 'device'
                  ? 'calculated on this phone — your location never leaves it'
                  : 'city times only, no precise location sent',
              ].filter(Boolean).join(' · ') + '.'}
            </Text>
          </FadeIn>

          <FadeIn delay={110}>
            <SectionHeader title="Today" />
            <Group style={s.group}>
              {PRAYERS.map((name, i) => (
                <PrayerRow key={name} name={name} displayName={displayName(name)}
                  time={fmtTime(today.timings[name])}
                  isNext={next?.name === name}
                  past={isPast(name)}
                  alertMode={name === 'Sunrise' ? null
                    : settings.prayerAlerts[name as ObligatoryPrayer] ?? 'notification'}
                  alertsEnabled={settings.notifications}
                  isLast={i === PRAYERS.length - 1}
                  colors={colors} onCycle={cycleAlert} />
              ))}
            </Group>
            <Text maxFontSizeMultiplier={1.6} style={[s.note, { color: colors.muted }]}>
              {settings.notifications
                ? 'Tap a bell to cycle: with sound, silent, off.'
                : 'Bells show each prayer’s setting — turn on Prayer Reminders below to use them.'}
            </Text>
          </FadeIn>

          {tomorrow && (
            <FadeIn delay={170}>
              <SectionHeader title={`Tomorrow · ${new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toLocaleDateString('en-GB', { weekday: 'long' })}`} />
              <Group style={s.group}>
                <View style={s.tomorrowStrip}>
                  {TOMORROW_PRAYERS.map((p, i) => (
                    <TomorrowCol key={p} name={p} label={displayName(p, 1)} time={fmtTime(tomorrow.timings[p])}
                      isLast={i === TOMORROW_PRAYERS.length - 1} colors={colors} />
                  ))}
                </View>
              </Group>
            </FadeIn>
          )}

          {today.sunnah && (
            <FadeIn delay={200}>
              <SectionHeader title="Night & morning" />
              <Group style={s.group}>
                <Row icon="moon.stars.fill" title="Tahajjud"
                  subtitle="Last third of the night, tonight"
                  value={fmtTime(today.sunnah.tahajjud)} />
                <Row icon="moon.fill" title="Middle of the night"
                  value={fmtTime(today.sunnah.middleOfNight)} />
                <Row icon="sunrise.fill" title="Duha"
                  subtitle="From 15 minutes after sunrise"
                  value={fmtTime(today.sunnah.duha)} last />
              </Group>
            </FadeIn>
          )}

          <View onLayout={onCompassLayout}>
            <FadeIn delay={230}>
              <SectionHeader title="Qibla" />
              <QiblaCompass qibla={qibla} city={place.city} active={compassActive}
                coords={coords ?? { latitude: today.latitude, longitude: today.longitude }} />
            </FadeIn>
          </View>

          <FadeIn delay={290}>
            <SectionHeader title="Location & reminders" />
            <Group style={s.group}>
              <Row icon="location.fill" title="Use my location"
                subtitle={locationBusy
                  ? 'Finding where you are…'
                  : synced
                  ? `Synced to ${placeLabel}`
                  : useLocation
                    ? 'Permission off — using your manual city'
                    : 'Sync prayer times to where you are'}
                right={
                  <Switch value={useLocation} onValueChange={toggleLocation}
                    disabled={locationBusy}
                    trackColor={switchTrack}
                    accessibilityLabel="Use my location" />
                } />
              <Row icon="bell.fill" title="Prayer Reminders"
                subtitle={scheduling ? 'Scheduling…' : 'Scheduled on this phone, topped up on open'}
                right={
                  <Switch value={settings.notifications} onValueChange={toggleNotifications}
                    disabled={scheduling}
                    trackColor={switchTrack}
                    accessibilityLabel="Prayer reminders" />
                } />
              <Row icon="mappin.and.ellipse" title={placeLabel}
                subtitle={`${methodLabel} · change in More`} last
                onPress={() => router.push('/more')} />
            </Group>
            {!!notice && (
              <Text accessibilityLiveRegion="polite" style={[s.note, { color: colors.primary }]}>
                {notice}
              </Text>
            )}
            <Text maxFontSizeMultiplier={1.6} style={[s.note, { color: colors.muted }]}>
              Reminders use your phone's default notification sound.
            </Text>
          </FadeIn>

          <FadeIn delay={350}>
            <SectionHeader title="Prayer settings" />
            <Group style={s.group}>
              <View style={s.settingBlock}>
                <Text maxFontSizeMultiplier={1.6} style={[s.settingLabel, { color: colors.text }]}>Asr (madhab)</Text>
                {/* Segmented carries the 20pt screen gutter; cancel it
                    inside a card so it aligns with the label. */}
                <View style={s.segmentedWrap}>
                  <Segmented
                    options={MADHAB_OPTIONS}
                    value={settings.madhab}
                    onChange={madhab => updateAndResync({ madhab })}
                  />
                </View>
                <Text maxFontSizeMultiplier={1.6} style={[s.settingHint, { color: colors.muted }]}>
                  Standard = Shafi'i, Maliki & Hanbali. Hanafi Asr is later.
                </Text>
                <View pointerEvents="none" style={[s.settingSeparator, { backgroundColor: colors.separator }]} />
              </View>
              <View style={s.settingBlock}>
                <Text maxFontSizeMultiplier={1.6} style={[s.settingLabel, { color: colors.text }]}>Time format</Text>
                <View style={s.segmentedWrap}>
                  <Segmented
                    options={TIME_FORMAT_OPTIONS}
                    value={settings.timeFormat}
                    onChange={timeFormat => updateAndResync({ timeFormat })}
                  />
                </View>
                <View pointerEvents="none" style={[s.settingSeparator, { backgroundColor: colors.separator }]} />
              </View>
              <View style={s.settingBlock}>
                <Text maxFontSizeMultiplier={1.6} style={[s.settingLabel, { color: colors.text }]}>Remind me before prayer</Text>
                {!settings.notifications && (
                  <Text style={[s.settingHint, { color: colors.muted, marginTop: 0, marginBottom: 10 }]}>
                    Applies once Prayer Reminders are on.
                  </Text>
                )}
                <View style={[s.chipRow, !settings.notifications && { opacity: 0.55 }]}>
                  {PRE_REMINDER_OPTIONS.map(min => (
                    <Chip key={min} label={min === 0 ? 'Off' : `${min} min`}
                      active={settings.preReminderMinutes === min}
                      onPress={() => updateAndResync({ preReminderMinutes: min })} />
                  ))}
                </View>
                <View pointerEvents="none" style={[s.settingSeparator, { backgroundColor: colors.separator }]} />
              </View>
              <View style={s.settingBlock}>
                <Text maxFontSizeMultiplier={1.6} style={[s.settingLabel, { color: colors.text }]}>High-latitude rule</Text>
                <Text style={[s.settingHint, { color: colors.muted, marginTop: 0, marginBottom: 10 }]}>
                  For summer Fajr/Isha when twilight never fully ends.
                </Text>
                <View style={s.chipRow}>
                  {HIGH_LATITUDE_OPTIONS.map(o => (
                    <Chip key={o.key} label={o.label}
                      active={settings.highLatitude === o.key}
                      onPress={() => updateAndResync({ highLatitude: o.key })} />
                  ))}
                </View>
              </View>
            </Group>

            <SectionHeader title="Adjust minutes"
              action={anyAdjustment ? 'Reset' : undefined}
              onAction={() => updateAndResync({
                adjustments: { Fajr: 0, Sunrise: 0, Dhuhr: 0, Asr: 0, Maghrib: 0, Isha: 0 },
              })} />
            <Group style={s.group}>
              {PRAYERS.map((name, i) => (
                <AdjustRow key={name} name={name}
                  value={settings.adjustments[name] ?? 0}
                  isLast={i === PRAYERS.length - 1}
                  colors={colors} onAdjust={onAdjust} />
              ))}
            </Group>
            <Text maxFontSizeMultiplier={1.6} style={[s.note, { color: colors.muted }]}>
              Nudge times to match your local masjid timetable.
            </Text>
          </FadeIn>
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  // One margin for every section card, aligned with the header/hero.
  group: { marginHorizontal: space.gutter, borderRadius: radius.card },
  staleBanner: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    marginHorizontal: space.gutter, marginBottom: space.md,
    borderRadius: radius.pill, paddingHorizontal: space.lg, paddingVertical: 10, minHeight: 44,
  },
  staleBannerText: { ...type.footnote, fontWeight: '600', flex: 1 },
  wash: { paddingHorizontal: space.gutter, paddingTop: space.xs },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  locationPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 32,
    borderRadius: radius.pill, paddingHorizontal: space.md, maxWidth: '72%',
  },
  locationPillText: { ...type.footnote, fontWeight: '600' },
  heroArabic: { lineHeight: 38, opacity: 0.9 },
  heroDate: { ...type.callout, fontWeight: '600', marginTop: space.lg },
  heroDateSub: { ...type.footnote, fontWeight: '500' },
  heroKicker: {
    ...type.caption, textTransform: 'uppercase', marginTop: space.xl,
  },
  heroRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md, marginTop: 2 },
  heroName: { fontSize: 44, lineHeight: 52, fontWeight: '700', letterSpacing: -0.8, flexShrink: 1 },
  heroTime: { fontSize: 44, lineHeight: 52, fontWeight: '300', letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  heroTimeSuffix: { fontSize: 20, fontWeight: '600', letterSpacing: 0 },
  heroCountdownRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md, flexWrap: 'wrap' },
  heroNote: { ...type.footnote },
  countdownPill: {
    flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start',
    borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 7, minHeight: 34,
  },
  countdownDot: { width: 8, height: 8, borderRadius: 4 },
  countdownText: { ...type.callout, fontWeight: '600', fontVariant: ['tabular-nums'] },
  sunArcWrap: { marginTop: space.sm, marginHorizontal: -4 },
  sunArcLabels: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6, marginTop: -6 },
  sunArcLabel: { ...type.caption, fontVariant: ['tabular-nums'] },
  prayerRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: 10, minHeight: 64,
  },
  // UIKit grouped-list separator: hairline inset to the title
  // (16 padding + 20 icon + 12 gap), never full-bleed.
  rowSeparator: { position: 'absolute', left: 48, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  adjustSeparator: { position: 'absolute', left: space.lg, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  settingSeparator: { position: 'absolute', left: space.lg, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  prayerName: { ...type.headline, fontSize: 18, lineHeight: 23 },
  nextPill: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  nextPillText: { fontSize: 11, lineHeight: 15, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' },
  prayerArabic: { lineHeight: 32, opacity: 0.9 },
  prayerTime: {
    fontSize: 18, lineHeight: 23, fontWeight: '600',
    fontVariant: ['tabular-nums'], minWidth: 78, textAlign: 'right',
  },
  tomorrowStrip: { flexDirection: 'row', paddingVertical: space.lg, paddingHorizontal: space.sm },
  tomorrowCol: { flex: 1, alignItems: 'center', gap: 5, paddingHorizontal: 2 },
  tomorrowName: { ...type.footnote, fontWeight: '500' },
  tomorrowTime: { ...type.callout, fontWeight: '600', fontVariant: ['tabular-nums'] },
  note: { ...type.footnote, paddingHorizontal: space.gutter, marginTop: space.md },
  provenance: { ...type.footnote, paddingHorizontal: space.gutter, marginTop: space.md },
  bellButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  settingBlock: { paddingHorizontal: space.lg, paddingVertical: space.lg },
  settingLabel: { ...type.headline, marginBottom: 10 },
  settingHint: { ...type.footnote, marginTop: space.sm },
  segmentedWrap: { marginHorizontal: -space.gutter },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  adjustRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: 8, minHeight: 60,
  },
  adjustName: { ...type.body, fontWeight: '600' },
  // 44pt: the minimum comfortable target (was 40).
  stepper: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  adjustValuePill: {
    borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 5,
    minWidth: 72, alignItems: 'center',
  },
  adjustValue: { ...type.callout, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
