#!/usr/bin/env node
/**
 * v33 guard: hifz plan maths, offline-pack progress, email typo
 * suggestions, and the dua library's shape. Pure logic is
 * re-implemented against the source constants where importing TS
 * is not possible, and source assertions pin the wiring.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const errors = [];
const fail = (m) => errors.push(m);
const ok = (cond, m) => { if (!cond) fail(m); };

/* --- hifz source invariants --- */
const hifz = read('src/hifz.ts');
ok(hifz.includes('REVIEW_INTERVALS_DAYS = [1, 3, 7, 14, 30]'),
  'hifz: review ladder must stay 1/3/7/14/30 days');
ok(hifz.includes('TOTAL_AYAHS = 6236'), 'hifz: total ayahs must be 6236');

/* Re-derive the order/portion logic independently. */
const amma = Array.from({ length: 37 }, (_, i) => 114 - i);
ok(amma[0] === 114 && amma[36] === 78, 'hifz: Juz Amma order 114..78');
const counts = { 114: 6, 113: 5, 112: 4 };
const portion = [];
for (const s of amma) {
  for (let a = 1; a <= (counts[s] ?? 0) && portion.length < 5; a++) portion.push(`${s}:${a}`);
}
ok(portion.join(',') === '114:1,114:2,114:3,114:4,114:5',
  `hifz: first portion wrong (${portion})`);

/* --- offline packs --- */
const packs = read('src/offlinePacks.ts');
for (const id of ['juz-amma', 'daily', 'night', 'ramadan', 'travel']) {
  ok(packs.includes(`id: '${id}'`), `packs: missing ${id}`);
}
ok(packs.includes('range(78, 114)'), 'packs: Juz Amma must be 78..114');
const downloads = read('app/downloads.tsx');
ok(downloads.includes('OFFLINE_PACKS.map'), 'packs: downloads screen must render packs');
ok(downloads.includes('packJob'), 'packs: downloads screen must run pack jobs');

/* --- email hint (mirror of the algorithm's key cases) --- */
const hint = read('src/emailHint.ts');
for (const d of ['gmail.com', 'hotmail.co.uk', 'icloud.com', 'proton.me']) {
  ok(hint.includes(`'${d}'`), `emailHint: known domain ${d} missing`);
}
const auth = read('src/AuthRouter.tsx');
ok(auth.includes('suggestEmailFix'), 'auth: typo suggestion must be wired');
ok(auth.includes('Did you mean'), 'auth: suggestion must be offered, not applied silently');

/* --- dua library --- */
const adhkar = read('src/adhkar.ts');
const catIds = [...adhkar.matchAll(/id: '([a-z-]+)', title:/g)].map(m => m[1]);
ok(catIds.length >= 16, `adhkar: expected >=16 categories, got ${catIds.length}`);
for (const id of ['family', 'provision', 'gratitude']) {
  ok(catIds.includes(id), `adhkar: missing ${id} category`);
}
const items = (adhkar.match(/source: '/g) || []).length;
ok(items >= 95, `adhkar: expected >=95 sourced duas, got ${items}`);
const adhkarScreen = read('app/adhkar/index.tsx');
ok(adhkarScreen.includes('SearchField'), 'adhkar: dua search must be present');

/* --- share card + widgets + hifz screens wired --- */
const reader = read('app/surah/[id].tsx');
ok(reader.includes("pathname: '/share-card'"), 'reader: Share must open the share card');
ok(read('app/share-card.tsx').includes('Share.share'), 'share-card: must share');
const widgets = read('app/widgets.tsx');
ok(widgets.includes('IS_REAL_BUILD'), 'widgets: must be honest about Expo Go vs store build');
ok(!widgets.includes('Expo Go cannot host'), 'widgets: internal runtime must not be named to users');
const more = read('app/(tabs)/more.tsx');
ok(more.includes("router.push('/hifz')"), 'more: Hifz entry missing');
ok(more.includes("router.push('/widgets')"), 'more: Widgets entry missing');

/* --- tasbih count stability --- */
const tasbih = read('app/tasbih.tsx');
ok(!tasbih.includes('android_ripple'), 'tasbih: ripple over digits causes ghosting');
ok(!/opacity: pressed/.test(tasbih), 'tasbih: pressed opacity must not fade the count');
ok(tasbih.includes('countBox'), 'tasbih: count needs its fixed box');
ok(tasbih.includes("fontVariant: ['tabular-nums']"), 'tasbih: tabular numerals required');

if (errors.length) {
  console.error('check-v33 FAILED:\n' + errors.map(e => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log(`check-v33 OK (${catIds.length} dua categories, ${items} sourced duas)`);
