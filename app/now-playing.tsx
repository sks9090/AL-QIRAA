import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../src/TText';
import {
  Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { createAudioPlayer, type AudioMetadata, type AudioPlayer } from 'expo-audio';
import Slider from '@react-native-community/slider';
import {
  activateLockScreen, claimAudio, deactivateLockScreen, EARLY_SWAP_SEC,
  ensurePlaybackAudioMode, forgetAudioClaims, getPlayerSession, hasAudioClaim,
  isPlayerReady, killPlayer, nextAudioOwner, PRELOAD_DEPTH,
  RECITATION_PLAYER_OPTIONS, setMiniPlayer, setPlayerSession, SWAP_ARM_SEC,
  TAIL_OVERLAP_MS, tunePlayer,
} from '../src/playback';
import AsyncStorage from '../src/storage';
import { audioUrl } from '../src/api';
import { evictLocalAudio, localAudioUri } from '../src/downloads';
import { BUNDLED_SURAHS } from '../src/surahMeta';
import { friendlyMessage } from '../src/net';
import {
  globalAyah, itemAyahCount, itemFrom, itemMeta, itemTo,
  type QueueItem,
} from '../src/queue';
import {
  PLAYLIST_PALETTES, playlistDisplayTitle, playlistQueue, visiblePlaylists,
} from '../src/playlists';
import { PlaylistCover } from '../src/PlaylistCover';
import { RECITERS, findReciter } from '../src/reciters';
import {
  decideBeginSwitch, decideOnOldAdvance, decideOnSwitchFailure,
  isSwitchReady, shouldSwapNow, SWITCH_PRELOAD_AHEAD, SWITCH_RETRY_MS,
} from '../src/reciterSwitch';
import { useStore } from '../src/store';
import { arabicText, haptic, Icon, PressScale, ReciterAvatar } from '../src/ui';
import { MosqueArtwork } from '../src/MosqueArtwork';
import { radius, space, type } from '../src/theme';

/* ------------------------------------------------------------------ */
/* Full-screen player                                                  */
/*                                                                     */
/* Plays a queue of surahs / ayah ranges ayah by ayah through the     */
/* same per-ayah recitation as the reader, in the reciter last        */
/* selected in settings. Entry points: a user playlist           */
/* (?playlist=id) or a single surah (?surah=36&ayah=1).                */
/* ------------------------------------------------------------------ */

const fmtTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Keyed by queue identity: "next surah" replaces the route params,
 *  and without a remount the screen kept the old player/state under
 *  the new surah's name. Ayah/start are deliberately NOT in the key,
 *  so expanding from the mini-player re-adopts the live session. */
export default function NowPlaying() {
  const params = useLocalSearchParams<{
    playlist?: string; shuffle?: string;
    surah?: string; start?: string; ayah?: string;
  }>();
  const key = params.playlist ? `playlist:${params.playlist}:${params.shuffle ?? ''}`
    : `surah:${params.surah ?? 0}`;
  return <NowPlayingScreen key={key} params={params} />;
}

function NowPlayingScreen({ params }: {
  params: {
    playlist?: string; shuffle?: string;
    surah?: string; start?: string; ayah?: string;
  };
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, settings, recordAyahsRead, playlists } = useStore();

  const playlist = params.playlist
    ? visiblePlaylists(playlists).find(p => p.id === params.playlist) : undefined;
  const singleSurah = !playlist && params.surah
    ? Math.min(114, Math.max(1, Number(params.surah) || 1)) : null;

  const singleName = singleSurah
    ? BUNDLED_SURAHS.find(s => s.number === singleSurah) : undefined;
  const initialQueue: QueueItem[] = useMemo(() => {
    if (playlist) return playlistQueue(playlist, params.shuffle === '1');
    if (singleSurah) {
      return [{
        surah: singleSurah,
        name: singleName?.englishName ?? `Surah ${singleSurah}`,
        arabic: singleName?.name ?? '',
      }];
    }
    return [];
  }, [playlist, params.shuffle, singleSurah, singleName]);
  // Stateful so continuous playback can append the next surah ahead
  // of time (see continueNext below) instead of stopping at the end.
  const [queue, setQueue] = useState<QueueItem[]>(initialQueue);

  const queueKey = playlist ? `playlist:${playlist.id}`
    : `surah:${singleSurah ?? 0}`;
  const palette: [string, string, string] = playlist
    ? (PLAYLIST_PALETTES[playlist.palette] ?? PLAYLIST_PALETTES[0])
    : [colors.heroFrom, colors.heroTo, colors.heroGold];
  // A playlist's own reciter wins; otherwise the app selection.
  const reciter = findReciter(playlist?.reciterId ?? settings.reciter) ?? RECITERS[0];

  const startIndex = Math.min(
    Math.max(0, Number(params.start) || 0), Math.max(0, initialQueue.length - 1));
  const [itemIndex, setItemIndex] = useState(startIndex);
  const [ayah, setAyah] = useState(() => {
    const first = initialQueue[startIndex];
    const wanted = Number(params.ayah) || 0;
    return first && wanted >= itemFrom(first) && wanted <= itemTo(first)
      ? wanted : (first ? itemFrom(first) : 1);
  });
  // `playing` mirrors intentRef and nothing else. Intent is the
  // single source of truth for the play/pause icon: status callbacks
  // report playing=false while an ayah is merely buffering/waiting
  // (every ayah swap on iOS), so deriving the icon from them — or
  // swapping in a spinner while buffering — flickers play/pause at
  // every boundary. Native state only reconciles intent when it
  // unambiguously disagrees for a sustained period (lock-screen /
  // control-centre pause or resume, an interruption), see
  // reconcileNative below.
  const [playing, setPlaying] = useState(false);
  const intentRef = useRef(false);
  const ownerRef = useRef(nextAudioOwner('now-playing'));
  const lastIntentChangeRef = useRef(0);
  const externalPausedSinceRef = useRef(0);
  const lockMetadataRef = useRef<AudioMetadata | null>(null);
  const lockLiveForRef = useRef<AudioPlayer | null>(null);
  const lockReassertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Stall watchdog: a stream can report isLoaded yet never advance
  // (that cleared the load watchdog and froze the clock/spinner
  // forever). Track the last moment playback time actually moved.
  const lastAdvanceRef = useRef({ key: '', time: 0, at: 0 });
  const lastStartRef = useRef(0);
  const playingReciterRef = useRef<string | null>(null);
  // Saved setting vs audible voice: the setting changes on tap,
  // the audible voice only when its preload is ready (see
  // src/reciterSwitch.ts). settingsReciterRef is the target;
  // playingReciterRef is what is actually coming out.
  const settingsReciterRef = useRef(reciter.id);
  settingsReciterRef.current = reciter.id;
  const [switchingTo, setSwitchingTo] = useState<string | null>(null);
  const pendingSwitchRef = useRef<{
    target: string;
    players: Map<string, AudioPlayer>;
    startedAt: number;
    currentReadyAt: number;
    attempts: number;
    timer: ReturnType<typeof setInterval> | null;
    stagger: ReturnType<typeof setTimeout>[];
  } | null>(null);
  const swappingRef = useRef(false);
  const beginSwitchRef = useRef<(target: string) => void>(() => {});
  const swapSwitchRef = useRef<(i: number, a: number) => void>(() => {});
  const retargetSwitchRef = useRef<(i: number, a: number) => void>(() => {});
  const cancelSwitchRef = useRef<() => void>(() => {});
  const publishMiniRef = useRef<(isPlaying: boolean) => void>(() => {});
  const togglePlayRef = useRef<() => void>(() => {});
  const stopPlayerRef = useRef<() => void>(() => {});
  const [buffering, setBuffering] = useState(false);
  const [finished, setFinished] = useState(false);
  const [repeat, setRepeat] = useState(false);
  // Continuous recitation: a single surah carries on into the next
  // surah (and the next) like one long track, until An-Nas. Default
  // ON; the toggle in the top bar turns it off and is remembered.
  const [continueNext, setContinueNext] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState({ current: 0, duration: 0 });
  const [scrub, setScrub] = useState<number | null>(null);
  const minimizedRef = useRef(false);
  const leftRef = useRef(false);
  // One duration per ayah, keyed by queue position. This used to
  // push on every 100ms status tick, so the average (and therefore
  // the elapsed/total clock) drifted as ticks accumulated and the
  // displayed time could stall or run backwards.
  const durationsRef = useRef<Map<string, number>>(new Map());

  const item = queue[itemIndex];
  const totalAyahs = queue.reduce((sum, q) => sum + itemAyahCount(q), 0);
  const ayahsBefore = queue.slice(0, itemIndex)
    .reduce((sum, q) => sum + itemAyahCount(q), 0);
  const queuePosition = item ? ayahsBefore + (ayah - itemFrom(item)) + 1 : 0;

  const playerRef = useRef<AudioPlayer | null>(null);
  // Gapless pool: next PRELOAD_DEPTH ayahs buffering ahead, by position.
  const prefetchRef = useRef<Map<string, AudioPlayer>>(new Map());
  const finishedPlayerRef = useRef<AudioPlayer | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swapArmedForRef = useRef<AudioPlayer | null>(null);
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Finished ayahs whose reverb tail is decaying under the next ayah.
  const retiringRef = useRef<Set<AudioPlayer>>(new Set());
  const errorPlayerRef = useRef<AudioPlayer | null>(null);
  // Source of the current player, so a playback error can evict
  // the corrupt local file (and only a local file) before retry.
  const playerSourceRef = useRef<{
    player: AudioPlayer; reciterId: string; surah: number; globalAyah: number; local: boolean;
  } | null>(null);
  const retryRef = useRef<{ key: string; count: number }>({ key: '', count: 0 });
  const stateRef = useRef({ itemIndex, ayah, repeat, queue, reciterId: reciter.id });
  stateRef.current = { itemIndex, ayah, repeat, queue, reciterId: playingReciterRef.current ?? reciter.id };
  const failCalmlyRef = useRef<(e: unknown) => void>(() => {});
  const startAtRef = useRef<
    (i: number, a: number, overlap?: boolean, startPaused?: boolean, force?: boolean) => void>(() => {});
  const continueNextRef = useRef(true);
  continueNextRef.current = continueNext;

  const killRetiring = useCallback(() => {
    retiringRef.current.forEach(pl => killPlayer(pl));
    retiringRef.current.clear();
  }, []);
  const clearSwapTimer = useCallback(() => {
    if (swapTimerRef.current) { clearTimeout(swapTimerRef.current); swapTimerRef.current = null; }
    swapArmedForRef.current = null;
  }, []);
  /** Lock-screen / control-centre metadata for one ayah. Title stays
   *  the surah (stable across ayahs), ayah rides in the album line,
   *  and the reciter portrait is the artwork. */
  const lockMetadataFor = useCallback((
    target: QueueItem, ayahNo: number, reciterId: string,
  ): AudioMetadata => {
    const rec = findReciter(reciterId);
    return {
      title: target.name,
      artist: rec?.label ?? 'ALQIRAA',
      albumTitle: `${playlist ? playlistDisplayTitle(playlist) : 'ALQIRAA'} · ${rec?.surahAudio ? 'Whole surah' : `Ayah ${ayahNo}`}`,
      artworkUrl: rec?.photo,
    };
  }, [playlist?.title]);

  /** The ONLY writer of playing state. Keeps the ref, the icon, the
   *  live session and (while minimised) the mini-player in step. */
  const setIntent = useCallback((next: boolean) => {
    intentRef.current = next;
    lastIntentChangeRef.current = Date.now();
    externalPausedSinceRef.current = 0;
    setPlaying(next);
    const sess = getPlayerSession();
    if (sess && sess.player === playerRef.current) sess.playing = next;
    if (minimizedRef.current) publishMiniRef.current(next);
  }, []);

  /** Merge a progress reading without ever letting a stale tick move
   *  the clock backwards inside one ayah. */
  const progressKeyRef = useRef('');
  const applyProgress = useCallback((
    key: string, current: number, duration: number, force = false,
  ) => {
    if (!Number.isFinite(current)) return;
    const sameAyah = progressKeyRef.current === key;
    progressKeyRef.current = key;
    setProgress(prev => {
      const nextDuration = duration > 0 ? duration : (sameAyah ? prev.duration : 0);
      let nextCurrent = Math.max(0, current);
      if (!force && sameAyah && intentRef.current
        && nextCurrent < prev.current - 0.75) {
        nextCurrent = prev.current; // stale/out-of-order tick
      }
      if (nextDuration > 0) nextCurrent = Math.min(nextCurrent, nextDuration);
      if (sameAyah && Math.abs(nextCurrent - prev.current) < 0.2
        && nextDuration === prev.duration) return prev;
      return { current: nextCurrent, duration: nextDuration };
    });
  }, []);

  const stopTicker = useCallback(() => {
    if (tickerRef.current) { clearInterval(tickerRef.current); tickerRef.current = null; }
  }, []);

  /**
   * Reconcile intent with native state — but only on unambiguous,
   * sustained disagreement. Buffering/waiting/not-loaded never count
   * (that was the flicker); a loaded player reporting the paused
   * time-control status for 600ms+ while intent is playing means
   * the user paused from the lock screen/control centre or an
   * interruption took over, and a paused intent with the player
   * actually playing means they resumed from there. iOS emits no
   * status event for a lock-screen pause, which is why the ticker
   * below polls this as well as the status callback.
   */
  const reconcileNative = useCallback((player: AudioPlayer, status: any) => {
    if (playerRef.current !== player || !status) return;
    const nativePlaying = status.playing === true
      || status.timeControlStatus === 'playing';
    if (nativePlaying && lockLiveForRef.current !== player) {
      // First genuinely-playing reading for this player: re-register
      // Now Playing so its rate/elapsed are written from a playing
      // player, not the waiting one startAt registered.
      lockLiveForRef.current = player;
      if (lockMetadataRef.current) activateLockScreen(player, lockMetadataRef.current);
    }
    if (intentRef.current) {
      const nativePaused = status.isLoaded === true
        && !status.isBuffering
        && !status.didJustFinish
        && status.timeControlStatus === 'paused';
      if (!nativePaused) { externalPausedSinceRef.current = 0; return; }
      const now = Date.now();
      if (!externalPausedSinceRef.current) externalPausedSinceRef.current = now;
      if (now - externalPausedSinceRef.current >= 600
        && now - lastIntentChangeRef.current >= 1500
        && now - lastStartRef.current >= 2500) {
        clearSwapTimer();
        killRetiring();
        setIntent(false);
        stopTicker(); // paused: no 250ms polling until resume
        setBuffering(false);
        lockLiveForRef.current = null;
        if (lockMetadataRef.current) activateLockScreen(player, lockMetadataRef.current);
      }
    } else if (nativePlaying && hasAudioClaim(player)) {
      ensurePlaybackAudioMode(true).catch(() => {});
      setIntent(true);
      if (lockMetadataRef.current) activateLockScreen(player, lockMetadataRef.current);
    }
  }, [clearSwapTimer, killRetiring, setIntent, stopTicker]);

  /**
   * Progress + reconciliation ticker. Status callbacks alone left
   * the clock frozen whenever a listener was lost across a
   * minimise/expand or player swap while audio kept playing, so
   * this polls the live player as a fallback. It outlives the
   * screen while minimised (stopPlayer clears it; an adopting
   * mount stops the previous owner's via the session). It does
   * NOT run while paused — every pause path stops it and every
   * resume path restarts it.
   */
  const ensureTicker = useCallback(() => {
    if (tickerRef.current) return;
    tickerRef.current = setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      try {
        const status: any = player.currentStatus;
        if (!status) return;
        const { itemIndex: ii, ayah: a, reciterId } = stateRef.current;
        if (status.isLoaded) {
          applyProgress(`${ii}:${a}:${reciterId}`,
            status.currentTime ?? 0, status.duration ?? 0);
          if (status.duration > 0) {
            durationsRef.current.set(`${ii}:${a}`, status.duration);
          }
        }
        // Buffering follows the live player, not a stale callback:
        // this is what left the loading state stuck on screen.
        setBuffering(intentRef.current
          && (!status.isLoaded || !!status.isBuffering)
          && !status.didJustFinish);
        // Stall watchdog: intent is playing but the clock has not
        // moved for 9s — retry this ayah with a fresh player twice,
        // then fail calmly instead of spinning at 0:00 forever.
        const stallKey = `${ii}:${a}:${reciterId}`;
        const nowMs = Date.now();
        const seen = lastAdvanceRef.current;
        if (seen.key !== stallKey || (status.currentTime ?? 0) > seen.time + 0.05) {
          lastAdvanceRef.current = { key: stallKey, time: status.currentTime ?? 0, at: nowMs };
        } else if (intentRef.current && !status.didJustFinish
          && nowMs - seen.at > 5000 && nowMs - lastStartRef.current > 5000
          && hasAudioClaim(player)) {
          const rKey = `${ii}:${a}`;
          const count = retryRef.current.key === rKey ? retryRef.current.count : 0;
          lastAdvanceRef.current = { key: stallKey, time: status.currentTime ?? 0, at: nowMs };
          if (count < 2) {
            retryRef.current = { key: rKey, count: count + 1 };
            startAtRef.current(ii, a);
          } else {
            failCalmlyRef.current(new Error('network request failed'));
          }
          return;
        }
        reconcileNative(player, status);
      } catch { /* player removed underneath us */ }
    }, 250);
  }, [applyProgress, reconcileNative]);

  /** Claim audio for a player of this engine. The kill closure shuts
   *  the WHOLE engine down when another engine takes over (timers,
   *  pool, tails, session, mini) so nothing here can resurrect and
   *  overlap the new owner; during a sequential ayah advance the
   *  ref already points at the new player, so it only silences the
   *  old one. */
  const registerClaim = useCallback((player: AudioPlayer, overlap = false) => {
    claimAudio(() => {
      deactivateLockScreen(player);
      killPlayer(player);
      if (playerRef.current === player) {
        stopPlayerRef.current();
        setMiniPlayer(null);
      } else if (getPlayerSession()?.player === player) {
        setPlayerSession(null);
      }
    }, {
      owner: ownerRef.current,
      player,
      softRetirePrevious: overlap,
      softKill: () => {
        retiringRef.current.add(player);
        setTimeout(() => {
          retiringRef.current.delete(player);
          deactivateLockScreen(player);
          killPlayer(player);
        }, TAIL_OVERLAP_MS);
      },
    });
  }, []);

  /** Mini-player for the live queue position, from refs so it stays
   *  correct while this screen is unmounted (minimised). */
  const publishMini = useCallback((isPlaying: boolean) => {
    const { itemIndex: ii, ayah: a, queue: q, reciterId } = stateRef.current;
    const it = q[ii];
    const rec = findReciter(reciterId) ?? RECITERS[0];
    setMiniPlayer({
      title: it?.name ?? 'ALQIRAA',
      subtitle: `${rec.label} · ${rec.surahAudio ? 'Whole surah' : `Ayah ${a}`}${isPlaying ? '' : ' · Paused'}`,
      playing: isPlaying,
      photo: rec.photo, photoFocus: rec.photoFocus, label: rec.label, arabic: rec.arabic,
      surahNo: it?.surah,
      expandRoute: playlist
        ? `/now-playing?playlist=${playlist.id}&start=${ii}`
        : `/now-playing?surah=${it?.surah ?? 1}&ayah=${a}`,
      toggle: () => togglePlayRef.current(),
      stop: () => { stopPlayerRef.current(); setMiniPlayer(null); },
    });
  }, [playlist]);
  publishMiniRef.current = publishMini;


  // Remembered continue-next preference (shared key with the reader).
  useEffect(() => {
    AsyncStorage.getItem('alqiraa:playerPrefs').then(raw => {
      if (!raw) return;
      try {
        const p = JSON.parse(raw);
        if (typeof p.continueNextSurah === 'boolean') setContinueNext(p.continueNextSurah);
      } catch { /* default on */ }
    }).catch(() => {});
  }, []);
  const toggleContinueNext = useCallback(() => {
    setContinueNext(prev => {
      const next = !prev;
      AsyncStorage.getItem('alqiraa:playerPrefs').then(raw => {
        const cur = raw ? JSON.parse(raw) : {};
        AsyncStorage.setItem('alqiraa:playerPrefs',
          JSON.stringify({ ...cur, continueNextSurah: next })).catch(() => {});
      }).catch(() => {});
      return next;
    });
  }, []);

  // Append the following surah as soon as the current one is the
  // last in the queue, so its first ayahs are already in the preload
  // pool long before the boundary — the join is then just another
  // ayah swap. (Ayah 1 files already include the bismillah, except
  // surah 9 which has none and surah 1 where it IS ayah 1, so no
  // separate bismillah track is added — that would recite it twice.)
  useEffect(() => {
    if (!singleSurah || repeat) return;
    if (!continueNext) {
      setQueue(q => (q.length > itemIndex + 1 ? q.slice(0, itemIndex + 1) : q));
      return;
    }
    const last = queue[queue.length - 1];
    if (last && itemIndex >= queue.length - 1 && last.surah < 114) {
      const meta = BUNDLED_SURAHS.find(s => s.number === last.surah + 1);
      setQueue(q => (q[q.length - 1]?.surah === last.surah
        ? [...q, {
          surah: last.surah + 1,
          name: meta?.englishName ?? `Surah ${last.surah + 1}`,
          arabic: meta?.name ?? '',
        }] : q));
    }
  }, [continueNext, singleSurah, repeat, itemIndex, queue]);

  const stopPlayer = useCallback(() => {
    cancelSwitchRef.current();
    playingReciterRef.current = null;
    if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
    clearSwapTimer();
    if (prefetchTimerRef.current) { clearTimeout(prefetchTimerRef.current); prefetchTimerRef.current = null; }
    if (lockReassertTimerRef.current) {
      clearTimeout(lockReassertTimerRef.current); lockReassertTimerRef.current = null;
    }
    stopTicker();
    killRetiring();
    const stopping = playerRef.current;
    const wasMinimized = minimizedRef.current;
    minimizedRef.current = false;
    // Deactivate Now Playing before killing, so this player's late
    // native release cannot clear a successor's registration.
    deactivateLockScreen(stopping);
    killPlayer(stopping);
    playerRef.current = null;
    lockLiveForRef.current = null;
    prefetchRef.current.forEach(pl => { try { pl.remove(); } catch { /* noop */ } });
    prefetchRef.current.clear();
    // This engine silenced itself: drop its claims (current + tails)
    // so a later claim never re-kills a zombie.
    forgetAudioClaims({ owner: ownerRef.current });
    setIntent(false);
    setBuffering(false);
    // Compare against the player captured before nulling the ref —
    // comparing after made this always false, leaving a dead player
    // in the session for the next expand to adopt.
    if (stopping && getPlayerSession()?.player === stopping) setPlayerSession(null);
    if (wasMinimized) setMiniPlayer(null);
  }, [clearSwapTimer, killRetiring, setIntent, stopTicker]);
  stopPlayerRef.current = stopPlayer;

  const failCalmly = useCallback((e: unknown) => {
    stopPlayer();
    setError(friendlyMessage(e,
      'Recitation could not load just now. Check your connection and tap play to try again.'));
  }, [stopPlayer]);
  failCalmlyRef.current = failCalmly;

  /** The (item, ayah) after this one, or null at the end of the queue. */
  const nextPosition = useCallback((i: number, a: number, wrap: boolean, forReciter?: string) => {
    const q = stateRef.current.queue;
    const current = q[i];
    if (!current) return null;
    // Whole-surah voices: one file per queue item, so the next
    // position is always the next item — never the next ayah,
    // which would replay the same surah file.
    const surahMode = !!findReciter(forReciter ?? stateRef.current.reciterId)?.surahAudio;
    if (!surahMode && a < itemTo(current)) return { i, a: a + 1 };
    if (i + 1 < q.length) return { i: i + 1, a: itemFrom(q[i + 1]) };
    return wrap && q.length > 0 ? { i: 0, a: itemFrom(q[0]) } : null;
  }, []);


  const handleStatus = useCallback((i: number, clampedAyah: number, player: AudioPlayer, status: any) => {
    if (playerRef.current !== player) return;
    const target = stateRef.current.queue[i];
    if (!target) return;
    if (status.error) {
      // One bad ayah file / network blip must not end the whole
      // recitation: retry this ayah with a fresh player twice
      // before giving up calmly.
      if (errorPlayerRef.current === player) return;
      errorPlayerRef.current = player;
      // A local file that fails to play is corrupt: evict it so
      // the retry streams instead of failing on it forever.
      const src = playerSourceRef.current;
      if (src && src.player === player && src.local) {
        evictLocalAudio(src.reciterId, src.surah, src.globalAyah);
      }
      const key = `${i}:${clampedAyah}`;
      const count = retryRef.current.key === key ? retryRef.current.count : 0;
      if (count < 2) {
        retryRef.current = { key, count: count + 1 };
        setBuffering(intentRef.current);
        setTimeout(() => {
          // Never resurrect after an external claim or a pause.
          if (playerRef.current === player && intentRef.current
            && hasAudioClaim(player)) {
            startAtRef.current(i, clampedAyah);
          }
        }, 1200);
      } else {
        failCalmly(new Error('network request failed'));
      }
      return;
    }
    if (status.isLoaded) {
      if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
      retryRef.current = { key: '', count: 0 };
      // Buffering is a badge, never the icon: it must not flip the
      // play/pause state, and a paused player is not "buffering".
      setBuffering(!!status.isBuffering && intentRef.current);
      applyProgress(`${i}:${clampedAyah}:${stateRef.current.reciterId}`,
        status.currentTime ?? 0, status.duration ?? 0);
      if (status.duration > 0) durationsRef.current.set(`${i}:${clampedAyah}`, status.duration);
      reconcileNative(player, status);
      // Resume from the lock screen while the ticker was stopped
      // (paused): restart polling now that intent is playing.
      if (intentRef.current) ensureTicker();
    }
    const next = nextPosition(i, clampedAyah, stateRef.current.repeat);
    const advance = (overlap: boolean) => {
      if (finishedPlayerRef.current === player || playerRef.current !== player) return;
      finishedPlayerRef.current = player;
      clearSwapTimer();
      recordAyahsRead(target.surah,
        findReciter(stateRef.current.reciterId)?.surahAudio
          ? Array.from({ length: itemTo(target) - itemFrom(target) + 1 },
            (_, k) => itemFrom(target) + k)
          : [clampedAyah],
        status.duration ?? 0);
      if (next) {
        const pending = pendingSwitchRef.current;
        const boundary = pending
          ? decideOnOldAdvance({
            pendingTarget: pending.target,
            nextAyahReadyInNewVoice: isSwitchReady(
              pending.players.get(`${next.i}:${next.a}:${pending.target}`)
                ?.currentStatus),
          })
          : 'keep-old';
        if (pending && boundary === 'swap-at-boundary') {
          swapSwitchRef.current(next.i, next.a);
        } else {
          startAtRef.current(next.i, next.a, overlap);
        }
      } else {
        stopPlayer();
        setFinished(true);
        setProgress(p => ({ current: p.duration, duration: p.duration }));
      }
    };
    if (status.didJustFinish) { advance(false); return; }
    if (!status.isLoaded || !next || !(status.duration > 1.5)) return;
    const remaining = status.duration - (status.currentTime ?? 0);
    const nextKey = `${next.i}:${next.a}:${stateRef.current.reciterId}`;
    const nextReady = () => isPlayerReady(prefetchRef.current.get(nextKey));
    // Fallback swap on the 100ms status tick — only into a player
    // that is already loaded, never into a buffering wait.
    if (remaining <= EARLY_SWAP_SEC) {
      if (status.playing && nextReady()) advance(true);
      return;
    }
    // Precise swap: arm a timer for the exact early-swap moment so
    // the 100ms status interval does not quantise the join.
    if (remaining <= SWAP_ARM_SEC && status.playing
      && swapArmedForRef.current !== player) {
      swapArmedForRef.current = player;
      swapTimerRef.current = setTimeout(() => {
        swapTimerRef.current = null;
        swapArmedForRef.current = null;
        if (playerRef.current !== player || !intentRef.current || !player.playing) return;
        // Not loaded yet: let this ayah finish naturally instead of
        // truncating it into a network wait.
        if (nextReady()) advance(true);
      }, Math.max(0, (remaining - EARLY_SWAP_SEC) * 1000));
    }
  }, [applyProgress, clearSwapTimer, ensureTicker, failCalmly, nextPosition, recordAyahsRead, reconcileNative, stopPlayer]);
  const handleStatusRef = useRef(handleStatus);
  handleStatusRef.current = handleStatus;

  const startAt = useCallback((
    i: number, a: number, overlap = false, startPaused = false, force = false,
  ) => {
    const { reciterId } = stateRef.current;
    let q = stateRef.current.queue;
    const target = q[i];
    if (!target) return;
    const clampedAyah = findReciter(reciterId)?.surahAudio
      ? itemFrom(target)
      : Math.min(itemTo(target), Math.max(itemFrom(target), a));
    // A pending voice switch follows playback: advancing (or even
    // jumping) retargets its preload window instead of cancelling
    // it, so the new voice is warm wherever playback now is.
    if (pendingSwitchRef.current && !swappingRef.current) {
      retargetSwitchRef.current(i, clampedAyah);
    }
    // Double-tap / autoplay+manual guard: re-starting the ayah that
    // just started would stack a second player on the same audio.
    const nowMs = Date.now();
    if (!force && !overlap && !startPaused && intentRef.current
      && playerRef.current && hasAudioClaim(playerRef.current)
      && stateRef.current.itemIndex === i
      && stateRef.current.ayah === clampedAyah
      && nowMs - lastStartRef.current < 900) return;
    lastStartRef.current = nowMs;
    playingReciterRef.current = reciterId;
    ensurePlaybackAudioMode().catch(() => {});

    // Continuous recitation while minimised: the append-next-surah
    // effect dies with the screen, so append here too or playback
    // would stop at the end of the surah queued at minimise time.
    if (singleSurah && continueNextRef.current && !stateRef.current.repeat
      && i >= q.length - 1 && target.surah < 114
      && !q.some(x => x.surah === target.surah + 1)) {
      const meta = BUNDLED_SURAHS.find(x => x.number === target.surah + 1);
      q = [...q, {
        surah: target.surah + 1,
        name: meta?.englishName ?? `Surah ${target.surah + 1}`,
        arabic: meta?.name ?? '',
      }];
      setQueue(q);
    }
    const key = `${i}:${clampedAyah}:${reciterId}`;
    const uri = localAudioUri(reciterId, target.surah, globalAyah(target.surah, clampedAyah)) ?? audioUrl(reciterId, globalAyah(target.surah, clampedAyah));

    let player: AudioPlayer;
    const pooled = prefetchRef.current.get(key);
    if (pooled) {
      player = pooled;
      prefetchRef.current.delete(key);
    } else {
      // Keep the pool: entries that are still upcoming stay warm,
      // fillPrefetch prunes the rest. Wiping it here made every
      // unpooled start (seek, retry) cold-start the next ayahs too.
      player = tunePlayer(createAudioPlayer({ uri }, RECITATION_PLAYER_OPTIONS));
    }
    clearSwapTimer();
    if (prefetchTimerRef.current) { clearTimeout(prefetchTimerRef.current); prefetchTimerRef.current = null; }
    if (lockReassertTimerRef.current) {
      clearTimeout(lockReassertTimerRef.current); lockReassertTimerRef.current = null;
    }
    // The previous player leaves Now Playing before it is retired
    // (soft tail included), so its late native release cannot clear
    // this player's registration and leave "Not Playing".
    const previous = playerRef.current;
    if (previous && previous !== player) deactivateLockScreen(previous);
    playerRef.current = player;
    playerSourceRef.current = {
      player, reciterId, surah: target.surah,
      globalAyah: globalAyah(target.surah, clampedAyah),
      local: uri.startsWith('file:'),
    };
    finishedPlayerRef.current = null;
    errorPlayerRef.current = null;
    lockLiveForRef.current = null;
    // Refs first: while minimised there is no render to sync them,
    // and the mini-player/session/ticker all read position from here.
    stateRef.current = { ...stateRef.current, queue: q, itemIndex: i, ayah: clampedAyah };

    player.addListener('playbackStatusUpdate', (status: any) => {
      if (playerRef.current !== player) return;
      const sess = getPlayerSession();
      if (sess && sess.player === player && sess.onStatus) sess.onStatus(status, i, clampedAyah, player);
      else handleStatusRef.current(i, clampedAyah, player, status);
    });
    const metadata = lockMetadataFor(target, clampedAyah, reciterId);
    lockMetadataRef.current = metadata;
    setPlayerSession({
      key: queueKey, player, prefetch: prefetchRef.current,
      itemIndex: i, ayah: clampedAyah,
      queueSurahs: q.map(x => x.surah),
      reciterId,
      playing: !startPaused,
      lockMetadata: metadata,
      stopTicker,
      onStatus: (status, si, sa, sp) => handleStatusRef.current(si, sa, sp, status),
    });
    // Claiming hard-kills every other claimant (tails included);
    // only a sequential advance in this engine may soft-retire the
    // previous ayah's tail, and it stays registered while decaying.
    registerClaim(player, overlap);
    // Play FIRST. Everything below (state, lock screen, creating
    // preload players) used to run before play(), so its cost was
    // silence between ayahs.
    try {
      if (startPaused) player.pause(); else player.play();
    } catch (e) { failCalmly(e); return; }

    setItemIndex(i);
    setAyah(clampedAyah);
    setError(null);
    setFinished(false);
    setIntent(!startPaused);
    setBuffering(!startPaused && !isPlayerReady(player));
    progressKeyRef.current = key;
    setProgress({ current: 0, duration: player.duration || 0 });
    if (startPaused) stopTicker(); else ensureTicker();
    if (minimizedRef.current) publishMini(!startPaused);

    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    const armWatchdog = () => {
      watchdogRef.current = setTimeout(() => {
        if (playerRef.current !== player || !hasAudioClaim(player)) return;
        // Paused while loading: keep waiting instead of restarting
        // playback the user explicitly paused.
        if (!intentRef.current) { armWatchdog(); return; }
        const wKey = `${i}:${clampedAyah}`;
        const count = retryRef.current.key === wKey ? retryRef.current.count : 0;
        if (count < 2) {
          retryRef.current = { key: wKey, count: count + 1 };
          startAtRef.current(i, clampedAyah);
        } else {
          failCalmly(new Error('network request failed'));
        }
      }, 8000);
    };
    armWatchdog();

    // Register Now Playing now, and re-assert it after the retiring
    // tail is gone: the tail's native release used to be able to
    // clear this registration, leaving the control centre at
    // "Not Playing" while recitation continued.
    activateLockScreen(player, metadata);
    lockReassertTimerRef.current = setTimeout(() => {
      lockReassertTimerRef.current = null;
      if (playerRef.current === player && hasAudioClaim(player)) {
        activateLockScreen(player, metadata);
      }
    }, TAIL_OVERLAP_MS + 300);

    // Preload ahead so the queue flows gaplessly: the next ayah
    // immediately, the rest shortly after, so creating five native
    // players does not compete with this ayah starting (or, on the
    // first ayah, with its own download).
    const fillPrefetch = (createUpTo: number) => {
      const upcomingKeys: string[] = [];
      let cursor: { i: number; a: number } | null = { i, a: clampedAyah };
      for (let k = 0; k < PRELOAD_DEPTH && cursor; k++) {
        cursor = nextPosition(cursor.i, cursor.a, stateRef.current.repeat);
        if (!cursor || (cursor.i === i && cursor.a === clampedAyah)) break;
        const cKey = `${cursor.i}:${cursor.a}:${reciterId}`;
        upcomingKeys.push(cKey);
        if (k >= createUpTo || prefetchRef.current.has(cKey)) continue;
        const cItem = stateRef.current.queue[cursor.i];
        if (!cItem) continue;
        try {
          prefetchRef.current.set(cKey, tunePlayer(createAudioPlayer(
            { uri: localAudioUri(reciterId, cItem.surah, globalAyah(cItem.surah, cursor.a)) ?? audioUrl(reciterId, globalAyah(cItem.surah, cursor.a)) },
            RECITATION_PLAYER_OPTIONS)));
        } catch { /* loads on demand instead */ }
      }
      for (const [k2, pl] of [...prefetchRef.current]) {
        if (!upcomingKeys.includes(k2)) {
          try { pl.remove(); } catch { /* noop */ }
          prefetchRef.current.delete(k2);
        }
      }
    };
    fillPrefetch(1);
    prefetchTimerRef.current = setTimeout(() => {
      prefetchTimerRef.current = null;
      if (playerRef.current === player) fillPrefetch(PRELOAD_DEPTH);
    }, 600);
    if (!pendingSwitchRef.current
      && settingsReciterRef.current !== reciterId) {
      beginSwitchRef.current(settingsReciterRef.current);
    }
  }, [clearSwapTimer, ensureTicker, failCalmly, lockMetadataFor, nextPosition,
    publishMini, queueKey, registerClaim, setIntent, singleSurah, stopTicker]);
  startAtRef.current = startAt;

  /* ---- seamless reciter switch (src/reciterSwitch.ts) ----
   * Selecting a new voice only starts preloading it. The audible
   * voice keeps playing — across ayah boundaries if the network is
   * slow — and the swap lands once the new voice is loaded and not
   * buffering. No silence, no Loading label, ever, from a switch. */
  const cancelSwitch = useCallback(() => {
    const pending = pendingSwitchRef.current;
    if (!pending) { setSwitchingTo(null); return; }
    if (pending.timer) clearInterval(pending.timer);
    pending.stagger.forEach(t => clearTimeout(t));
    pending.players.forEach(pl => { try { pl.remove(); } catch { /* noop */ } });
    pendingSwitchRef.current = null;
    setSwitchingTo(null);
  }, []);
  cancelSwitchRef.current = cancelSwitch;

  const swapSwitch = useCallback((i: number, a: number) => {
    const pending = pendingSwitchRef.current;
    if (!pending) return;
    if (pending.timer) clearInterval(pending.timer);
    pending.stagger.forEach(t => clearTimeout(t));
    // The preloaded new-voice players become the pool; the old
    // voice's pool goes. startAt then picks the current ayah's
    // already-loaded player straight out of the pool.
    prefetchRef.current.forEach(pl => { try { pl.remove(); } catch { /* noop */ } });
    prefetchRef.current.clear();
    pending.players.forEach((pl, key) => prefetchRef.current.set(key, pl));
    pendingSwitchRef.current = null;
    setSwitchingTo(null);
    durationsRef.current.clear();
    retryRef.current = { key: '', count: 0 };
    playingReciterRef.current = pending.target;
    stateRef.current = { ...stateRef.current, reciterId: pending.target };
    swappingRef.current = true;
    try {
      startAtRef.current(i, a, false, !intentRef.current, true);
    } finally {
      swappingRef.current = false;
    }
    if (minimizedRef.current) publishMini(intentRef.current);
  }, [publishMini]);
  swapSwitchRef.current = swapSwitch;

  const preloadSwitchWindow = useCallback((
    pending: NonNullable<typeof pendingSwitchRef.current>,
    i: number, a: number,
  ) => {
    const targetSurah = !!findReciter(pending.target)?.surahAudio;
    const norm = (pos: { i: number; a: number }) => targetSurah
      ? { i: pos.i, a: itemFrom(stateRef.current.queue[pos.i]) } : pos;
    const positions: { i: number; a: number }[] = [norm({ i, a })];
    let cursor: { i: number; a: number } | null = { i, a };
    for (let k = 0; k < SWITCH_PRELOAD_AHEAD && cursor; k++) {
      cursor = nextPosition(cursor.i, cursor.a, stateRef.current.repeat, pending.target);
      if (!cursor || (cursor.i === i && cursor.a === a)) break;
      positions.push(norm(cursor));
    }
    const wanted = new Set(positions.map(pos => `${pos.i}:${pos.a}:${pending.target}`));
    for (const [key, pl] of [...pending.players]) {
      if (!wanted.has(key)) {
        try { pl.remove(); } catch { /* noop */ }
        pending.players.delete(key);
      }
    }
    positions.forEach((pos, idx) => {
      const key = `${pos.i}:${pos.a}:${pending.target}`;
      if (pending.players.has(key)) return;
      const create = () => {
        if (pendingSwitchRef.current !== pending || pending.players.has(key)) return;
        const it = stateRef.current.queue[pos.i];
        if (!it) return;
        try {
          pending.players.set(key, tunePlayer(createAudioPlayer(
            { uri: localAudioUri(pending.target, it.surah, globalAyah(it.surah, pos.a)) ?? audioUrl(pending.target, globalAyah(it.surah, pos.a)) },
            RECITATION_PLAYER_OPTIONS)));
        } catch { /* poll retries / old voice keeps covering */ }
      };
      // Current + next ayah immediately; the one after is staggered
      // so it does not steal bandwidth from the two that matter.
      if (idx < 2) create();
      else pending.stagger.push(setTimeout(create, 400));
    });
  }, [nextPosition]);

  const retargetSwitch = useCallback((i: number, a: number) => {
    const pending = pendingSwitchRef.current;
    if (!pending) return;
    pending.currentReadyAt = 0;
    preloadSwitchWindow(pending, i, a);
  }, [preloadSwitchWindow]);
  retargetSwitchRef.current = retargetSwitch;

  const beginSwitch = useCallback((target: string) => {
    const decision = decideBeginSwitch({
      audible: playingReciterRef.current,
      target,
      pendingTarget: pendingSwitchRef.current?.target ?? null,
      hasLiveQueue: !!playerRef.current && stateRef.current.queue.length > 0,
    });
    if (decision === 'cancel-pending') { cancelSwitch(); return; }
    if (decision !== 'begin') return;
    cancelSwitch();
    // Free bandwidth for the new voice: the old pool only needs
    // the next ayah or two warm in case playback advances first.
    const { itemIndex: ii, ayah: a, reciterId: audible } = stateRef.current;
    const keepOld = new Set<string>();
    let cursor: { i: number; a: number } | null = { i: ii, a };
    for (let k = 0; k < 2 && cursor; k++) {
      cursor = nextPosition(cursor.i, cursor.a, stateRef.current.repeat);
      if (cursor) keepOld.add(`${cursor.i}:${cursor.a}:${audible}`);
    }
    for (const [key, pl] of [...prefetchRef.current]) {
      if (!keepOld.has(key)) {
        try { pl.remove(); } catch { /* noop */ }
        prefetchRef.current.delete(key);
      }
    }
    const pending: NonNullable<typeof pendingSwitchRef.current> = {
      target, players: new Map(), startedAt: Date.now(),
      currentReadyAt: 0, attempts: 1, timer: null, stagger: [],
    };
    pendingSwitchRef.current = pending;
    setSwitchingTo(target);
    preloadSwitchWindow(pending, ii, a);
    pending.timer = setInterval(() => {
      if (pendingSwitchRef.current !== pending) return;
      if (!playerRef.current) { cancelSwitch(); return; }
      const { itemIndex: ci, ayah: ca } = stateRef.current;
      const targetSurah = !!findReciter(target)?.surahAudio;
      const caKey = targetSurah && stateRef.current.queue[ci]
        ? itemFrom(stateRef.current.queue[ci]) : ca;
      const currentPlayer = pending.players.get(`${ci}:${caKey}:${target}`);
      if (!currentPlayer) { preloadSwitchWindow(pending, ci, ca); return; }
      let status: any = null;
      try { status = currentPlayer.currentStatus; } catch { /* removed */ }
      const elapsed = Date.now() - pending.startedAt;
      const failed = !!status?.error
        || (!isSwitchReady(status) && elapsed > SWITCH_RETRY_MS);
      if (failed) {
        if (decideOnSwitchFailure({
          attempts: pending.attempts, elapsedMs: elapsed,
          currentReady: isSwitchReady(status),
        }) === 'retry') {
          pending.attempts += 1;
          pending.startedAt = Date.now();
          pending.currentReadyAt = 0;
          pending.players.forEach(pl => { try { pl.remove(); } catch { /* noop */ } });
          pending.players.clear();
          preloadSwitchWindow(pending, ci, ca);
        } else {
          // New voice could not load: old voice keeps playing and
          // startAt re-attempts the switch on the next ayah.
          cancelSwitch();
        }
        return;
      }
      const currentReady = isSwitchReady(status);
      if (currentReady && !pending.currentReadyAt) {
        pending.currentReadyAt = Date.now();
      }
      if (!currentReady) pending.currentReadyAt = 0;
      const next = nextPosition(ci, ca, stateRef.current.repeat, target);
      const nextReady = next
        ? isSwitchReady(pending.players.get(
          `${next.i}:${targetSurah && stateRef.current.queue[next.i] ? itemFrom(stateRef.current.queue[next.i]) : next.a}:${target}`)?.currentStatus)
        : false;
      if (shouldSwapNow({
        currentReady,
        nextReady,
        hasNext: !!next,
        currentReadyForMs: pending.currentReadyAt
          ? Date.now() - pending.currentReadyAt : 0,
        paused: !intentRef.current,
      })) {
        swapSwitch(ci, ca);
      }
    }, 100);
  }, [cancelSwitch, nextPosition, preloadSwitchWindow, swapSwitch]);
  beginSwitchRef.current = beginSwitch;

  // Autoplay the tapped queue once. The audio mode is awaited
  // first: playing in the same tick it was set (unawaited) could
  // start under whatever mode a previous screen left behind, with
  // no background session for the control centre to show.
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current || queue.length === 0) return;
    startedRef.current = true;
    (async () => {
      await Promise.race([
        ensurePlaybackAudioMode(true),
        new Promise(resolve => setTimeout(resolve, 800)),
      ]);
      // Not an effect-cleanup flag: the queue appending the next
      // surah re-runs this effect and must not cancel autoplay.
      // Only actually leaving the screen (leftRef) does.
      if (leftRef.current) return;
      const sess = getPlayerSession();
      if (sess && sess.key === queueKey && sess.player && hasAudioClaim(sess.player)) {
        // Expand from mini-player: adopt the live player exactly
        // where it is — same ayah, same second, no restart. The
        // previous mount's ticker stops first so two tickers never
        // fight over intent/progress/mini.
        sess.stopTicker?.();
        playerRef.current = sess.player;
        prefetchRef.current = sess.prefetch;
        let adoptedQueue = stateRef.current.queue;
        if (!playlist && sess.queueSurahs?.length) {
          adoptedQueue = sess.queueSurahs.map(n => {
            const meta = BUNDLED_SURAHS.find(x => x.number === n);
            return {
              surah: n,
              name: meta?.englishName ?? `Surah ${n}`,
              arabic: meta?.name ?? '',
            };
          });
          setQueue(adoptedQueue);
        }
        // The session knows which voice is actually audible. If
        // the user switched reciter while minimised, that voice
        // keeps playing while the new one preloads (below) — the
        // old behaviour cold-started the next ayah in the new
        // voice with an empty pool: the An-Naas stall.
        const audibleReciter = sess.reciterId ?? stateRef.current.reciterId;
        playingReciterRef.current = audibleReciter;
        stateRef.current = {
          ...stateRef.current, queue: adoptedQueue,
          itemIndex: sess.itemIndex, ayah: sess.ayah,
          reciterId: audibleReciter,
        };
        sess.onStatus = (status, si, sa, sp) => handleStatusRef.current(si, sa, sp, status);
        sess.stopTicker = stopTicker;
        // Intent comes from the session handoff, never from a
        // buffering player's transient native playing flag.
        const adoptedIntent = sess.playing
          ?? (sess.player.currentStatus?.timeControlStatus !== 'paused');
        const adoptedItem = adoptedQueue[sess.itemIndex];
        lockMetadataRef.current = sess.lockMetadata
          ?? (adoptedItem
            ? lockMetadataFor(adoptedItem, sess.ayah, stateRef.current.reciterId)
            : null);
        // Re-assert the claim under this mount's owner: kills any
        // tail/other engine, and future kills shut this mount down.
        registerClaim(sess.player);
        setItemIndex(sess.itemIndex);
        setAyah(sess.ayah);
        setIntent(adoptedIntent);
        setBuffering(adoptedIntent && !isPlayerReady(sess.player));
        progressKeyRef.current =
          `${sess.itemIndex}:${sess.ayah}:${stateRef.current.reciterId}`;
        setProgress({
          current: sess.player.currentTime ?? 0,
          duration: sess.player.duration ?? 0,
        });
        if (lockMetadataRef.current) {
          activateLockScreen(sess.player, lockMetadataRef.current);
        }
        if (adoptedIntent) ensureTicker(); else stopTicker();
        setMiniPlayer(null);
        if (settingsReciterRef.current !== audibleReciter) {
          beginSwitchRef.current(settingsReciterRef.current);
        }
      } else {
        // A session whose player no longer holds a claim is a zombie
        // (another engine took over): never adopt it — that froze
        // the clock and left the control centre at "Not Playing".
        if (sess && sess.key === queueKey) setPlayerSession(null);
        startAtRef.current(stateRef.current.itemIndex, stateRef.current.ayah);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue.length]);

  // Reciter switch mid-playback: preload the new voice while the
  // audible one keeps playing, swap only when ready. (Restarting
  // the current ayah cold in the new voice was the stall: silence
  // plus "Loading recitation…" until the network delivered.)
  useEffect(() => {
    if (finished || error) { playingReciterRef.current = null; return; }
    if (!playerRef.current || !playingReciterRef.current) return;
    if (playingReciterRef.current !== reciter.id) {
      beginSwitchRef.current(reciter.id);
    } else if (pendingSwitchRef.current) {
      // Switched back to the audible voice: drop the pending one.
      cancelSwitchRef.current();
    }
  }, [reciter.id, finished, error]);

  useEffect(() => () => {
    if (minimizedRef.current) return; // mini-player owns it now
    leftRef.current = true;
    stopPlayerRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePlay = useCallback(() => {
    const player = playerRef.current;
    const { itemIndex: ii, ayah: a, queue: q, reciterId } = stateRef.current;
    if (finished || error || !player || !hasAudioClaim(player)) {
      // Finished, failed, or killed by another engine while paused:
      // start fresh rather than play() a removed zombie player on
      // top of whoever owns audio now.
      startAtRef.current(finished ? 0 : ii, finished ? itemFrom(q[0]) : a);
      return;
    }
    const metadata = lockMetadataRef.current
      ?? (q[ii] ? lockMetadataFor(q[ii], a, reciterId) : null);
    lockMetadataRef.current = metadata;
    if (intentRef.current) {
      // Pause means pause: no decaying tail, no pending swap.
      clearSwapTimer();
      killRetiring();
      setIntent(false);
      stopTicker(); // paused: no 250ms polling until resume
      player.pause();
      setBuffering(false);
      lockLiveForRef.current = null;
      // Native pause() never refreshes Now Playing; re-registering
      // writes rate 0 + the true elapsed time to the control centre.
      if (metadata) activateLockScreen(player, metadata);
    } else {
      ensurePlaybackAudioMode(true).catch(() => {});
      // Re-assert the claim before resuming: anything that started
      // while this was paused is killed, never overlapped.
      registerClaim(player);
      setIntent(true);
      player.play();
      lockLiveForRef.current = null;
      if (metadata) activateLockScreen(player, metadata);
      ensureTicker();
    }
  }, [clearSwapTimer, ensureTicker, error, finished, killRetiring,
    lockMetadataFor, registerClaim, setIntent, stopTicker]);
  togglePlayRef.current = togglePlay;

  const goNext = useCallback(() => {
    const next = nextPosition(itemIndex, ayah, repeat);
    if (next) startAtRef.current(next.i, next.a, false, !intentRef.current);
  }, [ayah, itemIndex, nextPosition, repeat]);

  const goPrevious = useCallback(() => {
    // Like every music player: a few seconds in, "previous" restarts
    // this ayah; at the very start it steps back one ayah.
    const startPaused = !intentRef.current;
    if (progress.current > 3 || (itemIndex === 0 && ayah === itemFrom(queue[0]))) {
      startAtRef.current(itemIndex, ayah, false, startPaused);
      return;
    }
    if (reciter.surahAudio && itemIndex > 0) {
      startAtRef.current(itemIndex - 1, itemFrom(queue[itemIndex - 1]), false, startPaused);
    } else if (ayah > itemFrom(queue[itemIndex])) {
      startAtRef.current(itemIndex, ayah - 1, false, startPaused);
    } else if (itemIndex > 0) {
      startAtRef.current(itemIndex - 1, itemTo(queue[itemIndex - 1]), false, startPaused);
    }
  }, [ayah, itemIndex, progress.current, queue, reciter.surahAudio]);

  /** Seek anywhere in the whole playlist/surah timeline: the slider maps
   *  to an ayah, and the remainder of the drag maps inside it. */
  const seekTimeline = useCallback((fraction: number) => {
    // Whole-surah voice: the slider is this surah file itself.
    if (findReciter(stateRef.current.reciterId)?.surahAudio
      && playerRef.current && progress.duration > 0) {
      clearSwapTimer();
      const seekPlayer = playerRef.current;
      const target = Math.min(progress.duration - 0.5, Math.max(0, fraction * progress.duration));
      seekPlayer.seekTo(target).then(() => {
        applyProgress(
          `${stateRef.current.itemIndex}:${stateRef.current.ayah}:${stateRef.current.reciterId}`,
          target, progress.duration, true);
        if (lockMetadataRef.current) activateLockScreen(seekPlayer, lockMetadataRef.current);
      }).catch(() => {});
      return;
    }
    const q = stateRef.current.queue;
    const total = q.reduce((sum, x) => sum + itemAyahCount(x), 0);
    if (!total) return;
    let pos = Math.min(total - 0.001, Math.max(0, fraction * total));
    for (let i = 0; i < q.length; i++) {
      const count = itemAyahCount(q[i]);
      if (pos < count) {
        const ayahOffset = Math.floor(pos);
        const within = pos - ayahOffset;
        const targetAyah = itemFrom(q[i]) + ayahOffset;
        if (i === stateRef.current.itemIndex && targetAyah === stateRef.current.ayah
          && playerRef.current && progress.duration > 0) {
          clearSwapTimer();
          const seekPlayer = playerRef.current;
          seekPlayer.seekTo(within * progress.duration).then(() => {
            applyProgress(
              `${i}:${targetAyah}:${stateRef.current.reciterId}`,
              within * progress.duration, progress.duration, true);
            if (lockMetadataRef.current) {
              activateLockScreen(seekPlayer, lockMetadataRef.current);
            }
          }).catch(() => {});
        } else {
          startAtRef.current(i, targetAyah, false, !intentRef.current);
        }
        return;
      }
      pos -= count;
    }
  }, [applyProgress, clearSwapTimer, progress.duration]);

  const goNextSurah = useCallback(() => {
    if (itemIndex + 1 < queue.length) startAtRef.current(itemIndex + 1, itemFrom(queue[itemIndex + 1]), false, !intentRef.current);
    else if (item && item.surah < 114) router.replace(`/now-playing?surah=${item.surah + 1}` as never);
  }, [item, itemIndex, queue, router]);

  const goPrevSurah = useCallback(() => {
    if (itemIndex > 0) startAtRef.current(itemIndex - 1, itemFrom(queue[itemIndex - 1]), false, !intentRef.current);
    else if (item && item.surah > 1) router.replace(`/now-playing?surah=${item.surah - 1}` as never);
  }, [item, itemIndex, queue, router]);

  const minimize = useCallback(() => {
    minimizedRef.current = true;
    ensurePlaybackAudioMode(true).catch(() => {});
    if (playerRef.current) {
      setPlayerSession({
        key: queueKey, player: playerRef.current, prefetch: prefetchRef.current,
        itemIndex: stateRef.current.itemIndex, ayah: stateRef.current.ayah,
        queueSurahs: stateRef.current.queue.map(x => x.surah),
        reciterId: playingReciterRef.current ?? settingsReciterRef.current,
        playing: intentRef.current,
        lockMetadata: lockMetadataRef.current ?? undefined,
        stopTicker,
        onStatus: getPlayerSession()?.onStatus,
      });
      if (lockMetadataRef.current) {
        activateLockScreen(playerRef.current, lockMetadataRef.current);
      }
    }
    publishMini(intentRef.current);
    if (router.canGoBack()) router.back(); else router.replace('/');
  }, [publishMini, queueKey, router, stopTicker]);

  if (!item) {
    return (
      <View style={[s.screen, { backgroundColor: colors.bg, paddingTop: insets.top + space.xxl }]}>
        <Text style={[s.emptyTitle, { color: colors.text }]}>Nothing to play</Text>
        <Text style={[s.emptySub, { color: colors.muted }]}>
          This playlist could not be found. Head back and choose another.
        </Text>
        <PressScale onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          accessibilityLabel="Go back" style={[s.emptyBtn, { backgroundColor: colors.primary }]}>
          <Text style={[s.emptyBtnText, { color: colors.onPrimary }]}>Go Back</Text>
        </PressScale>
      </View>
    );
  }

  const ayahFraction = progress.duration > 0
    ? Math.min(1, progress.current / progress.duration) : 0;
  const surahMode = !!reciter.surahAudio;
  const queueFraction = surahMode ? ayahFraction
    : totalAyahs > 0
      ? Math.min(1, (queuePosition - 1 + ayahFraction) / totalAyahs) : 0;
  // Elapsed/total from measured ayah durations where known and the
  // measured average where not. Completed ayahs contribute their
  // real duration, so the clock ticks with progress.current and
  // never stalls or rewinds as the estimate improves.
  const knownDurations = [...durationsRef.current.values()];
  const avgAyah = knownDurations.length
    ? knownDurations.reduce((a, b) => a + b, 0) / knownDurations.length
    : (progress.duration || 6);
  let knownBefore = 0; let unknownBefore = 0;
  let knownTotal = 0; let unknownTotal = 0;
  queue.forEach((q, qi) => {
    for (let ayahNo = itemFrom(q); ayahNo <= itemTo(q); ayahNo++) {
      const d = durationsRef.current.get(`${qi}:${ayahNo}`);
      const before = qi < itemIndex || (qi === itemIndex && ayahNo < ayah);
      if (d) { knownTotal += d; if (before) knownBefore += d; }
      else { unknownTotal++; if (before) unknownBefore++; }
    }
  });
  const totalSeconds = surahMode ? progress.duration
    : knownTotal + unknownTotal * avgAyah;
  const elapsedSeconds = scrub !== null
    ? scrub * totalSeconds
    : surahMode ? progress.current
      : knownBefore + unknownBefore * avgAyah + progress.current;

  return (
    <LinearGradient colors={[palette[0], palette[1]]} start={{ x: 0, y: 0 }} end={{ x: 0.3, y: 1 }}
      style={s.screen}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + space.md,
          paddingBottom: insets.bottom + 148,
          paddingHorizontal: space.gutter,
        }}
        showsVerticalScrollIndicator={false}>
        <Stack.Screen options={{
          title: 'Now Playing', headerShown: false,
        }} />
        <View style={s.topRow}>
          <PressScale
            onPress={minimize}
            accessibilityLabel="Minimise to mini player" hitSlop={8} style={s.iconBtn}>
            <Icon name="chevron.down" size={20} color="#FFFFFF" weight="semibold" solid />
          </PressScale>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text maxFontSizeMultiplier={1.3} style={s.eyebrow}>
              {playlist ? 'Your Playlist' : 'Now Playing'}
            </Text>
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={s.topTitle}>
              {playlist ? playlistDisplayTitle(playlist) : item.name}
            </Text>
          </View>
          {!playlist && (
            <PressScale
              onPress={toggleContinueNext}
              accessibilityLabel={continueNext
                ? 'Continue to next surah on' : 'Continue to next surah off'}
              accessibilityHint="When this surah ends, recitation carries on into the next surah"
              selected={continueNext} hitSlop={8} style={s.iconBtn}>
              <Icon name="forward.end.fill" size={17}
                color={continueNext ? palette[2] : 'rgba(255,255,255,0.65)'}
                weight="semibold" solid />
            </PressScale>
          )}
          <PressScale
            onPress={() => {
              const next = !repeat;
              setRepeat(next);
              // Repeating a single surah means this surah, not the
              // next one continuous playback had queued behind it.
              if (next && !playlist) {
                setQueue(q => (q.length > itemIndex + 1 ? q.slice(0, itemIndex + 1) : q));
              }
            }}
            accessibilityLabel={repeat ? 'Repeat queue on' : 'Repeat queue off'}
            selected={repeat} hitSlop={8} style={s.iconBtn}>
            <Icon name="repeat" size={19}
              color={repeat ? palette[2] : 'rgba(255,255,255,0.65)'} weight="semibold" solid />
          </PressScale>
        </View>

        <View style={s.artWrap}>
          {playlist
            ? <PlaylistCover playlist={playlist} height={300} radius={0} />
            : <MosqueArtwork palette={palette} seed={`surah-${item.surah}`} height={300} />}
          {!!item.arabic && (
            <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
              style={[arabicText(40), s.artArabic]}>{item.arabic}</Text>
          )}
        </View>

        <View style={s.titleBlock}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.35}
            numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={s.surahName}>
            {item.name}
          </Text>
          <Text maxFontSizeMultiplier={1.4} numberOfLines={1} style={s.reciterLine}>
            {reciter.label} · {surahMode ? 'Whole surah' : `Ayah ${ayah} of ${itemTo(item)}`}
          </Text>
          <Text maxFontSizeMultiplier={1.4} style={s.queueLine}>
            {finished
              ? 'Queue complete — may it be accepted'
              : switchingTo
                ? `Switching to ${findReciter(switchingTo)?.label ?? 'new voice'} — recitation keeps playing`
              : buffering && playing
                ? 'Loading recitation…'
              : surahMode
                ? `Whole-surah audio · ${itemTo(item)} ayahs`
              : playlist
                ? `Ayah ${queuePosition} of ${totalAyahs} in this playlist`
                : continueNext && queue[itemIndex + 1]
                  ? `Continues into ${queue[itemIndex + 1].name}`
                  : `Ayah ${ayah} of ${itemTo(item)} in this surah`}
          </Text>
        </View>

        {!!error && (
          <View accessibilityRole="alert" style={s.errorBox}>
            <Icon name="wifi.slash" size={16} color={palette[2]} weight="semibold" />
            <Text maxFontSizeMultiplier={1.4} style={s.errorText}>{error}</Text>
          </View>
        )}

        <View style={s.progressBlock}>
          <Slider
            value={scrub !== null ? scrub : queueFraction}
            minimumValue={0} maximumValue={1}
            minimumTrackTintColor={palette[2]}
            maximumTrackTintColor="rgba(255,255,255,0.25)"
            thumbTintColor={palette[2]}
            thumbSize={18}
            onValueChange={v => setScrub(v)}
            onSlidingComplete={v => { haptic('selection'); setScrub(null); seekTimeline(v); }}
            accessibilityLabel={`Whole ${playlist ? 'playlist' : 'surah'} timeline. Ayah ${queuePosition} of ${totalAyahs}. Drag to seek.`}
            style={{ height: 36 }}
          />
          <View style={s.timeRow}>
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={[s.timeText, s.timeSide]}>{fmtTime(elapsedSeconds)}</Text>
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={[s.timeText, s.timeCenter]}>
              {surahMode ? 'Whole surah' : `Ayah ${ayah}`}{progress.duration > 0
                ? ` · ${fmtTime(progress.current)} / ${fmtTime(progress.duration)}`
                : buffering && playing ? ' · loading' : ''}
            </Text>
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={[s.timeText, s.timeSide, s.timeRight]}>
              -{fmtTime(Math.max(0, totalSeconds - elapsedSeconds))}
            </Text>
          </View>
        </View>

        <View style={s.controls}>
          <PressScale onPress={goPrevSurah} accessibilityLabel="Previous surah"
            hitSlop={8} style={s.surahBtn}>
            <Icon name="backward.end.fill" size={20} color="rgba(255,255,255,0.8)" weight="semibold" solid />
          </PressScale>
          <PressScale onPress={goPrevious} accessibilityLabel={surahMode ? "Previous surah" : "Previous ayah"}
            hitSlop={8} style={s.sideBtn}>
            <Icon name="backward.fill" size={30} color="#FFFFFF" weight="semibold" solid />
          </PressScale>
          <PressScale onPress={togglePlay}
            accessibilityLabel={finished ? 'Play again' : playing ? 'Pause' : 'Play'}
            busy={buffering && playing}
            style={[s.playBtn, { backgroundColor: palette[2] }]}>
            {/* The icon is intent only. Loading is words under the
                title, never a spinner stuck on this button. */}
            <Icon name={playing ? 'pause.fill' : 'play.fill'} size={34}
              color={palette[1]} weight="bold" solid />
          </PressScale>
          <PressScale onPress={goNext} accessibilityLabel={surahMode ? "Next surah" : "Next ayah"}
            hitSlop={8} style={s.sideBtn}>
            <Icon name="forward.fill" size={30} color="#FFFFFF" weight="semibold" solid />
          </PressScale>
          <PressScale onPress={goNextSurah} accessibilityLabel="Next surah"
            hitSlop={8} style={s.surahBtn}>
            <Icon name="forward.end.fill" size={20} color="rgba(255,255,255,0.8)" weight="semibold" solid />
          </PressScale>
        </View>

        <View style={s.actionRow}>
          <PressScale
            onPress={() => router.push(`/surah/${item.surah}?ayah=${ayah}`)}
            accessibilityLabel={`Read ${item.name} from ayah ${ayah}`}
            style={s.actionBtn}>
            <Icon name="book" size={16} color="#FFFFFF" weight="semibold" />
            <Text maxFontSizeMultiplier={1.3} style={s.actionText}>Read Along</Text>
          </PressScale>
          <PressScale onPress={() => router.push(
            playlist ? `/playlists/${playlist.id}` : '/reciters')}
            accessibilityLabel={`Reciter ${reciter.label}. Choose reciter`}
            style={s.actionBtn}>
            <ReciterAvatar id={reciter.id} label={reciter.label} arabic={reciter.arabic} photo={reciter.photo} focus={reciter.photoFocus} size={28} />
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={s.actionTextMuted}>
              {reciter.label}
            </Text>
          </PressScale>
        </View>

        <Text accessibilityRole="header" maxFontSizeMultiplier={1.4} style={s.queueHeader}>
          Up Next
        </Text>
        <View style={s.queueCard}>
          {queue.map((q, i) => {
            const active = i === itemIndex;
            return (
              <Pressable key={`${q.surah}-${itemFrom(q)}-${i}`}
                onPress={() => { if (!active) startAtRef.current(i, itemFrom(q), false, !intentRef.current); }}
                accessibilityRole="button"
                accessibilityLabel={`${active ? 'Now playing, ' : 'Play '}${q.name}, ${itemMeta(q)}`}
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [
                  s.queueRow,
                  i < queue.length - 1 && s.queueRowBorder,
                  pressed && { backgroundColor: 'rgba(255,255,255,0.06)' },
                ]}>
                <View style={[s.queueIndex, active && { backgroundColor: palette[2] }]}>
                  {active ? (
                    <Icon name={playing ? 'waveform' : 'pause.fill'} size={14}
                      color={palette[1]} weight="bold" solid />
                  ) : (
                    <Text maxFontSizeMultiplier={1.2} style={s.queueIndexText}>{i + 1}</Text>
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
                    style={[s.queueName, active && { color: palette[2] }]}>{q.name}</Text>
                  <Text maxFontSizeMultiplier={1.4} numberOfLines={1} style={s.queueMeta}>
                    {itemMeta(q)}{q.note ? ` · ${q.note}` : ''}
                  </Text>
                </View>
                {!!q.arabic && (
                  <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
                    style={[arabicText(20), s.queueArabic]}>{q.arabic}</Text>
                )}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  emptyTitle: { ...type.title, textAlign: 'center' },
  emptySub: { ...type.subhead, lineHeight: 22, textAlign: 'center', marginTop: space.md, paddingHorizontal: space.xxl },
  emptyBtn: {
    alignSelf: 'center', marginTop: space.xl, borderRadius: radius.card,
    paddingHorizontal: space.xxl, paddingVertical: space.md, minHeight: 52, justifyContent: 'center',
  },
  emptyBtnText: { fontSize: 16, fontWeight: '600' },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  iconBtn: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  eyebrow: {
    ...type.caption, color: 'rgba(255,255,255,0.6)',
    textTransform: 'uppercase', letterSpacing: 1.2,
  },
  topTitle: { fontSize: 16, fontWeight: '700', color: '#FFFFFF', marginTop: 1 },
  artWrap: { marginTop: space.lg, borderRadius: radius.xl, overflow: 'hidden' },
  artArabic: {
    position: 'absolute', top: space.lg, left: 0, right: 0,
    textAlign: 'center', color: 'rgba(255,255,255,0.92)',
  },
  titleBlock: { alignItems: 'center', marginTop: space.xl, paddingHorizontal: space.sm },
  surahName: { fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.5, color: '#FFFFFF' },
  reciterLine: { ...type.callout, color: 'rgba(255,255,255,0.82)', marginTop: space.sm },
  queueLine: { ...type.footnote, color: 'rgba(255,255,255,0.55)', marginTop: space.xs, fontVariant: ['tabular-nums'] },
  errorBox: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg,
    backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.card,
    paddingHorizontal: space.lg, paddingVertical: space.lg,
  },
  errorText: { ...type.subhead, color: '#FFFFFF', flex: 1 },
  progressBlock: { marginTop: space.xl },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, marginTop: space.xs },
  timeText: { ...type.footnote, color: 'rgba(255,255,255,0.65)', fontVariant: ['tabular-nums'] },
  timeSide: { minWidth: 52, flexShrink: 0 },
  timeCenter: { flex: 1, textAlign: 'center' },
  timeRight: { textAlign: 'right' },
  controls: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 10, marginTop: space.lg,
  },
  sideBtn: { width: 52, height: 60, alignItems: 'center', justifyContent: 'center' },
  surahBtn: { width: 40, height: 56, alignItems: 'center', justifyContent: 'center' },
  playBtn: {
    position: 'relative',
    width: 72, height: 72, borderRadius: 36,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000000', shadowOpacity: 0.35, shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  actionRow: { flexDirection: 'row', gap: space.md, marginTop: space.xl },
  actionBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: space.sm, minHeight: 52, borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.08)', paddingHorizontal: space.md,
  },
  actionText: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
  actionTextMuted: { fontSize: 15, fontWeight: '600', color: 'rgba(255,255,255,0.75)', flexShrink: 1 },
  queueHeader: {
    ...type.caption, color: 'rgba(255,255,255,0.6)', textTransform: 'uppercase',
    letterSpacing: 1.2, marginTop: space.xxxl, marginBottom: space.sm,
  },
  queueCard: {
    borderRadius: radius.card, overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.12)',
  },
  queueRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 62,
  },
  queueRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  queueIndex: {
    width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  queueIndexText: { fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.75)', fontVariant: ['tabular-nums'] },
  queueName: { fontSize: 16, fontWeight: '600', color: '#FFFFFF' },
  queueMeta: { ...type.footnote, color: 'rgba(255,255,255,0.55)', marginTop: 2 },
  queueArabic: { color: 'rgba(255,255,255,0.85)' },
});
