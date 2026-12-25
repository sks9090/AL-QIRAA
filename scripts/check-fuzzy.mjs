// Forgiving-search checks: compile the real src/fuzzy.ts and run
// typo / transliteration cases people actually type.
import { execSync } from 'child_process';
import { createRequire } from 'module';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const out = mkdtempSync(join(tmpdir(), 'alqiraa-fuzzy-'));
execSync(
  `./node_modules/.bin/tsc src/fuzzy.ts --ignoreConfig --module commonjs --target es2020 --outDir ${out}`,
  { stdio: 'pipe' },
);
const require = createRequire(import.meta.url);
const { fuzzyRank, didYouMean, fuzzyTextMatch, SURAH_ALIASES } = require(join(out, 'fuzzy.js'));

let checks = 0;
const fail = msg => { console.error('FAIL:', msg); process.exit(1); };
const top = (q, items, names = s => [s]) => fuzzyRank(q, items, names)[0]?.item;

const surahs = [
  [1, 'Al-Faatiha'], [2, 'Al-Baqara'], [18, 'Al-Kahf'], [19, 'Maryam'],
  [36, 'Yaseen'], [55, 'Ar-Rahman'], [56, 'Al-Waaqia'], [67, 'Al-Mulk'],
  [108, 'Al-Kawthar'], [112, 'Al-Ikhlaas'], [113, 'Al-Falaq'], [114, 'An-Naas'],
].map(([number, englishName]) => ({ number, englishName }));
const surahNames = s => [s.englishName, ...(SURAH_ALIASES[s.number] ?? [])];

for (const [q, want] of [
  ['kaf', 18], ['kahaf', 18], ['cave', 18], ['yasin', 36], ['ya seen', 36],
  ['baqarah', 2], ['cow', 2], ['fatihah', 1], ['rahmann', 55], ['mariam', 19],
  ['waqiah', 56], ['mulk', 67], ['kauthar', 108], ['iklas', 112],
  ['falak', 113], ['nas', 114], ['kahf', 18],
]) {
  checks++;
  const got = top(q, surahs, surahNames)?.number;
  if (got !== want) fail(`surah "${q}" -> ${got}, want ${want}`);
}
for (const [q, want] of [
  ['kahff', 18], ['khamf', 18], ['yaisn', 36], ['bakara', 2],
  ['bqara', 2], ['mariam', 19], ['mullk', 67], ['iklass', 112],
]) {
  checks++;
  const got = top(q, surahs, surahNames)?.number;
  if (got !== want) fail(`bad typo "${q}" -> ${got}, want ${want}`);
}
// Balanced: wild nonsense is honestly empty, never forced random.
for (const q of ['xyzqq', 'asdfgh', 'zzzz', 'qwerty', 'hello']) {
  checks++;
  if (fuzzyRank(q, surahs, surahNames).length) fail(`nonsense "${q}" should match nothing`);
}
// Just below the floor: closest suggestions, flagged, not empty.
checks++;
const sugg = fuzzyRank('khamf', surahs, surahNames);
if (!sugg.length || sugg[0].item.number !== 18) fail('khamf should suggest Al-Kahf');
checks++;
if (didYouMean('kaf', surahs, surahNames)?.number !== 18) fail('did-you-mean kaf');
checks++;
if (didYouMean('kahf', surahs, surahNames)) fail('exact match needs no suggestion');

const reciters = ['Mishary Rashid Alafasy', 'Abdul Rahman As-Sudais',
  'Yasser Ad-Dosari', 'Mahmoud Khalil Al-Husary', 'Saad Al-Ghamdi'];
for (const [q, want] of [
  ['mishari', reciters[0]], ['sudais', reciters[1]], ['dosari', reciters[2]],
  ['husari', reciters[3]], ['ghamdi', reciters[4]],
]) {
  checks++;
  if (top(q, reciters) !== want) fail(`reciter "${q}" -> ${top(q, reciters)}, want ${want}`);
}

checks++;
if (!fuzzyTextMatch('intentons', 'Actions are but by intentions')) fail('hadith typo match');
checks++;
if (fuzzyTextMatch('zebra', 'Actions are but by intentions')) fail('hadith false match');

console.log(`check-fuzzy: ${checks} checks passed`);
