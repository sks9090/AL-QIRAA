import React, { useEffect, useMemo, useState } from 'react';
import { Text } from '../src/TText';
import {
  ScrollView, Share, StyleSheet, View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors, useSettings } from '../src/store';
import { fetchSurah } from '../src/api';
import { BUNDLED_SURAHS } from '../src/surahMeta';
import { BISMILLAH, radius, space } from '../src/theme';
import {
  arabicText, Chip, GroupFootnote, PatternWatermark, PrimaryButton,
  ScreenSub, SectionHeader, haptic,
} from '../src/ui';

/**
 * Share an ayah as a beautiful card. The card is previewed here in
 * three house styles; sharing sends the ayah, its translation and
 * reference as formatted text through the system share sheet —
 * honest about what leaves the phone, and readable in every app
 * it lands in (a pasted image of Arabic text is not).
 */
const STYLES = [
  {
    id: 'emerald', label: 'Emerald',
    gradient: ['#0A5C3F', '#052E20'] as const,
    text: '#FFFFFF', muted: 'rgba(255,255,255,0.82)', gold: '#E3C878',
  },
  {
    id: 'midnight', label: 'Midnight',
    gradient: ['#16283F', '#0A1420'] as const,
    text: '#F4F1E8', muted: 'rgba(244,241,232,0.78)', gold: '#D3AC55',
  },
  {
    id: 'ivory', label: 'Ivory',
    gradient: ['#FBF7EC', '#F1E8D2'] as const,
    text: '#1C1A17', muted: 'rgba(28,26,23,0.72)', gold: '#9A7B2D',
  },
] as const;

type StyleId = typeof STYLES[number]['id'];

export default function ShareCard() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  // Only surah/ayah are read from the route. Any name/arabic/
  // translation params are ignored: a crafted deep link must never
  // render or re-share arbitrary text as an authentic verse. The
  // canonical text is resolved here from the app's own data
  // (downloaded surah first, then the cached canonical source).
  const params = useLocalSearchParams<{ surah?: string; ayah?: string }>();
  const { settings } = useSettings();
  const [styleId, setStyleId] = useState<StyleId>('emerald');
  const card = STYLES.find(s => s.id === styleId) ?? STYLES[0];

  const surahParam = typeof params.surah === 'string' && params.surah.length <= 3 ? params.surah : '';
  const ayahParam = typeof params.ayah === 'string' && params.ayah.length <= 3 ? params.ayah : '';
  const surah = /^\d+$/.test(surahParam) ? Number(surahParam) : 0;
  const ayah = /^\d+$/.test(ayahParam) ? Number(ayahParam) : 0;
  const meta = BUNDLED_SURAHS.find(m => m.number === surah);
  const valid = !!meta && ayah >= 1 && ayah <= meta.numberOfAyahs;
  const name = valid ? meta.englishName : '';

  const [verse, setVerse] = useState<{ arabic: string; translation: string } | null>(null);
  useEffect(() => {
    setVerse(null);
    if (!valid) return;
    let live = true;
    fetchSurah(surah, settings.translation).then(({ ayahs }) => {
      const found = ayahs[ayah - 1];
      if (!live || !found || found.numberInSurah !== ayah) return;
      const arabic = found.arabic.startsWith(BISMILLAH) && surah !== 1
        ? found.arabic.slice(BISMILLAH.length).trim()
        : found.arabic;
      // Defense in depth if a canonical source is ever compromised:
      // cap lengths and strip bidi-override/control characters so the
      // shared text cannot spoof its own reference line.
      const clean = (t: string) => t.slice(0, 4000)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, '');
      setVerse({ arabic: clean(arabic), translation: clean(found.translation ?? '') });
    }).catch(() => { /* card stays unshareable until canonical text loads */ });
    return () => { live = false; };
  }, [valid, surah, ayah, settings.translation]);

  const arabic = verse?.arabic ?? '';
  const translation = verse?.translation ?? '';
  const reference = valid
    ? `Quran ${surah}:${ayah}${name ? ` · ${name}` : ''}`
    : 'Quran';

  const message = useMemo(() => [
    arabic,
    translation ? `“${translation}”` : '',
    `— ${reference}`,
    'via ALQIRAA — free Quran for the ummah, no ads, no paywall',
  ].filter(Boolean).join('\n\n'), [arabic, translation, reference]);

  const share = () => {
    if (!valid || !verse) return;
    haptic('success');
    Share.share({ message, title: reference }).catch(() => {});
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: space.lg, paddingBottom: insets.bottom + 148 }}>
      <ScreenSub text="A card worth passing on — pick a style, then share it anywhere." />

      <View style={[s.cardOuter, { shadowColor: colors.shadow }]}>
        <LinearGradient colors={[...card.gradient]} start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }}
          style={s.card}>
          <PatternWatermark color={card.gold} opacity={0.05} size={76} />
          <Text accessibilityLanguage="ar" style={[arabicText(20), s.bismillah, { color: card.gold }]}>
            {BISMILLAH}
          </Text>
          {!!arabic && (
            <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.3}
              style={[arabicText(30), s.arabic, { color: card.text }]}>
              {arabic}
            </Text>
          )}
          {!!translation && (
            <Text maxFontSizeMultiplier={1.5} style={[s.translation, { color: card.muted }]}>
              “{translation}”
            </Text>
          )}
          <View style={[s.rule, { backgroundColor: card.gold }]} />
          <Text maxFontSizeMultiplier={1.4} style={[s.reference, { color: card.gold }]}>
            {reference}
          </Text>
          <Text maxFontSizeMultiplier={1.4} style={[s.brand, { color: card.muted }]}>
            ALQIRAA · free for the ummah
          </Text>
        </LinearGradient>
      </View>

      <SectionHeader title="Style" />
      <View style={s.chipRow}>
        {STYLES.map(sx => (
          <Chip key={sx.id} label={sx.label} active={styleId === sx.id}
            onPress={() => setStyleId(sx.id)} />
        ))}
      </View>

      <View style={{ marginHorizontal: space.gutter, marginTop: space.xxl }}>
        <PrimaryButton icon="square.and.arrow.up" label="Share this ayah" onPress={share} disabled={!valid || !verse} loading={valid && !verse} />
      </View>
      <View style={{ marginTop: space.xxl }}>
        <GroupFootnote>
          Sharing sends the ayah, translation and reference as text, so it stays
          readable and copyable wherever it lands — WhatsApp, messages, anywhere.
        </GroupFootnote>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  cardOuter: {
    marginHorizontal: space.gutter, marginTop: space.lg, borderRadius: radius.xl,
    shadowOffset: { width: 0, height: 10 }, shadowRadius: 24, shadowOpacity: 0.22,
    elevation: 4,
  },
  card: {
    borderRadius: radius.xl, overflow: 'hidden',
    paddingHorizontal: 28, paddingVertical: 34, alignItems: 'center', gap: 18,
  },
  bismillah: { textAlign: 'center' },
  arabic: { textAlign: 'center' },
  translation: { fontSize: 16, lineHeight: 24, textAlign: 'center', fontStyle: 'italic' },
  rule: { width: 44, height: 2, borderRadius: 1, opacity: 0.85 },
  reference: { fontSize: 14, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  brand: { fontSize: 12, fontWeight: '600', letterSpacing: 1.2, textTransform: 'uppercase' },
  chipRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: space.sm,
    paddingHorizontal: space.gutter,
  },
});
