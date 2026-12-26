import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput } from '../src/TText';
import {
  BackHandler, I18nManager, KeyboardAvoidingView, Platform, PanResponder, Pressable, ScrollView, Share, StyleSheet, Switch, View,
} from 'react-native';
import AsyncStorage from '../src/storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { createAudioPlayer, type AudioMetadata, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import Svg, { Polyline } from 'react-native-svg';
import {
  activateLockScreen, claimAudio, deactivateLockScreen, ensurePlaybackAudioMode,
  forgetAudioClaims, hasAudioClaim, killPlayer, nextAudioOwner,
  RECITATION_PLAYER_OPTIONS, tunePlayer,
} from '../src/playback';
import { useColors, useSettings } from '../src/store';
import { findReciter, reciterAudioUrl, reciterBitrate } from '../src/reciters';
import { globalAyah } from '../src/queue';
import { translate } from '../src/i18n';
import {
  AnimatedProgress, Chip, FadeIn, Group, haptic, Icon, PressScale,
  PrimaryButton, ScreenSub, SecondaryButton, SectionHeader,
} from '../src/ui';
import { ARABIC_FONT, radius, space, type as typeScale } from '../src/theme';
import {
  BADGES, KID_DUAS, KID_SURAHS, LETTERS, MAX_GAME_LEVEL, MAX_PROFILES,
  MAX_STARS, PRAYER_STEPS, contentStars, STORIES, WORD_CATEGORIES, WUDU_STEPS,
  dayKeyOf, emptyKidsState, findLetterRound, kidStars, memoryDeck,
  LETTER_SPEAK, SPEECH_LOCALE, SPEECH_RATES, chunkSentences, isClearVoice,
  missionForDay, missionStreak, pickVoice, quizQuestions, sanitiseKidsState,
  spokenWord, voicesForLanguage, wordsQuiz,
  type KidVoice, type KidsProgress, type KidsState, type MemoryCard,
} from '../src/kids';

/**
 * Kids mode (v58 rebuild) — a whole little world, not just the
 * alphabet: letter sounds, tracing, games, repeat-after-me,
 * daily mission, wudu & prayer steps, Arabic words, prophet
 * stories, quiz, certificate and a parent corner. Big colourful
 * targets, gentle encouragement, stars earned once per thing.
 * Nothing to buy, no ads, no chat, no links out, no account.
 * Progress (per child profile) stays on this device.
 *
 * Letter/word sounds use the device's own Arabic voice when it
 * has one; when it does not, we say so plainly and prompt a
 * grown-up to say it together — never a fake voice.
 */

const STORAGE_KEY = 'alqiraa:kids:v1';
const TILE_COLOURS = [
  '#087A4B', '#9A3412', '#1D4ED8', '#6D28D9',
  '#BE185D', '#0E7490', '#92400E', '#15803D',
];
type Mode = 'home' | 'letters' | 'trace' | 'games' | 'repeat' | 'steps'
  | 'words' | 'stories' | 'quiz' | 'parent';
type GameKind = 'find' | 'memory' | 'listen';

export default function Kids() {
  const colors = useColors();
  const { settings } = useSettings();
  const lang = settings.uiLanguage;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [state, setState] = useState<KidsState>(emptyKidsState);
  const loadedRef = useRef(false);
  const stateRef = useRef<KidsState>(emptyKidsState());
  const [mode, setMode] = useState<Mode>('home');
  const [gateOpen, setGateOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [selected, setSelected] = useState(0);
  const [playing, setPlaying] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const [arabicVoice, setArabicVoice] = useState<boolean | null>(null);
  const [deviceVoices, setDeviceVoices] = useState<KidVoice[]>([]);
  const voicesRef = useRef<KidVoice[]>([]);
  const speechGenRef = useRef(0);
  const playerRef = useRef<AudioPlayer | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownerRef = useRef(nextAudioOwner('kids'));
  const lockMetadataRef = useRef<AudioMetadata | null>(null);

  const profile = state.profiles.find(p => p.id === state.activeId) ?? state.profiles[0];
  const data = profile.progress;
  const stars = kidStars(data);
  const nextBadge = BADGES.find(b => stars < b.stars);
  const todayKey = dayKeyOf(new Date());
  const mission = missionForDay(todayKey);
  const missionDone = !!data.missionLog[todayKey];
  const streak = missionStreak(data, todayKey);

  const saveState = useCallback((next: KidsState) => {
    if (!loadedRef.current) return; // never overwrite saved progress pre-load
    stateRef.current = next;
    setState(next);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);
  const update = useCallback((fn: (p: KidsProgress) => KidsProgress) => {
    const cur = stateRef.current;
    saveState({
      ...cur,
      profiles: cur.profiles.map(p => p.id === cur.activeId
        ? { ...p, progress: fn(p.progress) } : p),
    });
  }, [saveState]);
  const award = useCallback((fn: (p: KidsProgress) => KidsProgress) => {
    haptic('success');
    update(fn);
  }, [update]);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then(raw => {
        if (!alive) return;
        const parsed = sanitiseKidsState(raw ? JSON.parse(raw) : null);
        loadedRef.current = true;
        stateRef.current = parsed;
        setState(parsed);
      })
      .catch(() => { loadedRef.current = true; });
    ensurePlaybackAudioMode(true).catch(() => {});
    Speech.getAvailableVoicesAsync()
      .then(voices => {
        if (!alive) return;
        voicesRef.current = voices as KidVoice[];
        setDeviceVoices(voices as KidVoice[]);
        setArabicVoice(voices.some(v => v.language?.toLowerCase().startsWith('ar')));
      })
      .catch(() => { if (alive) setArabicVoice(false); });
    return () => {
      alive = false;
      if (watchdogRef.current) clearTimeout(watchdogRef.current);
      if (repeatTimerRef.current) clearTimeout(repeatTimerRef.current);
      Speech.stop().catch(() => {});
      deactivateLockScreen(playerRef.current);
      killPlayer(playerRef.current);
      playerRef.current = null;
      forgetAudioClaims({ owner: ownerRef.current });
    };
  }, []);

  /* ---- speech: clearest device voice, child-clear delivery ----
   * v60 (Zakaria: the voice was unclear "AI voice"): pick the
   * highest-quality voice the phone has (enhanced/premium over
   * the compact default), natural pitch, slower rates, letter
   * name and example word as separate utterances with a pause,
   * stories sentence by sentence. Parent can choose voice and
   * speed in the parent corner. No voice = honest fallback. */
  const refreshVoices = useCallback(async (): Promise<KidVoice[]> => {
    try {
      const voices = await Speech.getAvailableVoicesAsync() as KidVoice[];
      voicesRef.current = voices;
      setDeviceVoices(voices);
      setArabicVoice(voices.some(v => v.language?.toLowerCase().startsWith('ar')));
      return voices;
    } catch { return voicesRef.current; }
  }, []);

  const stopSpeech = useCallback(() => {
    speechGenRef.current += 1;
    Speech.stop().catch(() => {});
  }, []);

  /** Speak utterances one at a time with a real pause between,
   *  so nothing overlaps or rushes. A new tap cancels the old. */
  const speakQueue = useCallback((
    parts: string[], voice: KidVoice, rate: number, gapMs: number,
  ) => {
    const gen = ++speechGenRef.current;
    Speech.stop().catch(() => {});
    const speakAt = (i: number) => {
      if (gen !== speechGenRef.current || i >= parts.length) return;
      Speech.speak(parts[i], {
        voice: voice.identifier,
        language: voice.language || undefined,
        rate, pitch: 1.0, volume: 1.0,
        onDone: () => {
          if (gen !== speechGenRef.current) return;
          if (i + 1 < parts.length) setTimeout(() => speakAt(i + 1), gapMs);
        },
        onError: () => {
          if (gen !== speechGenRef.current) return;
          if (i + 1 < parts.length) setTimeout(() => speakAt(i + 1), gapMs);
        },
      });
    };
    speakAt(0);
  }, []);

  const speakArabicParts = useCallback(async (
    parts: string[], kind: 'letter' | 'word', forceVoiceId?: string,
  ) => {
    if (!stateRef.current.soundOn && !forceVoiceId) return;
    let voices = voicesRef.current;
    if (!voices.length) voices = await refreshVoices();
    const voice = pickVoice(voices, SPEECH_LOCALE.ar,
      forceVoiceId ?? stateRef.current.voiceId);
    if (!voice) {
      setArabicVoice(false);
      setSpeechNotice('This phone has no Arabic voice, so say it together out loud.');
      haptic('selection');
      return;
    }
    setArabicVoice(true);
    setSpeechNotice(null);
    speakQueue(parts, voice,
      SPEECH_RATES[stateRef.current.speechSpeed][kind], 450);
  }, [refreshVoices, speakQueue]);

  const speakArabic = useCallback((text: string) => {
    void speakArabicParts([text], 'word');
  }, [speakArabicParts]);

  const speakLetter = useCallback((letter: string, word?: string) => {
    const name = LETTER_SPEAK[letter] ?? letter;
    // Name, pause, example word — two clear utterances, not one rush.
    void speakArabicParts(word ? [name, word] : [name], 'letter');
  }, [speakArabicParts]);

  const speakStory = useCallback(async (englishBody: string) => {
    if (!stateRef.current.soundOn) return;
    const tag = SPEECH_LOCALE[lang] ?? lang;
    let voices = voicesRef.current;
    if (!voices.length) voices = await refreshVoices();
    const voice = pickVoice(voices, tag, stateRef.current.storyVoiceId);
    if (!voice) {
      setSpeechNotice('This phone has no voice for this language, so read it together out loud.');
      return;
    }
    setSpeechNotice(null);
    speakQueue(chunkSentences(translate(lang, englishBody)), voice,
      SPEECH_RATES[stateRef.current.speechSpeed].story, 300);
  }, [lang, refreshVoices, speakQueue]);

  /* ---- recitation audio (single-player claim machinery) ---- */
  const stopAudio = useCallback(() => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    if (repeatTimerRef.current) clearTimeout(repeatTimerRef.current);
    deactivateLockScreen(playerRef.current);
    killPlayer(playerRef.current);
    playerRef.current = null;
    forgetAudioClaims({ owner: ownerRef.current });
    setPlaying(null);
    setPaused(false);
    setRepeatPlaying(false);
  }, []);

  const startPlayer = useCallback((
    uri: string, meta: AudioMetadata, onFinish: () => void, rate = 1,
  ): boolean => {
    stopAudio();
    setAudioNotice(null);
    let player: AudioPlayer;
    try {
      ensurePlaybackAudioMode().catch(() => {});
      player = tunePlayer(createAudioPlayer({ uri }, RECITATION_PLAYER_OPTIONS));
      if (rate !== 1) player.setPlaybackRate(rate, 'high');
    } catch {
      setAudioNotice('The recitation could not start. Try again in a moment.');
      return false;
    }
    playerRef.current = player;
    lockMetadataRef.current = meta;
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = setTimeout(() => {
      if (playerRef.current !== player || !hasAudioClaim(player)) return;
      stopAudio();
      setAudioNotice('The recitation could not load — you may be offline. Letters and duas still work.');
    }, 15000);
    player.addListener('playbackStatusUpdate', (status: {
      isLoaded?: boolean; didJustFinish?: boolean; error?: string | null;
    }) => {
      if (playerRef.current !== player) return;
      if (status.error) {
        stopAudio();
        setAudioNotice('The recitation could not load — you may be offline. Letters and duas still work.');
        return;
      }
      if (status.isLoaded && watchdogRef.current) {
        clearTimeout(watchdogRef.current);
        watchdogRef.current = null;
      }
      if (status.didJustFinish && !(player as unknown as { __kidsDone?: boolean }).__kidsDone) {
        (player as unknown as { __kidsDone?: boolean }).__kidsDone = true;
        onFinish();
      }
    });
    claimAudio(() => {
      deactivateLockScreen(player); killPlayer(player);
      if (playerRef.current === player) stopAudio();
    }, { owner: ownerRef.current, player });
    player.play();
    activateLockScreen(player, meta);
    return true;
  }, [stopAudio]);

  const playSurah = useCallback((surah: number, fallback = false) => {
    if (!fallback && playing === surah && playerRef.current
      && hasAudioClaim(playerRef.current)) {
      const player = playerRef.current;
      if (paused) {
        ensurePlaybackAudioMode(true).catch(() => {});
        claimAudio(() => {
          deactivateLockScreen(player); killPlayer(player);
          if (playerRef.current === player) stopAudio();
        }, { owner: ownerRef.current, player });
        player.play(); setPaused(false);
      } else {
        player.pause(); setPaused(true);
      }
      if (lockMetadataRef.current) activateLockScreen(player, lockMetadataRef.current);
      haptic('selection');
      return;
    }
    const reciter = fallback ? 'ar.alafasy' : settings.reciter;
    const uri = `https://cdn.islamic.network/quran/audio-surah/${reciterBitrate(reciter)}/${reciter}/${surah}.mp3`;
    const meta = KID_SURAHS.find(x => x.n === surah);
    const rec = findReciter(reciter);
    const started = startPlayer(uri, {
      title: meta?.name ?? `Surah ${surah}`,
      artist: rec?.label ?? 'ALQIRAA',
      albumTitle: 'ALQIRAA Kids',
      artworkUrl: rec?.photo,
    }, () => stopAudio());
    if (started) { setPlaying(surah); setPaused(false); haptic('light'); }
  }, [playing, paused, settings.reciter, startPlayer, stopAudio]);

  /* ---- repeat-after-me ---- */
  const [repeatSurah, setRepeatSurah] = useState(112);
  const [repeatAyah, setRepeatAyah] = useState(1);
  const [repeatLoops, setRepeatLoops] = useState(3);
  const [repeatSlow, setRepeatSlow] = useState(false);
  const [repeatPlaying, setRepeatPlaying] = useState(false);
  const [repeatCount, setRepeatCount] = useState(0);
  const repeatSurahMeta = KID_SURAHS.find(x => x.n === repeatSurah) ?? KID_SURAHS[0];

  const playRepeat = useCallback((count: number) => {
    const repeatReciter = findReciter(settings.reciter)?.surahAudio
      ? 'ar.alafasy' : settings.reciter;
    const uri = reciterAudioUrl(repeatReciter, globalAyah(repeatSurah, repeatAyah));
    const started = startPlayer(uri, {
      title: `${repeatSurahMeta.name} · Ayah ${repeatAyah}`,
      artist: findReciter(settings.reciter)?.label ?? 'ALQIRAA',
      albumTitle: 'ALQIRAA Kids',
    }, () => {
      // Quiet gap for the child to repeat, then loop or finish.
      const key = `${repeatSurah}:${repeatAyah}`;
      if (!stateRef.current.profiles
        .find(p => p.id === stateRef.current.activeId)?.progress.repeatDone.includes(key)) {
        update(p => ({ ...p, repeatDone: [...p.repeatDone, key] }));
      }
      if (count + 1 < repeatLoops) {
        setRepeatCount(count + 1);
        if (repeatTimerRef.current) clearTimeout(repeatTimerRef.current);
        repeatTimerRef.current = setTimeout(() => playRepeat(count + 1), 3500);
      } else {
        stopAudio();
        haptic('success');
      }
    }, repeatSlow ? 0.75 : 1);
    if (started) { setRepeatPlaying(true); setRepeatCount(count); }
  }, [settings.reciter, repeatSurah, repeatAyah, repeatLoops, repeatSlow,
    repeatSurahMeta.name, startPlayer, stopAudio, update]);

  const tapLetter = (index: number) => {
    setSelected(index);
    const l = LETTERS[index];
    speakLetter(l.letter, l.word);
    if (!data.lettersSeen.includes(l.letter)) {
      award(p => ({ ...p, lettersSeen: [...p.lettersSeen, l.letter] }));
    } else haptic('selection');
  };

  const completeMission = () => {
    if (missionDone) return;
    award(p => ({ ...p, missionLog: { ...p.missionLog, [todayKey]: mission.id } }));
  };

  const goMode = (m: Mode) => {
    if (m !== 'parent') { setGateOpen(false); setConfirmReset(false); }
    stopAudio();
    stopSpeech();
    if (m === 'parent') void refreshVoices();
    setMode(m);
    haptic('selection');
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (mode !== 'home') { goMode('home'); return true; }
      return false;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const letter = LETTERS[selected];
  const letterColour = TILE_COLOURS[selected % TILE_COLOURS.length];

  const hubTiles: { mode: Mode; icon: string; title: string; sub: string }[] = [
    { mode: 'letters', icon: 'character', title: 'Arabic letters', sub: 'Tap, listen and say' },
    { mode: 'trace', icon: 'pencil', title: 'Trace letters', sub: 'Draw with your finger' },
    { mode: 'games', icon: 'sparkles', title: 'Games', sub: 'Find, match and listen' },
    { mode: 'repeat', icon: 'repeat', title: 'Repeat after me', sub: 'One ayah at a time' },
    { mode: 'steps', icon: 'checkmark.seal.fill', title: 'Wudu & prayer', sub: 'Step by step' },
    { mode: 'words', icon: 'text.bubble.fill', title: 'Arabic words', sub: 'Numbers, colours, animals, family' },
    { mode: 'stories', icon: 'book.pages.fill', title: 'Prophet stories', sub: 'Short stories to love' },
    { mode: 'quiz', icon: 'questionmark.circle.fill', title: 'Quiz', sub: 'Gentle questions, more stars' },
  ];

  /* ================= sub-screens ================= */

  /* Title only (stars live in the header). No in-page back button: the header back
   * is the one back control (Zakaria, 2026-12-26 — the internal
   * circular button duplicated it and overlapped the title). */
  const ModeBar = ({ title }: { title: string }) => (
    <View style={s.modeBar}>
      <Text maxFontSizeMultiplier={1.4} numberOfLines={2}
        style={[s.modeTitle, { color: colors.text }]}>{title}</Text>
    </View>
  );

  const Notice = () => (
    <>
      {!!speechNotice && (
        <Text accessibilityLiveRegion="polite" style={[s.caption, { color: colors.muted }]}>
          {speechNotice}
        </Text>
      )}
      {!!audioNotice && (
        <Text accessibilityLiveRegion="polite" style={[s.caption, { color: colors.muted }]}>
          {audioNotice}
        </Text>
      )}
    </>
  );

  const renderHome = () => (
    <>
      <ScreenSub text="Letters, games, stories and stars — a calm corner of ALQIRAA for your child." />
      {!!profile.name && (
        <Text style={[s.caption, { color: colors.muted, fontWeight: '700' }]}>
          {`Assalamu alaikum, ${profile.name}!`}
        </Text>
      )}
      <FadeIn style={{ marginHorizontal: space.gutter, marginTop: space.md }}>
        <View style={[s.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={s.starsRow}>
            <Icon name="star.fill" size={34} color={colors.gold} weight="semibold" />
            <Text accessibilityLabel={`You have ${stars} stars`} maxFontSizeMultiplier={1.3}
              style={[s.starsValue, { color: colors.text }]}>{stars}</Text>
            <Text maxFontSizeMultiplier={1.5} style={[s.starsLabel, { color: colors.muted }]}>
              {stars === 1 ? 'star' : 'stars'} collected
            </Text>
          </View>
          <AnimatedProgress pct={Math.min(1, contentStars(data) / MAX_STARS)} color={colors.gold}
            label="Star collection progress" />
          <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.6}
            style={[s.badgeText, { color: colors.muted }]}>
            {nextBadge
              ? `${nextBadge.stars - stars} more ${nextBadge.stars - stars === 1 ? 'star' : 'stars'} to become a ${nextBadge.label}!`
              : 'You collected every badge. MashaAllah, Quran Champion!'}
          </Text>
          <View style={s.badgeRow}>
            {BADGES.map(b => {
              const earned = stars >= b.stars;
              return (
                <View key={b.label} style={[s.badge, {
                  backgroundColor: earned ? colors.gold : colors.surface2,
                  opacity: earned ? 1 : 0.65,
                }]}>
                  <Icon name="seal" size={15} color={earned ? '#04241A' : colors.muted} weight="semibold" />
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1}
                    style={[s.badgeLabel, { color: earned ? '#04241A' : colors.muted }]}>{b.label}</Text>
                </View>
              );
            })}
          </View>
        </View>
      </FadeIn>

      {state.missionOn && (
        <FadeIn style={{ marginHorizontal: space.gutter, marginTop: space.lg }}>
          <View style={[s.missionCard, { backgroundColor: colors.primarySoft, borderColor: colors.border }]}>
            <View style={[s.duaTile, { backgroundColor: colors.primary }]}>
              <Icon name={mission.icon} size={22} color={colors.onPrimary} weight="semibold" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[s.missionTitle, { color: colors.text }]}>
                {`Today's mission: ${mission.title}`}
              </Text>
              <Text style={[s.missionBody, { color: colors.muted }]}>{mission.body}</Text>
              {streak > 0 && (
                <Text style={[s.missionBody, { color: colors.primary, fontWeight: '700' }]}>
                  {`${streak} ${streak === 1 ? 'day' : 'days'} in a row. MashaAllah!`}
                </Text>
              )}
            </View>
            <PressScale onPress={completeMission} disabled={missionDone}
              accessibilityLabel={missionDone ? 'Mission done' : 'I did my mission'}
              selected={missionDone}
              style={[s.missionBtn, {
                backgroundColor: missionDone ? colors.gold : colors.primary,
              }]}>
              <Icon name={missionDone ? 'checkmark' : 'star.fill'} size={24}
                color={missionDone ? '#04241A' : '#FFFFFF'} weight="semibold" />
            </PressScale>
          </View>
        </FadeIn>
      )}

      <SectionHeader title="Play and learn" />
      <View style={s.hubGrid}>
        {hubTiles.map((t, i) => (
          <PressScale key={t.mode} onPress={() => goMode(t.mode)}
            accessibilityLabel={t.title}
            style={[s.hubTile, { backgroundColor: TILE_COLOURS[i % TILE_COLOURS.length] }]}>
            <Icon name={t.icon} size={34} color="#FFFFFF" weight="semibold" />
            <Text maxFontSizeMultiplier={1.3} style={s.hubTitle}>{t.title}</Text>
            <Text maxFontSizeMultiplier={1.4} style={s.hubSub}>{t.sub}</Text>
          </PressScale>
        ))}
      </View>

      <SectionHeader title="Short surahs to memorise" />
      <Text style={[s.caption, { color: colors.muted, marginTop: 0 }]}>
        Press play and listen together, a little every day. When you know one by heart,
        tap its star for 5 stars.
      </Text>
      <Notice />
      <Group style={{ marginTop: space.md }}>
        {KID_SURAHS.map((surah, i) => {
          const done = data.surahsDone.includes(surah.n);
          const isPlaying = playing === surah.n && !paused;
          return (
            <View key={surah.n} style={[s.surahRow,
              i < KID_SURAHS.length - 1 && {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: colors.separator,
              }]}>
              <PressScale onPress={() => playSurah(surah.n)}
                accessibilityLabel={isPlaying ? `Pause ${surah.name}` : `Listen to ${surah.name}`}
                style={[s.playButton, { backgroundColor: colors.primary }]}>
                <Icon name={isPlaying ? 'pause.fill' : 'play.fill'} size={26}
                  color={colors.onPrimary} weight="semibold" />
              </PressScale>
              <View style={s.surahBody}>
                <Text maxFontSizeMultiplier={1.5} numberOfLines={1}
                  style={[s.surahName, { color: colors.text }]}>{surah.name}</Text>
                <Text maxFontSizeMultiplier={1.5} numberOfLines={1}
                  style={[s.surahSub, { color: colors.muted }]}>
                  {surah.meaning} · {surah.ayahs} ayahs
                </Text>
              </View>
              <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
                style={[s.surahArabic, { color: colors.text }]}>{surah.arabic}</Text>
              <PressScale
                onPress={() => {
                  if (!data.surahsDone.includes(surah.n)) {
                    award(p => ({ ...p, surahsDone: [...p.surahsDone, surah.n] }));
                  }
                }}
                accessibilityLabel={done
                  ? `${surah.name} memorised` : `I memorised ${surah.name}`}
                selected={done}
                style={[s.starButton, { backgroundColor: done ? colors.gold : colors.surface2 }]}>
                <Icon name="star.fill" size={24} color={done ? '#04241A' : colors.muted} weight="semibold" />
              </PressScale>
            </View>
          );
        })}
      </Group>

      <SectionHeader title="Little duas" />
      <Text style={[s.caption, { color: colors.muted, marginTop: 0 }]}>
        Say one together at the right moment every day. Learned it? Tap the star for 3 stars.
      </Text>
      <View style={{ gap: space.lg, marginTop: space.lg }}>
        {KID_DUAS.map((dua, duaIndex) => {
          const done = data.duasDone.includes(dua.id);
          return (
            <Group key={dua.id}>
              <View style={s.duaBody}>
                <View style={s.duaHead}>
                  <View style={[s.duaTile,
                    { backgroundColor: TILE_COLOURS[duaIndex % TILE_COLOURS.length] }]}>
                    <Icon name="hands.sparkles.fill" size={20} color="#FFFFFF" weight="medium" />
                  </View>
                  <Text maxFontSizeMultiplier={1.5}
                    style={[s.duaTitle, { color: colors.text }]}>{dua.title}</Text>
                  <PressScale
                    onPress={() => {
                      if (!done) award(p => ({ ...p, duasDone: [...p.duasDone, dua.id] }));
                    }}
                    accessibilityLabel={done
                      ? `${dua.title} dua learned` : `I learned the ${dua.title} dua`}
                    selected={done}
                    style={[s.starButton, { backgroundColor: done ? colors.gold : colors.surface2 }]}>
                    <Icon name="star.fill" size={24} color={done ? '#04241A' : colors.muted} weight="semibold" />
                  </PressScale>
                </View>
                <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.25}
                  style={[s.duaArabic, { color: colors.text }]}>{dua.arabic}</Text>
                <Text maxFontSizeMultiplier={1.6}
                  style={[s.duaSound, { color: colors.primary }]}>{dua.sound}</Text>
                <Text maxFontSizeMultiplier={1.6}
                  style={[s.duaMeaning, { color: colors.muted }]}>{dua.meaning}</Text>
              </View>
            </Group>
          );
        })}
      </View>

      <View style={{ marginHorizontal: space.gutter, marginTop: space.xl, gap: space.md }}>
        <SecondaryButton label="Certificate" icon="seal" onPress={() => goMode('parent')} />
        <PressScale onPress={() => goMode('parent')} accessibilityLabel="Parent corner"
          style={[s.parentLink, { borderColor: colors.border }]}>
          <Icon name="lock.fill" size={16} color={colors.muted} weight="semibold" />
          <Text style={{ color: colors.muted, fontWeight: '600' }}>Parent corner</Text>
        </PressScale>
        <Text style={[s.caption, { color: colors.muted, paddingHorizontal: 0 }]}>
          For grown-ups: stars live only on this device, there is nothing to buy and
          no account to make — just a calm corner of ALQIRAA for your child.
        </Text>
      </View>
    </>
  );

  const renderLetters = () => (
    <>
      <ModeBar title="Arabic letters" />
      <Text style={[s.caption, { color: colors.muted }]}>
        Tap a letter to hear it, then say it out loud together. Each new letter earns a star.
        {' '}{data.lettersSeen.length} of {LETTERS.length} found.
      </Text>
      <Notice />
      <View style={[s.letterCard, { backgroundColor: letterColour }]}>
        <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.1} style={s.letterBig}>
          {letter.letter}
        </Text>
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={1.4} style={s.letterName}>
            {letter.name} — say “{letter.sound}”
          </Text>
          <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2} style={s.letterWord}>
            {letter.word}
          </Text>
          <Text maxFontSizeMultiplier={1.5} style={s.letterMeaning}>
            {letter.wordSound} · {letter.meaning}
          </Text>
        </View>
        <PressScale onPress={() => speakLetter(letter.letter, letter.word)}
          accessibilityLabel={`Hear the letter ${letter.name}`}
          style={s.hearBtn}>
          <Icon name="speaker.wave.2.fill" size={26} color="#FFFFFF" weight="semibold" />
        </PressScale>
      </View>
      <View style={[s.letterGrid, { flexDirection: I18nManager.isRTL ? 'row' : 'row-reverse' }]}>
        {LETTERS.map((l, i) => {
          const seen = data.lettersSeen.includes(l.letter);
          return (
            <PressScale key={l.letter} onPress={() => tapLetter(i)}
              accessibilityLabel={`Letter ${l.name}${seen ? ', star collected' : ''}`}
              selected={i === selected}
              style={[s.letterTile, {
                backgroundColor: TILE_COLOURS[i % TILE_COLOURS.length],
                borderColor: i === selected ? colors.text : 'transparent',
                borderWidth: i === selected ? 3 : 0,
                opacity: seen || i === selected ? 1 : 0.82,
              }]}>
              <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.1}
                style={s.letterTileText}>{l.letter}</Text>
              {seen && (
                <View style={s.tileStar}>
                  <Icon name="star.fill" size={13} color="#FFFFFF" weight="semibold" />
                </View>
              )}
            </PressScale>
          );
        })}
      </View>
    </>
  );

  /* ---- tracing ---- */
  const [traceIndex, setTraceIndex] = useState(0);
  const [strokes, setStrokes] = useState<string[]>([]);
  const [tracing, setTracing] = useState(false);
  const currentStroke = useRef<string>('');
  const traceLetter = LETTERS[traceIndex];
  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: e => {
      setTracing(true);
      currentStroke.current = `${e.nativeEvent.locationX.toFixed(0)},${e.nativeEvent.locationY.toFixed(0)}`;
      setStrokes(prev => [...prev, currentStroke.current]);
    },
    onPanResponderMove: e => {
      const x = e.nativeEvent.locationX; const y = e.nativeEvent.locationY;
      const last = currentStroke.current.split(' ').pop()?.split(',').map(Number);
      if (last && Math.hypot(x - last[0], y - last[1]) < 5) return;
      if (currentStroke.current.length > 4000) return;
      currentStroke.current += ` ${x.toFixed(0)},${y.toFixed(0)}`;
      const cur = currentStroke.current;
      setStrokes(prev => [...prev.slice(0, -1), cur]);
    },
    onPanResponderRelease: () => setTracing(false),
    onPanResponderTerminate: () => setTracing(false),
  }), []);
  const strokePoints = strokes.join(' ').split(' ').filter(Boolean).length;
  const finishTrace = () => {
    if (strokePoints < 12) return;
    if (!data.traced.includes(traceLetter.letter)) {
      award(p => ({ ...p, traced: [...p.traced, traceLetter.letter] }));
    } else haptic('success');
    speakLetter(traceLetter.letter, traceLetter.word);
  };
  const renderTrace = () => (
    <>
      <ModeBar title="Trace letters" />
      <Text style={[s.caption, { color: colors.muted }]}>
        Draw over the big letter with your finger. {data.traced.length} of {LETTERS.length} traced.
      </Text>
      <Notice />
      <View style={[s.traceCanvas, { backgroundColor: colors.surface, borderColor: colors.border }]}
        {...panResponder.panHandlers}
        accessibilityLabel={`Tracing canvas for the letter ${traceLetter.name}`}>
        <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1}
          style={[s.traceGuide, { color: colors.primarySoft }]}>{traceLetter.letter}</Text>
        <Svg style={StyleSheet.absoluteFill}>
          {strokes.map((pts, i) => (
            <Polyline key={i} points={pts} fill="none" stroke={colors.primary}
              strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </Svg>
      </View>
      <View style={s.chipRow}>
        <Chip label="Clear" onPress={() => setStrokes([])} />
        <Chip label="Undo" onPress={() => setStrokes(prev => prev.slice(0, -1))} />
        <Chip label="Hear it" onPress={() => speakLetter(traceLetter.letter, traceLetter.word)} />
      </View>
      <View style={{ marginHorizontal: space.gutter, marginTop: space.md, gap: space.md }}>
        <PrimaryButton label={data.traced.includes(traceLetter.letter)
          ? 'Traced! MashaAllah' : 'I traced it!'}
          icon="star.fill" disabled={strokePoints < 12} onPress={finishTrace} />
        <View style={s.chipRow}>
          <Chip label="Previous letter" onPress={() => {
            setTraceIndex((traceIndex + LETTERS.length - 1) % LETTERS.length); setStrokes([]);
          }} />
          <Chip label="Next letter" onPress={() => {
            setTraceIndex((traceIndex + 1) % LETTERS.length); setStrokes([]);
          }} />
        </View>
      </View>
      <View style={[s.letterGrid, { flexDirection: I18nManager.isRTL ? 'row' : 'row-reverse' }]}>
        {LETTERS.map((l, i) => (
          <PressScale key={l.letter}
            onPress={() => { setTraceIndex(i); setStrokes([]); haptic('selection'); }}
            accessibilityLabel={`Trace the letter ${l.name}`}
            selected={i === traceIndex}
            style={[s.letterTile, {
              backgroundColor: TILE_COLOURS[i % TILE_COLOURS.length],
              borderColor: i === traceIndex ? colors.text : 'transparent',
              borderWidth: i === traceIndex ? 3 : 0,
            }]}>
            <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.1}
              style={s.letterTileText}>{l.letter}</Text>
            {data.traced.includes(l.letter) && (
              <View style={s.tileStar}>
                <Icon name="star.fill" size={13} color="#FFFFFF" weight="semibold" />
              </View>
            )}
          </PressScale>
        ))}
      </View>
    </>
  );

  /* ---- games ---- */
  const [gameKind, setGameKind] = useState<GameKind>('find');
  const [gameSeed, setGameSeed] = useState(1);
  const [gameScore, setGameScore] = useState(0);
  const [gameRound, setGameRound] = useState(0);
  const [gameMsg, setGameMsg] = useState<string | null>(null);
  const [memoryOpen, setMemoryOpen] = useState<string[]>([]);
  const [memoryMatched, setMemoryMatched] = useState<string[]>([]);
  const [sessionLevel, setSessionLevel] = useState(1);
  const gameLevel = sessionLevel;
  const ROUNDS = 5;

  const startGame = (kind: GameKind) => {
    setSessionLevel(Math.min(MAX_GAME_LEVEL, (data.gameLevels[kind] ?? 0) + 1));
    setGameKind(kind);
    setGameSeed(Math.floor(Math.random() * 1_000_000) + 1);
    setGameScore(0); setGameRound(0); setGameMsg(null);
    setMemoryOpen([]); setMemoryMatched([]);
    haptic('selection');
  };
  const finishGameLevel = (kind: string, level: number) => {
    if ((data.gameLevels[kind] ?? 0) < level) {
      award(p => ({
        ...p,
        gameLevels: { ...p.gameLevels, [kind]: Math.min(MAX_GAME_LEVEL, level) },
      }));
    }
  };
  const nextFindRound = (correct: boolean) => {
    const score = gameScore + (correct ? 1 : 0);
    setGameScore(score);
    if (gameRound + 1 >= ROUNDS) {
      setGameMsg(score >= 3
        ? 'MashaAllah! Level complete. You earned stars!'
        : 'Good trying! Play again and you will get it.');
      if (score >= 3) finishGameLevel(gameKind, gameLevel);
      setGameRound(ROUNDS);
    } else {
      setGameRound(gameRound + 1);
      setGameSeed(s => s + 7919);
    }
  };
  const findRound = useMemo(
    () => findLetterRound(gameSeed, gameLevel), [gameSeed, gameLevel]);
  const deck = useMemo(
    () => memoryDeck(gameSeed, gameLevel), [gameSeed, gameLevel]);

  const tapMemory = (card: MemoryCard) => {
    if (memoryMatched.includes(card.pairId) || memoryOpen.includes(card.key)) return;
    haptic('selection');
    const open = [...memoryOpen, card.key];
    setMemoryOpen(open);
    if (open.length === 2) {
      const [a, b] = open.map(k => deck.find(c => c.key === k)!);
      if (a.pairId === b.pairId) {
        const matched = [...memoryMatched, a.pairId];
        setMemoryMatched(matched);
        setMemoryOpen([]);
        speakLetter(a.pairId);
        if (matched.length * 2 === deck.length) {
          setGameMsg('MashaAllah! You matched them all. You earned stars!');
          finishGameLevel('memory', gameLevel);
        } else setGameMsg('Yes! That is a match.');
      } else {
        setGameMsg('Try again — you can do it!');
        setTimeout(() => setMemoryOpen([]), 900);
      }
    }
  };

  const renderGames = () => (
    <>
      <ModeBar title="Games" />
      <View style={s.chipRow}>
        <Chip label="Find the letter" active={gameKind === 'find'} onPress={() => startGame('find')} />
        <Chip label="Memory match" active={gameKind === 'memory'} onPress={() => startGame('memory')} />
        <Chip label="Listen and tap" active={gameKind === 'listen'} onPress={() => startGame('listen')} />
      </View>
      <Text style={[s.caption, { color: colors.muted }]}>
        {`Level ${gameLevel} · Score ${gameScore} of ${ROUNDS}`}
      </Text>
      <Notice />
      {!!gameMsg && (
        <Text accessibilityLiveRegion="polite" style={[s.gameMsg, { color: colors.primary }]}>
          {gameMsg}
        </Text>
      )}
      {gameKind !== 'memory' && gameRound < ROUNDS && (
        <>
          {gameKind === 'find' ? (
            <Text style={[s.gamePrompt, { color: colors.text }]}>
              {`Find the letter ${findRound.target.name}`}
            </Text>
          ) : (
            <View style={{ alignItems: 'center', gap: space.md, marginTop: space.lg }}>
              <Text style={[s.gamePrompt, { color: colors.text, marginTop: 0 }]}>
                Listen, then tap the letter you hear
              </Text>
              <PrimaryButton label="Hear the letter" icon="speaker.wave.2.fill"
                onPress={() => speakLetter(findRound.target.letter, findRound.target.word)} />
              {arabicVoice === false && (
                <Text style={[s.caption, { color: colors.muted }]}>
                  {`No Arabic voice on this phone — a grown-up can say: ${findRound.target.name}`}
                </Text>
              )}
            </View>
          )}
          <View style={[s.letterGrid, { flexDirection: I18nManager.isRTL ? 'row' : 'row-reverse' }]}>
            {findRound.choices.map((l, i) => (
              <PressScale key={l.letter}
                onPress={() => {
                  if (l.letter === findRound.target.letter) {
                    setGameMsg('Yes! MashaAllah!');
                    speakLetter(l.letter);
                    nextFindRound(true);
                  } else {
                    setGameMsg('Try again — you can do it!');
                    haptic('selection');
                  }
                }}
                accessibilityLabel={`Letter ${l.name}`}
                style={[s.gameTile, { backgroundColor: TILE_COLOURS[i % TILE_COLOURS.length] }]}>
                <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.1}
                  style={s.gameTileText}>{l.letter}</Text>
              </PressScale>
            ))}
          </View>
          <View style={{ marginHorizontal: space.gutter, marginTop: space.lg }}>
            <SecondaryButton label="Skip this one" onPress={() => nextFindRound(false)} />
          </View>
        </>
      )}
      {gameKind === 'memory' && (
        <View style={[s.letterGrid, { flexDirection: I18nManager.isRTL ? 'row' : 'row-reverse' }]}>
          {deck.map((card, i) => {
            const faceUp = memoryOpen.includes(card.key) || memoryMatched.includes(card.pairId);
            return (
              <PressScale key={card.key} onPress={() => tapMemory(card)}
                accessibilityLabel={faceUp ? `Card ${card.face}` : 'Hidden card'}
                style={[s.gameTile, {
                  backgroundColor: faceUp
                    ? TILE_COLOURS[i % TILE_COLOURS.length] : colors.surface2,
                  borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth,
                }]}>
                {faceUp
                  ? <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.1}
                      style={[s.gameTileText, { fontSize: card.isWord ? 26 : 44 }]}>{card.face}</Text>
                  : <Icon name="star.fill" size={30} color={colors.gold} weight="semibold" />}
              </PressScale>
            );
          })}
        </View>
      )}
      {(gameRound >= ROUNDS || (gameKind === 'memory'
        && memoryMatched.length * 2 === deck.length && deck.length > 0)) && (
        <View style={{ marginHorizontal: space.gutter, marginTop: space.xl }}>
          <PrimaryButton label="Play again" icon="arrow.clockwise"
            onPress={() => startGame(gameKind)} />
        </View>
      )}
    </>
  );

  /* ---- repeat after me ---- */
  const renderRepeat = () => (
    <>
      <ModeBar title="Repeat after me" />
      <Text style={[s.caption, { color: colors.muted }]}>
        Listen to one ayah, then say it back in the quiet gap. A little every day makes it stick.
      </Text>
      <Notice />
      <View style={s.chipRow}>
        {KID_SURAHS.map(surah => (
          <Chip key={surah.n} label={surah.name} active={repeatSurah === surah.n}
            onPress={() => { stopAudio(); setRepeatSurah(surah.n); setRepeatAyah(1); }} />
        ))}
      </View>
      <View style={[s.hero, {
        backgroundColor: colors.surface, borderColor: colors.border,
        marginHorizontal: space.gutter, marginTop: space.lg, alignItems: 'center',
      }]}>
        <Text accessibilityLanguage="ar" style={[s.surahArabic, { color: colors.text, fontSize: 34 }]}>
          {repeatSurahMeta.arabic}
        </Text>
        <Text style={[s.missionTitle, { color: colors.text }]}>
          {`${repeatSurahMeta.name} · Ayah ${repeatAyah} of ${repeatSurahMeta.ayahs}`}
        </Text>
        <View style={s.chipRow}>
          <Chip label="Previous ayah" onPress={() => {
            stopAudio(); setRepeatAyah(Math.max(1, repeatAyah - 1));
          }} />
          <Chip label="Next ayah" onPress={() => {
            stopAudio(); setRepeatAyah(Math.min(repeatSurahMeta.ayahs, repeatAyah + 1));
          }} />
        </View>
        <Text style={[s.missionBody, { color: colors.muted }]}>How many times?</Text>
        <View style={s.chipRow}>
          {[1, 3, 5, 10].map(n => (
            <Chip key={n} label={`×${n}`} accessibilityLabel={`${n} times`}
              active={repeatLoops === n} onPress={() => setRepeatLoops(n)} />
          ))}
          <Chip label="Slow" active={repeatSlow} onPress={() => setRepeatSlow(!repeatSlow)} />
        </View>
        {repeatPlaying && (
          <Text accessibilityLiveRegion="polite" style={[s.missionBody, { color: colors.primary, fontWeight: '700' }]}>
            {`Listen… then repeat. ${repeatCount + 1} of ${repeatLoops}`}
          </Text>
        )}
        <PrimaryButton
          label={repeatPlaying ? 'Stop' : 'Play and repeat'}
          icon={repeatPlaying ? 'stop.fill' : 'play.fill'}
          onPress={() => (repeatPlaying ? stopAudio() : playRepeat(0))}
          style={{ alignSelf: 'stretch' }} />
      </View>
    </>
  );

  /* ---- wudu & prayer steps ---- */
  const [stepsKind, setStepsKind] = useState<'wudu' | 'prayer'>('wudu');
  const [stepIndex, setStepIndex] = useState(0);
  const steps = stepsKind === 'wudu' ? WUDU_STEPS : PRAYER_STEPS;
  const step = steps[Math.min(stepIndex, steps.length - 1)];
  const renderSteps = () => (
    <>
      <ModeBar title="Wudu & prayer" />
      <View style={s.chipRow}>
        <Chip label="Wudu" active={stepsKind === 'wudu'}
          onPress={() => { setStepsKind('wudu'); setStepIndex(0); }} />
        <Chip label="Prayer" active={stepsKind === 'prayer'}
          onPress={() => { setStepsKind('prayer'); setStepIndex(0); }} />
      </View>
      <View style={[s.hero, {
        backgroundColor: colors.surface, borderColor: colors.border,
        marginHorizontal: space.gutter, marginTop: space.lg, alignItems: 'center',
      }]}>
        <View style={[s.stepIcon, { backgroundColor: TILE_COLOURS[stepIndex % TILE_COLOURS.length] }]}>
          <Icon name={step.icon} size={44} color="#FFFFFF" weight="semibold" />
        </View>
        <Text style={[s.caption, { color: colors.muted, paddingHorizontal: 0 }]}>
          {`Step ${stepIndex + 1} of ${steps.length}`}
        </Text>
        <Text maxFontSizeMultiplier={1.4} style={[s.stepTitle, { color: colors.text }]}>
          {step.title}
        </Text>
        <Text maxFontSizeMultiplier={1.6} style={[s.stepBody, { color: colors.muted }]}>
          {step.body}
        </Text>
        <AnimatedProgress pct={(stepIndex + 1) / steps.length} color={colors.primary}
          label="Steps progress" />
        <View style={[s.chipRow, { paddingHorizontal: 0 }]}>
          <Chip label="Back" onPress={() => setStepIndex(Math.max(0, stepIndex - 1))} />
          {stepIndex < steps.length - 1
            ? <Chip label="Next step" onPress={() => { setStepIndex(stepIndex + 1); haptic('selection'); }} />
            : (
              <Chip label="I did it!" onPress={() => {
                if (stepsKind === 'wudu' && !data.wuduDone) {
                  award(p => ({ ...p, wuduDone: true }));
                } else if (stepsKind === 'prayer' && !data.prayerDone) {
                  award(p => ({ ...p, prayerDone: true }));
                } else haptic('success');
                setStepIndex(0);
              }} />
            )}
        </View>
        {((stepsKind === 'wudu' && data.wuduDone)
          || (stepsKind === 'prayer' && data.prayerDone)) && (
          <Text style={[s.missionBody, { color: colors.primary, fontWeight: '700' }]}>
            You finished this before. MashaAllah — practise again any time.
          </Text>
        )}
      </View>
    </>
  );

  /* ---- words world ---- */
  const [wordCat, setWordCat] = useState('numbers');
  const [wordQuizSeed, setWordQuizSeed] = useState<number | null>(null);
  const [wordQuizIndex, setWordQuizIndex] = useState(0);
  const [wordQuizScore, setWordQuizScore] = useState(0);
  const [wordQuizMsg, setWordQuizMsg] = useState<string | null>(null);
  const category = WORD_CATEGORIES.find(c => c.id === wordCat) ?? WORD_CATEGORIES[0];
  const wordQuestions = useMemo(
    () => (wordQuizSeed === null ? [] : wordsQuiz(wordQuizSeed, wordCat)),
    [wordQuizSeed, wordCat]);
  const renderWords = () => (
    <>
      <ModeBar title="Arabic words" />
      <Text style={[s.caption, { color: colors.muted }]}>
        Tap a word to hear it. See every word in a set to earn stars.
      </Text>
      <Notice />
      <View style={s.chipRow}>
        {WORD_CATEGORIES.map(c => (
          <Chip key={c.id} label={c.title} active={wordCat === c.id}
            onPress={() => { setWordCat(c.id); setWordQuizSeed(null); }} />
        ))}
      </View>
      <View style={[s.letterGrid, { flexDirection: I18nManager.isRTL ? 'row' : 'row-reverse' }]}>
        {category.words.map((w, i) => {
          const seen = data.wordsSeen.includes(w.id);
          return (
            <PressScale key={w.id}
              onPress={() => {
                speakArabic(spokenWord(w));
                if (!seen) update(p => ({ ...p, wordsSeen: [...p.wordsSeen, w.id] }));
                haptic('selection');
              }}
              accessibilityLabel={`${w.meaning}, ${w.sound}`}
              style={[s.wordTile, {
                backgroundColor: w.colour ?? TILE_COLOURS[i % TILE_COLOURS.length],
              }]}>
              <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.1}
                style={[s.wordArabic, w.colour === '#F8FAFC' && { color: '#111827' }]}>
                {w.arabic}
              </Text>
              <Text maxFontSizeMultiplier={1.3}
                style={[s.wordMeaning, w.colour === '#F8FAFC' && { color: '#111827' }]}>
                {w.sound} · {w.meaning}
              </Text>
              {seen && (
                <View style={s.tileStar}>
                  <Icon name="star.fill" size={13} color={colors.gold} weight="semibold" />
                </View>
              )}
            </PressScale>
          );
        })}
      </View>
      <View style={{ marginHorizontal: space.gutter, marginTop: space.xl, gap: space.md }}>
        {wordQuizSeed === null ? (
          <PrimaryButton label="Words quiz" icon="questionmark.circle.fill"
            onPress={() => {
              setWordQuizSeed(Math.floor(Math.random() * 1_000_000) + 1);
              setWordQuizIndex(0); setWordQuizScore(0); setWordQuizMsg(null);
            }} />
        ) : wordQuizIndex < wordQuestions.length ? (
          <View style={[s.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[s.missionTitle, { color: colors.text }]}>
              {wordQuestions[wordQuizIndex].prompt}
            </Text>
            <Text accessibilityLanguage="ar" style={[s.quizArabic, { color: colors.text }]}>
              {wordQuestions[wordQuizIndex].arabic}
            </Text>
            {!!wordQuizMsg && (
              <Text accessibilityLiveRegion="polite" style={[s.missionBody, { color: colors.primary }]}>
                {wordQuizMsg}
              </Text>
            )}
            <View style={{ gap: space.md }}>
              {wordQuestions[wordQuizIndex].choices.map(choice => (
                <SecondaryButton key={choice} label={choice} onPress={() => {
                  const q = wordQuestions[wordQuizIndex];
                  if (choice === q.answer) {
                    const score = wordQuizScore + 1;
                    setWordQuizScore(score);
                    setWordQuizMsg('Yes! MashaAllah!');
                    if (wordQuizIndex + 1 >= wordQuestions.length && score >= 3) {
                      finishGameLevel('words-quiz',
                        Math.min(MAX_GAME_LEVEL, (data.gameLevels['words-quiz'] ?? 0) + 1));
                    }
                    setWordQuizIndex(wordQuizIndex + 1);
                  } else {
                    setWordQuizMsg('Try again — you can do it!');
                    haptic('selection');
                  }
                }} />
              ))}
            </View>
          </View>
        ) : (
          <View style={[s.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[s.missionTitle, { color: colors.text }]}>
              {wordQuizScore >= 3
                ? 'MashaAllah! Quiz complete. You earned stars!'
                : 'Good trying! Play again and you will get it.'}
            </Text>
            <PrimaryButton label="Play again" icon="arrow.clockwise" onPress={() => {
              setWordQuizSeed(Math.floor(Math.random() * 1_000_000) + 1);
              setWordQuizIndex(0); setWordQuizScore(0); setWordQuizMsg(null);
            }} />
          </View>
        )}
      </View>
    </>
  );

  /* ---- stories ---- */
  const [storyId, setStoryId] = useState<string | null>(null);
  const story = STORIES.find(x => x.id === storyId);
  const renderStories = () => (
    <>
      <ModeBar title="Prophet stories" />
      <Text style={[s.caption, { color: colors.muted }]}>
        Short true stories, told in our own words. Read together, or tap listen.
      </Text>
      <Notice />
      {story ? (
        <View style={[s.hero, {
          backgroundColor: colors.surface, borderColor: colors.border,
          marginHorizontal: space.gutter, marginTop: space.lg,
        }]}>
          <View style={[s.stepIcon, { backgroundColor: colors.primary, alignSelf: 'center' }]}>
            <Icon name={story.icon} size={40} color="#FFFFFF" weight="semibold" />
          </View>
          <Text maxFontSizeMultiplier={1.4} style={[s.stepTitle, { color: colors.text }]}>
            {story.title}
          </Text>
          <Text maxFontSizeMultiplier={1.6} style={[s.storyBody, { color: colors.text }]}>
            {story.body}
          </Text>
          <PrimaryButton label="Listen to the story" icon="speaker.wave.2.fill"
            onPress={() => speakStory(story.body)} />
          <SecondaryButton
            label={data.storiesDone.includes(story.id) ? 'Story finished. MashaAllah!' : 'I finished the story'}
            icon="star.fill"
            onPress={() => {
              if (!data.storiesDone.includes(story.id)) {
                award(p => ({ ...p, storiesDone: [...p.storiesDone, story.id] }));
              } else haptic('success');
            }} />
          <SecondaryButton label="All stories" onPress={() => {
            stopSpeech(); setStoryId(null);
          }} />
        </View>
      ) : (
        <View style={s.hubGrid}>
          {STORIES.map((st, i) => (
            <PressScale key={st.id} onPress={() => { setStoryId(st.id); haptic('selection'); }}
              accessibilityLabel={st.title}
              style={[s.hubTile, { backgroundColor: TILE_COLOURS[i % TILE_COLOURS.length] }]}>
              <Icon name={st.icon} size={34} color="#FFFFFF" weight="semibold" />
              <Text maxFontSizeMultiplier={1.3} style={s.hubTitle}>{st.title}</Text>
              {data.storiesDone.includes(st.id) && (
                <Icon name="star.fill" size={18} color={colors.gold} weight="semibold" />
              )}
            </PressScale>
          ))}
        </View>
      )}
    </>
  );

  /* ---- mixed quiz ---- */
  const [quizSeed, setQuizSeed] = useState(() => Math.floor(Math.random() * 1_000_000) + 1);
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizScore, setQuizScore] = useState(0);
  const [quizMsg, setQuizMsg] = useState<string | null>(null);
  const questions = useMemo(() => quizQuestions(quizSeed), [quizSeed]);
  const renderQuiz = () => (
    <>
      <ModeBar title="Quiz" />
      <Text style={[s.caption, { color: colors.muted }]}>
        {`Question ${Math.min(quizIndex + 1, questions.length)} of ${questions.length} · Score ${quizScore}`}
      </Text>
      {quizIndex < questions.length ? (
        <View style={[s.hero, {
          backgroundColor: colors.surface, borderColor: colors.border,
          marginHorizontal: space.gutter, marginTop: space.lg,
        }]}>
          <Text style={[s.missionTitle, { color: colors.text }]}>
            {questions[quizIndex].prompt}
          </Text>
          {!!questions[quizIndex].arabic && (
            <Text accessibilityLanguage="ar" style={[s.quizArabic, { color: colors.text }]}>
              {questions[quizIndex].arabic}
            </Text>
          )}
          {!!quizMsg && (
            <Text accessibilityLiveRegion="polite" style={[s.missionBody, { color: colors.primary }]}>
              {quizMsg}
            </Text>
          )}
          <View style={{ gap: space.md }}>
            {questions[quizIndex].choices.map(choice => (
              <SecondaryButton key={choice} label={choice} onPress={() => {
                const q = questions[quizIndex];
                if (choice === q.answer) {
                  const score = quizScore + 1;
                  setQuizScore(score);
                  setQuizMsg('Yes! MashaAllah!');
                  if (quizIndex + 1 >= questions.length && score >= 3) {
                    finishGameLevel('quiz', Math.min(MAX_GAME_LEVEL,
                      (data.gameLevels.quiz ?? 0) + 1));
                  }
                  setQuizIndex(quizIndex + 1);
                } else {
                  setQuizMsg('Try again — you can do it!');
                  haptic('selection');
                }
              }} />
            ))}
          </View>
        </View>
      ) : (
        <View style={[s.hero, {
          backgroundColor: colors.surface, borderColor: colors.border,
          marginHorizontal: space.gutter, marginTop: space.lg, alignItems: 'center',
        }]}>
          <Icon name="star.fill" size={48} color={colors.gold} weight="semibold" />
          <Text style={[s.stepTitle, { color: colors.text }]}>
            {quizScore >= 3
              ? 'MashaAllah! Quiz complete. You earned stars!'
              : 'Good trying! Play again and you will get it.'}
          </Text>
          <PrimaryButton label="Play again" icon="arrow.clockwise" onPress={() => {
            setQuizSeed(Math.floor(Math.random() * 1_000_000) + 1);
            setQuizIndex(0); setQuizScore(0); setQuizMsg(null);
          }} style={{ alignSelf: 'stretch' }} />
        </View>
      )}
    </>
  );

  /* ---- parent corner + certificate ---- */
  const [gate, setGate] = useState<{ a: number; b: number }>({ a: 8, b: 6 });
  const earnedBadge = [...BADGES].reverse().find(b => stars >= b.stars);
  const shareCertificate = () => {
    const name = profile.name || 'Our little learner';
    const date = new Date().toLocaleDateString(undefined,
      { day: 'numeric', month: 'long', year: 'numeric' });
    Share.share({
      title: 'ALQIRAA Kids certificate',
      message: `🏆 ALQIRAA Kids Certificate\n\n${name} has collected ${stars} stars`
        + `${earnedBadge ? ` and earned the ${earnedBadge.label} badge` : ''}!\n`
        + `MashaAllah — keep learning, keep shining.\n${date}\n\nvia ALQIRAA`,
    }).catch(() => {});
  };
  const renderParent = () => {
    if (!gateOpen) {
      const g = gate;
      const answer = g.a + g.b;
      const options = [answer, answer + 2, answer - 3]
        .sort((x, y) => ((x * 31 + g.a * 7) % 5) - ((y * 31 + g.a * 7) % 5));
      return (
        <>
          <ModeBar title="Parent corner" />
          <View style={[s.hero, {
            backgroundColor: colors.surface, borderColor: colors.border,
            marginHorizontal: space.gutter, marginTop: space.lg,
          }]}>
            <Text style={[s.missionTitle, { color: colors.text }]}>For grown-ups</Text>
            <Text style={[s.missionBody, { color: colors.muted }]}>
              {`To open parent settings, what is ${g.a} + ${g.b}?`}
            </Text>
            <View style={{ gap: space.md }}>
              {options.map(o => (
                <SecondaryButton key={o} label={String(o)} onPress={() => {
                  if (o === answer) { setGateOpen(true); haptic('success'); }
                  else {
                    haptic('selection');
                    setGate({ a: 7 + Math.floor(Math.random() * 6), b: 4 + Math.floor(Math.random() * 6) });
                  }
                }} />
              ))}
            </View>
          </View>
        </>
      );
    }
    return (
      <>
        <ModeBar title="Parent corner" />
        <View style={{ marginHorizontal: space.gutter, marginTop: space.lg, gap: space.lg }}>
          <View style={[s.hero, {
            backgroundColor: colors.surface, borderColor: colors.border, alignItems: 'center',
          }]}>
            <Icon name="seal" size={52} color={colors.gold} weight="semibold" />
            <Text style={[s.stepTitle, { color: colors.text }]}>Certificate</Text>
            <Text style={[s.missionBody, { color: colors.muted, textAlign: 'center' }]}>
              {`${profile.name || 'Our little learner'} · ${stars} stars`
                + `${earnedBadge ? ` · ${earnedBadge.label}` : ''}`}
            </Text>
            <PrimaryButton label="Share certificate" icon="square.and.arrow.up"
              onPress={shareCertificate} style={{ alignSelf: 'stretch' }} />
          </View>

          <Group>
            <View style={s.duaBody}>
              <Text style={[s.duaTitle, { color: colors.text }]}>Children</Text>
              <View style={s.chipRow}>
                {state.profiles.map(p => (
                  <Chip key={p.id} label={p.name || 'Child'} active={p.id === state.activeId}
                    onPress={() => saveState({ ...stateRef.current, activeId: p.id })} />
                ))}
                {state.profiles.length < MAX_PROFILES && (
                  <Chip label="Add child" onPress={() => {
                    const cur = stateRef.current;
                    const id = `child-${Date.now().toString(36)}`;
                    saveState({
                      ...cur, activeId: id,
                      profiles: [...cur.profiles, {
                        id, name: '',
                        progress: sanitiseKidsState(null).profiles[0].progress,
                      }],
                    });
                  }} />
                )}
              </View>
              <Text style={[s.missionBody, { color: colors.muted }]}>Child's name</Text>
              <TextInput
                value={profile.name}
                onChangeText={name => {
                  const cur = stateRef.current;
                  saveState({
                    ...cur,
                    profiles: cur.profiles.map(p => p.id === cur.activeId
                      ? { ...p, name: name.slice(0, 24) } : p),
                  });
                }}
                placeholder="Child's name"
                placeholderTextColor={colors.muted}
                accessibilityLabel="Child's name"
                style={[s.nameInput, {
                  color: colors.text, borderColor: colors.border,
                  backgroundColor: colors.surface2,
                }]} />
            </View>
          </Group>

          <Group>
            <View style={s.duaBody}>
              <View style={s.settingRow}>
                <Text style={[s.duaTitle, { color: colors.text }]}>Sounds</Text>
                <Switch value={state.soundOn}
                  accessibilityLabel="Sounds"
                  onValueChange={v => {
                    if (!v) stopSpeech();
                    saveState({ ...stateRef.current, soundOn: v });
                  }} />
              </View>
              <View style={s.settingRow}>
                <Text style={[s.duaTitle, { color: colors.text }]}>Daily mission</Text>
                <Switch value={state.missionOn}
                  accessibilityLabel="Daily mission"
                  onValueChange={v => saveState({ ...stateRef.current, missionOn: v })} />
              </View>
            </View>
          </Group>

          <Group>
            <View style={s.duaBody}>
              <Text style={[s.duaTitle, { color: colors.text }]}>Kids voice</Text>
              <Text style={[s.missionBody, { color: colors.muted }]}>
                The clearest voice on this phone is chosen for you. Tap a voice to hear it and choose it.
              </Text>
              <Text style={[s.missionBody, { color: colors.text, fontWeight: '700' }]}>
                Arabic voice for letters and words
              </Text>
              {voicesForLanguage(deviceVoices, SPEECH_LOCALE.ar).slice(0, 8).map(v => {
                const chosen = (state.voiceId ?? pickVoice(deviceVoices, SPEECH_LOCALE.ar)?.identifier) === v.identifier;
                return (
                  <Pressable key={v.identifier}
                    accessibilityRole="button"
                    accessibilityLabel={`${v.name}. ${isClearVoice(v) ? 'Clearer voice' : 'Standard voice'}`}
                    onPress={() => {
                      saveState({ ...stateRef.current, voiceId: v.identifier });
                      void speakArabicParts(['بَاء', 'بَاب'], 'letter', v.identifier);
                    }}
                    style={[s.voiceRow, { borderColor: colors.border }]}>
                    <Icon name={chosen ? 'checkmark.circle.fill' : 'speaker.wave.2.fill'}
                      size={20} color={chosen ? colors.primary : colors.muted} weight="semibold" />
                    <Text maxFontSizeMultiplier={1.3} style={[s.voiceName, { color: colors.text }]}>
                      {v.name}
                    </Text>
                    <Text maxFontSizeMultiplier={1.3} style={{ color: colors.muted, fontSize: 13 }}>
                      {isClearVoice(v) ? 'Clearer voice' : 'Standard voice'}
                    </Text>
                  </Pressable>
                );
              })}
              {voicesForLanguage(deviceVoices, SPEECH_LOCALE.ar).length === 0 && (
                <Text style={[s.missionBody, { color: colors.muted }]}>
                  This phone has no Arabic voice yet.
                </Text>
              )}
              {lang !== 'ar' && (
                <>
                  <Text style={[s.missionBody, { color: colors.text, fontWeight: '700' }]}>
                    Story voice
                  </Text>
                  {voicesForLanguage(deviceVoices, SPEECH_LOCALE[lang] ?? lang).slice(0, 8).map(v => {
                    const chosen = (state.storyVoiceId
                      ?? pickVoice(deviceVoices, SPEECH_LOCALE[lang] ?? lang)?.identifier) === v.identifier;
                    return (
                      <Pressable key={v.identifier}
                        accessibilityRole="button"
                        accessibilityLabel={`${v.name}. ${isClearVoice(v) ? 'Clearer voice' : 'Standard voice'}`}
                        onPress={() => {
                          saveState({ ...stateRef.current, storyVoiceId: v.identifier });
                          speakQueue([translate(lang, "Hello! Let's learn together.")], v,
                            SPEECH_RATES[stateRef.current.speechSpeed].story, 300);
                        }}
                        style={[s.voiceRow, { borderColor: colors.border }]}>
                        <Icon name={chosen ? 'checkmark.circle.fill' : 'speaker.wave.2.fill'}
                          size={20} color={chosen ? colors.primary : colors.muted} weight="semibold" />
                        <Text maxFontSizeMultiplier={1.3} style={[s.voiceName, { color: colors.text }]}>
                          {v.name}
                        </Text>
                        <Text maxFontSizeMultiplier={1.3} style={{ color: colors.muted, fontSize: 13 }}>
                          {isClearVoice(v) ? 'Clearer voice' : 'Standard voice'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </>
              )}
              <Text style={[s.missionBody, { color: colors.text, fontWeight: '700' }]}>
                Speaking speed
              </Text>
              <View style={s.chipRow}>
                <Chip label="Slow and clear" active={state.speechSpeed === 'slow'}
                  onPress={() => {
                    saveState({ ...stateRef.current, speechSpeed: 'slow' });
                    void speakArabicParts(['بَاء', 'بَاب'], 'letter',
                      stateRef.current.voiceId
                        ?? pickVoice(deviceVoices, SPEECH_LOCALE.ar)?.identifier);
                  }} />
                <Chip label="Normal" active={state.speechSpeed === 'normal'}
                  onPress={() => {
                    saveState({ ...stateRef.current, speechSpeed: 'normal' });
                    void speakArabicParts(['بَاء', 'بَاب'], 'letter',
                      stateRef.current.voiceId
                        ?? pickVoice(deviceVoices, SPEECH_LOCALE.ar)?.identifier);
                  }} />
              </View>
              {!voicesForLanguage(deviceVoices, SPEECH_LOCALE.ar).some(isClearVoice) && (
                <Text style={[s.missionBody, { color: colors.muted }]}>
                  {Platform.OS === 'ios'
                    ? 'For a much clearer voice, download a better Arabic voice for free: open Settings, then Accessibility, then Spoken Content, then Voices, then Arabic, and download the enhanced voice. It will appear here.'
                    : 'For a much clearer voice, download a better Arabic voice for free: open Settings, then search for text-to-speech, then install the Arabic voice data. It will appear here.'}
                </Text>
              )}
            </View>
          </Group>

          <SecondaryButton
            label={confirmReset ? 'Tap again to reset this child' : 'Reset this child’s progress'}
            icon="trash.fill"
            onPress={() => {
              if (!confirmReset) { setConfirmReset(true); return; }
              setConfirmReset(false);
              update(() => sanitiseKidsState(null).profiles[0].progress);
              haptic('success');
            }} />
          <Text style={[s.caption, { color: colors.muted, paddingHorizontal: 0 }]}>
            Everything stays on this device. No account, no ads, nothing to buy,
            and no links out of the Kids section.
          </Text>
        </View>
      </>
    );
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    {/* Star count lives in the header (Zakaria, 2026-12-26):
        iOS native SF Symbol star in a native-material pill;
        Android custom glass pill with the original star glyph,
        matching the iOS look. Live per active child profile. */}
    <Stack.Screen options={{
      headerRight: () => (
        <View accessible
          accessibilityLabel={`${stars} ${translate(lang, stars === 1 ? 'star' : 'stars')}`}
          style={[s.headerStarPill, {
            backgroundColor: colors.surface, borderColor: colors.border,
          }]}>
          {Platform.OS === 'ios' ? (
            <SymbolView name="star.fill" size={16} tintColor={colors.gold} weight="semibold" />
          ) : (
            <Icon name="star.fill" size={16} color={colors.gold} weight="semibold" solid />
          )}
          <Text maxFontSizeMultiplier={1.3}
            style={[s.headerStarText, { color: colors.text }]}>{stars}</Text>
        </View>
      ),
    }} />
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      scrollEnabled={!tracing}
      contentContainerStyle={{ paddingTop: 4, paddingBottom: insets.bottom + 148 }}>
      {mode === 'home' && renderHome()}
      {mode === 'letters' && renderLetters()}
      {mode === 'trace' && renderTrace()}
      {mode === 'games' && renderGames()}
      {mode === 'repeat' && renderRepeat()}
      {mode === 'steps' && renderSteps()}
      {mode === 'words' && renderWords()}
      {mode === 'stories' && renderStories()}
      {mode === 'quiz' && renderQuiz()}
      {mode === 'parent' && renderParent()}
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  caption: {
    paddingHorizontal: space.gutter, marginTop: 12,
    fontSize: 14, lineHeight: 20,
  },
  hero: {
    borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth,
    padding: 22, gap: 14,
  },
  starsRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  starsValue: { fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  starsLabel: { ...typeScale.headline },
  badgeText: { ...typeScale.subhead, fontWeight: '600' },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderRadius: radius.pill, paddingHorizontal: 14, minHeight: 40,
  },
  badgeLabel: { fontSize: 13, fontWeight: '700' },
  modeBar: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: space.gutter, marginTop: space.md,
  },
  modeTitle: {
    flex: 1, flexShrink: 1, minWidth: 0,
    fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: -0.3,
  },
  headerStarPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderRadius: radius.pill, borderWidth: 0.5,
    paddingHorizontal: 12, minHeight: 38, marginRight: 2,
    ...Platform.select({ android: { elevation: 2 }, default: {} }),
  },
  headerStarText: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  missionCard: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: 18,
  },
  missionTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  missionBody: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  missionBtn: {
    width: 64, height: 64, borderRadius: 32,
    alignItems: 'center', justifyContent: 'center',
  },
  hubGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 12,
    paddingHorizontal: space.gutter, marginTop: space.md,
  },
  hubTile: {
    width: '47%', flexGrow: 0, minHeight: 132, borderRadius: radius.xl,
    padding: 18, gap: 8, justifyContent: 'center',
  },
  hubTitle: { fontSize: 19, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.2 },
  hubSub: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: 'rgba(255,255,255,0.9)' },
  letterCard: {
    flexDirection: 'row', alignItems: 'center', gap: 20,
    marginHorizontal: space.gutter, marginTop: space.lg,
    borderRadius: radius.xl, paddingHorizontal: 24, paddingVertical: 18,
    minHeight: 148,
  },
  letterBig: { fontFamily: ARABIC_FONT, fontSize: 84, lineHeight: 130, color: '#FFFFFF' },
  letterName: { fontSize: 22, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.3 },
  letterWord: {
    fontFamily: ARABIC_FONT, fontSize: 34, lineHeight: 62,
    color: '#FFFFFF', writingDirection: 'rtl', textAlign: 'left',
  },
  letterMeaning: { fontSize: 16, fontWeight: '600', color: 'rgba(255,255,255,0.88)' },
  hearBtn: {
    width: 64, height: 64, borderRadius: 32,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center', justifyContent: 'center',
  },
  letterGrid: {
    flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 12,
    paddingHorizontal: space.gutter, marginTop: space.xl,
  },
  letterTile: {
    width: '22%', flexGrow: 0, minHeight: 86, borderRadius: radius.xl,
    alignItems: 'center', justifyContent: 'center',
  },
  letterTileText: { fontFamily: ARABIC_FONT, fontSize: 40, lineHeight: 68, color: '#FFFFFF' },
  tileStar: { position: 'absolute', top: 6, right: 6 },
  traceCanvas: {
    marginHorizontal: space.gutter, marginTop: space.lg, height: 320,
    borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  traceGuide: { fontFamily: ARABIC_FONT, fontSize: 220, lineHeight: 340 },
  chipRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 8,
    paddingHorizontal: space.gutter, marginTop: space.lg,
    justifyContent: 'center',
  },
  gamePrompt: {
    fontSize: 22, fontWeight: '800', textAlign: 'center',
    marginTop: space.xl, paddingHorizontal: space.gutter, letterSpacing: -0.3,
  },
  gameMsg: {
    fontSize: 17, fontWeight: '800', textAlign: 'center',
    marginTop: space.md, paddingHorizontal: space.gutter,
  },
  gameTile: {
    width: '30%', flexGrow: 0, minHeight: 104, borderRadius: radius.xl,
    alignItems: 'center', justifyContent: 'center',
  },
  gameTileText: { fontFamily: ARABIC_FONT, fontSize: 48, lineHeight: 80, color: '#FFFFFF' },
  stepIcon: {
    width: 96, height: 96, borderRadius: 48,
    alignItems: 'center', justifyContent: 'center',
  },
  stepTitle: { fontSize: 24, fontWeight: '800', textAlign: 'center', letterSpacing: -0.3 },
  stepBody: { fontSize: 17, lineHeight: 26, textAlign: 'center' },
  wordTile: {
    width: '30%', flexGrow: 0, minHeight: 116, borderRadius: radius.xl,
    alignItems: 'center', justifyContent: 'center', padding: 10, gap: 2,
  },
  wordArabic: { fontFamily: ARABIC_FONT, fontSize: 34, lineHeight: 58, color: '#FFFFFF' },
  wordMeaning: { fontSize: 13, fontWeight: '700', color: 'rgba(255,255,255,0.92)', textAlign: 'center' },
  storyBody: { fontSize: 18, lineHeight: 30 },
  quizArabic: {
    fontFamily: ARABIC_FONT, fontSize: 56, lineHeight: 96, textAlign: 'center',
  },
  surahRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingHorizontal: 16, paddingVertical: 16, minHeight: 96,
  },
  playButton: {
    width: 64, height: 64, borderRadius: 32,
    alignItems: 'center', justifyContent: 'center',
  },
  surahBody: { flex: 1, minWidth: 0, minHeight: 64, justifyContent: 'center' },
  surahName: { fontSize: 18, fontWeight: '700', letterSpacing: -0.2 },
  surahSub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  surahArabic: { fontFamily: ARABIC_FONT, fontSize: 24, lineHeight: 46 },
  starButton: {
    width: 56, height: 56, borderRadius: 28,
    alignItems: 'center', justifyContent: 'center',
  },
  duaBody: { padding: 22, gap: 10 },
  duaHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  duaTile: {
    width: 52, height: 52, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
  },
  duaTitle: { ...typeScale.headline, flex: 1 },
  duaArabic: {
    fontFamily: ARABIC_FONT, fontSize: 30, lineHeight: 60,
    writingDirection: 'rtl', textAlign: 'right',
  },
  duaSound: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
  duaMeaning: { ...typeScale.subhead, lineHeight: 21 },
  parentLink: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 52, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
  },
  voiceRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    minHeight: 48, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth,
  },
  voiceName: { flex: 1, flexShrink: 1, fontSize: 16, fontWeight: '600' },
  settingRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    minHeight: 56,
  },
  nameInput: {
    minHeight: 56, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16, fontSize: 17, fontWeight: '600',
  },
});
