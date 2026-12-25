import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ADHKAR_CATEGORIES, AdhkarCategory, Dhikr } from '../../src/adhkar';
import { useStore } from '../../src/store';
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
  return (
    <PressScale
      accessibilityLabel={item.title}
      accessibilityValue={{ min: 0, max: item.count, now: Math.min(count, item.count),
        text: complete ? `Complete, ${count} of ${item.count}` : `${count} of ${item.count}` }}
      accessibilityHint={complete ? 'Complete' : 'Double tap to count one repetition'}
      haptic={complete ? 'light' : count + 1 >= item.count ? 'success' : 'light'}
      onPress={() => onTap(index, item.count)}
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
            ? <Icon name="checkmark.circle.fill" size={20} color={colors.primary} />
            : item.count > 1 && (
              <View style={[s.repeatPill, { backgroundColor: colors.surface2 }]}>
                <Text style={[s.repeatText, { color: colors.muted }]}>×{item.count}</Text>
              </View>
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
          <View style={{ marginTop: space.md }}>
            <AnimatedProgress pct={Math.min(1, count / item.count)} height={4}
              label={`${item.title} progress`} />
          </View>
        )}
      </View>
    </PressScale>
  );
});

export default function AdhkarCategoryScreen() {
  const { category: categoryParam } = useLocalSearchParams<{ category: string }>();
  const { colors, settings, resolvedTheme } = useStore();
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

  // Counts update in state instantly. Storage writes are serialised
  // through a chain and only the latest snapshot is written, so
  // rapid tapping neither queues a write per tap nor lets an older
  // write land after a newer one. (The old 450ms debounce also lost
  // the race with the Adhkar tab re-reading storage on focus, which
  // showed stale badges after finishing a category.)
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  const queuedRef = useRef<DayCounts | null>(null);
  const flushWrites = useCallback(() => {
    const snapshot = queuedRef.current;
    if (!snapshot) return;
    queuedRef.current = null;
    writeChainRef.current = writeChainRef.current.then(() =>
      AsyncStorage.setItem(STORAGE_KEY,
        JSON.stringify({ date: countsDateRef.current, counts: snapshot }))
        .catch(() => {}));
  }, []);
  const persist = useCallback((next: DayCounts) => {
    setCounts(next);
    queuedRef.current = next;
    flushWrites();
  }, [flushWrites]);
  useEffect(() => () => { flushWrites(); }, [flushWrites]);
  // Leaving for the tab: make sure the write is on its way before
  // the tab re-reads storage for its done-badges.
  useFocusEffect(useCallback(() => () => { flushWrites(); }, [flushWrites]));

  const doneIn = useCallback((cat: AdhkarCategory) =>
    cat.items.filter((d, i) => (counts[`${cat.id}:${i}`] ?? 0) >= d.count).length,
  [counts]);

  const category = ADHKAR_CATEGORIES.find(c => c.id === categoryId) ?? null;

  const countsRef = useRef(counts);
  countsRef.current = counts;
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;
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
      <Stack.Screen options={{ title: category.title }} />
      <ScreenSub text={category.subtitle} />
      <View style={[s.progressHeader, {
        backgroundColor: allDone ? colors.primarySoft : colors.surface,
        borderColor: allDone ? colors.primary : colors.border,
      }]}>
        <View style={{ flex: 1 }}>
          <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.5} style={[s.progressText,
            { color: allDone ? colors.primary : colors.text }]}>
            {allDone ? 'All complete — may Allah accept it' : `${done} of ${category.items.length} complete`}
          </Text>
          <Text style={[s.progressHint, { color: colors.muted }]}>
            Tap a card to count each repetition
          </Text>
          <View style={{ marginTop: 10 }}>
            <AnimatedProgress pct={category.items.length ? done / category.items.length : 0} height={5}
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
    <FlatList
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: 40 + insets.bottom }}
      data={category.items}
      keyExtractor={(_, i) => `${category.id}-${i}`}
      ListHeaderComponent={header}
      initialNumToRender={4}
      maxToRenderPerBatch={4}
      windowSize={5}
      removeClippedSubviews
      extraData={counts}
      updateCellsBatchingPeriod={50}
      renderItem={renderDhikr}
    />
  );
}

const s = StyleSheet.create({
  countWrap: { flexDirection: 'row', alignItems: 'baseline' },
  progressHeader: {
    flexDirection: 'row', alignItems: 'center', gap: space.lg,
    marginHorizontal: space.gutter, marginTop: space.sm, marginBottom: space.lg,
    borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xl, paddingVertical: space.lg,
  },
  progressText: { ...type.callout, fontWeight: '600', fontVariant: ['tabular-nums'] },
  progressHint: { ...type.footnote, marginTop: 2 },
  resetBtn: {
    width: 44, height: 44, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  cardWrap: { paddingHorizontal: space.gutter, marginBottom: space.md },
  block: {
    borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xl, paddingVertical: space.xl,
    ...shadow.card,
  },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  title: { flex: 1, ...type.subhead, fontWeight: '600' },
  repeatPill: { borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 3 },
  repeatText: { ...type.caption, fontVariant: ['tabular-nums'] },
  arabic: { paddingVertical: 6 },
  translit: { ...type.footnote, fontSize: 14, marginTop: space.sm, lineHeight: 21, fontStyle: 'italic' },
  translation: { ...type.subhead, marginTop: space.sm, lineHeight: 23 },
  footer: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    gap: space.sm, marginTop: space.lg, minHeight: 44,
  },
  sourceRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: space.xs },
  source: { flex: 1, ...type.footnote },
  minusBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  countPill: {
    flexDirection: 'row', alignItems: 'baseline',
    borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 6,
    minHeight: 40, minWidth: 76, justifyContent: 'center',
  },
  countText: { fontSize: 24, lineHeight: 30, fontWeight: '600', fontVariant: ['tabular-nums'], letterSpacing: -0.4 },
  countTarget: { ...type.subhead, fontVariant: ['tabular-nums'] },
});
