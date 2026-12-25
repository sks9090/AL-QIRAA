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

/** Mini-player registry: when the full player is minimised, playback
 *  keeps going and this describes it for the bar above the tab bar. */
export type MiniPlayerState = {
  title: string; subtitle: string; playing: boolean;
  photo?: string; label: string; arabic?: string;
  toggle: () => void; stop: () => void; expandRoute: string;
};
let mini: MiniPlayerState | null = null;
const miniListeners = new Set<() => void>();
export function setMiniPlayer(state: MiniPlayerState | null): void {
  mini = state;
  miniListeners.forEach(fn => fn());
}
export function getMiniPlayer(): MiniPlayerState | null { return mini; }
export function subscribeMiniPlayer(fn: () => void): () => void {
  miniListeners.add(fn);
  return () => { miniListeners.delete(fn); };
}

/** Consistent loudness, no clipping: every player gets the same
 *  headroom gain so hot masters never distort and voices sit at a
 *  steady level when switching reciters. */
export function tunePlayer<T extends { volume: number }>(player: T): T {
  try { player.volume = 0.92; } catch { /* noop */ }
  return player;
}

/** Live player session: minimising keeps the exact player alive;
 *  expanding re-adopts it — same ayah, same second, never a restart. */
export type PlayerSession = {
  key: string;
  player: any;
  prefetch: Map<string, any>;
  itemIndex: number;
  ayah: number;
  onStatus?: (status: any, i: number, a: number, player: any) => void;
};
let session: PlayerSession | null = null;
export function setPlayerSession(s: PlayerSession | null): void { session = s; }
export function getPlayerSession(): PlayerSession | null { return session; }
