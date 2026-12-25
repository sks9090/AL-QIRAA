/**
 * Forgiving search — the difflib idea, on-device.
 *
 * People type surah and reciter names the way they hear them:
 * "kaf", "yasin", "baqarah", "mishari", "sudais". Exact substring
 * search fails all of those. This module folds transliteration
 * variants to one spelling, then scores by edit distance and a
 * difflib-style sequence ratio, so a typo still finds its surah —
 * and when nothing matches well, the best guess becomes a
 * "Did you mean …?" suggestion instead of a dead end.
 */

/** Fold a name/query to a comparable form. Applied to BOTH sides,
 *  so aggressive folding is safe: "Al-Kahf", "kahf" and "kaf" all
 *  land on "kaf"; "Yaseen"/"Yasin"/"Ya-Seen" land on "yasin". */
export function foldSearch(input: string): string {
  let s = input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // latin diacritics
    .toLowerCase()
    .replace(/['’`ʿʾ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ');
  // Transliteration digraphs people spell many ways.
  s = s
    .replace(/ph/g, 'f')
    .replace(/kh/g, 'h')
    .replace(/sh/g, 's')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/gh/g, 'g')
    .replace(/zh/g, 'z')
    .replace(/ch/g, 'c')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks');
  // Long vowels / diphthongs.
  s = s
    .replace(/aa+/g, 'a').replace(/ee+/g, 'i').replace(/ii+/g, 'i')
    .replace(/oo+/g, 'u').replace(/uu+/g, 'u')
    .replace(/ay/g, 'ai').replace(/ey/g, 'ai').replace(/iy/g, 'i')
    .replace(/aw/g, 'au').replace(/ow/g, 'au');
  const tokens = s.split(/\s+/).filter(Boolean).map(tok => {
    let t = tok;
    // The definite article, however glued on: al-/el-/ar-/as-/ash-…
    t = t.replace(/^(al|el|ar|as|at|an|ad|az|ash|adh|ath)(?=[a-z]{3,})/, '');
    if (t === 'ibn' || t === 'ben' || t === 'ebn') t = 'bin';
    if (/^abd/.test(t)) t = t.replace(/^abd[aeiou]?l?/, 'abd');
    if (t === 'abo' || t === 'abu' || t === 'abou') t = 'abu';
    t = t.replace(/([bcdfghjklmnpqrstvwxz])\1+/g, '$1'); // doubled letters
    t = t.replace(/h$/, ''); // trailing -h: baqarah/baqara, fatihah/fatiha
    t = t.replace(/y$/, 'i');
    return t;
  }).filter(t => t.length > 0 && t !== 'al' && t !== 'el' && t !== 'surah' && t !== 'sura');
  return tokens.join(' ');
}

const compact = (s: string) => s.replace(/\s/g, '');

/** Levenshtein distance, early-exit past `cap`. */
export function editDistance(a: string, b: string, cap = 4): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** difflib SequenceMatcher.ratio() flavour: 2·M / (|a|+|b|) where M
 *  is the longest-common-subsequence length. Rewards same letters
 *  in the same order even with letters dropped or swapped. */
function sequenceRatio(a: string, b: string): number {
  if (!a.length || !b.length) return 0;
  let prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1]
        ? prev[j - 1] + 1
        : Math.max(prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return (2 * prev[b.length]) / (a.length + b.length);
}

const isSubsequence = (needle: string, hay: string) => {
  let i = 0;
  for (const ch of hay) if (ch === needle[i]) i++;
  return i >= needle.length;
};

/** 0..1 similarity between a typed query and one candidate name. */
export function fuzzyScore(query: string, candidate: string): number {
  const q = compact(foldSearch(query));
  const c = compact(foldSearch(candidate));
  if (!q || !c) return 0;
  if (q === c) return 1;
  let best = 0;
  if (c.startsWith(q)) best = Math.max(best, 0.94);
  else if (c.includes(q)) best = Math.max(best, 0.88);
  else if (q.includes(c) && c.length >= 3) best = Math.max(best, 0.8);
  // Per-token: "rahman" should hit "Ar-Rahman", "dosari" hit
  // "Yasser Ad-Dosari" even though the full strings differ a lot.
  for (const tok of foldSearch(candidate).split(' ')) {
    if (tok.length < 3) continue;
    if (tok === q) best = Math.max(best, 0.97);
    else if (tok.startsWith(q)) best = Math.max(best, 0.9);
    else if (tok.includes(q)) best = Math.max(best, 0.84);
    else {
      const d = editDistance(q, tok, 3);
      if (d <= 3) best = Math.max(best, 1 - d / Math.max(q.length, tok.length));
    }
  }
  const d = editDistance(q, c, 4);
  if (d <= 4) best = Math.max(best, 1 - d / Math.max(q.length, c.length));
  best = Math.max(best, sequenceRatio(q, c) * 0.92);
  if (q.length >= 3 && isSubsequence(q, c)) best = Math.max(best, 0.72);
  // Consonant skeleton: vowels are where transliteration varies most.
  const skel = (x: string) => x.replace(/[aeiou]/g, '');
  const qs = skel(q); const cs = skel(c);
  if (qs.length >= 3 && cs.length >= 3) {
    if (qs === cs) best = Math.max(best, 0.9);
    else if (cs.startsWith(qs)) best = Math.max(best, 0.82);
  }
  return best;
}

export interface FuzzyHit<T> { item: T; score: number; exact: boolean }

/** Rank items by forgiving match. Exact/substring hits keep their
 *  natural order first; fuzzy hits follow, best first. Items below
 *  the confidence floor are dropped (short queries need more). */
export function fuzzyRank<T>(
  query: string,
  items: readonly T[],
  namesOf: (item: T) => readonly string[],
): FuzzyHit<T>[] {
  const q = query.trim();
  if (!q) return items.map(item => ({ item, score: 1, exact: true }));
  const floor = compact(foldSearch(q)).length <= 3 ? 0.66 : 0.55;
  const hits: (FuzzyHit<T> & { i: number })[] = [];
  items.forEach((item, i) => {
    let score = 0;
    for (const name of namesOf(item)) {
      if (name) score = Math.max(score, fuzzyScore(q, name));
    }
    if (score >= floor) hits.push({ item, score, exact: score >= 0.88, i });
  });
  hits.sort((a, b) =>
    Number(b.exact) - Number(a.exact)
    || (b.exact ? a.i - b.i : b.score - a.score || a.i - b.i));
  return hits.map(({ item, score, exact }) => ({ item, score, exact }));
}

/** Best single guess for "Did you mean …?" — only when confident
 *  and not already an exact match. */
export function didYouMean<T>(
  query: string,
  items: readonly T[],
  namesOf: (item: T) => readonly string[],
): T | null {
  const [top] = fuzzyRank(query, items, namesOf);
  return top && !top.exact && top.score >= 0.62 ? top.item : null;
}

/** Extra names people actually type for well-known surahs. */
export const SURAH_ALIASES: Record<number, string[]> = {
  1: ['fatiha', 'opening', 'umm al kitab'],
  2: ['baqarah', 'cow'],
  3: ['imran', 'family of imran'],
  4: ['nisa', 'women'],
  5: ['maidah', 'table'],
  6: ['anam', 'cattle'],
  7: ['araf', 'heights'],
  9: ['tawbah', 'repentance', 'baraa'],
  12: ['joseph'],
  17: ['isra', 'bani israil', 'night journey'],
  18: ['kahf', 'cave'],
  19: ['maryam', 'mary'],
  20: ['taha'],
  21: ['anbiya', 'prophets'],
  24: ['nur', 'light'],
  27: ['naml', 'ants'],
  32: ['sajdah', 'prostration'],
  36: ['yasin', 'ya seen', 'heart of the quran'],
  40: ['ghafir', 'mumin', 'forgiver'],
  41: ['fussilat', 'ha mim'],
  47: ['muhammad'],
  48: ['fath', 'victory'],
  50: ['qaf'],
  53: ['najm', 'star'],
  54: ['qamar', 'moon'],
  55: ['rahman', 'most merciful'],
  56: ['waqiah', 'waqia', 'event'],
  59: ['hashr', 'exile'],
  62: ['jumuah', 'jummah', 'friday'],
  67: ['mulk', 'dominion', 'kingdom'],
  68: ['qalam', 'pen'],
  71: ['nuh', 'noah'],
  73: ['muzzammil'],
  74: ['muddaththir'],
  76: ['insan', 'dahr', 'man'],
  78: ['naba', 'tidings'],
  79: ['naziat'],
  80: ['abasa'],
  81: ['takwir'],
  82: ['infitar'],
  83: ['mutaffifin'],
  84: ['inshiqaq'],
  85: ['buruj'],
  86: ['tariq'],
  87: ['ala', 'most high'],
  88: ['ghashiyah'],
  89: ['fajr', 'dawn'],
  90: ['balad', 'city'],
  91: ['shams', 'sun'],
  92: ['layl', 'night'],
  93: ['duha', 'morning'],
  94: ['sharh', 'inshirah', 'relief'],
  95: ['tin', 'fig'],
  96: ['alaq', 'clot', 'iqra'],
  97: ['qadr', 'decree', 'laylatul qadr'],
  98: ['bayyinah', 'evidence'],
  99: ['zalzalah', 'earthquake'],
  100: ['adiyat'],
  101: ['qariah'],
  102: ['takathur'],
  103: ['asr', 'time'],
  104: ['humazah'],
  105: ['fil', 'elephant'],
  106: ['quraysh', 'quraish'],
  107: ['maun'],
  108: ['kawthar', 'kauthar', 'abundance'],
  109: ['kafirun', 'disbelievers'],
  110: ['nasr', 'help', 'victory'],
  111: ['masad', 'lahab', 'palm fibre'],
  112: ['ikhlas', 'sincerity', 'qul huwallah'],
  113: ['falaq', 'daybreak'],
  114: ['nas', 'mankind', 'people'],
};

/** Does a block of text contain the query, allowing typos in each
 *  word? "intentons" still finds the hadith about intentions. */
export function fuzzyTextMatch(query: string, text: string): boolean {
  const qTokens = foldSearch(query).split(' ').filter(t => t.length >= 3);
  if (!qTokens.length) return false;
  const words = [...new Set(foldSearch(text).split(' ').filter(w => w.length >= 3))];
  return qTokens.every(qt =>
    words.some(w => w.includes(qt) || fuzzyScore(qt, w) >= 0.78));
}
