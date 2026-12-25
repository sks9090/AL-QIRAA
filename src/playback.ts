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
 *
 * One deliberate exception: a sequential ayah advance may ask for the
 * previous player to be *soft-retired* (its softKill) instead of
 * hard-killed, so the finished ayah's reverb tail decays underneath
 * the next ayah for a few hundred ms — the crossfade that makes
 * per-ayah files sound like one continuous reading instead of a
 * voice being cut off and restarted. Jumps, skips, reciter changes
 * and other engines always hard-kill.
 */
let current: { id: number; kill: () => void; softKill?: () => void } | null = null;
let seq = 0;

export function claimAudio(
  kill: () => void,
  opts?: { softRetirePrevious?: boolean; softKill?: () => void },
): () => void {
  if (current) {
    const retire = opts?.softRetirePrevious && current.softKill
      ? current.softKill : current.kill;
    try { retire(); } catch { /* already gone */ }
  }
  const id = ++seq;
  current = { id, kill, softKill: opts?.softKill };
  return () => {
    if (current?.id === id) {
      try { current.kill(); } catch { /* already gone */ }
      current = null;
    }
  };
}

/* ------------------------------------------------------------------ */
/* Gapless recitation tuning (shared by reader + full player)          */
/*                                                                     */
/* Per-ayah files (measured 2026-12-25, default reciter Alafasy on    */
/* the islamic.network CDN): voice ends ~0.25–0.35s before the file   */
/* does (reverb decay below −25dB) and the next file starts speaking  */
/* within ~0.1s. Other reciters/sources bake in far more silence      */
/* (Husary CDN: ~1.15s head / ~0.8s tail; everyayah Muallim: ~3.7s   */
/* tail) — no engine can remove silence that is inside the file, it   */
/* can only avoid adding its own gap on top. So: swap a little early, */
/* let the tail decay under the next ayah, and never swap into a      */
/* player that is still buffering.                                    */
/* ------------------------------------------------------------------ */

/** Ayahs kept buffering ahead of the one playing. Short ayahs are
 *  2–5s, so 3 ahead is only ~10s of runway on a slow network. */
export const PRELOAD_DEPTH = 5;
/** Start the next ayah this long before the current file ends
 *  (only when the next player is already loaded — see below). */
export const EARLY_SWAP_SEC = 0.35;
/** Status updates arrive every 100ms, which quantises the swap to
 *  ±100ms. Inside this window a precise timer takes over instead. */
export const SWAP_ARM_SEC = 0.75;
/** How long a finished ayah's tail may decay under the next ayah. */
export const TAIL_OVERLAP_MS = 450;

/** Options for every recitation player (current + pooled).
 *  keepAudioSessionActive stops iOS/Android tearing down and
 *  re-acquiring the audio session/focus between ayahs — that
 *  re-acquire was an audible hiccup on every boundary.
 *  preferredForwardBufferDuration asks the OS to buffer the whole
 *  (short) ayah file rather than a streaming sliver. */
export const RECITATION_PLAYER_OPTIONS = {
  updateInterval: 100,
  keepAudioSessionActive: true,
  preferredForwardBufferDuration: 30,
} as const;

/** A pooled player is only safe to swap into once it has actually
 *  loaded and is not buffering. Swapping early into a still-loading
 *  player truncates the current ayah AND then waits on the network
 *  — the worst of both. If it is not ready, the current ayah plays
 *  out to its natural end instead. */
export function isPlayerReady(
  player: { isLoaded?: boolean; isBuffering?: boolean } | null | undefined,
): boolean {
  try {
    return !!player && player.isLoaded === true && player.isBuffering !== true;
  } catch {
    return false;
  }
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
  /** Surah this mini belongs to, so it can hide only while that
   *  surah's own reader bar is on screen (not every reader). */
  surahNo?: number;
  /** True when the reader engine owns this playback: only then does
   *  the reader's own bar replace the mini on that surah's route. */
  fromReader?: boolean;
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
  /** Surahs in the live queue, in order. Continuous playback appends
   *  the next surah while minimised, so expanding must rebuild the
   *  same queue or itemIndex points past the end of a fresh one. */
  queueSurahs?: number[];
  onStatus?: (status: any, i: number, a: number, player: any) => void;
};
let session: PlayerSession | null = null;
export function setPlayerSession(s: PlayerSession | null): void { session = s; }
export function getPlayerSession(): PlayerSession | null { return session; }

/** Reader (mushaf/scroll) live session. Leaving the reader must not
 *  stop recitation — like Spotify, playback keeps going under the
 *  mini-player and only the user's X (or the queue ending, or
 *  another player claiming audio) stops it. The reader engine's
 *  closures outlive the screen: this registry holds the live player,
 *  queue and control callbacks so the mini-player can pause/stop,
 *  and a re-entered reader can adopt the session (mirror its UI and
 *  delegate controls) instead of starting over or stranding audio
 *  with no controls. Types are loose (`any`) to avoid import cycles
 *  with the reader screen, which owns the real Queue shape. */
export type ReaderSession = {
  /** Identifies the owning engine instance across ayah swaps. */
  engineId: number;
  surahNo: number;
  player: any;
  prefetch: Map<string, any>;
  queue: any;
  playingAyah: number | null;
  paused: boolean;
  waiting: boolean;
  buffering: boolean;
  speed: number;
  controls: {
    toggle: () => void;
    stop: () => void;
    skip: (dir: 1 | -1) => void;
    startQueue: (queue: any, startPaused?: boolean) => void;
    setSpeed: (rate: number) => void;
    setReciter: (reciter: string) => void;
    setSleep: (sleep: any) => void;
    setContinueNext: (value: boolean) => void;
  };
  /** Set by a re-entered (adopting) reader mount to mirror UI;
   *  cleared when that mount leaves. Audio never depends on it. */
  uiNotify?: ((s: {
    surahNo: number;
    ayah: number | null; paused: boolean; waiting: boolean;
    buffering: boolean; playback: any; currentWord: number | null;
  }) => void) | null;
};
let readerSession: ReaderSession | null = null;
export function setReaderSession(s: ReaderSession | null): void { readerSession = s; }
export function getReaderSession(): ReaderSession | null { return readerSession; }
