import Constants, { ExecutionEnvironment } from 'expo-constants';

/**
 * True only in a real (dev/production) build. In Expo Go the native
 * lock-screen/background-audio surfaces do not exist and touching
 * them surfaces a system toast ("Failed to activate lock screen
 * controls") that JS cannot catch. Both signals must agree it is
 * NOT Expo Go before any lock-screen call is made — either one
 * reporting Expo Go suppresses it.
 */
export const IS_REAL_BUILD =
  Constants.appOwnership !== 'expo'
  && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

/**
 * Single-player guarantee. Exactly one audio player in the whole app
 * may be audible at a time: claiming playback kills whoever held it
 * before (reader vs mix player vs previews), so two recitations can
 * never overlap and echo. Returns a release function for unmount.
 */
let current: { id: number; kill: () => void } | null = null;
let seq = 0;

export function claimAudio(kill: () => void): () => void {
  if (current) {
    try { current.kill(); } catch { /* already gone */ }
  }
  const id = ++seq;
  current = { id, kill };
  return () => {
    if (current?.id === id) {
      try { current.kill(); } catch { /* already gone */ }
      current = null;
    }
  };
}

/** Pause + remove a player, in that order — remove() alone does not
 *  reliably silence a playing player on Android. */
export function killPlayer(player: { pause: () => void; remove: () => void } | null | undefined): void {
  if (!player) return;
  try { player.pause(); } catch { /* noop */ }
  try { player.remove(); } catch { /* noop */ }
}
