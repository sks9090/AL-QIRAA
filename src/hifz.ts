/**
 * Hifz (memorisation) plan logic — pure, unit-tested in
 * scripts/check-hifz-plan.mjs.
 *
 * The plan belongs to the user (Zakaria, 2026-12-26: "let the
 * user plan his plan"): they name it, choose the goal (the whole
 * Quran or surahs they pick themselves), choose where to start
 * and in which order, set any pace in ayahs a day, choose which
 * weekdays they study, edit the revision spacing, and may set a
 * target finish date. Defaults below are only a starting point
 * until the user makes it theirs — nothing here is a premade
 * plan imposed on them.
 *
 * Spaced revision: every memorised ayah returns after the user's
 * intervals (default 1, 3, 7, 14, 30 days). Grade it "firm" to
 * move to the next interval, "shaky" to restart its ladder.
 * After the last interval it counts as firm and leaves the queue.
 * Nothing here claims to hear or score recitation — the user
 * recites, the user judges, the plan just never lets a portion
 * go stale. Rest days the user chose never break their streak,
 * and revision due still surfaces on them (grading can wait;
 * due items remain, with no penalty).
 */
// Ayahs per surah (index 0 = Al-Faatiha), for validating stored
// entries against reality. Sums to TOTAL_AYAHS; guarded in tests.
const AYAH_COUNTS: Record<number, number> = Object.fromEntries(
  [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6].map((count, i) => [i + 1, count]),
);

export type HifzOrder = 'juz-amma' | 'from-start' | 'from-my-start';
export type HifzEntry = {
  /** Day key (YYYY-MM-DD) it was first memorised. */
  memorisedOn: string;
  /** Index into reviewIntervals of the NEXT review due. */
  stage: number;
  /** Day key the next review is due; '' once firm. */
  dueOn: string;
};
export type HifzState = {
  /** The user's own name for their plan; '' until they name it. */
  planName: string;
  /** Goal: the whole Quran, or the exact surahs the user picked.
   *  The picked set is kept when they switch to whole and back. */
  goalMode: 'whole' | 'picked';
  goalSurahs: number[];
  order: HifzOrder;
  /** Where "from my start" begins (1–114). */
  startSurah: number;
  /** Ayahs a day — any number the user sets, 1–200. */
  perDay: number;
  /** Weekdays the user studies, JS convention 0=Sunday … 6=Saturday. */
  studyDays: number[];
  /** Revision spacing in days, strictly increasing, 1–365. */
  reviewIntervals: number[];
  /** Optional target finish day key; '' when unset. */
  targetDate: string;
  /** Key: `${surah}:${ayah}` */
  entries: Record<string, HifzEntry>;
  /** Day key -> ayahs newly memorised that day (for the streak). */
  log: Record<string, number>;
};

export const REVIEW_INTERVALS_DAYS = [1, 3, 7, 14, 30] as const;
export const HIFZ_PACES = [3, 5, 10] as const;
export const TOTAL_AYAHS = 6236;
export const MIN_PER_DAY = 1;
export const MAX_PER_DAY = 200;
export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

export const emptyHifz = (): HifzState => ({
  planName: '',
  goalMode: 'whole',
  goalSurahs: [],
  order: 'juz-amma',
  startSurah: 114,
  perDay: 5,
  studyDays: [...ALL_WEEKDAYS],
  reviewIntervals: [...REVIEW_INTERVALS_DAYS],
  targetDate: '',
  entries: {},
  log: {},
});

export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return dayKey(date);
}

/** JS weekday (0=Sunday … 6=Saturday) of a day key. */
export function weekdayOf(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

export const isStudyDay = (state: HifzState, key: string): boolean =>
  state.studyDays.includes(weekdayOf(key));

/** Surahs in the user's goal, ascending. Whole Quran when null. */
export function goalSurahList(state: HifzState): number[] {
  if (state.goalMode !== 'picked') {
    return Array.from({ length: 114 }, (_, i) => i + 1);
  }
  return [...new Set(state.goalSurahs)]
    .filter(n => Number.isInteger(n) && n >= 1 && n <= 114)
    .sort((a, b) => a - b);
}

/** All 114 surahs in the user's chosen order, before goal
 *  filtering. Juz Amma first: 114 → 78, then 1 → 77. From my
 *  start: their surah forwards, wrapping to 1 after 114 so
 *  nothing in their goal is ever skipped. */
export function surahOrder(order: HifzOrder, startSurah = 114): number[] {
  if (order === 'from-start') return Array.from({ length: 114 }, (_, i) => i + 1);
  if (order === 'from-my-start') {
    const start = Math.min(114, Math.max(1, Math.floor(startSurah) || 1));
    return Array.from({ length: 114 }, (_, i) => ((start - 1 + i) % 114) + 1);
  }
  const amma = Array.from({ length: 37 }, (_, i) => 114 - i);
  const rest = Array.from({ length: 77 }, (_, i) => i + 1);
  return [...amma, ...rest];
}

/** The user's goal surahs in the order they will memorise them. */
export function planOrder(state: HifzState): number[] {
  const goal = new Set(goalSurahList(state));
  return surahOrder(state.order, state.startSurah).filter(n => goal.has(n));
}

export type AyahRef = { surah: number; ayah: number };
export const refKey = (r: AyahRef): string => `${r.surah}:${r.ayah}`;

/** The next `count` ayahs not yet memorised, inside the user's
 *  goal and in their order. `ayahCounts[surah]` gives each
 *  surah's ayah count. */
export function nextPortion(
  state: HifzState,
  ayahCounts: Record<number, number>,
  count: number = state.perDay,
): AyahRef[] {
  const out: AyahRef[] = [];
  for (const surah of planOrder(state)) {
    const total = ayahCounts[surah] ?? 0;
    for (let ayah = 1; ayah <= total && out.length < count; ayah++) {
      if (!state.entries[refKey({ surah, ayah })]) out.push({ surah, ayah });
    }
    if (out.length >= count) break;
  }
  return out;
}

/** Reviews due on or before `today`, oldest due first. Revision
 *  surfaces even on the user's rest days; grading can wait. */
export function dueReviews(state: HifzState, today: string): AyahRef[] {
  return Object.entries(state.entries)
    .filter(([, e]) => e.dueOn !== '' && e.dueOn <= today)
    .sort((a, b) => a[1].dueOn.localeCompare(b[1].dueOn) || a[0].localeCompare(b[0]))
    .map(([k]) => {
      const [surah, ayah] = k.split(':').map(Number);
      return { surah, ayah };
    });
}

const intervalsOf = (state: HifzState): number[] =>
  state.reviewIntervals?.length ? state.reviewIntervals : [...REVIEW_INTERVALS_DAYS];

export function markMemorised(state: HifzState, refs: AyahRef[], today: string): HifzState {
  const entries = { ...state.entries };
  let added = 0;
  for (const r of refs) {
    if (!Number.isInteger(r.surah) || !Number.isInteger(r.ayah)
      || r.surah < 1 || r.surah > 114 || r.ayah < 1
      || r.ayah > (AYAH_COUNTS[r.surah] ?? 0)) continue;
    const k = refKey(r);
    if (entries[k]) continue;
    entries[k] = { memorisedOn: today, stage: 0, dueOn: addDays(today, intervalsOf(state)[0]) };
    added++;
  }
  if (!added) return state;
  return {
    ...state, entries,
    log: { ...state.log, [today]: (state.log[today] ?? 0) + added },
  };
}

/** Grade a review against the user's own spacing. Firm → next
 *  interval (or firm for good after the last). Shaky → restart. */
export function gradeReview(
  state: HifzState, ref: AyahRef, firm: boolean, today: string,
): HifzState {
  const k = refKey(ref);
  const entry = state.entries[k];
  if (!entry) return state;
  const intervals = intervalsOf(state);
  const next: HifzEntry = !firm
    ? { ...entry, stage: 0, dueOn: addDays(today, intervals[0]) }
    : entry.stage >= intervals.length - 1
      ? { ...entry, stage: intervals.length, dueOn: '' }
      : {
          ...entry,
          stage: entry.stage + 1,
          dueOn: addDays(today, intervals[entry.stage + 1]),
        };
  return { ...state, entries: { ...state.entries, [k]: next } };
}

/** Goal maths: total ayahs in the user's goal, how many of them
 *  are memorised, and what remains. Memorised ayahs outside the
 *  goal are kept forever but do not inflate goal progress. */
export function goalTotals(state: HifzState, ayahCounts: Record<number, number>) {
  const goal = goalSurahList(state);
  const goalSet = new Set(goal);
  const total = goal.reduce((sum, n) => sum + (ayahCounts[n] ?? 0), 0);
  const memorised = Object.keys(state.entries)
    .filter(k => goalSet.has(Number(k.split(':')[0]))).length;
  return { total, memorised, remaining: Math.max(0, total - memorised) };
}

/** Study days available from `from` to `to` inclusive.
 *  Arithmetic (full weeks + remainder), exact for any target. */
export function countStudyDays(state: HifzState, from: string, to: string): number {
  if (to < from) return 0;
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const totalDays = Math.round(
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000) + 1;
  const fullWeeks = Math.floor(totalDays / 7);
  let count = fullWeeks * state.studyDays.length;
  let cursor = addDays(from, fullWeeks * 7);
  for (let i = fullWeeks * 7; i < totalDays; i++) {
    if (isStudyDay(state, cursor)) count++;
    cursor = addDays(cursor, 1);
  }
  return count;
}

/** The calendar day the goal finishes at the user's pace on
 *  their study days. Today only has its remaining capacity
 *  (pace minus what is already done today), never a fresh full
 *  portion on top of a partial day. */
export function finishDate(
  state: HifzState, remaining: number, today: string, todayNew = 0,
): string {
  if (remaining <= 0) return today;
  const perDay = Math.max(1, state.perDay);
  let left = remaining;
  let cursor = today;
  if (isStudyDay(state, cursor)) {
    const capacity = Math.max(0, perDay - todayNew);
    if (left <= capacity) return cursor;
    left -= capacity;
    cursor = addDays(cursor, 1);
  }
  let studyDaysNeeded = Math.ceil(left / perDay);
  // Bounded walk (worst case 6236 ayahs at 1/day, 1 day a week).
  for (let i = 0; i < 60000; i++) {
    if (isStudyDay(state, cursor)) {
      studyDaysNeeded--;
      if (studyDaysNeeded <= 0) return cursor;
    }
    cursor = addDays(cursor, 1);
  }
  return cursor;
}

/** Ayahs a day needed to finish the goal by the user's target
 *  date, on their study days, crediting only today's remaining
 *  capacity. Null when no target is set or no study day is left
 *  (a target of today still counts today: an extra portion is
 *  always the user's to do). */
export function requiredPerDay(
  state: HifzState, remaining: number, today: string, todayNew = 0,
): number | null {
  if (!state.targetDate || remaining <= 0) return null;
  const days = countStudyDays(state, today, state.targetDate);
  if (days <= 0) return null;
  if (!isStudyDay(state, today)) return Math.ceil(remaining / days);
  // P + (days-1)P - min(P, todayNew) >= remaining, smallest P >= 1.
  let p = Math.max(1, Math.ceil((remaining + todayNew) / days));
  const capacity = (pace: number) =>
    Math.max(0, pace - todayNew) + (days - 1) * pace;
  while (capacity(p) < remaining) p++;
  while (p > 1 && capacity(p - 1) >= remaining) p--;
  return p;
}

export function hifzStats(
  state: HifzState, today: string, ayahCounts?: Record<number, number>,
) {
  const all = Object.values(state.entries);
  const goalSet = new Set(goalSurahList(state));
  const firm = Object.entries(state.entries)
    .filter(([k, e]) => e.dueOn === '' && goalSet.has(Number(k.split(':')[0]))).length;
  const goal = ayahCounts
    ? goalTotals(state, ayahCounts)
    : { total: TOTAL_AYAHS, memorised: all.length, remaining: Math.max(0, TOTAL_AYAHS - all.length) };
  // Streak: study days with new ayahs, walking backwards. The
  // user's chosen rest days are skipped — they never break it —
  // and an unfinished today does not break it either. Extra
  // memorisation on a rest day still counts.
  let streak = 0;
  let cursor = state.log[today] ? today : addDays(today, -1);
  for (let i = 0; i < 3650; i++) {
    if (state.log[cursor]) streak++;
    else if (isStudyDay(state, cursor)) break;
    cursor = addDays(cursor, -1);
  }
  const todayNew = state.log[today] ?? 0;
  const required = requiredPerDay(state, goal.remaining, today, todayNew);
  return {
    memorised: all.length,
    goalMemorised: goal.memorised,
    goalTotal: goal.total,
    remaining: goal.remaining,
    firm,
    due: dueReviews(state, today).length,
    todayNew,
    streak,
    studyToday: isStudyDay(state, today),
    // Never display 0% with ayahs memorised or 100% with ayahs left.
    pct: goal.total > 0
      ? Math.min(goal.remaining > 0 ? 99.9 : 100,
          Math.max(goal.memorised > 0 ? 0.1 : 0,
            Math.round((goal.memorised / goal.total) * 1000) / 10))
      : 0,
    finishOn: finishDate(state, goal.remaining, today, todayNew),
    requiredPerDay: required,
    onTrack: required === null ? null : state.perDay >= required,
  };
}

const clampInt = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(min, Math.floor(v))) : fallback;

/** Revision spacing: exactly five stages, each 1–365 days and
 *  strictly increasing. Anything else is repaired, never trusted. */
export function sanitiseIntervals(raw: unknown): number[] {
  const defaults = [...REVIEW_INTERVALS_DAYS];
  if (!Array.isArray(raw)) return defaults;
  const out: number[] = [];
  for (let i = 0; i < defaults.length; i++) {
    const prev = out.length ? out[out.length - 1] : 0;
    const value = clampInt(raw[i], 1, 365, Math.max(defaults[i], prev + 1));
    out.push(Math.min(365 - (defaults.length - 1 - i), Math.max(prev + 1, value)));
  }
  return out;
}

/** Plan names are user text: strip control/bidi/zero-width
 *  spoofing characters, cap length without splitting surrogates. */
export function cleanPlanName(raw: string): string {
  return [...raw.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')]
    .slice(0, 60).join('');
}

const isDayKey = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
};

/**
 * Stored state is user-device data: never trust its shape.
 * Legacy plans (order + preset pace only) migrate losslessly:
 * their pace becomes their custom pace, their order is kept,
 * goal defaults to the whole Quran, every day is a study day,
 * spacing defaults to 1/3/7/14/30, entries and log untouched.
 */
export function sanitiseHifz(raw: unknown): HifzState {
  const base = emptyHifz();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const r = raw as Record<string, unknown>;
  if (typeof r.planName === 'string') {
    base.planName = cleanPlanName(r.planName);
  }
  if (Array.isArray(r.goalSurahs)) {
    base.goalSurahs = [...new Set(r.goalSurahs
      .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 114))]
      .sort((a, b) => a - b);
    // A stored picked set with no mode means the user picked it.
    if (base.goalSurahs.length) base.goalMode = 'picked';
  }
  if (r.goalMode === 'whole' || r.goalMode === 'picked') base.goalMode = r.goalMode;
  if (r.order === 'juz-amma' || r.order === 'from-start' || r.order === 'from-my-start') {
    base.order = r.order;
  }
  base.startSurah = clampInt(r.startSurah, 1, 114, base.order === 'from-start' ? 1 : 114);
  base.perDay = clampInt(r.perDay, MIN_PER_DAY, MAX_PER_DAY, base.perDay);
  if (Array.isArray(r.studyDays)) {
    const days = [...new Set(r.studyDays
      .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 6))]
      .sort((a, b) => a - b);
    if (days.length) base.studyDays = days;
  }
  base.reviewIntervals = sanitiseIntervals(r.reviewIntervals);
  if (isDayKey(r.targetDate)) base.targetDate = r.targetDate;
  if (r.entries && typeof r.entries === 'object' && !Array.isArray(r.entries)) {
    for (const [k, v] of Object.entries(r.entries as Record<string, unknown>)) {
      if (Object.keys(base.entries).length >= TOTAL_AYAHS) break;
      if (!/^\d{1,3}:\d{1,3}$/.test(k) || !v || typeof v !== 'object'
        || Array.isArray(v)) continue;
      const e = v as Record<string, unknown>;
      const [surah, ayah] = k.split(':').map(Number);
      if (surah < 1 || surah > 114 || ayah < 1
        || ayah > (AYAH_COUNTS[surah] ?? 0)) continue;
      const stage = clampInt(e.stage, 0, base.reviewIntervals.length, 0);
      const memorisedOn = isDayKey(e.memorisedOn) ? e.memorisedOn : '';
      let dueOn = isDayKey(e.dueOn) ? e.dueOn : '';
      if (stage >= base.reviewIntervals.length) dueOn = '';
      else if (!dueOn) {
        // Repair, never strand: re-derive from memorised day, or
        // count it firm if we know nothing about when it was learnt.
        dueOn = memorisedOn
          ? addDays(memorisedOn, base.reviewIntervals[stage]) : '';
      }
      base.entries[`${surah}:${ayah}`] = {
        memorisedOn,
        stage: dueOn === '' && stage < base.reviewIntervals.length
          && !memorisedOn ? base.reviewIntervals.length : stage,
        dueOn,
      };
    }
  }
  if (r.log && typeof r.log === 'object' && !Array.isArray(r.log)) {
    for (const [k, v] of Object.entries(r.log as Record<string, unknown>)) {
      if (Object.keys(base.log).length >= 3650) break;
      if (isDayKey(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
        base.log[k] = Math.min(TOTAL_AYAHS, Math.floor(v));
      }
    }
  }
  return base;
}
