import React, { memo, useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ADHKAR_CATEGORIES, AdhkarCategory } from '../../src/adhkar';
import { useStore } from '../../src/store';
import { space, type } from '../../src/theme';
import { AnimatedProgress, FadeIn, Group, Header, Icon, Row, SectionHeader } from '../../src/ui';

const STORAGE_KEY = 'alqiraa:adhkar:v1';
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Stored counts are user-device data: never trust their shape. */
const sanitiseCounts = (raw: unknown): Record<string, number> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[k] = Math.floor(v);
    }
  }
  return out;
};

/** Memoised so a counts refresh re-renders only rows whose done
 *  count actually changed (an inline onPress arrow per row used to
 *  defeat Row's memo on every focus). */
const CategoryRow = memo(function CategoryRow({ cat, done, last, onOpen }: {
  cat: AdhkarCategory; done: number; last: boolean; onOpen: (id: string) => void;
}) {
  const complete = done === cat.items.length;
  const onPress = useCallback(() => onOpen(cat.id), [onOpen, cat.id]);
  return (
    <Row icon={cat.icon} title={cat.title}
      subtitle={done > 0 && !complete
        ? `${cat.subtitle} · ${done} of ${cat.items.length} done`
        : cat.subtitle}
      value={complete ? 'Done' : `${cat.items.length}`}
      last={last} onPress={onPress} />
  );
});

export default function Adhkar() {
  const { colors } = useStore();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [counts, setCounts] = useState<Record<string, number>>({});

  // Refresh done-badges whenever the tab regains focus (counts are
  // edited on the pushed category screen). Yesterday's counts are
  // cleared, not left showing after midnight.
  useFocusEffect(useCallback(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY).then(raw => {
      if (!alive) return;
      if (!raw) { setCounts({}); return; }
      try {
        const saved = JSON.parse(raw) as { date: string; counts: Record<string, number> };
        setCounts(saved.date === todayKey() ? sanitiseCounts(saved.counts) : {});
      } catch { setCounts({}); }
    }).catch(() => {});
    return () => { alive = false; };
  }, []));

  const doneIn = useCallback((cat: AdhkarCategory) =>
    cat.items.filter((d, i) => (counts[`${cat.id}:${i}`] ?? 0) >= d.count).length,
  [counts]);

  const hour = new Date().getHours();
  // Morning adhkar belong after Fajr, evening after Asr; late at
  // night the honest suggestion is the before-sleep set, not
  // "for this evening" at 1am.
  const period = hour >= 3 && hour < 15 ? 'morning'
    : hour >= 15 && hour < 21 ? 'evening' : 'sleep';
  const suggested = ADHKAR_CATEGORIES.find(c => c.id === period)
    ?? ADHKAR_CATEGORIES[0];
  const suggestedDone = doneIn(suggested);
  const totalDone = ADHKAR_CATEGORIES.reduce((n, c) => n + doneIn(c), 0);
  const totalItems = ADHKAR_CATEGORIES.reduce((n, c) => n + c.items.length, 0);
  // The suggested set already leads the screen; listing it again
  // under "All categories" was pure duplication.
  const rest = useMemo(
    () => ADHKAR_CATEGORIES.filter(c => c.id !== suggested.id), [suggested.id]);
  const open = useCallback((id: string) => router.push(`/adhkar/${id}`), [router]);
  const openSuggested = useCallback(() => open(suggested.id), [open, suggested.id]);
  const openTasbih = useCallback(() => router.push('/tasbih'), [router]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 40 }}>
      <Header title="Adhkar"
        sub={totalDone > 0
          ? `${totalDone} of ${totalItems} remembrances completed today`
          : 'Remembrances and duas for every occasion'} />
      <FadeIn delay={30}>
        <SectionHeader title={period === 'morning' ? 'For this morning'
          : period === 'evening' ? 'For this evening' : 'For tonight'} />
        <Group>
          <Row icon={suggested.icon} title={suggested.title}
            subtitle={suggested.subtitle}
            value={suggestedDone === suggested.items.length
              ? 'Done' : `${suggestedDone}/${suggested.items.length}`}
            onPress={openSuggested} />
          <View style={s.suggestedProgress} accessible accessibilityRole="progressbar"
            accessibilityLabel={`${suggested.title}, ${suggestedDone} of ${suggested.items.length} completed`}
            accessibilityValue={{ min: 0, max: suggested.items.length, now: suggestedDone }}>
            <AnimatedProgress
              pct={suggested.items.length ? suggestedDone / suggested.items.length : 0}
              height={5} />
            <Text maxFontSizeMultiplier={1.6} style={[s.suggestedCaption, { color: colors.muted }]}>
              {suggestedDone === suggested.items.length
                ? 'Complete for today — may Allah accept it'
                : suggestedDone > 0
                  ? 'Keep going — counts are saved for today'
                  : 'Tap to begin, then tap each card to count'}
            </Text>
          </View>
        </Group>

        <SectionHeader title="Categories" />
        <Group>
          {rest.map((cat, i) => (
            <CategoryRow key={cat.id} cat={cat} done={doneIn(cat)}
              last={i === rest.length - 1} onOpen={open} />
          ))}
        </Group>

        <SectionHeader title="Counter" />
        <Group>
          <Row icon="circle.dotted" title="Tasbih"
            subtitle="Digital dhikr counter with rounds and targets" last
            onPress={openTasbih} />
        </Group>

        <View style={s.noteRow}>
          <Icon name="book.closed.fill" size={14} color={colors.muted} />
          <Text maxFontSizeMultiplier={1.6} style={[s.note, { color: colors.muted }]}>
            Counts reset each day. Sources are shown with every remembrance.
          </Text>
        </View>
      </FadeIn>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  suggestedProgress: {
    paddingHorizontal: space.lg, paddingBottom: space.lg, paddingTop: 2, gap: space.sm,
  },
  suggestedCaption: { ...type.footnote },
  noteRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: space.sm,
    paddingHorizontal: space.gutter, marginTop: space.lg,
  },
  note: { ...type.footnote, flex: 1 },
});
