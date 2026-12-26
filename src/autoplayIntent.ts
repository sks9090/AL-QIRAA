/**
 * In-memory autoplay intent.
 *
 * A deep link (alqiraa://adhan?autoplay=1, alqiraa://surah/36?autoplay=1)
 * can be fired by any app or web page, so the `autoplay=1` param
 * alone must never start audio. Only an in-app action the user
 * actually took — tapping a prayer notification (handled in
 * app/_layout.tsx) or the play button in the Quran tab — records
 * intent here, immediately before navigating. The destination
 * consumes it once; a bare deep link lands paused.
 *
 * Intent is keyed ('adhan', 'surah:<n>'), single-use and short-lived
 * so a stale flag can never authorise a later unrelated navigation.
 */
const INTENT_TTL_MS = 30_000;

const intents = new Map<string, number>();

export function markAutoplayIntent(key: string): void {
  intents.set(key, Date.now());
}

/** True (once) only if fresh in-app intent was recorded for `key`. */
export function consumeAutoplayIntent(key: string): boolean {
  const at = intents.get(key);
  intents.delete(key);
  return at !== undefined && Date.now() - at <= INTENT_TTL_MS;
}
