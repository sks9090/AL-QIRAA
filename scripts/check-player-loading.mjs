#!/usr/bin/env node
/** Guards: Now Playing never shows a spinner on the play/pause button,
 *  loading is a clean label, a stalled stream retries instead of
 *  freezing at 0:00, the ayah clock never reads 0:00 / 0:00, Save and
 *  Restore backup stay the same size, and adhan files stay stereo
 *  160kbps MP3 + 32kHz notification WAV. */
import { readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const np = readFileSync(join(root, 'app/now-playing.tsx'), 'utf8');
if (np.includes('ActivityIndicator')) errors.push('now-playing must not render a spinner');
if (!np.includes('Loading recitation')) errors.push('clean loading label missing');
if (!np.includes('lastAdvanceRef') || !np.includes('5000')) errors.push('stall watchdog missing');
if (!np.includes('setBuffering(intentRef.current')) errors.push('ticker must update buffering from live status');
if (np.includes('fmtTime(progress.current)} / {fmtTime(progress.duration)}') && !np.includes('progress.duration > 0'))
  errors.push('ayah clock can read 0:00 / 0:00');
if (!np.includes('playingReciterRef')) errors.push('reciter switch must restart current ayah');
if (!np.includes('timeCenter') || !np.includes('timeSide')) errors.push('time labels need fixed columns');
const dl = readFileSync(join(root, 'app/downloads.tsx'), 'utf8');
const save = dl.match(/<PrimaryButton[^>]*label="Save backup"[^>]*\/>/s)?.[0] ?? '';
const restore = dl.match(/<PrimaryButton[^>]*label="Restore backup"[^>]*\/>/s)?.[0] ?? '';
if (!save || !restore) errors.push('Save/Restore backup buttons missing or not both PrimaryButton');
if (/size=/.test(save) || /size=/.test(restore)) errors.push('Save/Restore backup must be the same size');
if ((dl.match(/<View style=\{\{ flex: 1 \}\}>/g) ?? []).length < 2) errors.push('backup buttons must share space equally');
for (const id of ['madinah', 'makkah', 'beautiful', 'azeez', 'fajr']) {
  const mp3 = statSync(join(root, `assets/adhan/adhan_${id}.mp3`)).size;
  if (mp3 < 1_500_000) errors.push(`adhan_${id}.mp3 too small for 160kbps stereo (${mp3})`);
  const wav = readFileSync(join(root, `assets/adhan/adhan_${id}.wav`));
  if (wav.readUInt32LE(24) !== 32000) errors.push(`adhan_${id}.wav must be 32kHz`);
}
const adhan = readFileSync(join(root, 'app/adhan.tsx'), 'utf8');
if (adhan.includes('poolRef')) errors.push('adhan previews must be lazy, not preloaded on mount');
if (errors.length) { console.error('check-player-loading FAILED:\n' + errors.map(e => '  - ' + e).join('\n')); process.exit(1); }
console.log('check-player-loading ok (no spinner, stall watchdog, equal backup buttons, adhan quality)');
