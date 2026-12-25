import React, { useEffect } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { markWhatsNewSeen, WHATS_NEW } from '../src/firstrun';
import { useStore } from '../src/store';
import { arabicText, FadeIn, Group, Icon, PrimaryButton } from '../src/ui';
import { BISMILLAH, radius, space, type as typeScale } from '../src/theme';

/**
 * Release-notes screen. Shown once after an update (coordinator pushes
 * it when shouldShowWhatsNew() is true) and reachable anytime from
 * More. Marks the current version as seen as soon as it is viewed.
 */
export default function WhatsNew() {
  const { colors } = useStore();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  useEffect(() => { markWhatsNewSeen(); }, []);

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: space.sm, paddingBottom: insets.bottom + 40 }}>

      <FadeIn>
        <View style={{ paddingHorizontal: space.xl, marginTop: space.md, alignItems: 'center' }}>
          <Text accessibilityLanguage="ar" style={[arabicText(24), s.bismillah, { color: colors.gold }]}>{BISMILLAH}</Text>
          <Image source={require('../assets/logo.png')} style={s.logo} accessible={false} />
          <Text accessibilityRole="header" style={[s.title, { color: colors.text }]}>{WHATS_NEW.title}</Text>
          <Text style={[s.version, { color: colors.goldLight }]}>Version {WHATS_NEW.version}</Text>
          <Text style={[s.intro, { color: colors.muted }]}>{WHATS_NEW.intro}</Text>
        </View>
      </FadeIn>

      <FadeIn delay={90}>
        <Group style={{ marginTop: space.xxl }}>
          {WHATS_NEW.items.map((item, i) => (
            <View key={item.title} accessible accessibilityLabel={`${item.title}. ${item.body}`} style={[
              s.item,
              i < WHATS_NEW.items.length - 1 && {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: colors.separator,
              },
            ]}>
              <View style={[s.itemIcon, { backgroundColor: colors.primarySoft }]}>
                <Icon name={item.icon} size={18} color={colors.primary} weight="medium" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.itemTitle, { color: colors.text }]}>{item.title}</Text>
                <Text style={[s.itemBody, { color: colors.muted }]}>{item.body}</Text>
              </View>
            </View>
          ))}
        </Group>
      </FadeIn>

      <FadeIn delay={180}>
        <View style={{ marginHorizontal: space.xl, marginTop: space.xxl }}>
          <PrimaryButton label="Continue" icon="checkmark" onPress={close} />
        </View>
        <Text style={[s.note, { color: colors.muted }]}>
          ALQIRAA is free forever — no ads, no paywall. Provided by Zakaria for the Muslim community.
        </Text>
      </FadeIn>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  bismillah: { textAlign: 'center' },
  logo: { width: 80, height: 80, borderRadius: radius.xl, alignSelf: 'center', marginVertical: 12 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5, textAlign: 'center', marginTop: space.md },
  version: {
    fontSize: 13, fontWeight: '600', letterSpacing: 0.2, textAlign: 'center',
    marginTop: 4,
  },
  intro: { ...typeScale.subhead, lineHeight: 22, textAlign: 'center', marginTop: space.md, paddingHorizontal: space.sm },
  item: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 14, minHeight: 64 },
  itemIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  itemTitle: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  itemBody: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  note: { ...typeScale.footnote, textAlign: 'center', paddingHorizontal: space.xxxl, marginTop: space.lg },
});
