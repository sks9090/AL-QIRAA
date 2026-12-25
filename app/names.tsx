import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchNames, Name99 } from '../src/api';
import { useStore } from '../src/store';
import { arabicText, EmptyState, ErrorBox, FadeIn, PrimaryButton, ScreenSub, SearchField, SkeletonRows, type ThemeColors } from '../src/ui';
import { ARABIC_FONT_BOLD, radius, space, type as typeScale } from '../src/theme';

const CELL_H = 178;
const GAP = 12;

/** Search matching ignores case, apostrophes, hyphens, Latin
 *  diacritics and Arabic harakat: "rahman", "ar rahman" and
 *  "ٱلرَّحْمَٰن" / "الرحمن" should all find Ar-Rahman. */
const normaliseSearch = (value: string) => value
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '')
  .replace(/[^\p{L}\p{N}]/gu, '');

/** The API payload is never trusted: one malformed entry used to
 *  crash the whole grid (undefined.toLowerCase in search) or
 *  duplicate a FlatList key. */
const sanitiseNames = (raw: Name99[]): Name99[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: Name99[] = [];
  for (const n of raw) {
    const number = Number(n?.number);
    if (!Number.isInteger(number) || number < 1 || number > 99 || seen.has(number)) continue;
    if (typeof n.name !== 'string' || !n.name.trim()) continue;
    seen.add(number);
    out.push({
      number,
      name: n.name,
      transliteration: typeof n.transliteration === 'string' ? n.transliteration : '',
      meaning: typeof n.meaning === 'string' ? n.meaning : '',
    });
  }
  return out.sort((a, b) => a.number - b.number);
};

const NameCell = memo(function NameCell({ item, animate, delay, showTransliteration, colors }: {
  item: Name99; animate: boolean; delay: number; showTransliteration: boolean;
  colors: ThemeColors;
}) {
  const cell = (
    <View accessible
      accessibilityLabel={`Name ${item.number} of 99. ${item.transliteration}. ${item.meaning}`}
      style={[s.cell, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={[s.medallion, { backgroundColor: colors.primarySoft }]}>
        <Text style={[s.medallionText, { color: colors.primary }]}>{item.number}</Text>
      </View>
      <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
        adjustsFontSizeToFit minimumFontScale={0.7}
        style={[arabicText(31), s.arabic, { color: colors.text }]} numberOfLines={1}>
        {item.name}
      </Text>
      <View style={[s.rule, { backgroundColor: colors.gold }]} />
      {showTransliteration && (
        <Text maxFontSizeMultiplier={1.4} style={[s.transliteration, { color: colors.text }]} numberOfLines={1}>
          {item.transliteration}
        </Text>
      )}
      <Text maxFontSizeMultiplier={1.3}
        style={[s.meaning, { color: colors.muted }]} numberOfLines={2}>{item.meaning}</Text>
    </View>
  );
  return animate ? <FadeIn delay={delay}>{cell}</FadeIn> : cell;
});

export default function Names() {
  const { colors, settings } = useStore();
  const insets = useSafeAreaInsets();
  const [names, setNames] = useState<Name99[]>([]);
  const [query, setQuery] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entranceUntil = useRef(0);
  const loadGenRef = useRef(0);
  const load = useCallback(() => {
    const gen = ++loadGenRef.current;
    setError(null);
    fetchNames()
      .then(n => {
        if (gen !== loadGenRef.current) return;
        setNames(sanitiseNames(n));
        setLoaded(true);
        if (!entranceUntil.current) entranceUntil.current = Date.now() + 900;
      })
      .catch(() => {
        if (gen !== loadGenRef.current) return;
        setLoaded(true);
        setError('The 99 Names could not load just now. They will be here when you are back online.');
      });
  }, []);
  useEffect(() => { load(); }, [load]);

  const renderItem = useCallback(({ item, index }: { item: Name99; index: number }) => (
    <NameCell item={item} showTransliteration={settings.showTransliteration} colors={colors}
      animate={index < 8 && Date.now() < entranceUntil.current}
      delay={Math.min(index, 7) * 40} />
  ), [settings.showTransliteration, colors]);

  const visible = useMemo(() => {
    const q = normaliseSearch(query);
    if (!q) return names;
    return names.filter(n =>
      normaliseSearch(n.transliteration).includes(q)
      || normaliseSearch(n.meaning).includes(q)
      || normaliseSearch(n.name).includes(q)
      || String(n.number) === q);
  }, [names, query]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 8 }}>
      <ScreenSub text={query.trim() && names.length
        ? `${visible.length} of ${names.length} names match`
        : 'Asma ul-Husna — the most beautiful names of Allah'} />
      {names.length > 0 && (
        <>
          <SearchField value={query} onChangeText={setQuery}
            placeholder="Search by name or meaning" />
          <View style={{ height: space.lg }} />
        </>
      )}
      {error && names.length === 0 && <ErrorBox message={error} onRetry={load} />}
      {!loaded && !error ? <SkeletonRows count={8} /> : (
        <FlatList data={visible} keyExtractor={n => String(n.number)} numColumns={2}
          renderItem={renderItem}
          columnWrapperStyle={{ gap: GAP, paddingHorizontal: space.gutter }}
          contentContainerStyle={{ gap: GAP, paddingBottom: insets.bottom + 40 }}
          ListEmptyComponent={!error ? (
            query.trim() ? (
              <View>
                <EmptyState icon="magnifyingglass" title="No results"
                  message={`No name matches “${query.trim()}”.`} />
                <View style={{ marginHorizontal: space.gutter }}>
                  <PrimaryButton label="Clear search" icon="xmark.circle.fill"
                    onPress={() => setQuery('')} />
                </View>
              </View>
            ) : (
              <EmptyState icon="sparkles" title="No names to show"
                message="The 99 Names came back empty. Pull back later when you are online." />
            )
          ) : undefined}
          initialNumToRender={8} maxToRenderPerBatch={8} windowSize={7}
          keyboardDismissMode="on-drag"
          removeClippedSubviews updateCellsBatchingPeriod={50}
          ListHeaderComponent={query.trim() ? undefined : (
            <View style={[s.intro, { borderBottomColor: colors.separator }]}>
              <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
                style={[s.introArabic, { color: colors.text }]}>ٱلْأَسْمَآءُ ٱلْحُسْنَىٰ</Text>
              <Text style={[s.introText, { color: colors.muted }]}>
                “And to Allah belong the most beautiful names, so call upon Him by them.”
              </Text>
              <Text style={[s.introRef, { color: colors.muted }]}>Quran 7:180</Text>
            </View>
          )} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  intro: {
    alignItems: 'center', marginHorizontal: space.gutter, marginBottom: 16, paddingBottom: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  introArabic: {
    fontFamily: ARABIC_FONT_BOLD, fontSize: 30, lineHeight: 59,
    textAlign: 'center', writingDirection: 'rtl',
  },
  introText: {
    fontSize: 15, lineHeight: 22,
    textAlign: 'center', marginTop: 2, maxWidth: 320,
  },
  introRef: {
    fontSize: 13, fontWeight: '600', marginTop: 8, fontVariant: ['tabular-nums'],
  },
  cell: {
    // minHeight, not height: at large accessibility font sizes the
    // fixed 178pt cell clipped the meaning text.
    flex: 1, minHeight: CELL_H, borderRadius: radius.lg, padding: 16, alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  medallion: {
    alignSelf: 'flex-start', width: 30, height: 30, borderRadius: 9,
    transform: [{ rotate: '45deg' }], alignItems: 'center', justifyContent: 'center',
    marginLeft: 3, marginTop: 3,
  },
  medallionText: {
    fontSize: 12, fontWeight: '700', transform: [{ rotate: '-45deg' }],
    fontVariant: ['tabular-nums'],
  },
  arabic: { textAlign: 'center', lineHeight: 52, marginTop: 0 },
  rule: { width: 26, height: 2, borderRadius: 1, opacity: 0.75, marginVertical: 7 },
  transliteration: { fontSize: 16, fontWeight: '700', letterSpacing: -0.1, textAlign: 'center' },
  meaning: { ...typeScale.footnote, textAlign: 'center', marginTop: 3 },
});
