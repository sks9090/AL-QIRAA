import React from 'react';
import { NativeTabs } from 'expo-router/native-tabs';
import { useStore } from '../../src/store';

/**
 * The six tab screens. Everything else (profile, auth, surah reader,
 * downloads, ...) lives OUTSIDE this group, as a pushed screen on the
 * root Stack in app/_layout.tsx.
 *
 * That split is load-bearing, not cosmetic: in expo-router a route
 * inside a tab navigator that has no visible <NativeTabs.Trigger> is
 * unreachable — focusing it makes the navigator replace it with the
 * initial tab (see useVisibleTabsWithRedirect in expo-router). When
 * the tabs were the root layout, every non-tab route was a sibling of
 * the tabs, so tapping Profile (or a surah, or Downloads...) silently
 * teleported back to Home. scripts/check-routes.mjs guards this.
 */
export default function TabsLayout() {
  const { colors } = useStore();
  return (
    <NativeTabs
      backgroundColor={colors.surface}
      tintColor={colors.primary}
      iconColor={{ default: colors.muted, selected: colors.primary }}
      labelStyle={{
        default: { color: colors.muted, fontSize: 11, fontWeight: '600' },
        selected: { color: colors.primary, fontSize: 11, fontWeight: '600' },
      }}
      indicatorColor={colors.primarySoft}
      rippleColor={colors.primarySoft}
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="quran">
        <NativeTabs.Trigger.Icon sf={{ default: 'book', selected: 'book.fill' }} md="menu_book" />
        <NativeTabs.Trigger.Label>Quran</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="ask">
        <NativeTabs.Trigger.Icon sf={{ default: 'text.bubble', selected: 'text.bubble.fill' }} md="chat_bubble" />
        <NativeTabs.Trigger.Label>Ask</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="prayer">
        <NativeTabs.Trigger.Icon sf={{ default: 'clock', selected: 'clock.fill' }} md="schedule" />
        <NativeTabs.Trigger.Label>Prayer</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="adhkar">
        <NativeTabs.Trigger.Icon sf={{ default: 'hands.sparkles', selected: 'hands.sparkles.fill' }} md="volunteer_activism" />
        <NativeTabs.Trigger.Label>Adhkar</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more">
        <NativeTabs.Trigger.Icon sf="ellipsis.circle" md="more_horiz" />
        <NativeTabs.Trigger.Label>More</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
