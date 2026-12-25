import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import Slider from '@react-native-community/slider';
import { claimAudio, getPlayerSession, IS_REAL_BUILD, killPlayer, setMiniPlayer, setPlayerSession, tunePlayer } from '../src/playback';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Mask, Path, Rect, Stop } from 'react-native-svg';
import { audioUrl } from '../src/api';
import { BUNDLED_SURAHS } from '../src/surahMeta';
import { friendlyMessage } from '../src/net';
import {
  globalAyah, itemAyahCount, itemFrom, itemMeta, itemTo, mixById,
  type MixItem,
} from '../src/mixes';
import { RECITERS } from '../src/reciters';
import { useStore } from '../src/store';
import { arabicText, haptic, Icon, PatternWatermark, PressScale, ReciterAvatar } from '../src/ui';
import { radius, space, type } from '../src/theme';

/* ------------------------------------------------------------------ */
/* Drawn artwork — ALQIRAA's own mosque scene, in code.                */
/*                                                                     */
/* A pointed arch framing a domed mosque with two minarets, a         */
/* crescent and a seeded star field, all vector shapes in the         */
/* logo-green family. No copied or hotlinked imagery anywhere: the    */
/* same component paints the home mix cards, the mix screen hero      */
/* and this player, tinted per mix so each queue has its own night.   */
/* ------------------------------------------------------------------ */

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Deterministic star field — same mix, same sky, every launch. */
function stars(seed: string, count: number) {
  let state = hashSeed(seed) || 1;
  const next = () => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
  return Array.from({ length: count }, () => ({
    x: 16 + next() * 368,
    y: 12 + next() * 150,
    r: 0.7 + next() * 1.5,
    o: 0.25 + next() * 0.65,
  }));
}

const archWindow = (x: number, y: number, w: number, h: number) =>
  `M${x},${y} L${x},${y - h + w / 2} Q${x + w / 2},${y - h - w / 2} ${x + w},${y - h + w / 2} L${x + w},${y} Z`;

export const MosqueArtwork = memo(function MosqueArtwork({
  palette, seed, height,
}: {
  palette: [string, string, string]; seed: string; height: number;
}) {
  const [deep, deeper, accent] = palette;
  const gid = useMemo(() => `sky${hashSeed(seed) % 100000}`, [seed]);
  const starField = useMemo(() => stars(seed, height < 150 ? 12 : 24), [seed, height]);
  const silhouette = '#02120B';
  return (
    <View pointerEvents="none" accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height, borderRadius: radius.xl, overflow: 'hidden' }}>
      <Svg width="100%" height="100%" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <SvgGradient id={gid} x1="0" y1="0" x2="0.3" y2="1">
            <Stop offset="0" stopColor={deep} />
            <Stop offset="1" stopColor={deeper} />
          </SvgGradient>
          <Mask id={`${gid}crescent`}>
            <Rect x="0" y="0" width="400" height="300" fill="#FFFFFF" />
            <Circle cx="330" cy="52" r="17" fill="#000000" />
          </Mask>
        </Defs>
        <Rect x="0" y="0" width="400" height="300" fill={`url(#${gid})`} />
        {starField.map((star, i) => (
          <Circle key={i} cx={star.x} cy={star.y} r={star.r} fill="#FFFFFF" opacity={star.o} />
        ))}
        {/* Crescent */}
        <Circle cx="322" cy="58" r="19" fill={accent} opacity={0.95} mask={`url(#${gid}crescent)`} />
        {/* Pointed-arch frame, double-ruled like a mihrab niche */}
        <Path d="M34,300 L34,150 Q34,66 200,20 Q366,66 366,150 L366,300"
          fill="none" stroke={accent} strokeWidth={1.6} opacity={0.55} />
        <Path d="M48,300 L48,154 Q48,80 200,36 Q352,80 352,154 L352,300"
          fill="none" stroke={accent} strokeWidth={0.9} opacity={0.3} />

        {/* Minarets */}
        {[64, 326].map(x => (
          <React.Fragment key={x}>
            <Rect x={x} y={128} width={10} height={172} fill={silhouette} />
            <Rect x={x - 4} y={158} width={18} height={7} rx={2} fill={silhouette} />
            <Rect x={x - 4} y={196} width={18} height={7} rx={2} fill={silhouette} />
            <Path d={`M${x - 5},128 L${x + 5},96 L${x + 15},128 Z`} fill={silhouette} />
            <Rect x={x + 4.2} y={82} width={1.6} height={16} fill={accent} opacity={0.9} />
            <Circle cx={x + 5} cy={79} r={3.4} fill={accent} opacity={0.95} />
            <Path d={archWindow(x + 2.5, 150, 5, 12)} fill={accent} opacity={0.9} />
            <Path d={archWindow(x + 2.5, 188, 5, 12)} fill={accent} opacity={0.65} />
          </React.Fragment>
        ))}

        {/* Side domes */}
        {[118, 282].map(cx => (
          <React.Fragment key={cx}>
            <Path d={`M${cx - 30},238 C${cx - 30},208 ${cx - 14},196 ${cx},182 C${cx + 14},196 ${cx + 30},208 ${cx + 30},238 Z`}
              fill={silhouette} />
            <Rect x={cx - 0.8} y={166} width={1.6} height={18} fill={accent} opacity={0.9} />
            <Circle cx={cx} cy={163} r={3} fill={accent} opacity={0.95} />
          </React.Fragment>
        ))}

        {/* Central dome */}
        <Path d="M138,240 C138,188 168,162 200,128 C232,162 262,188 262,240 Z" fill={silhouette} />
        <Rect x={199.1} y={104} width={1.8} height={26} fill={accent} />
        <Circle cx={200} cy={100} r={4.6} fill={accent} />
        <Circle cx={200} cy={100} r={9} fill="none" stroke={accent} strokeWidth={1} opacity={0.45} />

        {/* Prayer hall */}
        <Rect x={82} y={236} width={236} height={64} fill={silhouette} />
        <Rect x={82} y={236} width={236} height={3} fill={accent} opacity={0.5} />
        {[98, 128, 158, 230, 260, 290].map(x => (
          <Path key={x} d={archWindow(x, 292, 12, 34)} fill={accent} opacity={0.88} />
        ))}
        {/* Doorway */}
        <Path d={archWindow(186, 300, 28, 58)} fill={accent} opacity={0.95} />
        <Path d={archWindow(191, 300, 18, 48)} fill={deeper} opacity={0.85} />
        {/* Ground line */}
        <Rect x={0} y={298.5} width={400} height={1.5} fill={accent} opacity={0.4} />
      </Svg>
      <PatternWatermark color={accent} opacity={0.05} size={64} />
    </View>
  );
});

/* ------------------------------------------------------------------ */
/* Full-screen player                                                  */
/*                                                                     */
/* Plays a queue of surahs / ayah ranges ayah by ayah through the     */
/* same per-ayah recitation as the reader, in the reciter last        */
/* selected in settings. Entry points: a Made For You mix             */
/* (?mix=sleep&start=1) or a single surah (?surah=36&ayah=1).          */
/* ------------------------------------------------------------------ */

const fmtTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function NowPlaying() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, settings, recordAyahsRead } = useStore();
  const params = useLocalSearchParams<{
    mix?: string; surah?: string; start?: string; ayah?: string;
  }>();

  const mix = mixById(params.mix);
  const singleSurah = !mix && params.surah
    ? Math.min(114, Math.max(1, Number(params.surah) || 1)) : null;

  const singleName = singleSurah
    ? BUNDLED_SURAHS.find(s => s.number === singleSurah) : undefined;
  const queue: MixItem[] = useMemo(() => {
    if (mix) return mix.items;
    if (singleSurah) {
      return [{
        surah: singleSurah,
        name: singleName?.englishName ?? `Surah ${singleSurah}`,
        arabic: singleName?.name ?? '',
      }];
    }
    return [];
  }, [mix, singleSurah, singleName]);

  const queueKey = mix ? `mix:${mix.id}` : `surah:${singleSurah ?? 0}`;
  const palette: [string, string, string] = mix?.palette
    ?? [colors.heroFrom, colors.heroTo, colors.heroGold];
  const reciter = RECITERS.find(r => r.id === settings.reciter) ?? RECITERS[0];

  const startIndex = Math.min(
    Math.max(0, Number(params.start) || 0), Math.max(0, queue.length - 1));
  const [itemIndex, setItemIndex] = useState(startIndex);
  const [ayah, setAyah] = useState(() => {
    const first = queue[startIndex];
    const wanted = Number(params.ayah) || 0;
    return first && wanted >= itemFrom(first) && wanted <= itemTo(first)
      ? wanted : (first ? itemFrom(first) : 1);
  });
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [finished, setFinished] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState({ current: 0, duration: 0 });
  const [scrub, setScrub] = useState<number | null>(null);
  const minimizedRef = useRef(false);
  const durationsRef = useRef<number[]>([]);

  const item = queue[itemIndex];
  const totalAyahs = queue.reduce((sum, q) => sum + itemAyahCount(q), 0);
  const ayahsBefore = queue.slice(0, itemIndex)
    .reduce((sum, q) => sum + itemAyahCount(q), 0);
  const queuePosition = item ? ayahsBefore + (ayah - itemFrom(item)) + 1 : 0;

  const playerRef = useRef<AudioPlayer | null>(null);
  // Gapless pool: next three ayahs buffering ahead, keyed by position.
  const prefetchRef = useRef<Map<string, AudioPlayer>>(new Map());
  const finishedPlayerRef = useRef<AudioPlayer | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef({ itemIndex, ayah, repeat, queue, reciterId: reciter.id });
  stateRef.current = { itemIndex, ayah, repeat, queue, reciterId: reciter.id };
  const startAtRef = useRef<(i: number, a: number) => void>(() => {});

  const stopPlayer = useCallback(() => {
    if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
    try {
      playerRef.current?.pause();
      if (IS_REAL_BUILD) {
        playerRef.current?.clearLockScreenControls();
      }
    } catch { /* already gone */ }
    playerRef.current?.remove();
    playerRef.current = null;
    prefetchRef.current.forEach(pl => { try { pl.remove(); } catch { /* noop */ } });
    prefetchRef.current.clear();
    setPlaying(false);
    setBuffering(false);
    if (getPlayerSession()?.player === playerRef.current) setPlayerSession(null);
  }, []);

  const failCalmly = useCallback((e: unknown) => {
    stopPlayer();
    setError(friendlyMessage(e,
      'Recitation could not load just now. Check your connection and tap play to try again.'));
  }, [stopPlayer]);

  /** The (item, ayah) after this one, or null at the end of the queue. */
  const nextPosition = useCallback((i: number, a: number, wrap: boolean) => {
    const q = stateRef.current.queue;
    const current = q[i];
    if (!current) return null;
    if (a < itemTo(current)) return { i, a: a + 1 };
    if (i + 1 < q.length) return { i: i + 1, a: itemFrom(q[i + 1]) };
    return wrap && q.length > 0 ? { i: 0, a: itemFrom(q[0]) } : null;
  }, []);


  const handleStatus = useCallback((i: number, clampedAyah: number, player: AudioPlayer, status: any) => {
    const target = stateRef.current.queue[i];
    if (!target) return;
    if (status.error) { failCalmly(new Error('network request failed')); return; }
    if (status.isLoaded) {
      if (watchdogRef.current) { clearTimeout(watchdogRef.current); watchdogRef.current = null; }
      setBuffering(!!status.isBuffering);
      setProgress({ current: status.currentTime ?? 0, duration: status.duration ?? 0 });
      if (status.duration > 0) durationsRef.current.push(status.duration);
    }
    const earlySwap = !status.didJustFinish && status.isLoaded
      && status.duration > 1.5
      && (status.currentTime ?? 0) >= status.duration - 0.25
      && !!nextPosition(i, clampedAyah, stateRef.current.repeat);
    if ((!status.didJustFinish && !earlySwap) || finishedPlayerRef.current === player) return;
    finishedPlayerRef.current = player;
    recordAyahsRead(target.surah, [clampedAyah], status.duration ?? 0);
    const next = nextPosition(i, clampedAyah, stateRef.current.repeat);
    if (next) {
      startAtRef.current(next.i, next.a);
    } else {
      stopPlayer();
      setFinished(true);
      setProgress(p => ({ current: p.duration, duration: p.duration }));
    }
  }, [failCalmly, nextPosition, recordAyahsRead, stopPlayer]);
  const handleStatusRef = useRef(handleStatus);
  handleStatusRef.current = handleStatus;

  const startAt = useCallback((i: number, a: number) => {
    const { queue: q, reciterId } = stateRef.current;
    const target = q[i];
    if (!target) return;
    const clampedAyah = Math.min(itemTo(target), Math.max(itemFrom(target), a));
    const key = `${i}:${clampedAyah}:${reciterId}`;
    const uri = audioUrl(reciterId, globalAyah(target.surah, clampedAyah));

    let player: AudioPlayer;
    const pooled = prefetchRef.current.get(key);
    if (pooled) {
      player = pooled;
      prefetchRef.current.delete(key);
    } else {
      prefetchRef.current.forEach(pl => { try { pl.remove(); } catch { /* noop */ } });
      prefetchRef.current.clear();
      player = tunePlayer(createAudioPlayer({ uri }, { updateInterval: 100 }));
    }
    killPlayer(playerRef.current);
    playerRef.current = player;
    finishedPlayerRef.current = null;
    setItemIndex(i);
    setAyah(clampedAyah);
    setError(null);
    setFinished(false);
    setPlaying(true);
    setBuffering(true);
    setProgress({ current: 0, duration: 0 });

    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = setTimeout(() => {
      if (playerRef.current === player) {
        failCalmly(new Error('network request failed'));
      }
    }, 15000);

    try {
      if (IS_REAL_BUILD) {
        player.setActiveForLockScreen(true, {
          title: `${target.name} · Ayah ${clampedAyah}`,
          artist: RECITERS.find(r => r.id === reciterId)?.label ?? 'ALQIRAA',
          albumTitle: mix?.title ?? 'ALQIRAA',
        });
      }
    } catch { /* lock screen is a real-build surface; playback continues */ }

    // Preload the next three ayahs so the queue flows gaplessly.
    {
      const upcomingKeys: string[] = [];
      let cursor: { i: number; a: number } | null = { i, a: clampedAyah };
      for (let k = 0; k < 3 && cursor; k++) {
        cursor = nextPosition(cursor.i, cursor.a, stateRef.current.repeat);
        if (!cursor || (cursor.i === i && cursor.a === clampedAyah)) break;
        const cKey = `${cursor.i}:${cursor.a}:${reciterId}`;
        upcomingKeys.push(cKey);
        if (prefetchRef.current.has(cKey)) continue;
        const cItem = q[cursor.i];
        try {
          prefetchRef.current.set(cKey, tunePlayer(createAudioPlayer(
            { uri: audioUrl(reciterId, globalAyah(cItem.surah, cursor.a)) },
            { updateInterval: 100 })));
        } catch { /* loads on demand instead */ }
      }
      for (const [k2, pl] of [...prefetchRef.current]) {
        if (!upcomingKeys.includes(k2)) {
          try { pl.remove(); } catch { /* noop */ }
          prefetchRef.current.delete(k2);
        }
      }
    }

    player.addListener('playbackStatusUpdate', (status: any) => {
      if (playerRef.current !== player) return;
      const sess = getPlayerSession();
      if (sess && sess.player === player && sess.onStatus) sess.onStatus(status, i, clampedAyah, player);
      else handleStatusRef.current(i, clampedAyah, player, status);
    });
    setPlayerSession({
      key: queueKey, player, prefetch: prefetchRef.current,
      itemIndex: i, ayah: clampedAyah,
      onStatus: (status, si, sa, sp) => handleStatusRef.current(si, sa, sp, status),
    });
    claimAudio(() => killPlayer(player));
    try { player.play(); } catch (e) { failCalmly(e); }
  }, [failCalmly, mix?.title, nextPosition, queueKey, recordAyahsRead, stopPlayer]);
  startAtRef.current = startAt;

  // Autoplay the tapped queue once, and set the audio session the
  // same way the reader does (silent-mode + background in real builds).
  const startedRef = useRef(false);
  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground:
        IS_REAL_BUILD,
      interruptionMode: 'doNotMix',
    }).catch(() => {});
    if (!startedRef.current && queue.length > 0) {
      startedRef.current = true;
      const sess = getPlayerSession();
      if (sess && sess.key === queueKey && sess.player) {
        // Expand from mini-player: adopt the live player exactly
        // where it is — same ayah, same second, no restart.
        playerRef.current = sess.player;
        prefetchRef.current = sess.prefetch;
        sess.onStatus = (status, si, sa, sp) => handleStatusRef.current(si, sa, sp, status);
        setItemIndex(sess.itemIndex);
        setAyah(sess.ayah);
        setPlaying(!!sess.player.playing);
        setProgress({
          current: sess.player.currentTime ?? 0,
          duration: sess.player.duration ?? 0,
        });
        setMiniPlayer(null);
      } else {
        startAtRef.current(itemIndex, ayah);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue.length]);

  useEffect(() => () => {
    if (minimizedRef.current) return; // mini-player owns it now
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    try { playerRef.current?.pause(); } catch { /* noop */ }
    playerRef.current?.remove();
    prefetchRef.current.forEach(pl => { try { pl.remove(); } catch { /* noop */ } });
    prefetchRef.current.clear();
  }, []);

  const togglePlay = useCallback(() => {
    if (finished || error || !playerRef.current) {
      startAtRef.current(
        finished ? 0 : itemIndex,
        finished ? itemFrom(queue[0]) : ayah,
      );
      return;
    }
    if (playing) {
      playerRef.current.pause();
      setPlaying(false);
    } else {
      playerRef.current.play();
      setPlaying(true);
    }
  }, [ayah, error, finished, itemIndex, playing, queue]);

  const goNext = useCallback(() => {
    const next = nextPosition(itemIndex, ayah, repeat);
    if (next) startAtRef.current(next.i, next.a);
  }, [ayah, itemIndex, nextPosition, repeat]);

  const goPrevious = useCallback(() => {
    // Like every music player: a few seconds in, "previous" restarts
    // this ayah; at the very start it steps back one ayah.
    if (progress.current > 3 || (itemIndex === 0 && ayah === itemFrom(queue[0]))) {
      startAtRef.current(itemIndex, ayah);
      return;
    }
    if (ayah > itemFrom(queue[itemIndex])) {
      startAtRef.current(itemIndex, ayah - 1);
    } else if (itemIndex > 0) {
      startAtRef.current(itemIndex - 1, itemTo(queue[itemIndex - 1]));
    }
  }, [ayah, itemIndex, progress.current, queue]);

  /** Seek anywhere in the whole surah/mix timeline: the slider maps
   *  to an ayah, and the remainder of the drag maps inside it. */
  const seekTimeline = useCallback((fraction: number) => {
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
          playerRef.current.seekTo(within * progress.duration).catch(() => {});
        } else {
          startAtRef.current(i, targetAyah);
        }
        return;
      }
      pos -= count;
    }
  }, [progress.duration]);

  const goNextSurah = useCallback(() => {
    if (itemIndex + 1 < queue.length) startAtRef.current(itemIndex + 1, itemFrom(queue[itemIndex + 1]));
    else if (singleSurah && singleSurah < 114) router.replace(`/now-playing?surah=${singleSurah + 1}` as never);
  }, [itemIndex, queue, router, singleSurah]);

  const goPrevSurah = useCallback(() => {
    if (itemIndex > 0) startAtRef.current(itemIndex - 1, itemFrom(queue[itemIndex - 1]));
    else if (singleSurah && singleSurah > 1) router.replace(`/now-playing?surah=${singleSurah - 1}` as never);
  }, [itemIndex, queue, router, singleSurah]);

  const minimize = useCallback(() => {
    minimizedRef.current = true;
    if (playerRef.current) {
      setPlayerSession({
        key: queueKey, player: playerRef.current, prefetch: prefetchRef.current,
        itemIndex, ayah,
        onStatus: getPlayerSession()?.onStatus,
      });
    }
    const publish = (isPlaying: boolean) => setMiniPlayer({
      title: item?.name ?? 'ALQIRAA',
      subtitle: `${reciter.label} · Ayah ${ayah}`,
      playing: isPlaying,
      photo: reciter.photo, label: reciter.label, arabic: reciter.arabic,
      expandRoute: mix ? `/now-playing?mix=${mix.id}&start=${itemIndex}` : `/now-playing?surah=${item?.surah ?? 1}&ayah=${ayah}`,
      toggle: () => {
        const p = playerRef.current;
        if (!p) return;
        if (p.playing) { p.pause(); publish(false); } else { p.play(); publish(true); }
      },
      stop: () => { stopPlayer(); setMiniPlayer(null); },
    });
    publish(playing);
    if (router.canGoBack()) router.back(); else router.replace('/');
  }, [ayah, item, itemIndex, mix, playing, queueKey, reciter, router, stopPlayer]);

  if (!item) {
    return (
      <View style={[s.screen, { backgroundColor: colors.bg, paddingTop: insets.top + space.xxl }]}>
        <Text style={[s.emptyTitle, { color: colors.text }]}>Nothing to play</Text>
        <Text style={[s.emptySub, { color: colors.muted }]}>
          This mix could not be found. Head back and choose another.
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
  const queueFraction = totalAyahs > 0
    ? Math.min(1, (queuePosition - 1 + ayahFraction) / totalAyahs) : 0;
  const avgAyah = durationsRef.current.length
    ? durationsRef.current.reduce((a, b) => a + b, 0) / durationsRef.current.length
    : (progress.duration || 6);
  const totalSeconds = totalAyahs * avgAyah;
  const elapsedSeconds = scrub !== null ? scrub * totalSeconds : queueFraction * totalSeconds;

  return (
    <LinearGradient colors={[palette[0], palette[1]]} start={{ x: 0, y: 0 }} end={{ x: 0.3, y: 1 }}
      style={s.screen}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + space.md,
          paddingBottom: insets.bottom + space.xxxl,
          paddingHorizontal: space.gutter,
        }}
        showsVerticalScrollIndicator={false}>
        <View style={s.topRow}>
          <PressScale
            onPress={minimize}
            accessibilityLabel="Minimise to mini player" hitSlop={8} style={s.iconBtn}>
            <Icon name="chevron.down" size={20} color="#FFFFFF" weight="semibold" solid />
          </PressScale>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text maxFontSizeMultiplier={1.3} style={s.eyebrow}>
              {mix ? 'Made For You' : 'Now Playing'}
            </Text>
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={s.topTitle}>
              {mix?.title ?? item.name}
            </Text>
          </View>
          <PressScale
            onPress={() => setRepeat(r => !r)}
            accessibilityLabel={repeat ? 'Repeat queue on' : 'Repeat queue off'}
            selected={repeat} hitSlop={8} style={s.iconBtn}>
            <Icon name="repeat" size={19}
              color={repeat ? palette[2] : 'rgba(255,255,255,0.65)'} weight="semibold" solid />
          </PressScale>
        </View>

        <View style={s.artWrap}>
          <MosqueArtwork palette={palette} seed={mix?.id ?? `surah-${item.surah}`} height={300} />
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
            {reciter.label} · Ayah {ayah} of {itemTo(item)}
          </Text>
          <Text maxFontSizeMultiplier={1.4} style={s.queueLine}>
            {finished
              ? 'Queue complete — may it be accepted'
              : `Ayah ${queuePosition} of ${totalAyahs} in this ${mix ? 'mix' : 'surah'}`}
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
            accessibilityLabel={`Whole ${mix ? 'mix' : 'surah'} timeline. Ayah ${queuePosition} of ${totalAyahs}. Drag to seek.`}
            style={{ height: 36 }}
          />
          <View style={s.timeRow}>
            <Text maxFontSizeMultiplier={1.3} style={s.timeText}>{fmtTime(elapsedSeconds)}</Text>
            <Text maxFontSizeMultiplier={1.3} style={s.timeText}>
              Ayah {ayah} · {fmtTime(progress.current)} / {fmtTime(progress.duration)}
            </Text>
            <Text maxFontSizeMultiplier={1.3} style={s.timeText}>
              -{fmtTime(Math.max(0, totalSeconds - elapsedSeconds))}
            </Text>
          </View>
        </View>

        <View style={s.controls}>
          <PressScale onPress={goPrevSurah} accessibilityLabel="Previous surah"
            hitSlop={8} style={s.surahBtn}>
            <Icon name="backward.end.fill" size={20} color="rgba(255,255,255,0.8)" weight="semibold" solid />
          </PressScale>
          <PressScale onPress={goPrevious} accessibilityLabel="Previous ayah"
            hitSlop={8} style={s.sideBtn}>
            <Icon name="backward.fill" size={30} color="#FFFFFF" weight="semibold" solid />
          </PressScale>
          <PressScale onPress={togglePlay}
            accessibilityLabel={finished ? 'Play again' : playing ? 'Pause' : 'Play'}
            busy={buffering}
            style={[s.playBtn, { backgroundColor: palette[2] }]}>
            {buffering && playing ? (
              <ActivityIndicator color={palette[1]} size="small" />
            ) : (
              <Icon name={playing ? 'pause.fill' : 'play.fill'} size={34}
                color={palette[1]} weight="bold" solid />
            )}
          </PressScale>
          <PressScale onPress={goNext} accessibilityLabel="Next ayah"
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
          <View style={s.actionBtn} accessible
            accessibilityLabel={`Reciter ${reciter.label}, your last selected reciter`}>
            <ReciterAvatar id={reciter.id} label={reciter.label} arabic={reciter.arabic} photo={reciter.photo} size={28} />
            <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={s.actionTextMuted}>
              {reciter.label}
            </Text>
          </View>
        </View>

        <Text accessibilityRole="header" maxFontSizeMultiplier={1.4} style={s.queueHeader}>
          Up Next
        </Text>
        <View style={s.queueCard}>
          {queue.map((q, i) => {
            const active = i === itemIndex;
            return (
              <Pressable key={`${q.surah}-${itemFrom(q)}-${i}`}
                onPress={() => startAtRef.current(i, itemFrom(q))}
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
  controls: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: space.lg, marginTop: space.lg,
  },
  sideBtn: { width: 60, height: 60, alignItems: 'center', justifyContent: 'center' },
  surahBtn: { width: 44, height: 56, alignItems: 'center', justifyContent: 'center' },
  playBtn: {
    width: 80, height: 80, borderRadius: 40,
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
