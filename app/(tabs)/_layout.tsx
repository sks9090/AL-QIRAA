import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { I18nManager, Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../src/TText';
import { Tabs } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, haptic, useReduceMotion } from '../../src/ui';
import Reanimated, {
  Easing, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { ANDROID_TAB_BAR_HEIGHT, androidBottomReserve } from '../../src/theme';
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
 *  - Android (v46): custom floating iPhone-style glass pill below;
 *    Material navigation bar removed, iOS native tabs unchanged.
 * Icons are the filled, chunky glyph in BOTH states — selection is
 * carried by tint + label weight, not by swapping outline→filled,
 * which made unselected tabs look spindly next to the tiles.
 */

// v53: per-tab optical sizes — the glyphs' ink bounds differ, so a
// uniform 23 made clock/ellipsis discs look oversized next to the
// house/book. Sizes tuned so visible ink lands at ~17 units each.
const ANDROID_TABS = [
  { name: 'index', icon: 'house.fill', label: 'home', size: 23 },
  { name: 'quran', icon: 'book.fill', label: 'quran', size: 23 },
  { name: 'ask', icon: 'text.bubble.fill', label: 'ask', size: 23 },
  { name: 'prayer', icon: 'clock.fill', label: 'prayer', size: 23 },
  { name: 'more', icon: 'ellipsis.circle.fill', label: 'more', size: 23 },
] as const;

type TabButtonProps = {
  icon: typeof ANDROID_TABS[number]['icon'];
  label: string;
  selected: boolean;
  primary: string;
  muted: string;
  index: number;
  routeKey: string | undefined;
  size: number;
  onPressIn: (index: number, selected: boolean) => void;
  onPress: (index: number, selected: boolean, routeKey: string | undefined) => void;
  onPressOut: (index: number) => void;
};

/** v53: memoised on primitive props + stable parent handlers, so a
 * tab switch re-renders only the previously/next selected buttons
 * instead of remapping all five (fresh closures, inline styles,
 * routes.find and t() per button on every navigation render). */
const TabButton = memo(function TabButton({
  icon, label, selected, primary, muted, index, routeKey, size,
  onPressIn, onPress, onPressOut,
}: TabButtonProps) {
  const color = selected ? primary : muted;
  return (
    <Pressable accessibilityRole="tab" accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPressIn={() => onPressIn(index, selected)}
      onPress={() => onPress(index, selected, routeKey)}
      onPressOut={() => onPressOut(index)}
      style={styles.androidTab}>
      <View style={styles.androidCapsule}>
        <Icon name={icon} size={size} color={color} weight="bold" solid />
      </View>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.25}
        style={[styles.androidLabel, { color, fontWeight: '600' }]}>
        {label}
      </Text>
    </Pressable>
  );
});

/** v46: Android-only custom tab bar modelled on iPhone: floating
 * glass pill, filled glyphs, tiny semibold labels, selected capsule.
 * No Material bar, no pill indicator, no ripple. iOS unchanged. */
function AndroidTabBar({ state, emitter, navigateToTab }: any) {
  const { colors, resolvedTheme } = useTheme();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();
  const dark = resolvedTheme === 'dark';
  const reduced = useReduceMotion();
  const [barW, setBarW] = useState(0);
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const selectedName = state.routes[state.index]?.name;
  const selectedIndex = Math.max(0,
    ANDROID_TABS.findIndex(tab => tab.name === selectedName));
  const tabW = barW > 12 ? (barW - 12) / ANDROID_TABS.length : 0;
  const capsuleX = useSharedValue(0);
  const placed = useRef(false);
  // v52: index the capsule is already gliding to (press-in start).
  // The selectedIndex effect must not restart the same glide after
  // navigation re-renders — that double-start made the capsule
  // pause then crawl, the perceived tab lag.
  const glidingTo = useRef(-1);
  const prevTabW = useRef(0);
  // v53: latest-value refs so the button handlers below stay stable
  // across navigation renders (emitter/navigateToTab/state identities
  // may change per render; the memoised buttons must not).
  const emitterRef = useRef(emitter);
  const navigateRef = useRef(navigateToTab);
  const selectedIndexRef = useRef(selectedIndex);
  emitterRef.current = emitter;
  navigateRef.current = navigateToTab;
  selectedIndexRef.current = selectedIndex;
  // Index whose onPress actually navigated, for onPressOut below.
  const navigatedRef = useRef(-1);
  const glideTo = useCallback((index: number, animate = true) => {
    if (!tabW) return;
    const visual = I18nManager.isRTL ? ANDROID_TABS.length - 1 - index : index;
    const target = 6 + visual * tabW + (tabW - 46) / 2;
    // UI-thread timing glide (v48): a spring overshot/settled late
    // and only started after navigation re-rendered, so the capsule
    // lagged the tap. Press starts it optimistically (below).
    glidingTo.current = index;
    capsuleX.value = (!animate || reduced) ? target
      : withTiming(target, { duration: 180, easing: Easing.out(Easing.cubic) });
  }, [tabW, reduced, capsuleX]);
  useEffect(() => {
    if (!tabW) return;
    if (prevTabW.current && prevTabW.current !== tabW) {
      // v53: width changed (rotation/resize) — re-place the capsule
      // snapped to the new geometry even when it already targets the
      // selected tab; the glidingTo guard previously left it stranded
      // at the old width's offset.
      glideTo(glidingTo.current >= 0 ? glidingTo.current : selectedIndex, false);
    } else if (glidingTo.current !== selectedIndex) {
      // Only glide from the effect when selection changed without a
      // press-in glide already heading there (deep link, back, a11y).
      glideTo(selectedIndex, placed.current);
    }
    prevTabW.current = tabW;
    placed.current = true;
  }, [selectedIndex, tabW, glideTo]);
  const capsuleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: capsuleX.value }],
  }));
  const labels = useMemo(
    () => ANDROID_TABS.map(tab => t(settings.uiLanguage, tab.label)),
    [settings.uiLanguage]);
  const routeKeys = useMemo(() => {
    const keys: Record<string, string | undefined> = {};
    for (const route of state.routes) keys[route.name] = route.key;
    return keys;
  }, [state.routes]);
  const handlePressIn = useCallback((index: number) => {
    navigatedRef.current = -1;
    // v52: capsule moves on touch-down, not release. v53: also glide
    // when the selected tab is tapped while the capsule is stranded
    // elsewhere (cancelled press) — glidingTo !== index covers both.
    if (glidingTo.current !== index) glideTo(index);
  }, [glideTo]);
  const handlePress = useCallback((index: number, selected: boolean, routeKey: string | undefined) => {
    // expo-router SDK 58 custom tabBar props are
    // { state, descriptors, emitter, navigateToTab,
    // insets } — there is NO navigation prop (device
    // log: "navigate of undefined", v46 bug). Mirror
    // the default BottomTabBar exactly.
    const event = emitterRef.current.emit({ type: 'tabPress', target: routeKey, canPreventDefault: true });
    if (!selected && !event.defaultPrevented && routeKey) {
      navigatedRef.current = index;
      if (glidingTo.current !== index) glideTo(index);
      haptic('selection');
      navigateRef.current(routeKey);
    }
  }, [glideTo]);
  const handlePressOut = useCallback((index: number) => {
    // v53: a cancelled press (finger slides off / gesture taken over)
    // never fires onPress, so the press-in glide stranded the capsule
    // on an unselected tab. Pressable fires onPressOut then onPress
    // synchronously on a normal release, so deferring one microtask
    // lets a navigating onPress mark itself first; if it didn't, glide
    // back to the still-selected tab.
    void Promise.resolve().then(() => {
      if (navigatedRef.current === index) { navigatedRef.current = -1; return; }
      if (selectedIndexRef.current !== index) {
        glideTo(selectedIndexRef.current);
        glidingTo.current = -1;
      }
    });
  }, [glideTo]);
  const onBarLayout = useCallback((e: any) => {
    const width = e.nativeEvent.layout.width;
    setBarW(prev => (prev === width ? prev : width));
  }, []);
  const wrapStyle = useMemo(() => [styles.androidWrap, {
    paddingBottom: androidBottomReserve(insets.bottom), backgroundColor: colors.bg,
  }, keyboardUp ? styles.androidWrapCollapsed : null],
  [insets.bottom, colors.bg, keyboardUp]);
  const barStyle = useMemo(() => [styles.androidBar, {
    backgroundColor: dark ? '#1B231E' : '#FFFFFF', // v52 opaque: translucent pill forced overdraw every frame
    borderColor: colors.border,
  }], [dark, colors.border]);
  // IN FLOW, never absolute: bottom-tabs gives the custom tabBar a
  // container whose height is the bar's own height. An absolutely
  // positioned pill overflows that collapsed container, and Android
  // does not deliver touches outside a parent's bounds — the pill
  // rendered beautifully and ignored every tap (v46 bug). Padding
  // here creates the floating look inside real, tappable bounds.
  // v53: keyboard keeps the pill MOUNTED but collapsed to height 0
  // (returning null unmounted pill + 5 SVG icons and resized the
  // scene every keyboard cycle). Height 0 preserves the layout: the
  // Ask composer sits flush above the keyboard when open and above
  // the tabs when closed.
  return (
    <View style={wrapStyle}
      pointerEvents={keyboardUp ? 'none' : 'auto'}
      accessibilityElementsHidden={keyboardUp}
      importantForAccessibility={keyboardUp ? 'no-hide-descendants' : 'auto'}>
      <View onLayout={onBarLayout} style={barStyle}>
        {tabW > 0 && (
          <Reanimated.View pointerEvents="none" style={[styles.androidGlide,
            { backgroundColor: colors.primarySoft }, capsuleStyle]} />
        )}
        {ANDROID_TABS.map((tab, index) => (
          <TabButton key={tab.name} icon={tab.icon} label={labels[index]}
            selected={selectedName === tab.name}
            primary={colors.primary} muted={colors.muted}
            index={index} routeKey={routeKeys[tab.name]} size={tab.size}
            onPressIn={handlePressIn} onPress={handlePress}
            onPressOut={handlePressOut} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  androidWrap: { paddingHorizontal: 14, paddingTop: 6 },
  // v53: keyboard-up collapse (pill stays mounted, height 0).
  androidWrapCollapsed: {
    height: 0, paddingTop: 0, paddingBottom: 0, opacity: 0, overflow: 'hidden',
  },
  androidBar: {
    // v53: flat pill (drop-shadow redraw cost every frame); the
    // opaque ground + hairline border already separate the pill.
    height: ANDROID_TAB_BAR_HEIGHT, flexDirection: 'row', alignItems: 'stretch',
    borderRadius: 32, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 6,
  },
  androidTab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1, minWidth: 0 },
  androidCapsule: { width: 46, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  androidGlide: {
    position: 'absolute', left: 0, top: 10, width: 46, height: 30, borderRadius: 15,
  },
  androidLabel: { fontSize: 10.5, lineHeight: 13, letterSpacing: -0.1 },
});

export default function TabsLayout() {
  const { colors, resolvedTheme } = useTheme();
  const { settings } = useSettings();
  const lang = settings.uiLanguage;
  const dark = resolvedTheme === 'dark';
  // v53: stable identities — inline screenOptions/tabBar recreated
  // both on every TabsLayout render, re-rendering the navigator.
  const screenOptions = useMemo(() => ({
    headerShown: false, animation: 'none' as const, lazy: true,
    sceneStyle: { backgroundColor: colors.bg },
  }), [colors.bg]);
  const renderTabBar = useCallback(
    (props: any) => <AndroidTabBar {...props} />, []);
  if (Platform.OS === 'android') {
    return (
      // v50 (video proof on 2.34, worse after v49): ghosting =
      // previous tab painting through/over the next, plus lag.
      // Root causes on Android: (1) no opaque sceneStyle, so the
      // incoming scene had a transparent ground while its heavy
      // ScrollView (Prayer/More) drew — the previous scene showed
      // through; (2) all five heavy tabs stayed JS-live behind the
      // focused one. NOTE v52: freezeOnBlur here was a NO-OP in
      // expo-router (documented deprecated, hardcoded false in its
      // vendored bottom-tabs) — the real freeze lives in
      // src/FreezeTab.tsx wrapping each tab screen. Here: opaque
      // scene ground, lazy mount, animation:'none' instant swap.
      <Tabs screenOptions={screenOptions} tabBar={renderTabBar}>
        {ANDROID_TABS.map(tab => <Tabs.Screen key={tab.name} name={tab.name} />)}
      </Tabs>
    );
  }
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
