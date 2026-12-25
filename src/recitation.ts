/**
 * Recitation practice — honest capability boundary + pure helpers.
 *
 * Checked 2026-12-25: `expo-speech-recognition` 58.2.0 exists, is
 * free (MIT) and tracks Expo SDK 58, wrapping the phone's built-in
 * recogniser (iOS Speech / Android SpeechRecognizer). BUT it is a
 * native module with a config plugin: it needs a development build
 * and does NOT run in Expo Go, which is how ALQIRAA is currently
 * used/tested. Installing it now would add a native dependency the
 * current build cannot load, so it is deliberately NOT installed.
 *
 * Until a development/store build exists, practice mode is honest
 * self-checking, labelled as such in the UI:
 *   listen to the reciter -> record yourself (expo-audio) ->
 *   play both back side by side -> mark each word yourself.
 * No automatic scoring is claimed anywhere.
 *
 * `compareRecitation` below is the word-matching core a future
 * on-device recogniser would feed (transcript in, per-word verdicts
 * out). It is pure and unit-testable, and is NOT wired to any fake
 * transcript today.
 */

export const SPEECH_RECOGNITION = {
  /** Automatic checking is not available in the current build. */
  available: false,
  /** Why, in one line, for docs/support — not shown verbatim in UI. */
  reason:
    'expo-speech-recognition@58.2.0 (free, SDK 58) needs a development ' +
    'build; it cannot run in Expo Go. Revisit when store builds start.',
} as const;

/* ------------------------------------------------------------------ */
/* Word handling                                                       */
/* ------------------------------------------------------------------ */

/** Split Uthmani text into display words, dropping pure annotation
 *  tokens (ۛ ۖ ۝123 …) that are not pronounced words. */
export function splitWords(arabic: string): string[] {
  return arabic
    .split(/\s+/)
    .map(w => w.replace(/[۝۞]/g, '').trim())
    .filter(w => /[\u0621-\u064A\u0671]/.test(w));
}

/**
 * Normalise a word for comparison between the written Uthmani text
 * and what a speech recogniser (or a learner) produces: strip all
 * vowel/annotation marks and unify letter variants that sound the
 * same (ٱ أ إ آ -> ا, ى -> ي, ة -> ه, ؤ -> و, ئ -> ي).
 */
export function normalizeArabicWord(word: string): string {
  return word
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[ٱأإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u064A]/g, '');
}

export type WordVerdict = {
  /** The expected word, as written. */
  word: string;
  status: 'correct' | 'missed';
};

export type RecitationComparison = {
  verdicts: WordVerdict[];
  /** Words heard that do not belong to the ayah, in order. */
  extra: string[];
  /** 0..1 share of expected words matched. */
  score: number;
};

/**
 * Align a transcript against the expected ayah words (longest common
 * subsequence on normalised forms, so one skipped/repeated word does
 * not cascade into every following word being marked wrong).
 */
export function compareRecitation(
  expectedArabic: string, transcript: string,
): RecitationComparison {
  const expected = splitWords(expectedArabic);
  const heard = splitWords(transcript);
  const expN = expected.map(normalizeArabicWord);
  const heardN = heard.map(normalizeArabicWord);

  // LCS table (ayahs are short; O(n*m) is fine).
  const n = expN.length, m = heardN.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = expN[i] && expN[i] === heardN[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const matchedExp = new Set<number>();
  const matchedHeard = new Set<number>();
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (expN[i] && expN[i] === heardN[j]) {
      matchedExp.add(i); matchedHeard.add(j); i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return {
    verdicts: expected.map((word, k) => ({
      word, status: matchedExp.has(k) ? 'correct' as const : 'missed' as const,
    })),
    extra: heard.filter((_, k) => !matchedHeard.has(k)),
    score: n === 0 ? 0 : matchedExp.size / n,
  };
}

/* ------------------------------------------------------------------ */
/* Self-check (what practice mode actually uses today)                 */
/* ------------------------------------------------------------------ */

/** Per-word self-assessment the learner taps after listening back. */
export type SelfMark = 'unmarked' | 'good' | 'stumbled';

export function selfCheckSummary(marks: SelfMark[]): {
  total: number; good: number; stumbled: number; unmarked: number;
  /** True when every word has been marked. */
  complete: boolean;
} {
  const good = marks.filter(m => m === 'good').length;
  const stumbled = marks.filter(m => m === 'stumbled').length;
  const unmarked = marks.length - good - stumbled;
  return { total: marks.length, good, stumbled, unmarked, complete: unmarked === 0 };
}

/** mm:ss for recording/playback timers. */
export function formatClock(totalSeconds: number): string {
  const s = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
