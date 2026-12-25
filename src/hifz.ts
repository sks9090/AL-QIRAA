/**
 * Hifz (memorisation) plan logic — pure, unit-tested in
 * scripts/check-v33.mjs. Two honest ingredients:
 *  - a daily portion: the next N ayahs in your chosen order
 *    (Juz Amma backwards, the way most people start, or from
 *    Al-Faatiha forwards);
 *  - spaced revision: every memorised ayah comes back after
 *    1, 3, 7, 14 and 30 days. Grade it "still firm" to move to
 *    the next interval, "shaky" to restart its ladder. After the
 *    30-day review it counts as firm and leaves the queue.
 * Nothing here claims to hear or score your recitation — you
 * recite, you judge, the plan just never lets a portion go stale.
 */
export type HifzOrder = 'juz-amma' | 'from-start';
export type HifzEntry = {
  /** Day key (YYYY-MM-DD) it was first memorised. */
  memorisedOn: string;
  /** Index into REVIEW_INTERVALS_DAYS of the NEXT review due. */
  stage: number;
  /** Day key the next review is due; '' once firm. */
  dueOn: string;
};
export type HifzState = {
  order: HifzOrder;
  perDay: number;
  /** Key: `${surah}:${ayah}` */
  entries: Record<string, HifzEntry>;
  /** Day key -> ayahs newly memorised that day (for the streak). */
  log: Record<string, number>;
};

export const REVIEW_INTERVALS_DAYS = [1, 3, 7, 14, 30] as const;
export const HIFZ_PACES = [3, 5, 10] as const;
export const TOTAL_AYAHS = 6236;

export const emptyHifz = (): HifzState => ({
  order: 'juz-amma', perDay: 5, entries: {}, log: {},
});

export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return dayKey(date);
}

/** Surah numbers in memorisation order. Juz Amma first means
 *  114 → 78 (short surahs, quick wins), then 1 → 77. */
export function surahOrder(order: HifzOrder): number[] {
  if (order === 'from-start') return Array.from({ length: 114 }, (_, i) => i + 1);
  const amma = Array.from({ length: 37 }, (_, i) => 114 - i);
  const rest = Array.from({ length: 77 }, (_, i) => i + 1);
  return [...amma, ...rest];
}

export type AyahRef = { surah: number; ayah: number };
export const refKey = (r: AyahRef): string => `${r.surah}:${r.ayah}`;

/** The next `count` ayahs not yet memorised, in plan order.
 *  `ayahCounts[surah]` gives each surah's ayah count. */
export function nextPortion(
  state: HifzState,
  ayahCounts: Record<number, number>,
  count: number = state.perDay,
): AyahRef[] {
  const out: AyahRef[] = [];
  for (const surah of surahOrder(state.order)) {
    const total = ayahCounts[surah] ?? 0;
    for (let ayah = 1; ayah <= total && out.length < count; ayah++) {
      if (!state.entries[refKey({ surah, ayah })]) out.push({ surah, ayah });
    }
    if (out.length >= count) break;
  }
  return out;
}

/** Reviews due on or before `today`, oldest due first. */
export function dueReviews(state: HifzState, today: string): AyahRef[] {
  return Object.entries(state.entries)
    .filter(([, e]) => e.dueOn !== '' && e.dueOn <= today)
    .sort((a, b) => a[1].dueOn.localeCompare(b[1].dueOn) || a[0].localeCompare(b[0]))
    .map(([k]) => {
      const [surah, ayah] = k.split(':').map(Number);
      return { surah, ayah };
    });
}

export function markMemorised(state: HifzState, refs: AyahRef[], today: string): HifzState {
  const entries = { ...state.entries };
  let added = 0;
  for (const r of refs) {
    const k = refKey(r);
    if (entries[k]) continue;
    entries[k] = { memorisedOn: today, stage: 0, dueOn: addDays(today, REVIEW_INTERVALS_DAYS[0]) };
    added++;
  }
  if (!added) return state;
  return {
    ...state, entries,
    log: { ...state.log, [today]: (state.log[today] ?? 0) + added },
  };
}

/** Grade a review. Firm → next interval (or firm for good after
 *  the last). Shaky → back to tomorrow, ladder restarted. */
export function gradeReview(
  state: HifzState, ref: AyahRef, firm: boolean, today: string,
): HifzState {
  const k = refKey(ref);
  const entry = state.entries[k];
  if (!entry) return state;
  const next: HifzEntry = !firm
    ? { ...entry, stage: 0, dueOn: addDays(today, REVIEW_INTERVALS_DAYS[0]) }
    : entry.stage >= REVIEW_INTERVALS_DAYS.length - 1
      ? { ...entry, stage: REVIEW_INTERVALS_DAYS.length, dueOn: '' }
      : {
          ...entry,
          stage: entry.stage + 1,
          dueOn: addDays(today, REVIEW_INTERVALS_DAYS[entry.stage + 1]),
        };
  return { ...state, entries: { ...state.entries, [k]: next } };
}

export function hifzStats(state: HifzState, today: string) {
  const all = Object.values(state.entries);
  const memorised = all.length;
  const firm = all.filter(e => e.dueOn === '').length;
  // Streak: consecutive days up to today (or yesterday, so an
  // unfinished today doesn't break it) with new ayahs logged.
  let streak = 0;
  let cursor = state.log[today] ? today : addDays(today, -1);
  while (state.log[cursor]) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  const remaining = TOTAL_AYAHS - memorised;
  const daysAtPace = state.perDay > 0 ? Math.ceil(remaining / state.perDay) : 0;
  return {
    memorised,
    firm,
    due: dueReviews(state, today).length,
    todayNew: state.log[today] ?? 0,
    streak,
    pct: Math.round((memorised / TOTAL_AYAHS) * 1000) / 10,
    finishOn: remaining > 0 ? addDays(today, daysAtPace) : today,
  };
}

/** Stored state is user-device data: never trust its shape. */
export function sanitiseHifz(raw: unknown): HifzState {
  const base = emptyHifz();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const r = raw as Record<string, unknown>;
  if (r.order === 'juz-amma' || r.order === 'from-start') base.order = r.order;
  if (typeof r.perDay === 'number' && (HIFZ_PACES as readonly number[]).includes(r.perDay)) {
    base.perDay = r.perDay;
  }
  if (r.entries && typeof r.entries === 'object' && !Array.isArray(r.entries)) {
    for (const [k, v] of Object.entries(r.entries as Record<string, unknown>)) {
      if (!/^\d{1,3}:\d{1,3}$/.test(k) || !v || typeof v !== 'object') continue;
      const e = v as Record<string, unknown>;
      const [surah, ayah] = k.split(':').map(Number);
      if (surah < 1 || surah > 114 || ayah < 1 || ayah > 286) continue;
      base.entries[k] = {
        memorisedOn: typeof e.memorisedOn === 'string' ? e.memorisedOn : '',
        stage: typeof e.stage === 'number' && Number.isFinite(e.stage)
          ? Math.max(0, Math.min(REVIEW_INTERVALS_DAYS.length, Math.floor(e.stage))) : 0,
        dueOn: typeof e.dueOn === 'string' ? e.dueOn : '',
      };
    }
  }
  if (r.log && typeof r.log === 'object' && !Array.isArray(r.log)) {
    for (const [k, v] of Object.entries(r.log as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && v > 0) {
        base.log[k] = Math.floor(v);
      }
    }
  }
  return base;
}
