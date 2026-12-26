#!/usr/bin/env node
/**
 * Icon sanity check — run with `npm run check:icons`.
 *
 * Why: icons are named with SF Symbols (iOS-only). On Android every
 * glyph rendered blank — including play/pause — until src/icons.ts
 * mapped each name to Material Symbols. This fails if a name used in
 * app/ or src/ has no Android mapping, or maps to a Material symbol
 * that does not exist, so a new icon can never silently go blank.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

// The map itself.
const iconsSrc = readFileSync(join(root, 'src/icons.ts'), 'utf8');
const map = new Map();
for (const m of iconsSrc.matchAll(/'([a-z][a-z0-9.]*)':\s*'([a-z0-9_]+)'/g)) {
  map.set(m[1], m[2]);
}
if (map.size < 50) errors.push(`src/icons.ts map looks empty (${map.size} entries)`);

// Material names must be real symbols.
let material = null;
try {
  material = JSON.parse(readFileSync(
    join(root, 'node_modules/expo-symbols/build/android/symbols.json'), 'utf8'));
} catch { /* node_modules absent — skip existence check */ }
if (material) {
  for (const [sf, md] of map) {
    if (!(md in material)) errors.push(`'${sf}' maps to unknown Material symbol '${md}'`);
  }
}

// Names used as icons anywhere in the app.
const used = new Map();
const add = (name, file) => { if (!used.has(name)) used.set(name, file); };
for (const file of [...walk(join(root, 'app')), ...walk(join(root, 'src'))]) {
  if (file.endsWith('src/icons.ts')) continue;
  const text = readFileSync(file, 'utf8');
  const rel = file.slice(root.length + 1);
  for (const m of text.matchAll(/(?:icon=|name=|icon:\s*)["']([a-z][a-z0-9.]*)["']/g)) add(m[1], rel);
  for (const m of text.matchAll(/\?\s*'([a-z][a-z0-9.]*)'\s*:\s*'([a-z][a-z0-9.]*)'/g)) {
    // Ternary pairs are icon names only if at least one is already mapped.
    if (map.has(m[1]) || map.has(m[2])) { add(m[1], rel); add(m[2], rel); }
  }
  for (const m of text.matchAll(/sf=(?:\{\{[^}]*default:\s*'([a-z.]+)'[^}]*selected:\s*'([a-z.]+)'|["']([a-z.]+)["'])/g)) {
    for (const g of m.slice(1)) if (g) add(g, rel);
  }
  for (const m of text.matchAll(/md=["']([a-z0-9_]+)["']/g)) {
    if (material && !(m[1] in material)) {
      errors.push(`${rel}: tab md="${m[1]}" is not a Material symbol`);
    }
  }
}
// Route names etc. captured by name= that are not icons.
const NOT_ICONS = new Set(['index', 'quran', 'prayer', 'adhkar', 'more', 'profile',
  'auth', 'downloads', 'names', 'legal', 'tracker', 'tasbih', '(tabs)', 'bookmarks',
  'ask', 'reciters', 'reminders', 'adhan', 'ramadan', 'kids', 'places', 'practice', 'now-playing', 'auth-callback', 'edit-profile', 'calendar', 'whats-new', 'adhkar/[category]', 'hadith/index', 'hadith/[collection]', 'surah/[id]', 'hifz', 'share-card', 'widgets']);
for (const [name, file] of used) {
  if (NOT_ICONS.has(name)) continue;
  if (!map.has(name)) errors.push(`${file}: icon '${name}' has no Android mapping in src/icons.ts`);
}

// SF names must be real SF Symbols — an invented name (e.g.
// person.crop.circle.badge.pencil) renders a blank tile on iOS
// even though its Android mapping is fine.
let sfCatalog = null;
try {
  const dts = readFileSync(join(root,
    'node_modules/sf-symbols-typescript/dist/index.d.ts'), 'utf8');
  sfCatalog = new Set([...dts.matchAll(/\|\s*'([a-z0-9.]+)'/g)].map(m => m[1]));
} catch { /* package absent — skip */ }
if (sfCatalog && sfCatalog.size > 1000) {
  for (const name of map.keys()) {
    if (!sfCatalog.has(name)) {
      errors.push(`src/icons.ts: '${name}' is not a real SF Symbol (blank on iOS)`);
    }
  }
}

// v48: Android follows iOS icons exactly — every mapped name needs
// an original filled iOS-style glyph in src/IosGlyph.tsx, and no
// code path may render Material glyphs / load the Material font.
const glyphSrc = readFileSync(join(root, 'src/IosGlyph.tsx'), 'utf8');
const glyphBlock = glyphSrc.slice(glyphSrc.indexOf('const G:'), glyphSrc.indexOf('export const IOS_GLYPH_NAMES'));
const glyphs = new Set([...glyphBlock.matchAll(/'([a-z][a-z0-9.]*)':/g)].map(m => m[1]));
for (const m of glyphBlock.matchAll(/(?:^|[,{]\s*)([a-z][a-z0-9]*)(?=\s*[,}:])/gm)) glyphs.add(m[1]);
for (const name of map.keys()) {
  if (name === 'apple.logo') continue; // drawn as brand SVG in ui.tsx
  if (!glyphs.has(name)) errors.push(`src/IosGlyph.tsx: '${name}' has no iOS-style Android glyph`);
}
for (const file of [...walk(join(root, 'app')), ...walk(join(root, 'src'))]) {
  const text = readFileSync(file, 'utf8');
  if (/androidWeights|symbolName\(/.test(text) && !file.endsWith('src/icons.ts')) {
    errors.push(`${file.slice(root.length + 1)}: Material icon rendering is banned on Android (v48 iOS parity)`);
  }
}

// v53: Android icons still looked messy next to iPhone (Zakaria's
// v52 verdict). clock.fill must be the filled clock glyph, not the
// outline clock; SVG Mask stays banned (broken/expensive on
// Android — evenodd knockouts only); the ellipsis.circle.fill disc
// must not balloon past the iPhone disc radius.
if (!glyphSrc.includes('const clockFill = [C(12, 12, 8.8)')) {
  errors.push('src/IosGlyph.tsx: clockFill must be a filled disc C(12, 12, 8.8), not a renamed outline (v53)');
}
if (!/'clock\.fill':\s*clockFill\b/.test(glyphSrc)) {
  errors.push("src/IosGlyph.tsx: 'clock.fill' must map to clockFill (v53)");
}
if (/'clock\.fill':\s*clock(?![A-Za-z])/.test(glyphSrc)) {
  errors.push("src/IosGlyph.tsx: 'clock.fill' must not map to the outline clock (v53)");
}
if (/<Mask|mask=\{/.test(glyphSrc)) {
  errors.push('src/IosGlyph.tsx: SVG Mask icons are banned on Android; use evenodd knockouts');
}
const ellipsisDisc = glyphSrc.match(/'ellipsis\.circle\.fill':\s*\[C\(12,\s*12,\s*([\d.]+)\)/);
if (!ellipsisDisc) {
  errors.push("src/IosGlyph.tsx: could not parse 'ellipsis.circle.fill' disc radius C(12, 12, r) (v53)");
} else if (Number(ellipsisDisc[1]) > 8.8) {
  errors.push(`src/IosGlyph.tsx: 'ellipsis.circle.fill' disc radius ${ellipsisDisc[1]} must be <= 8.8 (v53)`);
}

if (errors.length) {
  console.error('check:icons FAILED');
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}
console.log(`check:icons OK — ${map.size} icons, Android iOS-style glyphs cover all, no Material rendering, clock.fill filled + ellipsis disc <= 8.8`);
