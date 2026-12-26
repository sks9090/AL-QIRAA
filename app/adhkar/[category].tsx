import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Text } from '../../src/TText';
import {
  AppState, StyleSheet, View,
} from 'react-native';
import { translate } from '../../src/i18n';
import { FlashList } from '@shopify/flash-list';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '../../src/storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ADHKAR_CATEGORIES, AdhkarCategory, Dhikr } from '../../src/adhkar';
import { useTheme, useSettings } from '../../src/store';
import { radius, shadow, space, type } from '../../src/theme';
import {
  AnimatedCount, AnimatedProgress, arabicText, EmptyState, haptic,
  Icon, PressScale, ScreenSub, type ThemeColors,
} from '../../src/ui';

const STORAGE_KEY = 'alqiraa:adhkar:v1';
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Counts for today only: { "morning:3": 2 }. Yesterday's counts are dropped. */
type DayCounts = Record<string, number>;

const sanitiseCounts = (raw: unknown): DayCounts => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: DayCounts = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.floor(v);
  }
  return out;
};

const DhikrCard = memo(function DhikrCard({ item, index, count, arabicSize, showTransliteration, colors, resolvedTheme, onTap, onDecrement }: {
  item: Dhikr; index: number; count: number; arabicSize: number; showTransliteration: boolean;
  colors: ThemeColors; resolvedTheme: 'dark' | 'light';
  onTap: (index: number, target: number) => void; onDecrement: (index: number) => void;
}) {
  const complete = count >= item.count;
  // Count + haptic on press-IN so the number changes as the finger
  // lands, not on release. countedPressRef stops the following
  // onPress (same touch) counting again; onPressOut's deferred
  // clear covers a cancelled touch (scroll took over) where no
  // onPress follows. Accessibility activation fires onPress with
  // no press-in, so onPress still counts when the guard is unset.
  const countedPressRef = useRef(false);
  const countNow = () => {
    haptic(complete ? 'light' : count + 1 >= item.count ? 'success' : 'light');
    onTap(index, item.count);
  };
  return (
    <PressScale
      accessibilityLabel={item.title}
      accessibilityValue={{ min: 0, max: item.count, now: Math.min(count, item.count),
        text: complete ? `Complete, ${count} of ${item.count}` : `${count} of ${item.count}` }}
      accessibilityHint={complete ? 'Complete' : 'Double tap to count one repetition'}
      haptic={false}
      onPressIn={() => {
        if (countedPressRef.current) return;
        countedPressRef.current = true;
        countNow();
      }}
      onPress={() => {
        if (countedPressRef.current) { countedPressRef.current = false; return; }
        countNow();
      }}
      onPressOut={() => { setTimeout(() => { countedPressRef.current = false; }, 0); }}
      style={s.cardWrap}>
      <View style={[s.block, {
        backgroundColor: complete ? colors.primarySoft : colors.surface,
        borderColor: complete ? colors.primary : colors.border,
        shadowColor: colors.shadow,
        shadowOpacity: resolvedTheme === 'dark' ? 0.3 : 0.06,
      }]}>
        <View style={s.cardTopRow}>
          <Text maxFontSizeMultiplier={1.5} style={[s.title, { color: colors.text }]}>{item.title}</Text>
          {complete
            ? <Icon name="checkmark.circle.fill" size={24} color={colors.primary} />
            : item.count > 1 && (
              <Text style={[s.repeatText, { color: colors.muted }]}>×{item.count}</Text>
            )}
        </View>
        <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.3}
          style={[arabicText(Math.min(Math.max(arabicSize, 24), 30)), s.arabic, { color: colors.text }]}>
          {item.arabic}
        </Text>
        {showTransliteration && !!item.transliteration && (
          <Text maxFontSizeMultiplier={1.5} style={[s.translit, { color: colors.muted }]}>
            {item.transliteration}
          </Text>
        )}
        {!!item.translation && (
          <Text maxFontSizeMultiplier={1.5} style={[s.translation, { color: colors.text }]}>
            {item.translation}
          </Text>
        )}
        <View style={s.footer}>
          <View style={s.sourceRow}>
            <Icon name="book.closed.fill" size={13} color={colors.muted} />
            <Text numberOfLines={2} style={[s.source, { color: colors.muted }]}>{item.source}</Text>
          </View>
          {/* Slot is always reserved so the footer never jumps when
              the minus button appears on the first tap. */}
          <PressScale onPress={() => onDecrement(index)} haptic="selection"
            disabled={count === 0}
            accessibilityLabel={`Remove one count from ${item.title}`}
            style={[s.minusBtn, count === 0 && { opacity: 0 }]}>
            <Icon name="minus.circle" size={22} color={colors.muted} />
          </PressScale>
          <View style={[s.countPill, {
            backgroundColor: complete ? colors.primary : colors.surface2,
          }]}>
            <AnimatedCount value={count} style={[s.countText,
              { color: complete ? colors.onPrimary : colors.text }]} />
            <Text style={[s.countTarget,
              { color: complete ? colors.onPrimary : colors.muted }]}> / {item.count}</Text>
          </View>
        </View>
        {item.count > 1 && (
          <View style={{ marginTop: space.lg }}>
            <AnimatedProgress pct={Math.min(1, count / item.count)} height={5}
              label={`${item.title} progress`} />
          </View>
        )}
      </View>
    </PressScale>
  );
});

export default function AdhkarCategoryScreen() {
  const { category: categoryParam } = useLocalSearchParams<{ category: string }>();
  const { colors, resolvedTheme } = useTheme();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();
  const categoryId = categoryParam ?? null;
  const [counts, setCounts] = useState<DayCounts>({});
  const [loaded, setLoaded] = useState(false);
  const countsDateRef = useRef(todayKey());

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY).then(raw => {
      if (!alive) return;
      if (raw) {
        try {
          const saved = JSON.parse(raw) as { date: string; counts: DayCounts };
          if (saved.date === todayKey()) setCounts(sanitiseCounts(saved.counts));
        } catch { /* corrupt storage: start today fresh */ }
      }
    }).catch(() => {}).finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, []);

  const countsRef = useRef(counts);
  countsRef.current = counts;
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;

  // Counts paint instantly (state + ref, synchronously). Storage
  // writes are debounced 400ms — rapid tapping writes only the
  // latest snapshot, serialised through a chain so an older write
  // can never land after a newer one — and flushed on blur,
  // unmount and backgrounding, so the Adhkar tab re-reading
  // storage on focus never sees stale done-badges.
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  const queuedRef = useRef<DayCounts | null>(null);
  const writeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushWrites = useCallback(() => {
    if (writeTimerRef.current) {
      clearTimeout(writeTimerRef.current);
      writeTimerRef.current = null;
    }
    const snapshot = queuedRef.current;
    if (!snapshot) return;
    queuedRef.current = null;
    writeChainRef.current = writeChainRef.current.then(() =>
      AsyncStorage.setItem(STORAGE_KEY,
        JSON.stringify({ date: countsDateRef.current, counts: snapshot }))
        .catch(() => {}));
  }, []);
  const persist = useCallback((next: DayCounts) => {
    // Ref first: two press-ins in one render batch must both count,
    // not read the pre-render counts and collapse into one.
    countsRef.current = next;
    setCounts(next);
    queuedRef.current = next;
    if (writeTimerRef.current) clearTimeout(writeTimerRef.current);
    writeTimerRef.current = setTimeout(flushWrites, 400);
  }, [flushWrites]);
  useEffect(() => () => { flushWrites(); }, [flushWrites]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') flushWrites();
    });
    return () => sub.remove();
  }, [flushWrites]);
  // Leaving for the tab: flush before it re-reads storage.
  useFocusEffect(useCallback(() => () => { flushWrites(); }, [flushWrites]));

  const doneIn = useCallback((cat: AdhkarCategory) =>
    cat.items.filter((d, i) => (counts[`${cat.id}:${i}`] ?? 0) >= d.count).length,
  [counts]);

  const category = ADHKAR_CATEGORIES.find(c => c.id === categoryId) ?? null;
  // Midnight rollover while the screen is open: yesterday's counts
  // must not be carried into (or re-stamped as) today.
  const rolloverIfNewDay = useCallback(() => {
    if (countsDateRef.current !== todayKey()) {
      countsDateRef.current = todayKey();
      countsRef.current = {};
      setCounts({});
    }
  }, []);
  const tap = useCallback((catId: string, index: number, target: number) => {
    // Tapping before storage answered used to overwrite the saved
    // counts with just that tap (and the late load then overwrote
    // the tap). Ignore taps for the brief load window.
    if (!loadedRef.current) return;
    rolloverIfNewDay();
    const key = `${catId}:${index}`;
    const current = countsRef.current[key] ?? 0;
    if (current >= target) return;
    persist({ ...countsRef.current, [key]: Math.min(target, current + 1) });
  }, [persist, rolloverIfNewDay]);

  const decrement = useCallback((catId: string, index: number) => {
    if (!loadedRef.current) return;
    rolloverIfNewDay();
    const key = `${catId}:${index}`;
    const current = countsRef.current[key] ?? 0;
    if (current <= 0) return;
    persist({ ...countsRef.current, [key]: current - 1 });
  }, [persist, rolloverIfNewDay]);

  const resetCategory = useCallback((catId: string) => {
    if (!loadedRef.current) return;
    rolloverIfNewDay();
    haptic('light');
    const next = { ...countsRef.current };
    Object.keys(next).filter(k => k.startsWith(`${catId}:`)).forEach(k => delete next[k]);
    persist(next);
  }, [persist, rolloverIfNewDay]);

  // One success haptic the moment a whole category completes — on the
  // transition, not every time an already-completed category is opened.
  const done = category ? doneIn(category) : 0;
  const allDone = !!category && done === category.items.length;
  const wasAllDoneRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!loaded) return;
    if (wasAllDoneRef.current === false && allDone) haptic('success');
    wasAllDoneRef.current = allDone;
  }, [allDone, loaded]);

  // All hooks run before the not-found return below — hooks after a
  // conditional return crash if the param ever resolves late.
  const categoryRef = useRef(category);
  categoryRef.current = category;
  const tapIndex = useCallback((index: number, target: number) => {
    const cat = categoryRef.current; if (cat) tap(cat.id, index, target);
  }, [tap]);
  const decrementIndex = useCallback((index: number) => {
    const cat = categoryRef.current; if (cat) decrement(cat.id, index);
  }, [decrement]);
  const renderDhikr = useCallback(({ item, index }: { item: Dhikr; index: number }) => {
    const cat = categoryRef.current;
    if (!cat) return null;
    return (
      <DhikrCard item={item} index={index} count={countsRef.current[`${cat.id}:${index}`] ?? 0}
        colors={colors} resolvedTheme={resolvedTheme}
        arabicSize={settings.arabicSize}
        showTransliteration={settings.showTransliteration}
        onTap={tapIndex} onDecrement={decrementIndex} />
    );
  }, [settings.arabicSize, settings.showTransliteration, colors, resolvedTheme, tapIndex, decrementIndex]);

  if (!category) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 8 }}>
        <EmptyState icon="book.closed.fill" title="Category not found"
          message="This adhkar category could not be found. Go back and choose another." />
      </View>
    );
  }

  const hasAnyCount = category.items.some(
    (_, i) => (counts[`${category.id}:${i}`] ?? 0) > 0);

  const header = (
    <>
      <Stack.Screen options={{ title: translate(settings.uiLanguage, category.title) }} />
      <ScreenSub text={category.subtitle} />
      <View style={[s.progressHeader, {
        backgroundColor: allDone ? colors.primarySoft : colors.surface,
        borderColor: allDone ? colors.primary : colors.border,
      }]}>
        <View style={{ flex: 1 }}>
          <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.5} style={[s.progressText,
            { color: allDone ? colors.primary : colors.text }]}>
            {allDone ? 'All complete — may Allah accept it' : `${done} of ${category.items.length} done`}
          </Text>
          <Text style={[s.progressHint, { color: colors.muted }]}>
            {allDone ? 'Rest now — or reset to go again' : 'Tap a card each time you say it'}
          </Text>
          <View style={{ marginTop: 12 }}>
            <AnimatedProgress pct={category.items.length ? done / category.items.length : 0} height={6}
              label={`${category.title} progress`} />
          </View>
        </View>
        <PressScale onPress={() => resetCategory(category.id)} accessibilityLabel="Reset counts"
          disabled={!hasAnyCount}
          haptic="light" style={[s.resetBtn, { backgroundColor: colors.surface2 },
            !hasAnyCount && { opacity: 0.4 }]}>
          <Icon name="arrow.counterclockwise" size={18} color={colors.primary} weight="semibold" />
        </PressScale>
      </View>
    </>
  );

  return (
    <FlashList drawDistance={900}
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: 148 + insets.bottom }}
      data={category.items}
      keyExtractor={(_, i) => `${category.id}-${i}`}
      ListHeaderComponent={header}
      extraData={counts}
      renderItem={renderDhikr}
    />
  );
}

const s = StyleSheet.create({
  countWrap: { flexDirection: 'row', alignItems: 'baseline' },
  progressHeader: {
    flexDirection: 'row', alignItems: 'center', gap: space.lg,
    marginHorizontal: space.gutter, marginTop: space.md, marginBottom: space.xl,
    borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 22, paddingVertical: 20,
  },
  progressText: { fontSize: 19, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2, fontVariant: ['tabular-nums'] },
  progressHint: { ...type.footnote, marginTop: 3 },
  resetBtn: {
    width: 48, height: 48, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  cardWrap: { paddingHorizontal: space.gutter, marginBottom: space.lg },
  block: {
    borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 24, paddingVertical: 24,
    ...shadow.card,
  },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { flex: 1, fontSize: 16, lineHeight: 21, fontWeight: '600', letterSpacing: -0.1 },
  repeatText: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  arabic: { paddingTop: 10, paddingBottom: 4 },
  translit: { ...type.footnote, fontSize: 14, marginTop: space.md, lineHeight: 21, fontStyle: 'italic' },
  translation: { fontSize: 16, marginTop: space.md, lineHeight: 24 },
  footer: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    gap: space.sm, marginTop: space.xl, minHeight: 48,
  },
  sourceRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: space.xs },
  source: { flex: 1, ...type.footnote },
  minusBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  countPill: {
    flexDirection: 'row', alignItems: 'baseline',
    borderRadius: radius.pill, paddingHorizontal: space.lg, paddingVertical: 8,
    minHeight: 48, minWidth: 92, justifyContent: 'center',
  },
  countText: { fontSize: 28, lineHeight: 34, fontWeight: '600', fontVariant: ['tabular-nums'] },
  countTarget: { ...type.subhead, fontVariant: ['tabular-nums'] },
});
