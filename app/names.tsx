import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../src/TText';
import {
  StyleSheet, useWindowDimensions, View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchNames, Name99 } from '../src/api';
import { useColors, useSettings } from '../src/store';
import { arabicText, EmptyState, ErrorBox, PrimaryButton, ScreenSub, SearchField, SkeletonRows, type ThemeColors } from '../src/ui';
import { ARABIC_FONT_BOLD, radius, space } from '../src/theme';
import { fuzzyRank } from '../src/fuzzy';

const CELL_H = 196;
const GAP = 14;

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

const NameCell = memo(function NameCell({ item, showTransliteration, colors }: {
  item: Name99; showTransliteration: boolean; colors: ThemeColors;
}) {
  return (
    <View accessible
      accessibilityLabel={`Name ${item.number} of 99. ${item.transliteration}. ${item.meaning}`}
      style={[s.cell, { backgroundColor: colors.surface, borderColor: colors.border, margin: GAP / 2 }]}>
      <Text style={[s.number, { color: colors.goldLight }]}>{item.number}</Text>
      <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
        adjustsFontSizeToFit minimumFontScale={0.7}
        style={[arabicText(34), s.arabic, { color: colors.text }]} numberOfLines={1}>
        {item.name}
      </Text>
      {showTransliteration && (
        <Text maxFontSizeMultiplier={1.4} style={[s.transliteration, { color: colors.text }]} numberOfLines={1}>
          {item.transliteration}
        </Text>
      )}
      <Text maxFontSizeMultiplier={1.3}
        style={[s.meaning, { color: colors.muted }]} numberOfLines={2}>{item.meaning}</Text>
    </View>
  );
});

/** Module-level cache: revisiting this screen in the same launch
 *  seeds state synchronously, so warm visits render the grid (and
 *  search) on the first frame with no skeleton. The mount load
 *  still refreshes in the background. */
let namesCache: Name99[] | null = null;

export default function Names() {
  const { width } = useWindowDimensions();
  const cols = width >= 1024 ? 4 : width >= 600 ? 3 : 2;
  const colors = useColors();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();
  const [names, setNames] = useState<Name99[]>(() => namesCache ?? []);
  const [query, setQuery] = useState('');
  const [loaded, setLoaded] = useState(() => namesCache !== null);
  const [error, setError] = useState<string | null>(null);
  const loadGenRef = useRef(0);
  const load = useCallback(() => {
    const gen = ++loadGenRef.current;
    setError(null);
    fetchNames()
      .then(n => {
        if (gen !== loadGenRef.current) return;
        const clean = sanitiseNames(n);
        namesCache = clean;
        setNames(clean);
        setLoaded(true);
      })
      .catch(() => {
        if (gen !== loadGenRef.current) return;
        setLoaded(true);
        setError('The 99 Names could not load just now. They will be here when you are back online.');
      });
  }, []);
  useEffect(() => { load(); }, [load]);

  const renderItem = useCallback(({ item }: { item: Name99 }) => (
    <NameCell item={item} showTransliteration={settings.showTransliteration} colors={colors} />
  ), [settings.showTransliteration, colors]);

  const visible = useMemo(() => {
    if (!query.trim()) return names;
    const byNumber = names.filter(n => String(n.number) === query.trim());
    if (byNumber.length) return byNumber;
    const q = normaliseSearch(query);
    const exact = names.filter(n =>
      normaliseSearch(n.transliteration).includes(q)
      || normaliseSearch(n.meaning).includes(q)
      || normaliseSearch(n.name).includes(q));
    if (exact.length) return exact;
    // Forgiving: "rahman", "ghafoor", "raheem" all land.
    return fuzzyRank(query, names, n => [n.transliteration, n.meaning, n.name])
      .map(h => h.item);
  }, [names, query]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 8 }}>
      <ScreenSub text={query.trim() && names.length
        ? `${visible.length} of ${names.length} names match`
        : 'Asma ul-Husna — call upon Allah by them'} />
      {names.length > 0 && (
        <>
          <SearchField value={query} onChangeText={setQuery}
            placeholder="Search by name or meaning" />
          <View style={{ height: space.xl }} />
        </>
      )}
      {error && names.length === 0 && <ErrorBox message={error} onRetry={load} />}
      {!loaded && !error ? <SkeletonRows count={8} /> : (
        <FlashList drawDistance={600} data={visible} keyExtractor={n => String(n.number)} numColumns={cols} key={cols}
          renderItem={renderItem}
          contentContainerStyle={{ paddingHorizontal: space.gutter - GAP / 2, paddingBottom: insets.bottom + 148 }}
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
          keyboardDismissMode="on-drag"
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
    alignItems: 'center', marginHorizontal: GAP / 2, marginBottom: 20, paddingBottom: 24,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  introArabic: {
    fontFamily: ARABIC_FONT_BOLD, fontSize: 34, lineHeight: 66,
    textAlign: 'center', writingDirection: 'rtl',
  },
  introText: {
    fontSize: 16, lineHeight: 24,
    textAlign: 'center', marginTop: 4, maxWidth: 320,
  },
  introRef: {
    fontSize: 13, fontWeight: '600', marginTop: 10, fontVariant: ['tabular-nums'],
  },
  cell: {
    // minHeight, not height: at large accessibility font sizes a
    // fixed cell clipped the meaning text.
    flex: 1, minHeight: CELL_H, borderRadius: radius.xl, padding: 20,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  number: {
    alignSelf: 'flex-start', fontSize: 13, fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  arabic: { textAlign: 'center', lineHeight: 58, marginTop: 2 },
  transliteration: { fontSize: 17, fontWeight: '600', letterSpacing: -0.1, textAlign: 'center', marginTop: 6 },
  meaning: { fontSize: 14, lineHeight: 19, textAlign: 'center', marginTop: 4 },
});
