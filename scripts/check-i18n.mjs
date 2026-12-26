#!/usr/bin/env node
/* v37 guard: full app language cannot regress.
 * - every dictionary batch has identical keys in all 8 languages (incl. Somali)
 * - total coverage stays large (UI + methods + legal + errors)
 * - no screen imports raw Text/TextInput/Alert from react-native
 *   (they must go through the translating wrappers)
 * - RTL arming + notification language signature stay wired */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
let failures = 0;
const fail = (msg) => { console.error('check-i18n FAIL:', msg); failures++; };

const LANGS = ['ar', 'ur', 'fr', 'es', 'tr', 'id', 'ms', 'so'];
const merged = Object.fromEntries(LANGS.map(l => [l, {}]));
for (const file of readdirSync(join(root, 'src/i18nDict'))) {
  if (!/^[a-m]\.ts$/.test(file)) continue;
  const src = readFileSync(join(root, 'src/i18nDict', file), 'utf8');
  const json = src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1);
  let batch;
  try { batch = JSON.parse(json); } catch { fail(`${file} is not parseable dictionary JSON`); continue; }
  const keySets = LANGS.map(l => new Set(Object.keys(batch[l] ?? {})));
  for (let i = 1; i < LANGS.length; i++) {
    const missing = [...keySets[0]].filter(k => !keySets[i].has(k));
    const extra = [...keySets[i]].filter(k => !keySets[0].has(k));
    if (missing.length || extra.length) {
      fail(`${file}: ${LANGS[i]} keys differ from ar (missing ${missing.slice(0, 3)}, extra ${extra.slice(0, 3)})`);
    }
  }
  for (const l of LANGS) Object.assign(merged[l], batch[l] ?? {});
}
const total = Object.keys(merged.ar).length;
if (total < 900) fail(`dictionary coverage too small: ${total} keys (expected >= 900)`);
for (const probe of ['Privacy Policy', 'Calculation method', 'App language']) {
  for (const l of LANGS) {
    if (!merged[l][probe]) fail(`missing ${l} translation for "${probe}"`);
  }
}

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
for (const file of [...walk(join(root, 'app')), ...walk(join(root, 'src'))]) {
  if (!file.endsWith('.tsx') || file.endsWith('src/TText.tsx')) continue;
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'react-native'/g)) {
    const names = m[1].split(',').map(n => n.trim().replace(/^type\s+/, '').split(' as ')[0]);
    for (const bad of ['Text', 'TextInput', 'Alert']) {
      if (names.includes(bad)) fail(`${file.slice(root.length)} imports raw ${bad} from react-native`);
    }
  }
}

const store = readFileSync(join(root, 'src/store.tsx'), 'utf8');
if (!store.includes('I18nManager.forceRTL')) fail('RTL arming missing from store');
const notif = readFileSync(join(root, 'src/notifications.ts'), 'utf8');
if (!notif.includes('uiLanguage: settings.uiLanguage')) fail('notification signature missing uiLanguage');
if (!notif.includes('translate(settings.uiLanguage')) fail('notification wording not translated');

if (failures) { console.error(`check-i18n: ${failures} failure(s)`); process.exit(1); }
console.log(`check-i18n OK: ${total} strings x ${LANGS.length} languages, wrappers + RTL + notifications wired`);
