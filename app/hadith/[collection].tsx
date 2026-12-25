import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Share, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLLECTIONS, fetchHadithSection, Hadith, isCollectionId } from '../../src/hadith';
import { useStore } from '../../src/store';
import { arabicText, EmptyState, ErrorBox, ScreenSub, Icon, PressScale, PrimaryButton, SearchField, SkeletonRows, type ThemeColors } from '../../src/ui';
import { space, type as typeScale } from '../../src/theme';


const HadithCard = memo(function HadithCard({ item, collectionName, saved, arabicSize, translationSize, colors, onToggleSave, onShare }: {
  item: Hadith; collectionName: string; saved: boolean; arabicSize: number; translationSize: number;
  colors: ThemeColors;
  onToggleSave: (h: Hadith) => void; onShare: (h: Hadith) => void;
}) {
  return (
    <View style={[s.card, { borderBottomColor: colors.separator }]}>
      <View style={s.head}>
        <Text style={[s.refText, { color: colors.muted }]}>#{item.number}</Text>
        <Text style={[s.reference, { color: colors.text }]} numberOfLines={1}>{collectionName}</Text>
        <View style={{ flex: 1 }} />
        <PressScale onPress={() => onToggleSave(item)} haptic={saved ? 'selection' : 'success'}
          selected={saved}
          accessibilityLabel={saved ? `Remove hadith ${item.number} from saved` : `Save hadith ${item.number}`}
          style={s.action}>
          <Icon name={saved ? 'bookmark.fill' : 'bookmark'} size={19}
            color={saved ? colors.primary : colors.muted} weight="medium" />
        </PressScale>
        <PressScale onPress={() => onShare(item)}
          accessibilityLabel={`Share hadith ${item.number}`} style={s.action}>
          <Icon name="square.and.arrow.up" size={19} color={colors.muted} weight="medium" />
        </PressScale>
      </View>

      {!!item.arabic && (
        <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.3}
          style={[arabicText(Math.min(arabicSize, 26)), s.arabic, { color: colors.text }]}>
          {item.arabic}
        </Text>
      )}


      <Text style={[s.text, {
        color: colors.text, fontSize: translationSize, lineHeight: translationSize * 1.6,
      }]}>{item.text}</Text>

      {item.grades.length > 0 && (
        <View style={s.gradeRow}>
          <Icon name="checkmark.seal.fill" size={15} color={colors.gold} />
          <Text style={[s.gradeText, { color: colors.muted }]}>
            {item.grades.join(' · ')}
          </Text>
        </View>
      )}
    </View>
  );
});

export default function HadithReader() {
  const { collection, section, title } = useLocalSearchParams<{ collection: string; section: string; title?: string }>();
  const { colors, settings } = useStore();
  const insets = useSafeAreaInsets();
  const [hadiths, setHadiths] = useState<Hadith[]>([]);
  const [query, setQuery] = useState('');
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const meta = COLLECTIONS.find(c => c.id === collection);
  const sectionNumber = Number(section);
  const validRoute = isCollectionId(collection)
    && Number.isInteger(sectionNumber) && sectionNumber >= 1;
  const loadSeqRef = useRef(0);
  const toggleQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true); setError(null);
    if (!validRoute) {
      setHadiths([]);
      setError('This hadith book could not be found. Go back and choose a collection.');
      setLoading(false);
      return;
    }
    try {
      const result = await fetchHadithSection(collection, sectionNumber);
      if (seq === loadSeqRef.current) setHadiths(result);
    } catch {
      if (seq === loadSeqRef.current) {
        setError('These hadith could not load just now. Books you have opened before stay available offline.');
      }
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
    // Saved keys load independently: corrupt bookmark storage must
    // not fail the whole book.
    try {
      const raw = await AsyncStorage.getItem('alqiraa:hadithBookmarks');
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed) && seq === loadSeqRef.current) {
        setSavedKeys(new Set(parsed
          .filter(h => h && typeof h === 'object')
          .map((h: any) => `${h.collection}:${h.number}`)));
      }
    } catch { /* saved state is best-effort */ }
  }, [collection, sectionNumber, validRoute]);
  useEffect(() => { load(); }, [load]);

  const toggleSave = useCallback((h: Hadith) => {
    // Serialised read-modify-write: rapid taps on two hadith used to
    // read the same snapshot and one save silently dropped the other.
    const job = async () => {
      try {
        const raw = await AsyncStorage.getItem('alqiraa:hadithBookmarks').catch(() => null);
        let list: any[] = [];
        try {
          const parsed: unknown = raw ? JSON.parse(raw) : [];
          if (Array.isArray(parsed)) list = parsed.filter(x => x && typeof x === 'object');
        } catch { list = []; }
        const key = `${collection}:${h.number}`;
        const exists = list.some((x: any) => `${x.collection}:${x.number}` === key);
        const next = exists
          ? list.filter((x: any) => `${x.collection}:${x.number}` !== key)
          : [{
              collection, collectionName: meta?.name ?? collection,
              section: sectionNumber, number: h.number, text: h.text, arabic: h.arabic,
            }, ...list];
        await AsyncStorage.setItem('alqiraa:hadithBookmarks', JSON.stringify(next));
        setSavedKeys(new Set(next.map((x: any) => `${x.collection}:${x.number}`)));
      } catch { /* storage full/unavailable: bookmark state unchanged */ }
    };
    toggleQueueRef.current = toggleQueueRef.current.then(job, job);
  }, [collection, meta?.name, sectionNumber]);

  const share = useCallback((h: Hadith) => {
    Share.share({ message: `${h.text}\n\n— ${meta?.name ?? 'Hadith'} ${h.number}\nvia ALQIRAA` }).catch(() => {});
  }, [meta?.name]);

  const visible = useMemo(() => {
    const fold = (t: string) => t.toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const q = fold(query.trim());
    if (!q) return hadiths;
    return hadiths.filter(h =>
      fold(h.text ?? '').includes(q)
      || (h.arabic ?? '').includes(query.trim())
      || (h.grades ?? []).some(g => fold(g).includes(q))
      || String(h.number) === q);
  }, [hadiths, query]);

  const renderItem = useCallback(({ item }: { item: Hadith }) => (
    <HadithCard item={item} collectionName={meta?.name ?? 'Hadith'} colors={colors}
      saved={savedKeys.has(`${collection}:${item.number}`)}
      arabicSize={settings.arabicSize} translationSize={settings.translationSize}
      onToggleSave={toggleSave} onShare={share} />
  ), [meta?.name, savedKeys, collection, colors, settings.arabicSize, settings.translationSize, toggleSave, share]);

  const sub = [title, hadiths.length
    ? (query.trim() ? `${visible.length} of ${hadiths.length} hadith` : `${hadiths.length} hadith`)
    : ''].filter(Boolean).join(' · ');

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 8 }}>
      <Stack.Screen options={{ title: meta?.name ?? 'Hadith' }} />
      <ScreenSub text={sub} />
      <SearchField value={query} onChangeText={setQuery} placeholder="Search in this book" />
      <View style={{ height: 16 }} />
      {error && <ErrorBox message={error} onRetry={validRoute ? load : undefined} />}
      {loading ? <SkeletonRows /> : (
        <FlatList data={visible} keyExtractor={(h, i) => `${h.number}:${i}`}
          renderItem={renderItem}
          contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
          keyboardDismissMode="on-drag"
          initialNumToRender={6} maxToRenderPerBatch={6} windowSize={7}
          removeClippedSubviews updateCellsBatchingPeriod={50}
          ListEmptyComponent={!error ? (
            query.trim() ? (
              <View>
                <EmptyState icon="magnifyingglass" title="No results"
                  message={`Nothing in this book matches “${query.trim()}”.`} />
                <View style={{ marginHorizontal: space.gutter }}>
                  <PrimaryButton label="Clear search" icon="xmark.circle.fill"
                    onPress={() => setQuery('')} />
                </View>
              </View>
            ) : (
              <EmptyState icon="book.closed" title="No hadith here yet"
                message="This book came back empty. Try another book from the collection." />
            )
          ) : undefined} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    paddingHorizontal: space.gutter, paddingTop: 10, paddingBottom: 22,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  refText: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  gradeText: { flex: 1, ...typeScale.footnote },
  reference: { fontSize: 15, fontWeight: '700', letterSpacing: -0.1, flexShrink: 1 },
  action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
  arabic: { marginTop: 4 },
  text: { fontSize: 16, lineHeight: 26, marginTop: 12 },
  gradeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 16 },
});
