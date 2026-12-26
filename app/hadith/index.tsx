import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Text } from '../../src/TText';
import {
  Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import AsyncStorage from '../../src/storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLLECTIONS, fetchSections, isCollectionId } from '../../src/hadith';
import { useStore, useColors } from '../../src/store';
import { arabicText, EmptyState, ErrorBox, FadeIn, Group, haptic, Icon, Medallion, SectionHeader, ScreenSub, SkeletonRows, type ThemeColors } from '../../src/ui';
import { space } from '../../src/theme';



type Collection = (typeof COLLECTIONS)[number];
type Section = { n: number; title: string };

/** Module-level caches: revisiting Hadith (or re-opening a
 *  collection) in the same launch renders counts/books on the
 *  first frame — no skeleton, no blank meta line. Warmup/open
 *  still refresh them in the background. */
let bookCountsCache: Record<string, number> = {};
const sectionsCache = new Map<string, Section[]>();

/** One warm tile colour per collection, white glyph in both themes. */
const TILE = ['#0B6B4F', '#9A7B2D', '#14532D', '#9A3412', '#0E7490',
  '#5B4A8A', '#9D2C4A', '#166534', '#7A5F1E'];

// Colours arrive as a prop (stable DARK/LIGHT object): a useStore()
// inside a memoised row re-renders it on every store write.
const CollectionRow = memo(function CollectionRow({ c, index, last, books, colors, onPress }: {
  c: Collection; index: number; last: boolean; books?: number; colors: ThemeColors;
  onPress: (id: string) => void;
}) {
  return (
    <Pressable onPress={() => onPress(c.id)} accessibilityRole="button"
      accessibilityLabel={`${c.name}, ${c.grade}${books ? `, ${books} books` : ''}`}
      accessibilityHint="Double tap to browse its books"
      style={({ pressed }) => [
        s.collectionRow,
        pressed && { backgroundColor: colors.surface2 },
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
      ]}>
      <View style={[s.tile, { backgroundColor: TILE[index % TILE.length] }]}>
        <Icon name="book.closed.fill" size={21} color="#FFFFFF" weight="medium" />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.collectionName, { color: colors.text }]} numberOfLines={1}>{c.name}</Text>
        <Text style={[s.collectionMeta, { color: colors.muted }]}>
          {c.grade}{books ? ` · ${books} books` : ''}
        </Text>
      </View>
      <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
        style={[arabicText(21), s.collectionArabic, { color: colors.text }]} numberOfLines={1}>
        {c.arabic}
      </Text>
      <Icon name="chevron.right" size={12} color={colors.muted} weight="semibold" />
    </Pressable>
  );
});

const SectionRow = memo(function SectionRow({ n, title, last, colors, onPress }: {
  n: number; title: string; last: boolean; colors: ThemeColors;
  onPress: (n: number, title: string) => void;
}) {
  return (
    <Pressable onPress={() => onPress(n, title)} accessibilityRole="button"
      accessibilityLabel={`Book ${n}: ${title}`}
      style={({ pressed }) => [
        s.row,
        pressed && { backgroundColor: colors.surface2 },
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
      ]}>
      <Medallion n={n} />
      <View style={{ flex: 1 }}>
        <Text style={[s.rowTitle, { color: colors.text }]}>{title}</Text>
        <Text style={[s.rowSub, { color: colors.muted }]}>Book {n}</Text>
      </View>
      <Icon name="chevron.right" size={12} color={colors.muted} weight="semibold" />
    </Pressable>
  );
});

export default function HadithHome() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<string | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [bookCounts, setBookCounts] = useState<Record<string, number>>(() => bookCountsCache);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<any[]>([]);
  const openSeqRef = useRef(0);

  // Reload saved hadith whenever this screen regains focus (returning
  // from a collection where one was saved/removed), not only when the
  // selected collection changes. Corrupt/non-array storage reads as
  // empty instead of crashing the list render.
  useFocusEffect(useCallback(() => {
    let alive = true;
    AsyncStorage.getItem('alqiraa:hadithBookmarks')
      .then(v => {
        if (!alive) return;
        try {
          const parsed: unknown = v ? JSON.parse(v) : [];
          const list = Array.isArray(parsed) ? parsed.filter(h =>
            h && typeof h === 'object' && isCollectionId(h.collection)
            && typeof h.number === 'number') : [];
          const seen = new Set<string>();
          setSaved(list.filter(h => {
            const key = `${h.collection}:${h.number}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          }));
        } catch { setSaved([]); }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []));

  // Book counts per collection, warmed in parallel: fetchSections
  // reads one shared info.json and src/hadith dedupes the in-flight
  // load, so all collections resolve off a single fetch/storage
  // read instead of nine sequential ones. Also seeds sectionsCache,
  // so the first tap on any collection opens instantly.
  useEffect(() => {
    let alive = true;
    Promise.all(COLLECTIONS.map(async c => {
      try {
        const secs = await fetchSections(c.id);
        sectionsCache.set(c.id, secs);
        return [c.id, secs.length] as const;
      } catch { return null; /* offline: omit */ }
    })).then(entries => {
      if (!alive) return;
      const counts: Record<string, number> = { ...bookCountsCache };
      for (const e of entries) if (e) counts[e[0]] = e[1];
      bookCountsCache = counts;
      setBookCounts(counts);
    });
    return () => { alive = false; };
  }, []);

  const open = useCallback(async (id: string) => {
    if (!isCollectionId(id)) return;
    haptic();
    // Only the newest open may write state: tapping collection A,
    // going back and tapping B must not let A's slower response
    // render under B's title.
    const seq = ++openSeqRef.current;
    // Warm open: cached books render immediately, no skeleton;
    // the fetch below just refreshes them in the background.
    const cached = sectionsCache.get(id);
    setSelected(id); setLoading(!cached); setError(null); setSections(cached ?? []);
    try {
      const result = await fetchSections(id);
      sectionsCache.set(id, result);
      if (seq === openSeqRef.current) setSections(result);
    } catch {
      // A failed background refresh keeps the cached books on
      // screen instead of replacing them with an error.
      if (seq === openSeqRef.current && !cached) {
        setError('This collection could not load just now. Books you have opened before stay available offline.');
      }
    } finally {
      if (seq === openSeqRef.current) setLoading(false);
    }
  }, []);

  const openSection = useCallback((n: number, title: string) => {
    haptic();
    router.push(`/hadith/${selected}?section=${n}&title=${encodeURIComponent(title)}`);
  }, [router, selected]);

  const collection = COLLECTIONS.find(c => c.id === selected);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: insets.bottom + 148 }}>
      <Stack.Screen options={{ title: collection ? collection.name : 'Hadith' }} />
      <ScreenSub text={collection
        ? `${collection.arabic} · ${collection.grade}${sections.length ? ` · ${sections.length} books` : ''}`
        : 'The words and way of the Prophet ﷺ, book by book'} />
      {!!selected && (
        <Pressable onPress={() => {
            haptic('selection');
            openSeqRef.current++;
            setSelected(null); setLoading(false); setError(null);
          }}
          accessibilityRole="button" accessibilityLabel="All collections"
          style={({ pressed }) => [s.allCollections, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
          <Icon name="chevron.left" size={13} color={colors.primary} weight="semibold" />
          <Text style={{ color: colors.primary, fontSize: 15, fontWeight: '600' }}>All collections</Text>
        </Pressable>
      )}
      {error && <ErrorBox message={error} onRetry={() => selected && open(selected)} />}
      {loading && <SkeletonRows />}

      {!selected ? (
        <FadeIn>
          <Group>
            {COLLECTIONS.map((c, i) => (
              <CollectionRow key={c.id} c={c} index={i} books={bookCounts[c.id]} colors={colors}
                last={i === COLLECTIONS.length - 1} onPress={open} />
            ))}
          </Group>
          {saved.length === 0 ? (
            <>
              <SectionHeader title="Saved hadith" />
              <Group>
                <View style={s.savedEmpty}>
                  <View style={[s.tile, { backgroundColor: '#9A7B2D' }]}>
                    <Icon name="bookmark.fill" size={20} color="#FFFFFF" weight="medium" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]}>
                      Nothing saved yet
                    </Text>
                    <Text maxFontSizeMultiplier={1.6} style={[s.savedText, { color: colors.muted }]}>
                      Tap the bookmark on any hadith while reading and it will wait for you here.
                    </Text>
                  </View>
                </View>
              </Group>
            </>
          ) : (
            <>
              <SectionHeader title="Saved hadith" />
              <Group>
                {saved.map((h, i) => (
                  <Pressable key={`${h.collection}:${h.number}`}
                    onPress={() => {
                      // Saved records carry their book (section) since
                      // this fix; older ones fall back to the collection.
                      if (typeof h.section === 'number' && h.section >= 1) {
                        haptic();
                        router.push(`/hadith/${h.collection}?section=${h.section}`);
                      } else if (h.collection) open(h.collection);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Saved hadith ${h.number} from ${h.collectionName ?? 'Hadith'}. ${typeof h.text === 'string' ? h.text.slice(0, 140) : ''}`}
                    style={({ pressed }) => [s.savedRow, pressed && { backgroundColor: colors.pressed },
                    i < saved.length - 1 && {
                      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
                    }]}>
                    <View style={[s.tile, { backgroundColor: '#9A7B2D' }]}>
                      <Icon name="bookmark.fill" size={20} color="#FFFFFF" weight="medium" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.rowTitle, { color: colors.text }]} numberOfLines={1}>
                        {h.collectionName ?? 'Hadith'} · {h.number}
                      </Text>
                      <Text style={[s.savedText, { color: colors.muted }]} numberOfLines={2}>{h.text}</Text>
                    </View>
                    <Icon name="chevron.right" size={12} color={colors.muted} weight="semibold" />
                  </Pressable>
                ))}
              </Group>
            </>
          )}
        </FadeIn>
      ) : !loading && sections.length > 0 ? (
        <FadeIn>
          <Group>
            {sections.map((sec, i) => (
              <SectionRow key={sec.n} n={sec.n} title={sec.title} colors={colors}
                last={i === sections.length - 1} onPress={openSection} />
            ))}
          </Group>
        </FadeIn>
      ) : !loading && !error ? (
        <EmptyState icon="book.closed" title="No books to show"
          message="This collection came back empty. Try another collection, or check your connection." />
      ) : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  allCollections: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.gutter, minHeight: 44 },
  collectionRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingHorizontal: 18, paddingVertical: 16, minHeight: 80,
  },
  tile: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  collectionName: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2 },
  collectionMeta: { fontSize: 14, lineHeight: 19, marginTop: 2 },
  collectionArabic: { textAlign: 'right', maxWidth: 104 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 14, minHeight: 68 },
  rowTitle: { fontSize: 16, fontWeight: '600', lineHeight: 21 },
  rowSub: { fontSize: 13, marginTop: 2, fontVariant: ['tabular-nums'] },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 16, minHeight: 76 },
  savedEmpty: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 18 },
  savedText: { fontSize: 14, lineHeight: 19, marginTop: 2 },
});
