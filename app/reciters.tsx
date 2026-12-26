import React, { useMemo, useState } from 'react';
import { Text, TextInput } from '../src/TText';
import {
  FlatList, StyleSheet, useWindowDimensions, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useStore } from '../src/store';
import { findReciter, RECITERS } from '../src/reciters';
import { Chip, Icon, PressScale, ReciterAvatar, ScreenSub } from '../src/ui';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { androidBottomReserve, radius, space } from '../src/theme';
import { didYouMean, fuzzyRank } from '../src/fuzzy';

/** Every reciter, one entry per person — tap a face, listen. */
export default function Reciters() {
  const { colors, settings, update, lastRead } = useStore();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const reciterNames = (r: (typeof RECITERS)[number]) =>
    [r.label, r.arabic, r.style ?? '', ...(r.styles?.map(st => st.label) ?? [])];
  const shown = useMemo(() => {
    const list = [...RECITERS].sort((a, b) => Number(!!b.photo) - Number(!!a.photo));
    // Forgiving: "mishari", "sudais", "dosari" find their reciter.
    return query.trim() ? fuzzyRank(query, list, reciterNames).map(h => h.item) : list;
  }, [query]);
  const suggestion = useMemo(
    () => (query.trim().length >= 3 ? didYouMean(query, RECITERS, reciterNames) : null),
    [query]);
  const cols = width >= 1024 ? 6 : width >= 700 ? 4 : width < 340 ? 2 : 3;
  const cell = (width - space.gutter * 2 - space.md * (cols - 1)) / cols;
  const face = Math.min(96, cell - 16);
  const header = (
    <>
      <ScreenSub text="97 reciters, 102 voices counting styles — free forever. Tap a face and listen; your choice is remembered everywhere." />
      <View style={[s.search, { backgroundColor: colors.surface2 }]}>
        <Icon name="magnifyingglass" size={17} color={colors.muted} weight="semibold" />
        <TextInput value={query} onChangeText={setQuery} placeholder="Search reciters — spelling can be rough…"
          placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false}
          accessibilityLabel="Search reciters" style={[s.searchInput, { color: colors.text }]} />
        {!!query && (
          <PressScale onPress={() => setQuery('')} haptic="light" accessibilityLabel="Clear search" style={s.clear}>
            <Icon name="xmark.circle.fill" size={18} color={colors.muted} />
          </PressScale>
        )}
      </View>
      {(() => { const sel = findReciter(settings.reciter); return sel?.styles ? (
        <View style={s.styleBox}>
          <Text style={[s.styleTitle, { color: colors.text }]}>{sel.label} — style</Text>
          <View style={s.styleRow}>
            {sel.styles.map(st => (
              <Chip key={st.id} label={st.label} active={settings.reciter === st.id}
                onPress={() => update({ reciter: st.id })} />
            ))}
          </View>
        </View>) : null; })()}
    </>
  );
  const footer = (
    <>
      {!!suggestion && shown[0]?.id === suggestion.id && (
        <Text style={[s.empty, { color: colors.muted }]}>
          Did you mean <Text style={{ color: colors.primary, fontWeight: '700' }}>{suggestion.label}</Text>?
        </Text>
      )}
      {shown.length === 0 && (
        <Text style={[s.empty, { color: colors.muted }]}>No reciter matches “{query}” — try how the name sounds.</Text>
      )}
    </>
  );
  // Virtualised grid: 97 cells render on demand, so opening and
  // scrolling this screen snaps instead of mounting every face.
  return (
    <FlatList keyboardDismissMode={Platform.OS === 'android' ? 'on-drag' : 'interactive'}
      style={{ flex: 1, backgroundColor: colors.bg }}
      data={shown}
      keyExtractor={r => r.id}
      numColumns={cols}
      key={cols}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={12}
      maxToRenderPerBatch={9}
      windowSize={5}
      removeClippedSubviews
      contentContainerStyle={{ paddingBottom: 148 + (Platform.OS === 'android' ? androidBottomReserve(insets.bottom) : insets.bottom) }}
      columnWrapperStyle={{ gap: space.md, paddingHorizontal: space.gutter }}
      ItemSeparatorComponent={() => <View style={{ height: space.md }} />}
      renderItem={({ item: r }) => {
        const active = findReciter(settings.reciter)?.id === r.id;
        return (
          <PressScale haptic="selection" selected={active} role="radio"
            accessibilityLabel={`Listen with ${r.label}${r.style ? `, ${r.style}` : ''}${active ? ', selected' : ''}`}
            // Navigate first so the tap responds instantly; the
            // store update follows in the same tick (now-playing's
            // seamless reciter switch picks the new voice up).
            onPress={() => { router.push(`/now-playing?surah=${lastRead?.surah ?? 1}&ayah=${lastRead?.ayah ?? 1}`); update({ reciter: r.id }); }}
            style={[s.cell, { width: cell, backgroundColor: colors.surface, borderColor: active ? colors.primary : colors.border }]}>
            <View>
              <ReciterAvatar id={r.id} label={r.label} arabic={r.arabic} photo={r.photo} focus={r.photoFocus} size={face} />
              <View style={[s.badge, { backgroundColor: active ? colors.primary : colors.primarySoft, borderColor: colors.surface }]}>
                <Icon name={active ? 'checkmark' : 'play.fill'} size={11} color={active ? colors.onPrimary : colors.primary} weight="bold" solid />
              </View>
            </View>
            <Text maxFontSizeMultiplier={1.4} numberOfLines={2} style={[s.name, { color: colors.text }]}>{r.label}</Text>
            <Text maxFontSizeMultiplier={1.4} numberOfLines={1} style={[s.sub, { color: colors.muted }]}>
              {r.styles ? r.styles.map(st => st.label).join(' · ') : (r.style ?? 'Murattal')}
            </Text>
          </PressScale>
        );
      }}
    />
  );
}

const s = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: space.gutter, marginTop: space.md, marginBottom: space.lg, borderRadius: radius.pill, paddingHorizontal: 16, minHeight: 48 },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 12 },
  clear: { padding: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.gutter, marginTop: space.lg },
  cell: {
    alignItems: 'center', paddingVertical: 16, paddingHorizontal: 8, gap: 4,
    borderRadius: radius.lg, borderWidth: 1.5,
  },
  badge: {
    position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2,
  },
  name: { fontSize: 14, fontWeight: '600', letterSpacing: -0.2, textAlign: 'center', marginTop: 6 },
  sub: { fontSize: 12, textAlign: 'center' },
  styleBox: { marginHorizontal: space.gutter, marginBottom: space.lg, gap: 8 },
  styleTitle: { fontSize: 15, fontWeight: '700' },
  styleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  empty: { fontSize: 15, padding: 20, textAlign: 'center' },
});
