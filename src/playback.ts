import {
  setAudioModeAsync, setIsAudioActiveAsync,
  type AudioLockScreenOptions, type AudioMetadata, type AudioPlayer,
} from 'expo-audio';

/**
 * True only in a real (dev/production) build. In Expo Go the native
 * lock-screen/background-audio surfaces do not exist and touching
 * them surfaces a system toast ("Failed to activate lock screen
 * controls") that JS cannot catch. Both signals must agree it is
 * NOT Expo Go before any lock-screen call is made — either one
 * reporting Expo Go suppresses it.
 */
export { IS_EXPO_GO, IS_REAL_BUILD } from './buildEnv';
import { IS_REAL_BUILD } from './buildEnv';
import { IS_CONSTRAINED_DEVICE } from './responsive';

/**
 * Single-player guarantee. Exactly one audio player in the whole app
 * may be audible at a time: claiming playback hard-kills EVERY other
 * claimant (reader vs Now Playing vs kids vs previews vs
 * practice), so two recitations can never overlap and echo.
 *
 * The registry tracks *all* live claimants, not just the latest one.
 * The old single-slot version lost track of a soft-retiring ayah tail
 * the moment the next ayah claimed: a skip, preview or second engine
 * claiming inside the 450ms tail window killed the current player
 * but left the tail audible on top of the new audio — the duplicate
 * echo. It also let an externally-killed engine resurrect itself
 * from a leftover watchdog/retry timer and kill the new owner back,
 * ping-ponging two recitations over each other. Kill closures must
 * therefore shut their whole engine down (timers, pool, state), not
 * just pause one player; every claim site below does that.
 *
 * One deliberate exception: a *sequential* ayah advance inside the
 * same engine (same `owner`) may soft-retire the previous player, so
 * the finished ayah's reverb tail decays underneath the next ayah for
 * a few hundred ms — the crossfade that makes per-ayah files sound
 * like one continuous reading. The tail stays registered while it
 * decays, so any later claim (jump, skip, reciter change, another
 * engine, a preview) hard-kills it immediately, and a soft-retire is
 * refused outright when the previous claimant belongs to a different
 * engine. Returns a release function for unmount.
 *
 * Pass `player` so a resume can re-assert its existing claim (killing
 * everything else) instead of playing unclaimed on top of whoever
 * took over while it was paused, and so `hasAudioClaim` can tell a
 * live player from a zombie that was already killed.
 */
export type AudioClaimOptions = {
  /** Engine identity, unique per mount (see nextAudioOwner). */
  owner?: string;
  /** The player being claimed; identity for re-asserts. */
  player?: object;
  softRetirePrevious?: boolean;
  softKill?: () => void;
};

type AudioClaimEntry = {
  id: number;
  owner?: string;
  player?: object;
  kill: () => void;
  softKill?: () => void;
  retiring: boolean;
};

const claimEntries = new Set<AudioClaimEntry>();
let activeClaim: AudioClaimEntry | null = null;
let claimSeq = 0;
let ownerSeq = 0;

/** Unique owner id for one engine mount, e.g. "now-playing:3". Two
 *  mounts of the same screen are different engines: neither may
 *  soft-retire (i.e. keep audible) the other's player. */
export function nextAudioOwner(prefix: string): string {
  return `${prefix}:${++ownerSeq}`;
}

export function claimAudio(
  kill: () => void,
  opts?: AudioClaimOptions,
): () => void {
  let entry = opts?.player
    ? [...claimEntries].find(e => e.player === opts.player)
    : undefined;
  const isReassert = !!entry;
  if (entry) {
    entry.kill = kill;
    entry.softKill = opts?.softKill;
    if (opts?.owner) entry.owner = opts.owner;
    entry.retiring = false;
  } else {
    entry = {
      id: ++claimSeq, owner: opts?.owner, player: opts?.player,
      kill, softKill: opts?.softKill, retiring: false,
    };
  }
  for (const other of [...claimEntries]) {
    if (other === entry) continue;
    const canSoftRetire = !isReassert
      && !!opts?.softRetirePrevious
      && other === activeClaim
      && !other.retiring
      && !!opts?.owner
      && other.owner === opts.owner
      && !!other.softKill;
    if (canSoftRetire) {
      // Stays registered (marked retiring) until the next claim
      // hard-kills it or its own tail timer removes the player.
      other.retiring = true;
      try { other.softKill!(); } catch { /* already gone */ }
    } else {
      claimEntries.delete(other);
      if (activeClaim === other) activeClaim = null;
      try { other.kill(); } catch { /* already gone */ }
    }
  }
  claimEntries.add(entry);
  activeClaim = entry;
  return () => {
    if (claimEntries.delete(entry)) {
      if (activeClaim === entry) activeClaim = null;
      try { entry.kill(); } catch { /* already gone */ }
    }
  };
}

/** True while this exact player still holds a claim. A paused player
 *  that another engine claimed over returns false: resuming it would
 *  resurrect a removed player on top of the live audio, so callers
 *  restart fresh instead. */
export function hasAudioClaim(player: object | null | undefined): boolean {
  return !!player && [...claimEntries].some(e => e.player === player && !e.retiring);
}

/** Unregister claims without invoking their kill closures — for an
 *  engine stopping itself, which has already silenced its players
 *  (current + retiring tails) and must not be "killed" again later. */
export function forgetAudioClaims(match: { owner?: string; player?: object }): void {
  for (const entry of [...claimEntries]) {
    if ((match.player && entry.player === match.player)
      || (match.owner && entry.owner === match.owner)) {
      claimEntries.delete(entry);
      if (activeClaim === entry) activeClaim = null;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Audio session + lock screen / control centre                        */
/*                                                                     */
/* iOS only shows Now Playing for the app whose audio session is     */
/* active AND whose player is registered via setActiveForLockScreen. */
/* Three things used to break that here: the mode was set (unawaited) */
/* in the same tick as the first play(), other screens (practice,     */
/* kids, previews) replaced it with a partial mode that drops         */
/* background playback, and a retiring ayah player's late native      */
/* release could clear the new player's Now Playing info after it     */
/* was registered. So: one shared mode, re-asserted (throttled) on    */
/* start/resume, keepAudioSessionActive on every player, the old      */
/* player explicitly deactivated before it is killed, and the new     */
/* player's registration re-asserted once the tail is gone and again  */
/* on pause/resume (native pause() does not refresh Now Playing, so   */
/* without the re-assert the control centre keeps a stale rate).      */
/* ------------------------------------------------------------------ */

let audioModeInFlight: Promise<void> | null = null;
let audioModeAssertedAt = 0;

/** The one playback audio mode for the whole app. Throttled because
 *  ayah advances call it constantly; pass force after another screen
 *  may have changed the mode (recording, a preview, returning from
 *  the background) or before a user-initiated resume. */
export function ensurePlaybackAudioMode(force = false): Promise<void> {
  if (audioModeInFlight) return audioModeInFlight;
  if (!force && Date.now() - audioModeAssertedAt < 5000) return Promise.resolve();
  audioModeAssertedAt = Date.now();
  audioModeInFlight = (async () => {
    await setAudioModeAsync({
      playsInSilentMode: true,
      // Background/lock-screen surfaces only exist in a real build;
      // asking Expo Go for them surfaces a native error toast.
      shouldPlayInBackground: IS_REAL_BUILD,
      interruptionMode: 'doNotMix',
      allowsRecording: false,
    });
    // Keep the session active so the control centre keeps showing
    // this app (paused included) instead of "Not Playing".
    if (IS_REAL_BUILD) await setIsAudioActiveAsync(true);
  })()
    .catch(() => { audioModeAssertedAt = 0; })
    .finally(() => { audioModeInFlight = null; });
  return audioModeInFlight;
}

const LOCK_SCREEN_OPTIONS: AudioLockScreenOptions = {
  // Per-ayah players: play/pause + scrub within the ayah. Skip/next
  // buttons would seek inside one short ayah file, which reads as a
  // broken next-ayah button, so they stay off.
  showSeekForward: false,
  showSeekBackward: false,
  showNextTrack: false,
  showPreviousTrack: false,
  isLiveStream: false,
};

/** Register (or re-register) a player as the lock-screen / control
 *  centre player with fresh metadata. Re-asserting the same player
 *  is also how a pause/resume reaches Now Playing: native pause()
 *  alone never refreshes its playback rate or elapsed time. */
export function activateLockScreen(
  player: AudioPlayer | null | undefined,
  metadata: AudioMetadata,
): void {
  if (!IS_REAL_BUILD || !player) return;
  try { player.setActiveForLockScreen(true, metadata, LOCK_SCREEN_OPTIONS); }
  catch { /* lock screen is a real-build surface; playback continues */ }
}

/** Refresh title/artist/artwork on the already-active player. */
export function updateLockScreenMetadata(
  player: AudioPlayer | null | undefined,
  metadata: AudioMetadata,
): void {
  if (!IS_REAL_BUILD || !player) return;
  try { player.updateLockScreenMetadata(metadata); } catch { /* noop */ }
}

/** Drop a player from Now Playing *before* killing it, so its late
 *  native release cannot clear the next player's registration. */
export function deactivateLockScreen(
  player: AudioPlayer | null | undefined,
): void {
  if (!IS_REAL_BUILD || !player) return;
  try { player.clearLockScreenControls(); } catch { /* already gone */ }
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
export const PRELOAD_DEPTH = IS_CONSTRAINED_DEVICE ? 2 : 5;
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
  updateInterval: IS_CONSTRAINED_DEVICE ? 250 : 100,
  keepAudioSessionActive: IS_REAL_BUILD,
  preferredForwardBufferDuration: IS_CONSTRAINED_DEVICE ? 10 : 30,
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
  photo?: string; photoFocus?: string; label: string; arabic?: string;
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
  /** Voice actually audible in this session. The saved setting can
   *  differ (switched while minimised): expanding must preload the
   *  new voice while this one keeps playing, never cold-start the
   *  next ayah in a voice whose pool is empty. */
  reciterId?: string;
  /** Playback intent at handoff (playing vs paused), so an adopting
   *  mount / the mini-player never has to guess it from a buffering
   *  player's transient native state. */
  playing?: boolean;
  /** Last lock-screen metadata, for re-asserting Now Playing when
   *  the player is adopted, minimised, paused or resumed. */
  lockMetadata?: AudioMetadata;
  /** Stops the owning mount's progress/reconcile ticker when a new
   *  mount adopts the player, so two tickers never fight over state. */
  stopTicker?: () => void;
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
  /** Voice actually audible; may differ from the saved setting
   *  while a seamless switch preloads (src/reciterSwitch.ts). */
  reciterId?: string;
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
