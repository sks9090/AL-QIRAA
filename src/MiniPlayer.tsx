import React, { useEffect, useRef, useState } from 'react';
import { Text } from './TText';
import {
  Platform, StyleSheet, View,
} from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getMiniPlayer, subscribeMiniPlayer } from './playback';
import { shouldShowMiniPlayer } from './playerBar';
import { useColors } from './store';
import { Icon, PressScale, ReciterAvatar, useReduceMotion } from './ui';
import { androidBottomReserve, androidTabClearance, radius, space } from './theme';
import Reanimated, {
  useAnimatedStyle, useSharedValue, withSpring,
} from 'react-native-reanimated';

/** Apple Music-style mini-player floating above the tab bar. */
export function MiniPlayer() {
  const colors = useColors();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const [, force] = useState(0);
  const lastTap = useRef(0);
  useEffect(() => subscribeMiniPlayer(() => force(n => n + 1)), []);
  const mini = getMiniPlayer();
  const reduced = useReduceMotion();
  // Retained snapshot so dismissal slides away instead of vanishing
  // in one frame; entrance springs up Apple Music style. Opaque,
  // translate-only — content never fades or scales.
  const [shown, setShown] = useState(mini);
  const y = useSharedValue(90);
  const routeAllows = shouldShowMiniPlayer(pathname, mini ?? shown);
  const visible = routeAllows && !!mini;
  useEffect(() => {
    if (visible && mini) setShown(mini);
    y.value = reduced ? (visible ? 0 : 90)
      : withSpring(visible ? 0 : 90, { damping: 26, stiffness: 300, mass: 0.9 });
    if (!visible) {
      const t = setTimeout(() => setShown(null), reduced ? 0 : 320);
      return () => clearTimeout(t);
    }
  }, [visible, mini, reduced, y]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  // Single bar only: reader + Now Playing render their own bar, so
  // the global mini never renders there — whoever owns playback
  // (a Now Playing session minimised into the reader stacked two
  // bars before; the reader bar now controls that session itself).
  const bar = visible ? mini : shown;
  // Route-hidden (reader/Now Playing own the bar): vanish instantly,
  // never slide over their bar. Only stop-dismissal animates.
  if (!bar || !routeAllows) return null;
  const onTab = ['/', '/quran', '/ask', '/prayer', '/more'].includes(pathname);
  return (
    <Reanimated.View pointerEvents={visible ? 'auto' : 'none'}
      style={[styles.wrap, slide, { bottom: Platform.OS === 'android'
      ? (onTab ? androidTabClearance(insets.bottom) : androidBottomReserve(insets.bottom)) + 8
      : insets.bottom + 58 }]}>
      <PressScale haptic="selection"
        accessibilityLabel={`Now playing ${bar.title}, ${bar.subtitle}. Tap to open the player.`}
        onPress={() => { const now=Date.now(); if (now-lastTap.current<900) return; lastTap.current=now; router.push(bar.expandRoute as never); }}
        style={[styles.bar, {
          backgroundColor: colors.surface, borderColor: colors.border,
          shadowColor: colors.shadow,
        }]}>
        <ReciterAvatar label={bar.label} arabic={bar.arabic} photo={bar.photo} focus={bar.photoFocus} size={40} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.4}
            style={[styles.title, { color: colors.text }]}>{bar.title}</Text>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.4}
            style={[styles.sub, { color: colors.muted }]}>{bar.subtitle}</Text>
        </View>
        <PressScale haptic="light" hitSlop={8}
          accessibilityLabel={bar.playing ? 'Pause' : 'Play'}
          onPress={bar.toggle} style={styles.btn}>
          <Icon name={bar.playing ? 'pause.fill' : 'play.fill'} size={24}
            color={colors.primary} weight="bold" solid />
        </PressScale>
        <PressScale haptic="selection" hitSlop={8}
          accessibilityLabel="Stop and close mini player"
          onPress={bar.stop} style={styles.btn}>
          <Icon name="xmark" size={17} color={colors.muted} weight="semibold" />
        </PressScale>
      </PressScale>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: space.md, right: space.md, zIndex: 50 },
  bar: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    borderRadius: Platform.OS === 'android' ? 26 : radius.card, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md, paddingVertical: 8, minHeight: 58,
    shadowOffset: { width: 0, height: 6 }, shadowRadius: 18,
    shadowOpacity: 0.22, elevation: 8,
  },
  title: { fontSize: 15, fontWeight: '600' },
  sub: { fontSize: 13, marginTop: 1 },
  btn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
