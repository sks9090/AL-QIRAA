import { currentLanguage, localeTag } from './i18n';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from './TText';
import {
  AppState, Platform, Pressable, StyleSheet, useWindowDimensions, View,
} from 'react-native';
import Reanimated, {
  cancelAnimation, Easing as REasing, useAnimatedStyle, useSharedValue,
  withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';
import AsyncStorage from './storage';
import { Accelerometer, Magnetometer } from 'expo-sensors';
import * as Location from 'expo-location';
import Svg, {
  Circle, Defs, G, Line, LinearGradient, Path, Polygon, RadialGradient,
  Rect, Stop, Text as SvgText,
} from 'react-native-svg';
import { useColors } from './store';
import { magvar } from 'magvar';
import { radius, space, type } from './theme';
import { Card, haptic, Icon, useReduceMotion } from './ui';

/* ------------------------------------------------------------------ */
/* Qibla compass — a real instrument dial, in the design language of  */
/* Muslim Pro / Pillars / Athan: the whole dial (degree ring,         */
/* cardinals, Kaaba marker at its true bearing) rotates under a      */
/* fixed gold needle + lubber mark at the top; turn until the Kaaba   */
/* sits under the needle, then it glows and buzzes. Bearing, live     */
/* heading and distance to Makkah read out underneath.                */
/*                                                                    */
/* Heading lives in a ref and drives the dial via Animated only —     */
/* magnetometer ticks never setState, so the SVG dial and the rest    */
/* of the screen are not re-rendered per reading. The only state      */
/* changes are `aligned` (on enter/leave, with hysteresis), `live`    */
/* (first reading), the 4Hz heading label and the picked theme. The   */
/* subscription runs only while `active`: screen focused AND compass  */
/* near the viewport.                                                 */
/* ------------------------------------------------------------------ */

const SIZE = 300;
const C = SIZE / 2;
const KAABA = { latitude: 21.4225, longitude: 39.8262 };
const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' });
/** Android rasterises SVG on the CPU per frame while the dial rotates;
 *  a 150-node gradient dial at 30fps is what made the compass lag.
 *  On Android the artwork is lite (fewer ticks/deco, flat fills — same
 *  designs, same colours) and the rotating layer is hardware-textured
 *  so rotation is GPU compositing, not a re-rasterise. */
const IS_ANDROID = Platform.OS === 'android';

const polar = (deg: number, r: number) => {
  const rad = (deg - 90) * (Math.PI / 180);
  return { x: C + r * Math.cos(rad), y: C + r * Math.sin(rad) };
};

const POINTS16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const point16 = (deg: number) => POINTS16[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
/** Normalise to [0, 360); NaN stays NaN so callers can reject it. */
const norm360 = (deg: number) => ((deg % 360) + 360) % 360;
/** Rounded bearing for display: 359.6° is 0°, never "360°". */
const roundDeg = (deg: number) => Math.round(norm360(deg)) % 360;

/** Where a heading came from, for the readout under the dial:
 *  'true' = OS true-north heading (declination already applied by the
 *  OS — applying ours again would double-correct), 'magnetic' = OS
 *  magnetic heading + our declination, 'sensor' = raw magnetometer
 *  fallback + our declination. */
type HeadingSource = 'true' | 'magnetic' | 'sensor';

/** Pick the true-north heading from an OS heading object.
 *  Prefer trueHeading whenever it is valid (>= 0): iOS and Android
 *  both report it declination-corrected, so it must NOT get our
 *  declination added. Only the magnetic heading gets
 *  true = magnetic + declination (east declination positive).
 *  Traps handled: -1 is the "no true heading" sentinel on both
 *  platforms, and expo-location on Android computes
 *  (magHeading + declination) % 360 with Kotlin's remainder, which
 *  goes NEGATIVE near north where declination is west (e.g. mag 2°
 *  in New York, declination -12.5°, arrives as trueHeading -10.5).
 *  The old code fell through to magHeading + declination = -10.5 and
 *  then dropped it as invalid, freezing the dial around north. */
function selectTrueHeading(
  trueHeading: number, magHeading: number, declination: number,
): { deg: number; source: HeadingSource } | null {
  if (Number.isFinite(trueHeading) && trueHeading >= 0) {
    return { deg: norm360(trueHeading), source: 'true' };
  }
  if (Number.isFinite(magHeading) && magHeading >= 0) {
    return { deg: norm360(magHeading + declination), source: 'magnetic' };
  }
  // Android's negative-remainder true heading with no usable magnetic
  // value: -10.5 means 349.5. (-1 exactly is the sentinel, not 359.)
  if (Number.isFinite(trueHeading) && trueHeading < 0
    && trueHeading !== -1 && trueHeading > -360) {
    return { deg: norm360(trueHeading), source: 'true' };
  }
  return null;
}

/** expo Accelerometer sign differs by platform (verified in the
 *  native sources): Android forwards the raw sensor / g, so a phone
 *  flat face-up reads z = +1; iOS forwards CoreMotion, flat face-up
 *  z = -1. Multiplying by this gives the world "up" vector in device
 *  axes (x right, y toward the top edge, z out of the screen). */
const ACCEL_UP_SIGN = Platform.OS === 'ios' ? -1 : 1;

/** Tilt-compensated magnetic heading from the raw field + gravity.
 *  The flat-only atan2(-x, y) is badly wrong at a natural reading
 *  tilt where the field dips steeply (Dublin dip ~66°: tilting the
 *  top edge down 40° facing east reads ~65° off) — that is a compass
 *  pointing NE when it should point ESE. Standard construction:
 *  east = normalize(field x up), north = up x east, and the heading
 *  of the top edge is atan2 of its east/north components. Reduces to
 *  atan2(-x, y) exactly when flat. Null when degenerate (phone near
 *  vertical, or no usable gravity/field). */
function tiltCompensatedHeading(
  m: { x: number; y: number; z: number },
  accel: { x: number; y: number; z: number },
): number | null {
  const am = Math.hypot(accel.x, accel.y, accel.z);
  if (!Number.isFinite(am) || am < 0.5 || am > 1.5) return null;
  const ux = ACCEL_UP_SIGN * accel.x / am;
  const uy = ACCEL_UP_SIGN * accel.y / am;
  const uz = ACCEL_UP_SIGN * accel.z / am;
  // east = m x up
  let ex = m.y * uz - m.z * uy;
  let ey = m.z * ux - m.x * uz;
  let ez = m.x * uy - m.y * ux;
  const em = Math.hypot(ex, ey, ez);
  if (!Number.isFinite(em) || em < 1) return null;
  ex /= em; ey /= em; ez /= em;
  // north = up x east; only its y component is needed
  const ny = uz * ex - ux * ez;
  return norm360(Math.atan2(ey, ny) * (180 / Math.PI));
}

function distanceKm(a: { latitude: number; longitude: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (KAABA.latitude - a.latitude) * rad;
  const dLng = (KAABA.longitude - a.longitude) * rad;
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(KAABA.latitude * rad) * Math.sin(dLng / 2) ** 2;
  // Clamp against float error past the antipode (asin(>1) = NaN).
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, Math.max(0, s))));
}

/* ------------------------------------------------------------------ */
/* Themes. Each is a different instrument, not a palette swap: bezel  */
/* metal, face material, tick density, numeral style, cardinal        */
/* treatment, centre motif, decorative ring and needle shape all     */
/* change. Ids emerald/midnight/ivory/slate are the previously        */
/* persisted ones, so an existing choice carries over.                */
/* ------------------------------------------------------------------ */

type CompassThemeId = 'emerald' | 'midnight' | 'ivory' | 'slate' | 'brass' | 'desert';
type Motif = 'star8' | 'crescent' | 'rose' | 'minimal' | 'sunburst' | 'zellige';
type DecoRing = 'dots' | 'stars' | 'double' | 'none' | 'rivets' | 'diamonds';

interface CompassTheme {
  id: CompassThemeId; label: string;
  bezel: [string, string, string];      // metal gradient stops
  face: [string, string];               // face radial gradient (centre, edge)
  tickMajor: string; tickMinor: string;
  numeral: string; cardinal: string; north: string; inter: string;
  motif: Motif; motifColor: string; ring: DecoRing; ringColor: string;
  needle: string; needleEdge: string; needleStyle: 'sword' | 'ornate' | 'simple';
  medallion: string; medallionRing: string;
  tickStep: number;                     // degrees between minor ticks
  numerals: boolean; intercardinals: boolean; serif: boolean;
  screws: boolean; swatch: string;
}

const COMPASS_THEMES: CompassTheme[] = [
  { // Deep emerald enamel, gilt engraving, pointed-arch medallion.
    id: 'emerald', label: 'Emerald',
    bezel: ['#E7CE8B', '#B08A2E', '#7A5C1C'], face: ['#0E5C3A', '#06301F'],
    tickMajor: '#E3C878', tickMinor: '#2E7D57',
    numeral: '#CDE8D8', cardinal: '#EAF6EF', north: '#E3C878', inter: '#7FB894',
    motif: 'star8', motifColor: '#D3AC55', ring: 'dots', ringColor: '#D3AC55',
    needle: '#E3C878', needleEdge: '#8A6A20', needleStyle: 'sword',
    medallion: '#052A1B', medallionRing: '#E3C878',
    tickStep: 2, numerals: true, intercardinals: true, serif: false,
    screws: false, swatch: '#0A4A2F',
  },
  { // Midnight gold: near-black blue, crescent centre.
    id: 'midnight', label: 'Midnight',
    bezel: ['#5A6B84', '#2A3648', '#141D2B'], face: ['#14233C', '#070D1A'],
    tickMajor: '#E3C878', tickMinor: '#3D5478',
    numeral: '#A9BEE0', cardinal: '#E8EEF9', north: '#E3C878', inter: '#6E86AD',
    motif: 'crescent', motifColor: '#E3C878', ring: 'stars', ringColor: '#C9D8F2',
    needle: '#E3C878', needleEdge: '#8A6A20', needleStyle: 'sword',
    medallion: '#0A1626', medallionRing: '#E3C878',
    tickStep: 2, numerals: true, intercardinals: true, serif: false,
    screws: false, swatch: '#0D1B30',
  },
  { // Classic: ivory enamel in a screwed brass case, serif numerals,
    // compass-rose centre — the pocket-compass instrument.
    id: 'ivory', label: 'Classic',
    bezel: ['#F0DDA6', '#C29B3F', '#8A6A20'], face: ['#FFFDF4', '#F1E6CB'],
    tickMajor: '#5C4A1E', tickMinor: '#C9B586',
    numeral: '#7A6434', cardinal: '#3E3319', north: '#087A4B', inter: '#A08B57',
    motif: 'rose', motifColor: '#B08A2E', ring: 'double', ringColor: '#C9B586',
    needle: '#087A4B', needleEdge: '#054A2E', needleStyle: 'ornate',
    medallion: '#FFFDF4', medallionRing: '#B08A2E',
    tickStep: 2, numerals: true, intercardinals: true, serif: true,
    screws: true, swatch: '#F3EAD2',
  },
  { // Minimal slate: matte, sparse ticks, no numerals, flat needle.
    id: 'slate', label: 'Slate',
    bezel: ['#4A5560', '#2C343D', '#1B2129'], face: ['#242D36', '#171E26'],
    tickMajor: '#D7E1EA', tickMinor: '#46525E',
    numeral: '#93A3B1', cardinal: '#E6EDF3', north: '#7FD8B2', inter: '#93A3B1',
    motif: 'minimal', motifColor: '#46525E', ring: 'none', ringColor: '#46525E',
    needle: '#7FD8B2', needleEdge: '#3E8A68', needleStyle: 'simple',
    medallion: '#171E26', medallionRing: '#7FD8B2',
    tickStep: 10, numerals: false, intercardinals: false, serif: false,
    screws: false, swatch: '#232C35',
  },
  { // Antique brass: aged metal face, engraved ticks, sunburst centre,
    // riveted bezel — an astrolabe-flavoured instrument.
    id: 'brass', label: 'Brass',
    bezel: ['#8A6A34', '#5E451C', '#3A2B10'], face: ['#C8A24E', '#8F6F28'],
    tickMajor: '#3A2B10', tickMinor: '#7A5C22',
    numeral: '#4A3714', cardinal: '#2E2108', north: '#7A1E12', inter: '#6B521F',
    motif: 'sunburst', motifColor: '#5E451C', ring: 'rivets', ringColor: '#3A2B10',
    needle: '#7A1E12', needleEdge: '#4A1008', needleStyle: 'ornate',
    medallion: '#E8CE8E', medallionRing: '#5E451C',
    tickStep: 5, numerals: true, intercardinals: true, serif: true,
    screws: true, swatch: '#A8842F',
  },
  { // Desert: sand parchment, terracotta, zellige diamond ring.
    id: 'desert', label: 'Desert',
    bezel: ['#C98A5A', '#9A5C34', '#6E3E20'], face: ['#F7E8CE', '#EAD3A8'],
    tickMajor: '#8A4A24', tickMinor: '#D3AC7E',
    numeral: '#9A6A3C', cardinal: '#5E3A1A', north: '#B3402E', inter: '#B98A57',
    motif: 'zellige', motifColor: '#B3402E', ring: 'diamonds', ringColor: '#B3402E',
    needle: '#B3402E', needleEdge: '#7A2A1E', needleStyle: 'sword',
    medallion: '#FFF6E2', medallionRing: '#B3402E',
    tickStep: 5, numerals: true, intercardinals: false, serif: true,
    screws: false, swatch: '#EAD3A8',
  },
];

/* ------------------------------------------------------------------ */
/* Dial artwork (static SVG — memoised, never re-rendered per tick)   */
/* ------------------------------------------------------------------ */

const KaabaGlyph = memo(function KaabaGlyph({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  // Isometric Kaaba: black cube, gold hizam band, gold door.
  return (
    <G transform={`translate(${x} ${y}) scale(${scale})`}>
      <Polygon points="-11,-4 0,-10 11,-4 0,2" fill="#3A3A3A" />
      <Polygon points="-11,-4 0,2 0,13 -11,7" fill="#111111" />
      <Polygon points="11,-4 0,2 0,13 11,7" fill="#262626" />
      <Polygon points="-11,-1 0,5 0,8.5 -11,2.5" fill="#D3AC55" />
      <Polygon points="11,-1 0,5 0,8.5 11,2.5" fill="#B08A2E" />
      <Polygon points="-6.5,4.5 -3.5,6.2 -3.5,11 -6.5,9.3" fill="#E3C878" />
    </G>
  );
});

function CentreMotif({ theme }: { theme: CompassTheme }) {
  const col = theme.motifColor;
  switch (theme.motif) {
    case 'star8':
    case 'zellige':
    case 'sunburst':
      return (
        <G>
          {Array.from({ length: IS_ANDROID ? 12 : 24 }, (_, i) => {
            const a = i * (IS_ANDROID ? 30 : 15), inner = polar(a, 13), outer = polar(a, i % 2 === 0 ? 40 : 28);
            return <Line key={i} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y}
              stroke={col} strokeWidth={i % 2 === 0 ? 2 : 1.2} opacity={0.75} />;
          })}
          <Circle cx={C} cy={C} r={44} fill="none" stroke={col} strokeWidth={1} opacity={0.6} />
        </G>
      );
    default:
      return <Circle cx={C} cy={C} r={36} fill="none" stroke={col} strokeWidth={1} opacity={0.8} />;
  }
}

function DecoRingArt({ theme }: { theme: CompassTheme }) {
  const col = theme.ringColor;
  switch (theme.ring) {
    case 'dots':
      return <G>{Array.from({ length: IS_ANDROID ? 24 : 48 }, (_, i) => {
        const p = polar(i * (IS_ANDROID ? 15 : 7.5), 76);
        return <Circle key={i} cx={p.x} cy={p.y} r={i % 4 === 0 ? 2 : 1.2} fill={col} opacity={0.65} />;
      })}</G>;
    case 'stars': {
      // Deterministic starfield (seeded by index, stable across renders).
      const stars = Array.from({ length: IS_ANDROID ? 28 : 56 }, (_, i) => {
        const a = (i * 137.5) % 360, r = 52 + ((i * 53) % 62);
        const p = polar(a, r);
        return <Circle key={i} cx={p.x} cy={p.y} r={i % 7 === 0 ? 1.9 : 1.1} fill={col} opacity={0.25 + (i % 5) * 0.13} />;
      });
      return <G>{stars}</G>;
    }
    case 'double':
      return (
        <G>
          <Circle cx={C} cy={C} r={78} fill="none" stroke={col} strokeWidth={1.2} />
          <Circle cx={C} cy={C} r={74} fill="none" stroke={col} strokeWidth={0.7} />
        </G>
      );
    case 'rivets':
      return <G>{Array.from({ length: 12 }, (_, i) => {
        const p = polar(i * 30 + 15, 76);
        return (
          <G key={i}>
            <Circle cx={p.x} cy={p.y} r={3.2} fill={col} opacity={0.85} />
            <Circle cx={p.x - 1} cy={p.y - 1} r={1.1} fill="#E8CE8E" opacity={0.9} />
          </G>
        );
      })}</G>;
    case 'diamonds':
      return <G>{Array.from({ length: IS_ANDROID ? 12 : 24 }, (_, i) => i).filter(i => i % 6 !== 0).map(i => {
        const step = IS_ANDROID ? 30 : 15;
        const p = polar(i * step, 76);
        return <Polygon key={i} transform={`rotate(${i * step} ${p.x} ${p.y})`}
          points={`${p.x},${p.y - 5} ${p.x + 3.4},${p.y} ${p.x},${p.y + 5} ${p.x - 3.4},${p.y}`}
          fill={i % 2 === 0 ? col : 'none'} stroke={col} strokeWidth={1} opacity={0.75} />;
      })}</G>;
    default:
      return null;
  }
}

const CompassDial = memo(function CompassDial({ theme, qibla, aligned }: {
  theme: CompassTheme; qibla: number | null; aligned: boolean;
}) {
  const font = theme.serif ? SERIF : undefined;
  const ticks = [];
  for (let deg = 0; deg < 360; deg += IS_ANDROID ? Math.max(theme.tickStep, 10) : theme.tickStep) {
    const major = deg % 30 === 0, medium = deg % 10 === 0;
    const len = major ? 15 : medium ? 10 : 5.5;
    const a = polar(deg, 133), b = polar(deg, 133 - len);
    ticks.push(
      <Line key={deg} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
        stroke={major || medium ? theme.tickMajor : theme.tickMinor}
        strokeWidth={major ? 2.6 : medium ? 1.6 : 1}
        opacity={major ? 1 : medium ? 0.85 : 0.7} />,
    );
  }
  const numerals = theme.numerals
    ? Array.from({ length: 12 }, (_, i) => i * 30).map(deg => {
        const p = polar(deg, 107);
        return (
          <SvgText key={deg} x={p.x} y={p.y} fill={theme.numeral} fontSize={11.5}
            fontWeight="600" fontFamily={font} textAnchor="middle"
            transform={`rotate(${deg} ${p.x} ${p.y})`} dy={4}>
            {deg}
          </SvgText>
        );
      })
    : null;
  const cardinal = (label: string, deg: number, size: number, color: string, weight = '700') => {
    const p = polar(deg, 86);
    return (
      <SvgText key={label} x={p.x} y={p.y} fill={color} fontSize={size} fontWeight={weight}
        fontFamily={font} textAnchor="middle" transform={`rotate(${deg} ${p.x} ${p.y})`} dy={size * 0.36}>
        {label}
      </SvgText>
    );
  };
  const kaabaPos = qibla !== null ? polar(qibla, 102) : null;
  const kaabaTip = qibla !== null ? polar(qibla, 128) : null;
  const kaabaL = qibla !== null ? polar(qibla - 7, 116) : null;
  const kaabaR = qibla !== null ? polar(qibla + 7, 116) : null;
  const northTip = polar(0, 133), northL = polar(-4.5, 118), northR = polar(4.5, 118);

  return (
    <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
      {!IS_ANDROID && (
      <Defs>
        <LinearGradient id="bezel" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={theme.bezel[0]} />
          <Stop offset="0.55" stopColor={theme.bezel[1]} />
          <Stop offset="1" stopColor={theme.bezel[2]} />
        </LinearGradient>
        <RadialGradient id="face" cx="0.5" cy="0.42" r="0.75">
          <Stop offset="0" stopColor={theme.face[0]} />
          <Stop offset="1" stopColor={theme.face[1]} />
        </RadialGradient>
      </Defs>
      )}

      {/* Case + face */}
      <Circle cx={C} cy={C} r={149} fill={IS_ANDROID ? theme.bezel[1] : 'url(#bezel)'} />
      <Circle cx={C} cy={C} r={149} fill="none" stroke={theme.bezel[2]} strokeWidth={1} />
      <Circle cx={C} cy={C} r={140} fill="none" stroke={theme.bezel[0]} strokeWidth={1.4} opacity={0.8} />
      <Circle cx={C} cy={C} r={137} fill={IS_ANDROID ? theme.face[0] : 'url(#face)'} />
      <Circle cx={C} cy={C} r={137} fill="none" stroke={theme.bezel[2]} strokeWidth={1.6} opacity={0.55} />
      {theme.screws && !IS_ANDROID && [45, 135, 225, 315].map(deg => {
        const p = polar(deg, 143.5);
        return (
          <G key={deg}>
            <Circle cx={p.x} cy={p.y} r={3.6} fill={theme.bezel[1]} stroke={theme.bezel[2]} strokeWidth={0.8} />
            <Line x1={p.x - 2.4} y1={p.y} x2={p.x + 2.4} y2={p.y} stroke={theme.bezel[2]}
              strokeWidth={1.1} transform={`rotate(${deg + 30} ${p.x} ${p.y})`} />
          </G>
        );
      })}

      <DecoRingArt theme={theme} />
      <CentreMotif theme={theme} />

      {/* Degree ring + numerals + cardinals */}
      {ticks}
      <Circle cx={C} cy={C} r={133} fill="none" stroke={theme.tickMajor} strokeWidth={0.8} opacity={0.5} />
      <Circle cx={C} cy={C} r={117} fill="none" stroke={theme.tickMinor} strokeWidth={0.8} opacity={0.55} />
      {numerals}
      {/* North fleur/triangle */}
      <Polygon points={`${northTip.x},${northTip.y} ${northL.x},${northL.y} ${northR.x},${northR.y}`}
        fill={theme.north} />
      {cardinal('N', 0, 21, theme.north)}
      {cardinal('E', 90, 18, theme.cardinal)}
      {cardinal('S', 180, 18, theme.cardinal)}
      {cardinal('W', 270, 18, theme.cardinal)}
      {theme.intercardinals && <>
        {cardinal('NE', 45, 12, theme.inter, '600')}
        {cardinal('SE', 135, 12, theme.inter, '600')}
        {cardinal('SW', 225, 12, theme.inter, '600')}
        {cardinal('NW', 315, 12, theme.inter, '600')}
      </>}

      {/* Kaaba marker at its true bearing on the dial */}
      {kaabaPos && kaabaTip && kaabaL && kaabaR && (
        <G>
          {/* Gold arrow, centre to Kaaba: the one line that matters.
              Turn until it points straight up, under the needle. */}
          <Line x1={C} y1={C} x2={kaabaPos.x} y2={kaabaPos.y}
            stroke={theme.medallionRing} strokeWidth={aligned ? 5 : 4}
            strokeLinecap="round" opacity={0.95} />
          {aligned && <Circle cx={kaabaPos.x} cy={kaabaPos.y} r={32} fill={theme.medallionRing} opacity={0.3} />}
          <Polygon points={`${kaabaTip.x},${kaabaTip.y} ${kaabaL.x},${kaabaL.y} ${kaabaR.x},${kaabaR.y}`}
            fill={theme.medallionRing} />
          <Circle cx={kaabaPos.x} cy={kaabaPos.y} r={27}
            fill={theme.medallion} stroke={theme.medallionRing} strokeWidth={aligned ? 3.5 : 2.5} />
          <KaabaGlyph x={kaabaPos.x} y={kaabaPos.y - 1} scale={1.35} />
        </G>
      )}
    </Svg>
  );
});

/** Fixed needle + lubber mark (does not rotate — the dial turns under it). */
const FixedNeedle = memo(function FixedNeedle({ theme, aligned, alignedColor }: {
  theme: CompassTheme; aligned: boolean; alignedColor: string;
}) {
  const col = aligned ? alignedColor : theme.needle;
  const edge = aligned ? alignedColor : theme.needleEdge;
  return (
    <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} style={StyleSheet.absoluteFill}>
      {/* Lubber mark at the top of the case */}
      <Polygon points={`${C},4 ${C - 9},20 ${C + 9},20`} fill={col} stroke={edge} strokeWidth={1} />
      {theme.needleStyle === 'simple' ? (
        <G>
          <Line x1={C} y1={C + 34} x2={C} y2={C - 64} stroke={col} strokeWidth={3} strokeLinecap="round" />
          <Polygon points={`${C},${C - 76} ${C - 7},${C - 58} ${C + 7},${C - 58}`} fill={col} />
        </G>
      ) : (
        <G>
          {/* Sword needle: split light/shade halves, counterweight tail */}
          <Polygon points={`${C},${C - 74} ${C - 6.5},${C} ${C},${C - 6}`} fill={col} />
          <Polygon points={`${C},${C - 74} ${C + 6.5},${C} ${C},${C - 6}`} fill={edge} />
          <Polygon points={`${C - 5},${C} ${C + 5},${C} ${C},${C + 40}`} fill={edge} opacity={0.85} />
          {theme.needleStyle === 'ornate' && (
            <Circle cx={C} cy={C + 34} r={8} fill="none" stroke={col} strokeWidth={3} />
          )}
        </G>
      )}
      {/* Hub */}
      <Circle cx={C} cy={C} r={10} fill={theme.bezel[1]} stroke={theme.bezel[2]} strokeWidth={1.2} />
      <Circle cx={C} cy={C} r={4} fill={col} />
      <Circle cx={C - 3} cy={C - 3.5} r={2} fill="#FFFFFF" opacity={0.55} />
    </Svg>
  );
});

/** Mini dial preview for the theme picker — a real thumbnail, not a swatch. */
const ThemeThumb = memo(function ThemeThumb({ theme }: { theme: CompassTheme }) {
  const c = 22;
  const p = (deg: number, r: number) => {
    const rad = (deg - 90) * (Math.PI / 180);
    return { x: c + r * Math.cos(rad), y: c + r * Math.sin(rad) };
  };
  return (
    <Svg width={44} height={44} viewBox="0 0 44 44">
      <Circle cx={c} cy={c} r={21} fill={theme.bezel[1]} />
      <Circle cx={c} cy={c} r={18.5} fill={theme.face[0]} />
      {Array.from({ length: 24 }, (_, i) => {
        const a = p(i * 15, 17.5), b = p(i * 15, i % 6 === 0 ? 13.5 : 15.5);
        return <Line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
          stroke={i % 6 === 0 ? theme.tickMajor : theme.tickMinor} strokeWidth={1} />;
      })}
      <Polygon points={`${c},${c - 12} ${c - 3},${c} ${c + 3},${c}`} fill={theme.needle} />
      <Circle cx={c} cy={c} r={2.6} fill={theme.bezel[1]} stroke={theme.bezel[2]} strokeWidth={0.7} />
      <Circle cx={p(50, 12.5).x} cy={p(50, 12.5).y} r={3.4} fill="#111111" stroke={theme.medallionRing} strokeWidth={1} />
    </Svg>
  );
});

/* ------------------------------------------------------------------ */

export const QiblaCompass = memo(function QiblaCompass({ qibla, city, active, coords }: {
  qibla: number | null; city: string; active: boolean;
  coords?: { latitude: number; longitude: number } | null;
}) {
  const colors = useColors();
  const reducedMotion = useReduceMotion();
  const { width } = useWindowDimensions();
  // The dial artwork is drawn at 300pt; scale it to the card's inner
  // width so it never overflows small phones (300 + gutters + card
  // padding is wider than a 320pt screen).
  const dialSize = Math.max(220, Math.min(SIZE, width - space.gutter * 2 - space.xl * 2));
  const dialScale = dialSize / SIZE;
  const [aligned, setAligned] = useState(false);
  const [live, setLive] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  // OS compass calibration level 0 (none) .. 3 (high); null when the
  // source does not report one (raw-sensor fallback).
  const [headingAccuracy, setHeadingAccuracy] = useState<number | null>(null);
  const [headingSource, setHeadingSource] = useState<HeadingSource | null>(null);
  const lowAccuracy = headingAccuracy !== null && headingAccuracy <= 1;
  // A NaN bearing (invalid coords upstream) must read as "unknown",
  // never render "NaN°" or place the Kaaba marker at NaN coordinates.
  const qiblaDeg = qibla !== null && Number.isFinite(qibla) ? norm360(qibla) : null;
  const [themeId, setThemeId] = useState<CompassThemeId>('emerald');
  const [headingLabel, setHeadingLabel] = useState<number | null>(null);
  // Sensors must not run while backgrounded: tab focus + scroll
  // visibility stay true then, so gate on AppState as well.
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change',
      state => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);
  const sensorsActive = active && appActive;
  const dialSpin = useSharedValue(0);
  const glow = useSharedValue(0);
  const currentAngle = useRef(0);
  const headingRef = useRef<number | null>(null);
  const smoothRef = useRef<{ x: number; y: number } | null>(null);
  const lastTickRef = useRef(0);
  const labelAtRef = useRef(0);
  const labelValueRef = useRef<number | null>(null);
  const unavailableRef = useRef(false);
  const accuracyRef = useRef<number | null>(null);
  const sourceRef = useRef<HeadingSource | null>(null);
  const alignedRef = useRef(false);
  const liveRef = useRef(false);
  const qiblaRef = useRef(qiblaDeg);
  qiblaRef.current = qiblaDeg;
  // Magnetic declination (WMM2025): true = magnetic + declination.
  // Dublin -1.1, New York -12.5, Sydney +12.8 — uncorrected magnetic
  // heading points the wrong way by that much.
  const declination = useMemo(() => (
    coords && Number.isFinite(coords.latitude) && Number.isFinite(coords.longitude)
      && Math.abs(coords.latitude) <= 90 && Math.abs(coords.longitude) <= 180
      ? (() => { try { const d = magvar(coords.latitude, coords.longitude); return Number.isFinite(d) ? d : 0; } catch { return 0; } })()
      : 0
  ), [coords]);
  const declinationRef = useRef(declination);
  declinationRef.current = declination;
  const themePickedRef = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem('alqiraa:compassTheme').then(v => {
      // A pick made before storage answered wins over the stored value.
      if (!themePickedRef.current && v && COMPASS_THEMES.some(x => x.id === v)) {
        setThemeId(v as CompassThemeId);
      }
    }).catch(() => {});
  }, []);
  const pickTheme = useCallback((id: CompassThemeId) => {
    haptic('selection');
    themePickedRef.current = true;
    setThemeId(id);
    AsyncStorage.setItem('alqiraa:compassTheme', id).catch(() => {});
  }, []);

  const theme = COMPASS_THEMES.find(x => x.id === themeId) ?? COMPASS_THEMES[0];

  // Reanimated: rotation interpolates on the UI thread between sensor
  // ticks, so the dial glides at display rate (60/120Hz) instead of
  // stepping at sensor rate — no React re-render per reading.
  const dialStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${dialSpin.value}deg` }],
  }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));

  // Alignment glow breathes gently while locked on (native driver).
  // It must not keep looping while the compass is off-screen.
  useEffect(() => {
    if (!aligned || !sensorsActive) { cancelAnimation(glow); glow.value = withTiming(0, { duration: 200 }); return; }
    // Android: a breathing full-dial ring is a large-area opacity
    // animation over the rotating dial — static glow, same signal.
    if (reducedMotion || IS_ANDROID) { glow.value = withTiming(0.7, { duration: 200 }); return; }
    glow.value = withRepeat(withSequence(
      withTiming(1, { duration: 800, easing: REasing.inOut(REasing.ease) }),
      withTiming(0.35, { duration: 800, easing: REasing.inOut(REasing.ease) }),
    ), -1, false);
    return () => cancelAnimation(glow);
  }, [aligned, sensorsActive, glow, reducedMotion]);

  /** Aim the dial. Butter-smooth = three things together:
   *  1. the raw magnetometer vector is low-pass filtered (circular
   *     smoothing on the unit vector, so 359°→0° never swings round),
   *  2. the dial rotation is set directly on the native driver every
   *     sensor tick (~30fps) — no spring retargeting, which lagged
   *     and juddered, and no React state per tick,
   *  3. a tiny deadband so a still phone is perfectly still.
   *  The dial turns by -heading, so the Kaaba marker (drawn at the
   *  qibla bearing) reaches the fixed needle exactly when you face it. */
  const applyHeading = useCallback((deg: number) => {
    if (!Number.isFinite(deg)) return;
    const q = qiblaRef.current;
    const target = -deg;
    const delta = ((target - currentAngle.current + 540) % 360) - 180;
    if (Math.abs(delta) > 0.05) {
      currentAngle.current += delta;
      // UI-thread glide to the new heading over ~90ms: sensor ticks
      // (~60Hz) never show as steps, and a still phone stays still.
      dialSpin.value = withTiming(currentAngle.current, {
        duration: 90, easing: REasing.out(REasing.quad),
      });
    }
    const diff = q === null ? 180 : Math.abs((((q - deg) + 540) % 360) - 180);
    const isAligned = q !== null && headingRef.current !== null
      && (alignedRef.current ? diff < 7 : diff < 5);
    if (isAligned !== alignedRef.current) {
      alignedRef.current = isAligned;
      setAligned(isAligned);
      if (isAligned) haptic('success');
    }
    // Heading readout at 4Hz — lively, but not a re-render storm.
    const now = Date.now();
    if (now - labelAtRef.current > 250) {
      const rounded = roundDeg(deg);
      const jump = labelValueRef.current === null ? 999
        : Math.abs(((rounded - labelValueRef.current + 540) % 360) - 180);
      if (jump >= 2 || now - labelAtRef.current > 1000) {
        labelAtRef.current = now;
        labelValueRef.current = rounded;
        setHeadingLabel(rounded);
      }
    }
  }, [dialSpin]);

  useEffect(() => {
    if (qiblaDeg !== null && headingRef.current !== null) {
      applyHeading(headingRef.current);
    }
  }, [qiblaDeg, applyHeading]);

  useEffect(() => {
    if (!sensorsActive) {
      // Sensor is off: nothing on screen may keep claiming a live
      // heading or an alignment lock from before it stopped.
      alignedRef.current = false;
      setAligned(false);
      liveRef.current = false;
      setLive(false);
      setHeadingLabel(null);
      labelValueRef.current = null;
      labelAtRef.current = 0;
      headingRef.current = null;
      smoothRef.current = null;
      accuracyRef.current = null;
      setHeadingAccuracy(null);
      sourceRef.current = null;
      setHeadingSource(null);
      return;
    }
    let cancelled = false;
    let magSub: { remove: () => void } | undefined;
    let accelSub: { remove: () => void } | undefined;
    let headingSub: { remove: () => void } | undefined;
    let osHeadingSeen = false;
    let accel: { x: number; y: number; z: number } | null = null;
    unavailableRef.current = false;
    setUnavailable(false);

    const onHeading = (rawDeg: number, source: HeadingSource, accuracy: number | null) => {
      if (cancelled || !Number.isFinite(rawDeg)) return;
      if (source !== sourceRef.current) { sourceRef.current = source; setHeadingSource(source); }
      if (accuracy !== accuracyRef.current) { accuracyRef.current = accuracy; setHeadingAccuracy(accuracy); }
      const deg = norm360(rawDeg);
      // Circular low-pass on the unit vector (359° -> 0° never swings
      // the long way round). Time-constant ~140ms: fast enough to
      // track a turn, slow enough to erase sensor jitter.
      const rad = deg * (Math.PI / 180);
      const ux = Math.sin(rad); const uy = Math.cos(rad);
      const now = Date.now();
      const dt = Math.min(200, Math.max(1, now - lastTickRef.current));
      lastTickRef.current = now;
      const prev = smoothRef.current;
      if (!prev) {
        smoothRef.current = { x: ux, y: uy };
      } else {
        const alpha = 1 - Math.exp(-dt / 100);
        const sx = prev.x + (ux - prev.x) * alpha;
        const sy = prev.y + (uy - prev.y) * alpha;
        const sm = Math.hypot(sx, sy) || 1;
        smoothRef.current = { x: sx / sm, y: sy / sm };
      }
      const smoothed = norm360(
        Math.atan2(smoothRef.current.x, smoothRef.current.y) * (180 / Math.PI));
      headingRef.current = smoothed;
      if (!liveRef.current) { liveRef.current = true; setLive(true); }
      if (unavailableRef.current) { unavailableRef.current = false; setUnavailable(false); }
      applyHeading(smoothed);
    };

    const stopSensorFallback = () => {
      magSub?.remove(); magSub = undefined;
      accelSub?.remove(); accelSub = undefined;
    };

    let magStarting = false;
    const startMagnetometer = () => {
      if (cancelled || magSub || magStarting || osHeadingSeen) return;
      magStarting = true;
      Magnetometer.isAvailableAsync().then(ok => {
        // The OS heading may have arrived while availability was
        // being checked; starting now would leave two sources
        // fighting over the dial (they differ by tilt/declination).
        magStarting = false;
        if (cancelled || osHeadingSeen || magSub) return;
        if (!ok) { unavailableRef.current = true; setUnavailable(true); return; }
        // Gravity for tilt compensation; if it never arrives the
        // flat-only formula below still works with the phone flat.
        Accelerometer.setUpdateInterval(33);
        accelSub = Accelerometer.addListener(a => {
          if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(a.z)) return;
          accel = accel === null ? { x: a.x, y: a.y, z: a.z } : {
            x: accel.x + (a.x - accel.x) * 0.3,
            y: accel.y + (a.y - accel.y) * 0.3,
            z: accel.z + (a.z - accel.z) * 0.3,
          };
        });
        Magnetometer.setUpdateInterval(33);
        magSub = Magnetometer.addListener(({ x, y, z }) => {
          if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
          if (Math.hypot(x, y, z) < 1) return;
          // Phone axes: x right, y toward the top edge. Flat, the
          // heading of the top edge is atan2(-x, y) (the previous
          // atan2(y, x) was 90 degrees out — facing north read 90);
          // tilted, only the tilt-compensated form stays true.
          const tilted = accel ? tiltCompensatedHeading({ x, y, z }, accel) : null;
          const magnetic = tilted ?? Math.atan2(-x, y) * (180 / Math.PI);
          onHeading(magnetic + declinationRef.current, 'sensor', null);
        });
      }).catch(() => { if (!cancelled) { unavailableRef.current = true; setUnavailable(true); } });
    };

    // Preferred source: the OS heading (tilt-compensated, and true
    // north — declination applied — when location permission is
    // already granted). Never prompt for permission just to show a
    // compass: without it, fall back to the raw magnetometer +
    // accelerometer (tilt-compensated, declination added by us).
    Location.getForegroundPermissionsAsync().then(async perm => {
      if (cancelled) return;
      if (!perm.granted) { startMagnetometer(); return; }
      try {
        headingSub = await Location.watchHeadingAsync(h => {
          const picked = selectTrueHeading(h.trueHeading, h.magHeading, declinationRef.current);
          if (!picked) return;
          osHeadingSeen = true;
          // One source only: if the magnetometer fallback already
          // started, stop it — the two disagree and would fight
          // over the dial.
          stopSensorFallback();
          const accuracy = Number.isFinite(h.accuracy)
            ? Math.max(0, Math.min(3, Math.round(h.accuracy))) : null;
          onHeading(picked.deg, picked.source, accuracy);
        });
        if (cancelled) { headingSub.remove(); headingSub = undefined; return; }
        // Some devices accept the watch but never deliver (no
        // compass hardware behind the location stack): fall back.
        setTimeout(() => {
          if (!cancelled && !osHeadingSeen) startMagnetometer();
        }, 2500);
      } catch {
        startMagnetometer();
      }
    }).catch(startMagnetometer);

    return () => {
      cancelled = true;
      stopSensorFallback();
      headingSub?.remove();
    };
  }, [sensorsActive, applyHeading]);

  const dist = coords && Number.isFinite(coords.latitude)
    && Number.isFinite(coords.longitude)
    && Math.abs(coords.latitude) <= 90 && Math.abs(coords.longitude) <= 180
    ? distanceKm(coords) : null;
  // Signed degrees to turn: positive = turn right (clockwise).
  const turnDeg = live && headingLabel !== null && qiblaDeg !== null
    ? Math.round((((qiblaDeg - headingLabel) + 540) % 360) - 180) : null;
  const distLabel = dist === null || !Number.isFinite(dist) ? '—'
    : dist >= 100 ? `${Math.round(dist).toLocaleString(localeTag(currentLanguage()))} km`
    : `${dist.toFixed(1)} km`;

  return (
    <Card style={s.compassCard}>
      {aligned ? (
        <View style={[s.guidePill, { backgroundColor: colors.primary }]}>
          <Icon name="checkmark.circle.fill" size={22} color={colors.onPrimary} />
          <Text style={[s.guideText, { color: colors.onPrimary }]}>You are facing the Qibla</Text>
        </View>
      ) : turnDeg !== null && turnDeg !== 0 ? (
        <View style={[s.guidePill, { backgroundColor: colors.primarySoft }]}>
          <Icon name={turnDeg > 0 ? 'arrow.clockwise' : 'arrow.counterclockwise'}
            size={22} color={colors.primary} weight="bold" />
          <Text style={[s.guideText, { color: colors.primary }]}>
            Turn {turnDeg > 0 ? 'right' : 'left'} {Math.abs(turnDeg)}° · Qibla {qiblaDeg !== null ? roundDeg(qiblaDeg) : '—'}°
          </Text>
        </View>
      ) : (
        <View style={[s.guidePill, { backgroundColor: colors.surface2 }]}>
          <Icon name="location.north.line.fill" size={20} color={colors.muted} />
          <Text style={[s.guideText, { color: colors.text }]}>
            {qiblaDeg !== null
              ? `Qibla ${roundDeg(qiblaDeg)}° ${point16(qiblaDeg)} — turn until Kaaba is under the needle`
              : 'Finding the Qibla…'}
          </Text>
        </View>
      )}
      <View style={[s.dialWrap, { width: dialSize, height: dialSize }]}
        accessibilityLabel={qiblaDeg !== null
          ? `Qibla compass. Qibla is ${roundDeg(qiblaDeg)} degrees ${point16(qiblaDeg)} from north${aligned ? '. You are facing the Qibla' : ''}.`
          : 'Qibla compass, calculating direction'}>
        <Reanimated.View pointerEvents="none"
          style={[s.glowRing, glowStyle, {
            width: dialSize + 14, height: dialSize + 14,
            borderRadius: (dialSize + 14) / 2,
            borderColor: colors.primary, shadowColor: colors.primary,
            ...(IS_ANDROID ? { shadowOpacity: 0, elevation: 0 } : null),
          }]} />
        {/* Artwork stays 300pt; one native-driver scale fits it to the
            card. The needle scales with the dial so they never drift. */}
        <View style={{ width: SIZE, height: SIZE, transform: [{ scale: dialScale }] }}>
          <Reanimated.View collapsable={false} renderToHardwareTextureAndroid
            style={dialStyle}>
            <CompassDial theme={theme} qibla={qiblaDeg} aligned={aligned} />
          </Reanimated.View>
          <View collapsable={false} renderToHardwareTextureAndroid style={StyleSheet.absoluteFill}>
            <FixedNeedle theme={theme} aligned={aligned} alignedColor={colors.primary} />
          </View>
        </View>
      </View>

      {aligned ? (
        <View style={[s.alignedPill, { backgroundColor: colors.primarySoft }]}>
          <Icon name="checkmark.circle.fill" size={19} color={colors.primary} />
          <Text style={[s.alignedText, { color: colors.primary }]}>
            Facing the Qibla{qiblaDeg !== null ? ` · ${roundDeg(qiblaDeg)}° ${point16(qiblaDeg)}` : ''}
          </Text>
        </View>
      ) : (
        <Text maxFontSizeMultiplier={1.4} style={[s.bearing, { color: colors.text }]}>
          {qiblaDeg !== null ? `${roundDeg(qiblaDeg)}° ${point16(qiblaDeg)} from North` : 'Calculating direction…'}
        </Text>
      )}
      {active && qiblaDeg !== null && (!live || lowAccuracy) && (
        <View style={[s.calibratePill, { backgroundColor: colors.surface2 }]}>
          <Icon name="location.north.line.fill" size={14} color={colors.muted} />
          <Text style={[s.calibrateText, { color: colors.muted }]}>
            {unavailable
              ? 'No compass sensor on this phone — use the bearing above with a compass app'
              : lowAccuracy
                ? 'Compass needs calibrating — hold the phone flat and move it in a figure eight, away from metal'
                : 'Compass starting — hold the phone flat and move it in a figure eight to calibrate'}
          </Text>
        </View>
      )}

      <View style={[s.statsRow, { borderColor: colors.separator }]}>
        <View style={s.stat}>
          <Text style={[s.statValue, { color: colors.text }]}>
            {qiblaDeg !== null ? `${roundDeg(qiblaDeg)}°` : '—'}
          </Text>
          <Text style={[s.statLabel, { color: colors.muted }]}>Qibla</Text>
        </View>
        <View style={[s.statDivider, { backgroundColor: colors.separator }]} />
        <View style={s.stat}>
          <Text style={[s.statValue, { color: aligned ? colors.primary : colors.text }]}>
            {live && headingLabel !== null ? `${headingLabel}° ${point16(headingLabel)}` : '—'}
          </Text>
          <Text style={[s.statLabel, { color: colors.muted }]}>You face</Text>
        </View>
        <View style={[s.statDivider, { backgroundColor: colors.separator }]} />
        <View style={s.stat}>
          <Text style={[s.statValue, { color: colors.text }]}>{distLabel}</Text>
          <Text style={[s.statLabel, { color: colors.muted }]}>To Makkah</Text>
        </View>
      </View>

      <Text style={[s.qiblaNote, { color: colors.muted }]}>
        {live
          ? lowAccuracy
            ? 'Hold the phone flat, keep away from metal and magnets, and recalibrate with a figure eight.'
            : 'Hold the phone flat and turn until the Kaaba sits under the needle. Keep away from metal and magnets, and recalibrate with a figure eight if it drifts.'
          : qiblaDeg !== null
            ? `Face ${roundDeg(qiblaDeg)}° clockwise from north, from ${city}.`
            : 'Direction appears once your place is known.'}
      </Text>

      <Text style={[s.themeHeading, { color: colors.muted }]}>Compass design</Text>
      <View style={s.themeRow}>
        {COMPASS_THEMES.map(th => {
          const activeTheme = th.id === themeId;
          return (
            <Pressable key={th.id} onPress={() => pickTheme(th.id)}
              accessibilityRole="button" accessibilityLabel={`${th.label} compass design`}
              accessibilityState={{ selected: activeTheme }}
              style={({ pressed }) => [s.themePick, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <View style={[s.themeThumbWrap, {
                borderColor: activeTheme ? colors.primary : colors.border,
                borderWidth: activeTheme ? 2.5 : StyleSheet.hairlineWidth,
              }]}>
                <ThemeThumb theme={th} />
                {activeTheme && (
                  <View style={[s.themeCheck, { backgroundColor: colors.primary }]}>
                    <Icon name="checkmark" size={10} color={colors.onPrimary} weight="bold" />
                  </View>
                )}
              </View>
              <Text style={[s.themeLabel,
                { color: activeTheme ? colors.primary : colors.muted,
                  fontWeight: activeTheme ? '700' : '600' }]}>{th.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
});

const s = StyleSheet.create({
  compassCard: {
    marginHorizontal: space.gutter, alignItems: 'center',
    paddingHorizontal: space.xl, paddingVertical: space.xxl, borderRadius: radius.xl,
  },
  guidePill: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    borderRadius: radius.pill, paddingHorizontal: space.xl, paddingVertical: 10,
    minHeight: 48, marginBottom: space.lg,
  },
  guideText: { fontSize: 19, lineHeight: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dialWrap: { alignItems: 'center', justifyContent: 'center' },
  glowRing: {
    position: 'absolute', borderWidth: 3,
    shadowOffset: { width: 0, height: 0 }, shadowRadius: 18, shadowOpacity: 0.9,
  },
  alignedPill: {
    flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: space.xl,
    borderRadius: radius.pill, paddingHorizontal: space.lg, paddingVertical: 8, minHeight: 40,
  },
  alignedText: { ...type.headline, fontVariant: ['tabular-nums'] },
  bearing: { ...type.title, marginTop: space.xl, fontVariant: ['tabular-nums'], textAlign: 'center' },
  calibratePill: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.md,
    borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 7,
  },
  calibrateText: { ...type.footnote, fontWeight: '600', flexShrink: 1, textAlign: 'center' },
  statsRow: {
    flexDirection: 'row', alignItems: 'stretch', marginTop: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.md, alignSelf: 'stretch',
  },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: space.xs },
  statValue: { ...type.headline, fontVariant: ['tabular-nums'] },
  statLabel: { ...type.caption, textTransform: 'uppercase', textAlign: 'center' },
  statDivider: { width: StyleSheet.hairlineWidth, marginVertical: 2 },
  qiblaNote: { ...type.subhead, textAlign: 'center', marginTop: space.md, paddingHorizontal: space.sm },
  themeHeading: { ...type.caption, textTransform: 'uppercase', marginTop: space.xxl },
  themeRow: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center',
    columnGap: space.md, rowGap: space.md, marginTop: space.md,
  },
  themePick: { alignItems: 'center', gap: 5, minWidth: 56, minHeight: 44 },
  themeThumbWrap: {
    width: 52, height: 52, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  themeCheck: {
    position: 'absolute', right: -2, bottom: -2, width: 18, height: 18,
    borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center',
  },
  themeLabel: { ...type.caption, letterSpacing: 0.1 },
});
