// Worldwide location + reminders checks: compile the real pure modules
// (region, reminders, prayerCalc) and run cities across hemispheres,
// DST transitions, polar day/night, method suggestion, finder parsing
// and reminder planning. Prayer wall-times are asserted in each
// place's own timezone — the bug class this guards is a manual city
// (or a phone fresh off a flight) showing the phone's timezone times.
import { execSync } from 'child_process';
import { createRequire } from 'module';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const out = mkdtempSync(join(tmpdir(), 'alqiraa-location-'));
execSync(
  `./node_modules/.bin/tsc src/region.ts src/reminders.ts src/prayerCalc.ts src/placesCore.ts --ignoreConfig --module commonjs --target es2020 --moduleResolution bundler --skipLibCheck --esModuleInterop --outDir ${out}`,
  { stdio: 'pipe' },
);
process.env.NODE_PATH = new URL('../node_modules', import.meta.url).pathname;
const require = createRequire(import.meta.url);
require('module').Module._initPaths();
const region = require(join(out, 'region.js'));
const reminders = require(join(out, 'reminders.js'));
const prayer = require(join(out, 'prayerCalc.js'));
const places = require(join(out, 'placesCore.js'));

let checks = 0;
const fail = msg => { console.error('FAIL:', msg); process.exit(1); };
const ok = (cond, msg) => { checks++; if (!cond) fail(msg); };
const nearDeg = (a, b, tol, msg) =>
  ok(Math.abs(((a - b + 540) % 360) - 180) <= tol, `${msg}: got ${a}, want ${b}±${tol}`);
const mins = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const nearTime = (got, want, tolMin, msg) =>
  ok(Math.abs(mins(got) - mins(want)) <= tolMin, `${msg}: got ${got}, want ${want}±${tolMin}m`);

/* ---- Cities worldwide: method, qibla, prayer wall-times ---- */
// [name, lat, lng, tz, countryCode, method, qibla, fajr~ , maghrib~] 25 Dec 2026
const cities = [
  ['Dublin', 53.3498, -6.2603, 'Europe/Dublin', 'IE', 3, 114.1, '06:29', '16:10'],
  ['Makkah', 21.4225, 39.8262, 'Asia/Riyadh', 'SA', 4, 0, '05:34', '17:46'],
  ['Jakarta', -6.2088, 106.8456, 'Asia/Jakarta', 'ID', 20, 295.2, '04:18', '18:12'],
  ['New York', 40.7128, -74.006, 'America/New_York', 'US', 2, 58.5, '05:58', '16:32'],
  ['Sydney', -33.8688, 151.2093, 'Australia/Sydney', 'AU', 3, 277.5, '03:57', '20:09'],
  ['Cairo', 30.0444, 31.2357, 'Africa/Cairo', 'EG', 5, 136.1, '05:17', '16:59'],
  ['Karachi', 24.8608, 67.0011, 'Asia/Karachi', 'PK', 1, 267.7, '05:57', '17:56'],
];
for (const [name, lat, lng, tz, cc, method, qibla, fajr, maghrib] of cities) {
  ok(region.suggestedMethodForPlace({ countryCode: cc, latitude: lat, longitude: lng }) === method,
    `${name} suggested method`);
  if (name !== 'Makkah') nearDeg(prayer.qiblaBearing({ latitude: lat, longitude: lng }), qibla, 0.6, `${name} qibla`);
  const day = prayer.computePrayerDay(
    { latitude: lat, longitude: lng }, new Date(2026, 11, 25, 12),
    { method, madhab: 'standard', highLatitude: 'twilightangle',
      adjustments: prayer.DEFAULT_ADJUSTMENTS, timeZone: tz });
  nearTime(day.timings.Fajr, fajr, 12, `${name} Fajr wall (${tz})`);
  nearTime(day.timings.Maghrib, maghrib, 12, `${name} Maghrib wall (${tz})`);
  // Timings strings must be the instants read in the place's zone.
  ok(day.timings.Fajr === region.formatHHMMInZone(day.times.Fajr, tz), `${name} Fajr tz format`);
  const order = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
    .map(n => day.times[n].getTime());
  ok(order.every((t, i) => i === 0 || t > order[i - 1]), `${name} prayer order`);
  console.log(name, 'Fajr', day.timings.Fajr, 'Maghrib', day.timings.Maghrib, tz);
}
// Tromso polar night + polar day: finite, ordered, no NaN.
for (const [label, date] of [['Dec', new Date(2026, 11, 25, 12)], ['Jun', new Date(2026, 5, 21, 12)]]) {
  const day = prayer.computePrayerDay(
    { latitude: 69.6492, longitude: 18.9553 }, date,
    { method: 3, madhab: 'standard', highLatitude: 'twilightangle',
      adjustments: prayer.DEFAULT_ADJUSTMENTS, timeZone: 'Europe/Oslo' });
  ok(Object.values(day.times).every(t => Number.isFinite(t.getTime())), `Tromso ${label} finite`);
  ok(/^\d{2}:\d{2}$/.test(day.timings.Fajr), `Tromso ${label} Fajr format ${day.timings.Fajr}`);
  console.log('Tromso', label, day.timings);
}
// Method suggestion fallbacks: name + coordinates only.
ok(region.suggestedMethodForPlace({ country: 'Saudi Arabia' }) === 4, 'method by name SA');
ok(region.suggestedMethodForPlace({ country: 'Indonesia' }) === 20, 'method by name ID');
ok(region.suggestedMethodForPlace({ latitude: 40, longitude: -100 }) === 2, 'method coords NA');
ok(region.suggestedMethodForPlace({ latitude: 53, longitude: -6 }) === 3, 'method coords EU');
ok(region.suggestedMethodForPlace({}) === 3, 'method default MWL');

/* ---- Timezone / DST ---- */
// Same instant, different wall clocks.
const instant = new Date('2026-12-25T02:34:00Z');
ok(region.formatHHMMInZone(instant, 'Asia/Riyadh') === '05:34', 'Riyadh wall');
ok(region.formatHHMMInZone(instant, 'Europe/Dublin') === '02:34', 'Dublin wall');
ok(region.formatHHMMInZone(instant, 'America/New_York') === '21:34', 'NY wall prev day');
// Civil today differs across the date line.
const nye = new Date('2026-12-31T12:00:00Z');
ok(region.civilToday('Pacific/Auckland', nye).day === 1, 'Auckland already Jan 1');
ok(region.civilToday('America/New_York', nye).day === 31, 'NY still Dec 31');
// DST spring forward Dublin 29 Mar 2026: 07:00 IST = 06:00Z.
ok(region.zonedWallToInstant({ year: 2026, month: 3, day: 29 }, 7, 0, 'Europe/Dublin')
  .toISOString() === '2026-03-29T06:00:00.000Z', 'Dublin DST spring');
// DST fall back New York 1 Nov 2026: 07:00 EST = 12:00Z.
ok(region.zonedWallToInstant({ year: 2026, month: 11, day: 1 }, 7, 0, 'America/New_York')
  .toISOString() === '2026-11-01T12:00:00.000Z', 'NY DST fall');
// Southern hemisphere: Sydney DST ends 5 Apr 2026, 07:00 AEST = 21:00Z prev.
ok(region.zonedWallToInstant({ year: 2026, month: 4, day: 5 }, 7, 0, 'Australia/Sydney')
  .toISOString() === '2026-04-04T21:00:00.000Z', 'Sydney DST end');
// Round-trip every hour of a DST day.
for (const tz of ['Europe/Dublin', 'America/New_York', 'Australia/Sydney', 'Asia/Kathmandu']) {
  for (let h = 0; h < 24; h++) {
    const at = region.zonedWallToInstant({ year: 2026, month: 6, day: 15 }, h, 30, tz);
    ok(region.formatHHMMInZone(at, tz) === `${String(h).padStart(2, '0')}:30`,
      `round-trip ${tz} ${h}:30`);
  }
}
ok(!region.isValidTimeZone('Not/AZone') && region.isValidTimeZone('Asia/Riyadh'), 'tz validation');

/* ---- Hijri in place timezone ---- */
const hRiyadh = prayer.hijriFromDate(new Date('2026-12-25T22:00:00Z'), 'Asia/Riyadh');
const hNY = prayer.hijriFromDate(new Date('2026-12-25T22:00:00Z'), 'America/New_York');
ok(hRiyadh && hNY && Number(hRiyadh.day) === Number(hNY.day) + 1,
  `Hijri day differs by place (${hRiyadh?.day} vs ${hNY?.day})`);

/* ---- Reminders planner ---- */
const fajrOn = (civil) => region.zonedWallToInstant(civil, 5, 30, 'Europe/Dublin');
const planned = reminders.planReminders(
  reminders.sanitizeReminders([
    { id: 'a', title: 'Morning adhkar', kind: 'prayer', prayer: 'Fajr', offsetMinutes: 10, repeat: 'daily' },
    { id: 'b', title: 'Quran goal', kind: 'clock', hour: 20, minute: 0, repeat: 'weekdays' },
    { id: 'c', title: 'Al-Kahf', kind: 'clock', hour: 9, minute: 0, repeat: 'weekly', days: [5] },
    { id: 'd', title: 'Off one', kind: 'clock', hour: 8, minute: 0, repeat: 'daily', enabled: false },
    { id: 'bad', title: '', kind: 'clock' },
    { id: 'e', title: 'Before Fajr', kind: 'prayer', prayer: 'Fajr', offsetMinutes: -15, repeat: 'daily' },
  ]),
  {
    timeZone: 'Europe/Dublin',
    now: new Date('2026-12-25T12:00:00Z'), // Friday
    daysAhead: 14,
    prayerTimeOn: (civil, p) => (p === 'Fajr' ? fajrOn(civil) : null),
  },
);
ok(planned.every(p => p.reminder.id !== 'd'), 'disabled reminder not planned');
ok(planned.filter(p => p.reminder.id === 'a').length === 13, 'daily prayer reminder count');
ok(planned.filter(p => p.reminder.id === 'c').length === 1, 'weekly Friday count');
ok(planned.filter(p => p.reminder.id === 'b')
  .every(p => [1, 2, 3, 4, 5].includes(region.zonedParts(p.at, 'Europe/Dublin').weekday)),
  'weekdays only Mon-Fri');
const firstA = planned.find(p => p.reminder.id === 'a');
ok(region.formatHHMMInZone(firstA.at, 'Europe/Dublin') === '05:40', '10 min after Fajr');
const firstE = planned.find(p => p.reminder.id === 'e');
ok(region.formatHHMMInZone(firstE.at, 'Europe/Dublin') === '05:15', '15 min before Fajr');
ok(planned.every((p, i) => i === 0 || p.at >= planned[i - 1].at), 'planned sorted');
ok(reminders.reminderSummary(reminders.sanitizeReminders([
  { id: 'x', title: 'X', kind: 'prayer', prayer: 'Maghrib', offsetMinutes: -10, repeat: 'weekdays' },
])[0]) === '10 min before Maghrib · weekdays', 'summary text');
// Clock reminder across DST keeps wall time.
const dstPlan = reminders.planReminders(
  reminders.sanitizeReminders([{ id: 'dst', title: 'DST', kind: 'clock', hour: 7, minute: 0, repeat: 'daily' }]),
  { timeZone: 'Europe/Dublin', now: new Date('2026-03-27T12:00:00Z'), daysAhead: 4,
    prayerTimeOn: () => null },
);
ok(dstPlan.length >= 3 && dstPlan.every(
  p => region.formatHHMMInZone(p.at, 'Europe/Dublin') === '07:00'), 'clock reminder DST wall time');

/* ---- Finder logic (query, parse, dedupe, distance sort) ---- */
for (const [name, lat, lng] of [['Dublin',53.35,-6.26],['Jakarta',-6.21,106.85],['Sydney',-33.87,151.21]]) {
  const q = places.buildPlacesQuery('mosque', lat, lng, 5000);
  ok(q.includes(`around:5000,${lat},${lng}`) && q.includes('"religion"="muslim"'), `${name} mosque query centre`);
  const hq = places.buildPlacesQuery('halal', lat, lng, 2000);
  ok(hq.includes('diet:halal') && hq.includes(`around:2000,${lat},${lng}`), `${name} halal query centre`);
}
const parsed = places.parsePlaces({ elements: [
  { type: 'node', id: 1, lat: 53.36, lon: -6.26, tags: { name: 'Far Mosque', amenity: 'place_of_worship' } },
  { type: 'node', id: 2, lat: 53.351, lon: -6.261, tags: { name: 'Near Mosque', amenity: 'place_of_worship' } },
  { type: 'way', id: 3, center: { lat: 53.351, lon: -6.261 }, tags: { name: 'Near Mosque', building: 'mosque' } },
  { type: 'node', id: 4, lat: 999, lon: 0, tags: { name: 'Broken' } },
]}, 'mosque', { latitude: 53.35, longitude: -6.26 });
ok(parsed.length === 2 && parsed[0].name === 'Near Mosque', 'finder dedupe + distance sort');
ok(Math.abs(region.distanceKm({latitude:53.35,longitude:-6.26},{latitude:51.5,longitude:-0.12}) - 463) < 15,
  'Dublin-London distance');

console.log(`check-location: ${checks} checks ✓ (8 cities, DST, Hijri tz, reminders)`);
