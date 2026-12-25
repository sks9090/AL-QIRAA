import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { claimAudio, killPlayer } from '../src/playback';
import { useStore } from '../src/store';
import { reciterBitrate } from '../src/reciters';
import {
  AnimatedProgress, FadeIn, Group, haptic, Icon, PressScale, ScreenSub, SectionHeader,
} from '../src/ui';
import { ARABIC_FONT, radius, space, type as typeScale } from '../src/theme';

/**
 * Kids mode — big, colourful, kind. Everything a child taps is at
 * least 64pt, every reward is earned once (no star farming), and
 * nothing here needs an account, an ad, or a purchase. Ever.
 *
 * Sounds: short surahs play the real recitation (full-surah audio
 * from the same free source the reader uses, in the family's
 * chosen reciter, with a calm fallback). Letters are a say-it-
 * together moment with a grown-up — the app shows the letter big,
 * its name and a picture-word, and prompts the child to say it
 * out loud, rather than faking a robot voice.
 * Stars and progress stay on this device.
 */

const STORAGE_KEY = 'alqiraa:kids:v1';

type KidsData = {
  lettersSeen: string[];
  surahsDone: number[];
  duasDone: string[];
};
const EMPTY: KidsData = { lettersSeen: [], surahsDone: [], duasDone: [] };

const LETTER_STARS = 1;
const SURAH_STARS = 5;
const DUA_STARS = 3;

function sanitise(raw: unknown): KidsData {
  if (!raw || typeof raw !== 'object') return EMPTY;
  const r = raw as Partial<KidsData>;
  const strings = (v: unknown) => Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : [];
  return {
    lettersSeen: strings(r.lettersSeen),
    surahsDone: Array.isArray(r.surahsDone)
      ? [...new Set(r.surahsDone.filter((x): x is number =>
          typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 114))]
      : [],
    duasDone: strings(r.duasDone),
  };
}

const LETTERS: {
  letter: string; name: string; sound: string;
  word: string; wordSound: string; meaning: string;
}[] = [
  { letter: 'ا', name: 'Alif', sound: 'a', word: 'أَسَد', wordSound: 'asad', meaning: 'lion' },
  { letter: 'ب', name: 'Baa', sound: 'b', word: 'بَاب', wordSound: 'baab', meaning: 'door' },
  { letter: 'ت', name: 'Taa', sound: 't', word: 'تُفَّاح', wordSound: 'tuffaah', meaning: 'apple' },
  { letter: 'ث', name: 'Thaa', sound: 'th', word: 'ثَعْلَب', wordSound: 'tha‘lab', meaning: 'fox' },
  { letter: 'ج', name: 'Jeem', sound: 'j', word: 'جَمَل', wordSound: 'jamal', meaning: 'camel' },
  { letter: 'ح', name: 'Haa', sound: 'h', word: 'حِصَان', wordSound: 'hisaan', meaning: 'horse' },
  { letter: 'خ', name: 'Khaa', sound: 'kh', word: 'خُبْز', wordSound: 'khubz', meaning: 'bread' },
  { letter: 'د', name: 'Daal', sound: 'd', word: 'دَار', wordSound: 'daar', meaning: 'house' },
  { letter: 'ذ', name: 'Dhaal', sound: 'dh', word: 'ذَهَب', wordSound: 'dhahab', meaning: 'gold' },
  { letter: 'ر', name: 'Raa', sound: 'r', word: 'رُمَّان', wordSound: 'rummaan', meaning: 'pomegranate' },
  { letter: 'ز', name: 'Zaay', sound: 'z', word: 'زَهْرَة', wordSound: 'zahra', meaning: 'flower' },
  { letter: 'س', name: 'Seen', sound: 's', word: 'سَمَك', wordSound: 'samak', meaning: 'fish' },
  { letter: 'ش', name: 'Sheen', sound: 'sh', word: 'شَمْس', wordSound: 'shams', meaning: 'sun' },
  { letter: 'ص', name: 'Saad', sound: 's (heavy)', word: 'صَقْر', wordSound: 'saqr', meaning: 'falcon' },
  { letter: 'ض', name: 'Daad', sound: 'd (heavy)', word: 'ضَوْء', wordSound: 'daw’', meaning: 'light' },
  { letter: 'ط', name: 'Taa', sound: 't (heavy)', word: 'طَائِر', wordSound: 'taa’ir', meaning: 'bird' },
  { letter: 'ظ', name: 'Zaa', sound: 'dh (heavy)', word: 'ظَبْي', wordSound: 'dhaby', meaning: 'gazelle' },
  { letter: 'ع', name: 'Ayn', sound: '‘', word: 'عَيْن', wordSound: '‘ayn', meaning: 'eye' },
  { letter: 'غ', name: 'Ghayn', sound: 'gh', word: 'غَيْمَة', wordSound: 'ghayma', meaning: 'cloud' },
  { letter: 'ف', name: 'Faa', sound: 'f', word: 'فِيل', wordSound: 'feel', meaning: 'elephant' },
  { letter: 'ق', name: 'Qaaf', sound: 'q', word: 'قَمَر', wordSound: 'qamar', meaning: 'moon' },
  { letter: 'ك', name: 'Kaaf', sound: 'k', word: 'كِتَاب', wordSound: 'kitaab', meaning: 'book' },
  { letter: 'ل', name: 'Laam', sound: 'l', word: 'لَيْمُون', wordSound: 'laymoon', meaning: 'lemon' },
  { letter: 'م', name: 'Meem', sound: 'm', word: 'مَسْجِد', wordSound: 'masjid', meaning: 'mosque' },
  { letter: 'ن', name: 'Noon', sound: 'n', word: 'نَجْمَة', wordSound: 'najma', meaning: 'star' },
  { letter: 'ه', name: 'Haa', sound: 'h', word: 'هِلَال', wordSound: 'hilaal', meaning: 'crescent moon' },
  { letter: 'و', name: 'Waaw', sound: 'w', word: 'وَرْدَة', wordSound: 'warda', meaning: 'rose' },
  { letter: 'ي', name: 'Yaa', sound: 'y', word: 'يَد', wordSound: 'yad', meaning: 'hand' },
];

/** Deep, joyful tile colours — white letters stay readable on all. */
const TILE_COLOURS = [
  '#087A4B', '#9A3412', '#1D4ED8', '#6D28D9',
  '#BE185D', '#0E7490', '#92400E', '#15803D',
];

const SURAHS: { n: number; arabic: string; name: string; meaning: string; ayahs: number }[] = [
  { n: 1, arabic: 'الفاتحة', name: 'Al-Fatiha', meaning: 'The Opening', ayahs: 7 },
  { n: 103, arabic: 'العصر', name: 'Al-Asr', meaning: 'Time', ayahs: 3 },
  { n: 105, arabic: 'الفيل', name: 'Al-Fil', meaning: 'The Elephant', ayahs: 5 },
  { n: 106, arabic: 'قريش', name: 'Quraysh', meaning: 'Quraysh', ayahs: 4 },
  { n: 108, arabic: 'الكوثر', name: 'Al-Kawthar', meaning: 'Abundance', ayahs: 3 },
  { n: 109, arabic: 'الكافرون', name: 'Al-Kafirun', meaning: 'The Disbelievers', ayahs: 6 },
  { n: 110, arabic: 'النصر', name: 'An-Nasr', meaning: 'The Help', ayahs: 3 },
  { n: 112, arabic: 'الإخلاص', name: 'Al-Ikhlas', meaning: 'Sincerity', ayahs: 4 },
  { n: 113, arabic: 'الفلق', name: 'Al-Falaq', meaning: 'The Daybreak', ayahs: 5 },
  { n: 114, arabic: 'الناس', name: 'An-Nas', meaning: 'Mankind', ayahs: 6 },
];

const DUAS: {
  id: string; title: string; arabic: string; sound: string; meaning: string;
}[] = [
  {
    id: 'before-eating', title: 'Before eating',
    arabic: 'بِسْمِ اللَّهِ',
    sound: 'Bismillah',
    meaning: 'In the name of Allah.',
  },
  {
    id: 'after-eating', title: 'After eating',
    arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَطْعَمَنِي هَذَا وَرَزَقَنِيهِ مِنْ غَيْرِ حَوْلٍ مِنِّي وَلَا قُوَّةٍ',
    sound: 'Alhamdu lillahil-ladhi at‘amani hadha wa razaqanihi min ghayri hawlin minni wa la quwwah',
    meaning: 'All praise is for Allah, who fed me this and gave it to me, with no power from myself.',
  },
  {
    id: 'before-sleep', title: 'Before sleeping',
    arabic: 'بِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا',
    sound: 'Bismika Allahumma amutu wa ahya',
    meaning: 'In Your name, O Allah, I die and I live.',
  },
  {
    id: 'waking', title: 'When waking up',
    arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَحْيَانَا بَعْدَ مَا أَمَاتَنَا وَإِلَيْهِ النُّشُورُ',
    sound: 'Alhamdu lillahil-ladhi ahyana ba‘da ma amatana wa ilayhin-nushur',
    meaning: 'All praise is for Allah, who gave us life after He caused us to die, and to Him is the return.',
  },
  {
    id: 'leaving-home', title: 'Leaving home',
    arabic: 'بِسْمِ اللَّهِ تَوَكَّلْتُ عَلَى اللَّهِ وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ',
    sound: 'Bismillah, tawakkaltu ‘alallah, wa la hawla wa la quwwata illa billah',
    meaning: 'In the name of Allah, I trust in Allah; there is no power except with Allah.',
  },
  {
    id: 'for-parents', title: 'For my parents',
    arabic: 'رَبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا',
    sound: 'Rabbir-hamhuma kama rabbayani saghira',
    meaning: 'My Lord, have mercy on them as they raised me when I was small. (Quran 17:24)',
  },
];

const BADGES = [
  { stars: 5, label: 'First Steps' },
  { stars: 15, label: 'Letter Explorer' },
  { stars: 35, label: 'Surah Star' },
  { stars: 60, label: 'Dua Hero' },
  { stars: 90, label: 'Quran Champion' },
];
const MAX_STARS = LETTERS.length * LETTER_STARS
  + SURAHS.length * SURAH_STARS + DUAS.length * DUA_STARS;

/** Hand-drawn mosque, dome, minarets, crescent and stars. */
function KidsArt({ dome, wall, gold, sky }: {
  dome: string; wall: string; gold: string; sky: string;
}) {
  const star = (cx: number, cy: number, r: number) =>
    `M${cx} ${cy - r} L${cx + r * 0.28} ${cy - r * 0.28} L${cx + r} ${cy} `
    + `L${cx + r * 0.28} ${cy + r * 0.28} L${cx} ${cy + r} `
    + `L${cx - r * 0.28} ${cy + r * 0.28} L${cx - r} ${cy} `
    + `L${cx - r * 0.28} ${cy - r * 0.28} Z`;
  return (
    <Svg width="100%" height={150} viewBox="0 0 340 150"
      accessibilityRole="image" accessibilityLabel="A mosque under a crescent moon and stars">
      <Circle cx={292} cy={34} r={17} fill={gold} />
      <Circle cx={301} cy={29} r={14.5} fill={sky} />
      <Path d={star(36, 26, 8)} fill={gold} />
      <Path d={star(78, 48, 5.5)} fill={gold} opacity={0.8} />
      <Path d={star(246, 60, 6)} fill={gold} opacity={0.9} />
      <Path d={star(120, 20, 5)} fill={gold} opacity={0.7} />
      {/* Minarets */}
      {[52, 272].map(x => (
        <React.Fragment key={x}>
          <Rect x={x} y={58} width={14} height={78} rx={3} fill={wall} />
          <Path d={`M${x - 3} 60 L${x + 7} 34 L${x + 17} 60 Z`} fill={dome} />
          <Circle cx={x + 7} cy={30} r={3.4} fill={gold} />
          <Rect x={x + 4} y={76} width={6} height={12} rx={3} fill={gold} opacity={0.85} />
        </React.Fragment>
      ))}
      {/* Main hall + dome */}
      <Rect x={96} y={92} width={148} height={44} rx={4} fill={wall} />
      <Path d="M104 94 C104 62 136 52 170 34 C204 52 236 62 236 94 Z" fill={dome} />
      <Path d="M170 34 L170 20" stroke={gold} strokeWidth={3} strokeLinecap="round" />
      <Circle cx={170} cy={16} r={4.5} fill={gold} />
      {/* Door + windows */}
      <Path d="M156 136 L156 112 C156 102 184 102 184 112 L184 136 Z" fill={dome} />
      {[116, 208].map(x => (
        <Path key={x} d={`M${x} 126 L${x} 110 C${x} 103 ${x + 14} 103 ${x + 14} 110 L${x + 14} 126 Z`}
          fill={gold} opacity={0.9} />
      ))}
      <Rect x={24} y={134} width={292} height={5} rx={2.5} fill={dome} opacity={0.55} />
    </Svg>
  );
}

export default function Kids() {
  const { colors, settings, resolvedTheme } = useStore();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [data, setData] = useState<KidsData>(EMPTY);
  const dataRef = useRef<KidsData>(EMPTY);
  const [selected, setSelected] = useState(0);
  const [playing, setPlaying] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const playerRef = useRef<AudioPlayer | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then(raw => {
        if (!alive) return;
        const parsed = sanitise(raw ? JSON.parse(raw) : null);
        dataRef.current = parsed;
        setData(parsed);
      })
      .catch(() => {});
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix' })
      .catch(() => {});
    return () => {
      alive = false;
      if (watchdogRef.current) clearTimeout(watchdogRef.current);
      try { playerRef.current?.pause(); playerRef.current?.remove(); } catch { /* noop */ }
      playerRef.current = null;
    };
  }, []);

  const save = useCallback((next: KidsData) => {
    dataRef.current = next;
    setData(next);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const stars = data.lettersSeen.length * LETTER_STARS
    + data.surahsDone.length * SURAH_STARS
    + data.duasDone.length * DUA_STARS;
  const nextBadge = BADGES.find(b => stars < b.stars);

  const tapLetter = (index: number) => {
    setSelected(index);
    const { letter } = LETTERS[index];
    if (!dataRef.current.lettersSeen.includes(letter)) {
      haptic('success');
      save({
        ...dataRef.current,
        lettersSeen: [...dataRef.current.lettersSeen, letter],
      });
    } else {
      haptic('selection');
    }
  };

  const stopAudio = useCallback(() => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    try { playerRef.current?.pause(); playerRef.current?.remove(); } catch { /* noop */ }
    playerRef.current = null;
    setPlaying(null);
    setPaused(false);
  }, []);

  const playSurah = useCallback((surah: number, fallback = false) => {
    // Same tap again: pause / resume.
    if (!fallback && playing === surah && playerRef.current) {
      if (paused) { playerRef.current.play(); setPaused(false); }
      else { playerRef.current.pause(); setPaused(true); }
      haptic('selection');
      return;
    }
    stopAudio();
    setAudioNotice(null);
    // Full-surah recitation, family's reciter first. A few reciters
    // have no full-surah file at their bitrate, so one calm retry
    // with the default voice beats a silent button.
    const reciter = fallback ? 'ar.alafasy' : settings.reciter;
    const uri = `https://cdn.islamic.network/quran/audio-surah/${reciterBitrate(reciter)}/${reciter}/${surah}.mp3`;
    let player: AudioPlayer;
    try {
      player = createAudioPlayer({ uri });
    } catch {
      setAudioNotice('The recitation could not start. Try again in a moment.');
      return;
    }
    playerRef.current = player;
    setPlaying(surah);
    setPaused(false);
    haptic('light');
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = setTimeout(() => {
      if (playerRef.current !== player) return;
      if (!fallback && settings.reciter !== 'ar.alafasy') playSurah(surah, true);
      else {
        stopAudio();
        setAudioNotice('The recitation could not load — you may be offline. Letters and duas still work.');
      }
    }, 15000);
    player.addListener('playbackStatusUpdate', (status: {
      isLoaded?: boolean; didJustFinish?: boolean; error?: string | null;
    }) => {
      if (playerRef.current !== player) return;
      if (status.error) {
        if (!fallback && settings.reciter !== 'ar.alafasy') playSurah(surah, true);
        else {
          stopAudio();
          setAudioNotice('The recitation could not load — you may be offline. Letters and duas still work.');
        }
        return;
      }
      if (status.isLoaded && watchdogRef.current) {
        clearTimeout(watchdogRef.current);
        watchdogRef.current = null;
      }
      if (status.didJustFinish) stopAudio();
    });
    claimAudio(() => killPlayer(player));
    player.play();
  }, [playing, paused, settings.reciter, stopAudio]);

  const toggleSurahDone = (n: number) => {
    const cur = dataRef.current;
    const done = cur.surahsDone.includes(n);
    haptic(done ? 'selection' : 'success');
    save({
      ...cur,
      surahsDone: done ? cur.surahsDone.filter(x => x !== n) : [...cur.surahsDone, n],
    });
  };
  const toggleDuaDone = (id: string) => {
    const cur = dataRef.current;
    const done = cur.duasDone.includes(id);
    haptic(done ? 'selection' : 'success');
    save({
      ...cur,
      duasDone: done ? cur.duasDone.filter(x => x !== id) : [...cur.duasDone, id],
    });
  };

  const letter = LETTERS[selected];
  const letterColour = TILE_COLOURS[selected % TILE_COLOURS.length];
  const sky = resolvedTheme === 'dark' ? '#10241B' : '#E7F3EA';

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 4, paddingBottom: insets.bottom + 40 }}>
      <ScreenSub text="Letters, short surahs and duas — with stars to collect. No ads, no purchases, just learning." />

      {/* Hero + stars */}
      <FadeIn delay={20} style={{ marginHorizontal: space.gutter, marginTop: space.md }}>
        <View style={[s.hero, { backgroundColor: sky, borderColor: colors.border }]}>
          <KidsArt dome={colors.primary} wall={colors.surface}
            gold={colors.gold} sky={sky} />
          <View style={s.starsRow}>
            <Icon name="star.fill" size={34} color={colors.gold} weight="semibold" />
            <Text accessibilityLabel={`You have ${stars} stars`}
              maxFontSizeMultiplier={1.3} style={[s.starsValue, { color: colors.text }]}>
              {stars}
            </Text>
            <Text maxFontSizeMultiplier={1.5} style={[s.starsLabel, { color: colors.muted }]}>
              {stars === 1 ? 'star' : 'stars'} collected
            </Text>
          </View>
          <AnimatedProgress pct={MAX_STARS ? stars / MAX_STARS : 0}
            color={colors.gold} label="Star collection progress" />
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
                  <Icon name="seal" size={15}
                    color={earned ? '#FFFFFF' : colors.muted} weight="semibold" />
                  <Text maxFontSizeMultiplier={1.2} numberOfLines={1}
                    style={[s.badgeLabel, { color: earned ? '#FFFFFF' : colors.muted }]}>
                    {b.label}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      </FadeIn>

      {/* Alphabet */}
      <FadeIn delay={40}>
        <SectionHeader title="Arabic letters" />
        <Text maxFontSizeMultiplier={1.6} style={[s.caption, { color: colors.muted, marginTop: 0 }]}>
          Tap a letter, then say its name out loud together. Each new letter earns a star.
          {' '}{data.lettersSeen.length} of {LETTERS.length} found.
        </Text>
        <View style={[s.letterCard, { backgroundColor: letterColour }]}>
          <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.1}
            style={s.letterBig}>{letter.letter}</Text>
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
          {data.lettersSeen.includes(letter.letter) && (
            <Icon name="star.fill" size={26} color="#FFFFFF" weight="semibold" />
          )}
        </View>
        <View style={s.letterGrid}>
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
      </FadeIn>

      {/* Short surahs */}
      <FadeIn delay={60}>
        <SectionHeader title="Short surahs to memorise" />
        <Text maxFontSizeMultiplier={1.6} style={[s.caption, { color: colors.muted, marginTop: 0 }]}>
          Press play and listen together, a little every day. When you know one by heart,
          tap its star for {SURAH_STARS} stars.
        </Text>
        {!!audioNotice && (
          <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.6}
            style={[s.caption, { color: colors.muted }]}>{audioNotice}</Text>
        )}
        <Group style={{ marginTop: space.md }}>
          {SURAHS.map((surah, i) => {
            const done = data.surahsDone.includes(surah.n);
            const isPlaying = playing === surah.n && !paused;
            return (
              <View key={surah.n} style={[s.surahRow,
                i < SURAHS.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: colors.separator,
                }]}>
                <PressScale onPress={() => playSurah(surah.n)}
                  accessibilityLabel={isPlaying
                    ? `Pause ${surah.name}` : `Listen to ${surah.name}`}
                  style={[s.playButton, { backgroundColor: colors.primary }]}>
                  <Icon name={isPlaying ? 'pause.fill' : 'play.fill'} size={26}
                    color={colors.onPrimary} weight="semibold" />
                </PressScale>
                <Pressable onPress={() => router.push(`/surah/${surah.n}`)}
                  accessibilityRole="button"
                  accessibilityLabel={`Read ${surah.name} with the words`}
                  style={({ pressed }) => [s.surahBody, pressed && { opacity: 0.6 }]}>
                  <Text maxFontSizeMultiplier={1.5} numberOfLines={1}
                    style={[s.surahName, { color: colors.text }]}>
                    {surah.name}
                  </Text>
                  <Text maxFontSizeMultiplier={1.5} numberOfLines={1}
                    style={[s.surahSub, { color: colors.muted }]}>
                    {surah.meaning} · {surah.ayahs} ayahs · tap to read
                  </Text>
                </Pressable>
                <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
                  style={[s.surahArabic, { color: colors.text }]}>{surah.arabic}</Text>
                <PressScale onPress={() => toggleSurahDone(surah.n)}
                  accessibilityLabel={done
                    ? `${surah.name} memorised, tap to undo`
                    : `I memorised ${surah.name}`}
                  selected={done}
                  style={[s.starButton, {
                    backgroundColor: done ? colors.gold : colors.surface2,
                  }]}>
                  <Icon name="star.fill" size={24}
                    color={done ? '#FFFFFF' : colors.muted} weight="semibold" />
                </PressScale>
              </View>
            );
          })}
        </Group>
      </FadeIn>

      {/* Duas */}
      <FadeIn delay={80}>
        <SectionHeader title="Little duas" />
        <Text maxFontSizeMultiplier={1.6} style={[s.caption, { color: colors.muted, marginTop: 0 }]}>
          Say one together at the right moment every day. Learned it? Tap the star
          for {DUA_STARS} stars.
        </Text>
        <View style={{ gap: space.md, marginTop: space.md }}>
          {DUAS.map(dua => {
            const done = data.duasDone.includes(dua.id);
            return (
              <Group key={dua.id}>
                  <View style={s.duaBody}>
                    <View style={s.duaHead}>
                      <Icon name="hands.sparkles.fill" size={20}
                        color={colors.primary} weight="medium" />
                      <Text maxFontSizeMultiplier={1.5}
                        style={[s.duaTitle, { color: colors.text }]}>{dua.title}</Text>
                      <PressScale onPress={() => toggleDuaDone(dua.id)}
                        accessibilityLabel={done
                          ? `${dua.title} dua learned, tap to undo`
                          : `I learned the ${dua.title} dua`}
                        selected={done}
                        style={[s.starButton, {
                          backgroundColor: done ? colors.gold : colors.surface2,
                        }]}>
                        <Icon name="star.fill" size={24}
                          color={done ? '#FFFFFF' : colors.muted} weight="semibold" />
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
        <Text maxFontSizeMultiplier={1.6} style={[s.caption, { color: colors.muted }]}>
          For grown-ups: stars live only on this device, there is nothing to buy and
          no account to make — just a calm corner of ALQIRAA for your child.
        </Text>
      </FadeIn>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  caption: {
    paddingHorizontal: space.gutter, marginTop: 10,
    ...typeScale.footnote, lineHeight: 19,
  },
  hero: {
    borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18, paddingTop: 14, paddingBottom: 18, gap: 10,
  },
  starsRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  starsValue: { fontSize: 36, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  starsLabel: { ...typeScale.headline },
  badgeText: { ...typeScale.subhead, fontWeight: '600' },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderRadius: radius.pill, paddingHorizontal: 12, minHeight: 36,
  },
  badgeLabel: { fontSize: 13, fontWeight: '700' },
  letterCard: {
    flexDirection: 'row', alignItems: 'center', gap: 18,
    marginHorizontal: space.gutter, marginTop: space.md,
    borderRadius: radius.xl, paddingHorizontal: 22, paddingVertical: 14,
    minHeight: 132,
  },
  letterBig: {
    fontFamily: ARABIC_FONT, fontSize: 84, lineHeight: 130, color: '#FFFFFF',
  },
  letterName: { fontSize: 22, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.3 },
  letterWord: {
    fontFamily: ARABIC_FONT, fontSize: 34, lineHeight: 62,
    color: '#FFFFFF', writingDirection: 'rtl', textAlign: 'left',
  },
  letterMeaning: { fontSize: 16, fontWeight: '600', color: 'rgba(255,255,255,0.88)' },
  letterGrid: {
    // Arabic reads right-to-left; the alphabet grid does too.
    flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 10,
    paddingHorizontal: space.gutter, marginTop: space.lg,
  },
  letterTile: {
    width: '22%', flexGrow: 1, minHeight: 76, borderRadius: radius.lg,
    alignItems: 'center', justifyContent: 'center',
  },
  letterTileText: {
    fontFamily: ARABIC_FONT, fontSize: 40, lineHeight: 68, color: '#FFFFFF',
  },
  tileStar: { position: 'absolute', top: 6, right: 6 },
  surahRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: 14, paddingVertical: 12, minHeight: 84,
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
  duaBody: { padding: 18, gap: 8 },
  duaHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  duaTitle: { ...typeScale.headline, flex: 1 },
  duaArabic: {
    fontFamily: ARABIC_FONT, fontSize: 28, lineHeight: 56,
    writingDirection: 'rtl', textAlign: 'right',
  },
  duaSound: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
  duaMeaning: { ...typeScale.subhead, lineHeight: 21 },
});
