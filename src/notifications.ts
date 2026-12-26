/**
 * Prayer notification scheduling (P0-3).
 *
 * - Per-prayer mode: off / silent (banner, no sound) / notification (sound).
 * - Optional pre-prayer reminder (5/10/15/30 min before).
 * - Scheduled 30 days ahead from the on-device calculation when coords are
 *   known; city-only users get Aladhan calendarByCity (city string only,
 *   never precise GPS). iOS keeps at most 64 pending notifications, so we
 *   schedule the soonest 60 and top up on every app open / settings change.
 *
 * Sound: per prayer, the adhan (chosen voice, Fajr may differ) or
 * the system 'default' tone. Licence-safe recordings are bundled
 * (src/adhan.ts) and listed in the expo-notifications plugin
 * `sounds` entry, so a development/production build plays the
 * adhan opening as the alert sound. Expo Go cannot bundle custom
 * sounds, so there the system tone plays and tapping the alert
 * opens the full adhan in-app. iOS caps any notification sound at
 * 30 seconds, so the alert carries the opening; the full-length
 * adhan plays in-app (app/adhan.tsx).
 *
 * Widgets: every (re)schedule also pushes the upcoming prayers to the
 * home/Lock Screen widget and iOS Live Activity (widgets/), which are
 * no-ops in Expo Go.
 */
import { translate } from './i18n';
import { Platform } from 'react-native';
import { IS_REAL_BUILD } from './buildEnv';
import * as Notifications from 'expo-notifications';
import { Directory, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { syncPrayerWidget, type PrayerTimelineEntry } from '../widgets/syncPrayerWidget';
import { EMPTY_PRAYER_WIDGET_PROPS } from '../widgets/types';
import { fetchPrayerMonthByCity } from './api';
import {
  computePrayerDay, isValidCoords, ObligatoryPrayer, PrayerCalcOptions,
} from './prayerCalc';
import type { Settings } from './store';
import { ADHAN_VOICES, voiceForPrayer, type AdhanVoice } from './adhan';
import AsyncStorage from './storage';
import {
  addCivilDays, civilDateToLocalDate, civilToday, formatHHMMInZone,
  resolveTimeZone, zonedWallToInstant, type CivilDate,
} from './region';
import {
  planReminders, sanitizeReminders, REMINDERS_KEY,
  type Reminder, type ReminderPrayer,
} from './reminders';

export const ALERT_PRAYERS: ObligatoryPrayer[] =
  ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
export const PRE_REMINDER_OPTIONS = [0, 5, 10, 15, 30] as const;

/** Per-prayer alert sound. Stored (once the settings UI lands) as
 *  settings.prayerSounds[prayer]; read defensively until then. */
export type PrayerSoundMode = 'adhan' | 'default';

/** Licence-safe adhan recordings are bundled (src/adhan.ts). */
export const ADHAN_BUNDLED = true;


/** True only when the adhan can really play on this install. */
export function adhanSoundAvailable(): boolean {
  return ADHAN_BUNDLED && IS_REAL_BUILD;
}

type SoundSettings = { liveActivityEnabled?: boolean };

function soundModeFor(settings: Settings, prayer: ObligatoryPrayer): PrayerSoundMode {
  if (settings.adhanEnabled === false) return 'default';
  const mode = settings.prayerSounds?.[prayer];
  return mode === 'default' || mode === 'adhan' ? mode : 'adhan';
}

function voiceFor(settings: Settings, prayer: ObligatoryPrayer): AdhanVoice {
  return voiceForPrayer(prayer, settings.adhanVoice, settings.adhanFajrVoice);
}

function liveActivityEnabled(settings: Settings): boolean {
  return (settings as Settings & SoundSettings).liveActivityEnabled !== false;
}

const ID_PREFIX = 'alqiraa-prayer-';
const REMINDER_ID_PREFIX = 'alqiraa-reminder-';
const DAYS_AHEAD = 30;
const MAX_SCHEDULED = Platform.OS === 'ios' ? 60 : 600; // iOS pending limit is 64; Android has no such cap.

export type SchedulePlace = {
  city: string; country: string;
  coords: { latitude: number; longitude: number } | null;
  /** IANA timezone of the place; wall times + civil dates use it. */
  timezone?: string | null;
};

/** Format an instant as the place reads it (12h/24h per settings). */
export function formatInPlace(at: Date, settings: Settings, place: SchedulePlace): string {
  const hhmm = formatHHMMInZone(at, resolveTimeZone(place.timezone ?? settings.timezone));
  if (settings.timeFormat === '24h' || !hhmm) return hhmm;
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export async function loadReminders(): Promise<Reminder[]> {
  try {
    const raw = await AsyncStorage.getItem(REMINDERS_KEY);
    return sanitizeReminders(raw ? JSON.parse(raw) : []);
  } catch { return []; }
}

export async function saveReminders(reminders: Reminder[]): Promise<Reminder[]> {
  const clean = sanitizeReminders(reminders);
  await AsyncStorage.setItem(REMINDERS_KEY, JSON.stringify(clean)).catch(() => {});
  return clean;
}

let handlerSet = false;
function ensureHandler() {
  if (handlerSet) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    // Silent-mode prayers carry data.silent: without this the handler
    // asked the OS to play a sound for every foreground notification,
    // including the ones the user explicitly set to silent.
    handleNotification: async notification => ({
      shouldShowBanner: true, shouldShowList: true,
      shouldPlaySound: notification.request.content.data?.silent !== true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureAndroidChannels() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('prayer', {
    name: 'Prayer times',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
  }).catch(() => {});
  await Notifications.setNotificationChannelAsync('prayer-silent', {
    name: 'Prayer times (silent)',
    importance: Notifications.AndroidImportance.LOW,
    sound: null,
    vibrationPattern: null,
  }).catch(() => {});
  await Notifications.setNotificationChannelAsync('prayer-reminder', {
    name: 'Prayer reminders',
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: 'default',
  }).catch(() => {});
  // Separate channel per voice: Android binds the sound to the
  // channel, and a channel's sound cannot be changed after creation,
  // so switching voice must switch channel. Only created in real
  // builds where the raw resources exist — referencing a missing
  // resource would silence prayer alerts.
  if (adhanSoundAvailable()) {
    for (const voice of ADHAN_VOICES) {
      await Notifications.setNotificationChannelAsync(`prayer-adhan-${voice.id}`, {
        name: `Prayer times (adhan · ${voice.label})`,
        importance: Notifications.AndroidImportance.HIGH,
        sound: voice.androidSound,
        vibrationPattern: [0, 250, 250, 250],
      }).catch(() => {});
    }
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  ensureHandler();
  const perm = await Notifications.requestPermissionsAsync().catch(() => null);
  if (perm?.granted) {
    await ensureAndroidChannels();
    // Android 12+: without the exact-alarm grant, prayer alerts are
    // silently deferred by the OS and can arrive late. Ask once,
    // through the system screen; denial just keeps inexact alerts.
    if (Platform.OS === 'android') {
      try {
        const exact = await Notifications.getExactAlarmPermissionsAsync();
        if (!exact.granted) await Notifications.requestExactAlarmPermissionsAsync();
      } catch { /* older Android / Expo Go: nothing to ask */ }
    }
  }
  return !!perm?.granted;
}

/* Scheduling is serialised through one chain. Bell cycling, minute
 * steppers and tab-focus top-ups can all ask for a rebuild within the
 * same second; unserialised, their cancel+schedule passes interleave
 * and the user ends up with duplicates, a half-empty schedule, or the
 * older settings winning. */
let scheduleChain: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = scheduleChain.then(fn, fn);
  scheduleChain = run.catch(() => {});
  return run;
}

async function cancelPrayerNotificationsNow(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.all(
    scheduled
      .filter(n => n.identifier.startsWith(ID_PREFIX) || n.identifier.startsWith(REMINDER_ID_PREFIX))
      .map(n => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
  );
}

/** Cancel only our prayer notifications, leaving anything else untouched.
 *  Also drops any debounced resync still waiting, so turning reminders
 *  off can never be undone a second later by a queued rebuild. */
export function cancelPrayerNotifications(): Promise<void> {
  clearPendingSync();
  lastSync = null;
  return enqueue(cancelPrayerNotificationsNow);
}

/**
 * Device-artifact wipe shared by Clear-all-data (More) and Delete
 * account (Profile), run after the store/profile storage wipe.
 * Cancels every scheduled prayer + user-reminder notification (their
 * bodies embed reminder titles/notes), deletes the exported library
 * backup left in cache after sharing, orphaned recitation-practice
 * recordings (expo-audio cache dirs), the persisted profile photo and
 * playlist covers, and clears the expo-image disk/memory caches that
 * hold copies of those photos. Also re-removes the Ask history /
 * recent-search keys in case the main storage wipe failed silently.
 *
 * Returns false if anything could not be removed or verified gone,
 * so callers can surface a failure instead of reporting false success
 * (the underlying clearAll/deleteAllDownloads swallow their errors).
 */
export async function wipeDeviceArtifacts(): Promise<boolean> {
  let ok = true;
  const attempt = async (fn: () => Promise<unknown> | unknown): Promise<void> => {
    try { await fn(); } catch { ok = false; }
  };
  await attempt(() => cancelPrayerNotifications());
  // Already-delivered alerts sit in the tray / Notification Center
  // with reminder titles/notes (and prayer times) in them; cancelling
  // the schedule does not remove those. Web has no tray to dismiss.
  if (Platform.OS !== 'web') {
    await attempt(() => Notifications.dismissAllNotificationsAsync());
  }
  // The widget timeline / Live Activity retain the city + prayer
  // times independently of notifications: push the empty props (the
  // widget's not-synced state) and end any Live Activity. A single
  // empty entry is used because syncPrayerWidget no-ops on [].
  await attempt(() => syncPrayerWidget(
    [{ startsAt: new Date(), props: EMPTY_PRAYER_WIDGET_PROPS }],
    { liveActivity: false },
  ));
  await attempt(async () => {
    const left = await Notifications.getAllScheduledNotificationsAsync();
    if (left.some(n => n.identifier.startsWith(ID_PREFIX)
      || n.identifier.startsWith(REMINDER_ID_PREFIX))) ok = false;
  });
  const deleteDir = (dir: Directory): void => {
    if (dir.exists) dir.delete();
    if (dir.exists) ok = false;
  };
  // Exported notes/highlights backup written for sharing; practice
  // recordings (iOS: cache/ExpoAudio, Android: cache/Audio).
  await attempt(() => deleteDir(new Directory(Paths.cache, 'alqiraa-export')));
  await attempt(() => deleteDir(new Directory(Paths.cache, 'ExpoAudio')));
  await attempt(() => deleteDir(new Directory(Paths.cache, 'Audio')));
  await attempt(() => {
    const dir = new Directory(Paths.document, 'alqiraa');
    if (!dir.exists) return;
    const personal = (name: string): boolean =>
      name.startsWith('profile-avatar-') || name.startsWith('playlist-cover-');
    for (const entry of dir.list()) {
      if (personal(entry.name)) entry.delete();
    }
    if (dir.exists && dir.list().some(e => personal(e.name))) ok = false;
    // Everything else under document/alqiraa is user data too
    // (offline downloads, search index): clearAll's deleteAllDownloads
    // swallows its errors in the store, so anything still here means
    // the wipe did not land and success must not be reported.
    if (dir.exists && dir.list().length > 0) ok = false;
  });
  await attempt(async () => { if (!await Image.clearDiskCache()) ok = false; });
  await attempt(async () => { if (!await Image.clearMemoryCache()) ok = false; });
  await attempt(() => AsyncStorage.multiRemove([
    'alqiraa:askHistory:v1', 'alqiraa:recentSearches',
  ]));
  // Verify the main storage wipe really landed: representative keys
  // must be gone, or the user is told data was cleared when it was not.
  await attempt(async () => {
    for (const key of [
      'alqiraa:settings', 'alqiraa:bookmarks', 'alqiraa:playlists',
      'alqiraa:reminders:v1', 'alqiraa:askHistory:v1',
      'alqiraa:recentSearches', 'alqiraa:profileName', 'alqiraa:profile',
    ]) {
      if (await AsyncStorage.getItem(key) != null) ok = false;
    }
  });
  return ok;
}

type Planned = {
  at: Date; title: string; body: string; silent: boolean; reminder: boolean;
  prayer: ObligatoryPrayer; sound: PrayerSoundMode; voice?: AdhanVoice;
  /** User reminder id when this entry is one (shared budget, own prefix). */
  userReminderId?: string;
};

type UpcomingPrayer = { name: ObligatoryPrayer; at: Date };

async function planNotifications(
  settings: Settings, place: SchedulePlace,
): Promise<{ planned: Planned[]; upcoming: UpcomingPrayer[] }> {
  const tz = resolveTimeZone(place.timezone ?? settings.timezone);
  const calc: PrayerCalcOptions = {
    method: settings.method, madhab: settings.madhab,
    highLatitude: settings.highLatitude, adjustments: settings.adjustments,
    timeZone: tz,
  };
  const now = new Date();
  const planned: Planned[] = [];
  const upcoming: UpcomingPrayer[] = [];
  // Corrupt stored coords must degrade to the city path, not throw
  // inside computePrayerDay and kill the whole schedule.
  const coords = isValidCoords(place.coords) ? place.coords : null;
  // Notification bodies deliberately omit the city: anyone seeing the
  // lock screen / notification shade / paired watch would otherwise
  // learn the user's city alongside their prayer schedule. The city
  // stays visible in-app (and in the widget the user opted into).
  const pre = PRE_REMINDER_OPTIONS.includes(
    settings.preReminderMinutes as (typeof PRE_REMINDER_OPTIONS)[number])
    ? settings.preReminderMinutes : 0;

  // City-only fallback: fetch the (at most two) calendar months spanned.
  let monthTimings: Record<string, Record<string, string>> = {};
  const startCivil = civilToday(tz, now);
  if (!coords) {
    const months = new Set<string>();
    for (let d = -1; d < DAYS_AHEAD; d++) {
      const c = addCivilDays(startCivil, d);
      months.add(`${c.year}-${c.month}`);
    }
    for (const key of months) {
      const [y, m] = key.split('-').map(Number);
      const part = await fetchPrayerMonthByCity(place.city, place.country, calc, y, m)
        .catch(() => ({}));
      monthTimings = { ...monthTimings, ...part };
    }
  }

  // Prayer instants per place-local civil date, reused by alerts and
  // prayer-relative user reminders. Dates are the place's, so a user
  // in Sydney (already tomorrow in Dublin) gets Sydney's day.
  const prayerCache = new Map<string, Partial<Record<ReminderPrayer, Date>>>();
  const prayerTimesOn = (civil: CivilDate): Partial<Record<ReminderPrayer, Date>> => {
    const key = `${civil.year}-${civil.month}-${civil.day}`;
    const hit = prayerCache.get(key);
    if (hit) return hit;
    const times: Partial<Record<ReminderPrayer, Date>> = {};
    if (coords) {
      try {
        const day = computePrayerDay(coords, civilDateToLocalDate(civil), calc);
        for (const name of [...ALERT_PRAYERS, 'Sunrise'] as ReminderPrayer[]) {
          times[name] = day.times[name];
        }
      } catch { /* uncomputable day: no times, never guessed */ }
    } else {
      const timings = monthTimings[key];
      if (timings) {
        for (const name of [...ALERT_PRAYERS, 'Sunrise'] as ReminderPrayer[]) {
          const m = String(timings[name] ?? '').match(/(\d{1,2}):(\d{2})/);
          if (!m) continue;
          const h = Number(m[1]); const min = Number(m[2]);
          if (h > 23 || min > 59) continue;
          times[name] = zonedWallToInstant(civil, h, min, tz);
        }
      }
    }
    prayerCache.set(key, times);
    return times;
  };

  for (let d = 0; d < DAYS_AHEAD; d++) {
    const civil = addCivilDays(startCivil, d);
    const times = prayerTimesOn(civil);

    for (const name of ALERT_PRAYERS) {
      const rawMode = settings.prayerAlerts?.[name];
      const mode = rawMode === 'off' || rawMode === 'silent' ? rawMode : 'notification';
      const at = times[name];
      if (!at || !Number.isFinite(at.getTime())) continue;
      // The widget/Live Activity show the next prayer even when its
      // alert is off or silent, so collect every future prayer.
      if (at > now) upcoming.push({ name, at });
      if (mode === 'off') continue;
      if (at > now) {
        planned.push({
          at,
          title: translate(settings.uiLanguage, `${name} prayer`),
          body: translate(settings.uiLanguage, `It is time for ${name} (${formatInPlace(at, settings, place)}).`),
          silent: mode === 'silent',
          reminder: false,
          prayer: name,
          sound: soundModeFor(settings, name), voice: voiceFor(settings, name),
        });
      }
      if (pre > 0) {
        const remindAt = new Date(at.getTime() - pre * 60_000);
        if (remindAt > now) {
          planned.push({
            at: remindAt,
            title: translate(settings.uiLanguage, `${name} in ${pre} minutes`),
            body: translate(settings.uiLanguage, `${name} is at ${formatInPlace(at, settings, place)}.`),
            silent: mode === 'silent',
            reminder: true,
            prayer: name,
            // A pre-reminder is a nudge, never the adhan itself.
            sound: 'default',
          });
        }
      }
    }
  }

  // User reminders share the same iOS budget: merge, then soonest 60
  // overall win and the rest top up on next app open. A daily
  // reminder's next occurrence is always within a day, so it is
  // never the one squeezed out; far-out prayer alerts are.
  const reminders = await loadReminders();
  for (const { reminder, at } of planReminders(reminders, {
    timeZone: tz, now, daysAhead: DAYS_AHEAD,
    prayerTimeOn: (civil, prayer) => prayerTimesOn(civil)[prayer] ?? null,
  })) {
    planned.push({
      at,
      title: translate(settings.uiLanguage, reminder.title),
      body: reminder.note
        || (reminder.kind === 'prayer'
          ? `${reminder.offsetMinutes === 0 ? 'Time for' : reminder.offsetMinutes < 0
            ? `${-reminder.offsetMinutes} min before` : `${reminder.offsetMinutes} min after`} ${reminder.prayer} · ${formatInPlace(at, settings, place)}`
          : `Reminder · ${formatInPlace(at, settings, place)}`),
      silent: false, reminder: true, prayer: 'Fajr', sound: 'default',
      userReminderId: reminder.id,
    });
  }

  // De-dupe identical instants+titles (minute adjustments can make a
  // reminder land exactly on another prayer's alert with the same
  // wording), then soonest-first up to the iOS pending cap. With a
  // pre-reminder on, 60 slots cover ~6 days rather than 30 — the
  // schedule is topped up on every app open (see sync below).
  const seen = new Set<string>();
  const deduped = planned
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .filter(p => {
      const key = p.userReminderId ? `r:${p.userReminderId}:${p.at.getTime()}` : `${p.at.getTime()}:${p.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  upcoming.sort((a, b) => a.at.getTime() - b.at.getTime());
  return { planned: deduped, upcoming };
}

/** Widget timeline: each entry becomes "next prayer" at the previous
 *  prayer's time, so iOS rolls the widget forward on its own. */
function widgetEntries(
  settings: Settings, place: SchedulePlace, upcoming: UpcomingPrayer[],
): PrayerTimelineEntry[] {
  const next = upcoming.slice(0, 12);
  return next.map((prayer, i) => ({
    startsAt: i === 0 ? new Date() : next[i - 1].at,
    props: {
      nextPrayer: prayer.name,
      nextPrayerAt: prayer.at.getTime(),
      timeLabel: formatInPlace(prayer.at, settings, place),
      city: (place.city ?? '').trim(),
      followingPrayer: next[i + 1]?.name ?? '',
      followingTimeLabel: next[i + 1]
        ? formatInPlace(next[i + 1].at, settings, place) : '',
    },
  }));
}

async function syncWidgets(
  settings: Settings, place: SchedulePlace, upcoming: UpcomingPrayer[],
): Promise<void> {
  await syncPrayerWidget(widgetEntries(settings, place, upcoming), {
    liveActivity: liveActivityEnabled(settings),
  }).catch(() => {});
}

/**
 * (Re)schedule prayer notifications from current settings + resolved place.
 * Call on app open and whenever location/method/madhab/adjustments/alert
 * settings change. Returns how many were scheduled, or -1 without permission.
 */
export function schedulePrayerNotifications(
  settings: Settings, place: SchedulePlace,
): Promise<number> {
  return enqueue(() => schedulePrayerNotificationsNow(settings, place));
}

async function schedulePrayerNotificationsNow(
  settings: Settings, place: SchedulePlace,
): Promise<number> {
  ensureHandler();
  const { planned, upcoming } = await planNotifications(settings, place);
  // Widgets/Live Activity don't need notification permission and must
  // stay fresh even if alerts are denied or switched off.
  await syncWidgets(settings, place, upcoming);
  // Prayer alerts off must not silence the user's own reminders.
  const anyAlertOn = ALERT_PRAYERS.some(n => (settings.prayerAlerts?.[n] ?? 'notification') !== 'off');
  if (settings.notifications && anyAlertOn && upcoming.length === 0) return -1;
  const effective = (settings.notifications
    ? planned : planned.filter(p => p.userReminderId)).slice(0, MAX_SCHEDULED);
  if (!effective.length) {
    await cancelPrayerNotificationsNow();
    return 0;
  }
  const perm = await Notifications.getPermissionsAsync().catch(() => null);
  if (!perm?.granted) return -1;
  await ensureAndroidChannels();
  await cancelPrayerNotificationsNow();
  const adhan = adhanSoundAvailable();
  let count = 0;
  for (const [i, p] of effective.entries()) {
    // Planning + cancelling takes a moment; a trigger already well
    // in the past would fire immediately on iOS as a stale alert.
    if (p.at.getTime() < Date.now() - 60_000) continue;
    const useAdhan = adhan && !p.silent && !p.reminder && p.sound === 'adhan';
    await Notifications.scheduleNotificationAsync({
      identifier: `${p.userReminderId ? REMINDER_ID_PREFIX : ID_PREFIX}${p.at.getTime()}-${p.userReminderId ?? (p.reminder ? 'pre' : 'at')}-${i}`,
      content: {
        title: p.title,
        body: p.body,
        // iOS picks the sound from here (≤30s file in the bundle);
        // Android ignores this and uses the channel's sound below.
        sound: p.silent ? false : useAdhan && p.voice ? p.voice.soundFile : 'default',
        data: {
          silent: p.silent, reminder: p.reminder, prayer: p.prayer,
          // Tap opens the full adhan in-app even where the alert
          // itself could only play the system tone (Expo Go).
          adhan: !p.silent && !p.reminder && p.sound === 'adhan' && !p.userReminderId,
          voice: p.voice?.id ?? null, userReminderId: p.userReminderId ?? null,
        },
        interruptionLevel: p.silent ? 'passive' : p.reminder ? 'active' : 'timeSensitive',
      },
      // Android reads the channel from the TRIGGER, not content —
      // putting it in content silently sent every alert (incl.
      // silent prayers) to the default loud channel.
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.at,
        ...(Platform.OS === 'android'
          ? { channelId: p.silent ? 'prayer-silent' : p.reminder ? 'prayer-reminder' : useAdhan && p.voice ? `prayer-adhan-${p.voice.id}` : 'prayer' }
          : {}),
      },
    }).then(() => { count++; }).catch(() => {});
  }
  return count;
}

// Avoid re-scheduling 60 notifications on every tab focus: identical
// signature within the hour is a no-op (app-open top-up still happens
// because the signature includes the calendar date).
let lastSync: { signature: string; at: number } | null = null;

export function prayerNotificationSignature(settings: Settings, place: SchedulePlace): string {
  return JSON.stringify({
    date: new Date().toDateString(),
    city: place.city, country: place.country,
    coords: isValidCoords(place.coords)
      ? [place.coords.latitude.toFixed(3), place.coords.longitude.toFixed(3)] : null,
    method: settings.method, madhab: settings.madhab,
    highLatitude: settings.highLatitude, adjustments: settings.adjustments,
    notifications: settings.notifications,
    alerts: settings.prayerAlerts, pre: settings.preReminderMinutes,
    sounds: settings.prayerSounds ?? null,
    adhanEnabled: settings.adhanEnabled ?? null,
    adhanVoice: settings.adhanVoice ?? null,
    adhanFajrVoice: settings.adhanFajrVoice ?? null,
    liveActivity: liveActivityEnabled(settings),
    // Notification bodies embed formatted times: a 12h/24h switch must
    // rebuild them, or reminders keep the old format for up to a day.
    timeFormat: settings.timeFormat,
    // v37: notification wording follows the app language.
    uiLanguage: settings.uiLanguage,
    tz: resolveTimeZone(place.timezone ?? settings.timezone),
    deviceTz: Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
  });
}

/* Resyncs are debounced and coalesced: tapping a minute stepper ten
 * times (or cycling bells) used to fire ten full 60-notification
 * rebuilds that raced each other. Only the latest settings rebuild,
 * once the taps settle. */
let pendingSync: {
  settings: Settings; place: SchedulePlace; force: boolean;
  timer: ReturnType<typeof setTimeout>;
  resolvers: (() => void)[];
} | null = null;

function clearPendingSync() {
  if (!pendingSync) return;
  clearTimeout(pendingSync.timer);
  pendingSync.resolvers.forEach(r => r());
  pendingSync = null;
}

/** Reschedule if enabled and anything relevant changed (or `force`). */
export function syncPrayerNotifications(
  settings: Settings, place: SchedulePlace, force = false,
): Promise<void> {
  // Prayer notifications off still syncs widgets and the user's own
  // reminders; only skip when there is provably nothing to schedule.
  if (!settings.notifications && !IS_REAL_BUILD && !force) {
    return loadReminders().then(reminders => {
      if (!reminders.some(r => r.enabled)) {
        clearPendingSync();
        return undefined;
      }
      return syncPrayerNotifications(settings, place, true);
    }).catch(() => undefined) as Promise<void>;
  }
  return new Promise(resolve => {
    const resolvers = pendingSync ? [...pendingSync.resolvers, resolve] : [resolve];
    if (pendingSync) clearTimeout(pendingSync.timer);
    const timer = setTimeout(() => {
      const pending = pendingSync;
      pendingSync = null;
      if (!pending) { resolve(); return; }
      void (async () => {
        try {
          const signature = prayerNotificationSignature(pending.settings, pending.place);
          if (!pending.force && lastSync?.signature === signature
            && Date.now() - lastSync.at < 60 * 60_000) return;
          const count = await schedulePrayerNotifications(
            pending.settings, pending.place).catch(() => -1);
          // Only a successful schedule earns the one-hour no-op window.
          // Caching the signature before scheduling (the old behaviour)
          // meant a permission denial or transient failure suppressed
          // every retry for an hour.
          if (count >= 0) lastSync = { signature, at: Date.now() };
        } finally {
          pending.resolvers.forEach(r => r());
        }
      })();
    }, 700);
    pendingSync = {
      settings, place,
      force: force || (pendingSync?.force ?? false),
      timer, resolvers,
    };
  });
}

/** Place from stored settings (for callers without a resolved location). */
export function placeFromSettings(settings: Settings): SchedulePlace {
  // Stored coordinates drive everything whether they came from GPS or
  // a geocoded manual city — that is what keeps prayer, qibla, finder,
  // Ramadan and reminders synced to the same region worldwide.
  return {
    city: settings.city, country: settings.country,
    timezone: settings.timezone,
    coords: isValidCoords({ latitude: settings.latitude ?? NaN, longitude: settings.longitude ?? NaN })
      ? { latitude: settings.latitude as number, longitude: settings.longitude as number }
      : null,
  };
}
