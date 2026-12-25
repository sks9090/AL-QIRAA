import React from 'react';
import { Text } from '../../src/TText';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../../src/store';
import {
  createPlaylist, playlistAyahCount, visiblePlaylists,
} from '../../src/playlists';
import { PlaylistCover } from '../../src/PlaylistCover';
import { MIXES } from '../../src/mixes';
import {
  EmptyState, Group, Icon, IconTile, PressScale, Row, SectionHeader,
} from '../../src/ui';
import { radius, space, type } from '../../src/theme';

/** Your playlists — fully yours to create and adjust, Apple Music
 *  style. Curated mixes below are only starting points. */
export default function Playlists() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, playlists, savePlaylist } = useStore();
  const mine = visiblePlaylists(playlists);

  const create = () => {
    const p = createPlaylist();
    savePlaylist(p);
    router.push(`/playlists/${p.id}?edit=1`);
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingBottom: insets.bottom + space.xxxl }}
      showsVerticalScrollIndicator={false}>
      <Stack.Screen options={{
        headerRight: () => (
          <Pressable onPress={create} hitSlop={10} accessibilityRole="button"
            accessibilityLabel="New playlist"
            style={({ pressed }) => [s.headerBtn,
              pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
            <Icon name="plus" size={20} color={colors.primary} weight="bold" solid />
          </Pressable>
        ),
      }} />
      <Text maxFontSizeMultiplier={1.5} style={[s.intro, { color: colors.muted }]}>
        Your playlists, your way — title, picture, reciter and surahs
        are all yours to adjust.
      </Text>

      {mine.length === 0 ? (
        <EmptyState icon="music.note.list" title="No playlists yet"
          message="Create your first playlist and add the surahs you love, in your order, with your picture."
          actionLabel="New Playlist" onAction={create} />
      ) : (
        <View style={s.grid}>
          {mine.map(p => (
            <PressScale key={p.id} onPress={() => router.push(`/playlists/${p.id}`)}
              accessibilityLabel={`${p.title}, ${p.items.length} surahs`}
              style={s.card}>
              <PlaylistCover playlist={p} height={150} radius={radius.card} />
              <Text maxFontSizeMultiplier={1.35} numberOfLines={1}
                style={[s.cardTitle, { color: colors.text }]}>{p.title}</Text>
              <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
                style={[s.cardMeta, { color: colors.muted }]}>
                {p.items.length} {p.items.length === 1 ? 'surah' : 'surahs'} ·{' '}
                {playlistAyahCount(p).toLocaleString()} ayahs
              </Text>
            </PressScale>
          ))}
          <PressScale onPress={create} accessibilityLabel="New playlist" style={s.card}>
            <View style={[s.newCover, {
              backgroundColor: colors.primarySoft, borderColor: colors.border,
            }]}>
              <IconTile icon="plus" size={52} />
            </View>
            <Text maxFontSizeMultiplier={1.35} style={[s.cardTitle, { color: colors.primary }]}>
              New Playlist
            </Text>
            <Text maxFontSizeMultiplier={1.4} style={[s.cardMeta, { color: colors.muted }]}>
              Start from scratch
            </Text>
          </PressScale>
        </View>
      )}

      <SectionHeader title="Made For You" />
      <Group footnote="Curated starting points. Open one and make it yours — your copy is fully editable.">
        {MIXES.map((mix, i) => (
          <Row key={mix.id} icon={mix.icon} title={mix.title} subtitle={mix.tagline}
            last={i === MIXES.length - 1}
            onPress={() => router.push(`/mixes/${mix.id}`)} />
        ))}
      </Group>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  headerBtn: {
    width: 38, height: 38, borderRadius: 19,
    alignItems: 'center', justifyContent: 'center',
  },
  intro: {
    ...type.callout, lineHeight: 24,
    paddingHorizontal: space.gutter, marginTop: space.lg,
  },
  grid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: space.lg,
    paddingHorizontal: space.gutter, marginTop: space.xl,
  },
  card: { width: '47%', flexGrow: 1, maxWidth: '49%' },
  cardTitle: { fontSize: 16, fontWeight: '700', marginTop: space.sm },
  cardMeta: { ...type.footnote, marginTop: 2, fontVariant: ['tabular-nums'] },
  newCover: {
    height: 150, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center', justifyContent: 'center',
  },
});
