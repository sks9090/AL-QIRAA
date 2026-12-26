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
if (!/'clock\.fill':\s*clockFill\b/.test(glyphSrc)) {
  errors.push("src/IosGlyph.tsx: 'clock.fill' must map to clockFill (v53)");
}
if (/'clock\.fill':\s*clock(?![A-Za-z])/.test(glyphSrc)) {
  errors.push("src/IosGlyph.tsx: 'clock.fill' must not map to the outline clock (v53)");
}
if (/<Mask|mask=\{/.test(glyphSrc)) {
  errors.push('src/IosGlyph.tsx: SVG Mask icons are banned on Android; use evenodd knockouts');
}

// ---- v54 icon guards (Zakaria: Android icons "kind of messy") ----
// Design system: filled discs / outline circles share one outer
// diameter (17.6-18.0 units); no merged relative moveto; ink stays
// in the 24 box; meaning-defining glyphs must not alias; slashes
// over filled bodies need a knockout halo; badges need separation;
// Icon weight must reach Android stroke widths (semibold baseline).
const uiSrc = readFileSync(join(root, 'src/ui.tsx'), 'utf8');
const balanced = (src, start) => { // [...] slice, string-aware
  let depth = 0, quote = '';
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === "'" || c === '"') quote = c;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) return src.slice(start, i + 1);
  }
  return '';
};
const entryText = (name) => {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = glyphSrc.match(new RegExp(`'${esc}':\\s*`));
  if (!m) return '';
  const rest = glyphSrc.slice(m.index + m[0].length);
  if (rest.startsWith('[')) return balanced(rest, 0);
  const id = (rest.match(/^\w+/) || [''])[0]; // const reference
  const cm = glyphSrc.match(new RegExp(`const ${id} =\\s*`));
  if (!cm) return id;
  const crest = glyphSrc.slice(cm.index + cm[0].length);
  return crest.startsWith('[') ? balanced(crest, 0) : crest.slice(0, 200);
};

// 1. Merged relative moveto ban. Plain fills merge into one path and
// knockouts append to the filled group beneath, so an F('m...')
// subpath lands relative to the previous subpath's end, not (0,0)
// (repeat/shuffle second arrowheads landed outside the box).
// S('m...') is fine: strokes are their own path / outlined first.
for (const m of glyphSrc.matchAll(/\bF\('m[^']*'/g)) {
  errors.push(`src/IosGlyph.tsx: ${m[0]}...') starts a fill with relative 'm'; use absolute 'M' (v54 merged-path ban)`);
}

// 2. Disc radius system: filled disc r 8.8-9.0; outline ring outer
// edge (r + stroke/2) the same, so outline<->fill never resizes.
for (const m of glyphSrc.matchAll(/\bC\(12,\s*12,\s*([\d.]+)\)/g)) {
  const r = Number(m[1]);
  if (r > 6 && (r < 8.8 || r > 9.0)) {
    errors.push(`src/IosGlyph.tsx: filled disc C(12, 12, ${r}) outside r 8.8-9.0 system (v54)`);
  }
}
for (const m of glyphSrc.matchAll(/\bring\(12,\s*12,\s*([\d.]+),\s*([\d.]+)\)/g)) {
  const r = Number(m[1]), outer = r + Number(m[2]) / 2;
  if (r > 6 && (outer < 8.8 || outer > 9.0)) {
    errors.push(`src/IosGlyph.tsx: outline ring(12, 12, ${r}, ${m[2]}) outer edge ${outer.toFixed(2)} outside 8.8-9.0 system (v54)`);
  }
}
const FILLED_DISCS = ['play.circle.fill', 'pause.circle.fill', 'arrow.right.circle.fill',
  'arrow.up.circle.fill', 'arrow.down.circle.fill', 'arrow.uturn.backward.circle.fill',
  'ellipsis.circle.fill', 'xmark.circle.fill', 'checkmark.circle.fill',
  'exclamationmark.circle.fill', 'info.circle.fill', 'questionmark.circle.fill',
  'person.crop.circle.fill'];
for (const name of FILLED_DISCS) {
  if (!/\bC\(12,\s*12,\s*[\d.]+\)/.test(entryText(name))) {
    errors.push(`src/IosGlyph.tsx: '${name}' must start from a centred filled disc C(12, 12, r) (v54)`);
  }
}
if (!/const clockFill = \[C\(12,\s*12,\s*(?:8\.[89]|9\.0)\)/.test(glyphSrc)) {
  errors.push('src/IosGlyph.tsx: clockFill must be a filled disc C(12, 12, 8.8-9.0) (v54)');
}

// 3. Slash halo / badge separation presence.
const SLASH_HALO = ['wifi.slash', 'eye.slash.fill', 'bell.slash.fill', 'location.slash.fill'];
for (const name of SLASH_HALO) {
  const t = entryText(name);
  // Halo = wide knockout stroke, or clipped knockout polygon(s)
  // (eye.slash.fill) — either must precede the slash stroke.
  const halo = t.match(/\bS\('[^']*',\s*(?:3\.[4-9]|[4-9](?:\.\d+)?),\s*0\)/)
    || t.match(/\bF\('[^']*',\s*0\)/);
  const slashAfter = halo && /\bS\('[^']*',\s*2\.\d/.test(t.slice(halo.index + halo[0].length));
  if (!halo || !slashAfter) {
    errors.push(`src/IosGlyph.tsx: '${name}' slash over a filled body needs a knockout halo (S(..., >=3.4, 0) or F(..., 0) polygon) before the slash stroke (v54)`);
  }
}
if (!/\.\.\.bellOutline/.test(entryText('bell.slash'))) {
  errors.push("src/IosGlyph.tsx: 'bell.slash' must slash the outline bell (bellOutline), not the filled bell (v54)");
}
const BADGES = ['bell.badge.fill', 'envelope.badge.fill', 'app.badge',
  'person.crop.circle.badge.plus', 'person.crop.circle.badge.clock'];
for (const name of BADGES) {
  const t = entryText(name);
  const ring = t.match(/\bC\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+),\s*0(?:\.0)?\)\s*,\s*C\(\s*\1,\s*\2,\s*([\d.]+)\)/);
  const knockoutRing = ring && Number(ring[3]) >= Number(ring[4]) + 0.5;
  // Clipped crescent: F('...A<r+0.9> ...', 0) immediately before badge.
  const crescent = t.match(/\bF\('[^']*A([\d.]+) \1[^']*',\s*0\)\s*,\s*C\(\s*[\d.]+,\s*[\d.]+,\s*([\d.]+)\)/);
  const knockoutCrescent = crescent && Number(crescent[1]) >= Number(crescent[2]) + 0.5;
  if (!knockoutRing && !knockoutCrescent && !/badge-gap/.test(t)) {
    errors.push(`src/IosGlyph.tsx: '${name}' badge needs separation: knockout ring/crescent before the badge disc, or a real gap marked /* badge-gap */ (v54)`);
  }
}
if (!/,\s*0(?:\.0)?\)/.test(entryText('lock.shield.fill'))) {
  errors.push("src/IosGlyph.tsx: 'lock.shield.fill' needs knockout lock detail, not a blank shield (v54)");
}

// 4. Weight plumbing: ui.tsx must pass weight through and IosGlyph
// must scale Android stroke widths by it (semibold = design size).
for (const file of [...walk(join(root, 'app')), ...walk(join(root, 'src'))]) {
  if (file.endsWith('src/IosGlyph.tsx')) continue;
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/<IosGlyph[^>]*>/g)) {
    if (!/\bweight=/.test(m[0])) {
      errors.push(`${file.slice(root.length + 1)}: direct <IosGlyph> must pass weight (Android weight parity, v54)`);
    }
  }
}
if (!/<IosGlyph[^>]*\bweight=\{weight\}/.test(uiSrc)) {
  errors.push('src/ui.tsx: Symbol must pass weight={weight} to IosGlyph; Android currently drops Icon weight (v54)');
}
if (!/\bweight\?\s*:/.test(glyphSrc) || !/\b(WEIGHT_SCALE|weightScale|STROKE_SCALE)\b/.test(glyphSrc)) {
  errors.push('src/IosGlyph.tsx: IosGlyph must accept a weight prop with a WEIGHT_SCALE table (regular/medium/semibold/bold) (v54)');
}
if (!/strokeWidth=\{[^}]*\*/.test(glyphSrc)) {
  errors.push('src/IosGlyph.tsx: strokeWidth must scale by weight, e.g. strokeWidth={g.stroke * weightScale} (v54)');
}

// 5. Rendered guards: transpile IosGlyph and inspect the exact path
// groups Android draws (merged d, strokeWidth, optical transform).
let renderedGlyphs = null;
try {
  const ts = (await import('typescript')).default;
  const js = ts.transpileModule(glyphSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const el = (type) => (props, ...children) => ({ type, props: props || {}, children: children.flat(9) });
  const React = { createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(9) }), memo: (fn) => fn, Fragment: 'Fragment' };
  const svgStub = { __esModule: true, default: el('Svg'), Path: el('Path'), G: el('G') };
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', js)(mod, mod.exports,
    (name) => name === 'react' ? React : name === 'react-native-svg' ? svgStub : null);
  const collect = (node, transform, out) => {
    if (!node || typeof node !== 'object') return out;
    const t = (node.props && node.props.transform) || transform;
    if (node.props && node.props.d) out.push({ ...node.props, transform: t || null });
    for (const c of node.children || []) collect(c, t, out);
    return out;
  };
  renderedGlyphs = (name, weight) =>
    collect(mod.exports.IosGlyph({ name, size: 24, color: '#000', weight }), null, []);
  var glyphNames = mod.exports.IOS_GLYPH_NAMES;
} catch (e) {
  errors.push(`check:icons: could not render IosGlyph for v54 guards (${e.message}); typescript devDependency required`);
}

if (renderedGlyphs) {
  // 5a. No relative moveto survives into a merged fill path.
  for (const name of glyphNames) {
    for (const p of renderedGlyphs(name)) {
      if (!p.stroke && /(^|Z)\s*m/.test(p.d)) {
        errors.push(`src/IosGlyph.tsx: '${name}' merged fill path contains a relative 'm' subpath (v54)`);
      }
    }
  }
  // 5b. Ink bounds inside the 24 box (0.6 tolerance for caps/AA).
  const pathBounds = (d) => {
    const toks = d.match(/[MLHVCSQTAZmlhvcsqtaz]|-?\d*\.?\d+(?:e-?\d+)?/g) || [];
    let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, pc = null, pq = null;
    const b = { minX: 1e9, minY: 1e9, maxX: -1e9, maxY: -1e9 };
    const pt = (px, py) => { b.minX = Math.min(b.minX, px); b.maxX = Math.max(b.maxX, px); b.minY = Math.min(b.minY, py); b.maxY = Math.max(b.maxY, py); };
    const num = () => parseFloat(toks[i++]);
    const cubic = (x1, y1, x2, y2, x3, y3) => {
      for (let k = 0; k <= 20; k++) { const t = k / 20, u = 1 - t;
        pt(u*u*u*x + 3*u*u*t*x1 + 3*u*t*t*x2 + t*t*t*x3, u*u*u*y + 3*u*u*t*y1 + 3*u*t*t*y2 + t*t*t*y3); }
      pc = [x2, y2]; x = x3; y = y3;
    };
    const quad = (x1, y1, x2, y2) => {
      for (let k = 0; k <= 20; k++) { const t = k / 20, u = 1 - t;
        pt(u*u*x + 2*u*t*x1 + t*t*x2, u*u*y + 2*u*t*y1 + t*t*y2); }
      pq = [x1, y1]; x = x2; y = y2;
    };
    const arc = (rx, ry, rot, laf, sf, x2, y2) => {
      rx = Math.abs(rx); ry = Math.abs(ry);
      if (!rx || !ry || (x === x2 && y === y2)) { pt(x2, y2); x = x2; y = y2; return; }
      const phi = rot * Math.PI / 180, cosP = Math.cos(phi), sinP = Math.sin(phi);
      const dx = (x - x2) / 2, dy = (y - y2) / 2;
      const x1p = cosP * dx + sinP * dy, y1p = -sinP * dx + cosP * dy;
      const lam = x1p*x1p/(rx*rx) + y1p*y1p/(ry*ry);
      if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
      const co = (laf !== sf ? 1 : -1) * Math.sqrt(Math.max(0,
        (rx*rx*ry*ry - rx*rx*y1p*y1p - ry*ry*x1p*x1p) / (rx*rx*y1p*y1p + ry*ry*x1p*x1p)));
      const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
      const cx = cosP * cxp - sinP * cyp + (x + x2) / 2, cy = sinP * cxp + cosP * cyp + (y + y2) / 2;
      const ang = (ux, uy, vx, vy) => { let a = Math.acos(Math.min(1, Math.max(-1,
        (ux*vx + uy*vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy))))); if (ux*vy - uy*vx < 0) a = -a; return a; };
      const th1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
      let dth = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
      if (!sf && dth > 0) dth -= 2 * Math.PI;
      if (sf && dth < 0) dth += 2 * Math.PI;
      for (let k = 0; k <= 24; k++) { const th = th1 + dth * k / 24;
        pt(cx + rx * Math.cos(th) * cosP - ry * Math.sin(th) * sinP,
           cy + rx * Math.cos(th) * sinP + ry * Math.sin(th) * cosP); }
      x = x2; y = y2;
    };
    while (i < toks.length) {
      if (/[MLHVCSQTAZmlhvcsqtaz]/.test(toks[i])) { cmd = toks[i++]; if (cmd === 'Z' || cmd === 'z') { x = sx; y = sy; pt(x, y); } continue; }
      const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
      const ax = (v) => rel ? x + v : v, ay = (v) => rel ? y + v : v;
      if (C === 'M') { x = ax(num()); y = ay(num()); sx = x; sy = y; pt(x, y); cmd = rel ? 'l' : 'L'; }
      else if (C === 'L') { x = ax(num()); y = ay(num()); pt(x, y); }
      else if (C === 'H') { x = ax(num()); pt(x, y); }
      else if (C === 'V') { y = ay(num()); pt(x, y); }
      else if (C === 'C') { const a = [num(), num(), num(), num(), num(), num()];
        cubic(rel ? x + a[0] : a[0], rel ? y + a[1] : a[1], rel ? x + a[2] : a[2], rel ? y + a[3] : a[3], rel ? x + a[4] : a[4], rel ? y + a[5] : a[5]); }
      else if (C === 'S') { const a = [num(), num(), num(), num()];
        const rx1 = pc ? 2 * x - pc[0] : x, ry1 = pc ? 2 * y - pc[1] : y;
        cubic(rx1, ry1, rel ? x + a[0] : a[0], rel ? y + a[1] : a[1], rel ? x + a[2] : a[2], rel ? y + a[3] : a[3]); }
      else if (C === 'Q') { const a = [num(), num(), num(), num()];
        quad(rel ? x + a[0] : a[0], rel ? y + a[1] : a[1], rel ? x + a[2] : a[2], rel ? y + a[3] : a[3]); }
      else if (C === 'T') { const a = [num(), num()];
        quad(pq ? 2 * x - pq[0] : x, pq ? 2 * y - pq[1] : y, rel ? x + a[0] : a[0], rel ? y + a[1] : a[1]); }
      else if (C === 'A') { const a = [num(), num(), num(), num(), num(), num(), num()];
        arc(a[0], a[1], a[2], a[3], a[4], rel ? x + a[5] : a[5], rel ? y + a[6] : a[6]); }
      else i++;
      if (C !== 'C' && C !== 'S') pc = null;
      if (C !== 'Q' && C !== 'T') pq = null;
    }
    return b;
  };
  for (const name of glyphNames) {
    const b = { minX: 1e9, minY: 1e9, maxX: -1e9, maxY: -1e9 };
    for (const p of renderedGlyphs(name)) {
      const pb = pathBounds(p.d), pad = p.stroke ? (p.strokeWidth || 0) / 2 : 0;
      const s = p.transform ? Number((p.transform.match(/scale\(([\d.]+)\)/) || [0, 1])[1]) : 1;
      const tr = p.transform && p.transform.match(/translate\(([\d.-]+)[ ,]+([\d.-]+)\)/);
      const tx = tr ? Number(tr[1]) : 12, ty = tr ? Number(tr[2]) : 12;
      b.minX = Math.min(b.minX, tx + (pb.minX - pad - 12) * s);
      b.maxX = Math.max(b.maxX, tx + (pb.maxX + pad - 12) * s);
      b.minY = Math.min(b.minY, ty + (pb.minY - pad - 12) * s);
      b.maxY = Math.max(b.maxY, ty + (pb.maxY + pad - 12) * s);
    }
    if (b.minX < -0.6 || b.minY < -0.6 || b.maxX > 24.6 || b.maxY > 24.6) {
      errors.push(`src/IosGlyph.tsx: '${name}' ink bounds x ${b.minX.toFixed(1)}..${b.maxX.toFixed(1)}, y ${b.minY.toFixed(1)}..${b.maxY.toFixed(1)} overflow the 24 box (v54)`);
    }
  }
  // 5c. Meaning-defining glyphs must not render identically.
  // (Outline=.fill aliases kept by design — house/book/text.bubble/
  // trash/book.closed/hands.sparkles/sun.horizon(.fill) — are NOT
  // listed; tiles force .fill via FILLED_ICON.)
  const MUST_DIFFER = [
    ['repeat', 'arrow.triangle.2.circlepath'],
    ['circle', 'circle.dashed'], ['circle', 'circle.dotted'], ['circle.dashed', 'circle.dotted'],
    ['location.fill', 'mappin.and.ellipse'],
    ['location.north.fill', 'location.north.line.fill'],
    ['sun.horizon', 'sunrise.fill'], ['sun.horizon.fill', 'sunrise.fill'],
    ['sun.horizon', 'sunset.fill'], ['sunrise.fill', 'sunset.fill'],
    ['text.book.closed.fill', 'book.closed.fill'],
    ['character.book.closed.fill', 'book.closed.fill'],
    ['text.book.closed.fill', 'character.book.closed.fill'],
    ['note.text', 'doc.text.fill'],
    ['speaker.wave.2', 'speaker.wave.2.fill'],
    ['bell', 'bell.fill'], ['photo', 'photo.fill'],
    ['lock.rotation', 'lock.fill'], ['lock.shield', 'lock.shield.fill'],
    ['eye', 'eye.fill'],
  ];
  const sig = (name) => JSON.stringify(renderedGlyphs(name)
    .map(p => [p.d, p.strokeWidth || 0, p.fillRule || '', p.opacity ?? 1, p.transform || '']));
  for (const [a, b] of MUST_DIFFER) {
    if (sig(a) === sig(b)) {
      errors.push(`src/IosGlyph.tsx: '${a}' and '${b}' render identically; they mean different things (v54)`);
    }
  }
  // 5d. Weight actually scales Android strokes; semibold = default.
  const strokeW = (weight) => {
    const p = renderedGlyphs('chevron.right', weight).find(q => q.stroke);
    return p ? p.strokeWidth : 0;
  };
  const [wReg, wMed, wSemi, wBold, wDef] =
    [strokeW('regular'), strokeW('medium'), strokeW('semibold'), strokeW('bold'), strokeW(undefined)];
  if (!(wReg > 0 && wReg < wMed && wMed < wSemi && wSemi < wBold)) {
    errors.push(`src/IosGlyph.tsx: Android stroke width must grow regular<medium<semibold<bold (got ${wReg}/${wMed}/${wSemi}/${wBold}) (v54)`);
  }
  if (Math.abs(wSemi - wDef) > 0.001) {
    errors.push(`src/IosGlyph.tsx: semibold must equal the design/default stroke width (got ${wSemi} vs ${wDef}) (v54)`);
  }
}

if (errors.length) {
  console.error('check:icons FAILED');
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}
console.log(`check:icons OK — ${map.size} icons, Android iOS-style glyphs cover all, no Material rendering, v54 disc/bounds/alias/slash/badge/weight guards pass`);
