/**
 * Email typo guard for sign-in. The number one "the code never
 * arrived" cause is a mistyped domain (gmial.com, hotmial.co.uk,
 * yahooo.com). We never silently change what the user typed —
 * we offer the likely correction as a one-tap fix. Pure and
 * unit-tested (scripts/check-v33.mjs).
 */
const KNOWN_DOMAINS = [
  'gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.co.uk',
  'outlook.com', 'outlook.co.uk', 'live.com', 'live.co.uk',
  'yahoo.com', 'yahoo.co.uk', 'icloud.com', 'me.com', 'mac.com',
  'proton.me', 'protonmail.com', 'aol.com', 'msn.com', 'gmx.com',
  'yandex.com', 'mail.com', 'zoho.com', 'fastmail.com',
];

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

/** Returns the suggested corrected address, or null when the
 *  address already looks right (known domain, or a domain far
 *  from every known one — a work/school address we must not
 *  "correct"). */
export function suggestEmailFix(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (!domain.includes('.') || KNOWN_DOMAINS.includes(domain)) return null;
  let best: string | null = null;
  let bestDist = Infinity;
  for (const known of KNOWN_DOMAINS) {
    const d = editDistance(domain, known);
    if (d < bestDist) { bestDist = d; best = known; }
  }
  // One typo in a short domain, two in a long one. Anything
  // further away is probably a real, different domain.
  const allowed = domain.length >= 10 ? 2 : 1;
  if (!best || bestDist > allowed) return null;
  return `${local}@${best}`;
}
