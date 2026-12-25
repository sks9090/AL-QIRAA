/**
 * User reminders — pure model + planner (no React Native imports,
 * unit-tested by scripts/check-location.mjs). Scheduling lives in
 * src/notifications.ts, which merges these with prayer alerts under
 * one shared iOS pending-notification budget.
 *
 * A reminder is either clock-based ("07:00", in the saved place's
 * timezone) or prayer-relative ("10 min before Fajr", "after
 * Maghrib") — prayer-relative ones move with the sun, the season,
 * the calculation method and the user's location automatically,
 * because the planner re-derives them from prayer times on every
 * reschedule (app open, location/timezone/method change).
 */
import {
  addCivilDays, civilToday, civilWeekday, zonedWallToInstant, type CivilDate,
} from './region';

export type ReminderPrayer = 'Fajr' | 'Sunrise' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';
export type ReminderRepeat = 'daily' | 'weekdays' | 'weekly';

export type Reminder = {
  id: string;
  title: string;
  note?: string;
  enabled: boolean;
  kind: 'clock' | 'prayer';
  /** Clock kind: wall time in the saved place's timezone. */
  hour: number;
  minute: number;
  /** Prayer kind: anchor prayer + signed offset minutes. */
  prayer: ReminderPrayer;
  offsetMinutes: number;
  repeat: ReminderRepeat;
  /** Weekly kind: weekdays 0=Sun..6=Sat. Ignored otherwise. */
  days: number[];
  createdAt: number;
};

export const REMINDERS_KEY = 'alqiraa:reminders:v1';
export const MAX_REMINDERS = 30;

const PRAYERS: ReminderPrayer[] = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

const clampInt = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

/** Defensive parse of persisted reminders — corrupt rows are dropped. */
export function sanitizeReminders(raw: unknown): Reminder[] {
  if (!Array.isArray(raw)) return [];
  const out: Reminder[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const title = typeof r.title === 'string' ? r.title.trim().slice(0, 80) : '';
    const id = typeof r.id === 'string' && r.id ? r.id.slice(0, 64) : '';
    if (!title || !id || seen.has(id)) continue;
    seen.add(id);
    const days = Array.isArray(r.days)
      ? [...new Set(r.days.map(d => clampInt(d, -1, 0, 6)).filter(d => d >= 0))].sort()
      : [];
    out.push({
      id,
      title,
      ...(typeof r.note === 'string' && r.note.trim()
        ? { note: r.note.trim().slice(0, 160) } : {}),
      enabled: r.enabled !== false,
      kind: r.kind === 'prayer' ? 'prayer' : 'clock',
      hour: clampInt(r.hour, 7, 0, 23),
      minute: clampInt(r.minute, 0, 0, 59),
      prayer: PRAYERS.includes(r.prayer as ReminderPrayer)
        ? r.prayer as ReminderPrayer : 'Fajr',
      offsetMinutes: clampInt(r.offsetMinutes, 0, -180, 180),
      repeat: r.repeat === 'weekdays' || r.repeat === 'weekly' ? r.repeat : 'daily',
      days: days.length ? days : [5],
      createdAt: clampInt(r.createdAt, 0, 0, Number.MAX_SAFE_INTEGER),
    });
    if (out.length >= MAX_REMINDERS) break;
  }
  return out;
}

export function newReminder(partial: Partial<Reminder> = {}): Reminder {
  return sanitizeReminders([{
    id: `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    title: 'Reminder', enabled: true, kind: 'clock', hour: 7, minute: 0,
    prayer: 'Fajr', offsetMinutes: 10, repeat: 'daily', days: [5],
    createdAt: Date.now(), ...partial,
  }])[0];
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Human summary, e.g. "10 min before Fajr · weekdays". */
export function reminderSummary(r: Reminder): string {
  const when = r.kind === 'clock'
    ? `${String(r.hour).padStart(2, '0')}:${String(r.minute).padStart(2, '0')}`
    : r.offsetMinutes === 0
      ? `At ${r.prayer}`
      : r.offsetMinutes < 0
        ? `${-r.offsetMinutes} min before ${r.prayer}`
        : `${r.offsetMinutes} min after ${r.prayer}`;
  const repeat = r.repeat === 'daily'
    ? 'every day'
    : r.repeat === 'weekdays'
      ? 'weekdays'
      : r.days.length === 1
        ? `every ${DAY_NAMES[r.days[0]]}`
        : r.days.map(d => DAY_SHORT[d]).join(', ');
  return `${when} · ${repeat}`;
}

function repeatsOn(r: Reminder, date: CivilDate): boolean {
  const wd = civilWeekday(date);
  if (r.repeat === 'daily') return true;
  if (r.repeat === 'weekdays') return wd >= 1 && wd <= 5;
  return r.days.includes(wd);
}

export type PlannedReminder = { reminder: Reminder; at: Date };

/**
 * Next occurrences of every enabled reminder, soonest first.
 * `prayerTimeOn` supplies the absolute instant of a prayer on a
 * place-local civil date (null when unknowable — e.g. city-only
 * offline); prayer-relative reminders simply skip those days rather
 * than firing at a guessed time. Clock times are wall times in
 * `timeZone` (the saved place), so DST shifts them correctly.
 */
export function planReminders(
  reminders: Reminder[],
  opts: {
    timeZone: string;
    now?: Date;
    daysAhead?: number;
    prayerTimeOn: (date: CivilDate, prayer: ReminderPrayer) => Date | null;
  },
): PlannedReminder[] {
  const now = opts.now ?? new Date();
  const daysAhead = Math.min(62, Math.max(1, opts.daysAhead ?? 30));
  const start = civilToday(opts.timeZone, now);
  const out: PlannedReminder[] = [];
  for (const reminder of reminders) {
    if (!reminder.enabled) continue;
    // Start a day early: a prayer-relative reminder for tomorrow's
    // Fajr minus offset, or a clock time just after midnight in the
    // place while the phone is still on yesterday, must not be lost.
    for (let i = -1; i < daysAhead; i++) {
      const date = addCivilDays(start, i);
      if (!repeatsOn(reminder, date)) continue;
      let at: Date | null = null;
      if (reminder.kind === 'clock') {
        at = zonedWallToInstant(date, reminder.hour, reminder.minute, opts.timeZone);
      } else {
        const anchor = opts.prayerTimeOn(date, reminder.prayer);
        if (anchor && Number.isFinite(anchor.getTime())) {
          at = new Date(anchor.getTime() + reminder.offsetMinutes * 60_000);
        }
      }
      if (at && at.getTime() > now.getTime()) out.push({ reminder, at });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}
