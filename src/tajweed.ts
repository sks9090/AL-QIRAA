/**
 * Tajweed colouring for Uthmani text — rule-based, on-device, free.
 *
 * This is an APPROXIMATION derived from the written script alone
 * (letters + vowel marks), in the spirit of printed colour-coded
 * mushafs. It is a reading aid, not a substitute for a teacher:
 *
 *  - Rules that depend on where you stop (waqf) are only marked at
 *    the very end of the text passed in (e.g. final qalqalah).
 *  - Silent/written-but-unpronounced letters (e.g. the alif in
 *    قالوا, lam shamsiyyah assimilation) are not recoloured.
 *  - Madd lengths (2/4/6 counts) are not distinguished — every
 *    elongation letter gets the one madd colour.
 *  - Izhar (clear noon before throat letters) is left uncoloured,
 *    as in most printed tajweed mushafs.
 *
 * Pure functions, no imports: unit-testable in plain Node.
 * `tajweedSegments(text)` returns runs of text with the rule that
 * applies to them (or null); concatenating the runs always
 * reproduces the input exactly.
 */

export type TajweedRule =
  | 'ghunnah'   // نّ / مّ — nasalisation held ~2 counts
  | 'qalqalah'  // ق ط ب ج د with sukun — echoing bounce
  | 'madd'      // elongation letters ا و ي (and آ, dagger alif)
  | 'ikhfa'     // noon sakinah/tanwin (or meem sakinah) hidden before …
  | 'idgham'    // noon sakinah/tanwin merged into the next letter
  | 'iqlab';    // noon sakinah/tanwin turned into a meem before ب

export type TajweedSegment = { text: string; rule: TajweedRule | null };

export const TAJWEED_LEGEND: {
  rule: TajweedRule; label: string; hint: string;
  light: string; dark: string;
}[] = [
  { rule: 'ghunnah', label: 'Ghunnah', hint: 'نّ مّ — hold the nasal sound', light: '#1B8A4B', dark: '#3DD68C' },
  { rule: 'qalqalah', label: 'Qalqalah', hint: 'ق ط ب ج د sakinah — light echo', light: '#C93A2E', dark: '#FF7A6B' },
  { rule: 'madd', label: 'Madd', hint: 'ا و ي — stretch the vowel', light: '#2456C8', dark: '#7AA5FF' },
  { rule: 'ikhfa', label: 'Ikhfa', hint: 'noon/tanwin hidden, with ghunnah', light: '#7C3AED', dark: '#B79CFF' },
  { rule: 'idgham', label: 'Idgham', hint: 'noon/tanwin merged into next letter', light: '#C2187A', dark: '#FF7AB6' },
  { rule: 'iqlab', label: 'Iqlab', hint: 'noon/tanwin becomes meem before ب', light: '#B45309', dark: '#F2B25C' },
];

export function tajweedColor(rule: TajweedRule, theme: 'light' | 'dark'): string {
  const entry = TAJWEED_LEGEND.find(l => l.rule === rule);
  return entry ? entry[theme] : '#888888';
}

/* ------------------------------------------------------------------ */
/* Script facts (code points, Uthmani encoding as served to the app)  */
/* ------------------------------------------------------------------ */

const FATHA = '\u064E', DAMMA = '\u064F', KASRA = '\u0650';
const FATHATAN = '\u064B', DAMMATAN = '\u064C', KASRATAN = '\u064D';
const SHADDA = '\u0651', SUKUN = '\u0652';
const MADDAH = '\u0653';            // ٓ over a letter = madd
const DAGGER_ALIF = '\u0670';       // ٰ superscript alif = madd
const SMALL_MEEM = ['\u06E2', '\u06ED']; // ۢ ۭ iqlab marker in Uthmani script
const SUKUN_LIKE = [SUKUN, '\u06DF', '\u06E0']; // ْ ۟ ۠ (Uthmani sukun variants)
const VOWELS = [FATHA, DAMMA, KASRA, FATHATAN, DAMMATAN, KASRATAN];
const TANWIN = [FATHATAN, DAMMATAN, KASRATAN];

const QALQALAH = new Set(['ق', 'ط', 'ب', 'ج', 'د']);
const IKHFA_AFTER = new Set(['ت', 'ث', 'ج', 'د', 'ذ', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ف', 'ق', 'ك']);
const IDGHAM_AFTER = new Set(['ي', 'ر', 'م', 'ل', 'و', 'ن']);
// إظهار throat letters (ء ه ع ح غ خ) deliberately uncoloured.

/** Combining marks that belong to the preceding base letter. */
const isMark = (ch: string): boolean => {
  const c = ch.codePointAt(0) ?? 0;
  return (c >= 0x064b && c <= 0x065f)   // tanwin, vowels, shadda, sukun…
    || c === 0x0670                     // dagger alif
    || (c >= 0x06d6 && c <= 0x06ed)     // Uthmani small signs
    || c === 0x0640;                    // tatweel
};

type Cluster = { text: string; base: string; marks: string[] };

/** Split into base-letter + marks clusters; spaces/punct are their
 *  own clusters with base = the character itself. */
function clustersOf(text: string): Cluster[] {
  const out: Cluster[] = [];
  for (const ch of text) {
    if (isMark(ch) && out.length > 0) {
      const last = out[out.length - 1];
      last.text += ch;
      last.marks.push(ch);
    } else {
      out.push({ text: ch, base: ch, marks: [] });
    }
  }
  return out;
}

const isArabicLetter = (base: string): boolean => {
  const c = base.codePointAt(0) ?? 0;
  return (c >= 0x0621 && c <= 0x064a) || c === 0x0671 || (c >= 0x066e && c <= 0x06d3);
};

/** Hamza carriers etc. count as their throat/hamza identity for the
 *  noon rules; wasla alif ٱ is skipped when looking for the next
 *  pronounced letter (it is not pronounced mid-phrase). */
const NOON_RULE_IDENTITY: Record<string, string> = {
  'أ': 'ء', 'إ': 'ء', 'ؤ': 'ء', 'ئ': 'ء', 'آ': 'ء', 'ة': 'ت', 'ى': 'ي',
};

function nextLetter(clusters: Cluster[], from: number): Cluster | null {
  for (let i = from + 1; i < clusters.length; i++) {
    const c = clusters[i];
    if (!isArabicLetter(c.base)) continue;      // spaces, ۛ ۝, digits…
    if (c.base === 'ٱ') continue;               // wasla: silent here
    return c;
  }
  return null;
}

/**
 * Colour one stretch of Uthmani text (typically one ayah).
 * Precedence when several rules could apply to a cluster:
 * iqlab marker > ghunnah > qalqalah > noon/meem-sakinah rules > madd.
 */
export function tajweedSegments(text: string): TajweedSegment[] {
  if (!text) return [];
  const clusters = clustersOf(text);
  const rules: (TajweedRule | null)[] = clusters.map(() => null);

  // Index of the last pronounced letter (for final-qalqalah-at-pause).
  let lastLetter = -1;
  clusters.forEach((c, i) => { if (isArabicLetter(c.base)) lastLetter = i; });

  clusters.forEach((c, i) => {
    if (!isArabicLetter(c.base)) return;
    const has = (m: string) => c.marks.includes(m);
    const hasVowel = VOWELS.some(has);
    const hasSukun = SUKUN_LIKE.some(has);
    const next = nextLetter(clusters, i);
    const nextId = next ? (NOON_RULE_IDENTITY[next.base] ?? next.base) : null;

    // Iqlab is written explicitly in Uthmani script with a small meem.
    if (SMALL_MEEM.some(has)) { rules[i] = 'iqlab'; return; }

    // Ghunnah: noon/meem with shadda.
    if ((c.base === 'ن' || c.base === 'م') && has(SHADDA)) {
      rules[i] = 'ghunnah'; return;
    }

    // Qalqalah: sakinah ق ط ب ج د, or one of them at the pause
    // (end of the text) whatever its written vowel/tanwin.
    if (QALQALAH.has(c.base) && (hasSukun || i === lastLetter)) {
      rules[i] = 'qalqalah'; return;
    }

    // Noon sakinah / tanwin before the next pronounced letter.
    // In Uthmani script a sakinah noon often carries no sukun mark
    // at all before ikhfa/idgham letters, so "no vowel, no shadda"
    // is the sakinah test.
    const noonSakinah = c.base === 'ن' && !hasVowel && !has(SHADDA);
    const tanwin = TANWIN.some(has);
    if ((noonSakinah || tanwin) && nextId) {
      if (nextId === 'ب') { rules[i] = 'iqlab'; return; }
      if (IKHFA_AFTER.has(nextId)) { rules[i] = 'ikhfa'; return; }
      if (IDGHAM_AFTER.has(nextId)) { rules[i] = 'idgham'; return; }
      // Throat letters: izhar — left plain on purpose.
    }

    // Meem sakinah: hidden before ب (ikhfa shafawi), merged before م
    // (idgham shafawi). Same colours as their noon counterparts.
    if (c.base === 'م' && !hasVowel && !has(SHADDA) && nextId) {
      if (nextId === 'ب') { rules[i] = 'ikhfa'; return; }
      if (nextId === 'م') { rules[i] = 'idgham'; return; }
    }

    // Madd: آ, a letter carrying maddah/dagger alif, or a bare
    // ا و ي ى following its matching vowel.
    if (c.base === 'آ' || has(MADDAH) || has(DAGGER_ALIF)) {
      rules[i] = 'madd'; return;
    }
    if (!hasVowel && !has(SHADDA)) {
      // Previous pronounced cluster (skipping spaces) decides.
      let prev: Cluster | null = null;
      for (let j = i - 1; j >= 0; j--) {
        if (isArabicLetter(clusters[j].base)) { prev = clusters[j]; break; }
        if (clusters[j].base !== ' ') break;
      }
      const prevHas = (m: string) => !!prev && prev.marks.includes(m);
      if ((c.base === 'ا' || c.base === 'ى') && prevHas(FATHA)) rules[i] = 'madd';
      else if (c.base === 'و' && prevHas(DAMMA)) rules[i] = 'madd';
      else if (c.base === 'ي' && prevHas(KASRA)) rules[i] = 'madd';
    }
  });

  // Merge neighbouring clusters with the same rule into runs.
  const out: TajweedSegment[] = [];
  clusters.forEach((c, i) => {
    const last = out[out.length - 1];
    if (last && last.rule === rules[i]) last.text += c.text;
    else out.push({ text: c.text, rule: rules[i] });
  });
  return out;
}

/** Rules actually present in a text — for showing only the relevant
 *  part of the legend. */
export function tajweedRulesIn(text: string): TajweedRule[] {
  const seen = new Set<TajweedRule>();
  for (const seg of tajweedSegments(text)) if (seg.rule) seen.add(seg.rule);
  return TAJWEED_LEGEND.map(l => l.rule).filter(r => seen.has(r));
}
