import React, { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, AppState, Easing, Platform, Pressable, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import androidRegular from 'expo-symbols/androidWeights/regular';
import androidMedium from 'expo-symbols/androidWeights/medium';
import androidSemiBold from 'expo-symbols/androidWeights/semiBold';
import androidBold from 'expo-symbols/androidWeights/bold';
import { symbolName } from './icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, Defs, LinearGradient as SvgLinearGradient, Path, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useStore } from './store';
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

/** True when the user has Reduce Motion on (iOS/Android accessibility). */
export function useReduceMotion(): boolean {
  const [reduced, setReduced] = useState(reduceMotionCache ?? false);
  useEffect(() => {
    let alive = true;
    if (reduceMotionCache === null) {
      AccessibilityInfo.isReduceMotionEnabled()
        .then(v => { reduceMotionCache = v; if (alive) setReduced(v); }).catch(() => {});
    }
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', v => {
      reduceMotionCache = v;
      setReduced(v);
    });
    return () => { alive = false; sub.remove(); };
  }, []);
  return reduced;
}

export const FadeIn = memo(function FadeIn({ delay = 0, style, children }: {
  delay?: number; style?: StyleProp<ViewStyle>; children: React.ReactNode;
}) {
  const reduced = useReduceMotion();
  const anim = useRef(new Animated.Value(0)).current;
  const done = useRef(false);
  useEffect(() => {
    if (reduced) { done.current = true; anim.setValue(1); return; }
    // Entrance plays once per mount and never resets to 0: parent
    // re-renders (scroll state, store updates, a changed delay prop)
    // must never replay it mid-scroll — that replay is "choppy".
    if (done.current) return;
    const animRun = Animated.timing(anim, {
      toValue: 1, duration: motion.fade, delay,
      easing: Easing.out(Easing.cubic), useNativeDriver: true,
    });
    animRun.start(({ finished }) => { if (finished) done.current = true; });
    return () => animRun.stop();
  }, [anim, delay, reduced]);
  const translateY = useMemo(
    () => anim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }), [anim]);
  return (
    <Animated.View style={[style, { opacity: anim, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
});

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Pressable with a subtle spring scale-down (0.985) + slight fade —
 * enough to feel native, not enough to make a full-width card swim.
 * Only transform/opacity animate, both on the native driver, and the
 * interpolation is created once, not per render. `haptic` defaults
 * to a light impact; pass 'selection' for toggles, 'success' for
 * completions, or false to stay silent.
 */
export const PressScale = memo(function PressScale({ onPress, style, children, accessibilityLabel, accessibilityHint, accessibilityValue, role = 'button', disabled, busy, selected, hitSlop, haptic: hapticProp = true }: {
  onPress?: () => void;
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
  const reduced = useReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const running = useRef<Animated.CompositeAnimation | null>(null);
  const opacity = useMemo(
    () => scale.interpolate({ inputRange: [0.985, 1], outputRange: [0.92, 1] }), [scale]);
  const springTo = (toValue: number) => {
    running.current?.stop();
    if (reduced) { scale.setValue(1); return; }
    running.current = Animated.spring(scale, { toValue, useNativeDriver: true, ...motion.pressSpring });
    running.current.start();
  };
  return (
    <AnimatedPressable
      onPress={() => {
        if (hapticProp) haptic(hapticProp === true ? 'light' : hapticProp);
        safePress(onPress);
      }}
      onPressIn={() => { if (!disabled) springTo(0.985); }}
      onPressOut={() => springTo(1)}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityValue={accessibilityValue}
      // `selected` only when the caller models a toggle/picker: a plain
      // button announcing "not selected" is screen-reader noise.
      accessibilityState={{
        disabled: !!disabled, busy: !!busy,
        ...(selected !== undefined ? { selected } : {}),
        ...(role === 'switch' && selected !== undefined ? { checked: selected } : {}),
      }}
      style={[style, {
        opacity: disabled ? 0.45 : opacity,
        transform: [{ scale }],
      }]}>
      {children}
    </AnimatedPressable>
  );
});

/* ------------------------------------------------------------------ */
/* Islamic geometric pattern + hero                                    */
/* ------------------------------------------------------------------ */

/** Points of a square with circumradius r, rotated `deg`, centred on (cx, cy). */
function squarePoints(cx: number, cy: number, r: number, deg: number): string {
  return [0, 90, 180, 270]
    .map(a => {
      const t = ((a + deg) * Math.PI) / 180;
      return `${(cx + r * Math.cos(t)).toFixed(2)},${(cy + r * Math.sin(t)).toFixed(2)}`;
    })
    .join(' ');
}

/**
 * Subtle eight-point star (khatam) tile pattern. Absolutely fills its
 * parent, ignores touches, and sits at very low opacity by default —
 * texture you feel rather than see. Parent needs overflow hidden +
 * a border radius if it should clip to rounded corners.
 */
export const PatternWatermark = memo(function PatternWatermark({
  color, opacity = 0.06, size = 56,
}: { color?: string; opacity?: number; size?: number }) {
  const { colors } = useStore();
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const id = `khatam${rawId}`;
  const c = size / 2;
  const r = size * 0.34;
  const stroke = color ?? colors.gold;
  const star = (cx: number, cy: number, rad: number) => [
    <Path key={`${cx}-${cy}-a`} d={`M${squarePoints(cx, cy, rad, 0).split(' ').join(' L')} Z`}
      fill="none" stroke={stroke} strokeWidth={1} />,
    <Path key={`${cx}-${cy}-b`} d={`M${squarePoints(cx, cy, rad, 45).split(' ').join(' L')} Z`}
      fill="none" stroke={stroke} strokeWidth={1} />,
  ];
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { opacity }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id={id} x={0} y={0} width={size} height={size} patternUnits="userSpaceOnUse">
            {star(c, c, r)}
            {star(0, 0, r * 0.55)}
            {star(size, 0, r * 0.55)}
            {star(0, size, r * 0.55)}
            {star(size, size, r * 0.55)}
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
  const { colors, resolvedTheme } = useStore();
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
 * Living sun arc. One dome of sky, read left-to-right in time:
 * by day a glowing sun travels Sunrise → Maghrib (glow and sky
 * brightness swell to midday, then warm and dim as it sets);
 * through Maghrib → Isha it sinks while a crescent moon rises
 * from the opposite horizon, stars fade in, and the moon crosses
 * the night dome Maghrib → Fajr; at dawn both share the sky
 * briefly before the sun takes over. Endpoint labels swap with
 * the body in charge, so the arc explains itself at a glance.
 *
 * Performance contract: the SVG sky/track/paths are memoised and
 * rebuild at most once a minute (when "now" ticks). All motion —
 * sun/moon travel along the arc, glow, sky crossfades, stars,
 * labels — is Animated transform/opacity on overlay views on the
 * native driver, interpolated from a single 0..1 arc fraction per
 * body. Nothing re-renders per frame. Reduce Motion settles every
 * value instantly with no entrance travel or twinkle.
 */
type SunArcPhase = 'dawn' | 'day' | 'dusk' | 'night';

type SunArcTargets = {
  phase: SunArcPhase;
  sunFrac: number; sunOpacity: number;
  moonFrac: number; moonOpacity: number;
  stars: number;
  skyDawn: number; skyDay: number; skyDusk: number;
  /** 1 = Sunrise/Maghrib labels, 0 = Maghrib/Fajr labels. */
  dayLabels: number;
  elapsedFrac: number;
  /** Small prayer markers on the arc for the current phase. */
  dotFracs: number[];
  sunriseLabel: string; maghribLabel: string; fajrLabel: string;
  centreLabel: string;
  a11yLabel: string;
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function sunArcMinutes(t?: string): number | null {
  const m = (t ?? '').match(/(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function sunArcClock(t?: string): string {
  const m = (t ?? '').match(/(\d{1,2}):(\d{2})/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

/**
 * Where the sun/moon/sky should be at `nowMin`. The timeline is
 * anchored at Fajr (t=0) and wraps at 1440, so an Isha after
 * midnight and the pre-Fajr night both fall out naturally.
 * Arc fractions run 0 (left horizon) → 1 (right horizon); a hair
 * outside that range is a body half-sunk below the horizon.
 */
function sunArcTargets(
  timings: Record<string, string>, nowMin: number,
): SunArcTargets | null {
  const fajr = sunArcMinutes(timings.Fajr);
  const sunrise = sunArcMinutes(timings.Sunrise) ?? fajr;
  const maghrib = sunArcMinutes(timings.Maghrib) ?? sunArcMinutes(timings.Isha);
  if (fajr === null || sunrise === null || maghrib === null) return null;
  const srT = sunrise - fajr;
  const mgT = maghrib - fajr;
  if (srT < 0 || mgT <= srT) return null;
  const isha = sunArcMinutes(timings.Isha);
  let ishT = isha === null ? mgT + 75 : (isha - fajr + 1440) % 1440;
  if (ishT <= mgT) ishT = Math.min(1439, mgT + 75);
  const t = (nowMin - fajr + 1440) % 1440;
  const nightLen = 1440 - mgT;
  const fmtLen = (mins: number) => `${Math.floor(mins / 60)}h ${String(Math.round(mins % 60)).padStart(2, '0')}m`;
  const labels = {
    sunriseLabel: sunArcClock(timings.Sunrise),
    maghribLabel: sunArcClock(timings.Maghrib),
    fajrLabel: sunArcClock(timings.Fajr),
    centreLabel: '',
  };
  const dayLabel = `Daylight ${fmtLen(mgT - srT)}`;
  const nightLabel = `Night ${fmtLen(nightLen)}`;
  const dayDot = (name: string) => {
    const min = sunArcMinutes(timings[name]);
    if (min === null) return [];
    const f = (min - sunrise) / (maghrib - sunrise);
    return f > 0.02 && f < 0.98 ? [f] : [];
  };
  const ishaDotFrac = (ishT - mgT) / nightLen;

  if (t < srT) {
    // Dawn, Fajr → Sunrise: moon sets right, sun rises left.
    const k = srT === 0 ? 1 : t / srT;
    const moonFrac = (t + nightLen) / nightLen;
    return {
      ...labels, phase: 'dawn',
      sunFrac: -0.035 + 0.035 * k, sunOpacity: 0.3 + 0.7 * k,
      moonFrac, moonOpacity: 1 - k,
      stars: 1 - k, skyDawn: 0.35 + 0.65 * k, skyDay: 0, skyDusk: 0,
      dayLabels: 1, elapsedFrac: moonFrac, centreLabel: dayLabel,
      dotFracs: [...dayDot('Dhuhr'), ...dayDot('Asr')],
      a11yLabel: `Dawn. Sunrise at ${labels.sunriseLabel}, Maghrib at ${labels.maghribLabel}.`,
    };
  }
  if (t < mgT) {
    // Day, Sunrise → Maghrib: glow/sky follow the sun's altitude.
    const f = (t - srT) / (mgT - srT);
    const altitude = Math.sin(Math.PI * f);
    return {
      ...labels, phase: 'day',
      sunFrac: f, sunOpacity: 1,
      moonFrac: 0, moonOpacity: 0,
      stars: 0,
      skyDawn: clamp01(1 - f / 0.16),
      skyDay: clamp01(altitude * 1.7),
      skyDusk: clamp01(1 - (1 - f) / 0.16),
      dayLabels: 1, elapsedFrac: f, centreLabel: dayLabel,
      dotFracs: [...dayDot('Dhuhr'), ...dayDot('Asr')],
      a11yLabel: `Daytime, the sun is ${f < 0.4 ? 'rising' : f < 0.6 ? 'high in the sky' : 'setting'}. Sunrise at ${labels.sunriseLabel}, Maghrib at ${labels.maghribLabel}.`,
    };
  }
  if (t < ishT) {
    // Dusk, Maghrib → Isha: sun sinks right, crescent rises left.
    const k = (t - mgT) / Math.max(1, ishT - mgT);
    const moonFrac = (t - mgT) / nightLen;
    return {
      ...labels, phase: 'dusk',
      sunFrac: 1 + 0.035 * k, sunOpacity: 1 - k,
      moonFrac, moonOpacity: k,
      stars: k, skyDawn: 0, skyDay: 0, skyDusk: 1 - 0.75 * k,
      dayLabels: 1, elapsedFrac: moonFrac, centreLabel: nightLabel,
      dotFracs: [ishaDotFrac],
      a11yLabel: `Sunset. Maghrib at ${labels.maghribLabel}, Fajr at ${labels.fajrLabel}.`,
    };
  }
  // Night, Isha → Fajr: crescent crosses Maghrib → Fajr.
  const moonFrac = (t - mgT) / nightLen;
  const preDawn = clamp01(1 - (1440 - t) / 30);
  return {
    ...labels, phase: 'night',
    sunFrac: 0, sunOpacity: 0,
    moonFrac, moonOpacity: 1,
    stars: 1 - preDawn * 0.5,
    skyDawn: preDawn * 0.35, skyDay: 0, skyDusk: 0,
    dayLabels: 0, elapsedFrac: moonFrac, centreLabel: nightLabel,
    dotFracs: [ishaDotFrac],
    a11yLabel: `Night. Maghrib at ${labels.maghribLabel}, Fajr at ${labels.fajrLabel}.`,
  };
}

/** Deterministic star field (fractions of the dome), so stars
 *  never reshuffle between renders. */
const SUN_ARC_STARS = Array.from({ length: 28 }, (_, i) => ({
  fx: 0.05 + ((i * 0.61803) % 1) * 0.9,
  fy: 0.18 + ((i * 0.38197 + 0.13) % 1) * 0.78,
  r: i % 5 === 0 ? 2.4 : 1.5,
  gold: i % 4 === 0,
}));

const SUN_BOX = 84;
const MOON_BOX = 56;
const ARC_PAD_X = 18;

export const SunArc = memo(function SunArc({ timings, color, mutedColor, accentColor, height = 64 }: {
  timings: Record<string, string>; color: string; mutedColor: string;
  accentColor: string; height?: number;
}) {
  const reduced = useReduceMotion();
  const rawId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [width, setWidth] = useState(312);
  // "Now" ticks twice a minute on its own, so parents never need
  // to re-render to keep the sun true; foregrounding refreshes it
  // immediately instead of leaving the sun where the app slept.
  const [nowMin, setNowMin] = useState(() => {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60;
  });
  useEffect(() => {
    const tick = () => {
      const n = new Date();
      setNowMin(n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60);
    };
    const id = setInterval(tick, 30_000);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') tick();
    });
    return () => { clearInterval(id); sub.remove(); };
  }, []);

  const { Fajr, Sunrise, Dhuhr, Asr, Maghrib, Isha } = timings;
  const targets = useMemo(
    () => sunArcTargets({ Fajr, Sunrise, Dhuhr, Asr, Maghrib, Isha }, nowMin),
    [Fajr, Sunrise, Dhuhr, Asr, Maghrib, Isha, nowMin],
  );

  const v = useRef({
    sunFrac: new Animated.Value(0),
    sunOpacity: new Animated.Value(0),
    moonFrac: new Animated.Value(0),
    moonOpacity: new Animated.Value(0),
    stars: new Animated.Value(0),
    skyDawn: new Animated.Value(0),
    skyDay: new Animated.Value(0),
    skyDusk: new Animated.Value(0),
    dayLabels: new Animated.Value(1),
    twinkle: new Animated.Value(1),
    rays: new Animated.Value(0),
  }).current;
  const running = useRef<Animated.CompositeAnimation | null>(null);

  // Glide every value to its target. On mount the bodies start at
  // the horizon, so the sun/moon visibly rises into place; after
  // that each minute is a tiny, smooth step along the arc.
  useEffect(() => {
    if (!targets) return;
    running.current?.stop();
    // A fully hidden body teleports to its next horizon instead of
    // sweeping across the sky while invisible.
    if (targets.sunOpacity === 0) v.sunFrac.setValue(targets.sunFrac);
    if (targets.moonOpacity === 0) v.moonFrac.setValue(targets.moonFrac);
    const entries: [Animated.Value, number][] = [
      [v.sunFrac, targets.sunFrac],
      [v.sunOpacity, targets.sunOpacity],
      [v.moonFrac, targets.moonFrac],
      [v.moonOpacity, targets.moonOpacity],
      [v.stars, targets.stars],
      [v.skyDawn, targets.skyDawn],
      [v.skyDay, targets.skyDay],
      [v.skyDusk, targets.skyDusk],
      [v.dayLabels, targets.dayLabels],
    ];
    if (reduced) {
      entries.forEach(([value, to]) => value.setValue(to));
      return;
    }
    running.current = Animated.parallel(entries.map(([value, to]) =>
      Animated.timing(value, {
        toValue: to,
        duration: value === v.sunFrac || value === v.moonFrac ? 1200 : 900,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      })));
    running.current.start();
    return () => running.current?.stop();
  }, [targets, reduced, v]);

  // Gentle star twinkle, only while stars are actually out.
  const starsOut = (targets?.stars ?? 0) > 0.05;
  useEffect(() => {
    if (!starsOut || reduced) { v.twinkle.setValue(1); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v.twinkle, { toValue: 0.72, duration: 2600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(v.twinkle, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [starsOut, reduced, v]);

  // Slow ray rotation — transform only, native driver, off with Reduce Motion.
  useEffect(() => {
    if (reduced) { v.rays.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(v.rays, {
      toValue: 1, duration: 60_000, easing: Easing.linear, useNativeDriver: true,
    }));
    loop.start();
    return () => loop.stop();
  }, [reduced, v]);

  // Dome geometry: a semi-ellipse over the horizon line. The sun
  // and moon ride the same ellipse the sky is filled with.
  const geo = useMemo(() => {
    const horizonY = height - 6;
    const cx = width / 2;
    const rx = Math.max(10, cx - ARC_PAD_X);
    const ry = Math.max(10, horizonY - 13);
    const point = (f: number) => ({
      x: cx - rx * Math.cos(Math.PI * f),
      y: horizonY - ry * Math.sin(Math.PI * f),
    });
    const arcPath = (from: number, to: number) => {
      const pts: string[] = [];
      for (let i = 0; i <= 48; i++) {
        const p = point(from + ((to - from) * i) / 48);
        pts.push(`${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      }
      return pts.join(' ');
    };
    return {
      horizonY, cx, rx, ry, point,
      domePath: `M${(cx - rx).toFixed(1)},${horizonY} A${rx.toFixed(1)},${ry.toFixed(1)} 0 0 1 ${(cx + rx).toFixed(1)},${horizonY} Z`,
      trackPath: arcPath(0, 1),
      elapsedPath: targets && targets.elapsedFrac > 0.004
        ? arcPath(0, Math.min(1, targets.elapsedFrac)) : null,
      dots: (targets?.dotFracs ?? []).map(point),
    };
  }, [width, height, targets]);

  // Body travel + glow, all interpolated from the arc fraction on
  // the native driver — rebuilt only when the size changes.
  const motionStyles = useMemo(() => {
    const stops = [-0.06, -0.03, 0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1, 1.03, 1.06];
    const xs = (box: number) => stops.map(f => geo.point(f).x - box / 2);
    const ys = (box: number) => stops.map(f => geo.point(f).y - box / 2);
    const altitude = {
      inputRange: [0, 0.18, 0.5, 0.82, 1],
      extrapolate: 'clamp' as const,
    };
    return {
      sunX: v.sunFrac.interpolate({ inputRange: stops, outputRange: xs(SUN_BOX) }),
      sunY: v.sunFrac.interpolate({ inputRange: stops, outputRange: ys(SUN_BOX) }),
      moonX: v.moonFrac.interpolate({ inputRange: stops, outputRange: xs(MOON_BOX) }),
      moonY: v.moonFrac.interpolate({ inputRange: stops, outputRange: ys(MOON_BOX) }),
      // Glow swells to midday and shrinks back at the horizons…
      glowOpacity: v.sunFrac.interpolate({ ...altitude, outputRange: [0.5, 0.85, 1, 0.85, 0.5] }),
      glowScale: v.sunFrac.interpolate({ ...altitude, outputRange: [0.78, 1.05, 1.28, 1.05, 0.78] }),
      // …while the core warms orange at sunrise/sunset, pale gold at noon.
      warmOpacity: v.sunFrac.interpolate({ ...altitude, outputRange: [0.85, 0.25, 0.05, 0.25, 0.85] }),
      // Ambient light wash over the whole dome, brightest at noon.
      ambientOpacity: v.sunFrac.interpolate({ ...altitude, outputRange: [0, 0.1, 0.2, 0.1, 0] }),
      nightLabels: v.dayLabels.interpolate({ inputRange: [0, 1], outputRange: [1, 0] as number[] }),
    };
  }, [geo, v]);

  if (!targets) return null;

  const skyLayer = (
    key: string,
    opacity: Animated.Value | number,
    stops: [string, string, string],
    from: { x: number; y: number },
    to: { x: number; y: number },
  ) => (
    <Animated.View key={key} pointerEvents="none"
      style={{ position: 'absolute', left: 0, top: 0, width, height, opacity }}>
      <Svg width={width} height={height}>
        <Defs>
          <SvgLinearGradient id={`sky${key}${rawId}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y}>
            <Stop offset="0" stopColor={stops[0]} />
            <Stop offset="0.55" stopColor={stops[1]} />
            <Stop offset="1" stopColor={stops[2]} />
          </SvgLinearGradient>
        </Defs>
        <Path d={geo.domePath} fill={`url(#sky${key}${rawId})`} />
      </Svg>
    </Animated.View>
  );

  const labelPair = (
    opacity: Animated.Value | Animated.AnimatedInterpolation<number>,
    leftIcon: string, leftText: string,
    rightText: string, rightIcon: string,
  ) => (
    <Animated.View pointerEvents="none" accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: 'absolute', left: 0, right: 0, top: 0, height: 18, opacity,
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingHorizontal: ARC_PAD_X - 8,
      }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Icon name={leftIcon} size={12} color={accentColor} weight="semibold" />
        <Text maxFontSizeMultiplier={1.3} style={{
          color, opacity: 0.92, fontSize: 11.5, fontWeight: '600',
          letterSpacing: 0.1, fontVariant: ['tabular-nums'],
        }}>{leftText}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Text maxFontSizeMultiplier={1.3} style={{
          color, opacity: 0.92, fontSize: 11.5, fontWeight: '600',
          letterSpacing: 0.1, fontVariant: ['tabular-nums'],
        }}>{rightText}</Text>
        <Icon name={rightIcon} size={12} color={accentColor} weight="semibold" />
      </View>
    </Animated.View>
  );

  return (
    <View pointerEvents="none" accessible accessibilityRole="image"
      accessibilityLabel={targets.a11yLabel}
      onLayout={e => {
        const w = Math.round(e.nativeEvent.layout.width);
        if (w > 0 && Math.abs(w - width) > 1) setWidth(w);
      }}
      style={{ height: height + 23 }}>
      {/* Sky: night base, then dusk/dawn/day crossfading over it. */}
      {skyLayer('night', 1, ['#081A2E', '#12314E', '#1D4A5E'], { x: 0, y: 0 }, { x: 0, y: 1 })}
      {skyLayer('dusk', v.skyDusk, ['#FF9E57', '#C65D4E', '#2B2A5E'], { x: 1, y: 1 }, { x: 0.55, y: 0 })}
      {skyLayer('dawn', v.skyDawn, ['#FFC98A', '#D97B6C', '#33477E'], { x: 0, y: 1 }, { x: 0.45, y: 0 })}
      {skyLayer('day', v.skyDay, ['#2E7FA8', '#7FC4C9', '#F2E3B3'], { x: 0, y: 0 }, { x: 0, y: 1 })}
      {/* Midday light wash. */}
      <Animated.View pointerEvents="none" style={{
        position: 'absolute', left: 0, top: 0, width, height,
        opacity: motionStyles.ambientOpacity,
      }}>
        <Svg width={width} height={height}>
          <Path d={geo.domePath} fill="#FFF7E0" />
        </Svg>
      </Animated.View>

      {/* Stars, fading in with the night. */}
      <Animated.View pointerEvents="none" style={{
        position: 'absolute', left: 0, top: 0, width, height, opacity: v.stars,
      }}>
        <Animated.View style={{ flex: 1, opacity: v.twinkle }}>
          {SUN_ARC_STARS.map((star, i) => (
            <View key={i} style={{
              position: 'absolute',
              left: geo.cx - geo.rx + star.fx * geo.rx * 2 - star.r / 2,
              top: geo.horizonY - star.fy * geo.ry * Math.sin(Math.PI * star.fx) - star.r / 2,
              width: star.r, height: star.r, borderRadius: star.r / 2,
              backgroundColor: star.gold ? accentColor : '#FFFFFF',
              opacity: star.gold ? 0.9 : 0.8,
            }} />
          ))}
        </Animated.View>
      </Animated.View>

      {/* Arc track, elapsed portion, prayer markers, horizon. */}
      <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }}>
        <Path d={geo.trackPath} fill="none" stroke={color} strokeWidth={2}
          strokeLinecap="round" strokeDasharray="1 6" opacity={0.55} />
        {geo.elapsedPath !== null && (
          <Path d={geo.elapsedPath} fill="none" stroke={accentColor} strokeWidth={3.5}
            strokeLinecap="round" opacity={0.9} />
        )}
        {geo.dots.map((d, i) => (
          <Circle key={i} cx={d.x} cy={d.y} r={3.4} fill={color} stroke="rgba(0,0,0,0.25)" strokeWidth={1} opacity={0.95} />
        ))}
        <Path d={`M2,${geo.horizonY} L${width - 2},${geo.horizonY}`}
          stroke={color} strokeWidth={1.5} strokeLinecap="round" opacity={0.45} />
        <Path d={`M${ARC_PAD_X},${geo.horizonY - 4} L${ARC_PAD_X},${geo.horizonY + 1} M${width - ARC_PAD_X},${geo.horizonY - 4} L${width - ARC_PAD_X},${geo.horizonY + 1}`}
          stroke={mutedColor} strokeWidth={1.5} strokeLinecap="round" opacity={0.8} />
      </Svg>

      {/* Crescent moon. */}
      <Animated.View pointerEvents="none" style={{
        position: 'absolute', left: 0, top: 0, width: MOON_BOX, height: MOON_BOX,
        opacity: v.moonOpacity,
        transform: [{ translateX: motionStyles.moonX }, { translateY: motionStyles.moonY }],
      }}>
        <Svg width={MOON_BOX} height={MOON_BOX} style={{ position: 'absolute', left: 0, top: 0 }}>
          <Defs>
            <RadialGradient id={`moonGlow${rawId}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor="#DCE9FF" stopOpacity={0.5} />
              <Stop offset="1" stopColor="#DCE9FF" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={MOON_BOX / 2} cy={MOON_BOX / 2} r={MOON_BOX / 2} fill={`url(#moonGlow${rawId})`} />
        </Svg>
        <View style={{
          position: 'absolute', left: MOON_BOX / 2 - 14, top: MOON_BOX / 2 - 14,
          transform: [{ rotate: '-18deg' }],
        }}>
          <Svg width={28} height={28} viewBox="0 0 24 24">
            <Path fill="#F6EBC4"
              d="M20.2 14.6A8.6 8.6 0 1 1 9.4 3.8a7 7 0 0 0 10.8 10.8Z" />
          </Svg>
        </View>
      </Animated.View>

      {/* Living sun: radial glow + warm-tinting core. */}
      <Animated.View pointerEvents="none" style={{
        position: 'absolute', left: 0, top: 0, width: SUN_BOX, height: SUN_BOX,
        opacity: v.sunOpacity,
        transform: [{ translateX: motionStyles.sunX }, { translateY: motionStyles.sunY }],
      }}>
        <Animated.View style={{
          position: 'absolute', left: 0, top: 0, width: SUN_BOX, height: SUN_BOX,
          opacity: motionStyles.glowOpacity,
          transform: [{ scale: motionStyles.glowScale }],
        }}>
          <Svg width={SUN_BOX} height={SUN_BOX}>
            <Defs>
              <RadialGradient id={`sunGlow${rawId}`} cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor="#FFD968" stopOpacity={0.75} />
                <Stop offset="0.45" stopColor="#FFBE4A" stopOpacity={0.35} />
                <Stop offset="1" stopColor="#FFBE4A" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx={SUN_BOX / 2} cy={SUN_BOX / 2} r={SUN_BOX / 2} fill={`url(#sunGlow${rawId})`} />
          </Svg>
        </Animated.View>
        {/* Rays: eight tapered spokes, slowly turning, swelling with altitude. */}
        <Animated.View style={{
          position: 'absolute', left: 0, top: 0, width: SUN_BOX, height: SUN_BOX,
          opacity: motionStyles.glowOpacity,
          transform: [
            { scale: motionStyles.glowScale },
            { rotate: v.rays.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '45deg'] }) },
          ],
        }}>
          <Svg width={SUN_BOX} height={SUN_BOX}>
            {Array.from({ length: 8 }, (_, i) => {
              const a = (i * Math.PI) / 4;
              const c = SUN_BOX / 2;
              return (
                <Path key={i}
                  d={`M${c + Math.cos(a) * 19},${c + Math.sin(a) * 19} L${c + Math.cos(a) * 30},${c + Math.sin(a) * 30}`}
                  stroke="#FFC94D" strokeWidth={i % 2 === 0 ? 3.4 : 2.4}
                  strokeLinecap="round" opacity={i % 2 === 0 ? 0.95 : 0.7} />
              );
            })}
            <Circle cx={SUN_BOX / 2} cy={SUN_BOX / 2} r={17.5} fill="none"
              stroke="rgba(255,201,77,0.55)" strokeWidth={2} />
          </Svg>
        </Animated.View>
        <View style={{
          position: 'absolute', left: SUN_BOX / 2 - 13, top: SUN_BOX / 2 - 13,
          width: 26, height: 26, borderRadius: 13,
          backgroundColor: '#FFD65C',
          borderWidth: 2, borderColor: 'rgba(255,255,255,0.95)',
          shadowColor: '#FFBE4A', shadowOpacity: 0.8, shadowRadius: 10,
          shadowOffset: { width: 0, height: 0 }, elevation: 4,
        }} />
        <Animated.View style={{
          position: 'absolute', left: SUN_BOX / 2 - 13, top: SUN_BOX / 2 - 13,
          width: 26, height: 26, borderRadius: 13,
          backgroundColor: '#FF7A2F', opacity: motionStyles.warmOpacity,
        }} />
        <View style={{
          position: 'absolute', left: SUN_BOX / 2 - 7, top: SUN_BOX / 2 - 8,
          width: 8, height: 8, borderRadius: 4,
          backgroundColor: 'rgba(255,255,255,0.9)',
        }} />
      </Animated.View>

      {/* Centre caption: length of day/night, like weather sun modules. */}
      <View pointerEvents="none" accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ position: 'absolute', left: 0, right: 0, top: 4, alignItems: 'center' }}>
        <Text maxFontSizeMultiplier={1.3} style={{
          color, opacity: 0.85, fontSize: 11, fontWeight: '700',
          letterSpacing: 1.1, textTransform: 'uppercase',
        }}>{targets.centreLabel}</Text>
      </View>

      {/* Endpoint labels under the horizon, swapping with the phase. */}
      <View style={{ position: 'absolute', left: 0, right: 0, top: height + 5, height: 18 }}>
        {labelPair(v.dayLabels,
          'sunrise.fill', `Sunrise ${targets.sunriseLabel}`,
          `Maghrib ${targets.maghribLabel}`, 'sunset.fill')}
        {labelPair(motionStyles.nightLabels,
          'sunset.fill', `Maghrib ${targets.maghribLabel}`,
          `Fajr ${targets.fajrLabel}`, 'sunrise.fill')}
      </View>
    </View>
  );
});

export const AnimatedProgress = memo(function AnimatedProgress({ pct, color, height = 6, label }: {
  pct: number; color?: string; height?: number;
  /** Spoken name, e.g. "Khatmah progress". Omit when adjacent text already says it. */
  label?: string;
}) {
  const { colors } = useStore();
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

/** Icon named by SF Symbol; src/icons.ts maps it to Material on Android/web. */
type IconProps = {
  name: string; size?: number; color?: string; weight?: 'regular' | 'medium' | 'semibold' | 'bold';
  /** Solid monochrome at large scale — for header controls, where
   *  hierarchical layering washes thin glyphs (AA, info) out to faint. */
  solid?: boolean;
};

const ANDROID_WEIGHT = {
  regular: androidRegular, medium: androidMedium,
  semibold: androidSemiBold, bold: androidBold,
} as const;

function Symbol({ name, size = 20, color, weight = 'medium', solid = false }: IconProps & { color: string }) {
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
    <SymbolView name={symbolName(name) as any} size={size} tintColor={color}
      type={solid ? 'monochrome' : 'hierarchical'} scale={solid ? 'large' : 'medium'}
      weight={{ ios: weight, android: ANDROID_WEIGHT[weight] } as any}
      resizeMode="scaleAspectFit" style={{ width: size, height: size }}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
  );
}

function ThemedIcon(props: IconProps) {
  const { colors } = useStore();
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
 * A count that changes with a native-driver micro-pop: the number
 * updates instantly (no JS-thread animation, no lag on rapid taps)
 * while scale springs back on the native driver at 60fps.
 */
export const AnimatedCount = memo(function AnimatedCount({ value, style }: {
  value: number; style?: StyleProp<TextStyle>;
}) {
  const reduced = useReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (reduced) return;
    scale.setValue(1.18);
    const run = Animated.spring(scale, {
      toValue: 1, useNativeDriver: true, friction: 6, tension: 320,
    });
    run.start();
    return () => run.stop();
  }, [value, scale, reduced]);
  return (
    <Animated.Text style={[style, { transform: [{ scale }] }]}>{value}</Animated.Text>
  );
});

/** iOS large-title header, like Quran.com / Pillars. */
export const Header = memo(function Header({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  const { colors } = useStore();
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
  const { colors } = useStore();
  if (!text) return null;
  return (
    <Text maxFontSizeMultiplier={1.6}
      style={{ color: colors.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 4 }}>
      {text}
    </Text>
  );
});

export function BackButton({ label = 'Back', onPress }: { label?: string; onPress?: () => void }) {
  const { colors } = useStore();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => {
        haptic('light');
        // Deep-linked screens may have nothing beneath them.
        safePress(onPress ?? (() => {
          if (router.canGoBack()) router.back();
          else router.replace('/');
        }));
      }}
      accessibilityRole="button" accessibilityLabel={label} hitSlop={{ top: 6, bottom: 6, left: 8, right: 12 }}
      style={({ pressed }) => [s.back, pressed && { opacity: 0.5 }]}>
      <Icon name="chevron.left" size={17} color={colors.primary} weight="semibold" />
      <Text style={{ color: colors.primary, fontSize: 17, letterSpacing: -0.2 }}>{label}</Text>
    </Pressable>
  );
}

/**
 * iOS grouped-list section header: 13pt semibold uppercase, muted,
 * aligned to the screen gutter — the same on every screen. (The
 * gold dash that used to sit beside the title was decorative noise;
 * gold stays in the hero/medallions where it means something.)
 */
export const SectionHeader = memo(function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const { colors } = useStore();
  return (
    <View style={s.sectionHeader}>
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.5} style={[s.sectionTitle, { color: colors.muted }]}>{title}</Text>
      {!!action && (
        <Pressable onPress={() => { haptic('selection'); onAction?.(); }}
          accessibilityRole="button" accessibilityLabel={`${action}, ${title}`}
          hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
          style={({ pressed }) => pressed && { opacity: 0.5 }}>
          <Text style={[s.sectionAction, { color: colors.primary }]}>{action}</Text>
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
 * Grouped inset list container (iOS Settings style): radius 16,
 * screen gutter, hairline + soft shadow on the outer view, row
 * clipping on the inner view so the shadow survives.
 */
export const Group = memo(function Group({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, resolvedTheme } = useStore();
  return (
    <View style={[s.group, surfaceStyle(colors, resolvedTheme), style]}>
      <View style={s.groupClip}>{children}</View>
    </View>
  );
});

/**
 * One grouped-list row. Fixed 30pt icon tile (iOS Settings style)
 * so titles align down the list regardless of glyph width; the
 * hairline separator is inset to the title, like UIKit. Press
 * feedback is the native grouped-list highlight, not a scale.
 */
export const Row = memo(function Row({ icon, iconBg, title, subtitle, value, arabic, onPress, last, danger, right }: {
  icon?: string; iconBg?: string; title: string; subtitle?: string; value?: string;
  arabic?: string; onPress?: () => void; last?: boolean; danger?: boolean; right?: React.ReactNode;
}) {
  const { colors } = useStore();
  const inner = (
    <View style={s.row}>
      {!!icon && (
        <View style={[s.rowIcon, { backgroundColor: iconBg ?? colors.primarySoft }]}>
          <Icon name={icon} size={18}
            color={iconBg ? colors.onPrimary : danger ? colors.danger : colors.primary}
            weight="medium" />
        </View>
      )}
      <View style={s.rowBody}>
        <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: danger ? colors.danger : colors.text }]} numberOfLines={2}>{title}</Text>
        {!!subtitle && <Text maxFontSizeMultiplier={1.6} style={[s.rowSub, { color: colors.muted }]} numberOfLines={2}>{subtitle}</Text>}
      </View>
      {!!arabic && <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.25} style={[s.rowArabic, { color: colors.text }]}>{arabic}</Text>}
      {!!value && <Text maxFontSizeMultiplier={1.5} style={[s.rowValue, { color: colors.muted }]}>{value}</Text>}
      {right}
      {!!onPress && !right && <Icon name="chevron.right" size={12} color={colors.muted} weight="semibold" />}
      {!last && (
        <View pointerEvents="none" style={[s.rowSeparator, {
          backgroundColor: colors.separator,
          left: icon ? 58 : space.lg,
        }]} />
      )}
    </View>
  );
  if (!onPress) return inner;
  return (
    <Pressable
      onPress={() => { haptic('selection'); safePress(onPress); }}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, value].filter(Boolean).join(', ')}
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
  const { colors, resolvedTheme } = useStore();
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
      style={[s.segmented, { backgroundColor: colors.surface2 }]}>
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
  const { colors } = useStore();
  const [focused, setFocused] = useState(false);
  // Static colours, swapped on focus like UISearchBar. The old
  // version animated backgroundColor on the JS driver — a layout/
  // paint animation competing with the keyboard, i.e. jank. The
  // hairline border is always present so focus never shifts layout.
  return (
    <View style={[s.search, {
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
          style={({ pressed }) => [s.searchClear, pressed && { opacity: 0.5 }]}>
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
  const { colors, resolvedTheme } = useStore();
  return <View style={[s.card, surfaceStyle(colors, resolvedTheme), style]}>{children}</View>;
});

export const Chip = memo(function Chip({ label, active, onPress, accessibilityLabel }: {
  label: string; active?: boolean; onPress: () => void;
  /** When the visible label is a glyph/shorthand (∞, ×3, 5m) that
   *  screen readers pronounce badly or not at all. */
  accessibilityLabel?: string;
}) {
  const { colors } = useStore();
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

export const PrimaryButton = memo(function PrimaryButton({ label, onPress, icon, disabled, loading, style }: {
  label: string; onPress: () => void; icon?: string; disabled?: boolean; loading?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useStore();
  return (
    <PressScale onPress={onPress} haptic="light" busy={!!loading}
      accessibilityLabel={loading ? `${label}, loading` : label} disabled={disabled || loading}
      style={[s.primaryBtn, {
        backgroundColor: colors.primary, shadowColor: colors.primary,
        shadowOpacity: 0.22, ...shadow.button,
      }, style]}>
      {loading
        ? <ActivityIndicator color={colors.onPrimary} size="small" />
        : !!icon && <Icon name={icon} size={17} color={colors.onPrimary} weight="semibold" />}
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[s.primaryBtnLabel, { color: colors.onPrimary }]}>{label}</Text>
    </PressScale>
  );
});

export const SecondaryButton = memo(function SecondaryButton({ label, onPress, icon, disabled, style }: {
  label: string; onPress: () => void; icon?: string; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useStore();
  return (
    <PressScale onPress={onPress} haptic="light" accessibilityLabel={label} disabled={disabled}
      style={[s.secondaryBtn, { backgroundColor: colors.primarySoft, borderColor: colors.border }, style]}>
      {!!icon && <Icon name={icon} size={17} color={colors.primary} weight="semibold" />}
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[s.primaryBtnLabel, { color: colors.primary }]}>{label}</Text>
    </PressScale>
  );
});


/** Reciter medallion: elegant initial in a brand-tinted ring.
 *  No photos — none are licence-safe/stable for every reciter, and
 *  a medallion never breaks or expires. Colour is deterministic
 *  per reciter so each voice is recognisable at a glance. */
const RECITER_TINTS = ['#0A5C3F', '#7A5F1E', '#14532D', '#8A6D2F', '#0B6B4F', '#5B4A1F'];
export const ReciterAvatar = memo(function ReciterAvatar({ label, arabic, size = 40 }: {
  label: string; arabic?: string; size?: number;
}) {
  const { colors } = useStore();
  let hash = 0;
  for (const ch of label) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const tint = RECITER_TINTS[hash % RECITER_TINTS.length];
  const parts = label.replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  const initials = ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  return (
    <View accessible={false} style={{
      width: size, height: size, borderRadius: size / 2,
      backgroundColor: tint, borderWidth: 1.5, borderColor: colors.gold,
      alignItems: 'center', justifyContent: 'center',
    }}>
      <Text maxFontSizeMultiplier={1.1} style={{
        color: '#FFFFFF', fontSize: size * 0.36, fontWeight: '700', letterSpacing: 0.5,
      }}>{initials}</Text>
    </View>
  );
});

/** Hairline divider, optionally inset to align with row titles. */
export const Divider = memo(function Divider({ inset = 0 }: { inset?: number }) {
  const { colors } = useStore();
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
  const { colors } = useStore();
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
  const { colors } = useStore();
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
  const { colors } = useStore();
  return (
    <FadeIn style={s.center}>
      <View style={[s.emptyCircle, {
        backgroundColor: colors.primarySoft, borderColor: colors.border,
        borderWidth: StyleSheet.hairlineWidth,
      }]}>
        <Icon name={icon} size={42} color={colors.primary} weight="semibold" />
      </View>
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
  const { colors } = useStore();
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
  const { colors, resolvedTheme } = useStore();
  return (
    <View accessibilityRole="alert" style={[s.card, surfaceStyle(colors, resolvedTheme),
      { marginHorizontal: space.gutter, alignItems: 'center' }]}>
      <View style={[s.emptyCircle, { backgroundColor: colors.primarySoft, width: 72, height: 72, borderRadius: 36 }]}>
        <Icon name={icon} size={32} color={colors.muted} weight="semibold" />
      </View>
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
  const { colors } = useStore();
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
  header: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: space.gutter, paddingTop: space.sm, paddingBottom: 14 },
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: -0.6 },
  headerSub: { fontSize: 14, lineHeight: 19, marginTop: 2, letterSpacing: -0.1 },
  back: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    paddingHorizontal: space.lg, minHeight: 44, alignSelf: 'flex-start',
  },
  sectionHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline',
    paddingHorizontal: space.gutter, marginTop: space.xxl, marginBottom: space.sm,
  },
  sectionTitle: { fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase' },
  sectionAction: { fontSize: 15, lineHeight: 20, fontWeight: '600', letterSpacing: -0.1 },
  heroOuter: { borderRadius: radius.xl, ...shadow.hero },
  heroInner: { borderRadius: radius.xl, overflow: 'hidden', padding: space.xl },
  progressTrack: { overflow: 'hidden' },
  group: { marginHorizontal: space.gutter, borderRadius: radius.card },
  groupClip: { borderRadius: radius.card, overflow: 'hidden' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: 11, minHeight: 54,
  },
  rowIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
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
  emptyCircle: { width: 92, height: 92, borderRadius: 46, alignItems: 'center', justifyContent: 'center' },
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
