#!/usr/bin/env node
/**
 * Adhan guard: every voice in src/adhan.ts must have its full MP3 and
 * its ≤30s notification WAV on disk, be listed in the
 * expo-notifications plugin sounds, and carry a licence credit.
 * A missing/oversized sound file would silence prayer alerts or be
 * replaced by the system tone on iOS, so this fails the build.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const adhanSrc = readFileSync(join(root, 'src/adhan.ts'), 'utf8');
const appJson = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'));
const legal = readFileSync(join(root, 'app/legal.tsx'), 'utf8');

const voices = [...adhanSrc.matchAll(/id: '([a-z]+)',/g)].map(m => m[1]);
if (voices.length < 3) errors.push(`expected >=3 adhan voices, found ${voices.length}`);

const plugin = appJson.expo.plugins.find(
  p => Array.isArray(p) && p[0] === 'expo-notifications');
const sounds = plugin?.[1]?.sounds ?? [];

for (const id of voices) {
  for (const ext of ['mp3', 'wav']) {
    const rel = `assets/adhan/adhan_${id}.${ext}`;
    if (!existsSync(join(root, rel))) { errors.push(`missing ${rel}`); continue; }
    const size = statSync(join(root, rel)).size;
    if (size < 50_000) errors.push(`${rel} suspiciously small (${size} bytes)`);
    if (ext === 'wav') {
      // PCM16 mono: bytes = 44 + duration * sampleRate * 2. Parse the
      // header rather than trusting the file name.
      const buf = readFileSync(join(root, rel));
      const sampleRate = buf.readUInt32LE(24);
      const byteRate = buf.readUInt32LE(28);
      const duration = (buf.length - 44) / byteRate;
      if (!(sampleRate > 0) || duration > 29.9) {
        errors.push(`${rel} is ${duration.toFixed(1)}s — iOS ignores notification sounds over 30s`);
      }
      if (!sounds.includes(`./${rel}`)) {
        errors.push(`${rel} not in expo-notifications plugin sounds`);
      }
    }
  }
  if (!adhanSrc.includes(`adhan_${id}.mp3`)) errors.push(`voice ${id} full file not wired`);
  if (!adhanSrc.includes(`soundFile: 'adhan_${id}.wav'`)) errors.push(`voice ${id} soundFile mismatch`);
  if (!adhanSrc.includes(`androidSound: 'adhan_${id}'`)) errors.push(`voice ${id} androidSound mismatch`);
}

// Licence credits must exist in the catalogue and in-app legal page.
for (const term of ['CC BY 3.0', 'CC0']) {
  if (!adhanSrc.includes(term)) errors.push(`src/adhan.ts missing licence ${term}`);
  if (!legal.includes(term)) errors.push(`app/legal.tsx credits missing ${term}`);
}
for (const name of ['ejaz215', 'Seyfula Islam', 'Adam-synagda', 'Aaqib Azeez', 'Islamic Center Malmö']) {
  if (!legal.includes(name)) errors.push(`app/legal.tsx credits missing ${name}`);
}

// Notification wiring: per-voice Android channels + bundled flag.
const notif = readFileSync(join(root, 'src/notifications.ts'), 'utf8');
if (!notif.includes('ADHAN_BUNDLED = true')) errors.push('ADHAN_BUNDLED must be true');
if (!notif.includes('prayer-adhan-${voice.id}')) errors.push('per-voice Android channels missing');
if (!notif.includes('adhanVoice') || !notif.includes('adhanFajrVoice')) {
  errors.push('voice settings not in notification scheduling/signature');
}

if (errors.length) {
  console.error('check-adhan FAILED:\n' + errors.map(e => `  - ${e}`).join('\n'));
  process.exit(1);
}
console.log(`check-adhan ok (${voices.length} voices: ${voices.join(', ')})`);
