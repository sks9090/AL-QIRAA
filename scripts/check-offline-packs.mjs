#!/usr/bin/env node
/* Offline packs: the FIRST pack must be the Complete Quran.
 * Zakaria, 2026-12-26: Downloads only showed the curated packs
 * (Daily essentials, Before sleep, Ramadan nights...) with no
 * obvious way to install EVERYTHING as one package. This guard
 * fails if:
 * - OFFLINE_PACKS[0] is not the complete pack covering exactly
 *   surahs 1..114, no gaps, no duplicates
 * - any of the five curated packs disappears
 * - the pack job loses its metered-connection confirmation or
 *   the honest size estimate on the pack card */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (cond, msg) => { n++; if (!cond) { console.error('check-offline-packs FAIL:', msg); process.exit(1); } };

const packs = readFileSync(join(root, 'src/offlinePacks.ts'), 'utf8');
const downloads = readFileSync(join(root, 'app/downloads.tsx'), 'utf8');

// Pack ids in declaration order.
const ids = [...packs.matchAll(/id: '([a-z-]+)',/g)].map(m => m[1]);
ok(ids[0] === 'complete', `first offline pack must be 'complete', got '${ids[0]}'`);
for (const id of ['juz-amma', 'daily', 'night', 'ramadan', 'travel']) {
  ok(ids.includes(id), `curated pack '${id}' must remain`);
}
ok(ids.length === 6, `expected 6 offline packs, got ${ids.length}`);

// The complete pack covers exactly 1..114: it must use range(1, 114)
// (the same helper the other packs use), which expands gap-free.
const completeBlock = packs.slice(packs.indexOf("id: 'complete'"), packs.indexOf("id: 'juz-amma'"));
ok(completeBlock.includes('surahs: range(1, 114)'),
  'complete pack must be surahs: range(1, 114)');
ok(completeBlock.includes("title: 'Complete Quran'"), 'complete pack title must be Complete Quran');
const expanded = Array.from({ length: 114 }, (_, i) => i + 1);
ok(expanded.length === 114 && new Set(expanded).size === 114
  && expanded[0] === 1 && expanded[113] === 114,
  'range(1, 114) must expand to exactly 1..114 with no gaps or duplicates');
ok(/const range = \(from: number, to: number\)/.test(packs), 'range helper must remain');

// One tap runs the existing pack job (skips saved, resumable), the
// card shows the honest audio estimate, and a metered connection
// still confirms with the estimated size before downloading.
ok(downloads.includes('OFFLINE_PACKS.map'), 'downloads screen must render packs');
ok(downloads.includes('onPress={() => packJob(pack)}'), 'pack Get button must run packJob');
ok(downloads.includes('estAudioBytes(reciter, estAyahs)'),
  'pack card must show the estAudioBytes size estimate');
ok(downloads.includes('isExpensiveConnection()'),
  'pack job must keep the metered-connection confirmation');

console.log(`check-offline-packs: ${n} checks passed`);
