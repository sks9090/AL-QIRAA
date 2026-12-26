// Security regression guard — invariants from the 100-agent security audit
// (227 findings, 2026-12-26). Fails if a fixed hole reopens.
import { readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const fails = [];
const must = (cond, msg) => { if (!cond) fails.push(msg); };
const grep = (pat, paths) => {
  try { return execSync(`grep -rnE ${JSON.stringify(pat)} ${paths} 2>/dev/null || true`, { encoding: 'utf8' }); }
  catch { return ''; }
};

// No service-role / secret key material in app code (the guard that rejects
// one in the anon slot is allowed to mention the prefix).
const secretHits = grep('sb_secret_[A-Za-z0-9]|service_role.{0,20}eyJ', 'app src')
  .split('\n').filter(Boolean);
must(secretHits.length === 0, `secret key material in app code: ${secretHits[0] ?? ''}`);
must(read('src/auth.tsx').includes("startsWith('sb_secret_')"),
  'auth.tsx must reject a secret key pasted into the public anon-key slot');

// Deep links: PKCE code only, never implicit tokens.
const auth = read('src/auth.tsx');
must(!/setSession\(\{\s*access_token/.test(auth),
  'auth.tsx must not setSession from implicit deep-link tokens');
must(auth.includes('exchangeCodeForSession'), 'auth.tsx must use PKCE code exchange');

// Session storage: keychain-only, this-device-only, no plaintext fallback write.
const ss = read('src/secureStorage.ts');
must(ss.includes('WHEN_UNLOCKED_THIS_DEVICE_ONLY'),
  'secureStorage must use WHEN_UNLOCKED_THIS_DEVICE_ONLY');
must(!/AsyncStorage\.setItem/.test(ss),
  'secureStorage must never write the session to plaintext AsyncStorage');

// Cross-account isolation + sync caps.
must(read('src/sync.ts').includes('lastSyncedAt:'), 'sync lastSyncedAt must be per-account');

// Backup import hardening.
const notes = read('src/notes.ts');
must(/5_000_000|5000000/.test(notes), 'notes import must cap input size before parse');

// Share-card renders canonical verse only.
const share = read('app/share-card.tsx');
must(!/params\.(arabic|translation|name)/.test(share),
  'share-card must not render deep-link-supplied verse text');

// Autoplay deep links gated by in-memory intent.
must(existsSync('src/autoplayIntent.ts'), 'autoplay intent gate must exist');

// Removed risky/unused dependencies stay removed.
const pkg = read('package.json');
must(!pkg.includes('@expo/ngrok'), '@expo/ngrok must stay out of dependencies');
must(!pkg.includes('expo-speech-recognition'), 'expo-speech-recognition must stay removed (Ask is text-only)');

// Config hardening.
const appJson = read('app.json');
must(appJson.includes('blockedPermissions'), 'app.json must block unused Android permissions');
must(appJson.includes('ACCESS_FINE_LOCATION'), 'fine location must stay blocked (coarse only)');
const gitignore = read('.gitignore');
must(gitignore.includes('.env.*') || gitignore.includes('.env*'),
  '.gitignore must ignore .env variants, not just exact .env');
must(existsSync('.easignore'), '.easignore must exist so EAS archives exclude secrets');
must(read('.npmrc').includes('ignore-scripts=true'), '.npmrc must set ignore-scripts=true');

// No cleartext HTTP endpoints in app code.
const httpHits = grep('http://', 'app src')
  .split('\n').filter((l) => l && !l.includes('www.w3.org') && !l.includes('localhost'));
must(httpHits.length === 0, `cleartext http:// in app code: ${httpHits[0] ?? ''}`);

if (fails.length) {
  console.error('check-security FAILED:\n- ' + fails.join('\n- '));
  process.exit(1);
}
console.log('check-security OK: PKCE-only auth links, keychain-only sessions, no secret keys, import/share/autoplay gates, hardened config');
