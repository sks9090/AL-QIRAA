import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text } from '../src/TText';
import { Alert } from '../src/alert';
import {
  Pressable, ScrollView, StyleSheet, useWindowDimensions, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '../src/storage';
import Svg, { Circle } from 'react-native-svg';
import { useColors } from '../src/store';
import { radius, space, type } from '../src/theme';
import { arabicText, FadeIn, haptic, ScreenSub, Icon, PressScale } from '../src/ui';

const PHRASES = [
  { arabic: 'سُبْحَانَ اللَّهِ', label: 'SubhanAllah' },
  { arabic: 'الْحَمْدُ لِلَّهِ', label: 'Alhamdulillah' },
  { arabic: 'اللَّهُ أَكْبَرُ', label: 'Allahu Akbar' },
  { arabic: 'أَسْتَغْفِرُ اللَّهَ', label: 'Astaghfirullah' },
  { arabic: 'لَا إِلَهَ إِلَّا اللَّهُ', label: 'La ilaha illallah' },
];
const TARGETS = [33, 99, 100, 500];
const STORAGE_KEY = 'alqiraa:tasbih:v1';

/** Counts/rounds are kept per phrase: switching phrase to check
 *  another dhikr must not wipe the count you were in the middle of. */
type TasbihState = {
  phrase: number; target: number;
  counts: Record<number, number>; rounds: Record<number, number>;
  total: number;
};
const EMPTY_STATE: TasbihState = { phrase: 0, target: 33, counts: {}, rounds: {}, total: 0 };

const sanitiseMap = (raw: unknown): Record<number, number> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<number, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const idx = Number(k);
    if (Number.isInteger(idx) && idx >= 0 && idx < PHRASES.length
      && typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[idx] = Math.floor(v);
    }
  }
  return out;
};
const sanitiseState = (raw: unknown): TasbihState => {
  if (!raw || typeof raw !== 'object') return EMPTY_STATE;
  const r = raw as Partial<TasbihState>;
  return {
    phrase: Number.isInteger(r.phrase) && (r.phrase as number) >= 0
      && (r.phrase as number) < PHRASES.length ? (r.phrase as number) : 0,
    target: TARGETS.includes(r.target as number) ? (r.target as number) : 33,
    counts: sanitiseMap(r.counts),
    rounds: sanitiseMap(r.rounds),
    total: typeof r.total === 'number' && Number.isFinite(r.total) && r.total > 0
      ? Math.floor(r.total) : 0,
  };
};

export default function Tasbih() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [state, setState] = useState<TasbihState>(EMPTY_STATE);
  const [loaded, setLoaded] = useState(false);
  const { phrase, target, total } = state;
  const count = state.counts[phrase] ?? 0;
  const rounds = state.rounds[phrase] ?? 0;

  // The counter used to live only in component state: leaving the
  // screen (or the app being killed) lost count, rounds and total.
  const stateRef = useRef(state);
  const loadedRef = useRef(false);
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  const queuedRef = useRef<TasbihState | null>(null);
  const writeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushWrites = useCallback(() => {
    if (writeTimerRef.current) {
      clearTimeout(writeTimerRef.current);
      writeTimerRef.current = null;
    }
    const snapshot = queuedRef.current;
    if (!snapshot) return;
    queuedRef.current = null;
    writeChainRef.current = writeChainRef.current.then(() =>
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot)).catch(() => {}));
  }, []);
  const apply = useCallback((next: TasbihState) => {
    // Paint first; persist is debounced so rapid counting never
    // serialises a storage write per tap on the JS thread. The
    // unmount cleanup below flushes whatever is still queued.
    stateRef.current = next;
    setState(next);
    queuedRef.current = next;
    if (writeTimerRef.current) clearTimeout(writeTimerRef.current);
    writeTimerRef.current = setTimeout(flushWrites, 300);
  }, [flushWrites]);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY).then(raw => {
      if (!alive || !raw) return;
      try {
        const restored = sanitiseState(JSON.parse(raw));
        stateRef.current = restored;
        setState(restored);
      } catch { /* corrupt storage: start fresh */ }
    }).catch(() => {}).finally(() => {
      if (alive) { loadedRef.current = true; setLoaded(true); }
    });
    return () => { alive = false; flushWrites(); };
  }, [flushWrites]);

  const size = Math.min(320, width - space.gutter * 2);
  const stroke = 10;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const pct = target ? count / target : 0;
  const complete = count >= target;

  // Calm counter: no scale pop — the number simply changes.

  const tap = () => {
    // Ignore taps until the saved counter has loaded, or the late
    // load would overwrite them (and they would overwrite the save).
    if (!loadedRef.current) return;
    // Compute from the ref, not render closures: two taps landing in
    // one render batch used to count once.
    const cur = stateRef.current;
    const curCount = cur.counts[cur.phrase] ?? 0;
    const curRounds = cur.rounds[cur.phrase] ?? 0;
    let nextCount: number;
    let nextRounds = curRounds;
    if (curCount >= cur.target) {
      // The finished round stays on screen until the next tap, so
      // reaching 33 is something you see — not an instant reset to 0.
      // count > target only happens after switching to a smaller
      // target mid-round; that round has not been counted yet.
      if (curCount > cur.target) nextRounds = curRounds + Math.floor(curCount / cur.target);
      nextCount = 1;
    } else if (curCount + 1 >= cur.target) {
      nextCount = cur.target;
      nextRounds = curRounds + 1;
    } else {
      nextCount = curCount + 1;
    }
    apply({
      ...cur,
      counts: { ...cur.counts, [cur.phrase]: nextCount },
      rounds: { ...cur.rounds, [cur.phrase]: nextRounds },
      total: cur.total + 1,
    });
  };

  const decrement = () => {
    if (!loadedRef.current) return;
    const cur = stateRef.current;
    const curCount = cur.counts[cur.phrase] ?? 0;
    if (curCount <= 0) return;
    const curRounds = cur.rounds[cur.phrase] ?? 0;
    apply({
      ...cur,
      counts: { ...cur.counts, [cur.phrase]: curCount - 1 },
      // Stepping back below the target un-completes the round.
      rounds: {
        ...cur.rounds,
        [cur.phrase]: curCount === cur.target && curRounds > 0 ? curRounds - 1 : curRounds,
      },
      total: Math.max(0, cur.total - 1),
    });
  };

  // Count + haptic on press-IN, not release: the number changes the
  // moment the finger lands. countedPressRef guards the release —
  // onPress fires after onPressOut for the same touch and must not
  // count a second time. It is cleared by that onPress, or by the
  // deferred clear in onPressOut when the touch was cancelled
  // (dragged off / scroll took over) and no onPress follows.
  // Accessibility activation fires onPress with no press-in, so
  // onPress still counts when the guard is not set.
  const countedPressRef = useRef(false);
  const countNow = () => {
    if (!loadedRef.current) return;
    const cur = stateRef.current;
    const curCount = cur.counts[cur.phrase] ?? 0;
    haptic(curCount < cur.target && curCount + 1 >= cur.target ? 'success' : 'light');
    tap();
  };
  const onCountPressIn = () => {
    if (countedPressRef.current) return;
    countedPressRef.current = true;
    countNow();
  };
  const onCountPress = () => {
    if (countedPressRef.current) {
      countedPressRef.current = false;
      return;
    }
    countNow();
  };
  const onCountPressOut = () => {
    // Runs before onPress for a completed tap, so defer: onPress
    // consumes the guard first; only a cancelled touch leaves it
    // set for this clear. 0ms still lands before any next touch.
    setTimeout(() => { countedPressRef.current = false; }, 0);
  };

  const confirmReset = () => {
    if (total === 0) return;
    Alert.alert('Reset counter?', 'Counts, rounds and total for every phrase will go back to zero.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset', style: 'destructive',
        onPress: () => {
          haptic('light');
          const cur = stateRef.current;
          apply({ ...cur, counts: {}, rounds: {}, total: 0 });
        },
      },
    ]);
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: 148 + insets.bottom }}>
      <ScreenSub text="Tap the circle, remember Allah — your count is saved on this phone" />

      <FadeIn>
        <View style={[s.circleWrap, { width: size, height: size, opacity: loaded ? 1 : 0.45 }]}>
          <Svg width={size} height={size} style={s.ring} pointerEvents="none">
            <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.surface2}
              strokeWidth={stroke} fill="none" />
            <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.primary}
              strokeWidth={stroke} fill="none" strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - Math.min(1, pct))} />
          </Svg>
          <Pressable onPressIn={onCountPressIn} onPress={onCountPress} onPressOut={onCountPressOut}
            accessibilityRole="button"
            accessibilityLabel={`Count ${PHRASES[phrase].label}`}
            accessibilityValue={{ min: 0, max: target, now: Math.min(count, target),
              text: complete ? `Round complete, ${count} of ${target}` : `${count} of ${target}` }}
            accessibilityHint={complete ? 'Double tap to start the next round' : 'Double tap to count one'}
            // Static style, no pressed-state function: press state
            // re-rendered the whole subtree per touch and any
            // fade/scale resampled the digits. Feedback is the
            // instant count + haptic; numbers stay pixel-sharp.
            style={[s.circle, {
              width: size - stroke * 2 - 8, height: size - stroke * 2 - 8,
              borderRadius: radius.pill,
              backgroundColor: complete ? colors.primarySoft : colors.surface,
              borderColor: complete ? colors.primary : colors.border,
            }]}>
            <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2} numberOfLines={1}
              style={[arabicText(32), s.arabic, { color: colors.goldLight }]}>
              {PHRASES[phrase].arabic}
            </Text>
            <View style={s.countBox}>
              <Text maxFontSizeMultiplier={1.15} numberOfLines={1}
                style={[s.count, { color: complete ? colors.primary : colors.text }]}>
                {count}
              </Text>
            </View>
            <Text style={[s.meta, { color: colors.muted }]}>
              {complete ? 'Round complete — mashaAllah' : `of ${target}`}
            </Text>
            <View style={[s.roundsPill, { backgroundColor: colors.primarySoft }]}>
              <Icon name="repeat" size={13} color={colors.primary} weight="semibold" />
              <Text style={[s.roundsText, { color: colors.primary }]}>
                {rounds === 1 ? '1 round' : `${rounds} rounds`}
                {total > 0 ? ` · ${total} total` : ''}
              </Text>
            </View>
            <Text style={[s.hint, { color: colors.muted }]}>
              {complete ? 'Tap to start the next round' : 'Tap to count'}
            </Text>
          </Pressable>
        </View>
      </FadeIn>
      <FadeIn>
        <Text style={[s.sectionLabel, { color: colors.muted }]}>Phrase</Text>
        <View style={s.phraseGrid}>
          {PHRASES.map((p, i) => {
            const active = phrase === i;
            return (
              <PressScale key={p.label} haptic="selection" selected={active}
                role="radio" accessibilityLabel={p.label}
                onPress={() => { if (loadedRef.current) apply({ ...stateRef.current, phrase: i }); }}
                style={[s.phraseChip, {
                  backgroundColor: active ? colors.primary : colors.surface,
                  borderColor: active ? colors.primary : colors.border,
                }]}>
                <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2} numberOfLines={1}
                  style={[arabicText(19), s.phraseArabic,
                    { color: active ? colors.onPrimary : colors.goldLight }]}>
                  {p.arabic}
                </Text>
                <Text maxFontSizeMultiplier={1.3} numberOfLines={1}
                  style={[s.phraseLabel,
                    { color: active ? colors.onPrimary : colors.text, opacity: active ? 0.9 : 1 }]}>
                  {p.label}
                </Text>
              </PressScale>
            );
          })}
        </View>
      </FadeIn>

      <FadeIn>
        <Text style={[s.sectionLabel, { color: colors.muted }]}>Target</Text>
        <View style={s.targetRow}>
          {TARGETS.map(t => {
            const active = target === t;
            return (
              <PressScale key={t} haptic="selection" selected={active}
                role="radio" accessibilityLabel={`Target ${t}`}
                onPress={() => { if (loadedRef.current) apply({ ...stateRef.current, target: t }); }}
                style={[s.targetChip, {
                  backgroundColor: active ? colors.primary : colors.surface,
                  borderColor: active ? colors.primary : colors.border,
                }]}>
                <Text style={[s.targetText, { color: active ? colors.onPrimary : colors.text }]}>
                  ×{t}
                </Text>
              </PressScale>
            );
          })}
          <PressScale onPress={decrement} accessibilityLabel="Remove one count" haptic="selection"
            disabled={count === 0}
            style={[s.reset, { backgroundColor: colors.surface2 },
              count === 0 && { opacity: 0.4 }]}>
            <Icon name="minus" size={17} color={colors.muted} weight="semibold" />
          </PressScale>
          <PressScale onPress={confirmReset} accessibilityLabel="Reset counter" haptic="light"
            disabled={total === 0}
            style={[s.reset, s.resetNoMargin, { backgroundColor: colors.surface2 },
              total === 0 && { opacity: 0.4 }]}>
            <Icon name="arrow.counterclockwise" size={17} color={colors.muted} weight="semibold" />
          </PressScale>
        </View>
      </FadeIn>

    </ScrollView>
  );
}

const s = StyleSheet.create({
  sectionLabel: {
    ...type.caption, textTransform: 'uppercase',
    paddingHorizontal: space.gutter, marginTop: space.xxxl, marginBottom: space.md,
  },
  phraseGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 10,
    paddingHorizontal: space.gutter,
  },
  phraseChip: {
    // Fixed basis, no grow: the last row keeps the same chip size
    // instead of two chips stretching across the screen.
    flexBasis: '31.5%', flexGrow: 0, alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12, paddingHorizontal: 6, minHeight: 80,
  },
  phraseArabic: { textAlign: 'center', lineHeight: 32 },
  phraseLabel: { ...type.caption, letterSpacing: 0.1, textAlign: 'center' },
  targetRow: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10,
    paddingHorizontal: space.gutter,
  },
  targetChip: {
    flexGrow: 1, flexBasis: 64,
    borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md, minHeight: 52,
    alignItems: 'center', justifyContent: 'center',
  },
  targetText: { ...type.subhead, fontWeight: '700', fontVariant: ['tabular-nums'] },
  reset: {
    width: 52, height: 52, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  resetNoMargin: { marginLeft: 0 },
  circleWrap: { alignSelf: 'center', marginTop: space.xl, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', transform: [{ rotate: '-90deg' }] },
  circle: {
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center', justifyContent: 'center', padding: space.xxl,
  },
  arabic: { textAlign: 'center', lineHeight: 54 },
  // Fixed box + tabular numerals: the count swaps cleanly in
  // place — no layout shift, no overlap, no flicker, 0→1→2→33.
  countBox: {
    width: 200, height: 92, alignItems: 'center', justifyContent: 'center',
  },
  count: {
    fontSize: 80, fontWeight: '300', lineHeight: 88,
    textAlign: 'center', textAlignVertical: 'center',
    includeFontPadding: false,
    letterSpacing: 0, fontVariant: ['tabular-nums'],
  },
  meta: { ...type.subhead, fontVariant: ['tabular-nums'] },
  roundsPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.pill,
    paddingHorizontal: space.md, paddingVertical: 6, marginTop: 14,
  },
  roundsText: { ...type.footnote, fontWeight: '700', fontVariant: ['tabular-nums'] },
  hint: { ...type.footnote, marginTop: space.md },
});
