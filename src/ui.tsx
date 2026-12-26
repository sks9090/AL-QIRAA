import React, { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Text, TextInput } from './TText';
import {
  AccessibilityInfo, ActivityIndicator, Animated, AppState, Easing, Image, Platform, Pressable, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { Image as ExpoImage } from 'expo-image';
import { IosGlyph } from './IosGlyph';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, { useAnimatedStyle, useSharedValue, withSpring, withTiming, withDelay, Easing as REasing, cancelAnimation } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import Svg, { Defs, Path, Pattern, Rect } from 'react-native-svg';
import { useStore, useColors, useTheme } from './store';
import { tr } from './i18n';
import { useOnline } from './net';
import { ARABIC_FONT, ARABIC_LINE_HEIGHT, motion, radius, shadow, space } from './theme';

/* ------------------------------------------------------------------ */
/* Haptics                                                             */
/* ------------------------------------------------------------------ */

export type HapticKind = 'light' | 'medium' | 'selection' | 'success';

/** Fire-and-forget haptic. No-op on web, never throws. */
export function haptic(kind: HapticKind = 'light'): void {
  if (Platform.OS === 'web') return;
  try {
    const run =
      kind === 'selection' ? Haptics.selectionAsync()
      : kind === 'success' ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : Haptics.impactAsync(
          kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light,
        );
    run.catch(() => {});
  } catch { /* haptics unavailable on this device */ }
}

/** Call a press handler; an async handler's rejection must never
 *  become an unhandled promise rejection from a tap. */
export function safePress(fn?: () => unknown): void {
  try {
    const result = fn?.();
    if (result && typeof (result as Promise<unknown>).catch === 'function') {
      (result as Promise<unknown>).catch(() => {});
    }
  } catch { /* a tap must never crash the screen */ }
}

/* ------------------------------------------------------------------ */
/* Motion primitives                                                   */
/* ------------------------------------------------------------------ */

/** Cached so the many FadeIn/PressScale instances on a screen don't
 *  each re-query the OS and re-render their subtree when it lands. */
let reduceMotionCache: boolean | null = null;
const reduceMotionListeners = new Set<(v: boolean) => void>();
let reduceMotionWired = false;
function wireReduceMotion() {
  if (reduceMotionWired) return;
  reduceMotionWired = true;
  AccessibilityInfo.isReduceMotionEnabled()
    .then(v => { reduceMotionCache = v; reduceMotionListeners.forEach(fn => fn(v)); })
    .catch(() => {});
  AccessibilityInfo.addEventListener('reduceMotionChanged', v => {
    reduceMotionCache = v;
    reduceMotionListeners.forEach(fn => fn(v));
  });
}

/** True when the user has Reduce Motion on. One shared OS listener
 *  for the whole app — lists full of PressScale rows used to each
 *  register their own listener, which old phones felt. */
export function useReduceMotion(): boolean {
  const [reduced, setReduced] = useState(reduceMotionCache ?? false);
  useEffect(() => {
    wireReduceMotion();
    if (reduceMotionCache !== null) setReduced(reduceMotionCache);
    reduceMotionListeners.add(setReduced);
    return () => { reduceMotionListeners.delete(setReduced); };
  }, []);
  return reduced;
}

export const FadeIn = memo(function FadeIn({ style, children, onLayout }: {
  delay?: number; style?: StyleProp<ViewStyle>; children: React.ReactNode;
  onLayout?: (e: { nativeEvent: { layout: { y: number } } }) => void;
}) {
  // v42: NO entrance fade. Delayed opacity made the incoming screen
  // see-through during the native slide, so Profile/More/Edit text
  // ghosted doubled over the screen beneath. Content is opaque from
  // the first frame; the native transition is the only motion.
  return <View style={style} onLayout={onLayout}>{children}</View>;
});

/**
 * Pressable with a native-style background highlight ONLY.
 * v41: the old spring scale (0.985) + fade resampled every glyph
 * inside — numbers and text turned visibly blurry while tapped.
 * Now nothing transforms or fades: a highlight layer sits above
 * the container background and below the content, so text stays
 * pixel-sharp, like UIKit's grouped-list highlight. Disabled dims
 * via the same layer. `haptic` defaults to a light impact.
 */
export const PressScale = memo(function PressScale({ onPress, onPressIn, onPressOut, onLongPress, style, children, accessibilityLabel, accessibilityHint, accessibilityValue, role = 'button', disabled, busy, selected, hitSlop, haptic: hapticProp = true }: {
  onPress?: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  onLongPress?: () => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityValue?: { min?: number; max?: number; now?: number; text?: string };
  /** 'radio' for one-of-many pickers (swatches, reciters), 'tab' in a tablist. */
  role?: 'button' | 'radio' | 'tab' | 'switch';
  disabled?: boolean;
  busy?: boolean;
  selected?: boolean;
  hitSlop?: number | { top?: number; bottom?: number; left?: number; right?: number };
  haptic?: boolean | 'light' | 'selection' | 'success';
}) {
  // Highlight lives on the UI thread: it eases in/out like UIKit's
  // grouped-list highlight instead of snapping, and press state no
  // longer re-renders the subtree. Only the wash animates — content
  // never moves or fades, so text/numbers stay pixel-sharp.
  const reduced = useReduceMotion();
  const hl = useSharedValue(0);
  const hlStyle = useAnimatedStyle(() => ({ opacity: hl.value }));
  const flat = StyleSheet.flatten(style) as ViewStyle | undefined;
  const radiusValue = typeof flat?.borderRadius === 'number' ? flat.borderRadius : 0;
  return (
    <Pressable
      onPress={() => {
        if (hapticProp) haptic(hapticProp === true ? 'light' : hapticProp);
        safePress(onPress);
      }}
      onLongPress={onLongPress ? () => safePress(onLongPress) : undefined}
      onPressIn={() => {
        if (!disabled) {
          hl.value = reduced ? 1 : withTiming(1, { duration: 70, easing: REasing.out(REasing.cubic) });
        }
        onPressIn?.();
      }}
      onPressOut={() => {
        hl.value = reduced ? 0 : withTiming(0, { duration: 180, easing: REasing.out(REasing.cubic) });
        onPressOut?.();
      }}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ? tr(accessibilityLabel) : accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityValue={accessibilityValue}
      accessibilityState={{
        disabled: !!disabled, busy: !!busy,
        ...(selected !== undefined ? { selected } : {}),
        ...(role === 'switch' && selected !== undefined ? { checked: selected } : {}),
      }}
      style={style}>
      {children}
      {flat?.opacity !== 0 && (
        <Reanimated.View pointerEvents="none" style={[{
          position: 'absolute', left: 0, right: 0, top: 0, bottom: 0,
          borderRadius: radiusValue,
          backgroundColor: disabled
            ? 'rgba(127,127,127,0.22)' : 'rgba(127,127,127,0.10)',
        }, disabled ? { opacity: 1 } : hlStyle]} />
      )}
    </Pressable>
  );
});

/**
 * Transform-only entrance: content rises a few points into place,
 * fully opaque from the first frame. Unlike a fade it can never
 * ghost over the screen beneath during a native push (v42), and
 * nothing scales, so text stays sharp. Stagger with `delay`.
 * Reduce Motion: renders in place immediately.
 */
export const RiseIn = memo(function RiseIn({ delay = 0, distance = 14, style, children }: {
  delay?: number; distance?: number;
  style?: StyleProp<ViewStyle>; children: React.ReactNode;
}) {
  const reduced = useReduceMotion();
  const y = useSharedValue(reduced ? 0 : distance);
  useEffect(() => {
    if (reduced) { y.value = 0; return; }
    y.value = withDelay(delay,
      withTiming(0, { duration: 380, easing: REasing.out(REasing.cubic) }));
  }, [delay, reduced, y]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Reanimated.View style={[style, anim]}>{children}</Reanimated.View>;
});

/* ------------------------------------------------------------------ */
/* Islamic geometric pattern + hero                                    */
/* ------------------------------------------------------------------ */

/**
 * Subtle pointed-arch lattice (mihrab arches in rows — neutral
 * Islamic geometry, no star/symbol motif). Absolutely fills its
 * parent, ignores touches, sits at very low opacity: texture you
 * feel rather than see.
 */
export const PatternWatermark = memo(function PatternWatermark({
  color, opacity = 0.06, size = 56,
}: { color?: string; opacity?: number; size?: number }) {
  const colors = useColors();
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const id = `arch${rawId}`;
  const stroke = color ?? colors.gold;
  const w = size / 2;
  const arch = (x: number, y: number) =>
    `M${x},${y + size} L${x},${y + size * 0.42} Q${x},${y + size * 0.14} ${x + w / 2},${y + size * 0.06} Q${x + w},${y + size * 0.14} ${x + w},${y + size * 0.42} L${x + w},${y + size}`;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { opacity }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id={id} x={0} y={0} width={size} height={size} patternUnits="userSpaceOnUse">
            <Path d={arch(0, 0)} fill="none" stroke={stroke} strokeWidth={1} />
            <Path d={arch(w, 0)} fill="none" stroke={stroke} strokeWidth={1} />
            <Path d={arch(-w / 2, -size / 2)} fill="none" stroke={stroke} strokeWidth={1} />
            <Path d={arch(w / 2, -size / 2)} fill="none" stroke={stroke} strokeWidth={1} />
            <Path d={arch(w * 1.5, -size / 2)} fill="none" stroke={stroke} strokeWidth={1} />
          </Pattern>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
});

/**
 * Deep forest-emerald hero (logo hue, darkened) with the star pattern woven in. Reserved
 * for the next-prayer hero (Home/Prayer) and About — everywhere else
 * is flat. Text inside should use colors.heroText / heroMuted /
 * heroGold. Radius 24, padding 20 by default.
 */
export const HeroGradient = memo(function HeroGradient({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, resolvedTheme } = useTheme();
  // Flat deep emerald derived from the logo green — a diagonal
  // gradient + visible pattern is the generated-UI tell. The star
  // pattern stays at a whisper (0.035) in one corner-weighted wash.
  // Shadow lives on the outer view, clipping on the inner one:
  // overflow:'hidden' on the shadowed view itself clips the shadow
  // on iOS, which is why "shadowed" groups used to render flat.
  return (
    <View style={[s.heroOuter, {
      shadowColor: colors.heroTo,
      shadowOpacity: resolvedTheme === 'dark' ? 0.35 : 0.16,
    }, style]}>
      <LinearGradient
        colors={[colors.heroFrom, colors.heroTo]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.35, y: 1 }}
        style={s.heroInner}>
        <PatternWatermark color={colors.heroGold} opacity={0.035} size={72} />
        <View>{children}</View>
      </LinearGradient>
    </View>
  );
});

/**
 * Prayer hero sky. No illustration — just light. The card itself is
 * the sky: a deep gradient that shifts with the time of day (dawn
 * plum, emerald day, dusk amber, night navy) with a soft glow pooled
 * at the horizon, brightest near sunrise and sunset. Colours are
 * interpolated continuously between keyframes anchored to the real
 * prayer times, so the hero at 15:00 never looks like the hero at
 * 19:00, and there is nothing cartoonish to read or misread.
 * Text inside uses colors.heroText / heroMuted / heroGold — every
 * palette stays deep enough for white type.
 */
type SkyPalette = { stops: [string, string, string]; glow: string };

const SKY: Record<'dawn' | 'day' | 'dusk' | 'night', SkyPalette> = {
  dawn: { stops: ['#1C2342', '#4B3358', '#7E5346'], glow: 'rgba(255,178,112,0.38)' },
  day: { stops: ['#07332F', '#0A4F3E', '#11604A'], glow: 'rgba(255,214,140,0.16)' },
  dusk: { stops: ['#151C3E', '#4A2C4E', '#8A4A38'], glow: 'rgba(255,138,76,0.42)' },
  night: { stops: ['#040C18', '#08182A', '#0C2733'], glow: 'rgba(148,184,255,0.12)' },
};

function skyMinutes(t?: string): number | null {
  const m = (t ?? '').match(/(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function lerpColor(a: string, b: string, k: number): string {
  const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
}

function lerpGlow(a: string, b: string, k: number): string {
  const parse = (s: string) => s.match(/[\d.]+/g)!.map(Number);
  const pa = parse(a); const pb = parse(b);
  const c = pa.map((v, i) => v + (pb[i] - v) * k);
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${c[3].toFixed(3)})`;
}

/** Palette for right now, blended between prayer-anchored keyframes. */
function skyPalette(timings: Record<string, string>, nowMin: number): SkyPalette {
  const fajr = skyMinutes(timings.Fajr);
  const sunrise = skyMinutes(timings.Sunrise) ?? fajr;
  const maghrib = skyMinutes(timings.Maghrib) ?? skyMinutes(timings.Isha);
  if (fajr === null || sunrise === null || maghrib === null) return SKY.day;
  const srT = sunrise - fajr;
  const mgT = maghrib - fajr;
  if (srT < 0 || mgT <= srT) return SKY.day;
  const isha = skyMinutes(timings.Isha);
  let ishT = isha === null ? mgT + 75 : (isha - fajr + 1440) % 1440;
  if (ishT <= mgT) ishT = Math.min(1439, mgT + 75);
  const t = (nowMin - fajr + 1440) % 1440;
  // Keyframes on the Fajr-anchored day; wraps back to dawn.
  const keys: [number, SkyPalette][] = [
    [0, SKY.dawn],
    [srT + 50, SKY.day],
    [Math.max(srT + 50, mgT - 70), SKY.day],
    [mgT, SKY.dusk],
    [ishT, SKY.night],
    [1420, SKY.night],
    [1440, SKY.dawn],
  ];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, p0] = keys[i];
    const [t1, p1] = keys[i + 1];
    if (t >= t0 && t <= t1) {
      const k = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
      // Ease so the sky lingers, then turns — never a hard switch.
      const e = k * k * (3 - 2 * k);
      return {
        stops: [0, 1, 2].map(j => lerpColor(p0.stops[j], p1.stops[j], e)) as [string, string, string],
        glow: lerpGlow(p0.glow, p1.glow, e),
      };
    }
  }
  return SKY.night;
}

export const SkyHero = memo(function SkyHero({ timings, children, style }: {
  timings: Record<string, string>; children: React.ReactNode; style?: StyleProp<ViewStyle>;
}) {
  const { colors, resolvedTheme } = useTheme();
  // Recompute once a minute (and on foreground) so the sky stays true
  // without parents re-rendering; the blend makes each step invisible.
  const [nowMin, setNowMin] = useState(() => {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  });
  useEffect(() => {
    const tick = () => {
      const n = new Date();
      setNowMin(n.getHours() * 60 + n.getMinutes());
    };
    const id = setInterval(tick, 60_000);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') tick();
    });
    return () => { clearInterval(id); sub.remove(); };
  }, []);
  const { Fajr, Sunrise, Maghrib, Isha } = timings;
  const palette = useMemo(
    () => skyPalette({ Fajr, Sunrise, Maghrib, Isha }, nowMin),
    [Fajr, Sunrise, Maghrib, Isha, nowMin],
  );
  return (
    <View style={[s.heroOuter, {
      shadowColor: palette.stops[2],
      shadowOpacity: resolvedTheme === 'dark' ? 0.35 : 0.18,
    }, style]}>
      <LinearGradient colors={palette.stops} locations={[0, 0.55, 1]}
        start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={s.heroInner}>
        {/* Horizon glow: light pooled along the bottom edge. */}
        <LinearGradient pointerEvents="none"
          colors={['rgba(0,0,0,0)', palette.glow]} locations={[0.45, 1]}
          start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill} />
        <PatternWatermark color={colors.heroGold} opacity={0.03} size={72} />
        <View>{children}</View>
      </LinearGradient>
    </View>
  );
});

export const AnimatedProgress = memo(function AnimatedProgress({ pct, color, height = 6, label }: {
  pct: number; color?: string; height?: number;
  /** Spoken name, e.g. "Khatmah progress". Omit when adjacent text already says it. */
  label?: string;
}) {
  const colors = useColors();
  const reduced = useReduceMotion();
  const clamped = Number.isFinite(pct) ? Math.min(1, Math.max(0, pct)) : 0;
  const anim = useRef(new Animated.Value(clamped)).current;
  useEffect(() => {
    if (reduced) { anim.setValue(clamped); return; }
    const run = Animated.timing(anim, {
      toValue: clamped, duration: motion.progress,
      easing: Easing.out(Easing.cubic), useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [anim, clamped, reduced]);
  // scaleX transform on the native driver — animating width % runs
  // layout on the JS thread every frame and is a classic jank source.
  return (
    <View accessible={!!label} accessibilityRole={label ? 'progressbar' : undefined}
      accessibilityLabel={label}
      accessibilityValue={label
        ? { min: 0, max: 100, now: Math.round(clamped * 100), text: `${Math.round(clamped * 100)} percent` }
        : undefined}
      style={[s.progressTrack, { height, borderRadius: height / 2, backgroundColor: colors.surface2 }]}>
      <Animated.View style={{
        height, borderRadius: height / 2, width: '100%',
        backgroundColor: color ?? colors.primary,
        transformOrigin: 'left',
        transform: [{ scaleX: anim }],
      }} />
    </View>
  );
});

/* ------------------------------------------------------------------ */
/* Icons + headers                                                     */
/* ------------------------------------------------------------------ */

/** Icon named by SF Symbol; iOS native, Android/web same filled iOS-style glyph (v48). */
type IconProps = {
  name: string; size?: number; color?: string; weight?: 'regular' | 'medium' | 'semibold' | 'bold';
  /** Solid monochrome at large scale — for header controls, where
   *  hierarchical layering washes thin glyphs (AA, info) out to faint. */
  solid?: boolean;
};

function Symbol({ name, size = 20, color, weight = 'semibold', solid = false }: IconProps & { color: string }) {
  // Brand mark: no Material equivalent, so draw it off iOS instead of
  // leaving the Apple button icon blank on Android.
  if (name === 'apple.logo' && Platform.OS !== 'ios') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24"
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Path fill={color} d="M17.05 12.54c-.03-2.89 2.36-4.27 2.47-4.34-1.35-1.97-3.44-2.24-4.18-2.27-1.78-.18-3.47 1.05-4.37 1.05-.9 0-2.29-1.02-3.77-1-1.94.03-3.72 1.13-4.72 2.86-2.01 3.49-.51 8.66 1.45 11.5.96 1.38 2.1 2.94 3.6 2.88 1.45-.06 2-.93 3.74-.93s2.24.93 3.76.9c1.55-.02 2.54-1.41 3.5-2.8 1.1-1.61 1.56-3.17 1.58-3.25-.03-.02-3.04-1.17-3.06-4.6ZM14.16 4.06c.8-.97 1.34-2.32 1.19-3.66-1.15.05-2.55.77-3.38 1.74-.74.86-1.39 2.23-1.22 3.55 1.29.1 2.6-.65 3.41-1.63Z" />
      </Svg>
    );
  }
  if (Platform.OS !== 'ios') return <IosGlyph name={name} size={size} color={color} weight={weight} />;
  // Hierarchical rendering gives every symbol Apple's layered depth
  // (primary/secondary/tertiary opacity from one tint) — the lively,
  // polished look of first-party apps. Flat monochrome at regular
  // weight is what read as thin and choppy. Medium scale keeps glyphs
  // optically consistent across sizes; the frame is exactly `size`
  // square so nothing is ever stretched.
  // Exception: `solid` header controls render monochrome at large
  // scale — full-strength ink, no partial-opacity layers.
  // Decorative by default: every icon in the app sits beside text or
  // inside a labelled control, so VoiceOver/TalkBack should never
  // stop on the glyph itself.
  return (
    <SymbolView name={name as any} size={size} tintColor={color}
      type={solid ? 'monochrome' : 'hierarchical'} scale={solid ? 'large' : 'medium'}
      weight={weight as any}
      resizeMode="scaleAspectFit" style={{ width: size, height: size }}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
  );
}

function ThemedIcon(props: IconProps) {
  const colors = useColors();
  return <Symbol {...props} color={props.color ?? colors.muted} />;
}

/**
 * With an explicit colour (nearly every list row) the icon does NOT
 * subscribe to the store: useStore() inside a memoised row re-renders
 * that row on every store write (last-read ticks while scrolling,
 * counters, bookmarks), which is how long lists start blanking.
 * Only the default muted tint needs the theme, via ThemedIcon.
 */
export const Icon = memo(function Icon(props: IconProps) {
  return props.color
    ? <Symbol {...props} color={props.color} />
    : <ThemedIcon {...props} />;
});

/**
 * A count that changes: plain, sharp, tabular. v41 removed the
 * scale pop — resampled digits read as blurry while counting.
 */
export const AnimatedCount = memo(function AnimatedCount({ value, style }: {
  value: number; style?: StyleProp<TextStyle>;
}) {
  return (
    <Text style={[style, { fontVariant: ['tabular-nums'] }]}>{value}</Text>
  );
});

/** iOS large-title header, like Quran.com / Pillars. */
export const Header = memo(function Header({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={s.header}>
      <View style={{ flex: 1 }}>
        <Text accessibilityRole="header" maxFontSizeMultiplier={1.35} style={[s.largeTitle, { color: colors.text }]}>{title}</Text>
        {!!sub && <Text maxFontSizeMultiplier={1.6} style={[s.headerSub, { color: colors.muted }]}>{sub}</Text>}
      </View>
      {right}
    </View>
  );
});

/** Subtitle line under a native stack header (pushed screens get
 *  their title + back chevron from UINavigationBar, not JS). */
export const ScreenSub = memo(function ScreenSub({ text }: { text?: string }) {
  const colors = useColors();
  if (!text) return null;
  return (
    <Text maxFontSizeMultiplier={1.6}
      style={{ color: colors.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 4 }}>
      {text}
    </Text>
  );
});

/**
 * Section header, two registers:
 *  - default: 20pt bold title for content sections (Home rails,
 *    daily verse) where the heading is part of the reading flow.
 *  - `grouped`: the iOS Settings register — 13pt semibold uppercase
 *    muted label sitting just above a grouped white card, with the
 *    explanation moved to a footnote under the card (Group's
 *    `footnote` prop). Settings-like screens (More, Profile) use it.
 */
export const SectionHeader = memo(function SectionHeader({ title, action, onAction, grouped }: { title: string; action?: string; onAction?: () => void; grouped?: boolean }) {
  const colors = useColors();
  return (
    <View style={grouped ? s.groupedHeader : s.sectionHeader}>
      <View style={s.sectionTitleWrap}>
        {!grouped && <View style={[s.sectionAccent, { backgroundColor: colors.gold }]} />}
        <Text accessibilityRole="header" maxFontSizeMultiplier={1.5}
          style={grouped
            ? [s.groupedTitle, { color: colors.muted }]
            : [s.sectionTitle, { color: colors.text }]}>{grouped ? title.toUpperCase() : title}</Text>
      </View>
      {!!action && (
        <Pressable onPress={() => { haptic('selection'); onAction?.(); }}
          accessibilityRole="button" accessibilityLabel={`${action}, ${title}`}
          hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
          style={({ pressed }) => [s.sectionActionPill,
            { backgroundColor: pressed ? colors.pressed : colors.primarySoft }]}>
          {action.startsWith('Add') && (
            <Icon name="plus" size={13} color={colors.primary} weight="bold" solid />
          )}
          <Text maxFontSizeMultiplier={1.3}
            style={[s.sectionAction, { color: colors.primary }]}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
});

/* ------------------------------------------------------------------ */
/* Grouped lists                                                       */
/* ------------------------------------------------------------------ */

export type ThemeColors = ReturnType<typeof useStore>['colors'];
type Colors = ThemeColors;

/**
 * THE card surface — every Card and Group in the app, no variants:
 * surface fill, hairline border, one soft shadow (shadow.card).
 * The hairline is what defines the card on the cream background and
 * in dark mode (where shadows vanish); the shadow alone was too
 * faint to read as a card edge, which is what looked "choppy".
 * Never put overflow:'hidden' on a view carrying this style — it
 * clips the shadow on iOS (Group clips on an inner view instead).
 */
function surfaceStyle(colors: Colors, resolvedTheme: 'dark' | 'light'): ViewStyle {
  return {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    shadowColor: colors.shadow,
    shadowOpacity: resolvedTheme === 'dark' ? 0.3 : 0.06,
    ...shadow.card,
  };
}

/**
 * Colourful icon tiles — the grouped-list pattern: every row leads
 * with a saturated squircle tile carrying a bold, filled white
 * glyph, so a list reads by colour before it reads by text. The
 * colour is semantic (same destination, same colour on every
 * screen: Quran emerald, adhkar gold, Ask indigo, calendar red…)
 * and falls back to a stable hash of the icon name, so a new row
 * gets a colour for free and never the old washed-out soft tint.
 * A whisper of vertical gradient + top highlight keeps the tile
 * chubby rather than flat-print; the glyph itself is solid
 * monochrome at bold weight so it never washes out on colour.
 */
const TILE = {
  emerald: ['#12B76A', '#067647', '#098650'],
  green: ['#00A86B', '#0B6B4F', '#078059'],
  teal: ['#14B8A6', '#0F766E', '#0E8577'],
  blue: ['#3B82F6', '#1D4ED8', '#2563EB'],
  indigo: ['#6366F1', '#4338CA', '#4F46E5'],
  violet: ['#A855F7', '#7E22CE', '#9333EA'],
  pink: ['#EC4899', '#BE185D', '#DB2777'],
  red: ['#F04438', '#B42318', '#D92D20'],
  orange: ['#FB923C', '#EA580C', '#C2410C'],
  amber: ['#F5B301', '#B54708', '#B45309'],
  gold: ['#D9A62E', '#9A7B2D', '#8A6D1F'],
  slate: ['#64748B', '#334155', '#475569'],
} as const;
/** [iOS gradient top, iOS gradient bottom, Android flat]. The Android
 *  flat is a curated mid-tone, not the dark stop: flat-filling pair[1]
 *  made Android tiles muddy brown/olive/near-black next to the iOS
 *  gradient, and orange/gold failed white contrast. Every flat is
 *  >= 4.5:1 against the white glyph. */
type TilePair = readonly [string, string, string?];
const TILE_FALLBACK: TilePair[] = [
  TILE.emerald, TILE.blue, TILE.violet, TILE.orange,
  TILE.teal, TILE.pink, TILE.indigo, TILE.amber,
];
/** First matching prefix wins — order specific before general. */
const TILE_BY_ICON: [string, TilePair][] = [
  ['hands.sparkles', TILE.gold], ['text.bubble', TILE.indigo],
  ['character.book', TILE.violet], ['text.book', TILE.emerald],
  ['book', TILE.emerald], ['bookmark', TILE.orange],
  ['note', TILE.amber], ['checkmark.circle', TILE.green],
  ['sparkles', TILE.violet], ['calendar', TILE.red],
  ['circle.dotted', TILE.teal], ['circle.lefthalf', TILE.slate],
  ['moon', TILE.indigo], ['sun', TILE.orange], ['star', TILE.amber],
  ['building', TILE.teal], ['waveform', TILE.pink],
  ['arrow.down', TILE.blue], ['location', TILE.blue],
  ['mappin', TILE.red], ['bell', TILE.red], ['globe', TILE.blue],
  ['lock', TILE.slate], ['doc', TILE.blue], ['info', TILE.blue],
  ['app.badge', TILE.violet], ['square.and.pencil', TILE.violet], ['square.and.arrow.up', TILE.blue],
  ['envelope', TILE.blue], ['person', TILE.slate],
  ['trash', TILE.red], ['play', TILE.emerald], ['pause', TILE.emerald],
  ['clock', TILE.orange], ['target', TILE.red],
  ['textformat', TILE.violet], ['character', TILE.violet],
  ['heart', TILE.pink], ['flame', TILE.orange], ['leaf', TILE.green],
  ['house', TILE.emerald], ['bolt', TILE.amber], ['camera', TILE.slate],
  ['mic', TILE.red], ['eye', TILE.blue], ['speaker', TILE.pink],
  ['arrow.triangle', TILE.teal], ['rectangle.portrait', TILE.slate],
  ['wifi', TILE.slate], ['magnifyingglass', TILE.slate],
  ['slider', TILE.slate], ['seal', TILE.gold], ['cross', TILE.red],
  ['fork', TILE.orange], ['airplane', TILE.blue],
];

function tilePairFor(icon: string): TilePair {
  for (const [prefix, pair] of TILE_BY_ICON) {
    if (icon.startsWith(prefix)) return pair;
  }
  let hash = 2166136261;
  for (const ch of icon) { hash ^= ch.charCodeAt(0); hash = Math.imul(hash, 16777619) >>> 0; }
  return TILE_FALLBACK[hash % TILE_FALLBACK.length];
}

/** Outline glyphs read thin on a saturated tile; where SF Symbols
 *  has a filled twin, the tile uses it. Names without one (sparkles,
 *  waveform, calendar…) rely on bold weight instead. */
const FILLED_ICON: Record<string, string> = {
  'bookmark': 'bookmark.fill',
  'checkmark.circle': 'checkmark.circle.fill',
  'person.crop.circle': 'person.crop.circle.fill',
  'ellipsis.circle': 'ellipsis.circle.fill',
  'house': 'house.fill', 'book': 'book.fill', 'clock': 'clock.fill',
  'text.bubble': 'text.bubble.fill', 'bell': 'bell.fill',
  'trash': 'trash.fill', 'star': 'star.fill', 'heart': 'heart.fill',
  'lock.shield': 'lock.shield.fill', 'info.circle': 'info.circle.fill',
  'arrow.down.circle': 'arrow.down.circle.fill',
  'text.book.closed': 'text.book.closed.fill',
  'book.closed': 'book.closed.fill',
};

/** Android tile colours for families TILE_BY_ICON misses (they used to
 *  hash to random hues, splitting siblings across the list) plus the
 *  dead 'bookmark' entry ('book' matched first, so bookmark tiles were
 *  emerald like book). First matching prefix wins — specific before
 *  general. Checked before tilePairFor, Android only; iOS untouched. */
const ANDROID_TILE_BY_ICON: [string, TilePair][] = [
  ['bookmark', TILE.orange],
  ['checkmark.seal', TILE.teal], ['checkmark.shield', TILE.teal],
  ['checkmark', TILE.green], ['chevron', TILE.slate],
  ['ellipsis', TILE.violet], ['exclamationmark', TILE.amber],
  ['questionmark', TILE.indigo], ['xmark', TILE.red],
  ['plus', TILE.emerald], ['minus', TILE.slate],
  ['graduationcap', TILE.violet], ['music', TILE.pink],
  ['photo', TILE.indigo], ['phone', TILE.green], ['gift', TILE.pink],
  ['brain', TILE.indigo], ['briefcase', TILE.slate],
  ['pencil', TILE.orange], ['list.bullet', TILE.blue],
  ['line.3', TILE.slate], ['forward', TILE.emerald],
  ['backward', TILE.emerald], ['stop', TILE.red],
  ['repeat', TILE.indigo], ['shuffle', TILE.indigo],
  ['circle.dashed', TILE.teal], ['circle.dotted', TILE.teal],
  ['circle.lefthalf', TILE.slate], ['circle', TILE.slate],
  ['arrow.triangle', TILE.teal], ['arrow', TILE.blue],
  ['square.and.arrow', TILE.blue],
];

/** Android tile glyph: the tile already is the container, so disc
 *  glyphs lose the nested white disc and show the bare mark at full
 *  size (checkmark, clock ring, play triangle…) instead of a bullseye
 *  with a 6px knockout speck. Discs stay only where the disc is the
 *  meaning and no bare glyph exists (info/exclamation/questionmark,
 *  seal/shield). Also adds filled twins FILLED_ICON misses. Keyed by
 *  the icon prop, checked before FILLED_ICON, Android only. */
const ANDROID_TILE_GLYPH: Record<string, string> = {
  'checkmark.circle': 'checkmark', 'checkmark.circle.fill': 'checkmark',
  'ellipsis.circle': 'ellipsis', 'ellipsis.circle.fill': 'ellipsis',
  'person.crop.circle': 'person.fill', 'person.crop.circle.fill': 'person.fill',
  'arrow.down.circle': 'arrow.down', 'arrow.down.circle.fill': 'arrow.down',
  'arrow.up.circle.fill': 'arrow.up', 'arrow.right.circle.fill': 'arrow.right',
  clock: 'clock', 'clock.fill': 'clock',
  'play.circle.fill': 'play.fill', 'pause.circle.fill': 'pause.fill',
  'xmark.circle.fill': 'xmark',
  eye: 'eye.fill', mic: 'mic.fill', camera: 'camera.fill',
  phone: 'phone.fill', lock: 'lock.fill', person: 'person.fill',
  envelope: 'envelope.fill', 'doc.text': 'doc.text.fill',
  moon: 'moon.fill', flame: 'flame.fill', leaf: 'leaf.fill',
  location: 'location.fill', 'sun.max': 'sun.max.fill',
  'sun.min': 'sun.min.fill', 'sun.horizon': 'sun.horizon.fill',
  'speaker.wave.2': 'speaker.wave.2.fill', photo: 'photo.fill',
};

/** Android tile glyph scale multiplier on the 0.63 base ratio, keyed
 *  by resolved glyph name: sparse/narrow ink (chevron, minus, stop)
 *  is lifted to the filled glyphs' optical weight; kept discs are
 *  pulled back so the white mass does not dominate. */
const ANDROID_TILE_SCALE: Record<string, number> = {
  'chevron.left': 1.22, 'chevron.right': 1.22,
  'chevron.down': 1.22, 'chevron.up': 1.22,
  minus: 1.25, ellipsis: 1.18, 'stop.fill': 1.18,
  plus: 1.12, checkmark: 1.12, xmark: 1.12, sparkles: 1.12,
  'bookmark.fill': 1.10, 'pause.fill': 1.10, 'bolt.fill': 1.10,
  'location.north.fill': 1.10, 'location.north.line.fill': 1.10,
  'line.3.horizontal': 1.10,
  'play.fill': 1.08, waveform: 1.08, 'list.bullet': 1.08,
  character: 1.08, 'eye.fill': 1.06,
  'info.circle.fill': 0.92, 'exclamationmark.circle.fill': 0.92,
  'questionmark.circle.fill': 0.92,
  'arrow.uturn.backward.circle.fill': 0.92,
  'checkmark.seal.fill': 0.92, 'checkmark.shield.fill': 0.92,
  'lock.shield.fill': 0.92,
};

/** Lighten a #RRGGBB toward white by k (0..1) for a tile gradient top. */
function lighten(hex: string, k: number): string {
  const m = hex.match(/^#([0-9a-f]{6})$/i);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c + (255 - c) * k);
  return `#${[mix(n >> 16 & 255), mix(n >> 8 & 255), mix(n & 255)]
    .map(c => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The colourful tile itself. `color` overrides the semantic colour
 * (explicit brand/danger tiles); `size` scales glyph and corner
 * together so small and hero tiles stay in the same family.
 */
export const IconTile = memo(function IconTile({ icon, color, size = 38, danger }: {
  icon: string; color?: string; size?: number; danger?: boolean;
}) {
  const android = Platform.OS === 'android';
  const pair: TilePair = danger ? TILE.red
    : color ? [lighten(color, 0.24), color]
    : android
      ? (ANDROID_TILE_BY_ICON.find(([prefix]) => icon.startsWith(prefix))?.[1]
        ?? tilePairFor(icon))
      : tilePairFor(icon);
  const glyphName = android
    ? (ANDROID_TILE_GLYPH[icon] ?? FILLED_ICON[icon] ?? icon)
    : (FILLED_ICON[icon] ?? icon);
  // Android glyphs sit larger in the tile (0.63 vs 0.56): our ink is a
  // smaller fraction of its 24-unit box than SF ink is of its point
  // size, so 0.56 left white marks floating in colour. Sparse glyphs
  // scale up further, kept discs back (ANDROID_TILE_SCALE). Fractional
  // size is fine for the SVG and stops the ratio drifting with rounding.
  const glyph = (
    <Icon name={glyphName}
      size={android ? size * 0.63 * (ANDROID_TILE_SCALE[glyphName] ?? 1)
        : Math.round(size * 0.56)}
      color="#FFFFFF" weight="bold" solid />
  );
  const tileStyle = {
    width: size, height: size,
    // 0.28 on Android: still chubby, but a confident squircle rather
    // than the inflated 0.32 pill once the glyph grows. iOS unchanged.
    borderRadius: Math.round(size * (android ? 0.28 : 0.32)),
    alignItems: 'center', justifyContent: 'center',
    // No white hairline on Android: on the flat fill it read as a pale
    // sticker halo (worst on slate); iOS keeps it inside the gradient.
    borderWidth: android ? 0 : StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  } as const;
  // Android: a LinearGradient is an extra native view + shader draw
  // for every row of every list, paid on each scroll frame. One flat
  // curated mid-tone (pair[2]) keeps the chubby colourful tile at the
  // iOS gradient's average lightness; an explicit `color` has no third
  // element, so it still paints the caller's exact colour. iOS keeps
  // the gradient.
  if (android) {
    return <View style={[tileStyle, { backgroundColor: pair[2] ?? pair[1] }]}>{glyph}</View>;
  }
  return (
    <LinearGradient colors={[pair[0], pair[1]]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
      style={tileStyle}>
      {glyph}
    </LinearGradient>
  );
});

/**
 * Footnote under a grouped card — the explanation lives below the
 * group in 13pt muted type, not crammed into a row subtitle.
 */
export const GroupFootnote = memo(function GroupFootnote({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return (
    <Text maxFontSizeMultiplier={1.6} style={[s.groupFootnote, { color: colors.muted }]}>
      {children}
    </Text>
  );
});

/**
 * Grouped inset list container: a white card (elevated surface in
 * dark) on the warm-grey ground, radius 24, screen gutter, hairline
 * + soft shadow on the outer view, row clipping on the inner view
 * so the shadow survives. `footnote` renders the grouped-list
 * footnote directly under the card.
 */
export const Group = memo(function Group({ children, style, footnote }: {
  children: React.ReactNode; style?: StyleProp<ViewStyle>; footnote?: string;
}) {
  const { colors, resolvedTheme } = useTheme();
  return (
    <>
      <View style={[s.group, surfaceStyle(colors, resolvedTheme), style]}>
        <View style={s.groupClip}>{children}</View>
      </View>
      {!!footnote && <GroupFootnote>{footnote}</GroupFootnote>}
    </>
  );
});

/**
 * One grouped-list row. Fixed 38pt colourful icon tile so titles
 * align down the list regardless of glyph width; the hairline
 * separator is inset to the title, like UIKit. Press feedback is
 * the native grouped-list highlight, not a scale.
 */
export const Row = memo(function Row({ icon, iconBg, leading, title, subtitle, value, arabic, onPress, last, danger, right }: {
  icon?: string; iconBg?: string; leading?: React.ReactNode;
  title: string; subtitle?: string; value?: string;
  arabic?: string; onPress?: () => void; last?: boolean; danger?: boolean; right?: React.ReactNode;
}) {
  const colors = useColors();
  const inner = (
    <View style={s.row}>
      {leading ?? (!!icon && <IconTile icon={icon} color={iconBg} danger={danger} />)}
      <View style={s.rowBody}>
        <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: danger ? colors.danger : colors.text }]} numberOfLines={2}>{title}</Text>
        {!!subtitle && <Text maxFontSizeMultiplier={1.6} style={[s.rowSub, { color: colors.muted }]} numberOfLines={2}>{subtitle}</Text>}
      </View>
      {!!arabic && <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.25} style={[s.rowArabic, { color: colors.text }]}>{arabic}</Text>}
      {!!value && <Text maxFontSizeMultiplier={1.5} style={[s.rowValue, { color: colors.muted }]}>{value}</Text>}
      {right}
      {!!onPress && !right && <Icon name="chevron.right" size={13} color={colors.muted} weight="bold" />}
      {!last && (
        <View pointerEvents="none" style={[s.rowSeparator, {
          backgroundColor: colors.separator,
          left: icon || leading ? 66 : space.lg,
        }]} />
      )}
    </View>
  );
  if (!onPress) return inner;
  return (
    <Pressable
      onPress={() => { haptic('selection'); safePress(onPress); }}
      accessibilityRole="button"
      accessibilityLabel={tr([title, subtitle, value].filter(Boolean).join(', '))}
      style={({ pressed }) => pressed && { backgroundColor: colors.pressed }}>
      {inner}
    </Pressable>
  );
});

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

export function Segmented<T extends string>({ options, value, onChange }: {
  options: { key: T; label: string }[]; value: T; onChange: (k: T) => void;
}) {
  const { colors, resolvedTheme } = useTheme();
  const reduced = useReduceMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex(o => o.key === value));
  // Track padding is 2+2; the thumb must match the flexed segment
  // width exactly or it drifts a couple of px per segment.
  const segWidth = width > 0 && options.length > 0 ? (width - 4) / options.length : 0;
  const slide = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);

  useEffect(() => {
    if (segWidth === 0) return;
    if (!placed.current) {
      slide.setValue(index * segWidth);
      placed.current = true;
      return;
    }
    if (reduced) { slide.setValue(index * segWidth); return; }
    const run = Animated.spring(slide, {
      toValue: index * segWidth, useNativeDriver: true, stiffness: 320, damping: 30, mass: 0.9,
    });
    run.start();
    return () => run.stop();
  }, [index, segWidth, slide, reduced]);

  return (
    <View accessibilityRole="tablist"
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={[s.segmented, Platform.OS === 'android' && { borderRadius: 12 }, { backgroundColor: colors.surface2 }]}>
      {segWidth > 0 && (
        <Animated.View style={[s.segmentIndicator, {
          width: segWidth,
          backgroundColor: colors.surface,
          shadowColor: colors.shadow,
          shadowOpacity: resolvedTheme === 'dark' ? 0.35 : 0.1,
          ...shadow.segment,
          transform: [{ translateX: slide }],
        }]} />
      )}
      {options.map(o => {
        const active = o.key === value;
        return (
          <Pressable key={o.key}
            onPress={() => { if (!active) { haptic('selection'); onChange(o.key); } }}
            accessibilityRole="tab" accessibilityLabel={o.label}
            accessibilityState={{ selected: active }}
            hitSlop={{ top: 2, bottom: 2 }}
            style={s.segment}>
            <Text maxFontSizeMultiplier={1.4} style={{
              color: active ? colors.text : colors.muted,
              fontSize: 14, letterSpacing: -0.1,
              fontWeight: active ? '600' : '500',
            }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const SearchField = memo(function SearchField({ value, onChangeText, placeholder }: {
  value: string; onChangeText: (t: string) => void; placeholder: string;
}) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  // Static colours, swapped on focus like UISearchBar. The old
  // version animated backgroundColor on the JS driver — a layout/
  // paint animation competing with the keyboard, i.e. jank. The
  // hairline border is always present so focus never shifts layout.
  return (
    <View style={[s.search, Platform.OS === 'android' && { borderRadius: 12 }, {
      backgroundColor: focused ? colors.surface : colors.surface2,
      borderColor: focused ? colors.primary : colors.border,
    }]}>
      <Icon name="magnifyingglass" size={16} color={focused ? colors.primary : colors.muted} weight="medium" />
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder}
        placeholderTextColor={colors.muted} accessibilityLabel={placeholder}
        accessibilityHint={value ? 'Text entered. Clear button follows.' : undefined}
        autoCorrect={false} autoCapitalize="none" autoComplete="off"
        returnKeyType="search" clearButtonMode="never"
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={[s.searchInput, { color: colors.text }]} />
      {!!value && (
        <Pressable onPress={() => { haptic('selection'); onChangeText(''); }}
          accessibilityRole="button" accessibilityLabel="Clear search"
          style={({ pressed }) => [s.searchClear, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
          <Icon name="xmark.circle.fill" size={17} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );
});

/**
 * Standalone card: same surface as Group (radius 16, hairline, one
 * soft shadow), 20pt padding. Don't nest a Card/Group inside a Card
 * — nested surfaces are the "AI slop" look; use a hairline divider
 * or surface2 fill for sub-sections instead.
 */
export const Card = memo(function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, resolvedTheme } = useTheme();
  return <View style={[s.card, surfaceStyle(colors, resolvedTheme), style]}>{children}</View>;
});

export const Chip = memo(function Chip({ label, active, onPress, accessibilityLabel }: {
  label: string; active?: boolean; onPress: () => void;
  /** When the visible label is a glyph/shorthand (∞, ×3, 5m) that
   *  screen readers pronounce badly or not at all. */
  accessibilityLabel?: string;
}) {
  const colors = useColors();
  return (
    <PressScale onPress={onPress} haptic="selection"
      accessibilityLabel={accessibilityLabel ?? label} selected={!!active}
      hitSlop={{ top: 4, bottom: 4 }}
      style={[s.chip, active
        ? { backgroundColor: colors.primary, borderColor: colors.primary }
        : { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[s.chipLabel, { color: active ? colors.onPrimary : colors.text }]}>
        {label}
      </Text>
    </PressScale>
  );
});

export const PrimaryButton = memo(function PrimaryButton({ label, onPress, icon, disabled, loading, style, fixedLabelSize, fixedIconSize, fixedPaddingHorizontal }: {
  label: string; onPress: () => void; icon?: string; disabled?: boolean; loading?: boolean; style?: StyleProp<ViewStyle>;
  /** Equal-pair buttons (Save/Restore backup): one shared fixed label
   *  size, icon size and padding, and NO adjustsFontSizeToFit — the
   *  auto-shrink is what made the longer "Restore backup" label render
   *  smaller than "Save backup" (Zakaria, 2026-12-26). Long labels in
   *  other languages wrap to a second line at the same size instead
   *  of shrinking. Guarded by scripts/check-backup-buttons.mjs. */
  fixedLabelSize?: number; fixedIconSize?: number; fixedPaddingHorizontal?: number;
}) {
  const colors = useColors();
  const fixed = fixedLabelSize != null;
  return (
    <PressScale onPress={onPress} haptic="light" busy={!!loading}
      accessibilityLabel={loading ? `${label}, loading` : label} disabled={disabled || loading}
      style={[s.primaryBtn, {
        backgroundColor: colors.primary, shadowColor: colors.primary,
        shadowOpacity: 0.22, ...shadow.button,
        ...(Platform.OS === 'android' ? { borderRadius: 16, elevation: 2 } : null),
        ...(fixedPaddingHorizontal != null ? { paddingHorizontal: fixedPaddingHorizontal, gap: 6 } : null),
      }, style]}>
      {loading
        ? <ActivityIndicator color={colors.onPrimary} size="small" />
        : !!icon && <Icon name={icon} size={fixedIconSize ?? 17} color={colors.onPrimary} weight="semibold" />}
      {fixed
        ? <Text numberOfLines={2} style={[s.primaryBtnLabel, { color: colors.onPrimary, fontSize: fixedLabelSize, lineHeight: fixedLabelSize + 5 }]}>{label}</Text>
        : <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[s.primaryBtnLabel, { color: colors.onPrimary }]}>{label}</Text>}
    </PressScale>
  );
});

export const SecondaryButton = memo(function SecondaryButton({ label, onPress, icon, disabled, style }: {
  label: string; onPress: () => void; icon?: string; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  return (
    <PressScale onPress={onPress} haptic="light" accessibilityLabel={label} disabled={disabled}
      style={[s.secondaryBtn, { backgroundColor: colors.primarySoft, borderColor: colors.border, ...(Platform.OS === 'android' ? { borderRadius: 16 } : null) }, style]}>
      {!!icon && <Icon name={icon} size={17} color={colors.primary} weight="semibold" />}
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[s.primaryBtnLabel, { color: colors.primary }]}>{label}</Text>
    </PressScale>
  );
});


/** Just faces (Zakaria, 2026-12-26 correction): a reciter with a
 *  licence-safe portrait is shown as his plain face, full-bleed,
 *  no artwork ring or background treatment. Where no licence-safe
 *  portrait exists anywhere, a plain neutral initial circle stands
 *  in — honestly not a face, and no decorative artwork pretending
 *  to be one. Never a copyrighted or wrong-person photo. */
function reciterThumb(photo: string, size = 40): string {
  const m = photo.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons)\/([0-9a-f]\/[0-9a-f]{2})\/(.+)$/);
  if (!m) return photo;
  // Two decode buckets only: small faces on old phones download and
  // decode a 160px image instead of 250px, and the cache holds at
  // most two variants per reciter. PNG portraits get a JPEG thumb.
  const px = size <= 56 ? 160 : 250;
  const file = /\.png$/i.test(m[3]) ? `${m[3]}.jpg` : m[3];
  return `${m[1]}/thumb/${m[2]}/${m[3]}/${px}px-${file}`;
}

export const ReciterAvatar = memo(function ReciterAvatar({ id, label, arabic, size = 40, photo, focus }: {
  id?: string; label: string; arabic?: string; size?: number; photo?: string; focus?: string;
}) {
  const colors = useColors();
  const [broken, setBroken] = useState(false);
  const [thumbBroken, setThumbBroken] = useState(false);
  const parts = label.replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  const initials = ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  const arabicInitial = (arabic ?? '').replace(/^ال/, '').charAt(0);
  if (photo && !broken) {
    return (
      <ExpoImage source={{ uri: thumbBroken ? photo : reciterThumb(photo, size) }} accessible={false} cachePolicy="memory-disk"
        recyclingKey={id ?? label}
        onError={() => (thumbBroken ? setBroken(true) : setThumbBroken(true))} contentFit="cover" contentPosition={{ top: '6%', left: (focus ?? '50%') as `${number}%` }}
        style={{
          width: size, height: size, borderRadius: size / 2,
          borderWidth: 1.5, borderColor: colors.gold, backgroundColor: colors.surface2,
        }} />
    );
  }
  return (
    <View accessible={false} style={{
      width: size, height: size, borderRadius: size / 2, overflow: 'hidden',
      borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface2,
      alignItems: 'center', justifyContent: 'center',
    }}>
      <Text maxFontSizeMultiplier={1.1} style={{
        color: colors.primary, fontFamily: ARABIC_FONT,
        fontSize: size * (arabicInitial ? 0.44 : 0.36), fontWeight: '700',
        lineHeight: size * 0.52,
      }}>{arabicInitial || initials}</Text>
      {size >= 56 && !!arabicInitial && (
        <Text maxFontSizeMultiplier={1.1} style={{
          color: colors.muted, fontSize: size * 0.16, fontWeight: '700', letterSpacing: 1.2, marginTop: -size * 0.06,
        }}>{initials}</Text>
      )}
    </View>
  );
});

/** Hairline divider, optionally inset to align with row titles. */
export const Divider = memo(function Divider({ inset = 0 }: { inset?: number }) {
  const colors = useColors();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: inset }} />;
});

/** Back-compat alias — now animated. `pct` is 0..1. */
export function ProgressBar({ pct, color }: { pct: number; color?: string }) {
  return <AnimatedProgress pct={pct} color={color} />;
}

/* ------------------------------------------------------------------ */
/* Loading / empty / error                                             */
/* ------------------------------------------------------------------ */

export function SkeletonRows({ count = 6 }: { count?: number }) {
  const colors = useColors();
  const reduced = useReduceMotion();
  const pulse = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    if (reduced) { pulse.setValue(0.8); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 750, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.55, duration: 750, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse, reduced]);
  return (
    <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ paddingHorizontal: 20, opacity: pulse }}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={[s.skeletonRow, i < count - 1 && {
          borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
        }]}>
          <View style={[s.skeletonMedallion, { backgroundColor: colors.surface2 }]} />
          <View style={{ flex: 1, gap: 8 }}>
            <View style={{ height: 14, width: '55%', borderRadius: 4, backgroundColor: colors.surface2 }} />
            <View style={{ height: 11, width: '35%', borderRadius: 4, backgroundColor: colors.surface2 }} />
          </View>
          <View style={{ height: 11, width: 44, borderRadius: 4, backgroundColor: colors.surface2 }} />
        </View>
      ))}
    </Animated.View>
  );
}

export function Loading({ label }: { label?: string }) {
  const colors = useColors();
  return (
    <View style={s.center} accessibilityLiveRegion="polite"
      accessibilityLabel={label ?? 'Loading'} accessibilityState={{ busy: true }}>
      <ActivityIndicator color={colors.primary} />
      {!!label && <Text style={{ color: colors.muted, marginTop: space.md, fontSize: 15 }}>{label}</Text>}
    </View>
  );
}

export function EmptyState({ icon, title, message, actionLabel, onAction }: {
  icon: string; title: string; message: string; actionLabel?: string; onAction?: () => void;
}) {
  const colors = useColors();
  return (
    <FadeIn style={s.center}>
      <IconTile icon={icon} size={76} />
      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 17, fontWeight: '600', letterSpacing: -0.2, marginTop: space.lg }}>{title}</Text>
      <Text style={{ color: colors.muted, textAlign: 'center', marginTop: space.sm, lineHeight: 21, fontSize: 15, maxWidth: 300 }}>{message}</Text>
      {!!actionLabel && !!onAction && (
        <SecondaryButton label={actionLabel} onPress={onAction} style={{ marginTop: space.xl, alignSelf: 'stretch' }} />
      )}
    </FadeIn>
  );
}

/** One subtle banner when offline — instead of error boxes everywhere.
 *  Cached/downloaded content keeps working; this just explains why
 *  anything new is not loading. Rendered above the tab bar. */
export function OfflineBanner() {
  const colors = useColors();
  const online = useOnline();
  const insets = useSafeAreaInsets();
  if (online) return null;
  return (
    <View pointerEvents="none" accessibilityLiveRegion="polite"
      style={{
        position: 'absolute', left: 16, right: 16,
        bottom: insets.bottom + 84, zIndex: 50,
        flexDirection: 'row', alignItems: 'center', gap: 8,
        backgroundColor: colors.text, borderRadius: 999,
        paddingHorizontal: 14, paddingVertical: 9,
        shadowColor: colors.shadow, shadowOpacity: 0.18, shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 }, elevation: 5,
      }}>
      <Icon name="wifi.slash" size={14} color={colors.bg} weight="semibold" />
      <Text style={{ color: colors.bg, fontSize: 13, fontWeight: '600', flex: 1 }} numberOfLines={1}>
        You're offline — downloaded content still works
      </Text>
    </View>
  );
}

export const ErrorBox = memo(function ErrorBox({ message, onRetry, title = 'Couldn’t load this', icon = 'wifi.slash' }: {
  message: string; onRetry?: () => void; title?: string; icon?: string;
}) {
  const { colors, resolvedTheme } = useTheme();
  return (
    <View accessibilityRole="alert" style={[s.card, surfaceStyle(colors, resolvedTheme),
      { marginHorizontal: space.gutter, alignItems: 'center' }]}>
      <IconTile icon={icon} size={68} />
      <Text style={{ color: colors.text, textAlign: 'center', marginTop: space.lg, fontSize: 17, fontWeight: '600', letterSpacing: -0.2 }}>{title}</Text>
      <Text style={{ color: colors.muted, textAlign: 'center', lineHeight: 21, marginTop: space.sm, fontSize: 15 }}>{message}</Text>
      {onRetry && (
        <PressScale onPress={() => safePress(onRetry)} accessibilityLabel="Try Again"
          style={[s.retry, { backgroundColor: colors.primary }]}>
          <Text style={{ color: colors.onPrimary, fontWeight: '600', fontSize: 15 }}>Try Again</Text>
        </PressScale>
      )}
    </View>
  );
});

/** Diamond number medallion, Quran.com style, with a fine inner ring. */
export const Medallion = memo(function Medallion({ n, active }: { n: number | string; active?: boolean }) {
  const colors = useColors();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[s.medallion, {
      backgroundColor: active ? colors.primarySoft : 'transparent',
      borderWidth: 1, borderColor: active ? colors.primary : colors.gold,
    }]}>
      <Text style={{
        color: active ? colors.primary : colors.muted,
        fontWeight: '600', fontSize: 13, fontVariant: ['tabular-nums'],
        transform: [{ rotate: '-45deg' }],
      }}>{n}</Text>
    </View>
  );
});

/**
 * Vocalised Arabic text style at a given size. Cached per size and
 * frozen: screens call this in render for every ayah, and a fresh
 * object each time defeats memoised rows. Line height is
 * ARABIC_LINE_HEIGHT (1.95) — see theme.ts; do not lower it, stacked
 * Quranic marks clip/collide below ~1.9 with Scheherazade New.
 */
const arabicTextCache = new Map<number, Readonly<{
  fontFamily: string; fontSize: number; lineHeight: number;
  textAlign: 'right'; writingDirection: 'rtl';
}>>();

export function arabicText(size: number) {
  if (!Number.isFinite(size) || size <= 0) size = 24;
  let style = arabicTextCache.get(size);
  if (!style) {
    style = Object.freeze({
      fontFamily: ARABIC_FONT,
      fontSize: size,
      lineHeight: Math.round(size * ARABIC_LINE_HEIGHT),
      textAlign: 'right' as const,
      writingDirection: 'rtl' as const,
    });
    arabicTextCache.set(size, style);
  }
  return style;
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: space.gutter, paddingTop: space.md, paddingBottom: space.lg },
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: -0.6 },
  headerSub: { fontSize: 14, lineHeight: 19, marginTop: 2, letterSpacing: -0.1 },
  back: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    paddingHorizontal: space.lg, minHeight: 44, alignSelf: 'flex-start',
  },
  sectionHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: space.gutter, marginTop: space.xxxl, marginBottom: space.md,
  },
  sectionTitle: { fontSize: 20, lineHeight: 25, fontWeight: '700', letterSpacing: -0.35 },
  // A short brass rule before content headings — the house mark,
  // tying every screen to the logo's gold without decoration creep.
  sectionTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  sectionAccent: { width: 4, height: 20, borderRadius: 2 },
  groupedHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline',
    paddingHorizontal: space.gutter + 2, marginTop: 28, marginBottom: 8,
  },
  groupedTitle: { fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: 0.6 },
  groupFootnote: {
    paddingHorizontal: space.gutter + 2, marginTop: 8,
    fontSize: 13, lineHeight: 18, letterSpacing: -0.05,
  },
  sectionAction: { fontSize: 15, lineHeight: 20, fontWeight: '700', letterSpacing: -0.1 },
  sectionActionPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36,
    borderRadius: 18, paddingHorizontal: 14,
  },
  heroOuter: { borderRadius: radius.xl, ...shadow.hero },
  heroInner: { borderRadius: radius.xl, overflow: 'hidden', padding: space.xl },
  progressTrack: { overflow: 'hidden' },
  group: { marginHorizontal: space.gutter, borderRadius: 24 },
  groupClip: { borderRadius: 24, overflow: 'hidden' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: 12, minHeight: 64,
  },
  rowBody: { flex: 1 },
  rowTitle: { fontSize: 17, lineHeight: 22, fontWeight: '400', letterSpacing: -0.2 },
  rowSub: { fontSize: 13, lineHeight: 18, marginTop: 1 },
  rowValue: { fontSize: 16, lineHeight: 21, fontVariant: ['tabular-nums'] },
  rowArabic: { fontFamily: ARABIC_FONT, fontSize: 21, lineHeight: 38, writingDirection: 'rtl' },
  rowSeparator: { position: 'absolute', right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  segmented: { flexDirection: 'row', marginHorizontal: space.gutter, borderRadius: radius.sm, padding: 2 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 42, borderRadius: 8, zIndex: 1 },
  segmentIndicator: { position: 'absolute', left: 2, top: 2, bottom: 2, borderRadius: 8 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    marginHorizontal: space.gutter, borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md, minHeight: 44,
  },
  searchInput: { flex: 1, fontSize: 16, minHeight: 44, letterSpacing: -0.1 },
  searchClear: {
    width: 44, height: 44, alignItems: 'center', justifyContent: 'center',
    marginRight: -space.md,
  },
  card: { borderRadius: radius.card, padding: space.xl },
  chip: {
    borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14, paddingVertical: 8, minHeight: 40, justifyContent: 'center',
  },
  // One weight in both states: swapping 500<->600 on selection
  // changes the label width and reflows the whole chip row.
  chipLabel: { fontSize: 14, lineHeight: 19, fontWeight: '600', letterSpacing: -0.1 },
  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
    borderRadius: radius.card, paddingHorizontal: space.xl, paddingVertical: 15, minHeight: 52,
  },
  primaryBtnLabel: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2, flexShrink: 1, textAlign: 'center' },
  secondaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
    borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xl, paddingVertical: 15, minHeight: 52,
  },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingVertical: 14 },
  skeletonMedallion: { width: 36, height: 36, borderRadius: 10, transform: [{ rotate: '45deg' }], marginHorizontal: 4 },
  center: { padding: space.xxxl, alignItems: 'center' },
  retry: { marginTop: space.lg, borderRadius: radius.md, paddingHorizontal: 20, paddingVertical: 10, minHeight: 44, justifyContent: 'center' },
  medallion: {
    width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
    transform: [{ rotate: '45deg' }], marginHorizontal: 5,
  },
  medallionRing: {
    position: 'absolute', top: 3, left: 3, right: 3, bottom: 3,
    borderRadius: 7, borderWidth: StyleSheet.hairlineWidth,
  },
});
