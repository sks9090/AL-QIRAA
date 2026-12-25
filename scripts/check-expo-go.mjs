#!/usr/bin/env node
/** v34 guard: Expo Go must never touch lock-screen/background audio
 * or any other native-only surface. One build decision (buildEnv),
 * every activation gated, console noise filtered narrowly. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = f => readFileSync(join(root, f), 'utf8');
const errors = [];
const ok = (c, m) => { if (!c) errors.push(m); };
function walk(dir) {
  return readdirSync(join(root, dir)).flatMap(n => {
    const p = join(dir, n);
    return statSync(join(root, p)).isDirectory() ? walk(p) : [p];
  }).filter(p => /\.(ts|tsx)$/.test(p));
}
const files = [...walk('app'), ...walk('src'), ...walk('widgets')];
const all = files.map(f => [f, read(f)]);

/* Single source of truth */
const env = read('src/buildEnv.ts');
for (const s of ["appOwnership === 'expo'", 'ExecutionEnvironment.StoreClient',
  'expoGoConfig != null', 'expoVersion != null', "Platform.OS !== 'web' && !IS_EXPO_GO"])
  ok(env.includes(s), `buildEnv: missing signal ${s}`);
for (const [f, t] of all) {
  if (f === 'src/buildEnv.ts') continue;
  ok(!/appOwnership|executionEnvironment|expoGoConfig/.test(t),
    `${f}: own Expo Go check — use src/buildEnv`);
  ok(!/const IS_REAL_BUILD\s*=/.test(t), `${f}: redefines IS_REAL_BUILD`);
}

/* No direct native lock-screen calls outside the gated helpers */
for (const [f, t] of all) {
  if (f === 'src/playback.ts' || f === 'src/buildEnv.ts') continue;
  for (const m of ['setActiveForLockScreen', 'updateLockScreenMetadata(',
    'clearLockScreenControls', 'setIsAudioActiveAsync'])
    ok(!t.includes(m), `${f}: direct ${m} bypasses the gate`);
}
const pb = read('src/playback.ts');
for (const fn of ['activateLockScreen', 'updateLockScreenMetadata', 'deactivateLockScreen'])
  ok(new RegExp(`export function ${fn}[\\s\\S]{0,200}if \\(!IS_REAL_BUILD`).test(pb),
    `playback: ${fn} not gated first`);
ok(pb.includes('shouldPlayInBackground: IS_REAL_BUILD'), 'playback: background not gated');
ok(pb.includes('if (IS_REAL_BUILD) await setIsAudioActiveAsync(true)'), 'playback: session activation not gated');
ok(pb.includes('keepAudioSessionActive: IS_REAL_BUILD'), 'playback: keepAudioSessionActive not gated');
ok(!/shouldPlayInBackground:\s*true/.test(all.map(([, t]) => t).join('')),
  'somewhere: shouldPlayInBackground hardcoded true');

/* Console filter: narrow, Expo Go only, installed at root */
ok(env.includes('if (guardsInstalled || !IS_EXPO_GO) return'), 'buildEnv: filter must be Expo Go only');
ok(env.includes('Failed to activate lock screen controls'), 'buildEnv: lock-screen pattern missing');
ok(read('app/_layout.tsx').includes('installExpoGoGuards();'), 'layout: guards not installed');

/* Similar Expo Go surfaces stay lazy/gated */
ok(read('src/storage.ts').includes("from './buildEnv'"), 'storage: MMKV gate not unified');
ok(read('src/voice.ts').includes("from './buildEnv'"), 'voice: speech gate not unified');
ok(read('src/notifications.ts').includes("from './buildEnv'"), 'notifications: adhan-sound gate not unified');
ok(read('widgets/syncPrayerWidget.ts').includes('if (!IS_REAL_BUILD) return false'),
  'widgets: gate not unified');
for (const [f, t] of all)
  ok(!/from 'expo-widgets'|from 'expo-speech-recognition'|from 'react-native-mmkv'/.test(t)
    || f.startsWith('widgets/Prayer'),
  `${f}: static native-only import breaks Expo Go`);

if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('check-expo-go: ok (single build gate, lock-screen/background gated, console filter narrow)');
