import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useStore } from '../src/store';
import { RECITERS } from '../src/reciters';
import { Group, Icon, PressScale, ReciterAvatar, ScreenSub } from '../src/ui';
import { radius, space } from '../src/theme';

/** All 46 reciters — faces first, tap to listen straight away. */
export default function Reciters() {
  const { colors, settings, update, lastRead } = useStore();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [...RECITERS].sort((a, b) => Number(!!b.photo) - Number(!!a.photo));
    return q ? list.filter(r => `${r.label} ${r.arabic} ${r.style ?? ''}`.toLowerCase().includes(q)) : list;
  }, [query]);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingBottom: 56 }} keyboardShouldPersistTaps="handled">
      <ScreenSub text="46 voices, free forever. Tap a face and listen — your choice is remembered everywhere." />
      <View style={[s.search, { backgroundColor: colors.surface2 }]}>
        <Icon name="magnifyingglass" size={17} color={colors.muted} weight="semibold" />
        <TextInput value={query} onChangeText={setQuery} placeholder="Search reciters…"
          placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false}
          accessibilityLabel="Search reciters" style={[s.searchInput, { color: colors.text }]} />
      </View>
      <Group style={{ marginTop: space.lg }}>
        {shown.map((r, i) => {
          const active = r.id === settings.reciter;
          return (
            <PressScale key={r.id} haptic="selection" selected={active} role="radio"
              accessibilityLabel={`Listen with ${r.label}${r.style ? `, ${r.style}` : ''}${active ? ', selected' : ''}`}
              onPress={() => { update({ reciter: r.id }); router.push(`/now-playing?surah=${lastRead?.surah ?? 1}&ayah=${lastRead?.ayah ?? 1}`); }}
              style={s.rowWrap}>
              <View style={[s.row, i < shown.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator }]}>
                <ReciterAvatar label={r.label} arabic={r.arabic} photo={r.photo} size={52} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text maxFontSizeMultiplier={1.5} numberOfLines={1} style={[s.name, { color: colors.text }]}>{r.label}</Text>
                  <Text maxFontSizeMultiplier={1.5} numberOfLines={1} style={[s.sub, { color: colors.muted }]}>
                    {r.style ?? 'Murattal'} · {r.arabic}
                  </Text>
                </View>
                {active
                  ? <Icon name="checkmark.circle.fill" size={24} color={colors.primary} />
                  : <View style={[s.play, { backgroundColor: colors.primarySoft }]}>
                      <Icon name="play.fill" size={14} color={colors.primary} weight="bold" solid />
                    </View>}
              </View>
            </PressScale>
          );
        })}
        {shown.length === 0 && (
          <Text style={[s.empty, { color: colors.muted }]}>No reciter matches “{query}”.</Text>
        )}
      </Group>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 9, marginHorizontal: space.gutter, marginTop: space.md, borderRadius: radius.pill, paddingHorizontal: 16, minHeight: 48 },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 12 },
  rowWrap: { paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, minHeight: 76 },
  name: { fontSize: 17, fontWeight: '600', letterSpacing: -0.2 },
  sub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  play: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  empty: { fontSize: 15, padding: 20, textAlign: 'center' },
});
