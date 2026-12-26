#!/usr/bin/env node
/**
 * User-planned Hifz guard (Zakaria, 2026-12-26: "let the user
 * plan his plan"). Imports the real pure logic from src/hifz.ts
 * (Node strips the types) and unit-tests: custom pace, custom
 * goal set + portion order, start surah, study-day portion/rest
 * + finish maths, custom revision intervals, migration of legacy
 * plans, sanitise bounds, and streak across chosen rest days.
 * Source assertions pin the editor wiring in app/hifz.tsx.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  emptyHifz, sanitiseHifz, sanitiseIntervals, nextPortion, planOrder,
  goalSurahList, markMemorised, gradeReview, hifzStats, isStudyDay,
  finishDate, requiredPerDay, addDays, dueReviews, surahOrder,
} from '../src/hifz.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const ok = (cond, m) => { if (!cond) errors.push(m); };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b),
  `${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

// Real ayah counts for the surahs used below.
const COUNTS = { 1: 7, 2: 286, 36: 83, 67: 30, 78: 40, 112: 4, 113: 5, 114: 6 };
const fullCounts = Object.fromEntries(
  Array.from({ length: 114 }, (_, i) => [i + 1, COUNTS[i + 1] ?? 10]));

/* --- defaults are a starting point, whole Quran --- */
const fresh = emptyHifz();
eq(goalSurahList(fresh).length, 114, 'default goal is whole Quran');
eq(fresh.studyDays, [0, 1, 2, 3, 4, 5, 6], 'default study days all week');
eq(fresh.reviewIntervals, [1, 3, 7, 14, 30], 'default spacing 1/3/7/14/30');

/* --- custom pace: any number 1–200, portion follows --- */
const paced = sanitiseHifz({ perDay: 17 });
eq(paced.perDay, 17, 'custom pace 17 kept');
eq(nextPortion(paced, fullCounts).length, 17, 'portion is 17 ayahs at pace 17');
eq(sanitiseHifz({ perDay: 9999 }).perDay, 200, 'pace clamped to 200');
eq(sanitiseHifz({ perDay: 0 }).perDay, 1, 'pace clamped to 1');
eq(sanitiseHifz({ perDay: 'lots' }).perDay, 5, 'non-number pace falls back');

/* --- custom goal set drives portion, order and progress --- */
const picked = sanitiseHifz({
  goalMode: 'picked', goalSurahs: [114, 1, 112, 114, 999, -3],
  order: 'from-start', perDay: 3,
});
eq(picked.goalSurahs, [1, 112, 114], 'picked goal deduped, bounded, sorted');
eq(planOrder(picked), [1, 112, 114], 'picked goal in from-start order');
eq(nextPortion(picked, COUNTS).map(r => `${r.surah}:${r.ayah}`),
  ['1:1', '1:2', '1:3'], 'portion only from picked surahs');
const pickedStats = hifzStats(
  markMemorised(picked, [{ surah: 1, ayah: 1 }, { surah: 36, ayah: 1 }], '2026-12-26'),
  '2026-12-26', COUNTS);
eq(pickedStats.goalTotal, 17, 'goal total = 7+4+6 picked ayahs');
eq(pickedStats.goalMemorised, 1, 'outside-goal memorised does not inflate goal');
eq(pickedStats.memorised, 2, 'outside-goal memorised is still kept');

/* --- start surah + order modes --- */
const fromMine = sanitiseHifz({
  goalMode: 'picked', goalSurahs: [1, 36, 67], order: 'from-my-start',
  startSurah: 67, perDay: 2,
});
eq(planOrder(fromMine), [67, 1, 36], 'from my start wraps, nothing skipped');
eq(nextPortion(fromMine, COUNTS).map(r => `${r.surah}:${r.ayah}`),
  ['67:1', '67:2'], 'portion starts at user start surah');
eq(planOrder(sanitiseHifz({ order: 'juz-amma' })).slice(0, 3), [114, 113, 112],
  'juz amma order kept');
eq(sanitiseHifz({ startSurah: 500 }).startSurah, 114, 'start surah clamped');

/* --- study days: rest state, finish maths, required pace --- */
// 2026-12-26 is a Saturday. Study Mon–Fri only.
const weekdays = sanitiseHifz({
  goalMode: 'picked', goalSurahs: [114], perDay: 2,
  studyDays: [1, 2, 3, 4, 5],
});
ok(!isStudyDay(weekdays, '2026-12-26'), 'Saturday is a chosen rest day');
ok(isStudyDay(weekdays, '2026-12-28'), 'Monday is a study day');
// 6 ayahs at 2/day = 3 study days: Mon 28, Tue 29, Wed 30 Dec.
eq(finishDate(weekdays, 6, '2026-12-26', 0), '2026-12-30',
  'finish date skips rest days');
// Target Fri 2027-01-01: study days Mon–Fri = 5, remaining 6 → 2/day.
const targeted = { ...weekdays, targetDate: '2027-01-01' };
eq(requiredPerDay(targeted, 6, '2026-12-26', 0), 2, 'required pace for target');
eq(hifzStats(targeted, '2026-12-26', COUNTS).onTrack, true, 'pace 2 on track');
eq(hifzStats({ ...targeted, perDay: 1 }, '2026-12-26', COUNTS).onTrack, false,
  'pace 1 falls short, honestly');
eq(requiredPerDay({ ...weekdays, targetDate: '2026-12-27' }, 6, '2026-12-26', 0),
  null, 'target with no study days left is null, not a fake number');
eq(sanitiseHifz({ studyDays: [] }).studyDays, [0, 1, 2, 3, 4, 5, 6],
  'empty study days repaired to all week');
eq(sanitiseHifz({ targetDate: '2026-02-31' }).targetDate, '',
  'impossible target date rejected');

/* --- custom revision intervals drive grading --- */
const spaced = sanitiseHifz({ reviewIntervals: [2, 5, 10, 21, 60] });
eq(spaced.reviewIntervals, [2, 5, 10, 21, 60], 'custom spacing kept');
let graded = markMemorised(spaced, [{ surah: 114, ayah: 1 }], '2026-12-26');
eq(graded.entries['114:1'].dueOn, '2026-12-28', 'first review after user 2 days');
graded = gradeReview(graded, { surah: 114, ayah: 1 }, true, '2026-12-28');
eq(graded.entries['114:1'].dueOn, '2027-01-02', 'second review after user 5 days');
graded = gradeReview(graded, { surah: 114, ayah: 1 }, false, '2027-01-02');
eq(graded.entries['114:1'].dueOn, '2027-01-04', 'shaky restarts at user first interval');
eq(sanitiseIntervals([30, 1, 1, 9999, -5]), [30, 31, 32, 364, 365],
  'intervals repaired strictly increasing within 1–365');
eq(sanitiseIntervals('nope'), [1, 3, 7, 14, 30], 'bad intervals fall back');

/* --- streak never breaks on chosen rest days --- */
const streaky = sanitiseHifz({
  studyDays: [1, 2, 3, 4, 5],
  log: { '2026-12-24': 5, '2026-12-25': 5 }, // Thu, Fri; Sat/Sun rest
});
// Monday 28th, nothing logged yet: Fri+Thu streak alive over the weekend.
eq(hifzStats(streaky, '2026-12-28', COUNTS).streak, 2,
  'streak survives chosen rest weekend');
// A missed study day (Wed) does break it.
const broken = sanitiseHifz({
  studyDays: [1, 2, 3, 4, 5], log: { '2026-12-24': 5, '2026-12-25': 5 },
});
eq(hifzStats(broken, '2026-12-30', COUNTS).streak, 0,
  'missed Mon/Tue study days break streak');

/* --- legacy migration is lossless --- */
const legacy = sanitiseHifz({
  order: 'from-start', perDay: 10,
  entries: { '1:1': { memorisedOn: '2026-12-20', stage: 2, dueOn: '2026-12-27' } },
  log: { '2026-12-20': 10 },
});
eq(legacy.perDay, 10, 'legacy preset pace becomes custom pace');
eq(legacy.order, 'from-start', 'legacy order kept');
eq(legacy.goalMode, 'whole', 'legacy goal defaults whole Quran');
eq(legacy.entries['1:1'].stage, 2, 'legacy entries untouched');
eq(legacy.log['2026-12-20'], 10, 'legacy log untouched');
eq(sanitiseHifz(null).perDay, 5, 'null state is a fresh plan');
eq(sanitiseHifz({ planName: 'x'.repeat(200) }).planName.length, 60,
  'plan name capped');
eq(addDays('2026-12-31', 1), '2027-01-01', 'day maths sane');


/* --- helper-audit regressions --- */
// Partial today: only remaining capacity counts.
const partial = sanitiseHifz({ perDay: 10 });
eq(finishDate(partial, 2, '2026-12-28', 9), '2026-12-29',
  'finish credits only today remaining capacity');
const partialTarget = sanitiseHifz({ perDay: 5, targetDate: '2026-12-29' });
ok(hifzStats({ ...partialTarget, log: { '2026-12-28': 4 } },
  '2026-12-28', fullCounts).onTrack === false
  || requiredPerDay(partialTarget, 7, '2026-12-28', 4) > 5,
  'required pace credits only today remaining capacity');
// Far target count is exact, not capped.
eq(requiredPerDay(sanitiseHifz({ studyDays: [1], targetDate: '2056-12-31' }),
  6236, '2026-12-28', 0), 4, 'far target required pace exact');
// pct never 0 with progress, never 100 with ayahs left.
const oneAyah = markMemorised(emptyHifz(), [{ surah: 114, ayah: 1 }], '2026-12-26');
eq(hifzStats(oneAyah, '2026-12-26', fullCounts).pct, 0.1, 'pct floor 0.1');
// Hostile entries canonicalised/bounded/dated.
const hostile = sanitiseHifz({ entries: {
  '01:1': { memorisedOn: '2026-12-20', stage: 0, dueOn: '2026-12-21' },
  '1:1': { memorisedOn: '2026-12-20', stage: 0, dueOn: '2026-12-21' },
  '114:286': { memorisedOn: 'x', stage: 0, dueOn: '9999-99-99' },
  '112:4': { memorisedOn: '2026-12-20', stage: 0, dueOn: '' },
}, log: { '2026-99-99': 5, '2026-12-20': 1e308 } });
eq(Object.keys(hostile.entries).sort(), ['112:4', '1:1'],
  'entries canonical, real ayahs only');
eq(hostile.entries['112:4'].dueOn, '2026-12-21', 'missing due repaired');
eq(hostile.log, { '2026-12-20': 6236 }, 'log dates real, values capped');
ok(!/[\u202a-\u202e\u2066-\u2069]/.test(
  sanitiseHifz({ planName: 'a\u202eb\u2066c' }).planName),
  'plan name bidi stripped');


/* --- coverage: round-trip, ladder completion, empty goal --- */
const roundTrip = sanitiseHifz({
  planName: 'Ramadan', goalMode: 'picked', goalSurahs: [36, 67],
  order: 'from-my-start', startSurah: 67, perDay: 7,
  studyDays: [1, 3, 5], reviewIntervals: [2, 4, 9, 20, 45],
  targetDate: '2028-02-29',
  entries: { '67:1': { memorisedOn: '2026-12-20', stage: 1, dueOn: '2026-12-24' } },
  log: { '2026-12-20': 7 },
});
eq(sanitiseHifz(JSON.parse(JSON.stringify(roundTrip))), roundTrip,
  'persistence round-trip lossless');
eq(roundTrip.targetDate, '2028-02-29', 'leap-day target kept');
let ladder = markMemorised(emptyHifz(), [{ surah: 114, ayah: 1 }], '2026-12-26');
for (let i = 0; i < 5; i++) {
  ladder = gradeReview(ladder, { surah: 114, ayah: 1 }, true, '2026-12-27');
}
eq(ladder.entries['114:1'].stage, 5, 'ladder completes at stage 5');
eq(ladder.entries['114:1'].dueOn, '', 'firm leaves the queue');
eq(dueReviews(ladder, '2027-06-01'), [], 'firm never due again');
const emptyGoal = sanitiseHifz({ goalMode: 'picked', goalSurahs: [] });
eq(nextPortion(emptyGoal, COUNTS), [], 'empty goal, empty portion');
eq(hifzStats(emptyGoal, '2026-12-26', COUNTS).pct, 0, 'empty goal pct 0');
eq(surahOrder('from-my-start', 100).length, 114, 'wrap order covers 114');
eq(new Set(surahOrder('from-my-start', 100)).size, 114, 'wrap order unique');
eq(surahOrder('juz-amma').slice(37, 39), [1, 2], 'juz amma then from start');

/* --- editor wiring in the screen --- */
const screen = readFileSync(join(root, 'app/hifz.tsx'), 'utf8');
for (const needle of [
  'Plan name', 'Surahs I pick', 'Select all', 'From my start',
  'Choose goal surahs', 'Study days', 'Revision spacing',
  'Target finish date', 'Rest day — your choice', 'NumberSetter',
  'DateTimePicker', 'SearchField',
]) {
  ok(screen.includes(needle), `hifz screen missing "${needle}"`);
}
ok(!screen.includes('android_ripple'), 'hifz: no ripple over numbers');

if (errors.length) {
  console.error('check-hifz-plan FAILED:\n' + errors.map(e => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log('check-hifz-plan OK (user-planned goal/pace/days/spacing, migration, streak)');
