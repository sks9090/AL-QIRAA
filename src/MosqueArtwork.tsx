import React, { memo, useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Mask, Path, Rect, Stop } from 'react-native-svg';
import { PatternWatermark } from './ui';
import { radius } from './theme';

/* v32: extracted from now-playing so Home/mixes don't import the whole
 * player screen (audio, slider) for this artwork. */
/* ------------------------------------------------------------------ */
/* Drawn artwork — ALQIRAA's own mosque scene, in code.                */
/*                                                                     */
/* A pointed arch framing a domed mosque with two minarets, a         */
/* crescent and a seeded star field, all vector shapes in the         */
/* logo-green family. No copied or hotlinked imagery anywhere: the    */
/* same component paints the home mix cards, the mix screen hero      */
/* and this player, tinted per mix so each queue has its own night.   */
/* ------------------------------------------------------------------ */

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Deterministic star field — same mix, same sky, every launch. */
function stars(seed: string, count: number) {
  let state = hashSeed(seed) || 1;
  const next = () => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
  return Array.from({ length: count }, () => ({
    x: 16 + next() * 368,
    y: 12 + next() * 150,
    r: 0.7 + next() * 1.5,
    o: 0.25 + next() * 0.65,
  }));
}

const archWindow = (x: number, y: number, w: number, h: number) =>
  `M${x},${y} L${x},${y - h + w / 2} Q${x + w / 2},${y - h - w / 2} ${x + w},${y - h + w / 2} L${x + w},${y} Z`;

export const MosqueArtwork = memo(function MosqueArtwork({
  palette, seed, height,
}: {
  palette: [string, string, string]; seed: string; height: number;
}) {
  const [deep, deeper, accent] = palette;
  const gid = useMemo(() => `sky${hashSeed(seed) % 100000}`, [seed]);
  const starField = useMemo(() => stars(seed, height < 150 ? 12 : 24), [seed, height]);
  const silhouette = '#02120B';
  return (
    <View pointerEvents="none" accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height, borderRadius: radius.xl, overflow: 'hidden' }}>
      <Svg width="100%" height="100%" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">
        <Defs>
          <SvgGradient id={gid} x1="0" y1="0" x2="0.3" y2="1">
            <Stop offset="0" stopColor={deep} />
            <Stop offset="1" stopColor={deeper} />
          </SvgGradient>
          <Mask id={`${gid}crescent`}>
            <Rect x="0" y="0" width="400" height="300" fill="#FFFFFF" />
            <Circle cx="330" cy="52" r="17" fill="#000000" />
          </Mask>
        </Defs>
        <Rect x="0" y="0" width="400" height="300" fill={`url(#${gid})`} />
        {starField.map((star, i) => (
          <Circle key={i} cx={star.x} cy={star.y} r={star.r} fill="#FFFFFF" opacity={star.o} />
        ))}
        {/* Crescent */}
        <Circle cx="322" cy="58" r="19" fill={accent} opacity={0.95} mask={`url(#${gid}crescent)`} />
        {/* Pointed-arch frame, double-ruled like a mihrab niche */}
        <Path d="M34,300 L34,150 Q34,66 200,20 Q366,66 366,150 L366,300"
          fill="none" stroke={accent} strokeWidth={1.6} opacity={0.55} />
        <Path d="M48,300 L48,154 Q48,80 200,36 Q352,80 352,154 L352,300"
          fill="none" stroke={accent} strokeWidth={0.9} opacity={0.3} />

        {/* Minarets */}
        {[64, 326].map(x => (
          <React.Fragment key={x}>
            <Rect x={x} y={128} width={10} height={172} fill={silhouette} />
            <Rect x={x - 4} y={158} width={18} height={7} rx={2} fill={silhouette} />
            <Rect x={x - 4} y={196} width={18} height={7} rx={2} fill={silhouette} />
            <Path d={`M${x - 5},128 L${x + 5},96 L${x + 15},128 Z`} fill={silhouette} />
            <Rect x={x + 4.2} y={82} width={1.6} height={16} fill={accent} opacity={0.9} />
            <Circle cx={x + 5} cy={79} r={3.4} fill={accent} opacity={0.95} />
            <Path d={archWindow(x + 2.5, 150, 5, 12)} fill={accent} opacity={0.9} />
            <Path d={archWindow(x + 2.5, 188, 5, 12)} fill={accent} opacity={0.65} />
          </React.Fragment>
        ))}

        {/* Side domes */}
        {[118, 282].map(cx => (
          <React.Fragment key={cx}>
            <Path d={`M${cx - 30},238 C${cx - 30},208 ${cx - 14},196 ${cx},182 C${cx + 14},196 ${cx + 30},208 ${cx + 30},238 Z`}
              fill={silhouette} />
            <Rect x={cx - 0.8} y={166} width={1.6} height={18} fill={accent} opacity={0.9} />
            <Circle cx={cx} cy={163} r={3} fill={accent} opacity={0.95} />
          </React.Fragment>
        ))}

        {/* Central dome */}
        <Path d="M138,240 C138,188 168,162 200,128 C232,162 262,188 262,240 Z" fill={silhouette} />
        <Rect x={199.1} y={104} width={1.8} height={26} fill={accent} />
        <Circle cx={200} cy={100} r={4.6} fill={accent} />
        <Circle cx={200} cy={100} r={9} fill="none" stroke={accent} strokeWidth={1} opacity={0.45} />

        {/* Prayer hall */}
        <Rect x={82} y={236} width={236} height={64} fill={silhouette} />
        <Rect x={82} y={236} width={236} height={3} fill={accent} opacity={0.5} />
        {[98, 128, 158, 230, 260, 290].map(x => (
          <Path key={x} d={archWindow(x, 292, 12, 34)} fill={accent} opacity={0.88} />
        ))}
        {/* Doorway */}
        <Path d={archWindow(186, 300, 28, 58)} fill={accent} opacity={0.95} />
        <Path d={archWindow(191, 300, 18, 48)} fill={deeper} opacity={0.85} />
        {/* Ground line */}
        <Rect x={0} y={298.5} width={400} height={1.5} fill={accent} opacity={0.4} />
      </Svg>
      <PatternWatermark color={accent} opacity={0.05} size={64} />
    </View>
  );
});

