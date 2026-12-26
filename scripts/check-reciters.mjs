#!/usr/bin/env node
/** Every reciter has a unique picture AND his own artwork:
 *  - real photo URLs must not repeat, one entry per person
 *  - all 97 artwork signatures + palettes distinct (compiled from
 *    the real src/reciterArtwork.ts, not a copy of its logic)
 *  - the avatar renders that artwork on Android too (no flat
 *    colour+initial fallback — that shared artwork between 20
 *    reciters) and real faces sit inside their own artwork ring. */
import { readFileSync, mkdtempSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const src = readFileSync(join(root, 'src/reciters.ts'), 'utf8');
const entries = src.split('\n').filter(l => l.includes("{ id: '")).map(l => ({
  id: l.match(/id: '([^']+)'/)[1],
  label: l.match(/label: '([^']+)'/)[1],
  photo: (l.match(/photo: `([^`]+)`/)?.[1] ?? l.match(/photo: '([^']+)'/)?.[1] ?? '')
    .replace('${WM}', 'https://upload.wikimedia.org/wikipedia/commons'),
}));
const fail = [];
if (entries.length < 85) fail.push(`expected 85+ reciters, found ${entries.length}`);
const labels = new Set(); for (const e of entries) { if (labels.has(e.label)) fail.push(`duplicate person ${e.label}`); labels.add(e.label); }
const ids = new Set(); const photos = new Map();
for (const e of entries) {
  if (ids.has(e.id)) fail.push(`duplicate id ${e.id}`);
  ids.add(e.id);
  if (e.photo) {
    if (photos.has(e.photo)) fail.push(`duplicate photo for ${e.id} and ${photos.get(e.photo)}`);
    photos.set(e.photo, e.id);
    if (!e.photo.startsWith('https://upload.wikimedia.org/')) fail.push(`non-Commons photo ${e.id}`);
  }
}

/* Compile the real artwork module and prove one-of-one artwork. */
const out = mkdtempSync(join(tmpdir(), 'alqiraa-artwork-'));
execSync(`./node_modules/.bin/tsc src/reciterArtwork.ts --ignoreConfig --module commonjs --target es2020 --skipLibCheck --outDir ${out}`,
  { cwd: root, stdio: 'pipe' });
const { artworkForIndex, reciterArtwork } = createRequire(import.meta.url)(join(out, 'reciterArtwork.js'));
const signatures = new Map(); const palettes = new Map(); const patterns = new Set();
entries.forEach((e, i) => {
  const art = artworkForIndex(i);
  if (signatures.has(art.signature)) fail.push(`shared artwork signature: ${e.label} = ${signatures.get(art.signature)}`);
  signatures.set(art.signature, e.label);
  const palette = [art.deep, art.mid, art.bright, art.accent].join('|');
  if (palettes.has(palette)) fail.push(`shared artwork palette: ${e.label} = ${palettes.get(palette)}`);
  palettes.set(palette, e.label);
  patterns.add(art.pattern);
  // Lookup by id (and by label, as the mini-player does) must land
  // on the same artwork — a reciter looks like himself everywhere.
  if (reciterArtwork(e.id).signature !== art.signature) fail.push(`artwork lookup by id mismatch for ${e.label}`);
  if (reciterArtwork(undefined, e.label).signature !== art.signature) fail.push(`artwork lookup by label mismatch for ${e.label}`);
});
if (patterns.size < 12) fail.push(`expected 12 artwork pattern families, found ${patterns.size}`);

/* The avatar must actually render the artwork, both platforms. */
const ui = readFileSync(join(root, 'src/ui.tsx'), 'utf8');
const avatar = ui.slice(ui.indexOf('export const ReciterAvatar'), ui.indexOf('/** Hairline divider'));
if (!ui.includes("from './reciterArtwork'")) fail.push('ui.tsx does not use reciterArtwork');
if (!avatar.includes('ReciterArtworkPattern')) fail.push('ReciterAvatar does not render the artwork pattern');
if (avatar.includes("Platform.OS === 'android'")) fail.push('ReciterAvatar has an Android-only fallback (shared flat artwork)');
if (!avatar.includes('art.accent')) fail.push('ReciterAvatar ring is not the reciter\'s own accent');

const withPhoto = entries.filter(e => e.photo).length;
const surahAudio = (src.match(/surahAudio: true/g) || []).length;
console.log(`reciters: ${entries.length} persons · real photos: ${withPhoto} · own artwork: ${signatures.size}/${entries.length} unique · patterns: ${patterns.size} · whole-surah voices: ${surahAudio}`);
if (fail.length) { console.error(fail.join('\n')); process.exit(1); }
console.log('check:reciters ✓ every reciter has his own artwork, no two alike');
