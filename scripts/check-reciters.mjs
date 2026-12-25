#!/usr/bin/env node
/** Every reciter has a unique picture: real photo URLs must not repeat,
 *  and medallion art is seeded by unique reciter id. */
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/reciters.ts', import.meta.url), 'utf8');
const entries = src.split('\n').filter(l => l.includes("{ id: '")).map(l => ({
  id: l.match(/id: '([^']+)'/)[1],
  label: l.match(/label: '([^']+)'/)[1],
  photo: (l.match(/photo: `([^`]+)`/)?.[1] ?? l.match(/photo: '([^']+)'/)?.[1] ?? '')
    .replace('${WM}', 'https://upload.wikimedia.org/wikipedia/commons'),
}));
const fail = [];
if (entries.length < 85) fail.push(`expected 85+ reciters, found ${entries.length}`);
const labels=new Set(); for(const e of entries){ if(labels.has(e.label)) fail.push(`duplicate person ${e.label}`); labels.add(e.label); }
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
const withPhoto = entries.filter(e => e.photo).length;
const surahAudio = (src.match(/surahAudio: true/g) || []).length;
console.log(`reciters: ${entries.length} persons · real photos: ${withPhoto} · designed artwork: ${entries.length - withPhoto} · whole-surah voices: ${surahAudio}`);
if (fail.length) { console.error(fail.join('\n')); process.exit(1); }
console.log('check:reciters ✓ every picture unique');
