/**
 * Shared props for the prayer widget / Live Activity.
 *
 * Props cross into the widget extension as JSON, so everything is a
 * plain string/number. `nextPrayerAt` is epoch milliseconds; the
 * widget rebuilds a Date from it and lets SwiftUI's timer text style
 * tick the countdown down on the Lock Screen without the app running.
 */
export type PrayerWidgetProps = {
  /** e.g. "Maghrib"; empty until the app has synced once. */
  nextPrayer: string;
  /** Epoch ms of the next prayer; 0 = not synced yet. */
  nextPrayerAt: number;
  /** Pre-formatted local time, e.g. "18:42" (respects 12h/24h setting). */
  timeLabel: string;
  /** City label, may be empty. */
  city: string;
  /** The prayer after next, for the medium widget. */
  followingPrayer: string;
  followingTimeLabel: string;
};

export const EMPTY_PRAYER_WIDGET_PROPS: PrayerWidgetProps = {
  nextPrayer: '',
  nextPrayerAt: 0,
  timeLabel: '',
  city: '',
  followingPrayer: '',
  followingTimeLabel: '',
};
