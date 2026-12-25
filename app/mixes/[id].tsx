import React from 'react';
import { Text } from '../../src/TText';
import {
  Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { itemFrom, itemMeta, mixAyahCount, mixById } from '../../src/mixes';
import { RECITERS, findReciter } from '../../src/reciters';
import { useColors, useSettings, useStore } from '../../src/store';
import { playlistFromMix } from '../../src/playlists';
import {
  arabicText, EmptyState, Icon, Medallion, PressScale, SecondaryButton,
  SectionHeader,
} from '../../src/ui';
import { radius, space, type } from '../../src/theme';
import { MosqueArtwork } from '../../src/MosqueArtwork';

/**
 * One Made For You mix: drawn hero artwork, what it is for, and its
 * queue. Play starts the full-screen player at the top; tapping any
 * surah starts the same queue from there. Free, like everything in
 * ALQIRAA — the reciter is simply the one last selected.
 */
export default function MixDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { settings } = useSettings();
  const { savePlaylist } = useStore();
  const mix = mixById(id);
  const reciter = findReciter(settings.reciter) ?? RECITERS[0];

  if (!mix) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: space.xxl }}>
        <Stack.Screen options={{ title: 'Mix' }} />
        <EmptyState icon="moon.stars.fill" title="Mix not found"
          message="This mix could not be found. Head back and choose another."
          actionLabel="Go Back"
          onAction={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
    );
  }

  const playFrom = (index: number) =>
    router.push(`/now-playing?mix=${mix.id}&start=${index}`);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingBottom: insets.bottom + space.xxxl }}
      showsVerticalScrollIndicator={false}>
      <Stack.Screen options={{ title: mix.title }} />

      <View style={s.heroWrap}>
        <MosqueArtwork palette={mix.palette} seed={mix.id} height={260} />
        <LinearGradient
          colors={['transparent', 'rgba(2,18,11,0.72)']}
          style={s.heroScrim} pointerEvents="none" />
        <View style={s.heroText} pointerEvents="none">
          <View style={s.heroEyebrowRow}>
            <Icon name={mix.icon} size={14} color={mix.palette[2]} weight="semibold" solid />
            <Text maxFontSizeMultiplier={1.3} style={[s.heroEyebrow, { color: mix.palette[2] }]}>
              Made For You
            </Text>
          </View>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={s.heroTitle}>
            {mix.title}
          </Text>
          <Text maxFontSizeMultiplier={1.4} style={s.heroTagline}>{mix.tagline}</Text>
        </View>
        <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
          style={[arabicText(34), s.heroArabic]}>{mix.arabic}</Text>
      </View>

      <Text maxFontSizeMultiplier={1.5} style={[s.description, { color: colors.text }]}>
        {mix.description}
      </Text>
      <Text maxFontSizeMultiplier={1.5} style={[s.meta, { color: colors.muted }]}>
        {mix.items.length} {mix.items.length === 1 ? 'surah' : 'surahs'} ·{' '}
        {mixAyahCount(mix).toLocaleString()} ayahs · {reciter.label}
      </Text>

      <View style={s.playRow}>
        <PressScale onPress={() => playFrom(0)}
          accessibilityLabel={`Play ${mix.title} mix with ${reciter.label}`}
          style={[s.playBtn, { backgroundColor: colors.primary, shadowColor: colors.primary }]}>
          <Icon name="play.fill" size={19} color={colors.onPrimary} weight="bold" solid />
          <Text maxFontSizeMultiplier={1.3} style={[s.playBtnText, { color: colors.onPrimary }]}>
            Play Mix
          </Text>
        </PressScale>
        <View style={[s.freePill, { backgroundColor: colors.primarySoft }]}>
          <Icon name="checkmark.seal.fill" size={14} color={colors.primary} weight="semibold" />
          <Text maxFontSizeMultiplier={1.3} style={[s.freePillText, { color: colors.primary }]}>
            Always free
          </Text>
        </View>
      </View>

      <View style={{ paddingHorizontal: space.gutter, marginTop: space.lg }}>
        <SecondaryButton label="Make It Yours — Edit Your Copy" icon="square.and.pencil"
          onPress={() => {
            const copy = playlistFromMix(mix);
            savePlaylist(copy);
            router.push(`/playlists/${copy.id}?edit=1`);
          }} />
      </View>

      <SectionHeader title="In this mix" />
      <View style={[s.queueCard, {
        backgroundColor: colors.surface, borderColor: colors.border,
        shadowColor: colors.shadow,
      }]}>
        {mix.items.map((item, i) => (
          <Pressable key={`${item.surah}-${itemFrom(item)}-${i}`}
            onPress={() => playFrom(i)}
            accessibilityRole="button"
            accessibilityLabel={`Play ${mix.title} from ${item.name}, ${itemMeta(item)}`}
            style={({ pressed }) => [
              s.row,
              i < mix.items.length - 1 && {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: colors.separator,
              },
              pressed && { backgroundColor: colors.pressed },
            ]}>
            <Medallion n={item.surah} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text maxFontSizeMultiplier={1.45} numberOfLines={1}
                style={[s.rowName, { color: colors.text }]}>{item.name}</Text>
              <Text maxFontSizeMultiplier={1.45} numberOfLines={2}
                style={[s.rowMeta, { color: colors.muted }]}>
                {itemMeta(item)}{item.note ? ` · ${item.note}` : ''}
              </Text>
            </View>
            <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
              style={[arabicText(21), { color: colors.text }]}>{item.arabic}</Text>
            <View style={[s.rowPlay, { backgroundColor: colors.primarySoft }]}>
              <Icon name="play.fill" size={13} color={colors.primary} weight="bold" solid />
            </View>
          </Pressable>
        ))}
      </View>
      <Text maxFontSizeMultiplier={1.5} style={[s.footnote, { color: colors.muted }]}>
        Plays in your last selected reciter’s voice. Make it yours to
        change the title, picture, reciter and surahs freely.
      </Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  heroWrap: {
    marginHorizontal: space.gutter, marginTop: space.md,
    borderRadius: radius.xl, overflow: 'hidden',
  },
  heroScrim: {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: 150,
  },
  heroText: { position: 'absolute', left: space.xl, right: space.xl, bottom: space.xl },
  heroEyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  heroEyebrow: {
    ...type.caption, textTransform: 'uppercase', letterSpacing: 1.2, fontWeight: '700',
  },
  heroTitle: {
    fontSize: 36, lineHeight: 42, fontWeight: '700', letterSpacing: -0.6,
    color: '#FFFFFF', marginTop: space.xs,
  },
  heroTagline: { ...type.callout, lineHeight: 23, color: 'rgba(255,255,255,0.85)', marginTop: space.xs },
  heroArabic: {
    position: 'absolute', top: space.lg, right: space.xl,
    color: 'rgba(255,255,255,0.9)',
  },
  description: {
    ...type.callout, lineHeight: 25,
    paddingHorizontal: space.gutter, marginTop: space.xl,
  },
  meta: { ...type.subhead, paddingHorizontal: space.gutter, marginTop: space.sm },
  playRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.gutter, marginTop: space.xl,
  },
  playBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
    flex: 1, borderRadius: radius.pill, paddingHorizontal: space.xxl, minHeight: 56,
    shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  playBtnText: { fontSize: 16, fontWeight: '700' },
  freePill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderRadius: radius.pill, paddingHorizontal: space.md, minHeight: 40,
  },
  freePillText: { fontSize: 13, fontWeight: '600' },
  queueCard: {
    marginHorizontal: space.gutter, borderRadius: radius.card, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 68,
  },
  rowName: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  rowMeta: { ...type.footnote, lineHeight: 19, marginTop: 2 },
  rowPlay: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center',
  },
  footnote: {
    ...type.footnote, lineHeight: 20,
    paddingHorizontal: space.gutter, marginTop: space.lg,
  },
});
