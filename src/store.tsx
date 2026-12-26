import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from './storage';
import { AppState, I18nManager, useColorScheme } from 'react-native';
import { isRTL, isUiLanguage, setCurrentLanguage, type UiLanguage } from './i18n';
import { isValidTimeZone } from './region';
import { sanitizePlaylists, type Playlist } from './playlists';
export type { Playlist };
import {
  clampAdhanVolume, DEFAULT_ADHAN_VOICE, DEFAULT_FAJR_VOICE, isAdhanVoiceId,
  type AdhanVoiceId,
} from './adhan';
export type { AdhanVoiceId };
import { getLocales } from 'expo-localization';
const deviceLanguage = (): UiLanguage => { try { const c=getLocales()[0]?.languageCode; return isUiLanguage(c)?c:'en'; } catch { return 'en'; } };
import type {
  HighLatitudeSetting, MadhabSetting, ObligatoryPrayer, PrayerAdjustments,
  TimeFormatSetting,
} from './prayerCalc';

export type { HighLatitudeSetting, MadhabSetting, PrayerAdjustments, TimeFormatSetting };

/** Per-prayer alert mode: off, silent banner, or notification with sound. */
export type PrayerAlertMode = 'off' | 'silent' | 'notification';
export type PrayerAlerts = Record<ObligatoryPrayer, PrayerAlertMode>;

export type Settings = {
  translation: string; reciter: string; arabicSize: number; translationSize: number;
  city: string; country: string; method: number;
  /** Effective theme. The store always exposes this resolved to
   *  light/dark (see themePreference), so `settings.theme === 'dark'`
   *  stays correct everywhere. */
  theme: 'dark' | 'light';
  /** Appearance preference; 'system' follows the device. */
  themePreference: 'system' | 'dark' | 'light';
  /** Show transliteration under Arabic (reader + adhkar). */
  showTransliteration: boolean;
  /** Colour-coded tajweed rules in the reader's Arabic. */
  showTajweed: boolean;
  /** Chosen tafsir id (see TAFSIRS in src/api.ts); 169 = Ibn Kathir. */
  tafsir: number;
  showTranslation: boolean; notifications: boolean; dailyGoal: number;
  useLocation: boolean; latitude: number | null; longitude: number | null;
  /** IANA timezone + ISO country of the saved place (GPS or manual
   *  city). Prayer wall-times, Hijri date, Ramadan, notifications and
   *  reminders all read these, so a manual city in another region —
   *  or a phone whose clock has not caught up after a flight — still
   *  shows that place's times, not the phone's. */
  timezone: string | null; countryCode: string | null;
  /** Auto-pick the calculation method for the region on location
   *  change. Choosing a method manually turns this off. */
  methodAuto: boolean;
  /** Asr shadow factor: 'standard' (Shafi'i/Maliki/Hanbali) or 'hanafi'. */
  madhab: MadhabSetting;
  highLatitude: HighLatitudeSetting;
  /** Per-prayer minute adjustments (match your local masjid timetable). */
  adjustments: PrayerAdjustments;
  timeFormat: TimeFormatSetting;
  prayerAlerts: PrayerAlerts;
  /** Minutes before each prayer for an extra reminder; 0 = none. */
  preReminderMinutes: number;
  /** Adhan sound for prayer alerts (per-prayer override below). */
  adhanEnabled: boolean;
  adhanVoice: AdhanVoiceId;
  /** Separate dawn voice for Fajr, or 'same' as the main voice. */
  adhanFajrVoice: AdhanVoiceId | 'same';
  /** Per-prayer sound: the adhan or the system tone. */
  prayerSounds: Record<ObligatoryPrayer, 'adhan' | 'default'>;
  /** In-app adhan playback volume 0..1 (notification volume is the OS's). */
  adhanVolume: number;
  uiLanguage: UiLanguage;
};
export type Bookmark = { surah: number; ayah: number; surahName: string; arabic: string; note?: string; at: number };
export type LastRead = { surah: number; ayah: number; surahName: string; globalAyah: number } | null;

// Dublin is only a pre-onboarding placeholder until the user picks a place
// or enables location — the Prayer screen says so rather than presenting
// it as their location.
const DEFAULTS: Settings = {
  // Bigger, mushaf-page reading type by default (Zakaria, v6): 36pt
  // Arabic with ~2.0 line-height in the reader. Still fully adjustable
  // in the reader's Display sheet / settings.
  translation: 'en.asad', reciter: 'ar.alafasy', arabicSize: 36, translationSize: 18,
  city: 'Dublin', country: 'Ireland', method: 3, theme: 'light', themePreference: 'system',
  showTransliteration: true,
  showTajweed: false,
  tafsir: 169,
  showTranslation: true, notifications: false, dailyGoal: 10,
  useLocation: false, latitude: null, longitude: null,
  timezone: null, countryCode: null, methodAuto: true,
  madhab: 'standard', highLatitude: 'twilightangle', // matches the angle-based rule Aladhan used before on-device calc
  adjustments: { Fajr: 0, Sunrise: 0, Dhuhr: 0, Asr: 0, Maghrib: 0, Isha: 0 },
  timeFormat: '24h',
  prayerAlerts: {
    Fajr: 'notification', Dhuhr: 'notification', Asr: 'notification',
    Maghrib: 'notification', Isha: 'notification',
  },
  preReminderMinutes: 0, uiLanguage: deviceLanguage(),
  adhanEnabled: true, adhanVoice: DEFAULT_ADHAN_VOICE,
  adhanFajrVoice: DEFAULT_FAJR_VOICE,
  prayerSounds: {
    Fajr: 'adhan', Dhuhr: 'adhan', Asr: 'adhan', Maghrib: 'adhan', Isha: 'adhan',
  },
  adhanVolume: 0.9,
};
export const DEFAULT_SETTINGS = DEFAULTS;

/**
 * Every id below was verified returning real text (ayah 2:255) from
 * the same free source the reader already fetches, 2026-12-25.
 * Labels carry the language first so the flat picker in Settings
 * stays scannable across languages. Order: English, then the most
 * requested languages, then the rest alphabetically by language.
 */
export const TRANSLATIONS = [
  { id: 'en.asad', label: 'English · Muhammad Asad' },
  { id: 'en.sahih', label: 'English · Saheeh International' },
  { id: 'en.pickthall', label: 'English · Pickthall' },
  { id: 'en.yusufali', label: 'English · Yusuf Ali' },
  { id: 'en.hilali', label: 'English · Hilali & Khan' },
  { id: 'en.itani', label: 'English · Clear Quran (Itani)' },
  { id: 'en.arberry', label: 'English · Arberry' },
  { id: 'en.maududi', label: 'English · Maududi' },
  { id: 'en.shakir', label: 'English · Shakir' },
  { id: 'ur.jalandhry', label: 'Urdu · Jalandhry' },
  { id: 'ur.maududi', label: 'Urdu · Maududi' },
  { id: 'fr.hamidullah', label: 'French · Hamidullah' },
  { id: 'es.cortes', label: 'Spanish · Cortés' },
  { id: 'es.asad', label: 'Spanish · Asad' },
  { id: 'tr.diyanet', label: 'Turkish · Diyanet' },
  { id: 'tr.yazir', label: 'Turkish · Elmalılı Yazır' },
  { id: 'id.indonesian', label: 'Indonesian' },
  { id: 'id.muntakhab', label: 'Indonesian · Quraish Shihab' },
  { id: 'ms.basmeih', label: 'Malay · Basmeih' },
  { id: 'bn.bengali', label: 'Bengali · Muhiuddin Khan' },
  { id: 'bn.hoque', label: 'Bengali · Zohurul Hoque' },
  { id: 'de.bubenheim', label: 'German · Bubenheim & Elyas' },
  { id: 'de.aburida', label: 'German · Abu Rida' },
  { id: 'hi.hindi', label: 'Hindi · Farooq & Nadwi' },
  { id: 'fa.makarem', label: 'Persian · Makarem Shirazi' },
  { id: 'ru.kuliev', label: 'Russian · Kuliev' },
  { id: 'zh.jian', label: 'Chinese · Ma Jian' },
  { id: 'nl.leemhuis', label: 'Dutch · Leemhuis' },
  { id: 'pt.elhayek', label: 'Portuguese · El-Hayek' },
  { id: 'it.piccardo', label: 'Italian · Piccardo' },
];
import { findReciter, isReciterId, normalizeReciterId, RECITERS } from './reciters';
export { findReciter, RECITERS };
// Ids are Aladhan-compatible (city fallback) and mapped to on-device
// `adhan` parameters in src/prayerCalc.ts. Every method here works both
// on-device and via the city fallback.
export const METHODS = [
  { id: 3, label: 'Muslim World League' },
  { id: 2, label: 'ISNA (North America)' },
  { id: 1, label: 'Univ. of Islamic Sciences, Karachi' },
  { id: 4, label: 'Umm Al-Qura, Makkah' },
  { id: 5, label: 'Egyptian General Authority' },
  { id: 13, label: 'Diyanet (Turkey)' },
  { id: 12, label: 'UOIF (France)' },
  { id: 16, label: 'Dubai (UAE)' },
  { id: 10, label: 'Qatar' },
  { id: 9, label: 'Kuwait' },
  { id: 7, label: 'Tehran (Iran)' },
  { id: 11, label: 'Singapore' },
  { id: 15, label: 'Moonsighting Committee' },
  { id: 20, label: 'Indonesia (Kemenag)' },
  { id: 17, label: 'JAKIM (Malaysia)' },
  { id: 21, label: 'Morocco' },
  { id: 19, label: 'Algeria' },
  { id: 18, label: 'Tunisia' },
  { id: 23, label: 'Jordan' },
  { id: 8, label: 'Gulf Region' },
  { id: 14, label: 'Russia' },
  { id: 22, label: 'Portugal' },
  { id: 0, label: 'Shia Ithna-Ansari' },
];

type Ctx = {
  settings: Settings; update: (p: Partial<Settings>) => void;
  bookmarks: Bookmark[]; toggleBookmark: (b: Omit<Bookmark, 'at'>) => void;
  /** User playlists incl. delete tombstones (visiblePlaylists filters). */
  playlists: Playlist[];
  /** Insert/replace one playlist (stamps updatedAt unless given). */
  savePlaylist: (p: Playlist) => void;
  /** Replace the whole list (sync merge apply). */
  replacePlaylists: (list: Playlist[]) => void;
  upsertBookmark: (b: Bookmark) => void;
  /** Replace the whole list (foreign-account sync apply). */
  replaceBookmarks: (list: Bookmark[]) => void;
  isBookmarked: (s: number, a: number) => boolean;
  lastRead: LastRead; setLastRead: (l: LastRead) => void;
  streak: number; readToday: number; markRead: (n?: number) => void;
  /** Honest measurement: record ayahs actually dwelled on / listened
   *  to completion. Deduped per local day, so re-reading the same
   *  ayah never inflates the goal or the streak. */
  recordAyahsRead: (surah: number, ayahs: number[], seconds?: number) => void;
  /** Seconds spent reading/listening today (dwell + playback). */
  readingSecondsToday: number;
  clearAll: () => Promise<void>;
  /** True once persisted state has loaded. Until then `settings` etc.
   *  are defaults — sync must not treat them as user edits. */
  hydrated: boolean;
  colors: typeof DARK;
  /** Effective theme after resolving 'system' against the device. */
  resolvedTheme: 'dark' | 'light';
};
// v5 palette — built from Zakaria's logo green (#00BF62). One hue
// family, three depths: the logo's bright emerald is the accent
// (selected states, next prayer, progress — rationed), a deep
// forest shade of the same hue carries buttons and the hero, and
// warm ivory/brass neutrals keep it premium rather than generic
// "Islamic app green". Dark theme is the same family at midnight:
// green-black ground, bright logo-family primary.
// Contrast-audited (WCAG vs bg/surface/surface2):
// light muted 5.2/5.6/4.7, primary 5.0 on bg (white on it 5.4),
// goldLight (text-safe brass) 5.6, gold (ornament) 3.7;
// dark muted 9.0, primary 10.0 (ink on it 8.6), gold 8.9,
// heroMuted/heroGold on heroTo 8.4/9.0.
export const DARK = {
  // Grouped ground: near-black green behind elevated cards, so a
  // group reads as a card the way white-on-grey does in light.
  bg: '#0A100D', surface: '#171F1A', surface2: '#212B24', text: '#F2F1EC',
  muted: '#9DB8A6', gold: '#D3AC55', goldLight: '#E0BE6E', border: '#28342C',
  primary: '#35D48C', primarySoft: '#123527', onPrimary: '#04241A',
  separator: '#232E27', danger: '#E08A6F',
  heroFrom: '#0A4A32', heroTo: '#052E20', heroText: '#FFFFFF',
  heroMuted: '#A9CBBB', heroGold: '#E3C878', shadow: '#000000', pressed: '#1E2821',
};
export const LIGHT = {
  // Grouped ground: warm grey behind pure-white cards — the card
  // edge comes from the ground contrast, not a heavy border.
  bg: '#F2F0EA', surface: '#FFFFFF', surface2: '#EAE6DA', text: '#1C1A17',
  muted: '#6E675C', gold: '#9A7B2D', goldLight: '#7A5F1E', border: '#E4DED0',
  primary: '#087A4B', primarySoft: '#E1F2E8', onPrimary: '#FFFFFF',
  separator: '#ECE6D9', danger: '#B3402E',
  heroFrom: '#0A5C3F', heroTo: '#052E20', heroText: '#FFFFFF',
  heroMuted: '#A9CBBB', heroGold: '#E3C878', shadow: '#22352A', pressed: '#F1ECE1',
};

const StoreCtx = createContext<Ctx | null>(null);
export const useStore = () => {
  const c = useContext(StoreCtx);
  if (!c) throw new Error('store missing');
  return c;
};
/* v32 perf: theme is its own context. Colours only change on a theme
 * switch, so the dozens of rows/icons/cards that need nothing else no
 * longer re-render when bookmarks, streak or reading stats change. */
type ThemeCtxValue = { colors: typeof DARK; resolvedTheme: 'dark' | 'light' };
const ThemeCtx = createContext<ThemeCtxValue>({ colors: LIGHT, resolvedTheme: 'light' });
export const useTheme = () => useContext(ThemeCtx);
export const useColors = () => useContext(ThemeCtx).colors;
/* Settings likewise: screens that only read settings stop re-rendering
 * on bookmarks/streak/reading-progress updates. */
type SettingsCtxValue = { settings: Settings; update: (p: Partial<Settings>) => void };
const SettingsCtx = createContext<SettingsCtxValue | null>(null);
export const useSettings = () => {
  const c = useContext(SettingsCtx);
  if (!c) throw new Error('store missing');
  return c;
};

// Local calendar day, not UTC: a streak must roll over at the user's
// midnight, not London's.
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayKey = () => dayKey(new Date());

/* ------------------------------------------------------------------ */
/* Defensive parsing. Persisted / synced JSON is never trusted: one    */
/* corrupt key (or a payload from another app version) must degrade    */
/* to defaults for that slice only, never crash a screen that calls    */
/* .some()/.map() on it or wipe the slices that parsed fine.           */
/* ------------------------------------------------------------------ */

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const clampNum = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const strOr = (v: unknown, fallback: string, max = 80): string =>
  typeof v === 'string' && v.trim() ? v.slice(0, max) : fallback;
const boolOr = (v: unknown, fallback: boolean): boolean =>
  typeof v === 'boolean' ? v : fallback;
/* Stored coordinates are rounded to ~3dp (~110 m): plenty for
 * prayer times/qibla/nearby, never a precise location trail. */
const coordOr = (v: unknown, limit: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit
    ? Math.round(v * 1000) / 1000 : null;

const PRAYER_NAMES = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const;
const ALERT_PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const;

/** Merge an untrusted partial settings object over `base`, field by
 *  field. Unknown keys are dropped; invalid values keep the base. */
export function sanitizeSettings(raw: unknown, base: Settings = DEFAULTS): Settings {
  if (!isRecord(raw)) return base;
  const adjustments = { ...base.adjustments };
  if (isRecord(raw.adjustments)) {
    for (const k of PRAYER_NAMES) {
      adjustments[k] = Math.round(clampNum(raw.adjustments[k], adjustments[k], -60, 60));
    }
  }
  const prayerAlerts = { ...base.prayerAlerts };
  if (isRecord(raw.prayerAlerts)) {
    for (const k of ALERT_PRAYERS) {
      const v = raw.prayerAlerts[k];
      if (v === 'off' || v === 'silent' || v === 'notification') prayerAlerts[k] = v;
    }
  }
  const prayerSounds = { ...base.prayerSounds };
  if (isRecord(raw.prayerSounds)) {
    for (const k of ALERT_PRAYERS) {
      const v = raw.prayerSounds[k];
      if (v === 'adhan' || v === 'default') prayerSounds[k] = v;
    }
  }
  const themePreference = raw.themePreference === 'system' || raw.themePreference === 'dark'
    || raw.themePreference === 'light'
    ? raw.themePreference
    : raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : base.themePreference;
  return {
    // Unknown ids (corrupt, or from a newer app version) would make
    // every fetch fail; fall back to a known edition instead.
    translation: TRANSLATIONS.some(t => t.id === raw.translation)
      ? raw.translation as string : base.translation,
    reciter: isReciterId(normalizeReciterId(String(raw.reciter ?? '')))
      ? normalizeReciterId(String(raw.reciter)) : base.reciter,
    arabicSize: clampNum(raw.arabicSize, base.arabicSize, 20, 60),
    translationSize: clampNum(raw.translationSize, base.translationSize, 12, 26),
    city: strOr(raw.city, base.city),
    country: strOr(raw.country, base.country),
    method: METHODS.some(m => m.id === raw.method) ? raw.method as number : base.method,
    theme: themePreference === 'system' ? base.theme : themePreference,
    themePreference,
    showTransliteration: boolOr(raw.showTransliteration, base.showTransliteration),
    showTajweed: boolOr(raw.showTajweed, base.showTajweed),
    // Range-checked only; src/api.ts validates against its tafsir
    // list and falls back to the default for unknown ids.
    tafsir: Math.round(clampNum(raw.tafsir, base.tafsir, 1, 100000)),
    showTranslation: boolOr(raw.showTranslation, base.showTranslation),
    notifications: boolOr(raw.notifications, base.notifications),
    dailyGoal: Math.round(clampNum(raw.dailyGoal, base.dailyGoal, 1, 500)),
    useLocation: boolOr(raw.useLocation, base.useLocation),
    latitude: 'latitude' in raw ? coordOr(raw.latitude, 90) : base.latitude,
    longitude: 'longitude' in raw ? coordOr(raw.longitude, 180) : base.longitude,
    timezone: 'timezone' in raw
      ? (typeof raw.timezone === 'string' && raw.timezone.length <= 64
        && isValidTimeZone(raw.timezone) ? raw.timezone : null) : base.timezone,
    countryCode: 'countryCode' in raw
      ? (typeof raw.countryCode === 'string' && /^[A-Za-z]{2}$/.test(raw.countryCode)
        ? raw.countryCode.toUpperCase() : null)
      : base.countryCode,
    methodAuto: boolOr(raw.methodAuto, base.methodAuto),
    madhab: raw.madhab === 'hanafi' || raw.madhab === 'standard' ? raw.madhab : base.madhab,
    highLatitude: raw.highLatitude === 'recommended' || raw.highLatitude === 'middleofthenight'
      || raw.highLatitude === 'seventhofthenight' || raw.highLatitude === 'twilightangle'
      ? raw.highLatitude : base.highLatitude,
    adjustments,
    timeFormat: raw.timeFormat === '12h' || raw.timeFormat === '24h' ? raw.timeFormat : base.timeFormat,
    prayerAlerts,
    preReminderMinutes: Math.round(clampNum(raw.preReminderMinutes, base.preReminderMinutes, 0, 120)),
    uiLanguage: isUiLanguage(raw.uiLanguage) ? raw.uiLanguage : base.uiLanguage,
    adhanEnabled: boolOr(raw.adhanEnabled, base.adhanEnabled),
    adhanVoice: isAdhanVoiceId(raw.adhanVoice) ? raw.adhanVoice : base.adhanVoice,
    adhanFajrVoice: raw.adhanFajrVoice === 'same' || isAdhanVoiceId(raw.adhanFajrVoice)
      ? raw.adhanFajrVoice : base.adhanFajrVoice,
    prayerSounds,
    adhanVolume: clampAdhanVolume(raw.adhanVolume, base.adhanVolume),
  };
}

/** Integer in [min, max], or 0 — out-of-range ids are dropped, never
 *  clamped into a different surah/ayah than the one recorded. */
const intInRange = (v: unknown, min: number, max: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : 0;
};

export const MAX_BOOKMARKS = 6236; // every ayah in the Quran
export function sanitizeBookmarks(raw: unknown): Bookmark[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Bookmark[] = [];
  for (const b of raw.slice(0, MAX_BOOKMARKS * 2)) {
    if (!isRecord(b)) continue;
    const surah = intInRange(b.surah, 1, 114);
    const ayah = intInRange(b.ayah, 1, 286);
    if (!surah || !ayah) continue;
    const key = `${surah}:${ayah}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      surah, ayah,
      surahName: strOr(b.surahName, `Surah ${surah}`),
      arabic: typeof b.arabic === 'string' ? b.arabic.slice(0, 80) : '',
      ...(typeof b.note === 'string' && b.note ? { note: b.note.slice(0, 500) } : {}),
      // Clamp to now: a future `at` would win note merges forever.
      at: clampNum(b.at, 0, 0, Date.now()),
    });
    if (out.length >= MAX_BOOKMARKS) break;
  }
  return out.sort((a, b) => b.at - a.at);
}

export function sanitizeLastRead(raw: unknown): LastRead {
  if (!isRecord(raw)) return null;
  const surah = intInRange(raw.surah, 1, 114);
  const ayah = intInRange(raw.ayah, 1, 286);
  if (!surah || !ayah) return null;
  return {
    surah, ayah,
    surahName: strOr(raw.surahName, `Surah ${surah}`),
    globalAyah: Math.round(clampNum(raw.globalAyah, 0, 0, 6236)),
  };
}

/** `YYYY-MM-DD` -> non-negative ayah count; anything else dropped. */
export function sanitizeHistory(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) return {};
  const out: Record<string, number> = {};
  // Allow tomorrow for timezone travel; drop anything further out.
  const maxDay = dayKey(new Date(Date.now() + 24 * 3600 * 1000));
  let scanned = 0;
  let kept = 0;
  // Iterate without materialising every entry first, and stop at
  // the caps: a hostile/corrupt blob must not force unbounded work.
  for (const day in raw) {
    if (++scanned > 8000 || kept >= 3660) break;
    if (day.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > maxDay) continue;
    const n = Math.round(clampNum(raw[day], 0, 0, 10000));
    if (n > 0) { out[day] = n; kept++; }
  }
  return out;
}

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

/** Consecutive reading days ending today (or yesterday, if today has
 *  not started yet), with one-day leeway: a single missed day does
 *  not break the streak, two in a row do. Only days actually read
 *  count toward the number. */
export function computeStreak(history: Record<string, number>): number {
  const d = new Date();
  if (!history[dayKey(d)]) d.setDate(d.getDate() - 1);
  let streak = 0; let missed = 0;
  for (let i = 0; i < 3660; i++) {
    if (history[dayKey(d)]) { streak++; missed = 0; }
    else {
      missed++;
      if (missed > 1 || streak === 0) break;
    }
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

/** Cap the nearby-places cache (keys embed rounded coords): keep the
 *  newest 20 areas, drop anything older than a week. Called on
 *  hydration; location-off deletes the whole cache (see update()). */
export async function prunePlacesCache(deleteAll = false): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys())
      .filter(k => k.startsWith('alqiraa:places:'));
    if (!keys.length) return;
    if (deleteAll) { await AsyncStorage.multiRemove(keys); return; }
    const stamped = await Promise.all(keys.slice(0, 500).map(async k => {
      try {
        const v = parseJson(await AsyncStorage.getItem(k));
        return { k, t: isRecord(v) && typeof v.t === 'number' ? v.t : 0 };
      } catch { return { k, t: 0 }; }
    }));
    const now = Date.now();
    const cutoff = now - 7 * 24 * 3600 * 1000;
    const drop = [
      ...keys.slice(500),
      // Future stamps are corrupt/hostile: they would otherwise
      // sort newest and evade the age cutoff indefinitely.
      ...stamped.filter(x => x.t < cutoff || x.t > now).map(x => x.k),
      ...stamped.filter(x => x.t >= cutoff && x.t <= now)
        .sort((a, b) => b.t - a.t).slice(20).map(x => x.k),
    ];
    if (drop.length) await AsyncStorage.multiRemove([...new Set(drop)]);
  } catch { /* cache housekeeping is best-effort */ }
}

/* Account-switch wipe: sync.ts detects that the local library belongs
 * to a different account and calls this before merging anything, so
 * the previous account's data is never uploaded to (or shown to) the
 * next account. The provider registers its in-memory reset here. */
let libraryReset: (() => Promise<void>) | null = null;
export async function resetLocalLibraryForAccountSwitch(): Promise<void> {
  // Notes/highlights/collections (alqiraa:library:v1) are account
  // data too — they live outside the store, so wipe them here on
  // every path, including the in-memory cache and any open screens.
  try {
    const { clearNotesLibrary } = await import('./notes');
    await clearNotesLibrary();
  } catch { /* still wipe the keys below */ }
  if (libraryReset) { await libraryReset(); return; }
  await AsyncStorage.multiRemove([
    'alqiraa:bookmarks', 'alqiraa:playlists', 'alqiraa:lastRead',
    'alqiraa:history', 'alqiraa:readKeys:v1', 'alqiraa:readSeconds:v1',
    'alqiraa:library:v1', 'alqiraa:library:v1:corrupt',
  ]).catch(() => {});
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  // v37 full app language: keep the non-React language (Alert,
  // notifications, share) in sync, and arm native RTL for
  // Arabic/Urdu. forceRTL takes full layout effect on next launch;
  // TText applies writing direction immediately meanwhile.
  useEffect(() => {
    setCurrentLanguage(settings.uiLanguage);
    try {
      I18nManager.allowRTL(true);
      if (I18nManager.isRTL !== isRTL(settings.uiLanguage)) {
        I18nManager.forceRTL(isRTL(settings.uiLanguage));
      }
    } catch { /* RTL arming is best-effort */ }
  }, [settings.uiLanguage]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [lastRead, setLastReadState] = useState<LastRead>(null);
  const [streak, setStreak] = useState(0);
  const [readToday, setReadToday] = useState(0);
  const [readingSecondsToday, setReadingSecondsToday] = useState(0);
  const [hydrated, setHydrated] = useState(false);

  // Edits made before hydration lands (a fast tap, or the sync merge
  // applying a remote payload) must survive it: hydration replays
  // them over the persisted values instead of clobbering them.
  const preHydrationPatches = useRef<Partial<Settings>[]>([]);
  const preHydrationBookmarkToggles = useRef<Omit<Bookmark, 'at'>[]>([]);
  const preHydrationPlaylists = useRef<Playlist[]>([]);
  const preHydrationLastRead = useRef<{ set: boolean; value: LastRead }>({ set: false, value: null });
  const hydratedRef = useRef(false);
  // Serialises history/readKeys read-modify-write cycles: concurrent
  // recordAyahsRead/markRead calls used to read the same snapshot and
  // the later write silently dropped the earlier one's ayahs.
  const writeQueue = useRef<Promise<unknown>>(Promise.resolve());
  const wipeGen = useRef(0);
  const enqueueWrite = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const gen = wipeGen.current;
    const guarded = async (): Promise<T> => { if (gen !== wipeGen.current) return undefined as T; return job(); };
    const run = writeQueue.current.then(guarded, guarded);
    writeQueue.current = run.catch(() => {});
    return run;
  }, []);

  const refreshReadingStats = useCallback(async () => {
    try {
      const [hist, keys, secs] = await Promise.all([
        AsyncStorage.getItem('alqiraa:history'),
        AsyncStorage.getItem('alqiraa:readKeys:v1'),
        AsyncStorage.getItem('alqiraa:readSeconds:v1'),
      ]);
      const h = sanitizeHistory(parseJson(hist));
      // Unique ayahs seen today is the truth; the legacy count only
      // ever raises it (e.g. merged in from another device).
      let uniqueToday = 0;
      const k = parseJson(keys);
      if (isRecord(k) && Array.isArray(k[todayKey()])) {
        uniqueToday = new Set((k[todayKey()] as unknown[]).slice(0, MAX_BOOKMARKS).filter(x => typeof x === 'string' && x.length <= 12)).size;
      }
      const todayCount = Math.max(h[todayKey()] ?? 0, uniqueToday);
      setReadToday(todayCount);
      setStreak(computeStreak({ ...h, [todayKey()]: todayCount }));
      const sec = parseJson(secs);
      setReadingSecondsToday(isRecord(sec)
        ? clampNum(sec[todayKey()], 0, 0, 24 * 3600) : 0);
    } catch { /* stats are best-effort */ }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      // Each key loads independently: one corrupt value must not take
      // the rest down with it (the old single try/catch meant a bad
      // settings blob hid every bookmark, and the next toggle then
      // overwrote the bookmark file with a one-item list).
      const get = (key: string) => AsyncStorage.getItem(key).catch(() => null);
      const [s, b, l, pl] = await Promise.all([
        get('alqiraa:settings'), get('alqiraa:bookmarks'), get('alqiraa:lastRead'),
        get('alqiraa:playlists'),
      ]);
      if (!alive) return;

      const parsedSettings = parseJson(s);
      let nextSettings = sanitizeSettings(parsedSettings);
      // v6 migration: 30 was the old default Arabic size, so a saved
      // 30 almost certainly means "never changed it" — lift those
      // readers to the new bigger default.
      const migrated = await get('alqiraa:migratedArabic30');
      if (!migrated && isRecord(parsedSettings) && parsedSettings.arabicSize === 30) {
        nextSettings = { ...nextSettings, arabicSize: DEFAULTS.arabicSize };
      }
      if (!migrated) AsyncStorage.setItem('alqiraa:migratedArabic30','1').catch(()=>{});
      const hadPatches = preHydrationPatches.current.length > 0;
      for (const patch of preHydrationPatches.current) {
        nextSettings = sanitizeSettings(patch, nextSettings);
      }
      preHydrationPatches.current = [];
      setSettings(nextSettings);
      if (hadPatches || (s && JSON.stringify(nextSettings) !== s)) {
        AsyncStorage.setItem('alqiraa:settings', JSON.stringify(nextSettings)).catch(() => {});
      }

      let nextBookmarks = sanitizeBookmarks(parseJson(b));
      for (const t of preHydrationBookmarkToggles.current) {
        const exists = nextBookmarks.some(x => x.surah === t.surah && x.ayah === t.ayah);
        nextBookmarks = exists
          ? nextBookmarks.filter(x => !(x.surah === t.surah && x.ayah === t.ayah))
          : [{ ...t, at: Date.now() }, ...nextBookmarks];
      }
      // Re-sanitise after replay so pre-hydration edits cannot push
      // the list past the count/string/timestamp caps.
      nextBookmarks = sanitizeBookmarks(nextBookmarks);
      const hadToggles = preHydrationBookmarkToggles.current.length > 0;
      preHydrationBookmarkToggles.current = [];
      setBookmarks(nextBookmarks);
      if (hadToggles) {
        AsyncStorage.setItem('alqiraa:bookmarks', JSON.stringify(nextBookmarks)).catch(() => {});
      }

      let nextPlaylists = sanitizePlaylists(parseJson(pl));
      for (const edited of preHydrationPlaylists.current) {
        nextPlaylists = [edited, ...nextPlaylists.filter(x => x.id !== edited.id)];
      }
      // Aggregate caps hold across the replay too (savePlaylist's
      // per-save sanitising cannot see the not-yet-loaded list).
      nextPlaylists = sanitizePlaylists(nextPlaylists);
      const hadPlaylistEdits = preHydrationPlaylists.current.length > 0;
      preHydrationPlaylists.current = [];
      setPlaylists(nextPlaylists);
      if (hadPlaylistEdits) {
        AsyncStorage.setItem('alqiraa:playlists', JSON.stringify(nextPlaylists)).catch(() => {});
      }

      setLastReadState(preHydrationLastRead.current.set
        ? preHydrationLastRead.current.value
        : sanitizeLastRead(parseJson(l)));

      hydratedRef.current = true;
      void prunePlacesCache();
      await refreshReadingStats();
      if (!alive) return;
      setHydrated(true);
    })().catch(() => {
      // Never leave the app gated on a failed load.
      hydratedRef.current = true;
      if (alive) setHydrated(true);
    });
    return () => { alive = false; };
  }, [refreshReadingStats]);

  // Midnight rollover while the app stays open (or returns from the
  // background on a new day): readToday/streak must not keep showing
  // yesterday's numbers, and recordAyahsRead's max() must not pin
  // today's count to yesterday's total.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      const midnight = new Date();
      midnight.setHours(24, 0, 2, 0);
      timer = setTimeout(() => { void refreshReadingStats(); arm(); },
        Math.max(1000, midnight.getTime() - Date.now()));
    };
    arm();
    let lastDay = todayKey();
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active' && todayKey() !== lastDay) {
        lastDay = todayKey();
        void refreshReadingStats();
      }
    });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [refreshReadingStats]);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const update = useCallback((p: Partial<Settings>) => {
    // Legacy callers set `theme` directly: treat it as the preference.
    let patch = p.theme && !p.themePreference
      ? { ...p, themePreference: p.theme } : p;
    // Location switched off (and no manual place being saved in the
    // same patch): delete the stored coordinates so they stop being
    // used, and purge the places cache keyed by them. City/country
    // names stay, so prayer times fall back to the named place.
    // Also fires pre-hydration (ref still holds defaults), so the
    // explicit off deletes coordinates loaded from storage when
    // the patch is replayed. A manual
    // place saved in the same patch carries both coordinates and
    // is kept (rounded by sanitizeSettings).
    if (patch.useLocation === false
      && !(patch.latitude != null && patch.longitude != null)
      && (settingsRef.current.useLocation
        || settingsRef.current.latitude != null
        || settingsRef.current.longitude != null
        || !hydratedRef.current)) {
      patch = { ...patch, latitude: null, longitude: null };
      void prunePlacesCache(true);
    }
    if (!hydratedRef.current && preHydrationPatches.current.length < 100) {
      preHydrationPatches.current.push(patch);
    }
    setSettings(prev => {
      const next = sanitizeSettings(patch, prev);
      // Pre-hydration writes would overwrite the stored file with
      // defaults+patch before hydration reads it; hydration replays
      // the patch over the stored values and persists the merge.
      if (hydratedRef.current) {
        AsyncStorage.setItem('alqiraa:settings', JSON.stringify(next)).catch(() => {});
      }
      return next;
    });
  }, []);

  const toggleBookmark = useCallback((b: Omit<Bookmark, 'at'>) => {
    const clean = sanitizeBookmarks([{ ...b, at: Date.now() }])[0];
    if (!clean) return;
    const { at: _at, ...toggle } = clean;
    if (!hydratedRef.current) preHydrationBookmarkToggles.current.push(toggle);
    setBookmarks(prev => {
      const exists = prev.some(x => x.surah === clean.surah && x.ayah === clean.ayah);
      const next = exists ? prev.filter(x => !(x.surah === clean.surah && x.ayah === clean.ayah))
        : [clean, ...prev].slice(0, MAX_BOOKMARKS);
      if (hydratedRef.current) {
        AsyncStorage.setItem('alqiraa:bookmarks', JSON.stringify(next)).catch(() => {});
      }
      return next;
    });
  }, []);
  const upsertBookmark = useCallback((b: Bookmark) => {
    const clean = sanitizeBookmarks([b])[0]; if (!clean) return;
    setBookmarks(prev => {
      const next = [clean, ...prev.filter(x => !(x.surah===clean.surah && x.ayah===clean.ayah))].slice(0, MAX_BOOKMARKS);
      if (hydratedRef.current) AsyncStorage.setItem('alqiraa:bookmarks', JSON.stringify(next)).catch(()=>{});
      return next;
    });
  }, []);
  const savePlaylist = useCallback((p: Playlist) => {
    // Stamp now (never keep a future updatedAt); sanitising the whole
    // list below enforces the playlist-count and aggregate-item caps.
    const clean = sanitizePlaylists([{ ...p, updatedAt: Date.now() }])[0];
    if (!clean) return;
    if (!hydratedRef.current && preHydrationPlaylists.current.length < 200) {
      preHydrationPlaylists.current.push(clean);
    }
    setPlaylists(prev => {
      const next = sanitizePlaylists([clean, ...prev.filter(x => x.id !== clean.id)]);
      if (hydratedRef.current) {
        AsyncStorage.setItem('alqiraa:playlists', JSON.stringify(next)).catch(() => {});
      }
      return next;
    });
  }, []);
  const replaceBookmarks = useCallback((list: Bookmark[]) => {
    const clean = sanitizeBookmarks(list);
    setBookmarks(clean);
    if (hydratedRef.current) {
      AsyncStorage.setItem('alqiraa:bookmarks', JSON.stringify(clean)).catch(() => {});
    }
  }, []);
  const replacePlaylists = useCallback((list: Playlist[]) => {
    const clean = sanitizePlaylists(list);
    setPlaylists(clean);
    if (hydratedRef.current) {
      AsyncStorage.setItem('alqiraa:playlists', JSON.stringify(clean)).catch(() => {});
    }
  }, []);
  const isBookmarked = useCallback((s: number, a: number) =>
    bookmarks.some(x => x.surah === s && x.ayah === a), [bookmarks]);

  const setLastRead = useCallback((l: LastRead) => {
    const clean = sanitizeLastRead(l);
    if (!hydratedRef.current) preHydrationLastRead.current = { set: true, value: clean };
    setLastReadState(clean);
    if (clean) AsyncStorage.setItem('alqiraa:lastRead', JSON.stringify(clean)).catch(() => {});
    else AsyncStorage.removeItem('alqiraa:lastRead').catch(() => {});
  }, []);

  // Legacy counter, kept for the account-sync merge (auth.tsx lifts
  // today's count by a delta). The reader must NOT call this on open:
  // opening a surah is not reading. Use recordAyahsRead instead.
  const markRead = useCallback((n = 1) => {
    const delta = Math.round(clampNum(n, 0, 0, 10000));
    if (delta <= 0) return;
    setReadToday(prev => prev + delta);
    void enqueueWrite(async () => {
      const raw = await AsyncStorage.getItem('alqiraa:history').catch(() => null);
      const h = sanitizeHistory(parseJson(raw));
      h[todayKey()] = Math.min(10000, (h[todayKey()] ?? 0) + delta);
      await AsyncStorage.setItem('alqiraa:history', JSON.stringify(h)).catch(() => {});
      setStreak(computeStreak(h));
    }).catch(() => {});
  }, [enqueueWrite]);

  const recordAyahsRead = useCallback((surah: number, ayahs: number[], seconds = 0) => {
    const cleanAyahs = [...new Set(ayahs.slice(0, 286).map(a => intInRange(a, 1, 286)).filter(Boolean))];
    const cleanSurah = intInRange(surah, 1, 114);
    const cleanSeconds = clampNum(seconds, 0, 0, 3600);
    if ((cleanAyahs.length === 0 || cleanSurah < 1) && cleanSeconds <= 0) return;
    const today = todayKey();
    void enqueueWrite(async () => {
      try {
        const [keysRaw, histRaw, secsRaw] = await Promise.all([
          AsyncStorage.getItem('alqiraa:readKeys:v1'),
          AsyncStorage.getItem('alqiraa:history'),
          AsyncStorage.getItem('alqiraa:readSeconds:v1'),
        ]);
        const parsedKeys = parseJson(keysRaw);
        const keys: Record<string, string[]> = {};
        if (isRecord(parsedKeys)) {
          for (const [day, list] of Object.entries(parsedKeys).slice(0, 400)) {
            if (Array.isArray(list) && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
              keys[day] = list.slice(0, MAX_BOOKMARKS)
                .filter((x): x is string => typeof x === 'string' && x.length <= 12);
            }
          }
        }
        const seen = new Set(keys[today] ?? []);
        if (cleanSurah >= 1) cleanAyahs.forEach(a => seen.add(`${cleanSurah}:${a}`));
        keys[today] = [...seen];
        // Prune key lists older than 60 days; counts in history remain.
        const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 60);
        Object.keys(keys).forEach(k => { if (k < dayKey(cutoff)) delete keys[k]; });

        const h = sanitizeHistory(parseJson(histRaw));
        h[today] = Math.min(10000, Math.max(h[today] ?? 0, seen.size));

        const parsedSecs = parseJson(secsRaw);
        const secs: Record<string, number> = {};
        if (isRecord(parsedSecs)) {
          for (const [day, v] of Object.entries(parsedSecs).slice(0, 4000)) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
            const n = clampNum(v, 0, 0, 24 * 3600);
            if (n > 0) secs[day] = n;
          }
        }
        if (cleanSeconds > 0) secs[today] = Math.min(24 * 3600, (secs[today] ?? 0) + Math.round(cleanSeconds));

        await Promise.all([
          AsyncStorage.setItem('alqiraa:readKeys:v1', JSON.stringify(keys)),
          AsyncStorage.setItem('alqiraa:history', JSON.stringify(h)),
          AsyncStorage.setItem('alqiraa:readSeconds:v1', JSON.stringify(secs)),
        ]);
        // Only lift today's counters if this write is still for today
        // (a queued write can land after midnight).
        if (today === todayKey()) {
          setReadToday(prev => Math.max(prev, h[today]));
          if (cleanSeconds > 0) setReadingSecondsToday(secs[today] ?? 0);
        }
        setStreak(computeStreak(h));
      } catch { /* measurement is best-effort, never block reading */ }
    }).catch(() => {});
  }, [enqueueWrite]);

  const clearAll = useCallback(async () => {
    wipeGen.current++;
    try { const { clearApiCaches } = await import('./api'); clearApiCaches(); } catch {}
    try { const { resetNotesCache } = await import('./notes'); resetNotesCache(); } catch {}
    try { const { deleteAllDownloads } = await import('./downloads'); await deleteAllDownloads(); } catch {}
    // Keep the first-run flags: clearing data is not a reinstall, and
    // wiping them re-ran the auth splash + onboarding on next launch
    // while the in-memory gates disagreed until then.
    const KEEP = new Set([
      'alqiraa:onboarded', 'alqiraa:authChoice', 'alqiraa:whatsNewSeenVersion',
    ]);
    try {
      const keys = await AsyncStorage.getAllKeys();
      await AsyncStorage.multiRemove(
        keys.filter(k => k.startsWith('alqiraa:') && !KEEP.has(k)));
    } catch { /* still reset in-memory state below */ }
    preHydrationPatches.current = [];
    preHydrationBookmarkToggles.current = [];
    preHydrationLastRead.current = { set: true, value: null };
    setBookmarks([]); setPlaylists([]); setLastReadState(null); setReadToday(0); setStreak(0);
    setReadingSecondsToday(0); setSettings(DEFAULTS);
  }, []);

  // In-memory + persisted wipe for an account switch (see
  // resetLocalLibraryForAccountSwitch). Device preferences that are
  // not account data (language, appearance) survive; place, library
  // and reading data do not.
  useEffect(() => {
    libraryReset = async () => {
      wipeGen.current++;
      preHydrationPatches.current = [];
      preHydrationBookmarkToggles.current = [];
      preHydrationPlaylists.current = [];
      preHydrationLastRead.current = { set: true, value: null };
      const keep = settingsRef.current;
      const nextSettings: Settings = {
        ...DEFAULTS, uiLanguage: keep.uiLanguage,
        themePreference: keep.themePreference, theme: keep.theme,
      };
      setBookmarks([]); setPlaylists([]); setLastReadState(null);
      setReadToday(0); setStreak(0); setReadingSecondsToday(0);
      setSettings(nextSettings);
      await AsyncStorage.multiRemove([
        'alqiraa:bookmarks', 'alqiraa:playlists', 'alqiraa:lastRead',
        'alqiraa:history', 'alqiraa:readKeys:v1', 'alqiraa:readSeconds:v1',
        // Belt-and-braces: clearNotesLibrary already removed these.
        'alqiraa:library:v1', 'alqiraa:library:v1:corrupt',
      ]).catch(() => {});
      await AsyncStorage.setItem('alqiraa:settings', JSON.stringify(nextSettings)).catch(() => {});
      void prunePlacesCache(true);
    };
    return () => { libraryReset = null; };
  }, []);

  const resolvedTheme: 'dark' | 'light' =
    settings.themePreference === 'system'
      ? (systemScheme === 'dark' ? 'dark' : 'light')
      : settings.themePreference;

  // Stable settings identity between renders: recreating it on
  // every provider render defeated memoised rows app-wide.
  const exposedSettings = useMemo(
    () => ({ ...settings, theme: resolvedTheme }), [settings, resolvedTheme]);
  const value = useMemo<Ctx>(() => ({
    settings: exposedSettings, update, bookmarks, toggleBookmark, upsertBookmark, replaceBookmarks, isBookmarked,
    playlists, savePlaylist, replacePlaylists,
    lastRead, setLastRead, streak, readToday, markRead, recordAyahsRead,
    readingSecondsToday, clearAll, hydrated,
    colors: resolvedTheme === 'dark' ? DARK : LIGHT,
    resolvedTheme,
  }), [exposedSettings, update, bookmarks, toggleBookmark, upsertBookmark, replaceBookmarks, isBookmarked, playlists, savePlaylist, replacePlaylists, lastRead, setLastRead, streak, readToday, markRead, recordAyahsRead, readingSecondsToday, clearAll, hydrated, resolvedTheme]);

  const themeValue = useMemo<ThemeCtxValue>(() => ({
    colors: resolvedTheme === 'dark' ? DARK : LIGHT, resolvedTheme,
  }), [resolvedTheme]);
  const settingsValue = useMemo<SettingsCtxValue>(
    () => ({ settings: exposedSettings, update }), [exposedSettings, update]);
  return (
    <ThemeCtx.Provider value={themeValue}>
      <SettingsCtx.Provider value={settingsValue}>
        <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>
      </SettingsCtx.Provider>
    </ThemeCtx.Provider>
  );
}
