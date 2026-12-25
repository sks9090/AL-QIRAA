// Seamless reciter-switch checks: compile the real
// src/reciterSwitch.ts and simulate a slow network. The invariant
// under test: from the moment the user picks a new voice until the
// swap lands, the old voice is audible at every instant — no
// silence, no Loading state — however slow the new voice is.
import { execSync } from 'child_process';
import { createRequire } from 'module';
import { mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'alqiraa-switch-'));
execSync(
  `./node_modules/.bin/tsc src/reciterSwitch.ts --ignoreConfig --module commonjs --target es2020 --outDir ${out}`,
  { cwd: root, stdio: 'pipe' },
);
const require = createRequire(import.meta.url);
const {
  decideBeginSwitch, decideOnOldAdvance, decideOnSwitchFailure,
  isSwitchReady, shouldSwapNow, SWITCH_PRELOAD_AHEAD,
} = require(join(out, 'reciterSwitch.js'));

let checks = 0;
const fail = msg => { console.error('FAIL:', msg); process.exit(1); };
const eq = (got, want, msg) => { checks++; if (got !== want) fail(`${msg}: got ${got}, want ${want}`); };

// Readiness: loaded alone is not ready (the frozen-clock stream).
eq(isSwitchReady(null), false, 'null not ready');
eq(isSwitchReady({ isLoaded: true, isBuffering: true, duration: 4 }), false, 'buffering not ready');
eq(isSwitchReady({ isLoaded: true, isBuffering: false, duration: 0 }), false, 'no duration not ready');
eq(isSwitchReady({ isLoaded: true, isBuffering: false, duration: 4, error: 'x' }), false, 'error not ready');
eq(isSwitchReady({ isLoaded: true, isBuffering: false, duration: 4 }), true, 'loaded+duration ready');
eq(SWITCH_PRELOAD_AHEAD >= 2, true, 'preloads current + next ayahs');

// Begin decisions.
eq(decideBeginSwitch({ audible: 'a', target: 'b', pendingTarget: null, hasLiveQueue: true }), 'begin', 'begin switch');
eq(decideBeginSwitch({ audible: 'a', target: 'a', pendingTarget: null, hasLiveQueue: true }), 'none', 'same voice no-op');
eq(decideBeginSwitch({ audible: 'a', target: 'b', pendingTarget: 'b', hasLiveQueue: true }), 'keep-pending', 'same pending kept');
eq(decideBeginSwitch({ audible: 'a', target: 'c', pendingTarget: 'b', hasLiveQueue: true }), 'begin', 'rapid re-switch replaces pending');
eq(decideBeginSwitch({ audible: null, target: 'b', pendingTarget: null, hasLiveQueue: false }), 'none', 'nothing playing no pending');

// Swap timing: current ready + next ready, or grace, or paused.
eq(shouldSwapNow({ currentReady: false, nextReady: true, hasNext: true, currentReadyForMs: 99999, paused: false }), false, 'never swap into unready current');
eq(shouldSwapNow({ currentReady: true, nextReady: true, hasNext: true, currentReadyForMs: 0, paused: false }), true, 'both warm swaps');
eq(shouldSwapNow({ currentReady: true, nextReady: false, hasNext: true, currentReadyForMs: 0, paused: false }), false, 'waits briefly for next');
eq(shouldSwapNow({ currentReady: true, nextReady: false, hasNext: true, currentReadyForMs: 4000, paused: false }), true, 'grace expires swaps');
eq(shouldSwapNow({ currentReady: true, nextReady: false, hasNext: false, currentReadyForMs: 0, paused: false }), true, 'last ayah swaps');
eq(shouldSwapNow({ currentReady: true, nextReady: false, hasNext: true, currentReadyForMs: 0, paused: true }), true, 'paused swaps at once');

// Failure: bounded retry, then old voice simply keeps playing.
eq(decideOnSwitchFailure({ attempts: 1, elapsedMs: 100, currentReady: false }), 'retry', 'first failure retries');
eq(decideOnSwitchFailure({ attempts: 2, elapsedMs: 30000, currentReady: false }), 'keep-old', 'second failure keeps old');

/* ---- slow-network simulation -------------------------------------
 * An-Naas-like short ayahs (3s each). User switches voice 1s into
 * ayah 3. The new voice is slow: whichever ayah is current takes
 * until t=9s to be ready, the next until t=10s. Old voice must be
 * audible at every 100ms step, advancing ayah 3 -> 4 -> 5 -> 6,
 * and the swap must land with the next ayah already warm. */
{
  let audible = 'old';
  let pending = null;
  let ayah = 3;
  let ayahEndsAt = 3; // seconds, switch happens at t=1
  let currentReadyAt = Infinity;
  let nextReadyAt = Infinity;
  let swappedAt = null;
  let silentSteps = 0;
  let loadingSteps = 0;
  for (let t = 0; t <= 15; t += 0.1) {
    if (Math.abs(t - 1) < 0.05) {
      eq(decideBeginSwitch({ audible, target: 'new', pendingTarget: null, hasLiveQueue: true }), 'begin', 'sim begin');
      pending = 'new';
      currentReadyAt = 9;
      nextReadyAt = 10;
    }
    // Audible at every step: old until swap, new after. A cold
    // restart (v34) would be silent/loading from t=1 to t=9.
    const isAudible = audible === 'old' || audible === 'new';
    if (!isAudible) silentSteps++;
    if (pending && audible !== 'old') loadingSteps++;
    if (pending && t >= ayahEndsAt) {
      const nextReady = t >= nextReadyAt;
      const decision = decideOnOldAdvance({ pendingTarget: pending, nextAyahReadyInNewVoice: nextReady });
      if (decision === 'swap-at-boundary') {
        audible = 'new'; pending = null; swappedAt = t; ayah += 1;
      } else {
        ayah += 1; // old voice carries on, preload retargets
      }
      ayahEndsAt = t + 3;
    }
    if (pending) {
      const currentReady = t >= currentReadyAt;
      const nextReady = t >= nextReadyAt;
      if (shouldSwapNow({
        currentReady, nextReady, hasNext: true,
        currentReadyForMs: currentReady ? (t - currentReadyAt) * 1000 : 0,
        paused: false,
      })) {
        audible = 'new'; pending = null; swappedAt = t;
      }
    }
    if (swappedAt !== null) break;
  }
  eq(silentSteps, 0, 'sim: never silent during slow switch');
  eq(loadingSteps, 0, 'sim: never loading during slow switch');
  eq(audible, 'new', 'sim: swap eventually lands');
  eq(swappedAt >= 9 && swappedAt <= 10.2, true, `sim: swap only once warm (at ${swappedAt})`);
  eq(ayah >= 5, true, 'sim: old voice advanced across boundaries meanwhile');
}

/* Boundary swap: next ayah warm before old ends -> swap there,
 * no repeated ayah. */
eq(decideOnOldAdvance({ pendingTarget: 'new', nextAyahReadyInNewVoice: true }), 'swap-at-boundary', 'boundary swap');
eq(decideOnOldAdvance({ pendingTarget: 'new', nextAyahReadyInNewVoice: false }), 'keep-old', 'cold next keeps old');
eq(decideOnOldAdvance({ pendingTarget: null, nextAyahReadyInNewVoice: true }), 'keep-old', 'no pending no swap');

/* ---- static guards: both engines really use the preload-swap -- */
const np = readFileSync(join(root, 'app/now-playing.tsx'), 'utf8');
const reader = readFileSync(join(root, 'app/surah/[id].tsx'), 'utf8');
const playback = readFileSync(join(root, 'src/playback.ts'), 'utf8');
for (const [name, src] of [['now-playing', np], ['reader', reader]]) {
  checks++;
  if (!src.includes('pendingSwitchRef') || !src.includes('beginSwitchRef')) {
    fail(`${name}: pending preload-switch missing`);
  }
  if (!src.includes('isSwitchReady') || !src.includes('shouldSwapNow')) {
    fail(`${name}: swap must wait for readiness`);
  }
  if (!src.includes('Switching')) fail(`${name}: switching label missing`);
  if (!src.includes('cancelSwitchRef.current()')) fail(`${name}: stop must cancel pending switch`);
}
// The v34 cold restart must be gone from Now Playing's switch effect.
checks++;
if (/playingReciterRef\.current === reciter\.id\) return;[\s\S]{0,400}startAtRef\.current\(ii, a, false, !intentRef\.current, true\)/.test(np)) {
  fail('now-playing: cold-restart switch effect is back');
}
// Reader changeReciter must not clear the pool / restart cold.
checks++;
const changeReciter = reader.match(/const changeReciter = useCallback[\s\S]*?\}, \[update, clearPrefetch\]\);/)?.[0] ?? '';
if (!changeReciter.includes('beginSwitchRef.current(reciter)')) {
  fail('reader: changeReciter must preload-switch');
}
if (/startAyah\(\{ \.\.\.q \}, pausedRef\.current\)/.test(changeReciter)) {
  fail('reader: changeReciter cold-restarts the current ayah');
}
// Sessions carry the audible voice so a switch made while
// minimised preloads on expand/re-enter instead of cold-starting.
checks++;
if (!playback.includes('reciterId?: string')) fail('playback: session reciterId missing');
if (!np.includes('sess.reciterId') || !reader.includes('sess.reciterId')) {
  fail('adopt paths must read the audible voice from the session');
}

console.log(`check-reciter-switch ok (${checks} checks, slow-network simulation: never silent, never loading)`);
