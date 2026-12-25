/**
 * Pushes prayer data into the home/Lock Screen widget and the iOS
 * Live Activity. Called from src/notifications.ts after every
 * successful notification (re)schedule — i.e. on app open and on any
 * location/method/alert settings change.
 *
 * Expo Go safety: expo-widgets' native module does not exist in Expo
 * Go and `requireNativeModule` throws at import time, so nothing here
 * imports it statically. In Expo Go (StoreClient) and on web this is
 * a no-op; in a development/production build the widget modules are
 * dynamic-imported and any failure is swallowed — a widget must never
 * break prayer notifications.
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import type { PrayerWidgetProps } from './types';

export type PrayerTimelineEntry = {
  /** When this entry becomes the "next prayer" shown by the widget. */
  startsAt: Date;
  props: PrayerWidgetProps;
};

/** ActivityKit keeps a Live Activity active for at most 8 hours. */
const LIVE_ACTIVITY_MAX_MS = 8 * 60 * 60 * 1000;

export function widgetsAvailable(): boolean {
  return Platform.OS !== 'web'
    && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
}

export async function syncPrayerWidget(
  entries: PrayerTimelineEntry[],
  options: { liveActivity: boolean },
): Promise<void> {
  if (!widgetsAvailable() || entries.length === 0) return;
  try {
    const { default: PrayerWidget } = await import('./PrayerWidget');
    if (Platform.OS === 'ios') {
      // Timeline: iOS flips to the following prayer by itself at each
      // prayer time, even if the app is never opened again that day.
      PrayerWidget.updateTimeline(
        entries.map(entry => ({ date: entry.startsAt, props: entry.props })),
      );
    } else if (Platform.OS === 'android') {
      // No timeline API on Android: snapshot of the next prayer,
      // refreshed on every app open / settings change.
      PrayerWidget.updateSnapshot(entries[0].props);
    }
  } catch {
    /* widget surface unavailable in this build; notifications unaffected */
  }

  if (Platform.OS !== 'ios') return;
  try {
    const { default: PrayerLiveActivity } = await import('./PrayerLiveActivity.ios');
    const next = entries[0].props;
    const msUntil = next.nextPrayerAt - Date.now();
    const existing = PrayerLiveActivity.getInstances();
    if (!options.liveActivity || msUntil <= 0 || msUntil > LIVE_ACTIVITY_MAX_MS) {
      await Promise.all(existing.map(instance => instance.end('immediate').catch(() => {})));
      return;
    }
    const staleDate = new Date(next.nextPrayerAt);
    if (existing.length > 0) {
      // Update the first, end any duplicates (e.g. after a reinstall
      // of the dev build left an orphan activity behind).
      await existing[0].update(next, staleDate).catch(() => {});
      await Promise.all(
        existing.slice(1).map(instance => instance.end('immediate').catch(() => {})),
      );
    } else {
      PrayerLiveActivity.start(next, 'alqiraa://', staleDate);
    }
  } catch {
    /* Live Activities unavailable/disabled; widget + notifications unaffected */
  }
}
