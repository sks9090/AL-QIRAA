import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../src/TText';
import {
  Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import storage from '../src/storage';
import {
  AyahRef, dayKey, dueReviews, emptyHifz, gradeReview, HIFZ_PACES,
  HifzOrder, HifzState, hifzStats, markMemorised, nextPortion, sanitiseHifz,
} from '../src/hifz';
import { BUNDLED_SURAHS } from '../src/surahMeta';
import { useColors } from '../src/store';
import { radius, space, type as typeScale } from '../src/theme';
import {
  AnimatedProgress, Chip, Group, GroupFootnote, ScreenSub, HeroGradient,
  Icon, IconTile, PressScale, PrimaryButton, Row, SectionHeader, haptic,
} from '../src/ui';

const STORAGE_KEY = 'alqiraa:hifz:v1';
const AYAH_COUNTS: Record<number, number> = Object.fromEntries(
  BUNDLED_SURAHS.map(s => [s.number, s.numberOfAyahs]),
);
const SURAHS = new Map(BUNDLED_SURAHS.map(s => [s.number, s]));

const prettyDate = (key: string): string => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    day: 'numeric', month: 'short', year: 'numeric',
  });
};

/** Module-level cache: revisiting Hifz in the same launch seeds
 *  state synchronously and renders the full screen on the first
 *  frame instead of the blank loading view. Storage is still
 *  re-read on mount (it may have been cleared while unmounted)
 *  and corrects the seed — unless the user already saved, in
 *  which case their newer state wins. */
let hifzCache: HifzState | null = null;

export default function Hifz() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<HifzState | null>(() => hifzCache);
  const dirtyRef = useRef(false);
  const today = dayKey(new Date());

  useEffect(() => {
    let alive = true;
    storage.getItem(STORAGE_KEY)
      .then(raw => {
        if (!alive || dirtyRef.current) return;
        const next = sanitiseHifz(raw ? JSON.parse(raw) : null);
        hifzCache = next;
        setState(next);
      })
      .catch(() => {
        if (!alive || dirtyRef.current) return;
        hifzCache = emptyHifz();
        setState(hifzCache);
      });
    return () => { alive = false; };
  }, []);

  const save = useCallback((next: HifzState) => {
    dirtyRef.current = true;
    hifzCache = next;
    setState(next);
    storage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const portion = useMemo(
    () => (state ? nextPortion(state, AYAH_COUNTS) : []), [state]);
  const due = useMemo(
    () => (state ? dueReviews(state, today) : []), [state, today]);
  const stats = useMemo(
    () => (state ? hifzStats(state, today) : null), [state, today]);

  const openAyah = useCallback((r: AyahRef) => {
    router.push(`/surah/${r.surah}?ayah=${r.ayah}`);
  }, [router]);

  if (!state || !stats) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <ScreenSub text="Memorise the Quran, a little every day" />
      </View>
    );
  }

  const portionDone = stats.todayNew >= state.perDay;
  const first = portion[0];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: insets.bottom + 148 }}>
      <ScreenSub text="Memorise the Quran, a little every day" />

      <HeroGradient style={s.hero}>
       <View style={{ gap: 14 }}>
        <View style={s.heroTop}>
          <View style={s.heroTile}>
            <Icon name="graduationcap.fill" size={26} color="#FFFFFF" weight="bold" solid />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text maxFontSizeMultiplier={1.4} style={s.heroTitle}>
              {stats.memorised === 0
                ? 'Your first ayahs await'
                : `${stats.memorised.toLocaleString()} ayahs memorised`}
            </Text>
            <Text maxFontSizeMultiplier={1.6} style={s.heroSub}>
              {stats.memorised === 0
                ? 'Small and steady is beloved — start with today’s portion below.'
                : `${stats.pct}% of the Quran · ${stats.firm} firm · at this pace, finished by ${prettyDate(stats.finishOn)}`}
            </Text>
          </View>
          {stats.streak > 0 && (
            <View style={s.streak}>
              <Icon name="flame.fill" size={18} color="#F5C66B" solid />
              <Text style={s.streakText}>{stats.streak}</Text>
            </View>
          )}
        </View>
        <AnimatedProgress pct={stats.pct / 100} color="#F5C66B" height={8}
          label={`${stats.pct}% of the Quran memorised`} />
        <Text maxFontSizeMultiplier={1.6} style={s.heroCaption}>
          {stats.streak > 1
            ? `${stats.streak}-day streak — keep the flame alive, gently.`
            : 'Revision returns after 1, 3, 7, 14 and 30 days, so nothing goes stale.'}
        </Text>
       </View>
      </HeroGradient>

      <SectionHeader title="Revision due" />
      {due.length === 0 ? (
        <Group footnote="Every memorised ayah returns here on its revision day. Grade it honestly — shaky simply comes back tomorrow.">
          <Row icon="checkmark.circle.fill" title="Nothing due today"
            subtitle={stats.memorised === 0
              ? 'Memorise today’s portion and its first revision lands tomorrow.'
              : 'All caught up — may Allah keep it firm in your heart.'} last />
        </Group>
      ) : (
        <Group footnote="Recite from memory first, then grade. Shaky restarts the ladder — no shame, that is how hifz sticks.">
          {due.slice(0, 20).map((r, i) => (
            <View key={`${r.surah}:${r.ayah}`} style={[
              s.refRow,
              i < Math.min(due.length, 20) - 1 && {
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: colors.separator,
              },
            ]}>
              <PressScale onPress={() => openAyah(r)} haptic="selection"
                accessibilityLabel={`Open ${SURAHS.get(r.surah)?.englishName} ayah ${r.ayah} to check`}
                style={s.refMain}>
                <IconTile icon="arrow.counterclockwise" size={38} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text maxFontSizeMultiplier={1.5} numberOfLines={1}
                    style={[s.refTitle, { color: colors.text }]}>
                    {SURAHS.get(r.surah)?.englishName} · ayah {r.ayah}
                  </Text>
                  <Text maxFontSizeMultiplier={1.5} style={[s.refSub, { color: colors.muted }]}>
                    Tap to peek only after you have recited
                  </Text>
                </View>
              </PressScale>
              <Pressable onPress={() => { haptic('selection'); save(gradeReview(state, r, false, today)); }}
                accessibilityRole="button"
                accessibilityLabel={`Mark ${SURAHS.get(r.surah)?.englishName} ayah ${r.ayah} shaky, revise again tomorrow`}
                style={({ pressed }) => [s.gradeBtn, { backgroundColor: colors.surface2 }, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                <Text style={[s.gradeText, { color: colors.muted }]}>Shaky</Text>
              </Pressable>
              <Pressable onPress={() => { haptic('success'); save(gradeReview(state, r, true, today)); }}
                accessibilityRole="button"
                accessibilityLabel={`Mark ${SURAHS.get(r.surah)?.englishName} ayah ${r.ayah} firm`}
                style={({ pressed }) => [s.gradeBtn, { backgroundColor: colors.primarySoft }, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                <Text style={[s.gradeText, { color: colors.primary }]}>Firm</Text>
              </Pressable>
            </View>
          ))}
          {due.length > 20 && (
            <GroupFootnote>{`Showing the 20 oldest of ${due.length} due — the rest wait patiently.`}</GroupFootnote>
          )}
        </Group>
      )}

      <SectionHeader title="Today’s portion" />
      {portion.length === 0 ? (
        <Group>
          <Row icon="checkmark.seal.fill" title="The whole Quran, memorised"
            subtitle="MashaAllah. Keep revising — revision is the keeping." last />
        </Group>
      ) : (
        <>
          <Group footnote="Listen, repeat, then hide the text in the reader’s hifz mode and recite. When it holds, mark the portion done.">
            {portion.map((r, i) => (
              <Row key={`${r.surah}:${r.ayah}`} icon="book.fill"
                title={`${SURAHS.get(r.surah)?.englishName} · ayah ${r.ayah}`}
                subtitle={i === 0 ? 'Start here — tap to open in the reader' : 'Tap to open in the reader'}
                last={i === portion.length - 1}
                onPress={() => openAyah(r)} />
            ))}
          </Group>
          <View style={{ marginHorizontal: space.gutter, marginTop: space.lg, gap: space.sm }}>
            {first && (
              <PrimaryButton icon="play.fill"
                label={`Open ${SURAHS.get(first.surah)?.englishName} ${first.ayah} and listen`}
                onPress={() => openAyah(first)} />
            )}
            <PrimaryButton icon="checkmark.circle.fill"
              label={portionDone
                ? `Done today — ${stats.todayNew} ayahs, MashaAllah`
                : `I’ve memorised these ${portion.length} ayahs`}
              disabled={portionDone}
              onPress={() => { haptic('success'); save(markMemorised(state, portion, today)); }} />
            {portionDone && portion.length > 0 && (
              <Pressable onPress={() => { haptic('success'); save(markMemorised(state, portion, today)); }}
                accessibilityRole="button" accessibilityLabel="Memorise another portion today"
                style={({ pressed }) => [s.extraBtn, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                <Text style={[s.extraText, { color: colors.primary }]}>
                  Feeling strong? Memorise the next portion too
                </Text>
              </Pressable>
            )}
          </View>
        </>
      )}

      <SectionHeader title="Your plan" />
      <Group footnote="Juz Amma first is how most huffadh begin — short surahs, quick wins, then onwards. Changing pace or order never loses what you have memorised.">
        <View style={s.planBlock}>
          <Text maxFontSizeMultiplier={1.5} style={[s.planLabel, { color: colors.text }]}>Daily pace</Text>
          <View style={s.chipRow}>
            {HIFZ_PACES.map(p => (
              <Chip key={p} label={`${p} ayahs a day`} active={state.perDay === p}
                onPress={() => save({ ...state, perDay: p })} />
            ))}
          </View>
          <Text maxFontSizeMultiplier={1.5} style={[s.planLabel, { color: colors.text, marginTop: space.lg }]}>
            Order
          </Text>
          <View style={s.chipRow}>
            {([
              ['juz-amma', 'Juz Amma first'],
              ['from-start', 'From Al-Faatiha'],
            ] as [HifzOrder, string][]).map(([value, label]) => (
              <Chip key={value} label={label} active={state.order === value}
                onPress={() => save({ ...state, order: value })} />
            ))}
          </View>
        </View>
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
  heroCaption: { fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.8)' },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  streakText: { fontSize: 17, fontWeight: '700', color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  refRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.lg, paddingVertical: 10,
  },
  refMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minWidth: 0 },
  refTitle: { ...typeScale.headline },
  refSub: { fontSize: 13, lineHeight: 17, marginTop: 1 },
  gradeBtn: { borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
  gradeText: { fontSize: 14, fontWeight: '700' },
  extraBtn: { alignItems: 'center', paddingVertical: space.sm },
  extraText: { fontSize: 15, fontWeight: '600' },
  planBlock: { padding: space.lg },
  planLabel: { ...typeScale.headline, marginBottom: space.sm },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
