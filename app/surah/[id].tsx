import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Animated, AppState, Easing, FlatList, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable,
  ScrollView, Share, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import AsyncStorage from '../../src/storage';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createAudioPlayer, setAudioModeAsync, AudioPlayer } from 'expo-audio';
import { claimAudio, IS_REAL_BUILD, killPlayer, tunePlayer } from '../../src/playback';
import { SymbolView } from 'expo-symbols';
import androidMedium from 'expo-symbols/androidWeights/medium';
import { symbolName } from '../../src/icons';
import {
  Ayah, audioUrl, fetchSurah, fetchSurahInfo, fetchSurahs, fetchTafsir, fetchWords, fetchWordSegments, SurahInfo,
  SurahMeta, TAFSIRS, Word, WordSegment,
} from '../../src/api';
import { tajweedColor, TAJWEED_LEGEND, tajweedSegments } from '../../src/tajweed';
import {
  downloadSurahAudio, downloadSurahText, formatBytes, isTextDownloaded, listAudioDownloads,
  localAudioUri,
} from '../../src/downloads';
import {
  AyahNote, createCollection, HIGHLIGHT_COLORS, HighlightColorId, highlightTint,
  Library, loadLibrary, noteFor, saveNote, subscribeLibrary,
} from '../../src/notes';
import { DARK, RECITERS, useStore, findReciter } from '../../src/store';
import { ARABIC_FONT_BOLD, ARABIC_LINE_HEIGHT, BISMILLAH, motion, radius, space, type } from '../../src/theme';
import {
  AnimatedProgress, arabicText, Chip, ErrorBox, haptic, Icon, Segmented,
  PressScale, PrimaryButton, ReciterAvatar, SkeletonRows, useReduceMotion,
} from '../../src/ui';

type Colors = typeof DARK;

const revelationLabel = (t: string) => (t === 'Meccan' ? 'Makki' : t === 'Medinan' ? 'Madani' : t);

/** Ayah 1 of most surahs arrives with the bismillah prefixed, but its
 *  exact vocalisation is not byte-identical to BISMILLAH for every
 *  surah/edition — an exact startsWith() then shows the bismillah
 *  twice (plate header + ayah 1). Compare the first four words with
 *  diacritics stripped instead. Surah 9 has no bismillah (its first
 *  word never matches) and surah 1's ayah 1 IS the bismillah. */
const stripMarks = (x: string) => x
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/ٱ/g, 'ا').replace(/ٰ/g, '');
export function stripBismillahText(surahNo: number, a: Ayah): string {
  if (a.numberInSurah !== 1 || surahNo === 1 || typeof a.arabic !== 'string') return a.arabic;
  if (a.arabic.startsWith(BISMILLAH)) return a.arabic.slice(BISMILLAH.length).trim();
  const words = a.arabic.split(/\s+/);
  const head = words.slice(0, 4).map(stripMarks).join(' ');
  if (head === 'بسم الله الرحمن الرحيم' && words.length > 4) {
    return words.slice(4).join(' ').trim();
  }
  return a.arabic;
}
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const REPEAT_COUNTS = [1, 2, 3, 5, 10, 0]; // 0 = repeat forever
const REPEAT_DELAYS = [0, 1, 2, 3, 5];
const SLEEP_OPTIONS = [5, 10, 15, 30, 45, 60];
/** An ayah counts as read only after this long actually on screen.
 *  Opening a surah, or flicking past, counts for nothing. */
const DWELL_MS = 2500;

/** Bottom sheet shell shared by tafsir / player / notes / editor. */
function Sheet({ visible, onClose, children }: {
  visible: boolean; onClose: () => void; children: React.ReactNode;
}) {
  const { colors } = useStore();
  const insets = useSafeAreaInsets();
  const reduced = useReduceMotion();
  const backdropAnim = useRef(new Animated.Value(0)).current;
  const sheetAnim = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Drag the grabber down to dismiss, like a native sheet. Only the
  // grabber strip claims the gesture, so sheet content still scrolls;
  // the backdrop fades with the drag so the dismissal feels physical.
  // User-driven motion is allowed even with Reduce Motion on.
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
    onPanResponderMove: (_, g) => { dragY.setValue(Math.max(0, g.dy)); },
    onPanResponderRelease: (_, g) => {
      if (g.dy > 90 || g.vy > 0.7) { haptic('selection'); onCloseRef.current(); }
      else {
        Animated.spring(dragY, {
          toValue: 0, useNativeDriver: true, stiffness: 320, damping: 30, mass: 0.9,
        }).start();
      }
    },
    onPanResponderTerminate: () => { dragY.setValue(0); },
  })).current;
  useEffect(() => {
    if (!visible) return;
    dragY.setValue(0);
    if (reduced) { backdropAnim.setValue(1); sheetAnim.setValue(1); return; }
    backdropAnim.setValue(0); sheetAnim.setValue(0);
    // Native driver only (opacity + transform), shared timings, and
    // a critically-damped spring — bounce on a sheet reads generated.
    const run = Animated.parallel([
      Animated.timing(backdropAnim, {
        toValue: 1, duration: motion.fade, easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }),
      Animated.spring(sheetAnim, {
        toValue: 1, useNativeDriver: true, stiffness: 260, damping: 30, mass: 0.9,
      }),
    ]);
    run.start();
    return () => run.stop();
  }, [visible, backdropAnim, sheetAnim, dragY, reduced]);
  if (!visible) return null;
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      {/* KeyboardAvoidingView so the note editor's Save button is
          never buried under the keyboard. */}
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Animated.View style={[s.backdrop, {
          opacity: Animated.multiply(backdropAnim, dragY.interpolate({
            inputRange: [0, 240], outputRange: [1, 0.25], extrapolate: 'clamp',
          })),
        }]}>
          <Pressable style={{ flex: 1 }} onPress={onClose}
            accessibilityRole="button" accessibilityLabel="Close sheet" />
        </Animated.View>
        <Animated.View accessibilityViewIsModal style={[s.sheet, {
          backgroundColor: colors.surface, paddingBottom: insets.bottom + space.xl,
          transform: [{
            translateY: Animated.add(
              sheetAnim.interpolate({ inputRange: [0, 1], outputRange: [56, 0] }),
              dragY),
          }],
        }]}>
          <View {...pan.panHandlers} style={s.grabberZone}
            accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[s.grabber, { backgroundColor: colors.border }]} />
          </View>
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SheetHead({ title, sub, onClose }: { title: string; sub?: string; onClose: () => void }) {
  const { colors } = useStore();
  return (
    <View style={s.sheetHead}>
      <View style={{ flex: 1 }}>
        <Text accessibilityRole="header" style={[s.sheetTitle, { color: colors.text }]} numberOfLines={1}>{title}</Text>
        {!!sub && <Text style={{ color: colors.muted, ...type.footnote, marginTop: 2 }}>{sub}</Text>}
      </View>
      <PressScale onPress={onClose} haptic="selection" accessibilityLabel="Close" style={s.sheetClose}>
        <Icon name="xmark" size={15} color={colors.muted} weight="semibold" />
      </PressScale>
    </View>
  );
}

/**
 * Row icon that does NOT subscribe to the store. The shared Icon in
 * src/ui.tsx calls useStore(), so every mounted row icon re-rendered
 * on every store write (last-read updates while scrolling, reading
 * counters, bookmarks…) — memo() on the row cannot stop a context
 * consumer inside it. Rows get colours as a stable prop instead.
 */
const RowIcon = memo(function RowIcon({ name, size, color }: {
  name: string; size: number; color: string;
}) {
  return (
    <SymbolView name={symbolName(name) as any} size={size} tintColor={color}
      weight={{ ios: 'medium', android: androidMedium } as any}
      resizeMode="scaleAspectFit" style={{ width: size, height: size }} />
  );
});

/**
 * One ayah block — a section of the mushaf page, not a card.
 *
 * Performance contract (this is what keeps long surahs from blanking):
 *  - No useStore(), no Animated values, no PressScale in the row:
 *    nothing inside subscribes to anything that changes while
 *    scrolling or playing, so memo() actually holds.
 *  - Every prop is a primitive, the stable DARK/LIGHT colour object,
 *    or a stable callback (see rowHandlersRef in the reader). Only
 *    the playing row receives followWords/currentWord, only it
 *    re-renders as words are highlighted.
 *  - The playing highlight is static (soft ground + gold-green
 *    accent bar), not a per-row animation.
 */
const AyahRow = memo(function AyahRow({
  item, surahNo, arabic, colors, isPlaying, paused, bookmarked, hidden,
  showTranslation, showTajweed, theme, arabicSize, translationSize, isLast, dimmed, tint, hasNote,
  followWords, currentWord,
  onPressAyah, onLongPressAyah, onPlay, onBookmark, onOpen, onPractice,
}: {
  item: Ayah; surahNo: number; arabic: string; colors: Colors;
  isPlaying: boolean; paused: boolean;
  bookmarked: boolean; hidden: boolean; showTranslation: boolean;
  showTajweed: boolean; theme: 'light' | 'dark';
  arabicSize: number; translationSize: number; isLast: boolean;
  dimmed: boolean; tint: string | null; hasNote: boolean;
  followWords: Word[] | null; currentWord: number | null;
  onPressAyah: (a: Ayah) => void; onLongPressAyah: (a: Ayah) => void;
  onPlay: (a: Ayah) => void; onBookmark: (a: Ayah) => void;
  onOpen: (a: Ayah) => void; onPractice: (a: Ayah) => void;
}) {
  const [tappedWord, setTappedWord] = useState<number | null>(null);
  // A meaning box opened during one playback must not still be open
  // when this ayah is played again later.
  useEffect(() => { if (!isPlaying) setTappedWord(null); }, [isPlaying]);
  const showFollow = isPlaying && followWords && followWords.length > 0 && !hidden;
  // Mushaf-page Arabic: generous ~2.0 line-height so the vocalised
  // script breathes and lines never collide.
  const arabicStyle = [arabicText(arabicSize), {
    color: colors.text, lineHeight: Math.round(arabicSize * 2.15), paddingHorizontal: 14,
  }];
  // Colour runs for tajweed mode; computed only when the toggle is
  // on, and memoised per ayah text so scrolling never re-derives it.
  const tajweed = useMemo(
    () => (showTajweed ? tajweedSegments(arabic) : null),
    [showTajweed, arabic]);

  return (
    <Pressable onPress={() => onPressAyah(item)} onLongPress={() => onLongPressAyah(item)}
      delayLongPress={350}
      accessibilityRole="button"
      // The ayah itself is the content: a screen-reader user must be
      // able to hear it, not just "Ayah 5, button". Hifz-hidden ayahs
      // stay hidden in speech too — no leaking the memorisation test.
      accessibilityLabel={hidden
        ? `Ayah ${item.numberInSurah}, hidden for memorisation`
        : `Ayah ${item.numberInSurah}. ${arabic}. ${item.translation}`}
      accessibilityHint={hidden
        ? 'Double tap to reveal'
        : 'Double tap for tafsir, word by word and sharing. Long press for note and highlight.'}
      style={({ pressed }) => [
        s.ayah,
        { opacity: dimmed ? 0.32 : 1 },
        isPlaying
          ? { backgroundColor: theme === 'dark' ? 'rgba(53,212,140,0.07)' : 'rgba(8,122,75,0.06)' }
          : tint ? { backgroundColor: tint }
          : pressed ? { backgroundColor: colors.pressed } : null,
        !isLast && {
          borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
        },
      ]}>
      {isPlaying && (
        <View pointerEvents="none"
          style={[s.playingAccent, { backgroundColor: colors.primary }]} />
      )}

      <View style={s.ayahHead}>
        <View style={[s.verseMarker, {
          borderColor: isPlaying ? colors.primary : colors.gold,
          backgroundColor: isPlaying ? colors.surface : 'transparent',
        }]}>
          <Text style={[s.verseMarkerText,
            { color: isPlaying ? colors.primary : colors.goldLight }]}>
            {item.numberInSurah}
          </Text>
        </View>
        <Text style={[s.verseKeyText, { color: isPlaying ? colors.primary : colors.muted }]}>
          {surahNo}:{item.numberInSurah}
          <Text style={{ color: colors.muted }}>{'  ·  Juz '}{item.juz}</Text>
        </Text>
        {isPlaying && (
          <RowIcon name={paused ? 'pause.circle.fill' : 'speaker.wave.2.fill'}
            size={15} color={colors.primary} />
        )}
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => { haptic('selection'); onPlay(item); }} hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={isPlaying && !paused
            ? `Pause ayah ${item.numberInSurah}` : `Play ayah ${item.numberInSurah}`}
          style={({ pressed }) => [s.ayahAction, pressed && { opacity: 0.5 }]}>
          <RowIcon name={isPlaying && !paused ? 'pause.fill' : 'play.fill'} size={17}
            color={isPlaying ? colors.primary : colors.muted} />
        </Pressable>
        <Pressable onPress={() => { haptic(bookmarked ? 'selection' : 'success'); onBookmark(item); }} hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={bookmarked
            ? `Remove bookmark from ayah ${item.numberInSurah}`
            : `Bookmark ayah ${item.numberInSurah}`}
          accessibilityState={{ selected: bookmarked }}
          style={({ pressed }) => [s.ayahAction, pressed && { opacity: 0.5 }]}>
          <RowIcon name={bookmarked ? 'bookmark.fill' : 'bookmark'} size={17}
            color={bookmarked ? colors.primary : colors.muted} />
        </Pressable>
        <Pressable onPress={() => { haptic('selection'); onPractice(item); }} hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Practise reciting ayah ${item.numberInSurah}`}
          style={({ pressed }) => [s.ayahAction, pressed && { opacity: 0.5 }]}>
          <RowIcon name="waveform" size={17} color={colors.muted} />
        </Pressable>
        <Pressable onPress={() => { haptic('selection'); onOpen(item); }} hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Options for ayah ${item.numberInSurah}: note, share, tafsir and word by word`}
          style={({ pressed }) => [s.ayahAction, pressed && { opacity: 0.5 }]}>
          <RowIcon name="ellipsis" size={18}
            color={hasNote ? colors.primary : colors.muted} />
        </Pressable>
      </View>

      {showFollow ? (
        <View>
          <Text style={arabicStyle}>
            {followWords.map((w, i) => (
              <Text key={i}
                accessibilityRole="button"
                accessibilityLabel={`${w.transliteration}: ${w.translation}`}
                accessibilityState={{ selected: tappedWord === i }}
                onPress={() => { haptic('selection'); setTappedWord(tappedWord === i ? null : i); }}
                style={i === currentWord
                  ? { color: colors.gold, fontWeight: '700', textDecorationLine: 'underline', textDecorationColor: colors.gold }
                  : i === tappedWord ? { color: colors.gold } : undefined}>
                {w.arabic}{' '}
              </Text>
            ))}
            <Text style={[s.endMarker, { color: colors.gold }]}>۝{item.numberInSurah}</Text>
          </Text>
          {tappedWord !== null && followWords[tappedWord] && (
            <View style={[s.wordMeaning, { backgroundColor: colors.surface }]}>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>
                {followWords[tappedWord].transliteration}
              </Text>
              <Text style={{ color: colors.muted, ...type.subhead, flexShrink: 1 }}>
                {followWords[tappedWord].translation}
              </Text>
            </View>
          )}
        </View>
      ) : (
        <Text accessibilityLanguage="ar" style={[arabicStyle, { opacity: hidden ? 0.08 : 1 }]}>
          {tajweed
            ? tajweed.map((seg, i) => (
              <Text key={i} style={seg.rule ? { color: tajweedColor(seg.rule, theme) } : undefined}>
                {seg.text}
              </Text>
            ))
            : arabic}{' '}
          <Text style={[s.endMarker, { color: colors.gold }]}>۝{item.numberInSurah}</Text>
        </Text>
      )}
      {hidden && (
        <View style={s.reveal}>
          <RowIcon name="eye" size={16} color={colors.primary} />
          <Text style={{ color: colors.primary, fontSize: 14, lineHeight: 19, fontWeight: '600' }}>Tap to reveal</Text>
        </View>
      )}
      {showTranslation && !hidden && (
        <Text style={[s.translation, {
          color: colors.text, fontSize: translationSize,
          lineHeight: Math.round(translationSize * 1.65),
        }]}>
          {item.translation}
        </Text>
      )}
    </Pressable>
  );
});

type Queue = {
  mode: 'single' | 'chain' | 'range';
  list: number[]; // numberInSurah values, in order
  index: number;
  repeatsLeft: number; // Infinity allowed
  delaySec: number;
};

/** One page of the mushaf: the ayahs of this surah that fall on a
 *  single Madani page (604-page pagination, from the API's per-ayah
 *  page metadata). Old downloads without page metadata fall back to
 *  character-balanced pages, labelled honestly as page x of y. */
type MushafPage = {
  key: string;
  /** Madani page number 1-604, or null for the fallback chunking. */
  pageNo: number | null;
  ayahs: Ayah[];
  juz: number;
};

function groupIntoPages(ayahs: Ayah[]): MushafPage[] {
  if (!ayahs.length) return [];
  if (ayahs.every(a => typeof a.page === 'number')) {
    const pages: MushafPage[] = [];
    for (const a of ayahs) {
      const last = pages[pages.length - 1];
      if (last && last.pageNo === a.page) last.ayahs.push(a);
      else pages.push({ key: `p${a.page}`, pageNo: a.page!, ayahs: [a], juz: a.juz });
    }
    return pages;
  }
  const pages: MushafPage[] = [];
  let cur: Ayah[] = []; let chars = 0;
  for (const a of ayahs) {
    if (cur.length && chars + a.arabic.length > 1150) {
      pages.push({ key: `c${pages.length}`, pageNo: null, ayahs: cur, juz: cur[0].juz });
      cur = []; chars = 0;
    }
    cur.push(a); chars += a.arabic.length;
  }
  if (cur.length) pages.push({ key: `c${pages.length}`, pageNo: null, ayahs: cur, juz: cur[0].juz });
  return pages;
}

/**
 * A single mushaf page. Memoised with primitive-ish props so swiping
 * stays at native paging speed; only the page containing the playing
 * ayah re-renders as recitation advances. Long pages (e.g. 2:282)
 * scroll vertically inside the page rather than shrinking to nothing.
 */
const MushafPageView = memo(function MushafPageView({
  page, width, surahNo, surahName, arabicName, isFirst, isLast, pageLabel,
  colors, arabicSize, playing, paused, dimOthers, dimPage, noteByAyah, resolvedTheme,
  hifz, revealedKey, showTajweed, stripBismillah, onPressAyah, onLongPressAyah,
}: {
  page: MushafPage; width: number; surahNo: number; surahName: string;
  arabicName: string; isFirst: boolean; isLast: boolean; pageLabel: string;
  colors: Colors; arabicSize: number;
  /** Playing ayah ONLY when it is on this page (else null), so a
   *  recitation advancing ayah-to-ayah re-renders one page, not all. */
  playing: number | null; paused: boolean;
  /** Whole page dimmed because recitation is on another page. */
  dimOthers: boolean; dimPage: boolean; noteByAyah: Map<number, AyahNote>;
  resolvedTheme: 'dark' | 'light';
  /** Revealed hifz ayahs ON THIS PAGE as ",3,5," — a Set prop changed
   *  identity on every reveal and re-rendered every mounted page. */
  hifz: boolean; revealedKey: string;
  showTajweed: boolean;
  stripBismillah: (a: Ayah) => string;
  onPressAyah: (a: Ayah) => void; onLongPressAyah: (a: Ayah) => void;
}) {
  const chars = page.ayahs.reduce((sum, a) => sum + a.arabic.length, 0);
  // Fit the page like print: dense pages set slightly smaller.
  const fit = chars <= 850 ? 31 : chars <= 1250 ? 28 : chars <= 1750 ? 25 : 22;
  const size = Math.max(20, Math.min(arabicSize, fit + 4));
  return (
    <View style={{ width, flex: 1, paddingHorizontal: space.gutter }}>
      <View style={[s.pageSheet, {
        backgroundColor: colors.surface, borderColor: colors.border,
        shadowColor: colors.shadow,
      }]}>
        <View style={s.pageHead}>
          <Text style={[s.pageHeadText, { color: colors.muted }]} numberOfLines={1}>
            {surahName}
          </Text>
          <Text style={[s.pageHeadText, { color: colors.muted }]}>
            Juz {page.juz}
          </Text>
        </View>
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}
          contentContainerStyle={s.pageBody}>
          {isFirst && (
            <View style={[s.pagePlate, { borderColor: colors.gold }]}>
              <Text accessibilityLanguage="ar" style={[s.pagePlateArabic, { color: colors.text }]}>{arabicName}</Text>
              <Text style={[s.pagePlateMeta, { color: colors.muted }]}>
                Surah {surahName} · {surahNo}
              </Text>
            </View>
          )}
          {isFirst && surahNo !== 1 && surahNo !== 9 && (
            <Text accessibilityLanguage="ar" style={[arabicText(Math.min(size, 27)), s.pageBismillah, { color: colors.gold }]}>
              {BISMILLAH}
            </Text>
          )}
          <Text accessibilityLanguage="ar" style={[arabicText(size), s.pageText, {
            color: colors.text, lineHeight: Math.round(size * 2.15),
          }]}>
            {page.ayahs.map(a => {
              const isPlaying = playing === a.numberInSurah;
              const note = noteByAyah.get(a.numberInSurah);
              return (
                <Text key={a.number}
                  onPress={() => onPressAyah(a)}
                  onLongPress={() => onLongPressAyah(a)}
                  style={[
                    isPlaying
                      ? { color: colors.primary, backgroundColor: resolvedTheme === 'dark' ? 'rgba(53,212,140,0.10)' : 'rgba(8,122,75,0.08)' }
                      : note?.color
                        ? { backgroundColor: highlightTint(note.color, resolvedTheme) ?? undefined }
                        : undefined,
                    dimPage || (dimOthers && playing !== null && !isPlaying) ? { opacity: 0.35 } : undefined,
                    // Hifz applies on the mushaf page too: hidden
                    // ayahs fade until tapped (onPressAyah reveals).
                    hifz && !revealedKey.includes(`,${a.numberInSurah},`) ? { opacity: 0.08 } : undefined,
                  ]}>
                  {showTajweed && !isPlaying
                    ? tajweedSegments(stripBismillah(a)).map((seg, i) => (
                      <Text key={i} style={seg.rule
                        ? { color: tajweedColor(seg.rule, resolvedTheme) } : undefined}>
                        {seg.text}
                      </Text>
                    ))
                    : stripBismillah(a)}{' '}
                  <Text style={{ color: isPlaying ? colors.primary : colors.gold, fontSize: Math.round(size * 0.72) }}>
                    ۝{a.numberInSurah}
                  </Text>{' '}
                </Text>
              );
            })}
          </Text>
          {isLast && (
            <Text style={[s.pageEnd, { color: colors.muted }]}>
              End of Surah {surahName}
            </Text>
          )}
        </ScrollView>
        <View style={s.pageFoot}>
          <Text style={[s.pageFootText, { color: colors.muted }]}>
            {pageLabel}
            {playing !== null ? ` · Ayah ${playing}${paused ? ' · Paused' : ''}` : ''}
          </Text>
        </View>
      </View>
    </View>
  );
});

type Sleep = { kind: 'off' } | { kind: 'minutes'; endsAt: number } | { kind: 'surah' };
type NoteDraftState = {
  ayah: Ayah; color: HighlightColorId | null; note: string; collectionIds: string[];
};

export default function Reader() {
  const { id, ayah: ayahParam, autoplay } = useLocalSearchParams<{ id: string; ayah?: string; autoplay?: string }>();
  // Keyed by surah: "Next surah" (router.replace to the same route)
  // remounts the reader, so scroll position, audio, hifz reveals and
  // reading measurement can never leak from one surah into the next.
  return <ReaderScreen key={id} surahNo={Number(id)} ayahParam={ayahParam} autoplay={autoplay === '1'} />;
}

function ReaderScreen({ surahNo, ayahParam, autoplay }: { surahNo: number; ayahParam?: string; autoplay?: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    colors, settings, resolvedTheme, update, toggleBookmark, isBookmarked, bookmarks,
    setLastRead, recordAyahsRead,
  } = useStore();
  const [meta, setMeta] = useState<SurahMeta | null>(null);
  const [ayahs, setAyahs] = useState<Ayah[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [readerMode, setReaderMode] = useState<'scroll' | 'page'>('scroll');
  const mushaf = readerMode === 'page';
  const [pageIdx, setPageIdx] = useState(0); // index into `pages` (ascending)
  const [pageReady, setPageReady] = useState(false);
  const [playback, setPlayback] = useState<{ mode: Queue['mode']; from: number; total: number; index: number } | null>(null);
  const [hifz, setHifz] = useState(false);
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const [playing, setPlaying] = useState<number | null>(null); // numberInSurah
  const [paused, setPaused] = useState(false);
  const [waiting, setWaiting] = useState(false); // repeat-delay gap
  const [selected, setSelected] = useState<Ayah | null>(null);
  const [tafsir, setTafsir] = useState<string | null>(null);
  const [tafsirError, setTafsirError] = useState(false);
  const [words, setWords] = useState<Word[] | null>(null);
  const [tappedSheetWord, setTappedSheetWord] = useState<number | null>(null);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [surahInfo, setSurahInfo] = useState<SurahInfo | null>(null);
  const [infoError, setInfoError] = useState(false);
  const [library, setLibrary] = useState<Library>({ notes: [], collections: [] });
  const [draft, setDraft] = useState<NoteDraftState | null>(null);
  const [newCollection, setNewCollection] = useState('');
  const [seenCount, setSeenCount] = useState(0);
  const [nextSurahName, setNextSurahName] = useState<string | null>(null);

  // Player preferences (persisted).
  const [speed, setSpeed] = useState(1);
  const [dimOthers, setDimOthers] = useState(false);
  const [followWords, setFollowWords] = useState(true);
  const [rangeFrom, setRangeFrom] = useState(1);
  const [rangeTo, setRangeTo] = useState(1);
  const [rangeCount, setRangeCount] = useState(3);
  const [rangeDelay, setRangeDelay] = useState(0);
  const [sleep, setSleep] = useState<Sleep>({ kind: 'off' });
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [currentWord, setCurrentWord] = useState<number | null>(null);
  const [playingWords, setPlayingWords] = useState<Word[] | null>(null);
  const [downloadState, setDownloadState] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<'text' | 'audio' | null>(null);
  const [buffering, setBuffering] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  const playerRef = useRef<AudioPlayer | null>(null);
  // Gapless pool: the next three ayahs are created (and buffering)
// ahead of time, keyed by reciter+ayah, so advancing never waits
// on the network or a cold player.
  const prefetchRef = useRef<Map<string, AudioPlayer>>(new Map());
  const queueRef = useRef<Queue | null>(null);
  const delayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Queue waiting out a repeat gap, so pause/resume during the gap
  // works instead of the timer firing through the pause.
  const pendingNextRef = useRef<Queue | null>(null);
  const waitingRef = useRef(false);
  const loadWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<FlatList<Ayah>>(null);
  const pagerRef = useRef<FlatList<MushafPage>>(null);
  const pageIdxRef = useRef(0);
  pageIdxRef.current = pageIdx;
  const pagesRef = useRef<MushafPage[]>([]);
  const metaRef = useRef<SurahMeta | null>(null);
  metaRef.current = meta;
  const ayahsRef = useRef<Ayah[]>([]);
  ayahsRef.current = ayahs;
  const playingRef = useRef<number | null>(null);
  playingRef.current = playing;
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const hifzRef = useRef(false);
  hifzRef.current = hifz;
  const mushafRef = useRef(false);
  mushafRef.current = mushaf;
  const revealedRef = useRef<Set<number>>(new Set());
  revealedRef.current = revealed;
  const speedRef = useRef(1);
  speedRef.current = speed;
  const reciterRef = useRef(settings.reciter);
  reciterRef.current = settings.reciter;
  const sleepRef = useRef<Sleep>({ kind: 'off' });
  sleepRef.current = sleep;
  const segmentsRef = useRef<{ ayah: number; segments: WordSegment[] | null; words: Word[] | null }>(
    { ayah: -1, segments: null, words: null });
  const currentWordRef = useRef<number | null>(null);
  const followWordsRef = useRef(true);
  followWordsRef.current = followWords;

  const loadSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const fresh = () => seq === loadSeqRef.current;
    // A reload (translation change) keeps the surah on screen —
    // swapping to a skeleton/error screen unmounted the player
    // toolbar while audio kept playing with no way to stop it.
    const haveSurah = ayahsRef.current.length > 0;
    if (!haveSurah) setLoading(true);
    setError(null);
    try {
      if (!Number.isInteger(surahNo) || surahNo < 1 || surahNo > 114) {
        throw new Error('bad surah');
      }
      const { meta: m, ayahs: a } = await fetchSurah(surahNo, settings.translation);
      // Translation changed mid-load: the older response must not win.
      if (!fresh()) return;
      // Completeness is non-negotiable: a partial surah must never be
      // presented as the surah. If the payload does not contain every
      // ayah 1..N, show the retry state instead of a truncated reader.
      const complete = m.number === surahNo
        && a.length === m.numberOfAyahs
        && a[0]?.numberInSurah === 1
        && a[a.length - 1]?.numberInSurah === m.numberOfAyahs;
      if (!complete) {
        if (haveSurah) {
          setAudioNotice('That translation could not load in full, so the previous one is still shown.');
          return;
        }
        setMeta(null); setAyahs([]);
        setError(
          `Surah ${m.englishName} did not load in full `
          + `(${a.length} of ${m.numberOfAyahs} ayahs arrived), so it is not `
          + 'shown incomplete. Check your connection and try again.');
        return;
      }
      setMeta(m); setAyahs(a);
      setRangeTo(prev => (prev > 1 ? Math.min(prev, m.numberOfAyahs) : Math.min(5, m.numberOfAyahs)));
    } catch {
      if (!fresh()) return;
      if (haveSurah) {
        setAudioNotice('That translation could not load just now, so the previous one is still shown.');
      } else {
        setError('This surah could not load just now. Download it while online and it will always open offline.');
      }
    } finally { if (fresh()) setLoading(false); }
  }, [surahNo, settings.translation]);
  useEffect(() => { load(); }, [load]);

  // Retry drops the cached payload first: if a truncated response was
  // cached, a plain reload would faithfully return the same partial
  // surah for a week. (Key format mirrors fetchSurah in src/api.ts.)
  const retryLoad = useCallback(async () => {
    await AsyncStorage.removeItem(
      `alqiraa:surah:v2:${surahNo}:${settings.translation}`).catch(() => {});
    load();
  }, [load, surahNo, settings.translation]);

  // Name of the following surah for the end-of-surah footer. The surah
  // list is cached by fetchSurahs, so this is normally instant/offline.
  useEffect(() => {
    if (surahNo >= 114) return;
    let alive = true;
    fetchSurahs()
      .then(list => {
        if (alive) setNextSurahName(list.find(x => x.number === surahNo + 1)?.englishName ?? null);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [surahNo]);

  useEffect(() => {
    loadLibrary().then(setLibrary).catch(() => {});
    return subscribeLibrary(setLibrary);
  }, []);

  useEffect(() => {
    AsyncStorage.getItem('alqiraa:playerPrefs').then(raw => {
      if (!raw) return;
      try {
        const p = JSON.parse(raw);
        if (SPEEDS.includes(p.speed)) setSpeed(p.speed);
        if (typeof p.dimOthers === 'boolean') setDimOthers(p.dimOthers);
        if (typeof p.followWords === 'boolean') setFollowWords(p.followWords);
      } catch { /* defaults */ }
    }).catch(() => {});
  }, []);
  const savePrefs = useCallback((p: Partial<{ speed: number; dimOthers: boolean; followWords: boolean }>) => {
    AsyncStorage.getItem('alqiraa:playerPrefs').then(raw => {
      const cur = raw ? JSON.parse(raw) : {};
      AsyncStorage.setItem('alqiraa:playerPrefs', JSON.stringify({ ...cur, ...p })).catch(() => {});
    }).catch(() => {});
  }, []);

  useEffect(() => {
    // Background + lock-screen playback. In Expo Go the audio mode is
    // accepted but the OS surfaces (lock screen, sustained background)
    // only exist in a dev/production build with the expo-audio config
    // plugin's enableBackgroundPlayback — see report to parent.
    setAudioModeAsync({
      playsInSilentMode: true,
      // Background service cannot start in Expo Go on Android and
      // surfaces a native error toast; real builds only.
      shouldPlayInBackground: IS_REAL_BUILD,
      interruptionMode: 'doNotMix',
    }).catch(() => {});
    return () => {
      if (delayTimerRef.current) clearTimeout(delayTimerRef.current);
      if (loadWatchdogRef.current) clearTimeout(loadWatchdogRef.current);
      try { playerRef.current?.pause(); } catch { /* noop */ }
      playerRef.current?.remove();
      prefetchRef.current.forEach(pl => { try { pl.remove(); } catch { /* noop */ } });
      prefetchRef.current.clear();
    };
  }, []);

  // Opening at a specific ayah (verse of the day, continue reading,
  // bookmarks). scrollToIndex alone silently fails for ayahs far down
  // a long surah — they are not rendered yet, and the old
  // onScrollToIndexFailed was a no-op, so 2:255 opened at ayah 1.
  // Estimate the offset, jump there, then settle precisely once the
  // target row exists (onScrollToIndexFailed below does the retry).
  const targetAyahRef = useRef<number | null>(
    ayahParam && Number(ayahParam) > 1 ? Number(ayahParam) : null);
  useEffect(() => {
    if (!ayahs.length || targetAyahRef.current === null) return;
    const idx = ayahs.findIndex(a => a.numberInSurah === targetAyahRef.current);
    if (idx < 0) {
      setAudioNotice(`Ayah ${targetAyahRef.current} is not in this surah, so it opened at the start.`);
      targetAyahRef.current = null;
      return;
    }
    if (idx === 0) { targetAyahRef.current = null; return; }
    const t = setTimeout(() => {
      try {
        listRef.current?.scrollToIndex({ index: idx, viewPosition: 0.12, animated: false });
      } catch { /* onScrollToIndexFailed takes over */ }
      setTimeout(() => { targetAyahRef.current = null; }, 600);
    }, 60);
    return () => clearTimeout(t);
  }, [ayahs]);

  const onScrollToIndexFailed = useCallback((info: {
    index: number; highestMeasuredFrameIndex: number; averageItemLength: number;
  }) => {
    const list = listRef.current;
    if (!list) return;
    list.scrollToOffset({
      offset: Math.max(0, info.averageItemLength * info.index - 120),
      animated: false,
    });
    setTimeout(() => {
      try {
        listRef.current?.scrollToIndex({
          index: info.index, viewPosition: 0.12, animated: false,
        });
      } catch { /* the offset jump already landed beside the ayah */ }
      targetAyahRef.current = null;
    }, 120);
  }, []);

  /* ---------------- honest reading measurement ---------------- */
  const visibleRef = useRef<Set<number>>(new Set());
  const dwellRef = useRef<Map<number, { accumulated: number; since: number | null }>>(new Map());
  const countedRef = useRef<Set<number>>(new Set());
  const pendingCountRef = useRef<number[]>([]);
  const pendingSecondsRef = useRef(0);
  const mushafVisibleRef = useRef<Set<number>>(new Set());
  const lastReadRef = useRef<number | null>(null);

  const flushMeasurement = useCallback(() => {
    if (pendingCountRef.current.length === 0 && pendingSecondsRef.current < 5) return;
    recordAyahsRead(surahNo, pendingCountRef.current, pendingSecondsRef.current);
    pendingCountRef.current = [];
    pendingSecondsRef.current = 0;
  }, [recordAyahsRead, surahNo]);

  useEffect(() => {
    let ticks = 0;
    const timer = setInterval(() => {
      // Backgrounded/screen-off time is not reading time. (Timers are
      // throttled in the background, not stopped, on Android.)
      if (AppState.currentState !== 'active') return;
      const now = Date.now();
      const visible = mushafRef.current ? mushafVisibleRef.current : visibleRef.current;
      if (visible.size > 0) pendingSecondsRef.current += 1;
      visible.forEach(ayahNo => {
        if (countedRef.current.has(ayahNo)) return;
        // In hifz mode a hidden ayah is not being read until revealed.
        if (hifzRef.current && !revealedRef.current.has(ayahNo)) return;
        const entry = dwellRef.current.get(ayahNo) ?? { accumulated: 0, since: now };
        if (entry.since === null) entry.since = now;
        dwellRef.current.set(ayahNo, entry);
        if (entry.accumulated + (now - entry.since) >= DWELL_MS) {
          countedRef.current.add(ayahNo);
          pendingCountRef.current.push(ayahNo);
          setSeenCount(countedRef.current.size);
        }
      });
      // Ayahs that left the screen bank their dwell; partial credit
      // carries over if the reader scrolls back.
      dwellRef.current.forEach((entry, ayahNo) => {
        if (!visible.has(ayahNo) && entry.since !== null) {
          entry.accumulated += now - entry.since;
          entry.since = null;
        }
      });
      ticks++;
      if (ticks % 5 === 0) flushMeasurement();
    }, 1000);
    return () => { clearInterval(timer); flushMeasurement(); };
  }, [flushMeasurement]);

  // Last-read is written to the store debounced, NOT on every
  // viewability change: each store write re-renders every context
  // consumer on screen, and doing that for every ayah scrolled past
  // was starving the list's render batches (the blanking Zakaria
  // saw). The pending position flushes 900ms after scrolling settles
  // and on unmount, so continue-reading stays accurate.
  const pendingLastReadRef = useRef<{ ayah: number; globalAyah: number } | null>(null);
  const lastReadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushLastRead = useCallback(() => {
    const pending = pendingLastReadRef.current;
    const m = metaRef.current;
    if (!pending || !m) return;
    pendingLastReadRef.current = null;
    setLastRead({
      surah: surahNo, ayah: pending.ayah,
      surahName: m.englishName, globalAyah: pending.globalAyah,
    });
  }, [setLastRead, surahNo]);
  useEffect(() => () => {
    if (lastReadTimerRef.current) clearTimeout(lastReadTimerRef.current);
    flushLastRead();
  }, [flushLastRead]);

  const flushLastReadRef = useRef(flushLastRead);
  flushLastReadRef.current = flushLastRead;
  const onViewable = useRef(({ viewableItems }: any) => {
    const items = (viewableItems ?? []).map((v: any) => v.item as Ayah);
    visibleRef.current = new Set(items.map((a: Ayah) => a.numberInSurah));
    const first = items[0];
    // While a jump to a specific ayah is still settling, the ayahs at
    // the top of the list are briefly "first visible" — recording
    // them would reset continue-reading to ayah 1.
    if (first && targetAyahRef.current === null
      && lastReadRef.current !== first.numberInSurah) {
      lastReadRef.current = first.numberInSurah;
      pendingLastReadRef.current = { ayah: first.numberInSurah, globalAyah: first.number };
      if (lastReadTimerRef.current) clearTimeout(lastReadTimerRef.current);
      lastReadTimerRef.current = setTimeout(() => flushLastReadRef.current(), 900);
    }
  }).current;
  // 15%, not 50%: a very long ayah (2:282) can never be 50% visible,
  // so at 50 it never counted as read and last-read never moved.
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 15 }).current;

  /* ---------------- player engine ---------------- */
  const clearPrefetch = useCallback(() => {
    prefetchRef.current.forEach(pl => { try { pl.remove(); } catch { /* noop */ } });
    prefetchRef.current.clear();
  }, []);

  const stopAudio = useCallback(() => {
    if (delayTimerRef.current) { clearTimeout(delayTimerRef.current); delayTimerRef.current = null; }
    pendingNextRef.current = null; waitingRef.current = false;
    if (loadWatchdogRef.current) { clearTimeout(loadWatchdogRef.current); loadWatchdogRef.current = null; }
    setBuffering(false);
    queueRef.current = null;
    try {
      playerRef.current?.pause();
      if (IS_REAL_BUILD) {
        playerRef.current?.clearLockScreenControls();
      }
    } catch { /* noop */ }
    setPlaying(null); setPaused(false); setWaiting(false); setCurrentWord(null); setPlayback(null);
    clearPrefetch();
  }, [clearPrefetch]);

  const wordIndexAt = useCallback((seconds: number, duration: number): number | null => {
    const { segments, words: w } = segmentsRef.current;
    if (!w || w.length === 0) return null;
    if (segments && segments.length > 0) {
      const ms = seconds * 1000;
      // Segment word numbers may be 0- or 1-based depending on source;
      // infer from the range rather than assuming.
      const maxWord = Math.max(...segments.map(sg => sg.word));
      const offset = maxWord >= w.length ? 1 : 0;
      const hit = segments.find(sg => ms >= sg.startMs && ms < sg.endMs);
      if (hit) return Math.min(w.length - 1, Math.max(0, hit.word - offset));
      return null;
    }
    // No timing data for this reciter: proportional estimate by word
    // length. Ayah-level highlight remains the primary signal.
    if (!duration || duration <= 0) return null;
    const weights = w.map(x => Math.max(2, x.arabic.length));
    const total = weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    const target = (seconds / duration) * total;
    for (let i = 0; i < weights.length; i++) {
      acc += weights[i];
      if (target < acc) return i;
    }
    return w.length - 1;
  }, []);

  const finishedPlayerRef = useRef<AudioPlayer | null>(null);
  const lastStartRef = useRef(0);
  const startAyahRef = useRef<(queue: Queue) => void>(() => {});
  const startAyah = useCallback((queue: Queue, startPaused = false) => {
    // A repeat-gap timer from the previous queue must never fire
    // into this one (tapping another ayah / changing reciter during
    // the gap used to get hijacked back to the old queue).
    if (delayTimerRef.current) { clearTimeout(delayTimerRef.current); delayTimerRef.current = null; }
    pendingNextRef.current = null; waitingRef.current = false;
    const ayahNo = queue.list[queue.index];
    // Double-tap / autoplay+manual guard: re-starting the ayah that
    // just started would stack a second player on the same audio.
    const nowMs = Date.now();
    if (playingRef.current === ayahNo && nowMs - lastStartRef.current < 900) return;
    lastStartRef.current = nowMs;
    const ayah = ayahsRef.current.find(a => a.numberInSurah === ayahNo);
    if (!ayah) { stopAudio(); return; }
    const reciter = reciterRef.current;
    const uri = localAudioUri(reciter, surahNo, ayah.number) ?? audioUrl(reciter, ayah.number);

    let player: AudioPlayer;
    const poolKey = `${reciter}:${ayahNo}`;
    const pooled = prefetchRef.current.get(poolKey);
    if (pooled) {
      player = pooled;
      prefetchRef.current.delete(poolKey);
    } else {
      // A jump to an unpooled ayah: stale pool entries are for a
      // different place in the surah — drop them, start fresh.
      clearPrefetch();
      player = tunePlayer(createAudioPlayer({ uri }, { updateInterval: 100 }));
    }
    killPlayer(playerRef.current);
    playerRef.current = player;
    finishedPlayerRef.current = null;
    queueRef.current = queue;
    setPlayback({ mode: queue.mode, from: queue.list[0], total: queue.list.length, index: queue.index });
    setPlaying(ayahNo); setPaused(false); setWaiting(false);
    setAudioNotice(null);
    setBuffering(uri.startsWith('http') && !startPaused);
    if (loadWatchdogRef.current) clearTimeout(loadWatchdogRef.current);
    {
      // A dead connection (or a corrupt local file) must not leave a
      // silent "playing" state: if nothing has loaded in 15s, stop
      // and say so calmly. While paused, keep waiting instead.
      const armWatchdog = () => {
        loadWatchdogRef.current = setTimeout(() => {
          if (playerRef.current !== player) return;
          if (pausedRef.current) { armWatchdog(); return; }
          stopAudio();
          setAudioNotice('Recitation could not load — you may be offline. Download this surah\'s audio while online and it will always play.');
        }, 15000);
      };
      armWatchdog();
    }
    setCurrentWord(null); currentWordRef.current = null;
    segmentsRef.current = { ayah: ayahNo, segments: null, words: null };
    setPlayingWords(null);

    try {
      player.setPlaybackRate(speedRef.current);
      // In Expo Go on Android this native call fails with a system
      // toast ("Failed to activate lock screen controls") that JS
      // cannot catch — only activate in a real build.
      if (IS_REAL_BUILD) {
        player.setActiveForLockScreen(true, {
        title: `${metaRef.current?.englishName ?? 'Surah'} · Ayah ${ayahNo}`,
        artist: findReciter(reciter)?.label ?? 'ALQIRAA',
          albumTitle: 'ALQIRAA',
        });
      }
    } catch { /* lock screen is a dev-build surface; playback continues */ }

    // Word follow-along data for this ayah (only when enabled).
    // Guard on the segments object identity, not just the ayah
    // number: restarting the same ayah in a new reciter must not
    // accept the old reciter's timings landing late.
    const segState = segmentsRef.current;
    if (followWordsRef.current) fetchWords(surahNo, ayahNo).then(w => {
      if (segmentsRef.current === segState && playingRef.current === ayahNo) {
        segState.words = w;
        setPlayingWords(w);
      }
    }).catch(() => {});
    if (followWordsRef.current) fetchWordSegments(reciter, surahNo, ayahNo).then(seg => {
      if (segmentsRef.current === segState && playingRef.current === ayahNo) {
        segState.segments = seg;
      }
    }).catch(() => {});

    // Preload the next three ayahs (wrapping on repeats) so the
    // recitation flows with no network or cold-start gap.
    {
      const upcoming: number[] = [];
      for (let k = 1; k <= 3; k++) {
        const n = queue.list[queue.index + k]
          ?? (queue.repeatsLeft > 1 || queue.repeatsLeft === Infinity
            ? queue.list[(queue.index + k) % queue.list.length] : undefined);
        if (n !== undefined && n !== ayahNo && !upcoming.includes(n)) upcoming.push(n);
      }
      // Prune pool entries that are no longer upcoming.
      for (const [key, pl] of [...prefetchRef.current]) {
        if (!upcoming.some(n => key === `${reciter}:${n}`)) {
          try { pl.remove(); } catch { /* noop */ }
          prefetchRef.current.delete(key);
        }
      }
      for (const n of upcoming) {
        const key = `${reciter}:${n}`;
        if (prefetchRef.current.has(key)) continue;
        const nextAyah = ayahsRef.current.find(a => a.numberInSurah === n);
        if (!nextAyah) continue;
        const nextUri = localAudioUri(reciter, surahNo, nextAyah.number)
          ?? audioUrl(reciter, nextAyah.number);
        try {
          prefetchRef.current.set(key,
            tunePlayer(createAudioPlayer({ uri: nextUri }, { updateInterval: 100 })));
        } catch { /* the ayah will load on demand instead */ }
      }
    }

    if (queue.mode !== 'single' && !mushafRef.current) {
      try {
        listRef.current?.scrollToIndex({ index: ayahNo - 1, viewPosition: 0.25, animated: true });
      } catch { /* row not laid out yet */ }
    }

    player.addListener('playbackStatusUpdate', (status: any) => {
      if (playerRef.current !== player) return;
      if (status.error) {
        stopAudio();
        setAudioNotice('Recitation could not load — you may be offline. Download this surah\'s audio while online and it will always play.');
        return;
      }
      if (status.isLoaded) {
        if (loadWatchdogRef.current) { clearTimeout(loadWatchdogRef.current); loadWatchdogRef.current = null; }
        setBuffering(!!status.isBuffering && !pausedRef.current);
      }
      if (status.isLoaded && !status.didJustFinish) {
        const idx = wordIndexAt(status.currentTime ?? 0, status.duration ?? 0);
        if (idx !== currentWordRef.current) {
          currentWordRef.current = idx;
          setCurrentWord(idx);
        }
      }
      // Gapless swap: per-ayah files carry a breath of trailing
      // silence. When the next ayah is already pooled and no repeat
      // gap is set, advance ~0.25s before the file ends so the
      // recitation flows like one continuous reading.
      const qNow = queueRef.current;
      const earlySwap = !status.didJustFinish && status.isLoaded
        && !pausedRef.current && qNow && qNow.delaySec === 0
        && qNow.index + 1 < qNow.list.length
        && status.duration > 1.5
        && (status.currentTime ?? 0) >= status.duration - 0.25;
      if (!status.didJustFinish && !earlySwap) return;
      // didJustFinish can be delivered more than once for one play;
      // advancing twice would skip an ayah (and double-count reads).
      if (finishedPlayerRef.current === player) return;
      finishedPlayerRef.current = player;
      // Listened to completion counts as read, once per day per ayah.
      recordAyahsRead(surahNo, [ayahNo], status.duration ?? 0);
      if (!countedRef.current.has(ayahNo)) {
        countedRef.current.add(ayahNo);
        setSeenCount(countedRef.current.size);
      }
      const sl = sleepRef.current;
      if (sl.kind === 'minutes' && Date.now() >= sl.endsAt) { stopAudio(); return; }
      const q = queueRef.current;
      if (!q) { setPlaying(null); return; }
      const advance = (next: Queue) => {
        if (next.list[next.index] === ayahNo && q.delaySec === 0) {
          queueRef.current = next;
          setPlayback({ mode: next.mode, from: next.list[0], total: next.list.length, index: next.index });
          setCurrentWord(null); currentWordRef.current = null;
          player.seekTo(0).then(() => {
            // The user may have stopped / tapped another ayah while
            // the seek was in flight; never resurrect a replaced
            // player over the new one.
            if (playerRef.current !== player) return;
            finishedPlayerRef.current = null;
            player.play();
          }).catch(() => {
            if (playerRef.current === player) startAyahRef.current(next);
          });
          return;
        }
        if (q.delaySec > 0 && q.mode === 'range') {
          setWaiting(true); waitingRef.current = true;
          pendingNextRef.current = next;
          delayTimerRef.current = setTimeout(() => {
            pendingNextRef.current = null; waitingRef.current = false;
            startAyahRef.current(next);
          }, q.delaySec * 1000);
        } else {
          startAyahRef.current(next);
        }
      };
      if (q.index + 1 < q.list.length) {
        advance({ ...q, index: q.index + 1 });
      } else if (q.repeatsLeft === Infinity || q.repeatsLeft > 1) {
        advance({
          ...q, index: 0,
          repeatsLeft: q.repeatsLeft === Infinity ? Infinity : q.repeatsLeft - 1,
        });
      } else {
        // End of surah / range / single ayah. A sleep timer set to
        // "end of surah" also lands here and simply stops.
        stopAudio();
      }
    });
    // Single-player guarantee: claiming playback kills any other
    // player in the app (mix player, previews, a previous reader),
    // so recitation can never echo over itself.
    claimAudio(() => killPlayer(player));
    player.play();
    if (startPaused) {
      // Skipping / changing reciter while paused stays paused.
      try { player.pause(); } catch { /* noop */ }
      setPaused(true);
      setBuffering(false);
    }
  }, [surahNo, clearPrefetch, stopAudio, wordIndexAt, recordAyahsRead]);
  startAyahRef.current = startAyah;

  const playSingle = useCallback((ayah: Ayah) => {
    startAyah({ mode: 'single', list: [ayah.numberInSurah], index: 0, repeatsLeft: 1, delaySec: 0 });
  }, [startAyah]);

  const playFrom = useCallback((fromAyah: number) => {
    const list = ayahsRef.current
      .map(a => a.numberInSurah).filter(n => n >= fromAyah);
    if (list.length) startAyah({ mode: 'chain', list, index: 0, repeatsLeft: 1, delaySec: 0 });
  }, [startAyah]);

  /** The one clear button Zakaria asked for: recite the whole surah,
   *  ayah 1 to the end, continuously, in the chosen reciter's voice. */
  const playWholeSurah = useCallback(() => { playFrom(1); }, [playFrom]);

  const skipAyah = useCallback((dir: 1 | -1) => {
    const q = queueRef.current;
    if (!q) return;
    const next = q.index + dir;
    if (next < 0 || next >= q.list.length) return;
    if (delayTimerRef.current) { clearTimeout(delayTimerRef.current); delayTimerRef.current = null; }
    pendingNextRef.current = null; waitingRef.current = false; setWaiting(false);
    startAyah({ ...q, index: next }, pausedRef.current);
  }, [startAyah]);

  // Arriving from the surah list's play button: start the whole surah
  // as soon as it has loaded in full. Once only.
  const autoplayDoneRef = useRef(false);
  useEffect(() => {
    if (!autoplay || autoplayDoneRef.current || !ayahs.length || !meta) return;
    autoplayDoneRef.current = true;
    playWholeSurah();
  }, [autoplay, ayahs, meta, playWholeSurah]);

  const playRange = useCallback(() => {
    const from = Math.min(rangeFrom, rangeTo);
    const to = Math.max(rangeFrom, rangeTo);
    const list = ayahsRef.current.map(a => a.numberInSurah).filter(n => n >= from && n <= to);
    if (!list.length) return;
    startAyah({
      mode: 'range', list, index: 0,
      repeatsLeft: rangeCount === 0 ? Infinity : rangeCount,
      delaySec: rangeDelay,
    });
    setPlayerOpen(false);
  }, [rangeFrom, rangeTo, rangeCount, rangeDelay, startAyah]);

  const togglePlayPause = useCallback(() => {
    if (playingRef.current === null) return;
    // Pausing during a repeat gap: hold the pending ayah instead of
    // letting the timer fire through the pause; resume re-arms it.
    if (waitingRef.current && pendingNextRef.current) {
      if (pausedRef.current) {
        const next = pendingNextRef.current;
        setPaused(false);
        delayTimerRef.current = setTimeout(() => {
          pendingNextRef.current = null; waitingRef.current = false;
          startAyahRef.current(next);
        }, Math.max(0, next.delaySec) * 1000);
      } else {
        if (delayTimerRef.current) { clearTimeout(delayTimerRef.current); delayTimerRef.current = null; }
        setPaused(true);
      }
      return;
    }
    const p = playerRef.current;
    if (!p) return;
    if (pausedRef.current) { p.play(); setPaused(false); }
    else { p.pause(); setPaused(true); setBuffering(false); }
  }, []);

  const changeSpeed = useCallback((rate: number) => {
    setSpeed(rate); savePrefs({ speed: rate });
    try { playerRef.current?.setPlaybackRate(rate); } catch { /* applies next ayah */ }
  }, [savePrefs]);

  const changeReciter = useCallback((reciter: string) => {
    if (reciter === reciterRef.current) return; // re-tapping must not restart the ayah
    update({ reciter });
    reciterRef.current = reciter;
    clearPrefetch();
    const q = queueRef.current;
    if (q && playingRef.current !== null) {
      // In a repeat gap the pending ayah will start in the new voice
      // on its own; restarting here would replay the finished ayah.
      if (waitingRef.current && pendingNextRef.current) return;
      // Restart the current ayah in the new voice, same queue
      // position, preserving pause.
      startAyah({ ...q }, pausedRef.current);
    }
  }, [update, clearPrefetch, startAyah]);

  // Sleep timer: tick the label, stop when it expires even mid-ayah.
  useEffect(() => {
    if (sleep.kind !== 'minutes') return;
    const timer = setInterval(() => {
      setNowTick(Date.now());
      if (Date.now() >= sleep.endsAt) {
        setSleep({ kind: 'off' });
        // Already paused: the timer expiring must not throw away the
        // queue/position the user paused at.
        if (!pausedRef.current) {
          haptic('success');
          stopAudio();
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [sleep, stopAudio]);

  const sleepLabel = sleep.kind === 'minutes'
    ? `${Math.max(0, Math.ceil((sleep.endsAt - nowTick) / 60000))} min left`
    : sleep.kind === 'surah' ? 'End of surah' : 'Off';

  // Turning follow-along on mid-ayah fetches that ayah's words now,
  // instead of silently doing nothing until the next ayah.
  useEffect(() => {
    if (!followWords || playing === null) return;
    const segState = segmentsRef.current;
    if (segState.ayah !== playing || segState.words) return;
    fetchWords(surahNo, playing).then(w => {
      if (segmentsRef.current === segState && playingRef.current === playing) {
        segState.words = w;
        setPlayingWords(w);
      }
    }).catch(() => {});
    fetchWordSegments(reciterRef.current, surahNo, playing).then(seg => {
      if (segmentsRef.current === segState && playingRef.current === playing) {
        segState.segments = seg;
      }
    }).catch(() => {});
  }, [followWords, playing, surahNo]);

  /* ---------------- notes / highlights ---------------- */
  const libraryRef = useRef(library);
  libraryRef.current = library;
  const openNoteEditor = useCallback((ayah: Ayah) => {
    const existing = noteFor(libraryRef.current, surahNo, ayah.numberInSurah);
    setDraft({
      ayah,
      color: existing?.color ?? null,
      note: existing?.note ?? '',
      collectionIds: existing?.collectionIds ?? [],
    });
    setNewCollection('');
  }, [surahNo]);

  const saveDraft = useCallback(async () => {
    if (!draft) return;
    const m = metaRef.current;
    try {
      await saveNote({
        surah: surahNo, ayah: draft.ayah.numberInSurah,
        surahName: m?.englishName ?? '',
        arabic: stripBismillahText(surahNo, draft.ayah), translation: draft.ayah.translation,
        color: draft.color, note: draft.note, collectionIds: draft.collectionIds,
      });
    } catch { return; /* keep the editor open with the text intact */ }
    haptic('success');
    setDraft(null);
  }, [draft, surahNo]);

  // Closing the editor with unsaved changes asks first — a backdrop
  // tap used to silently throw away a typed note.
  const closeDraft = useCallback(() => {
    if (!draft) return;
    const existing = noteFor(libraryRef.current, surahNo, draft.ayah.numberInSurah);
    const dirty = draft.note !== (existing?.note ?? '')
      || draft.color !== (existing?.color ?? null)
      || draft.collectionIds.join(',') !== (existing?.collectionIds ?? []).join(',')
      || newCollection.trim().length > 0;
    if (!dirty) { setDraft(null); return; }
    Alert.alert('Discard this note?', 'Your changes have not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => setDraft(null) },
    ]);
  }, [draft, newCollection, surahNo]);

  const surahNotes = useMemo(
    () => library.notes.filter(n => n.surah === surahNo)
      .sort((a, b) => a.ayah - b.ayah),
    [library, surahNo]);
  const noteByAyah = useMemo(() => {
    const map = new Map<number, AyahNote>();
    surahNotes.forEach(n => map.set(n.ayah, n));
    return map;
  }, [surahNotes]);

  /* ---------------- downloads (this surah) ---------------- */
  const downloadingRef = useRef<'text' | 'audio' | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const [downloadDoneTick, setDownloadDoneTick] = useState(0);
  const [focusTick, setFocusTick] = useState(0);
  // Returning from Downloads must refresh the saved badges.
  useFocusEffect(useCallback(() => { setFocusTick(t => t + 1); }, []));

  const downloadThisSurah = useCallback(async (kind: 'text' | 'audio') => {
    // Guard on in-flight, not on the status message: the message
    // stays set after success, which used to block every later
    // download (including the "run again to resume" it suggested).
    if (downloadingRef.current) return;
    downloadingRef.current = kind;
    setDownloading(kind);
    const show = (msg: string) => { if (mountedRef.current) setDownloadState(msg); };
    try {
      if (kind === 'text') {
        show('Downloading text…');
        const bytes = await downloadSurahText(surahNo, settings.translation);
        show(`Text saved offline · ${formatBytes(bytes)}`);
      } else {
        show('Downloading audio…');
        // Progress fires per network chunk; throttle the state (and
        // the folder rescans it used to trigger) to ~4x/sec.
        let lastAt = 0; let lastDone = -1;
        const res = await downloadSurahAudio(surahNo, settings.reciter, settings.translation,
          p => {
            const now = Date.now();
            if (p.done === lastDone && now - lastAt < 250) return;
            lastDone = p.done; lastAt = now;
            show(`Downloading audio · ${p.done}/${p.total} ayahs · ${formatBytes(p.bytes)}`);
          });
        show(res.failed
          ? `Audio saved with ${res.failed} ayahs missing · ${formatBytes(res.bytes)} — run again to resume`
          : `Audio saved offline · ${formatBytes(res.bytes)}`);
      }
      haptic('success');
    } catch {
      show('Download paused — connection lost. Tap download again to resume.');
    } finally {
      downloadingRef.current = null;
      if (mountedRef.current) {
        setDownloading(null);
        setDownloadDoneTick(t => t + 1);
      }
    }
  }, [surahNo, settings.translation, settings.reciter]);

  // Memoised: these scan the download folders, and this screen
  // re-renders on every highlighted word during playback. They
  // refresh when a download finishes or the screen regains focus —
  // not on every progress tick.
  const textDownloaded = useMemo(
    () => isTextDownloaded(surahNo, settings.translation),
    [surahNo, settings.translation, downloadDoneTick, focusTick]);
  const audioState = useMemo(
    () => listAudioDownloads(settings.reciter).get(surahNo),
    [surahNo, settings.reciter, downloadDoneTick, focusTick]);

  /* ---------------- misc row callbacks ---------------- */
  const sheetSeqRef = useRef(0);
  const loadTafsir = useCallback((ayah: Ayah, tafsirId: number) => {
    const seq = ++sheetSeqRef.current;
    const fresh = () => seq === sheetSeqRef.current;
    setTafsir(null); setTafsirError(false);
    // Tapping ayah B (or another tafsir) while A's tafsir is in
    // flight must not show A's text under B.
    fetchTafsir(surahNo, ayah.numberInSurah, tafsirId)
      .then(x => { if (fresh()) setTafsir(x); })
      .catch(() => { if (fresh()) setTafsirError(true); });
  }, [surahNo]);
  // Words get their own sequence: switching tafsir mid-load must
  // not discard the word-by-word result (and vice versa).
  const wordsSeqRef = useRef(0);
  const openActions = useCallback((ayah: Ayah) => {
    const seq = ++wordsSeqRef.current;
    const fresh = () => seq === wordsSeqRef.current;
    setSelected(ayah);
    setWords(null); setTappedSheetWord(null);
    loadTafsir(ayah, settings.tafsir);
    fetchWords(surahNo, ayah.numberInSurah)
      .then(x => { if (fresh()) setWords(x); })
      .catch(() => { if (fresh()) setWords([]); });
  }, [surahNo, settings.tafsir, loadTafsir]);
  const loadSurahInfo = useCallback(() => {
    setInfoError(false);
    fetchSurahInfo(surahNo).then(setSurahInfo).catch(() => setInfoError(true));
  }, [surahNo]);
  const retrySheet = useCallback(() => {
    if (selected) openActions(selected);
  }, [selected, openActions]);

  const shareAyah = useCallback((ayah: Ayah) => {
    const arabic = stripBismillahText(surahNo, ayah);
    Share.share({
      message: ayah.translation
        ? `${arabic}\n\n"${ayah.translation}"\n— Quran ${surahNo}:${ayah.numberInSurah} (${metaRef.current?.englishName ?? ''})\nvia ALQIRAA`
        : `${arabic}\n\n— Quran ${surahNo}:${ayah.numberInSurah} (${metaRef.current?.englishName ?? ''})\nvia ALQIRAA`,
    }).catch(() => {});
  }, [surahNo]);

  const stripBismillah = useCallback(
    (a: Ayah) => stripBismillahText(surahNo, a), [surahNo]);

  const onPressAyah = useCallback((ayah: Ayah) => {
    if (hifzRef.current && !revealedRef.current.has(ayah.numberInSurah)) {
      haptic('selection');
      setRevealed(prev => new Set(prev).add(ayah.numberInSurah));
    } else {
      openActions(ayah);
    }
  }, [openActions]);

  const onPlayRow = useCallback((ayah: Ayah) => {
    if (playingRef.current === ayah.numberInSurah) togglePlayPause();
    else playSingle(ayah);
  }, [playSingle, togglePlayPause]);

  const onBookmarkRow = useCallback((ayah: Ayah) => {
    toggleBookmark({
      surah: surahNo, ayah: ayah.numberInSurah,
      surahName: metaRef.current?.englishName ?? '', arabic: stripBismillah(ayah),
    });
  }, [surahNo, toggleBookmark, stripBismillah]);

  const onPracticeRow = useCallback((ayah: Ayah) => {
    router.push({
      pathname: '/practice',
      params: { surah: String(surahNo), ayah: String(ayah.numberInSurah) },
    });
  }, [router, surahNo]);

  // Reading-time estimate: Arabic at a careful recitation pace plus
  // translation at normal reading speed. Labelled an estimate.
  const estimate = useMemo(() => {
    if (!ayahs.length) return null;
    const arabicChars = ayahs.reduce((sum, a) => sum + a.arabic.length, 0);
    const translationWords = ayahs.reduce(
      (sum, a) => sum + a.translation.split(/\s+/).filter(Boolean).length, 0);
    const minutes = arabicChars / 850 + (settings.showTranslation ? translationWords / 200 : 0);
    const remaining = minutes * Math.max(0, 1 - seenCount / ayahs.length);
    return { total: Math.max(1, Math.round(minutes)), remaining: Math.max(0, Math.round(remaining)) };
  }, [ayahs, settings.showTranslation, seenCount]);

  // Bookmarked ayahs in this surah as a Set: row props stay primitive
  // booleans, and the set only changes identity on a bookmark change.
  const bookmarkedSet = useMemo(() => {
    const set = new Set<number>();
    bookmarks.forEach(b => { if (b.surah === surahNo) set.add(b.ayah); });
    return set;
  }, [bookmarks, surahNo]);

  // renderItem is permanently stable. Everything volatile is read
  // through rowStateRef, and FlatList is told exactly when rows may
  // look different via extraData below. Previously renderItem changed
  // identity on every playback tick / word highlight / bookmark
  // (isBookmarked itself changes identity whenever bookmarks change),
  // so VirtualizedList re-rendered every mounted cell constantly and
  // render batches fell behind the scroll — blank rows.
  const rowStateRef = useRef<any>(null);
  rowStateRef.current = {
    colors, playing, paused: paused || waiting, bookmarkedSet, hifz, revealed,
    showTranslation: settings.showTranslation,
    showTajweed: settings.showTajweed,
    arabicSize: settings.arabicSize, translationSize: settings.translationSize,
    ayahCount: ayahs.length, dimOthers, noteByAyah, resolvedTheme,
    followWords, playingWords, currentWord,
  };
  const rowHandlersRef = useRef<any>(null);
  rowHandlersRef.current = {
    onPressAyah, openNoteEditor, onPlayRow, onBookmarkRow, openActions, stripBismillah,
    onPracticeRow,
  };
  // Stable wrappers handed to rows: identity never changes, so memo
  // comparisons never fail on callbacks.
  const rowOnPress = useCallback((a: Ayah) => rowHandlersRef.current.onPressAyah(a), []);
  const rowOnLongPress = useCallback((a: Ayah) => { haptic('selection'); rowHandlersRef.current.openNoteEditor(a); }, []);
  const rowOnPlay = useCallback((a: Ayah) => rowHandlersRef.current.onPlayRow(a), []);
  const rowOnBookmark = useCallback((a: Ayah) => rowHandlersRef.current.onBookmarkRow(a), []);
  const rowOnOpen = useCallback((a: Ayah) => rowHandlersRef.current.openActions(a), []);
  const rowOnPractice = useCallback((a: Ayah) => rowHandlersRef.current.onPracticeRow(a), []);

  const renderAyah = useCallback(({ item, index }: { item: Ayah; index: number }) => {
    const st = rowStateRef.current;
    const note = st.noteByAyah.get(item.numberInSurah);
    const isPlaying = st.playing === item.numberInSurah;
    return (
      <AyahRow item={item} surahNo={surahNo}
        arabic={rowHandlersRef.current.stripBismillah(item)}
        colors={st.colors}
        isPlaying={isPlaying}
        paused={isPlaying && st.paused}
        bookmarked={st.bookmarkedSet.has(item.numberInSurah)}
        hidden={st.hifz && !st.revealed.has(item.numberInSurah)}
        showTranslation={st.showTranslation}
        showTajweed={st.showTajweed} theme={st.resolvedTheme}
        arabicSize={st.arabicSize} translationSize={st.translationSize}
        isLast={index === st.ayahCount - 1}
        dimmed={st.dimOthers && st.playing !== null && !isPlaying}
        tint={highlightTint(note?.color, st.resolvedTheme)}
        hasNote={!!note}
        followWords={isPlaying && st.followWords ? st.playingWords : null}
        currentWord={isPlaying ? st.currentWord : null}
        onPressAyah={rowOnPress} onLongPressAyah={rowOnLongPress}
        onPlay={rowOnPlay} onBookmark={rowOnBookmark} onOpen={rowOnOpen}
        onPractice={rowOnPractice} />
    );
  }, [surahNo, rowOnPress, rowOnLongPress, rowOnPlay, rowOnBookmark, rowOnOpen, rowOnPractice]);

  // Precise invalidation for the stable renderItem: changes only when
  // something a row actually displays changes. (Sets/maps are folded
  // in by their contents — all small.)
  const listExtraData = [
    playing, paused, waiting, currentWord, hifz, dimOthers, followWords,
    settings.showTranslation, settings.showTajweed,
    settings.arabicSize, settings.translationSize,
    resolvedTheme, ayahs.length,
    playingWords ? `${playing}:${playingWords.length}` : '',
    [...bookmarkedSet].join(','),
    hifz ? [...revealed].join(',') : '',
    surahNotes.map(n => `${n.ayah}${n.color ?? ''}`).join(','),
  ].join('|');

  /* ---------------- mushaf page mode ---------------- */
  const pages = useMemo(() => groupIntoPages(ayahs), [ayahs]);
  pagesRef.current = pages;
  const { width: pageWidth } = useWindowDimensions();
  // RTL paging: data is reversed and we start at the end, so the
  // first page sits on the right and swiping RIGHT turns to the
  // next page — exactly like an Arabic book. Native paging snap.
  const reversedPages = useMemo(() => [...pages].reverse(), [pages]);

  const setMode = useCallback((mode: 'scroll' | 'page') => {
    setReaderMode(mode);
    AsyncStorage.setItem('alqiraa:readerMode', mode).catch(() => {});
    if (mode === 'page') {
      // Open at the page of the ayah being read/played, else remembered.
      const focus = playingRef.current ?? lastReadRef.current ?? 1;
      const idx = pagesRef.current.findIndex(pg =>
        pg.ayahs.some(a => a.numberInSurah === focus));
      if (idx >= 0) setPageIdx(idx);
      setPageReady(true);
    }
  }, []);

  // Restore mode + remembered page once the surah is in.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (!ayahs.length || restoredRef.current) return;
    restoredRef.current = true;
    (async () => {
      const [mode, savedPage] = await Promise.all([
        AsyncStorage.getItem('alqiraa:readerMode').catch(() => null),
        AsyncStorage.getItem(`alqiraa:mushafPage:${surahNo}`).catch(() => null),
      ]);
      const pgs = groupIntoPages(ayahsRef.current);
      let idx = 0;
      const target = ayahParam ? Number(ayahParam) : null;
      if (target && target > 1) {
        const found = pgs.findIndex(pg => pg.ayahs.some(a => a.numberInSurah === target));
        if (found >= 0) idx = found;
      } else if (savedPage) {
        const found = pgs.findIndex(pg => pg.pageNo === Number(savedPage));
        if (found >= 0) idx = found;
        else if (Number(savedPage) >= 0 && Number(savedPage) < pgs.length) idx = Number(savedPage);
      }
      setPageIdx(idx);
      if (mode === 'page') setReaderMode('page');
      setPageReady(true);
    })();
  }, [ayahs, surahNo, ayahParam]);

  // The page on screen is "visible" for dwell measurement from the
  // moment it shows — previously only a swipe set this, so the
  // first mushaf page never counted as read.
  useEffect(() => {
    if (!mushaf || !pageReady) return;
    const pg = pages[pageIdx];
    if (pg) mushafVisibleRef.current = new Set(pg.ayahs.map(a => a.numberInSurah));
  }, [mushaf, pageReady, pages, pageIdx]);

  const onPageSettled = useCallback((idx: number) => {
    setPageIdx(idx);
    const pg = pagesRef.current[idx];
    if (!pg) return;
    AsyncStorage.setItem(`alqiraa:mushafPage:${surahNo}`,
      String(pg.pageNo ?? idx)).catch(() => {});
    mushafVisibleRef.current = new Set(pg.ayahs.map(a => a.numberInSurah));
    const first = pg.ayahs[0];
    if (first) {
      pendingLastReadRef.current = { ayah: first.numberInSurah, globalAyah: first.number };
      if (lastReadTimerRef.current) clearTimeout(lastReadTimerRef.current);
      lastReadTimerRef.current = setTimeout(() => flushLastReadRef.current(), 900);
    }
  }, [surahNo]);

  // Recitation follow: turn the page as the playing ayah crosses one.
  const reducedMotion = useReduceMotion();
  useEffect(() => {
    if (!mushaf || playing === null || !pages.length) return;
    const idx = pages.findIndex(pg => pg.ayahs.some(a => a.numberInSurah === playing));
    if (idx >= 0 && idx !== pageIdxRef.current) {
      setPageIdx(idx);
      pagerRef.current?.scrollToIndex({
        index: pages.length - 1 - idx, animated: !reducedMotion,
      });
    }
  }, [mushaf, playing, pages, reducedMotion]);

  // Immersive reading: the player pill slides away while scrolling
  // down through the surah and returns on scroll-up, near the top,
  // or from the mini control it leaves behind. It never hides while
  // recitation is playing — controls stay put while listening, and
  // the auto-follow scroll must not fight the user for them.
  const [chromeHidden, setChromeHidden] = useState(false);
  const chromeHiddenRef = useRef(false);
  const chromeAnim = useRef(new Animated.Value(0)).current;
  const lastScrollYRef = useRef(0);
  const setChrome = useCallback((hidden: boolean) => {
    if (chromeHiddenRef.current === hidden) return;
    chromeHiddenRef.current = hidden;
    setChromeHidden(hidden);
  }, []);
  useEffect(() => {
    // Mushaf mode has no vertical scroll to bring the pill back with.
    if (playing !== null || mushaf) setChrome(false);
  }, [playing, mushaf, setChrome]);
  useEffect(() => {
    if (reducedMotion) { chromeAnim.setValue(chromeHidden ? 1 : 0); return; }
    const run = Animated.spring(chromeAnim, {
      toValue: chromeHidden ? 1 : 0, useNativeDriver: true,
      stiffness: 300, damping: 32, mass: 0.9,
    });
    run.start();
    return () => run.stop();
  }, [chromeHidden, chromeAnim, reducedMotion]);
  const onReaderScroll = useCallback((e: { nativeEvent: { contentOffset: { y: number } } }) => {
    const y = e.nativeEvent.contentOffset.y;
    const dy = y - lastScrollYRef.current;
    lastScrollYRef.current = y;
    if (playingRef.current !== null) return;
    if (y < 140) setChrome(false);
    else if (dy > 8) setChrome(true);
    else if (dy < -8) setChrome(false);
  }, [setChrome]);

  const renderPage = useCallback(({ item, index }: { item: MushafPage; index: number }) => {
    const ascending = pagesRef.current.length - 1 - index;
    const pg = item;
    const containsPlaying = playing !== null
      && pg.ayahs.some(a => a.numberInSurah === playing);
    return (
      <MushafPageView page={pg} width={pageWidth} surahNo={surahNo}
        surahName={metaRef.current?.englishName ?? ''}
        arabicName={metaRef.current?.name ?? ''}
        isFirst={ascending === 0} isLast={ascending === pagesRef.current.length - 1}
        pageLabel={pg.pageNo !== null
          ? `Page ${pg.pageNo} of 604`
          : `Page ${ascending + 1} of ${pagesRef.current.length}`}
        colors={colors} arabicSize={settings.arabicSize}
        playing={containsPlaying ? playing : null}
        paused={containsPlaying && (paused || waiting)}
        dimOthers={dimOthers} dimPage={dimOthers && playing !== null && !containsPlaying}
        noteByAyah={noteByAyah} resolvedTheme={resolvedTheme}
        hifz={hifz}
        revealedKey={hifz
          ? `,${pg.ayahs.filter(a => revealed.has(a.numberInSurah)).map(a => a.numberInSurah).join(',')},`
          : ''}
        showTajweed={settings.showTajweed}
        stripBismillah={stripBismillah}
        onPressAyah={rowOnPress} onLongPressAyah={rowOnLongPress} />
    );
  }, [pageWidth, surahNo, colors, settings.arabicSize, settings.showTajweed, playing, paused, waiting,
      dimOthers, noteByAyah, resolvedTheme, hifz, revealed,
      stripBismillah, rowOnPress, rowOnLongPress]);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: space.md }}>
        <Text accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}
          style={[s.loadingLabel, { color: colors.muted }]}>
          Loading the complete surah…
        </Text>
        <SkeletonRows count={6} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: space.xl }}>
        <ErrorBox message={error} onRetry={retryLoad} />
      </View>
    );
  }

  // Organised like the head of a mushaf page — surah plate, then
  // bismillah, then ayah 1 — but compact: top bar + plate + bismillah
  // together stay under ~230pt, so the first ayahs are already on
  // screen when the surah opens. It also says, plainly, that this is
  // the complete surah and how many ayahs it contains.
  const reciterLabel = findReciter(settings.reciter)?.label ?? 'Reciter';
  const wholePlaying = playback?.mode === 'chain' && playback.from === 1 && playing !== null;

  /** THE button: one clear, prominent control that recites the whole
   *  surah start to finish. While it plays it becomes pause/resume
   *  with ayah progress and a stop control. */
  const playWholeButton = meta && !playing ? (
    <View style={s.playWholeWrap}>
      {/* Stop sits beside, not inside, the play control: nested
          pressables can both fire (stop + pause) and confuse
          screen readers with a button inside a button. */}
      <View style={[s.playWhole, {
        backgroundColor: colors.primary, shadowColor: colors.primary,
      }]}>
        <PressScale
          onPress={() => wholePlaying ? togglePlayPause() : playWholeSurah()}
          haptic="light"
          accessibilityLabel={wholePlaying
            ? (paused ? 'Resume whole surah' : 'Pause whole surah')
            : `Play whole surah ${meta.englishName}`}
          style={s.playWholeMain}>
          <View style={[s.playWholeCircle, { backgroundColor: colors.onPrimary }]}>
            <Icon name={wholePlaying && !paused ? 'pause.fill' : 'play.fill'}
              size={20} color={colors.primary} weight="semibold" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[s.playWholeTitle, { color: colors.onPrimary }]} numberOfLines={1}>
              {wholePlaying
                ? `${paused ? 'Paused' : buffering ? 'Loading' : 'Playing'} · Ayah ${playing} of ${meta.numberOfAyahs}`
                : 'Play whole surah'}
            </Text>
            <Text style={[s.playWholeSub, { color: colors.onPrimary }]} numberOfLines={1}>
              {reciterLabel} · {meta.numberOfAyahs} ayahs · continuous
              {audioState ? ' · downloaded' : ''}
            </Text>
          </View>
        </PressScale>
        {wholePlaying && (
          <PressScale onPress={stopAudio} haptic="selection" accessibilityLabel="Stop recitation"
            style={s.playWholeStop}>
            <Icon name="stop.fill" size={17} color={colors.onPrimary} weight="semibold" />
          </PressScale>
        )}
      </View>
      {wholePlaying && (
        <View style={s.playWholeProgress}>
          <AnimatedProgress pct={(playing ?? 0) / meta.numberOfAyahs} height={3} label="Recitation progress" />
        </View>
      )}
    </View>
  ) : null;

  const modeToggle = (
    <View style={s.modeToggleWrap}>
      <Segmented
        options={[
          { key: 'scroll', label: 'Scroll' },
          { key: 'page', label: 'Mushaf pages' },
        ]}
        value={readerMode}
        onChange={m => setMode(m as 'scroll' | 'page')} />
    </View>
  );

  const header = (
    <View>
      {!!meta && (
        <View style={[s.plate, { borderColor: colors.gold }]}>
          <View style={[s.plateInner, { borderColor: colors.border }]}>
            <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.25} style={[s.plateArabic, { color: colors.text }]}>{meta.name}</Text>
            <Text style={[s.plateMeta, { color: colors.muted }]}>
              {meta.englishName} · {meta.englishNameTranslation} · {revelationLabel(meta.revelationType)}
            </Text>
            <View style={[s.plateComplete, { backgroundColor: colors.primarySoft }]}>
              <Icon name="checkmark.circle.fill" size={13} color={colors.primary} weight="semibold" />
              <Text style={[s.plateCompleteText, { color: colors.primary }]}>
                Complete surah · ayahs 1–{meta.numberOfAyahs}
                {estimate ? ` · ~${estimate.total} min` : ''}
                {textDownloaded || audioState ? ' · Offline' : ''}
              </Text>
            </View>
            {seenCount > 0 && (
              <Text style={[s.plateProgress, { color: colors.primary }]}>
                {seenCount} of {meta.numberOfAyahs} ayahs read this session
                {estimate && estimate.remaining > 0 ? ` · ~${estimate.remaining} min left` : ''}
              </Text>
            )}
          </View>
        </View>
      )}

      {playWholeButton}
      {modeToggle}

      {surahNo !== 1 && surahNo !== 9 && (
        <Text accessibilityLanguage="ar" style={[arabicText(Math.min(settings.arabicSize, 28)), s.bismillah,
          { color: colors.gold }]}>
          {BISMILLAH}
        </Text>
      )}
    </View>
  );

  // End of the page: confirms the surah is finished — all N ayahs —
  // and offers the next surah, like turning the page.
  const footer = meta ? (
    <View style={s.footer}>
      <Text style={[s.footerTitle, { color: colors.text }]}>
        End of Surah {meta.englishName}
      </Text>
      <Text style={[s.footerSub, { color: colors.muted }]}>
        {meta.numberOfAyahs} ayahs · complete
        {seenCount > 0 ? ` · ${seenCount} read this session` : ''}
      </Text>
      {surahNo < 114 ? (
        <PressScale
          onPress={() => { stopAudio(); router.replace(`/surah/${surahNo + 1}`); }}
          haptic="light"
          accessibilityLabel={nextSurahName
            ? `Read next surah, ${nextSurahName}` : 'Read next surah'}
          style={[s.nextSurahBtn, { backgroundColor: colors.primary }]}>
          <Text style={[s.nextSurahText, { color: colors.onPrimary }]}>
            Next surah{nextSurahName ? ` · ${nextSurahName}` : ` · ${surahNo + 1}`}
          </Text>
          <Icon name="chevron.right" size={13} color={colors.onPrimary} weight="semibold" />
        </PressScale>
      ) : (
        <Text style={[s.footerSub, { color: colors.muted, marginTop: 14 }]}>
          You have reached the end of the Quran.
        </Text>
      )}
      <PressScale
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/quran'))}
        haptic="selection"
        accessibilityLabel="Back to surah list" style={s.footerListBtn}>
        <Text style={{ color: colors.primary, ...type.subhead, fontWeight: '600' }}>
          All surahs
        </Text>
      </PressScale>
    </View>
  ) : null;

  const toolbar = (
    <Animated.View
      pointerEvents={chromeHidden ? 'none' : 'auto'}
      accessibilityElementsHidden={chromeHidden}
      importantForAccessibility={chromeHidden ? 'no-hide-descendants' : 'auto'}
      style={[s.toolbar, {
        bottom: insets.bottom + 12,
        backgroundColor: colors.surface,
        borderColor: colors.separator, shadowColor: colors.shadow,
        opacity: chromeAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
        transform: [{
          translateY: chromeAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 110] }),
        }],
      }]}>
      {!!playing && !!meta && (
        <View style={s.toolbarProgress}>
          <AnimatedProgress pct={playing / meta.numberOfAyahs} height={2} label="Recitation progress" />
        </View>
      )}
      <View style={s.pillRow}>
        <PressScale
          onPress={() => playing ? togglePlayPause() : playFrom(1)}
          haptic="selection"
          accessibilityLabel={playing ? (paused ? 'Resume' : 'Pause') : 'Play whole surah'}
          style={[s.playCircle, { backgroundColor: colors.primary }]}>
          <Icon name={playing && !paused ? 'pause.fill' : 'play.fill'} size={19}
            color={colors.onPrimary} weight="semibold" />
        </PressScale>
        <Pressable onPress={() => setPlayerOpen(true)} accessibilityRole="button"
          accessibilityLabel="Player options: speed, repeat, sleep, reciter"
          style={({ pressed }) => [s.pillCentre, pressed && { opacity: 0.6 }]}>
          <Text style={[s.pillTitle, { color: colors.text }]} numberOfLines={1}>
            {playing
              ? `Ayah ${playing}${meta ? ` of ${meta.numberOfAyahs}` : ''}${paused ? ' · Paused' : buffering ? ' · Loading' : waiting ? ' · Gap' : ''}`
              : 'Play whole surah'}
          </Text>
          <Text style={[s.pillSub, { color: colors.muted }]} numberOfLines={1}>
            {playing ? reciterLabel : `${reciterLabel} · ${meta?.englishName ?? 'Surah'}`}
            {speed !== 1 ? ` · ${speed}×` : ''}
            {sleep.kind !== 'off' ? ` · sleep ${sleepLabel}` : ''}
          </Text>
        </Pressable>
        {!!playing && playback && playback.total > 1 && (
          <>
            <PressScale onPress={() => skipAyah(-1)} haptic="selection"
              disabled={playback.index <= 0}
              accessibilityLabel="Previous ayah" style={s.pillIconBtn}>
              <Icon name="backward.fill" size={17} color={colors.text} weight="semibold" />
            </PressScale>
            <PressScale onPress={() => skipAyah(1)} haptic="selection"
              disabled={playback.index >= playback.total - 1}
              accessibilityLabel="Next ayah" style={s.pillIconBtn}>
              <Icon name="forward.fill" size={17} color={colors.text} weight="semibold" />
            </PressScale>
          </>
        )}
        {!!playing && (
          <PressScale onPress={stopAudio} haptic="selection" accessibilityLabel="Stop"
            style={s.pillIconBtn}>
            <Icon name="stop.fill" size={17} color={colors.text} weight="semibold" />
          </PressScale>
        )}
        <PressScale onPress={() => setPlayerOpen(true)} haptic="selection"
          accessibilityLabel="Player settings" style={s.pillIconBtn}>
          <Icon name="slider.horizontal.3" size={20}
            color={speed !== 1 || sleep.kind !== 'off' ? colors.primary : colors.text} weight="regular" />
        </PressScale>
      </View>
    </Animated.View>
  );

  const stepper = (label: string, value: number, set: (n: number) => void) => (
    <View style={s.stepperWrap}>
      <Text style={[s.stepperLabel, { color: colors.muted }]}>{label}</Text>
      <View style={[s.stepper, { backgroundColor: colors.surface2 }]}>
        <PressScale onPress={() => set(Math.max(1, value - 1))} haptic="selection"
          accessibilityLabel={`Decrease ${label}`} style={s.stepperBtn}>
          <Icon name="minus" size={15} color={colors.text} weight="semibold" />
        </PressScale>
        <Text accessibilityLabel={`${label}: ${value}`} style={[s.stepperValue, { color: colors.text }]}>{value}</Text>
        <PressScale onPress={() => set(Math.min(meta?.numberOfAyahs ?? value, value + 1))}
          haptic="selection" accessibilityLabel={`Increase ${label}`} style={s.stepperBtn}>
          <Icon name="plus" size={15} color={colors.text} weight="semibold" />
        </PressScale>
      </View>
    </View>
  );

  const toggleRow = (label: string, sub: string, value: boolean, onToggle: () => void, last = false) => (
    <Pressable onPress={() => { haptic('selection'); onToggle(); }}
      accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={label}
      accessibilityHint={sub}
      style={({ pressed }) => [
        s.toggleRow,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
        pressed && { backgroundColor: colors.pressed },
      ]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, ...type.subhead, fontWeight: '600' }}>{label}</Text>
        <Text style={{ color: colors.muted, ...type.footnote, marginTop: 2 }}>{sub}</Text>
      </View>
      <View style={[s.switchTrack, { backgroundColor: value ? colors.primary : colors.surface2 }]}>
        <View style={[s.switchThumb, {
          backgroundColor: colors.surface, shadowColor: colors.shadow,
          transform: [{ translateX: value ? 20 : 2 }],
        }]} />
      </View>
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{
        title: meta ? `Surah ${meta.englishName}` : 'Surah',
        headerRight: () => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <PressScale onPress={() => setNotesOpen(true)} haptic="selection" hitSlop={6}
              accessibilityLabel={surahNotes.length ? `Notes, ${surahNotes.length} in this surah` : 'Notes in this surah'}
              style={s.topBarBtn}>
              <Icon name="note.text" size={24} weight="semibold" solid
                color={surahNotes.length ? colors.primary : colors.text} />
            </PressScale>
            <PressScale onPress={() => {
                setInfoOpen(true);
                if (!surahInfo) loadSurahInfo();
              }} haptic="selection" hitSlop={6}
              accessibilityLabel="About this surah" style={s.topBarBtn}>
              <Icon name="info.circle.fill" size={24} weight="semibold" solid color={colors.text} />
            </PressScale>
            <PressScale onPress={() => setDisplayOpen(true)} haptic="selection" hitSlop={6}
              accessibilityLabel="Display options" style={s.topBarBtn}>
              <Icon name="textformat.size" size={24} weight="bold" solid color={colors.text} />
            </PressScale>
          </View>
        ),
      }} />
      {mushaf ? (
        <View style={{ flex: 1, paddingBottom: insets.bottom + 86 }}>
          {playWholeButton}
          {modeToggle}
          {pageReady && pages.length > 0 ? (
            <FlatList key={`pager-${pageWidth}`} ref={pagerRef} data={reversedPages}
              keyExtractor={pg => pg.key}
              renderItem={renderPage}
              horizontal pagingEnabled showsHorizontalScrollIndicator={false}
              getItemLayout={(_, index) => ({
                length: pageWidth, offset: pageWidth * index, index,
              })}
              initialScrollIndex={Math.max(0, pages.length - 1 - pageIdx)}
              initialNumToRender={1} maxToRenderPerBatch={2} windowSize={5}
              removeClippedSubviews={Platform.OS === 'android'}
              onMomentumScrollEnd={e => {
                const revIdx = Math.round(e.nativeEvent.contentOffset.x / pageWidth);
                const idx = pages.length - 1 - revIdx;
                if (idx >= 0 && idx < pages.length) onPageSettled(idx);
              }}
              extraData={`${playing}|${paused}|${waiting}|${dimOthers}|${settings.arabicSize}|${resolvedTheme}|${hifz}|${hifz ? [...revealed].join(',') : ''}|${surahNotes.map(n => `${n.ayah}${n.color ?? ''}`).join(',')}`} />
          ) : (
            <SkeletonRows count={4} />
          )}
          <Text style={[s.pageHint, { color: colors.muted }]}>
            {hifz ? 'Hifz · tap a hidden ayah to reveal it' : 'Swipe right for the next page · tap an ayah for options'}
            {pages[pageIdx]?.pageNo ? ` · Page ${pages[pageIdx].pageNo} of 604` : ''}
          </Text>
        </View>
      ) : (
        <FlatList ref={listRef} data={ayahs} keyExtractor={a => String(a.number)}
          renderItem={renderAyah}
          extraData={listExtraData}
          ListHeaderComponent={header}
          ListFooterComponent={footer ?? undefined}
          contentContainerStyle={{ paddingBottom: 230 }}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={viewabilityConfig}
          onScroll={onReaderScroll} scrollEventThrottle={64}
          keyboardDismissMode="on-drag"
          onScrollToIndexFailed={onScrollToIndexFailed}
          initialNumToRender={ayahs.length <= 40 ? Math.max(1, ayahs.length) : 12}
          maxToRenderPerBatch={6}
          windowSize={7}
          removeClippedSubviews={Platform.OS === 'android'}
          updateCellsBatchingPeriod={16} />
      )}
      {!!audioNotice && (
        <View accessibilityLiveRegion="polite" style={{
          position: 'absolute', left: space.gutter, right: space.gutter, bottom: insets.bottom + 96,
          backgroundColor: colors.surface, borderColor: colors.border,
          borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, padding: space.lg,
          flexDirection: 'row', alignItems: 'center', gap: space.sm,
          shadowColor: colors.shadow, shadowOpacity: 0.12, shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 }, elevation: 4,
        }}>
          <Icon name="wifi.slash" size={18} color={colors.muted} weight="medium" />
          <Text style={{ flex: 1, color: colors.text, ...type.footnote }}>{audioNotice}</Text>
          <PressScale onPress={() => setAudioNotice(null)} haptic="selection" hitSlop={10}
            accessibilityLabel="Dismiss">
            <Icon name="xmark" size={14} color={colors.muted} weight="semibold" />
          </PressScale>
        </View>
      )}
      {toolbar}
      {chromeHidden && (
        <PressScale onPress={() => setChrome(false)} haptic="selection"
          accessibilityLabel="Show player controls"
          style={[s.miniChrome, {
            bottom: insets.bottom + 12, backgroundColor: colors.surface,
            borderColor: colors.separator, shadowColor: colors.shadow,
          }]}>
          <Icon name="play.fill" size={17} color={colors.primary} weight="semibold" />
        </PressScale>
      )}

      {/* -------- ayah sheet: tafsir + word by word -------- */}
      <Sheet visible={!!selected} onClose={() => setSelected(null)}>
        {selected && (
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={s.sheetHead}>
              <View style={[s.versePill, { backgroundColor: colors.primarySoft }]}>
                <Text style={[s.verseKey, { color: colors.primary }]}>
                  {surahNo}:{selected.numberInSurah}
                </Text>
              </View>
              <Text style={[s.sheetTitle, { color: colors.text }]} numberOfLines={1}>
                {meta?.englishName}
              </Text>
              <View style={{ flex: 1 }} />
              <PressScale onPress={() => setSelected(null)} haptic="selection"
                accessibilityLabel="Close" style={s.sheetClose}>
                <Icon name="xmark" size={15} color={colors.muted} weight="semibold" />
              </PressScale>
            </View>

            <Text accessibilityLanguage="ar" style={[arabicText(settings.arabicSize), { color: colors.text, marginTop: 8 }]}>
              {stripBismillah(selected)}
            </Text>
            <Text style={[s.sheetTranslation, { color: colors.text }]}>
              {selected.translation}
            </Text>

            <View style={s.actions}>
              {[
                {
                  icon: playing === selected.numberInSurah && !paused ? 'pause.fill' : 'play.fill',
                  label: playing === selected.numberInSurah ? (paused ? 'Resume' : 'Pause') : 'Listen',
                  active: playing === selected.numberInSurah,
                  onPress: () => onPlayRow(selected),
                },
                {
                  icon: isBookmarked(surahNo, selected.numberInSurah) ? 'bookmark.fill' : 'bookmark',
                  label: isBookmarked(surahNo, selected.numberInSurah) ? 'Bookmarked' : 'Bookmark',
                  active: isBookmarked(surahNo, selected.numberInSurah),
                  onPress: () => onBookmarkRow(selected),
                },
                {
                  icon: 'note.text', label: 'Note',
                  active: noteByAyah.has(selected.numberInSurah),
                  onPress: () => { const a = selected; setSelected(null); openNoteEditor(a); },
                },
                {
                  icon: 'waveform', label: 'Practise', active: false,
                  onPress: () => { const a = selected; setSelected(null); onPracticeRow(a); },
                },
                { icon: 'square.and.arrow.up', label: 'Share', active: false, onPress: () => shareAyah(selected) },
              ].map(a => (
                <PressScale key={a.label} onPress={a.onPress} accessibilityLabel={a.label}
                  haptic="selection"
                  style={[s.actionBtn,
                    { backgroundColor: a.active ? colors.primarySoft : colors.surface2 }]}>
                  <Icon name={a.icon} size={19} color={a.active ? colors.primary : colors.text} weight="medium" />
                  <Text style={{ color: a.active ? colors.primary : colors.text, ...type.footnote, fontWeight: '600' }}>
                    {a.label}
                  </Text>
                </PressScale>
              ))}
            </View>

            <Text style={[s.section, { color: colors.muted }]}>Word by word · tap a word</Text>
            {words === null ? <Text style={{ color: colors.muted }}>Loading…</Text> :
              words.length === 0 ? (
                <View>
                  <Text style={{ color: colors.muted, lineHeight: 20 }}>
                    Word by word is not available offline for this ayah yet.
                  </Text>
                  <PressScale onPress={retrySheet} haptic="selection" accessibilityLabel="Try loading again"
                    style={{ marginTop: space.sm, alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}>
                    <Text style={{ color: colors.primary, ...type.subhead, fontWeight: '600' }}>Try Again</Text>
                  </PressScale>
                </View>
              ) : (
                <View>
                  {tappedSheetWord !== null && words[tappedSheetWord] && (
                    <View style={[s.wordMeaning, { backgroundColor: colors.primarySoft, marginBottom: 10 }]}>
                      <Text style={{ color: colors.text, ...type.subhead, fontWeight: '700' }}>
                        {words[tappedSheetWord].transliteration}
                      </Text>
                      <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 19, flexShrink: 1 }}>
                        {words[tappedSheetWord].translation}
                      </Text>
                    </View>
                  )}
                  <View style={s.words}>
                    {words.map((w, i) => (
                      <Pressable key={i}
                        onPress={() => { haptic('selection'); setTappedSheetWord(tappedSheetWord === i ? null : i); }}
                        accessibilityRole="button"
                        accessibilityLabel={`${w.transliteration}: ${w.translation}`}
                        accessibilityState={{ selected: tappedSheetWord === i }}
                        style={[s.word, {
                          backgroundColor: tappedSheetWord === i ? colors.primarySoft : colors.surface2,
                        }]}>
                        <Text style={[arabicText(21), s.wordArabic, { color: colors.text }]}>{w.arabic}</Text>
                        {!!w.transliteration && (
                          <Text style={{ color: colors.primary, ...type.caption, fontWeight: '700' }}>{w.transliteration}</Text>
                        )}
                        <Text style={{ color: colors.muted, ...type.caption, fontWeight: '400', letterSpacing: 0, textAlign: 'center' }}>
                          {w.translation}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}

            <Text style={[s.section, { color: colors.muted }]}>
              Tafsir · {TAFSIRS.find(t => t.id === settings.tafsir)?.label ?? TAFSIRS[0].label}
            </Text>
            <View style={[s.chipRow, { marginBottom: space.md }]}>
              {TAFSIRS.map(t => (
                <Chip key={t.id} label={`${t.label} · ${t.language}`}
                  active={settings.tafsir === t.id}
                  accessibilityLabel={`Tafsir: ${t.label}, in ${t.language}`}
                  onPress={() => {
                    if (settings.tafsir === t.id) return;
                    update({ tafsir: t.id });
                    loadTafsir(selected, t.id);
                  }} />
              ))}
            </View>
            {tafsirError || tafsir === '' ? (
              <View>
                <Text style={{ color: colors.muted, ...type.subhead, lineHeight: 22 }}>
                  Tafsir is not available offline for this ayah yet. It
                  loads when you are back online.
                </Text>
                <PressScale onPress={retrySheet} haptic="selection" accessibilityLabel="Try loading tafsir again"
                  style={{ marginTop: space.sm, alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}>
                  <Text style={{ color: colors.primary, ...type.subhead, fontWeight: '600' }}>Try Again</Text>
                </PressScale>
              </View>
            ) : (
              <Text style={{ color: colors.text, ...type.subhead, lineHeight: 25 }}>
                {tafsir ?? 'Loading tafsir…'}
              </Text>
            )}
            <View style={{ marginTop: space.xxl }}>
              <PrimaryButton label="Close" onPress={() => setSelected(null)} />
            </View>
          </ScrollView>
        )}
      </Sheet>


      {/* -------- about this surah -------- */}
      <Sheet visible={infoOpen} onClose={() => setInfoOpen(false)}>
        <ScrollView showsVerticalScrollIndicator={false}>
          <SheetHead title={`About Surah ${meta?.englishName ?? ''}`}
            sub={meta ? `${meta.englishNameTranslation} · ${revelationLabel(meta.revelationType)} · ${meta.numberOfAyahs} ayahs` : ''}
            onClose={() => setInfoOpen(false)} />
          {surahInfo && (surahInfo.text || surahInfo.short) ? (
            <>
              {!!surahInfo.short && (
                <Text style={{ color: colors.primary, ...type.subhead, fontWeight: '600', lineHeight: 22, marginTop: space.sm }}>
                  {surahInfo.short}
                </Text>
              )}
              <Text style={{ color: colors.text, ...type.subhead, lineHeight: 24, marginTop: space.md }}>
                {surahInfo.text}
              </Text>
              {!!surahInfo.source && (
                <Text style={[s.finePrint, { color: colors.muted, marginTop: 16 }]}>
                  Source: {surahInfo.source}
                </Text>
              )}
            </>
          ) : infoError || surahInfo ? (
            <View style={{ marginTop: space.sm }}>
              <Text style={{ color: colors.muted, ...type.subhead, lineHeight: 22 }}>
                About this surah could not load just now. It needs a
                connection the first time, then it is saved on your phone.
              </Text>
              <PressScale onPress={loadSurahInfo} haptic="selection"
                accessibilityLabel="Try loading surah information again"
                style={{ marginTop: space.sm, alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}>
                <Text style={{ color: colors.primary, ...type.subhead, fontWeight: '600' }}>Try Again</Text>
              </PressScale>
            </View>
          ) : (
            <Text style={{ color: colors.muted, ...type.subhead, lineHeight: 22, marginTop: space.sm }}>
              Loading… (needs a connection the first time; saved on your phone after that.)
            </Text>
          )}
        </ScrollView>
      </Sheet>

      {/* -------- display sheet -------- */}
      <Sheet visible={displayOpen} onClose={() => setDisplayOpen(false)}>
        <ScrollView showsVerticalScrollIndicator={false}>
        <SheetHead title="Display" sub="How this surah is shown" onClose={() => setDisplayOpen(false)} />
        <Text style={[s.section, { color: colors.muted }]}>Arabic size · {settings.arabicSize}</Text>
        <View style={s.stepperRow}>
          <View style={[s.stepper, { backgroundColor: colors.surface2, flex: 1 }]}>
            <PressScale onPress={() => update({ arabicSize: Math.max(24, settings.arabicSize - 2) })}
              haptic="selection" accessibilityLabel="Smaller Arabic" style={s.stepperBtn}>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>A−</Text>
            </PressScale>
            <Text style={[s.stepperValue, { color: colors.text }]}>{settings.arabicSize}</Text>
            <PressScale onPress={() => update({ arabicSize: Math.min(48, settings.arabicSize + 2) })}
              haptic="selection" accessibilityLabel="Larger Arabic" style={s.stepperBtn}>
              <Text style={{ color: colors.text, fontSize: 17, fontWeight: '600' }}>A+</Text>
            </PressScale>
          </View>
        </View>
        <View style={[s.displayPreview, { backgroundColor: colors.surface2 }]}>
          <Text accessibilityLanguage="ar"
            style={[arabicText(settings.arabicSize), { color: colors.text, textAlign: 'center' }]}>
            {settings.showTajweed
              ? tajweedSegments(BISMILLAH).map((seg, i) => (
                <Text key={i} style={seg.rule
                  ? { color: tajweedColor(seg.rule, resolvedTheme) } : undefined}>
                  {seg.text}
                </Text>
              ))
              : BISMILLAH}
          </Text>
        </View>
        <Text style={[s.section, { color: colors.muted }]}>Reading</Text>
        {toggleRow('Translation', 'Show the translation under each ayah.',
          settings.showTranslation,
          () => update({ showTranslation: !settings.showTranslation }))}
        {toggleRow('Tajweed colours', 'Colour the Arabic by recitation rule — ghunnah, qalqalah, madd and the noon rules. A guide from the written script; lengths and stopping rules still need a teacher.',
          settings.showTajweed,
          () => update({ showTajweed: !settings.showTajweed }))}
        {settings.showTajweed && (
          <View style={{ paddingBottom: space.md }}>
            {TAJWEED_LEGEND.map(l => (
              <View key={l.rule} style={s.legendRow}>
                <View style={[s.legendDot, { backgroundColor: tajweedColor(l.rule, resolvedTheme) }]} />
                <Text style={{ color: colors.text, ...type.subhead, fontWeight: '600', minWidth: 84 }}>
                  {l.label}
                </Text>
                <Text style={{ color: colors.muted, ...type.footnote, flex: 1 }}>{l.hint}</Text>
              </View>
            ))}
          </View>
        )}
        {toggleRow('Mushaf pages', 'Swipe page by page through the printed mushaf (604 pages). Swipe right for the next page, like an Arabic book.',
          mushaf, () => setMode(mushaf ? 'scroll' : 'page'))}
        {toggleRow('Hifz mode', 'Hide ayahs and reveal them as you memorise.',
          hifz, () => { setHifz(h => !h); setRevealed(new Set()); }, true)}
        </ScrollView>
      </Sheet>

      {/* -------- player sheet -------- */}
      <Sheet visible={playerOpen} onClose={() => setPlayerOpen(false)}>
        <ScrollView showsVerticalScrollIndicator={false}>
          <SheetHead title="Player"
            sub={playing ? `Ayah ${playing}${waiting ? ' · repeat gap' : ''} · ${findReciter(settings.reciter)?.label}` : 'Speed, repeat, sleep and reciter'}
            onClose={() => setPlayerOpen(false)} />

          <Text style={[s.section, { color: colors.muted }]}>Speed</Text>
          <View style={s.chipRow}>
            {SPEEDS.map(rate => (
              <Chip key={rate} label={`${rate}×`} active={speed === rate}
                accessibilityLabel={`Speed ${rate} times`}
                onPress={() => changeSpeed(rate)} />
            ))}
          </View>

          <Text style={[s.section, { color: colors.muted }]}>Repeat a range</Text>
          <View style={s.stepperRow}>
            {stepper('From ayah', rangeFrom, n => { setRangeFrom(n); if (n > rangeTo) setRangeTo(n); })}
            {stepper('To ayah', rangeTo, n => { setRangeTo(n); if (n < rangeFrom) setRangeFrom(n); })}
          </View>
          <Text style={[s.fieldLabel, { color: colors.muted }]}>Repeat count</Text>
          <View style={s.chipRow}>
            {REPEAT_COUNTS.map(c => (
              <Chip key={c} label={c === 0 ? '∞' : `×${c}`} active={rangeCount === c}
                accessibilityLabel={c === 0 ? 'Repeat forever' : `Repeat ${c} times`}
                onPress={() => setRangeCount(c)} />
            ))}
          </View>
          <Text style={[s.fieldLabel, { color: colors.muted }]}>Gap between ayahs (to recite back)</Text>
          <View style={s.chipRow}>
            {REPEAT_DELAYS.map(d => (
              <Chip key={d} label={d === 0 ? 'None' : `${d}s`} active={rangeDelay === d}
                accessibilityLabel={d === 0 ? 'No gap' : `${d} second gap`}
                onPress={() => setRangeDelay(d)} />
            ))}
          </View>
          <View style={{ marginTop: space.lg }}>
            <PrimaryButton icon="repeat"
              label={`Play ayahs ${Math.min(rangeFrom, rangeTo)}–${Math.max(rangeFrom, rangeTo)}${rangeCount === 0 ? ' · repeats forever' : ` · ×${rangeCount}`}`}
              onPress={playRange} />
          </View>

          <Text style={[s.section, { color: colors.muted }]}>Sleep timer · {sleepLabel}</Text>
          <View style={s.chipRow}>
            <Chip label="Off" active={sleep.kind === 'off'} accessibilityLabel="Sleep timer off"
              onPress={() => setSleep({ kind: 'off' })} />
            {SLEEP_OPTIONS.map(m => (
              <Chip key={m} label={`${m}m`} accessibilityLabel={`Sleep in ${m} minutes`}
                active={sleep.kind === 'minutes' && sleepMinutes === m}
                onPress={() => { setSleepMinutes(m); setSleep({ kind: 'minutes', endsAt: Date.now() + m * 60000 }); }} />
            ))}
            <Chip label="End of surah" active={sleep.kind === 'surah'}
              onPress={() => setSleep({ kind: 'surah' })} />
          </View>

          <Text style={[s.section, { color: colors.muted }]}>Reciter</Text>
          {RECITERS.map(r => (
            <Pressable key={r.id} onPress={() => { haptic('selection'); changeReciter(r.id); }}
              accessibilityRole="radio" accessibilityLabel={r.label}
              accessibilityState={{ selected: findReciter(settings.reciter)?.id === r.id }}
              style={({ pressed }) => [s.reciterRow, pressed && { backgroundColor: colors.pressed }]}>
              <ReciterAvatar id={r.id} label={r.label} arabic={r.arabic} photo={r.photo} size={36} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: colors.text, ...type.subhead, fontWeight: findReciter(settings.reciter)?.id === r.id ? '700' : '500' }}>
                  {r.label}
                </Text>
                <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>{r.arabic}</Text>
              </View>
              {findReciter(settings.reciter)?.id === r.id && (
                <Icon name="checkmark.circle.fill" size={19} color={colors.primary} weight="semibold" />
              )}
            </Pressable>
          ))}

          {(() => { const sel = findReciter(settings.reciter); return sel?.styles ? (
            <View style={s.chipRow}>
              {sel.styles.map(st => (
                <Chip key={st.id} label={`${sel.label} · ${st.label}`} active={settings.reciter === st.id}
                  onPress={() => changeReciter(st.id)} />
              ))}
            </View>) : null; })()}
          <Text style={[s.section, { color: colors.muted }]}>While listening</Text>
          {toggleRow('Dim other ayahs', 'Fade everything except the ayah being recited.',
            dimOthers, () => { setDimOthers(!dimOthers); savePrefs({ dimOthers: !dimOthers }); })}
          {toggleRow('Follow word by word', 'Highlight each word as it is recited. Tap a word for its meaning. Timing is exact where the reciter publishes it, estimated otherwise.',
            followWords, () => { setFollowWords(!followWords); savePrefs({ followWords: !followWords }); }, true)}

          <Text style={[s.section, { color: colors.muted }]}>Offline</Text>
          <View style={s.actions}>
            <PressScale onPress={() => downloadThisSurah('text')} haptic="selection"
              disabled={downloading !== null} busy={downloading === 'text'}
              accessibilityLabel={textDownloaded ? 'Surah text downloaded' : 'Download surah text'}
              style={[s.actionBtn, { backgroundColor: textDownloaded ? colors.primarySoft : colors.surface2 }]}>
              <Icon name={textDownloaded ? 'checkmark.circle.fill' : 'arrow.down.circle'} size={19}
                color={textDownloaded ? colors.primary : colors.text} weight="medium" />
              <Text style={{ color: colors.text, ...type.footnote, fontWeight: '600' }}>
                {downloading === 'text' ? 'Downloading…' : textDownloaded ? 'Text saved' : 'Download text'}
              </Text>
            </PressScale>
            <PressScale onPress={() => downloadThisSurah('audio')} haptic="selection"
              disabled={downloading !== null} busy={downloading === 'audio'}
              accessibilityLabel={audioState ? 'Surah audio downloaded' : 'Download surah audio'}
              style={[s.actionBtn, { backgroundColor: audioState ? colors.primarySoft : colors.surface2 }]}>
              <Icon name={audioState ? 'checkmark.circle.fill' : 'arrow.down.circle'} size={19}
                color={audioState ? colors.primary : colors.text} weight="medium" />
              <Text style={{ color: colors.text, ...type.footnote, fontWeight: '600' }} numberOfLines={1}>
                {downloading === 'audio' ? 'Downloading…' : audioState ? `Audio saved · ${formatBytes(audioState.bytes)}` : 'Download audio'}
              </Text>
            </PressScale>
          </View>
          {!!downloadState && (
            <Text style={{ color: colors.muted, ...type.footnote, marginTop: space.sm }}>{downloadState}</Text>
          )}
          <Pressable onPress={() => { setPlayerOpen(false); router.push('/downloads'); }}
            accessibilityRole="button" accessibilityLabel="Open downloads and library"
            style={({ pressed }) => [s.linkRow, pressed && { opacity: 0.5 }]}>
            <Text style={{ color: colors.primary, ...type.subhead, fontWeight: '600' }}>
              Downloads & library
            </Text>
            <Icon name="chevron.right" size={12} color={colors.primary} weight="semibold" />
          </Pressable>
          <Text style={[s.finePrint, { color: colors.muted }]}>
            Playback can continue in the background and on the lock screen,
            depending on your phone settings.
          </Text>
        </ScrollView>
      </Sheet>

      {/* -------- notes in this surah -------- */}
      <Sheet visible={notesOpen} onClose={() => setNotesOpen(false)}>
        <ScrollView showsVerticalScrollIndicator={false}>
          <SheetHead title={`Notes · ${meta?.englishName ?? ''}`}
            sub={surahNotes.length ? `${surahNotes.length} in this surah` : 'Long-press any ayah to add one'}
            onClose={() => setNotesOpen(false)} />
          {surahNotes.length === 0 ? (
            <Text style={{ color: colors.muted, ...type.subhead, lineHeight: 22, marginTop: space.sm }}>
              Nothing here yet. Long-press an ayah to highlight it, write a
              note, or file it into a collection.
            </Text>
          ) : surahNotes.map(n => (
            <Pressable key={n.id}
              onPress={() => {
                haptic('selection');
                setNotesOpen(false);
                const a = ayahs.find(x => x.numberInSurah === n.ayah);
                if (a) openNoteEditor(a);
              }}
              accessibilityRole="button" accessibilityLabel={`Note on ayah ${n.ayah}`}
              style={({ pressed }) => [
                s.noteRow,
                { backgroundColor: highlightTint(n.color, resolvedTheme) ?? colors.surface2 },
                pressed && { opacity: 0.7 },
              ]}>
              <View style={[s.versePill, { backgroundColor: colors.surface }]}>
                <Text style={[s.verseKey, { color: colors.primary }]}>{surahNo}:{n.ayah}</Text>
              </View>
              <View style={{ flex: 1 }}>
                {!!n.note && (
                  <Text style={{ color: colors.text, ...type.subhead, lineHeight: 21 }}>{n.note}</Text>
                )}
                <Text style={{ color: colors.muted, ...type.footnote, marginTop: n.note ? space.xs : 0 }} numberOfLines={2}>
                  {n.translation}
                </Text>
                {n.collectionIds.length > 0 && (
                  <Text style={{ color: colors.primary, ...type.caption, fontWeight: '700', marginTop: space.xs }}>
                    {n.collectionIds
                      .map(cid => library.collections.find(c => c.id === cid)?.name)
                      .filter(Boolean).join(' · ')}
                  </Text>
                )}
              </View>
              <Icon name="chevron.right" size={12} color={colors.muted} weight="semibold" />
            </Pressable>
          ))}
          <Pressable onPress={() => { setNotesOpen(false); router.push('/downloads'); }}
            accessibilityRole="button" accessibilityLabel="Open full library"
            style={({ pressed }) => [s.linkRow, pressed && { opacity: 0.5 }]}>
            <Text style={{ color: colors.primary, ...type.subhead, fontWeight: '600' }}>
              Full library & backup
            </Text>
            <Icon name="chevron.right" size={12} color={colors.primary} weight="semibold" />
          </Pressable>
        </ScrollView>
      </Sheet>

      {/* -------- note / highlight editor -------- */}
      <Sheet visible={!!draft} onClose={closeDraft}>
        {draft && (
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <SheetHead title={`${meta?.englishName ?? 'Surah'} ${surahNo}:${draft.ayah.numberInSurah}`}
              sub="Highlight, note and collections stay on this device"
              onClose={closeDraft} />
            <Text accessibilityLanguage="ar" style={[arabicText(24), {
              color: colors.text, marginTop: space.sm, borderRadius: radius.md, padding: space.md,
              backgroundColor: highlightTint(draft.color, resolvedTheme) ?? colors.surface2,
            }]}>
              {stripBismillah(draft.ayah)}
            </Text>

            <Text style={[s.section, { color: colors.muted }]}>Highlight</Text>
            <View style={s.swatchRow}>
              <PressScale onPress={() => setDraft({ ...draft, color: null })} haptic="selection"
                role="radio" selected={draft.color === null}
                accessibilityLabel="No highlight"
                style={[s.swatch, {
                  backgroundColor: colors.surface2, borderColor: colors.border,
                  borderWidth: draft.color === null ? 2 : StyleSheet.hairlineWidth,
                }]}>
                <Icon name="xmark" size={14} color={colors.muted} weight="semibold" />
              </PressScale>
              {HIGHLIGHT_COLORS.map(c => (
                <PressScale key={c.id} onPress={() => setDraft({ ...draft, color: c.id })}
                  haptic="selection" role="radio" selected={draft.color === c.id}
                  accessibilityLabel={`${c.label} highlight`}
                  style={[s.swatch, {
                    backgroundColor: c.swatch,
                    borderColor: colors.primary,
                    borderWidth: draft.color === c.id ? 3 : 0,
                  }]}>
                  {draft.color === c.id
                    ? <Icon name="checkmark" size={16} color={colors.shadow} weight="bold" />
                    : <View />}
                </PressScale>
              ))}
            </View>

            <Text style={[s.section, { color: colors.muted }]}>Note</Text>
            <TextInput value={draft.note}
              onChangeText={note => setDraft({ ...draft, note })}
              placeholder="What does this ayah mean to you?"
              placeholderTextColor={colors.muted}
              multiline accessibilityLabel="Note" returnKeyType="default"
              accessibilityHint="Your private note for this ayah"
              style={[s.noteInput, {
                backgroundColor: colors.surface2, color: colors.text,
                borderColor: colors.border,
              }]} />

            <Text style={[s.section, { color: colors.muted }]}>Collections</Text>
            <View style={s.chipRow}>
              {library.collections.map(c => {
                const active = draft.collectionIds.includes(c.id);
                return (
                  <Chip key={c.id} label={c.name} active={active} onPress={() => setDraft({
                    ...draft,
                    collectionIds: active
                      ? draft.collectionIds.filter(x => x !== c.id)
                      : [...draft.collectionIds, c.id],
                  })} />
                );
              })}
            </View>
            <View style={s.newCollectionRow}>
              <TextInput value={newCollection} onChangeText={setNewCollection}
                placeholder="New collection, e.g. Ramadan"
                placeholderTextColor={colors.muted}
                accessibilityLabel="New collection name" returnKeyType="done"
                autoCapitalize="words" autoCorrect={false}
                style={[s.newCollectionInput, {
                  backgroundColor: colors.surface2, color: colors.text, borderColor: colors.border,
                }]} />
              <PressScale
                disabled={newCollection.trim().length === 0}
                onPress={async () => {
                  const { collection } = await createCollection(newCollection).catch(() => ({ collection: null }));
                  if (collection) {
                    setDraft(d => d ? {
                      ...d,
                      collectionIds: d.collectionIds.includes(collection.id)
                        ? d.collectionIds : [...d.collectionIds, collection.id],
                    } : d);
                    setNewCollection('');
                  }
                }}
                haptic="selection" accessibilityLabel="Create collection"
                style={[s.addCollectionBtn, { backgroundColor: colors.primarySoft }]}>
                <Text style={{ color: colors.primary, ...type.subhead, fontWeight: '700' }}>Add</Text>
              </PressScale>
            </View>

            <View style={{ marginTop: space.xxl, gap: space.md }}>
              <PrimaryButton label="Save" onPress={saveDraft} />
              {noteByAyah.has(draft.ayah.numberInSurah) && (
                <Pressable
                  onPress={async () => {
                    try {
                      await saveNote({
                        surah: surahNo, ayah: draft.ayah.numberInSurah,
                        surahName: meta?.englishName ?? '', arabic: draft.ayah.arabic,
                        translation: draft.ayah.translation,
                        color: null, note: '', collectionIds: [],
                      });
                    } catch { return; }
                    haptic('selection');
                    setDraft(null);
                  }}
                  accessibilityRole="button" accessibilityLabel="Remove note and highlight"
                  style={({ pressed }) => [s.deleteRow, pressed && { opacity: 0.5 }]}>
                  <Text style={{ color: colors.danger, ...type.subhead, fontWeight: '600' }}>
                    Remove note & highlight
                  </Text>
                </Pressable>
              )}
            </View>
          </ScrollView>
        )}
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  // Systematic pass: 20pt gutter, 4/8 spacing, radii 16 cards /
  // 20 hero-scale surfaces / 999 pills, type tokens throughout.
  // The surah plate keeps its small cartouche radii deliberately —
  // it is a printed-plate ornament, not a card.
  playWholeWrap: { marginHorizontal: space.gutter, marginTop: space.lg },
  playWhole: {
    flexDirection: 'row', alignItems: 'center',
    borderRadius: radius.xl, paddingHorizontal: space.lg,
    paddingVertical: space.lg, minHeight: 76,
    shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.28, shadowRadius: 14, elevation: 6,
  },
  playWholeMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.lg, minWidth: 0 },
  playWholeCircle: {
    width: 52, height: 52, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  playWholeTitle: { ...type.headline, fontWeight: '700', fontVariant: ['tabular-nums'] },
  playWholeSub: { ...type.footnote, marginTop: space.xs, opacity: 0.88 },
  playWholeStop: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  playWholeProgress: { marginTop: space.sm, paddingHorizontal: space.xs },
  modeToggleWrap: { marginTop: space.lg, marginBottom: space.sm },
  pageHint: {
    ...type.caption, fontWeight: '500', textAlign: 'center',
    paddingTop: space.sm, paddingHorizontal: space.gutter,
    fontVariant: ['tabular-nums'],
  },
  pageSheet: {
    flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl,
    paddingHorizontal: space.xl, paddingTop: space.lg, paddingBottom: space.md,
    shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.08, shadowRadius: 14, elevation: 3,
  },
  pageHead: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    gap: space.md, paddingBottom: space.md,
  },
  pageHeadText: { ...type.caption, fontWeight: '600', fontVariant: ['tabular-nums'] },
  pageBody: { paddingBottom: space.lg },
  pagePlate: {
    borderWidth: 1, borderRadius: radius.md, alignItems: 'center',
    paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.md,
    marginBottom: space.md,
  },
  pagePlateArabic: {
    fontFamily: ARABIC_FONT_BOLD, fontSize: 28,
    lineHeight: Math.round(28 * ARABIC_LINE_HEIGHT),
    textAlign: 'center', writingDirection: 'rtl',
  },
  pagePlateMeta: { ...type.caption, fontWeight: '400', letterSpacing: 0, fontVariant: ['tabular-nums'] },
  pageBismillah: { textAlign: 'center', paddingTop: space.sm, paddingBottom: space.sm },
  pageText: { textAlign: Platform.OS === 'android' ? 'right' : 'justify', writingDirection: 'rtl', paddingHorizontal: 14 },
  pageEnd: { ...type.footnote, fontWeight: '600', textAlign: 'center', marginTop: space.xl },
  pageFoot: { alignItems: 'center', paddingTop: space.md },
  pageFootText: { ...type.caption, fontWeight: '600', fontVariant: ['tabular-nums'] },
  topBarBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  plate: {
    marginHorizontal: space.gutter, marginTop: space.md,
    borderWidth: 1, borderRadius: radius.card, padding: space.xs,
  },
  plateInner: {
    borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md,
    alignItems: 'center', paddingHorizontal: space.lg,
    paddingTop: space.md, paddingBottom: space.lg,
  },
  plateArabic: {
    fontFamily: ARABIC_FONT_BOLD, fontSize: 30,
    lineHeight: Math.round(30 * ARABIC_LINE_HEIGHT),
    textAlign: 'center', writingDirection: 'rtl',
  },
  plateMeta: { ...type.footnote, textAlign: 'center', fontVariant: ['tabular-nums'] },
  plateComplete: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    borderRadius: radius.pill, paddingHorizontal: space.md,
    paddingVertical: space.sm, marginTop: space.md,
  },
  plateCompleteText: {
    ...type.caption, fontWeight: '700', fontVariant: ['tabular-nums'],
    flexShrink: 1, textAlign: 'center',
  },
  plateProgress: {
    ...type.caption, fontWeight: '600', textAlign: 'center',
    marginTop: space.sm, fontVariant: ['tabular-nums'],
  },
  bismillah: { textAlign: 'center', paddingHorizontal: space.gutter, paddingTop: space.md, paddingBottom: space.xs },
  loadingLabel: {
    ...type.subhead, fontWeight: '600', textAlign: 'center',
    paddingHorizontal: space.gutter, paddingTop: space.xl, paddingBottom: space.xs,
  },
  toolbar: {
    position: 'absolute', left: space.gutter, right: space.gutter,
    borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 16, elevation: 6,
  },
  toolbarProgress: { paddingHorizontal: space.xxl, paddingTop: space.sm },
  pillRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.md, paddingVertical: space.md,
  },
  pillCentre: { flex: 1, minHeight: 44, justifyContent: 'center' },
  pillTitle: { ...type.subhead, fontWeight: '600' },
  pillSub: { ...type.caption, fontWeight: '400', letterSpacing: 0, marginTop: 2 },
  pillIconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  miniChrome: {
    position: 'absolute', right: space.gutter, width: 48, height: 48,
    borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center', justifyContent: 'center',
    shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 12, elevation: 5,
  },
  playCircle: {
    width: 48, height: 48, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  ayah: { paddingVertical: space.xl, paddingHorizontal: space.gutter + 8 },
  playingAccent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  ayahHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.md },
  // Gold-ring verse medallion, like the marker printed in a mushaf.
  verseMarker: {
    width: 32, height: 32, borderRadius: radius.pill, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  verseMarkerText: { ...type.caption, fontWeight: '700', fontVariant: ['tabular-nums'] },
  endMarker: { fontSize: 20 },
  versePill: { borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: space.xs },
  verseKey: { ...type.footnote, fontWeight: '700', fontVariant: ['tabular-nums'] },
  verseKeyText: { ...type.footnote, fontWeight: '600', fontVariant: ['tabular-nums'] },
  ayahAction: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 },
  reveal: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: space.sm, marginTop: space.md,
  },
  translation: { marginTop: space.lg },
  wordMeaning: {
    flexDirection: 'row', alignItems: 'baseline', gap: space.sm,
    borderRadius: radius.md, paddingHorizontal: space.md,
    paddingVertical: space.md, marginTop: space.md,
  },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    maxHeight: '90%',
    borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    paddingHorizontal: space.gutter, paddingTop: space.sm,
  },
  grabberZone: {
    alignSelf: 'stretch', alignItems: 'center',
    paddingTop: space.xs, paddingBottom: space.md, marginTop: -space.xs,
  },
  grabber: {
    width: 42, height: 5, borderRadius: radius.pill,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  sheetTitle: { ...type.headline, fontWeight: '700' },
  sheetClose: {
    width: 44, height: 44, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center', marginRight: -space.sm,
  },
  sheetTranslation: { ...type.callout, lineHeight: 26, marginTop: space.lg },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.xl },
  actionBtn: {
    flex: 1, alignItems: 'center', gap: space.sm, borderRadius: radius.card,
    paddingVertical: space.lg, minHeight: 68, justifyContent: 'center',
    paddingHorizontal: 6,
  },
  section: {
    ...type.footnote, fontWeight: '600', letterSpacing: 0.6,
    textTransform: 'uppercase', marginTop: space.xxl, marginBottom: space.sm,
  },
  fieldLabel: { ...type.footnote, fontWeight: '600', marginTop: space.lg, marginBottom: space.sm },
  words: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: space.sm },
  word: { borderRadius: radius.md, padding: space.md, alignItems: 'center', minWidth: 82, gap: space.xs },
  wordArabic: { textAlign: 'center' }, // line-height from arabicText (1.95x)
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  legendRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingVertical: space.sm,
  },
  legendDot: { width: 12, height: 12, borderRadius: 6 },
  displayPreview: {
    borderRadius: radius.card, paddingHorizontal: space.lg,
    paddingVertical: space.lg, marginTop: space.lg,
  },
  stepperRow: { flexDirection: 'row', gap: space.lg },
  stepperWrap: { flex: 1, gap: space.sm },
  stepperLabel: { ...type.footnote, fontWeight: '600' },
  stepper: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderRadius: radius.md, paddingHorizontal: space.xs, height: 48,
  },
  stepperBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepperValue: { ...type.headline, fontVariant: ['tabular-nums'] },
  reciterRow: {
    flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: space.md,
    paddingHorizontal: space.sm, borderRadius: radius.md,
  },
  toggleRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.lg,
    paddingVertical: space.lg, paddingHorizontal: space.xs,
  },
  switchTrack: { width: 50, height: 30, borderRadius: radius.pill, justifyContent: 'center' },
  switchThumb: {
    width: 26, height: 26, borderRadius: radius.pill,
    shadowOpacity: 0.18, shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 }, elevation: 2,
  },
  linkRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    minHeight: 52, marginTop: space.md,
  },
  finePrint: { ...type.caption, fontWeight: '400', letterSpacing: 0, lineHeight: 17, marginTop: 6 },
  noteRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: space.md,
    borderRadius: radius.card, padding: space.lg, marginBottom: space.md,
  },
  swatchRow: { flexDirection: 'row', gap: space.md },
  swatch: {
    width: 44, height: 44, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  noteInput: {
    borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 104,
    fontSize: 16, lineHeight: 23, textAlignVertical: 'top',
  },
  newCollectionRow: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  newCollectionInput: {
    flex: 1, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg, height: 48, fontSize: 15,
  },
  addCollectionBtn: {
    borderRadius: radius.md, paddingHorizontal: space.xl, height: 48,
    alignItems: 'center', justifyContent: 'center',
  },
  deleteRow: { alignItems: 'center', paddingVertical: space.sm, minHeight: 44, justifyContent: 'center' },
  footer: { alignItems: 'center', paddingHorizontal: space.gutter, paddingTop: space.xxxl, paddingBottom: space.sm },
  footerTitle: { fontSize: 19, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3, textAlign: 'center' },
  footerSub: { ...type.footnote, lineHeight: 19, marginTop: space.sm, textAlign: 'center', fontVariant: ['tabular-nums'] },
  nextSurahBtn: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    borderRadius: radius.pill, paddingHorizontal: space.xxl, minHeight: 54,
    marginTop: space.xl,
  },
  nextSurahText: { ...type.callout, fontWeight: '700' },
  footerListBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.lg, marginTop: space.sm },
});
