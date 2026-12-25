import React from 'react';
import { Text } from '../src/TText';
import {
  Platform, ScrollView, StyleSheet, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IS_REAL_BUILD } from '../src/playback';
import { useColors } from '../src/store';
import { radius, space } from '../src/theme';
import {
  Group, Header, HeroGradient, Icon, Row, SectionHeader,
} from '../src/ui';

/**
 * Prayer on your Home Screen, Lock Screen and wrist — honestly.
 * The widget, Live Activity and watch-ready timeline are built
 * and sync on every prayer reschedule, but they can only appear
 * in the installed store/development build: Expo Go cannot host
 * another app's widgets. This screen says exactly that, shows
 * what each surface will display, and never pretends a button
 * here can add a widget the OS owns.
 */
export default function Widgets() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const ios = Platform.OS === 'ios';

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + space.xxxl }}>
      <Header title="Widgets & watch"
        sub="Next prayer, always in sight" />

      <HeroGradient style={s.hero}>
        <View style={{ gap: 12 }}>
          <View style={s.heroTop}>
            <View style={s.heroTile}>
              <Icon name="app.badge" size={26} color="#FFFFFF" weight="bold" solid />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text maxFontSizeMultiplier={1.4} style={s.heroTitle}>
                {IS_REAL_BUILD ? 'Ready on this phone' : 'Ready for the store version'}
              </Text>
              <Text maxFontSizeMultiplier={1.6} style={s.heroSub}>
                {IS_REAL_BUILD
                  ? 'Your prayer times already sync to the widget timeline — add it from your Home Screen.'
                  : 'Built and syncing already. Widgets appear in the installed app; Expo Go cannot host them, so there is nothing to switch on here yet.'}
              </Text>
            </View>
          </View>
        </View>
      </HeroGradient>

      <SectionHeader title="What you will see" />
      <Group footnote="Times follow your saved place and calculation method, and refresh whenever they change — travel included.">
        <Row icon="house.fill" title="Home Screen widget"
          subtitle="Next prayer, its time and a live countdown" />
        {ios ? (
          <>
            <Row icon="lock.shield.fill" title="Lock Screen widget"
              subtitle="Circular, rectangular and inline — prayer at a glance" />
            <Row icon="bell.badge.fill" title="Live Activity"
              subtitle="Countdown on the Lock Screen and Dynamic Island as prayer nears" />
            <Row icon="clock.fill" title="Apple Watch" last
              subtitle="The same next-prayer timeline, ready for the watch face complication in the store build" />
          </>
        ) : (
          <Row icon="clock.fill" title="Watch & glance" last
            subtitle="Next-prayer timeline ready for Wear OS tiles in the store build" />
        )}
      </Group>

      <SectionHeader title="Add it" />
      <Group footnote={IS_REAL_BUILD
        ? 'Widgets are added by the phone itself — ALQIRAA keeps the times behind them fresh.'
        : 'When the store version is installed, these steps put ALQIRAA on your Home Screen in under a minute.'}>
        {ios ? (
          <>
            <Row icon="plus" title="1 · Long-press your Home Screen"
              subtitle="Until the apps jiggle, then tap the + in the corner" />
            <Row icon="magnifyingglass" title="2 · Search ALQIRAA"
              subtitle="Choose the small or medium next-prayer widget" />
            <Row icon="checkmark.circle.fill" title="3 · Add widget" last
              subtitle="For the Lock Screen: long-press it, Customise, then add ALQIRAA" />
          </>
        ) : (
          <>
            <Row icon="plus" title="1 · Long-press your Home Screen"
              subtitle="Tap Widgets" />
            <Row icon="magnifyingglass" title="2 · Find ALQIRAA"
              subtitle="Choose the next-prayer widget" />
            <Row icon="checkmark.circle.fill" title="3 · Place it" last
              subtitle="It refreshes on every app open and whenever times change" />
          </>
        )}
      </Group>

      <SectionHeader title="Make it yours" />
      <Group>
        <Row icon="location.fill" title="Place & calculation method"
          subtitle="The times every surface shows"
          onPress={() => router.push('/prayer')} />
        <Row icon="speaker.wave.2.fill" title="Adhan voice"
          subtitle="What sounds when the countdown reaches zero"
          onPress={() => router.push('/adhan')} />
        <Row icon="bell.badge.fill" title="My reminders" last
          subtitle="Your own reminders, by clock or by prayer"
          onPress={() => router.push('/reminders')} />
      </Group>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  hero: { marginHorizontal: space.gutter, borderRadius: radius.xl },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  heroTile: {
    width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  heroTitle: { fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -0.3, color: '#FFFFFF' },
  heroSub: { fontSize: 14, lineHeight: 19, marginTop: 2, color: 'rgba(255,255,255,0.85)' },
});
