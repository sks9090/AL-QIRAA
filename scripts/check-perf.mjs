/* v32 performance regression guard.
 * - No app->app imports: importing another screen drags its whole
 *   dependency tree into the importer's startup path (Home once pulled
 *   the player, Prayer/qibla and image-picker this way).
 * - Root layout must not statically import first-launch-only screens.
 * - useStore() fan-out ceiling: colours/settings have their own
 *   contexts (useColors/useTheme/useSettings) so rows/icons/screens
 *   don't re-render on bookmarks/streak/reading updates.
 * - No 1s whole-screen tick in Ramadan; countdown is a leaf.
 * - FlashList drawDistance stays on; freezeOnBlur OFF (v44 ghosting snapshot overlap). */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

let failures = 0;
const check = (cond, msg) => { if (!cond) { failures++; console.error('FAIL', msg); } };
const walk = dir => readdirSync(dir).flatMap(name => {
  const p = join(dir, name);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const appFiles = walk('app').filter(f => /\.tsx?$/.test(f));
const srcFiles = walk('src').filter(f => /\.tsx?$/.test(f));
const read = f => readFileSync(f, 'utf8');

for (const f of appFiles) {
  if (f.endsWith('_layout.tsx')) continue;
  for (const m of read(f).matchAll(/from\s+'(\.[^']+)'/g)) {
    check(m[1].includes('/src/') || m[1].startsWith('../src') || m[1].startsWith('../../src'),
      `${f} imports another screen: ${m[1]} (extract shared code to src/)`);
  }
}

const root = read('app/_layout.tsx');
check(!/from '\.\.\/src\/onboarding'/.test(root), 'root statically imports onboarding (must stay lazy)');
check(!/from '\.\.\/src\/AuthRouter'/.test(root), 'root statically imports AuthRouter (must stay lazy)');
check(root.includes('freezeOnBlur: false'), 'freezeOnBlur must stay OFF (ghosting overlap)');
check(!root.includes('usePathname()') || root.includes('function WhatsNewChecker'),
  'pathname subscription must stay in the WhatsNewChecker leaf');

let useStoreCount = 0;
for (const f of [...appFiles, ...srcFiles]) {
  useStoreCount += (read(f).match(/useStore\(\)/g) ?? []).length;
}
check(useStoreCount <= 16, `useStore() fan-out ${useStoreCount} > 16 (use useColors/useSettings)`);
const ui = read('src/ui.tsx');
check(!(ui.match(/= useStore\(\)/g) ?? []).length, 'src/ui.tsx must use useColors/useTheme, not useStore');

const ramadan = read('app/ramadan.tsx');
check(!/setInterval\([^)]*,\s*1000\)/.test(ramadan), 'Ramadan must not tick the whole screen every second');
check(ramadan.includes('LiveCountdown'), 'Ramadan countdown leaf missing');

for (const f of ['app/names.tsx', 'app/hadith/[collection].tsx', 'app/(tabs)/quran.tsx', 'app/adhkar/[category].tsx']) {
  check(read(f).includes('drawDistance'), `${f} FlashList missing drawDistance`);
}

const store = read('src/store.tsx');
check(store.includes('ThemeCtx') && store.includes('SettingsCtx'), 'theme/settings contexts missing');
check(read('src/prayerCalc.ts').includes('prayerDayCache'), 'prayer-day memo cache missing');

if (failures) { console.error(`check-perf: ${failures} failure(s)`); process.exit(1); }
console.log(`check-perf: ok (useStore fan-out ${useStoreCount}, no app->app imports, lazy first-launch)`);
