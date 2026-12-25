#!/usr/bin/env node
/**
 * Route sanity check — run with `npm run check:routes`.
 *
 * Why this exists: ALQIRAA once rendered <NativeTabs> as the ROOT
 * layout with profile/surah/downloads/etc. as sibling routes. In
 * expo-router, focusing a route that has no visible tab trigger
 * replace-redirects to the initial tab, so tapping Profile silently
 * teleported to Home (and every other pushed screen was equally
 * unreachable). Nothing in TypeScript catches that; this script does.
 *
 * Checks:
 *  1. Every router.push/replace/navigate target in app/ and src/
 *     resolves to a real route file.
 *  2. Structure: the root layout is a Stack, the tab screens live in
 *     app/(tabs)/ with a NativeTabs layout, every (tabs) screen has a
 *     visible trigger, every trigger has a screen file, and no pushed
 *     (non-tab) route sits inside the tab navigator.
 *  3. Every <Stack.Screen name="..."> in the root layout exists, and
 *     every pushed route is declared there.
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appDir = join(root, 'app');
const errors = [];
const fail = (msg) => errors.push(msg);

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const appFiles = walk(appDir).filter((f) => /\.(tsx?|jsx?)$/.test(f));
const rel = (f) => relative(appDir, f).split('\\').join('/');

/** Route pattern for a file, e.g. app/(tabs)/index.tsx -> [],
 *  app/hadith/[collection].tsx -> ['hadith', '[collection]']. */
function patternOf(file) {
  const parts = rel(file).replace(/\.(tsx?|jsx?)$/, '').split('/');
  const segs = parts.filter((s) => !/^\(.+\)$/.test(s)); // strip groups
  if (segs[segs.length - 1] === 'index') segs.pop();
  return segs;
}

const routeFiles = appFiles.filter((f) => !/(^|\/)_layout\./.test(rel(f)) && !/(^|\/)\+/.test(rel(f)));
const patterns = routeFiles.map((f) => ({ file: rel(f), segs: patternOf(f) }));

function matches(targetSegs, patternSegs) {
  if (targetSegs.length !== patternSegs.length) {
    // Catch-all [...rest] swallows the remainder.
    const i = patternSegs.findIndex((s) => /^\[\.\.\./.test(s));
    return i >= 0 && targetSegs.length >= i;
  }
  return patternSegs.every(
    (s, i) => s === targetSegs[i] || (/^\[.+\]$/.test(s) && targetSegs[i].length > 0),
  );
}

/* ---- 1. Navigation targets exist ---------------------------------- */

const srcFiles = [...appFiles, ...walk(join(root, 'src')).filter((f) => /\.(tsx?|jsx?)$/.test(f))];
const navRe = /router\.(?:push|replace|navigate)\(\s*(['"`])((?:(?!\1)[^\\]|\\.)*?)\1/g;
let navCount = 0;

for (const file of srcFiles) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(navRe)) {
    const raw = m[2];
    if (!raw.startsWith('/')) continue; // relative/object hrefs: none today
    navCount++;
    // Strip query/hash; template interpolations become a placeholder segment.
    const path = raw.split(/[?#]/)[0].replace(/\$\{[^}]*\}/g, '__param__');
    const segs = path.split('/').filter(Boolean);
    if (!patterns.some((p) => matches(segs, p.segs))) {
      fail(`${relative(root, file)}: router target "${raw}" matches no route file`);
    }
  }
}

/* ---- 2. Navigator structure --------------------------------------- */

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const rootLayout = stripComments(readFileSync(join(appDir, '_layout.tsx'), 'utf8'));
if (/<NativeTabs[\s>]|from\s+['"]expo-router\/native-tabs['"]/.test(rootLayout)) {
  fail('app/_layout.tsx renders NativeTabs at the root: pushed routes would ' +
    'be swallowed by the tab navigator and redirect to the initial tab. ' +
    'Root must be a Stack with the tabs in app/(tabs)/.');
}
if (!/<Stack[\s>]/.test(rootLayout)) fail('app/_layout.tsx does not render a <Stack>');

const tabsDir = join(appDir, '(tabs)');
if (!existsSync(join(tabsDir, '_layout.tsx'))) {
  fail('app/(tabs)/_layout.tsx is missing (tab screens must live in the (tabs) group)');
} else {
  const tabsLayout = stripComments(readFileSync(join(tabsDir, '_layout.tsx'), 'utf8'));
  if (!/NativeTabs/.test(tabsLayout)) fail('app/(tabs)/_layout.tsx does not render NativeTabs');

  const triggers = [...tabsLayout.matchAll(/<NativeTabs\.Trigger\s+name="([^"]+)"([^>]*)>/g)]
    .map((m) => ({ name: m[1], hidden: /\bhidden\b/.test(m[2]) }));
  const tabScreens = readdirSync(tabsDir)
    .filter((f) => /\.(tsx?|jsx?)$/.test(f) && !f.startsWith('_layout'))
    .map((f) => f.replace(/\.(tsx?|jsx?)$/, ''));

  for (const screen of tabScreens) {
    const t = triggers.find((x) => x.name === screen);
    if (!t) fail(`app/(tabs)/${screen}.tsx has no <NativeTabs.Trigger> — focusing it would redirect to the initial tab`);
    else if (t.hidden) fail(`tab "${screen}" is hidden — hidden tabs cannot be navigated to at all`);
  }
  for (const t of triggers) {
    if (!tabScreens.includes(t.name)) fail(`<NativeTabs.Trigger name="${t.name}"> has no screen file in app/(tabs)/`);
  }
}

/* ---- 3. Root Stack declarations ----------------------------------- */

const declared = [...rootLayout.matchAll(/<Stack\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]);
const stackRouteNames = new Set();
for (const f of routeFiles) {
  const r = rel(f);
  if (r.startsWith('(tabs)/')) continue;
  stackRouteNames.add(r.replace(/\.(tsx?|jsx?)$/, ''));
}
if (existsSync(tabsDir) && statSync(tabsDir).isDirectory()) stackRouteNames.add('(tabs)');

for (const name of declared) {
  if (!stackRouteNames.has(name)) fail(`<Stack.Screen name="${name}"> in app/_layout.tsx matches no route`);
}
for (const name of stackRouteNames) {
  if (!declared.includes(name)) {
    fail(`route "${name}" is not declared as a <Stack.Screen> in app/_layout.tsx`);
  }
}

/* ---- 4. Relative imports resolve (catches stale paths after moves) - */

const importRe = /(?:from\s+|require\(|import\()\s*(['"])(\.[^'"]+)\1/g;
for (const file of srcFiles) {
  const text = stripComments(readFileSync(file, 'utf8'));
  for (const m of text.matchAll(importRe)) {
    const spec = m[2];
    const base = join(dirname(file), spec);
    const candidates = [base, `${base}.tsx`, `${base}.ts`, `${base}.jsx`, `${base}.js`,
      `${base}.json`, join(base, 'index.tsx'), join(base, 'index.ts')];
    if (!candidates.some((c) => existsSync(c) && statSync(c).isFile())) {
      fail(`${relative(root, file)}: import "${spec}" does not resolve to a file`);
    }
  }
}

/* ---- Report -------------------------------------------------------- */

console.log(`routes: ${patterns.map((p) => '/' + p.segs.join('/')).sort().join('  ')}`);
console.log(`navigation targets checked: ${navCount}`);
if (errors.length) {
  console.error(`\n✗ ${errors.length} route problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('✓ all routes reachable and declared');
