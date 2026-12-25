import React, { memo, useCallback, useMemo, useState } from 'react';
import { Text } from '../../src/TText';
import {
  Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import AsyncStorage from '../../src/storage';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ADHKAR_CATEGORIES, AdhkarCategory } from '../../src/adhkar';
import { useColors } from '../../src/store';
import { radius, space, type } from '../../src/theme';
import {
  FadeIn, Group, Header, Icon, IconTile, PressScale, SearchField, SectionHeader,
  type ThemeColors,
} from '../../src/ui';

const STORAGE_KEY = 'alqiraa:adhkar:v1';
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Warm tile per category — one recognisable colour each, white
 *  glyph on top in both themes (the shared Row tile tints its icon
 *  with onPrimary, which goes near-black in dark mode). */
const TILE: Record<string, string> = {
  morning: '#B45309', evening: '#14532D', 'after-prayer': '#0B6B4F',
  sleep: '#24425C', waking: '#9A7B2D', home: '#9A3412',
  masjid: '#0E7490', travel: '#5B4A8A', food: '#9D2C4A',
  distress: '#5B4A8A', illness: '#0E7490', istighfar: '#14532D',
  general: '#9A7B2D', family: '#BE185D', provision: '#1D4ED8', gratitude: '#B45309',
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

/** Memoised, colours passed in: a counts refresh re-renders only
 *  rows whose done count actually changed. */
const CategoryRow = memo(function CategoryRow({ cat, done, last, colors, onOpen }: {
  cat: AdhkarCategory; done: number; last: boolean;
  colors: ThemeColors; onOpen: (id: string) => void;
}) {
  const complete = done === cat.items.length;
  const onPress = useCallback(() => onOpen(cat.id), [onOpen, cat.id]);
  const subtitle = complete
    ? 'Done for today — may Allah accept it'
    : done > 0
      ? `${cat.subtitle} · ${done} of ${cat.items.length} done`
      : cat.subtitle;
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={`${cat.title}, ${subtitle}`}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.pressed },
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator }]}>
      <IconTile icon={cat.icon} size={44} color={TILE[cat.id] ?? colors.primary} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]} numberOfLines={1}>
          {cat.title}
        </Text>
        <Text maxFontSizeMultiplier={1.6} style={[s.rowSub, { color: colors.muted }]} numberOfLines={2}>
          {subtitle}
        </Text>
      </View>
      {complete
        ? <Icon name="checkmark.circle.fill" size={22} color={colors.primary} />
        : <Text style={[s.rowValue, { color: colors.muted }]}>{cat.items.length}</Text>}
      <Icon name="chevron.right" size={13} color={colors.muted} weight="semibold" />
    </Pressable>
  );
});

export default function Adhkar() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [query, setQuery] = useState('');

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
  const suggestedComplete = suggestedDone === suggested.items.length;
  const totalDone = ADHKAR_CATEGORIES.reduce((n, c) => n + doneIn(c), 0);
  const totalItems = ADHKAR_CATEGORIES.reduce((n, c) => n + c.items.length, 0);
  // The suggested set already leads the screen; listing it again
  // under "All categories" was pure duplication.
  const rest = useMemo(
    () => ADHKAR_CATEGORIES.filter(c => c.id !== suggested.id), [suggested.id]);
  // Search every dua by title, translation or category — "debt",
  // "parents", "anxiety" should land straight on the right set.
  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!q) return null;
    return ADHKAR_CATEGORIES
      .map(cat => ({
        cat,
        hits: cat.items.filter(d =>
          d.title.toLowerCase().includes(q)
          || d.translation.toLowerCase().includes(q)
          || d.transliteration.toLowerCase().includes(q)),
      }))
      .filter(x => x.hits.length > 0 || x.cat.title.toLowerCase().includes(q));
  }, [q]);
  const open = useCallback((id: string) => router.push(`/adhkar/${id}`), [router]);
  const openSuggested = useCallback(() => open(suggested.id), [open, suggested.id]);
  const openTasbih = useCallback(() => router.push('/tasbih'), [router]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 148 }}>
      <Header title="Adhkar"
        sub={totalDone > 0
          ? `${totalDone} of ${totalItems} remembrances done today — keep going, gently`
          : period === 'morning'
            ? 'Begin the day remembering Allah'
            : period === 'evening'
              ? 'Close the day remembering Allah'
              : 'End the night remembering Allah'} />
      <View style={{ paddingHorizontal: space.gutter, marginBottom: space.sm }}>
        <SearchField value={query} onChangeText={setQuery}
          placeholder={`Search ${totalItems} duas — try “debt” or “parents”`} />
      </View>
      {matches ? (
        <FadeIn>
          <SectionHeader title={matches.length ? 'Matching duas' : 'No matches'} />
          {matches.length === 0 ? (
            <Group>
              <CategoryRow cat={suggested} done={suggestedDone} colors={colors}
                last onOpen={open} />
            </Group>
          ) : (
            <Group>
              {matches.map(({ cat, hits }, i) => (
                <CategoryRow key={cat.id} colors={colors} onOpen={open}
                  cat={{ ...cat, subtitle: hits.length
                    ? hits.slice(0, 2).map(h => h.title).join(' · ')
                    : cat.subtitle }}
                  done={doneIn(cat)} last={i === matches.length - 1} />
              ))}
            </Group>
          )}
        </FadeIn>
      ) : (
      <FadeIn>
        <SectionHeader title={period === 'morning' ? 'For this morning'
          : period === 'evening' ? 'For this evening' : 'For tonight'} />
        {/* The one saturated surface on this screen: the set that
            belongs to this part of the day, in its own colour. */}
        <PressScale onPress={openSuggested}
          accessibilityLabel={`${suggested.title}, ${suggestedDone} of ${suggested.items.length} completed`}
          style={[s.hero, { backgroundColor: TILE[suggested.id] ?? colors.primary }]}>
          <View style={s.heroTop}>
            <View style={s.heroTile}>
              <Icon name={suggested.icon} size={26} color="#FFFFFF" weight="bold" solid />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text maxFontSizeMultiplier={1.4} style={s.heroTitle} numberOfLines={1}>
                {suggested.title}
              </Text>
              <Text maxFontSizeMultiplier={1.6} style={s.heroSub} numberOfLines={2}>
                {suggested.subtitle}
              </Text>
            </View>
            {suggestedComplete
              ? <Icon name="checkmark.circle.fill" size={26} color="#FFFFFF" />
              : <Text style={s.heroCount}>{suggestedDone}/{suggested.items.length}</Text>}
          </View>
          <View accessible accessibilityRole="progressbar"
            accessibilityLabel={`${suggested.title}, ${suggestedDone} of ${suggested.items.length} completed`}
            accessibilityValue={{ min: 0, max: suggested.items.length, now: suggestedDone }}
            style={s.heroTrack}>
            <View style={[s.heroFill, {
              width: `${suggested.items.length ? (suggestedDone / suggested.items.length) * 100 : 0}%`,
            }]} />
          </View>
          <Text maxFontSizeMultiplier={1.6} style={s.heroCaption}>
            {suggestedComplete
              ? 'Complete for today — may Allah accept it'
              : suggestedDone > 0
                ? 'You are on your way — counts are saved for today'
                : 'Tap to begin, then tap each card to count'}
          </Text>
        </PressScale>

        <SectionHeader title="Every occasion" />
        <Group>
          {rest.map((cat, i) => (
            <CategoryRow key={cat.id} cat={cat} done={doneIn(cat)} colors={colors}
              last={i === rest.length - 1} onOpen={open} />
          ))}
        </Group>

        <SectionHeader title="Counter" />
        <Group>
          <Pressable onPress={openTasbih} accessibilityRole="button"
            accessibilityLabel="Tasbih, digital dhikr counter with rounds and targets"
            style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.pressed }]}>
            <IconTile icon="circle.dotted" size={44} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]}>
                Tasbih
              </Text>
              <Text maxFontSizeMultiplier={1.6} style={[s.rowSub, { color: colors.muted }]}>
                Count SubhanAllah, Alhamdulillah and more, round by round
              </Text>
            </View>
            <Icon name="chevron.right" size={13} color={colors.muted} weight="semibold" />
          </Pressable>
        </Group>

        <Text maxFontSizeMultiplier={1.6} style={[s.note, { color: colors.muted }]}>
          Counts reset each day, and every remembrance shows its source.
        </Text>
      </FadeIn>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  hero: {
    marginHorizontal: space.gutter, borderRadius: radius.xl,
    padding: 22, gap: 14,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  heroTile: {
    width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  heroTitle: { fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -0.3, color: '#FFFFFF' },
  heroSub: { fontSize: 14, lineHeight: 19, marginTop: 2, color: 'rgba(255,255,255,0.85)' },
  heroCount: {
    fontSize: 17, fontWeight: '700', color: '#FFFFFF', fontVariant: ['tabular-nums'],
  },
  heroTrack: {
    height: 6, borderRadius: 3, overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  heroFill: { height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' },
  heroCaption: { ...type.footnote, color: 'rgba(255,255,255,0.9)' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingHorizontal: 18, paddingVertical: 16, minHeight: 76,
  },
  rowTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2 },
  rowSub: { fontSize: 14, lineHeight: 19, marginTop: 2 },
  rowValue: { fontSize: 15, fontVariant: ['tabular-nums'] },
  note: {
    ...type.footnote, lineHeight: 19,
    paddingHorizontal: space.gutter, marginTop: space.xl,
  },
});
