import React from 'react';
import { Text } from '../../src/TText';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../../src/store';
import {
  createPlaylist, playlistAyahCount, playlistDisplayTitle, visiblePlaylists,
} from '../../src/playlists';
import { PlaylistCover } from '../../src/PlaylistCover';
import {
  EmptyState, Icon, IconTile, PressScale, RiseIn,
} from '../../src/ui';
import { radius, space, type } from '../../src/theme';
import Reanimated, { LinearTransition, ReduceMotion } from 'react-native-reanimated';

const cardLayout = LinearTransition.springify()
  .damping(26).stiffness(320).mass(0.9).reduceMotion(ReduceMotion.System);

/** Your playlists — fully yours to create and adjust, Apple Music
 *  style. Only playlists the user creates — nothing premade. */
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
      contentContainerStyle={{ paddingBottom: insets.bottom + 148 }}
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
          {mine.map((p, i) => (
            <Reanimated.View key={p.id} layout={cardLayout} style={s.cardWrap}>
            <RiseIn delay={Math.min(i, 8) * 50}>
            <PressScale onPress={() => router.push(`/playlists/${p.id}`)}
              accessibilityLabel={`${playlistDisplayTitle(p)}, ${p.items.length} surahs`}
              style={s.card}>
              <PlaylistCover playlist={p} height={150} radius={radius.card} />
              <Text maxFontSizeMultiplier={1.35} numberOfLines={1}
                style={[s.cardTitle, { color: colors.text }]}>{playlistDisplayTitle(p)}</Text>
              <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
                style={[s.cardMeta, { color: colors.muted }]}>
                {p.items.length} {p.items.length === 1 ? 'surah' : 'surahs'} ·{' '}
                {playlistAyahCount(p).toLocaleString()} ayahs
              </Text>
            </PressScale>
            </RiseIn>
            </Reanimated.View>
          ))}
          <Reanimated.View layout={cardLayout} style={s.cardWrap}>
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
          </Reanimated.View>
        </View>
      )}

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
  card: { width: '100%' },
  cardWrap: { width: '47%', flexGrow: 1, maxWidth: '49%' },
  cardTitle: { fontSize: 16, fontWeight: '700', marginTop: space.sm },
  cardMeta: { ...type.footnote, marginTop: 2, fontVariant: ['tabular-nums'] },
  newCover: {
    height: 150, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center', justifyContent: 'center',
  },
});
