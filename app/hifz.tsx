import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput } from '../src/TText';
import {
  Platform, Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import storage from '../src/storage';
import {
  AyahRef, dayKey, dueReviews, emptyHifz, goalSurahList, gradeReview,
  HIFZ_PACES, HifzOrder, HifzState, hifzStats, markMemorised,
  cleanPlanName, MAX_PER_DAY, MIN_PER_DAY, nextPortion, planOrder,
  sanitiseHifz, sanitiseIntervals,
} from '../src/hifz';
import { BUNDLED_SURAHS } from '../src/surahMeta';
import { useColors } from '../src/store';
import { radius, space, type as typeScale } from '../src/theme';
import {
  AnimatedProgress, Chip, Group, GroupFootnote, ScreenSub, HeroGradient,
  Icon, IconTile, PressScale, PrimaryButton, Row, SearchField,
  SectionHeader, haptic,
} from '../src/ui';

const STORAGE_KEY = 'alqiraa:hifz:v1';
const AYAH_COUNTS: Record<number, number> = Object.fromEntries(
  BUNDLED_SURAHS.map(s => [s.number, s.numberOfAyahs]),
);
const SURAHS = new Map(BUNDLED_SURAHS.map(s => [s.number, s]));
/** Monday-first display; values are JS weekdays (0=Sunday). */
const WEEKDAYS: [number, string][] = [
  [1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'],
  [5, 'Fri'], [6, 'Sat'], [0, 'Sun'],
];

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

/** A number the user sets themselves: stepper plus direct typing.
 *  Digits stay sharp and tabular; press feedback never scales or
 *  fades the number. */
function NumberSetter({ value, min, max, onChange, decreaseLabel, increaseLabel, inputLabel }: {
  value: number; min: number; max: number; onChange: (n: number) => void;
  decreaseLabel: string; increaseLabel: string; inputLabel: string;
}) {
  const colors = useColors();
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = useCallback((raw: string) => {
    const n = Number.parseInt(raw.replace(/[^0-9]/g, ''), 10);
    if (Number.isFinite(n)) {
      const clamped = Math.min(max, Math.max(min, n));
      setText(String(clamped));
      onChange(clamped);
    } else setText(String(value));
  }, [max, min, onChange, value]);
  const stepBtn = (delta: number, icon: string, label: string, disabled: boolean) => (
    <Pressable disabled={disabled}
      onPress={() => { haptic('selection'); onChange(Math.min(max, Math.max(min, value + delta))); }}
      accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [s.stepBtn, {
        backgroundColor: colors.surface2, opacity: disabled ? 0.35 : 1,
      }, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
      <Icon name={icon} size={16} color={colors.primary} weight="bold" />
    </Pressable>
  );
  return (
    <View style={s.numberSetter}>
      {stepBtn(-1, 'minus', decreaseLabel, value <= min)}
      <TextInput value={text} onChangeText={setText}
        onEndEditing={() => commit(text)} onBlur={() => commit(text)}
        keyboardType="number-pad" returnKeyType="done" maxLength={3}
        accessibilityLabel={inputLabel} selectTextOnFocus
        style={[s.numberInput, {
          color: colors.text, backgroundColor: colors.surface2,
          borderColor: colors.border,
        }]} />
      {stepBtn(1, 'plus', increaseLabel, value >= max)}
    </View>
  );
}

export default function Hifz() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<HifzState | null>(() => hifzCache);
  const [showGoalPicker, setShowGoalPicker] = useState(false);
  const [goalQuery, setGoalQuery] = useState('');
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [startQuery, setStartQuery] = useState('');
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [memoriseAnyway, setMemoriseAnyway] = useState(false);
  const dirtyRef = useRef(false);
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const planYRef = useRef(0);
  const today = dayKey(new Date());
  useEffect(() => { setMemoriseAnyway(false); }, [today]);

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

  const todayNew = state?.log[today] ?? 0;
  const portion = useMemo(() => {
    if (!state) return [];
    // Partial day (pace raised mid-day): offer only the remainder
    // of today's pace. A completed day offers a full extra portion.
    const count = todayNew > 0 && todayNew < state.perDay
      ? state.perDay - todayNew : state.perDay;
    return nextPortion(state, AYAH_COUNTS, count);
  }, [state, todayNew]);
  const due = useMemo(
    () => (state ? dueReviews(state, today) : []), [state, today]);
  const stats = useMemo(
    () => (state ? hifzStats(state, today, AYAH_COUNTS) : null), [state, today]);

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
  const goal = goalSurahList(state);
  const goalComplete = stats.goalTotal > 0 && stats.remaining === 0;
  const restToday = !stats.studyToday && stats.todayNew === 0 && !memoriseAnyway;
  const planTitle = state.planName.trim() ? state.planName : 'My memorisation plan';

  const normalise = (text: string) => text.toLowerCase()
    .replace(/[^a-z0-9]/g, '').replace(/(.)\1+/g, '$1');
  const matches = (query: string, selected: number[]) => {
    const q = normalise(query);
    const found = BUNDLED_SURAHS.filter(surah => !q
      || normalise(surah.englishName).includes(q)
      || normalise(surah.englishNameTranslation).includes(q)
      || String(surah.number).startsWith(query.trim()));
    // Selected surahs pin to the top so their state is always
    // visible, never buried past the 30-row cap.
    const pinned = q ? found
      : [...found].sort((a, b) =>
          Number(selected.includes(b.number)) - Number(selected.includes(a.number))
          || a.number - b.number);
    return { list: pinned.slice(0, 30), hidden: Math.max(0, pinned.length - 30) };
  };
  const goalMatches = matches(goalQuery, state.goalSurahs);
  const startMatches = matches(startQuery, [state.startSurah]);

  const surahPickRow = (
    surahNumber: number, selected: boolean, onPress: () => void, last: boolean,
    single = false,
  ) => {
    const surah = SURAHS.get(surahNumber);
    if (!surah) return null;
    return (
      <Pressable key={surahNumber} onPress={() => { haptic('selection'); onPress(); }}
        accessibilityRole={single ? 'radio' : 'checkbox'}
        accessibilityState={{ checked: selected, selected }}
        accessibilityLabel={`${surah.number}. ${surah.englishName}, ${surah.numberOfAyahs} ayahs`}
        style={({ pressed }) => [s.pickRow,
          selected && { backgroundColor: colors.primarySoft },
          pressed && { backgroundColor: colors.pressed }]}>
        <IconTile icon={selected ? 'checkmark.circle.fill' : 'circle'} size={34} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text maxFontSizeMultiplier={1.5} numberOfLines={1}
            style={[s.refTitle, { color: colors.text }]}>
            {`${surah.number}. ${surah.englishName}`}
          </Text>
          <Text maxFontSizeMultiplier={1.5} style={[s.refSub, { color: colors.muted }]}>
            {`${surah.numberOfAyahs} ayahs`}
          </Text>
        </View>
        {!last && (
          <View pointerEvents="none" style={[s.pickSeparator, {
            backgroundColor: colors.separator,
          }]} />
        )}
      </Pressable>
    );
  };

  return (
    <ScrollView ref={scrollRef} style={{ flex: 1, backgroundColor: colors.bg }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="interactive"
      contentContainerStyle={{ paddingTop: 8, paddingBottom: insets.bottom + 148 }}>
      <ScreenSub text="Memorise the Quran, a little every day" />

      <HeroGradient style={s.hero}>
       <View style={{ gap: 14 }}>
        <View style={s.heroTop}>
          <View style={s.heroTile}>
            <Icon name="graduationcap.fill" size={26} color="#FFFFFF" weight="bold" solid />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text raw={!!state.planName.trim()} maxFontSizeMultiplier={1.4}
              numberOfLines={2} style={s.heroTitle}>
              {planTitle}
            </Text>
            <Text maxFontSizeMultiplier={1.6} style={s.heroSub}>
              {stats.goalTotal === 0
                ? 'Pick the surahs for your goal below, and your plan begins.'
                : stats.goalMemorised === 0
                  ? 'Small and steady is beloved — start with today’s portion below.'
                  : stats.remaining === 0
                    ? `${stats.pct}% of your goal · ${stats.firm} firm · goal memorised, MashaAllah`
                    : `${stats.pct}% of your goal · ${stats.firm} firm · at your pace, finished by ${prettyDate(stats.finishOn)}`}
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
          label={`${stats.pct}% of your goal memorised`} />
        <Text maxFontSizeMultiplier={1.6} style={s.heroCaption}>
          {stats.streak > 1
            ? `${stats.streak}-day streak — keep the flame alive, gently.`
            : 'Your plan, your pace — revision spacing you chose, so nothing goes stale.'}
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
      {stats.goalTotal === 0 ? (
        <Group>
          <Row icon="target" title="Choose your goal surahs"
            subtitle="Your portion appears once your goal has surahs in it."
            last onPress={() => {
              setShowGoalPicker(true);
              scrollRef.current?.scrollTo({ y: planYRef.current, animated: true });
            }} />
        </Group>
      ) : goalComplete ? (
        <Group>
          <Row icon="checkmark.seal.fill" title="Your goal, memorised"
            subtitle="MashaAllah. Keep revising — revision is the keeping." last />
        </Group>
      ) : restToday ? (
        <Group footnote="Revision above is still yours whenever you are ready — grading can wait, nothing is lost.">
          <Row icon="moon.zzz.fill" title="Rest day — your choice"
            subtitle="No new portion today. Your streak is safe on days you chose to rest." last />
          <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}>
            <Pressable onPress={() => { haptic('selection'); setMemoriseAnyway(true); }}
              accessibilityRole="button" accessibilityLabel="Memorise anyway today"
              style={({ pressed }) => [s.extraBtn, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text style={[s.extraText, { color: colors.primary }]}>
                Memorise anyway today
              </Text>
            </Pressable>
          </View>
        </Group>
      ) : (
        <>
          <Group footnote="Listen, repeat, then hide the text in the reader’s hifz mode and recite. When it holds, mark the portion done.">
            {portion.slice(0, 20).map((r, i) => (
              <Row key={`${r.surah}:${r.ayah}`} icon="book.fill"
                title={`${SURAHS.get(r.surah)?.englishName} · ayah ${r.ayah}`}
                subtitle={i === 0 ? 'Start here — tap to open in the reader' : 'Tap to open in the reader'}
                last={i === Math.min(portion.length, 20) - 1 && portion.length <= 20}
                onPress={() => openAyah(r)} />
            ))}
            {portion.length > 20 && (
              <Row icon="book.fill" last
                title={`+ ${portion.length - 20} more ayahs`}
                subtitle="The whole portion counts when you mark it done" />
            )}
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

      <View onLayout={e => { planYRef.current = e.nativeEvent.layout.y; }}>
        <SectionHeader title="Your plan" />
      </View>
      <Group footnote="This is your plan, planned by you. Change anything, any time — what you have memorised is never lost.">
        <View style={s.planBlock}>
          <Text maxFontSizeMultiplier={1.5} style={[s.planLabel, { color: colors.text }]}>
            Plan name
          </Text>
          <TextInput value={state.planName}
            onChangeText={name => save({ ...state, planName: cleanPlanName(name) })}
            placeholder="My memorisation plan" placeholderTextColor={colors.muted}
            accessibilityLabel="Plan name" maxLength={60}
            returnKeyType="done" autoCorrect={false}
            style={[s.nameInput, {
              color: colors.text, backgroundColor: colors.surface2,
              borderColor: colors.border,
            }]} />

          <Text maxFontSizeMultiplier={1.5} style={[s.planLabel, { color: colors.text, marginTop: space.xl }]}>
            Your goal
          </Text>
          <View style={s.chipRow}>
            <Chip label="The whole Quran" active={state.goalMode === 'whole'}
              onPress={() => save({ ...state, goalMode: 'whole' })} />
            <Chip label="Surahs I pick" active={state.goalMode === 'picked'}
              onPress={() => {
                save({ ...state, goalMode: 'picked' });
                setShowGoalPicker(true);
              }} />
          </View>
          <Text maxFontSizeMultiplier={1.6} style={[s.planHint, { color: colors.muted }]}>
            {state.goalMode === 'whole'
              ? `All 114 surahs · ${stats.goalTotal.toLocaleString()} ayahs · ${stats.goalMemorised.toLocaleString()} memorised`
              : `${goal.length} surahs picked · ${stats.goalTotal.toLocaleString()} ayahs · ${stats.goalMemorised.toLocaleString()} memorised`}
          </Text>
          {state.goalMode === 'picked' && (
            <>
              <Pressable onPress={() => { haptic('selection'); setShowGoalPicker(v => !v); }}
                accessibilityRole="button"
                accessibilityLabel={showGoalPicker ? 'Hide surah picker' : 'Choose goal surahs'}
                accessibilityState={{ expanded: showGoalPicker }}
                style={({ pressed }) => [s.pickerToggle, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                <IconTile icon="list.bullet" size={34} />
                <Text maxFontSizeMultiplier={1.5} style={[s.pickerToggleText, { color: colors.text }]}>
                  {showGoalPicker ? 'Done picking' : 'Choose your goal surahs'}
                </Text>
                <Icon name={showGoalPicker ? 'chevron.up' : 'chevron.down'}
                  size={14} color={colors.muted} weight="bold" />
              </Pressable>
              {showGoalPicker && (
                <View style={{ marginTop: space.md }}>
                  <View style={{ marginHorizontal: -space.gutter }}>
                    <SearchField value={goalQuery} onChangeText={setGoalQuery}
                      placeholder="Search surahs" />
                  </View>
                  <View style={[s.chipRow, { marginTop: space.md }]}>
                    <Chip label="Select all"
                      onPress={() => save({
                        ...state,
                        goalSurahs: BUNDLED_SURAHS.map(surah => surah.number),
                      })} />
                    <Chip label="Clear"
                      onPress={() => save({ ...state, goalSurahs: [] })} />
                  </View>
                  <View style={{ marginTop: space.sm }}>
                    {goalMatches.list.map((surah, i) => surahPickRow(
                      surah.number,
                      state.goalSurahs.includes(surah.number),
                      () => save({
                        ...state,
                        goalSurahs: state.goalSurahs.includes(surah.number)
                          ? state.goalSurahs.filter(n => n !== surah.number)
                          : [...state.goalSurahs, surah.number].sort((a, b) => a - b),
                      }),
                      i === goalMatches.list.length - 1,
                    ))}
                    {goalMatches.list.length === 0 && (
                      <Text maxFontSizeMultiplier={1.6} style={[s.planHint, { color: colors.muted }]}>
                        No surahs match that search
                      </Text>
                    )}
                    {goalMatches.hidden > 0 && (
                      <Text maxFontSizeMultiplier={1.6} style={[s.planHint, { color: colors.muted }]}>
                        {`Search to see ${goalMatches.hidden} more surahs`}
                      </Text>
                    )}
                  </View>
                </View>
              )}
            </>
          )}

          <Text maxFontSizeMultiplier={1.5} style={[s.planLabel, { color: colors.text, marginTop: space.xl }]}>
            Where you start
          </Text>
          <View style={s.chipRow}>
            {([
              ['from-my-start', 'From my start'],
              ['juz-amma', 'Juz Amma first'],
              ['from-start', 'From Al-Faatiha'],
            ] as [HifzOrder, string][]).map(([value, label]) => (
              <Chip key={value} label={label} active={state.order === value}
                onPress={() => {
                  save({ ...state, order: value });
                  if (value === 'from-my-start') setShowStartPicker(true);
                }} />
            ))}
          </View>
          {state.order === 'from-my-start' && (
            <>
              <Pressable onPress={() => { haptic('selection'); setShowStartPicker(v => !v); }}
                accessibilityRole="button"
                accessibilityLabel={showStartPicker ? 'Hide start surah picker' : 'Choose start surah'}
                accessibilityState={{ expanded: showStartPicker }}
                style={({ pressed }) => [s.pickerToggle, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                <IconTile icon="location.fill" size={34} />
                <Text maxFontSizeMultiplier={1.5} style={[s.pickerToggleText, { color: colors.text }]}>
                  {`Start at ${SURAHS.get(state.startSurah)?.englishName}`}
                </Text>
                <Icon name={showStartPicker ? 'chevron.up' : 'chevron.down'}
                  size={14} color={colors.muted} weight="bold" />
              </Pressable>
              {state.goalMode === 'picked' && !state.goalSurahs.includes(state.startSurah)
                && planOrder(state).length > 0 && (
                <Text maxFontSizeMultiplier={1.6} style={[s.planHint, { color: colors.muted }]}>
                  {`That surah is not in your goal, so your portion starts at ${SURAHS.get(planOrder(state)[0])?.englishName}`}
                </Text>
              )}
              {showStartPicker && (
                <View style={{ marginTop: space.md }}>
                  <View style={{ marginHorizontal: -space.gutter }}>
                    <SearchField value={startQuery} onChangeText={setStartQuery}
                      placeholder="Search surahs" />
                  </View>
                  <View style={{ marginTop: space.sm }}>
                    {startMatches.list.map((surah, i) => surahPickRow(
                      surah.number,
                      state.startSurah === surah.number,
                      () => {
                        save({ ...state, startSurah: surah.number });
                        setShowStartPicker(false);
                      },
                      i === startMatches.list.length - 1,
                      true,
                    ))}
                    {startMatches.list.length === 0 && (
                      <Text maxFontSizeMultiplier={1.6} style={[s.planHint, { color: colors.muted }]}>
                        No surahs match that search
                      </Text>
                    )}
                    {startMatches.hidden > 0 && (
                      <Text maxFontSizeMultiplier={1.6} style={[s.planHint, { color: colors.muted }]}>
                        {`Search to see ${startMatches.hidden} more surahs`}
                      </Text>
                    )}
                  </View>
                </View>
              )}
            </>
          )}

          <Text maxFontSizeMultiplier={1.5} style={[s.planLabel, { color: colors.text, marginTop: space.xl }]}>
            Daily pace
          </Text>
          <View style={s.paceRow}>
            <NumberSetter value={state.perDay} min={MIN_PER_DAY} max={MAX_PER_DAY}
              onChange={perDay => save({ ...state, perDay })}
              decreaseLabel="Fewer ayahs a day" increaseLabel="More ayahs a day"
              inputLabel="Ayahs a day" />
            <Text maxFontSizeMultiplier={1.5} style={[s.paceUnit, { color: colors.muted }]}>
              ayahs a day
            </Text>
          </View>
          <View style={[s.chipRow, { marginTop: space.md }]}>
            {HIFZ_PACES.map(p => (
              <Chip key={p} label={`${p} ayahs a day`} active={state.perDay === p}
                onPress={() => save({ ...state, perDay: p })} />
            ))}
          </View>
          <Text maxFontSizeMultiplier={1.6} style={[s.planHint, { color: colors.muted }]}>
            {stats.goalTotal === 0
              ? 'Any number from 1 to 200 — your pace, nobody else’s.'
              : `${state.perDay} ayahs a day on your study days, finished by ${prettyDate(stats.finishOn)}`}
          </Text>

          <Text maxFontSizeMultiplier={1.5} style={[s.planLabel, { color: colors.text, marginTop: space.xl }]}>
            Study days
          </Text>
          <View style={s.chipRow}>
            {WEEKDAYS.map(([day, label]) => (
              <Chip key={day} label={label} active={state.studyDays.includes(day)}
                onPress={() => {
                  const next = state.studyDays.includes(day)
                    ? state.studyDays.filter(d => d !== day)
                    : [...state.studyDays, day].sort((a, b) => a - b);
                  if (next.length) save({ ...state, studyDays: next });
                }} />
            ))}
          </View>
          <Text maxFontSizeMultiplier={1.6} style={[s.planHint, { color: colors.muted }]}>
            {state.studyDays.length === 1
              ? 'One study day a week — the rest are rest days, and your streak stays safe.'
              : 'Days you leave off are rest days — no portion, and your streak stays safe.'}
          </Text>

          <Text maxFontSizeMultiplier={1.5} style={[s.planLabel, { color: colors.text, marginTop: space.xl }]}>
            Revision spacing
          </Text>
          <Text maxFontSizeMultiplier={1.6} style={[s.planHint, { color: colors.muted, marginTop: 0 }]}>
            Days before each revision returns, each stage later than the one before. Yours to set.
          </Text>
          {state.reviewIntervals.map((days, stage) => (
            <View key={stage} style={s.intervalRow}>
              <Text maxFontSizeMultiplier={1.5} style={[s.intervalLabel, { color: colors.text }]}>
                {`Revision ${stage + 1}`}
              </Text>
              <NumberSetter value={days} min={1} max={365}
                onChange={next => {
                  const intervals = [...state.reviewIntervals];
                  intervals[stage] = next;
                  save({ ...state, reviewIntervals: sanitiseIntervals(intervals) });
                }}
                decreaseLabel={`Revision ${stage + 1} sooner`}
                increaseLabel={`Revision ${stage + 1} later`}
                inputLabel={`Revision ${stage + 1} after days`} />
              <Text maxFontSizeMultiplier={1.5} style={[s.paceUnit, { color: colors.muted }]}>
                days
              </Text>
            </View>
          ))}

          <Text maxFontSizeMultiplier={1.5} style={[s.planLabel, { color: colors.text, marginTop: space.xl }]}>
            Target finish date
          </Text>
          <View style={s.chipRow}>
            <Chip label="No target" active={!state.targetDate}
              onPress={() => { save({ ...state, targetDate: '' }); setShowDatePicker(false); }} />
            <Chip label={state.targetDate ? prettyDate(state.targetDate) : 'Set a date'}
              active={!!state.targetDate}
              onPress={() => setShowDatePicker(v => !v)} />
          </View>
          {showDatePicker && Platform.OS === 'ios' && (
            <View style={[s.chipRow, { marginTop: space.md }]}>
              <Chip label="Done" active onPress={() => setShowDatePicker(false)} />
            </View>
          )}
          {showDatePicker && (
            <DateTimePicker
              value={state.targetDate
                ? (() => {
                    const [y, m, d] = state.targetDate.split('-').map(Number);
                    return new Date(y, m - 1, d);
                  })()
                : new Date()}
              mode="date"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              minimumDate={new Date()}
              onChange={(event, date) => {
                if (Platform.OS !== 'ios') setShowDatePicker(false);
                if (event.type === 'set' && date) {
                  save({ ...state, targetDate: dayKey(date) });
                }
              }}
            />
          )}
          {!!state.targetDate && (
            <Text maxFontSizeMultiplier={1.6} style={[s.planHint, { color: colors.muted }]}>
              {stats.goalTotal === 0
                ? 'Pick your goal surahs first, then the pace to this date appears here.'
                : stats.remaining === 0
                  ? 'Goal already memorised — MashaAllah.'
                : stats.requiredPerDay === null
                  ? 'No study days left before that date — pick a later date or add study days.'
                  : stats.onTrack
                    ? `Needs ${stats.requiredPerDay} ayahs a day — your pace of ${state.perDay} is on track.`
                    : `Needs ${stats.requiredPerDay} ayahs a day — your pace of ${state.perDay} falls short. Raise the pace or move the date, your call.`}
            </Text>
          )}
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
  planHint: { fontSize: 13, lineHeight: 18, marginTop: space.sm },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  nameInput: {
    borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md, paddingVertical: 12,
    fontSize: 16, fontWeight: '600',
  },
  pickerToggle: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    marginTop: space.md, paddingVertical: space.sm,
    borderRadius: radius.md,
  },
  pickerToggleText: { ...typeScale.headline, flex: 1, minWidth: 0 },
  pickRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingVertical: 8, borderRadius: radius.md,
  },
  pickSeparator: {
    position: 'absolute', left: 46, right: 0, bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  paceRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  paceUnit: { fontSize: 15, fontWeight: '600' },
  numberSetter: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepBtn: {
    width: 44, height: 44, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  numberInput: {
    minWidth: 56, textAlign: 'center',
    borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.sm, paddingVertical: 9,
    fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'],
  },
  intervalRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    marginTop: space.md,
  },
  intervalLabel: { ...typeScale.headline, flex: 1, minWidth: 0 },
});
