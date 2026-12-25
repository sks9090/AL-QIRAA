import React from 'react';
import { NativeTabs } from 'expo-router/native-tabs';
import { useTheme, useSettings } from '../../src/store';
import { t } from '../../src/i18n';

/**
 * The five tab screens (iOS shows five; a sixth hides in overflow). Everything else (profile, auth, surah reader,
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
 *
 * Normal, familiar tab bar: all five tabs stay visible at all
 * times. `minimizeBehavior="never"` is deliberate — the iOS 26
 * minimise-on-scroll behaviour hid every tab except the current
 * one, which many users would not understand. Do not re-enable it.
 *  - Earlier iOS: translucent chrome-material blur over a
 *    see-through ground, so content glides under glass instead of
 *    hitting an opaque slab.
 *  - Android: Material navigation bar with the pill active
 *    indicator in a stronger primary tint.
 * Icons are the filled, chunky glyph in BOTH states — selection is
 * carried by tint + label weight, not by swapping outline→filled,
 * which made unselected tabs look spindly next to the tiles.
 */
export default function TabsLayout() {
  const { colors, resolvedTheme } = useTheme();
  const { settings } = useSettings();
  const lang = settings.uiLanguage;
  const dark = resolvedTheme === 'dark';
  return (
    <NativeTabs
      // Translucent ground + blur = glass bar pre-iOS 26; on iOS 26
      // the system pill ignores both and draws its own glass.
      backgroundColor={dark ? 'rgba(23,31,26,0.72)' : 'rgba(255,255,255,0.72)'}
      blurEffect={dark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
      shadowColor="transparent"
      minimizeBehavior="never"
      // Android: the keyboard overlays the tab bar instead of lifting
      // it, so the Ask composer (adjustResize) sits right above the
      // keyboard while typing and right above the tabs when closed.
      tabBarRespectsIMEInsets={false}
      tintColor={colors.primary}
      iconColor={{ default: colors.muted, selected: colors.primary }}
      labelStyle={{
        default: { color: colors.muted, fontSize: 11, fontWeight: '600' },
        selected: { color: colors.primary, fontSize: 11, fontWeight: '700' },
      }}
      indicatorColor={colors.primarySoft}
      rippleColor={colors.primarySoft}
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf="house.fill" md="home" />
        <NativeTabs.Trigger.Label>{t(lang,'home')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="quran">
        <NativeTabs.Trigger.Icon sf="book.fill" md="menu_book" />
        <NativeTabs.Trigger.Label>{t(lang,'quran')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="ask">
        <NativeTabs.Trigger.Icon sf="text.bubble.fill" md="chat_bubble" />
        <NativeTabs.Trigger.Label>{t(lang,'ask')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="prayer">
        <NativeTabs.Trigger.Icon sf="clock.fill" md="schedule" />
        <NativeTabs.Trigger.Label>{t(lang,'prayer')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more">
        <NativeTabs.Trigger.Icon sf="ellipsis.circle.fill" md="more_horiz" />
        <NativeTabs.Trigger.Label>{t(lang,'more')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
