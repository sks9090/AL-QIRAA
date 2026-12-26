#!/usr/bin/env node
/** Just faces (Zakaria, 2026-12-26): every reciter's real face where
 *  a licence-safe portrait exists — plain, full-bleed, no artwork
 *  ring or background treatment. Photo URLs must not repeat, one
 *  entry per person, and no decorative artwork may stand in for a
 *  face: where no licence-safe portrait exists, the avatar is a
 *  plain neutral initial circle, honestly not a face. The count
 *  printed here is the honest face count. */
import { readFileSync } from 'node:fs';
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

/* The avatar must be just the face — no artwork treatment. */
const ui = readFileSync(join(root, 'src/ui.tsx'), 'utf8');
const avatar = ui.slice(ui.indexOf('export const ReciterAvatar'), ui.indexOf('/** Hairline divider'));
for (const banned of ['ReciterArtwork', 'reciterArtwork', 'LinearGradient', 'Pattern', 'artwork']) {
  if (avatar.includes(banned)) fail.push(`ReciterAvatar contains artwork treatment (${banned}) — just faces`);
}
if (!avatar.includes('ExpoImage')) fail.push('ReciterAvatar does not render the real face photo');

const withPhoto = entries.filter(e => e.photo).length;
const surahAudio = (src.match(/surahAudio: true/g) || []).length;
console.log(`reciters: ${entries.length} persons · real faces: ${withPhoto}/${entries.length} · no licence-safe face yet: ${entries.length - withPhoto} (plain initials, no artwork) · whole-surah voices: ${surahAudio}`);
if (fail.length) { console.error(fail.join('\n')); process.exit(1); }
console.log('check:reciters ✓ just faces, no artwork treatment, honest count');
