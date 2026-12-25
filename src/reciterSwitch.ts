/**
 * Seamless reciter switching — pure decision logic, shared by the
 * full player (app/now-playing.tsx) and the reader engine
 * (app/surah/[id].tsx), and exercised directly by
 * scripts/check-reciter-switch.mjs with a simulated slow network.
 *
 * The rule that fixes the stall: the audible voice is NEVER stopped
 * to make room for the new one. Switching only *starts preloading*
 * the current ayah and the next ones in the new voice, in paused
 * players that claim no audio. The old recitation keeps playing —
 * across ayah boundaries if need be — and the swap happens only
 * once the new voice is actually loaded and not buffering, so the
 * user never hears silence and never sees a Loading state caused
 * by the switch. (v34 restarted the current ayah cold in the new
 * voice: on a slow connection that was seconds of silence with a
 * "Loading recitation…" label, worst on short surahs like An-Naas
 * where the next ayah was cold too.)
 */

/** Ayahs beyond the current one preloaded in the new voice before
 *  the swap, so the ayah after the swap is warm as well. The rest
 *  of the normal preload pool refills after the swap. */
export const SWITCH_PRELOAD_AHEAD = 2;

/** How long the swap may wait for the *next* ayah to finish
 *  preloading once the current ayah is ready. Waiting for it makes
 *  the following boundary gapless too, but a very slow next file
 *  must not delay the voice change forever — the old voice is
 *  covering the wait either way, so this is purely about how soon
 *  the user hears the voice they picked. */
export const SWITCH_NEXT_GRACE_MS = 4000;

/** A pending preload that has produced nothing ready for this long
 *  is retried once with fresh players (a hung connection looks
 *  exactly like a slow one until it doesn't). */
export const SWITCH_RETRY_MS = 20000;

/** After this many failed/hung attempts the pending switch is
 *  dropped and the old voice simply keeps playing; the engines
 *  re-attempt the switch on the next ayah, so a transient network
 *  failure delays the voice change instead of silencing playback. */
export const SWITCH_MAX_ATTEMPTS = 2;

export type SwitchPlayerStatus = {
  isLoaded?: boolean;
  isBuffering?: boolean;
  duration?: number;
  error?: string | null;
};

/** A preloaded player is safe to swap into only once it has really
 *  loaded, knows its duration, is not buffering and has no error.
 *  `isLoaded` alone was not enough: a stream can report loaded yet
 *  still be waiting on its first bytes. */
export function isSwitchReady(
  status: SwitchPlayerStatus | null | undefined,
): boolean {
  return !!status
    && status.isLoaded === true
    && status.isBuffering !== true
    && (status.duration ?? 0) > 0
    && !status.error;
}

export type BeginDecision =
  | 'begin'        // start preloading the new voice, old keeps playing
  | 'keep-pending' // this exact switch is already preloading
  | 'cancel-pending' // user switched back to audible voice
  | 'none';        // already the audible voice (or nothing playing)

/** Decide what a reciter selection means for a live engine.
 *  `audible` is the voice actually coming out of the speaker, which
 *  is deliberately separate from the saved setting: the setting
 *  changes the moment the user taps, the audible voice changes
 *  only when the preload is ready. */
export function decideBeginSwitch(args: {
  audible: string | null;
  target: string;
  pendingTarget: string | null;
  hasLiveQueue: boolean;
}): BeginDecision {
  if (!args.hasLiveQueue || !args.audible) return 'none';
  if (args.target === args.audible) return args.pendingTarget && args.pendingTarget!==args.target ? 'cancel-pending' : 'none';
  if (args.pendingTarget === args.target) return 'keep-pending';
  return 'begin';
}

/** Swap now? The current ayah in the new voice must be ready; the
 *  next ayah should be too (gapless boundary after the swap), but
 *  only within the grace window. Paused playback swaps as soon as
 *  the current ayah is ready — there is no audible boundary to
 *  protect, and the user should resume in the voice they picked. */
export function shouldSwapNow(args: {
  currentReady: boolean;
  nextReady: boolean;
  hasNext: boolean;
  currentReadyForMs: number;
  paused: boolean;
}): boolean {
  if (!args.currentReady) return false;
  if (args.paused) return true;
  if (!args.hasNext || args.nextReady) return true;
  return args.currentReadyForMs >= SWITCH_NEXT_GRACE_MS;
}

export type AdvanceDecision =
  | 'swap-at-boundary' // next ayah already warm in the new voice: swap there
  | 'keep-old';        // old voice advances; preload retargets, still no gap

/** The old voice reached the end of an ayah while a switch is
 *  pending. If the *next* ayah is already preloaded in the new
 *  voice, swap at the boundary (no repeated ayah, no gap). If not,
 *  the old voice simply carries on into the next ayah and the
 *  preload window retargets — the switch lands a little later
 *  instead of the recitation stalling. */
export function decideOnOldAdvance(args: {
  pendingTarget: string | null;
  nextAyahReadyInNewVoice: boolean;
}): AdvanceDecision {
  if (args.pendingTarget && args.nextAyahReadyInNewVoice) {
    return 'swap-at-boundary';
  }
  return 'keep-old';
}

export type FailureDecision =
  | 'retry'    // fresh preload players, old voice still covering
  | 'keep-old'; // give up for now; engines retry on the next ayah

/** A pending preload errored or hung. The old voice is untouched
 *  either way — failure can only delay the switch, never silence
 *  the recitation. */
export function decideOnSwitchFailure(args: {
  attempts: number;
  elapsedMs: number;
  currentReady: boolean;
}): FailureDecision {
  if (args.currentReady) return 'keep-old';
  // An outright error retries immediately; a hang retries once it
  // has produced nothing for SWITCH_RETRY_MS. Both are bounded.
  void args.elapsedMs;
  return args.attempts < SWITCH_MAX_ATTEMPTS ? 'retry' : 'keep-old';
}
