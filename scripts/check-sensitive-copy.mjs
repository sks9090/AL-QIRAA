/* Zakaria: users must never see sensitive/internal details — how the
 * app is made, stack, providers, build channels. Scan rendered copy
 * (app screens + translation keys/values) for internal terms.
 * Allowlisted: licence-required credits (Wikimedia Commons, SIL),
 * sign-in brands, store names in share copy, privacy disclosures
 * (IP address / trusted providers). Comments/code are not scanned:
 * only quoted strings in app/ and dictionary entries. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const BANNED = [
  /\bExpo Go\b/i, /\bSupabase\b/i, /\bFirebase\b/i, /\bReact Native\b/i,
  /\bMMKV\b/, /\bAsyncStorage\b/, /\bkeychain\b/i, /\bkeystore\b/i,
  /\bbackend\b/i, /\bstore (version|build)\b/i, /\bdeclination\b/i,
  /\bsensor fallback\b/i, /\bdisplay thread\b/i, /\bgraphics thread\b/i,
  /\bEurope\/Dublin\b/, /\bservice[_ ]role\b/i, /\banon key\b/i,
];
const ALLOW = [/Wikimedia Commons/, /SIL Open Font/, /Continue with (Google|Apple|Facebook)/];

let failures = 0;
function scan(file, text) {
  text.split('\n').forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('import ')) return;
    const quoted = [...line.matchAll(/'([^']*)'|"([^"]*)"|`([^`]*)`/g)].map(m => m[1] ?? m[2] ?? m[3]).join(' ');
    if (!quoted) return;
    for (const re of BANNED) {
      if (re.test(quoted) && !ALLOW.some(a => a.test(quoted))) {
        console.error(`check-sensitive-copy: ${file}:${i + 1}: ${re} in: ${trimmed.slice(0, 140)}`);
        failures++;
      }
    }
  });
}
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(tsx|ts)$/.test(name)) scan(path, readFileSync(path, 'utf8'));
  }
}
walk('app');
walk('src/i18nDict');
if (failures) { console.error(`check-sensitive-copy FAILED: ${failures} internal term(s) in user-facing copy`); process.exit(1); }
console.log('check-sensitive-copy OK: no internal/provider/stack terms in user-facing copy');
