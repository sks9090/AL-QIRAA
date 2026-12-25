import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../src/TText';
import {
  ScrollView, StyleSheet, Switch, View,
} from 'react-native';
import AsyncStorage from '../src/storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useColors } from '../src/store';
import {
  AnimatedCount, AnimatedProgress, FadeIn, Group, haptic, ScreenSub, Icon,
  PressScale, SectionHeader, SkeletonRows,
} from '../src/ui';
import { radius, space, type as typeScale } from '../src/theme';

/**
 * Prayer + fasting tracker. Deliberately non-guilt: a missed prayer is
 * information for making it up, not a failure state. Paused days
 * (menstruation, travel, illness) never break a streak and are never
 * counted as missed. Everything stays on this device.
 */

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const;
type Prayer = (typeof PRAYERS)[number];
type PrayerStatus = 'ontime' | 'late' | 'qada' | 'missed';
type FastStatus = 'fasted' | 'missed' | 'excused';

const STATUSES: { key: PrayerStatus; label: string; icon: string }[] = [
  { key: 'ontime', label: 'On time', icon: 'checkmark.circle.fill' },
  { key: 'late', label: 'Late', icon: 'clock.fill' },
  { key: 'qada', label: 'Qada', icon: 'arrow.uturn.backward.circle.fill' },
  { key: 'missed', label: 'Missed', icon: 'circle.dashed' },
];

type DayLog = {
  prayers: Partial<Record<Prayer, PrayerStatus>>;
  fast?: FastStatus;
  paused?: boolean;
};
type TrackerData = {
  days: Record<string, DayLog>;
  /** Prayers owed from before tracking (or marked missed). */
  qadaOwed: number;
  /** Fasts owed (e.g. Ramadan days to make up). */
  fastsOwed: number;
};

const STORAGE_KEY = 'alqiraa:tracker:v1';
const EMPTY: TrackerData = { days: {}, qadaOwed: 0, fastsOwed: 0 };

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

const prayedCount = (log?: DayLog) =>
  PRAYERS.filter(p => {
    const st = log?.prayers?.[p];
    return st === 'ontime' || st === 'late' || st === 'qada';
  }).length;

/** Stored tracker data is never trusted: a single malformed day
 *  (missing prayers object, NaN owed counter) used to crash the
 *  screen or render NaN forever, because every later save re-saved
 *  the poisoned shape. */
const PRAYER_STATUSES: PrayerStatus[] = ['ontime', 'late', 'qada', 'missed'];
const FAST_STATUSES: FastStatus[] = ['fasted', 'missed', 'excused'];
const cleanCount = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
function sanitiseTracker(raw: unknown): TrackerData {
  if (!raw || typeof raw !== 'object') return EMPTY;
  const r = raw as Partial<TrackerData>;
  const days: Record<string, DayLog> = {};
  if (r.days && typeof r.days === 'object' && !Array.isArray(r.days)) {
    for (const [key, value] of Object.entries(r.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !value || typeof value !== 'object') continue;
      const prayers: Partial<Record<Prayer, PrayerStatus>> = {};
      const rawPrayers = (value as DayLog).prayers;
      if (rawPrayers && typeof rawPrayers === 'object') {
        for (const prayer of PRAYERS) {
          const st = rawPrayers[prayer];
          if (st && PRAYER_STATUSES.includes(st)) prayers[prayer] = st;
        }
      }
      days[key] = {
        prayers,
        fast: FAST_STATUSES.includes((value as DayLog).fast as FastStatus)
          ? (value as DayLog).fast : undefined,
        paused: (value as DayLog).paused === true,
      };
    }
  }
  return { days, qadaOwed: cleanCount(r.qadaOwed), fastsOwed: cleanCount(r.fastsOwed) };
}

/** A day counts toward the streak when all five were prayed, or it was paused. */
const dayComplete = (log?: DayLog) => !!log && (log.paused || prayedCount(log) === 5);

function computeStreak(days: Record<string, DayLog>): number {
  let streak = 0;
  let cursor = new Date();
  // Today not being finished yet never breaks anything.
  if (!dayComplete(days[dayKey(cursor)])) cursor = addDays(cursor, -1);
  while (dayComplete(days[dayKey(cursor)])) {
    if (!days[dayKey(cursor)]?.paused) streak++;
    cursor = addDays(cursor, -1);
    if (streak > 3650) break;
  }
  return streak;
}

export default function Tracker() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<TrackerData>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [todayStamp, setTodayStamp] = useState(() => dayKey(new Date()));
  const [selectedKey, setSelectedKey] = useState(() => dayKey(new Date()));
  const [weekOffset, setWeekOffset] = useState(0);

  // Serialised, latest-only writes + a synchronous ref: rapid taps
  // on different prayers used to compute from the same stale render
  // closure and lose each other's changes, and unserialised
  // AsyncStorage writes could land out of order.
  const dataRef = useRef(data);
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  const queuedRef = useRef<TrackerData | null>(null);
  const flushWrites = useCallback(() => {
    const snapshot = queuedRef.current;
    if (!snapshot) return;
    queuedRef.current = null;
    writeChainRef.current = writeChainRef.current.then(() =>
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot)).catch(() => {}));
  }, []);
  const persist = useCallback((next: TrackerData) => {
    dataRef.current = next;
    setData(next);
    queuedRef.current = next;
    flushWrites();
  }, [flushWrites]);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY).then(raw => {
      if (!alive || !raw) return;
      try {
        const restored = sanitiseTracker(JSON.parse(raw));
        dataRef.current = restored;
        setData(restored);
      } catch { /* corrupt storage: start fresh rather than crash */ }
    }).catch(() => {}).finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; flushWrites(); };
  }, [flushWrites]);

  // The screen stays mounted across midnight in the stack: "today",
  // the week grid and the streak must roll over on focus/foreground.
  const selectedRef = useRef(selectedKey);
  selectedRef.current = selectedKey;
  const refreshToday = useCallback(() => {
    const nowKey = dayKey(new Date());
    setTodayStamp(prev => {
      if (prev !== nowKey && selectedRef.current === prev) {
        setSelectedKey(nowKey);
        setWeekOffset(0);
      }
      return nowKey;
    });
  }, []);
  useFocusEffect(useCallback(() => { refreshToday(); }, [refreshToday]));
  useEffect(() => {
    const nowDate = new Date();
    const midnight = new Date(nowDate.getFullYear(), nowDate.getMonth(),
      nowDate.getDate() + 1, 0, 0, 5);
    const id = setTimeout(refreshToday,
      Math.max(1000, midnight.getTime() - nowDate.getTime()));
    return () => clearTimeout(id);
  }, [todayStamp, refreshToday]);

  const today = todayStamp;
  const log: DayLog = data.days[selectedKey] ?? { prayers: {} };
  const isToday = selectedKey === today;

  const setDay = useCallback((patch: Partial<DayLog>, owedDelta = 0, fastDelta = 0) => {
    const base = dataRef.current;
    const current = base.days[selectedKey] ?? { prayers: {} };
    persist({
      days: { ...base.days, [selectedKey]: { ...current, ...patch } },
      qadaOwed: Math.max(0, base.qadaOwed + owedDelta),
      fastsOwed: Math.max(0, base.fastsOwed + fastDelta),
    });
  }, [persist, selectedKey]);

  const setPrayer = useCallback((prayer: Prayer, status: PrayerStatus) => {
    const currentLog = dataRef.current.days[selectedKey] ?? { prayers: {} };
    const prev = currentLog.prayers[prayer];
    const next = prev === status ? undefined : status; // tap again to clear
    const owedDelta = (next === 'missed' ? 1 : 0) - (prev === 'missed' ? 1 : 0);
    const prayers = { ...currentLog.prayers };
    if (next) prayers[prayer] = next; else delete prayers[prayer];
    setDay({ prayers }, owedDelta);
  }, [selectedKey, setDay]);

  const setFast = useCallback((fast: FastStatus) => {
    const prev = (dataRef.current.days[selectedKey] ?? { prayers: {} }).fast;
    const next = prev === fast ? undefined : fast;
    const fastDelta = (next === 'missed' ? 1 : 0) - (prev === 'missed' ? 1 : 0);
    setDay({ fast: next }, 0, fastDelta);
  }, [selectedKey, setDay]);

  // Pausing a day means its prayers/fast are not owed. If the user
  // marked some missed first and then realised the day was excused,
  // the owed counters must give those back — previously they stayed
  // owed forever and the chips were disabled so they could not be
  // cleared while paused.
  const setPaused = useCallback((on: boolean) => {
    haptic('selection');
    if (!on) { setDay({ paused: false }); return; }
    const current = dataRef.current.days[selectedKey] ?? { prayers: {} };
    const prayers = { ...current.prayers };
    let missedPrayers = 0;
    for (const prayer of PRAYERS) {
      if (prayers[prayer] === 'missed') { delete prayers[prayer]; missedPrayers++; }
    }
    const missedFast = current.fast === 'missed';
    setDay(
      { paused: true, prayers, fast: missedFast ? 'excused' : current.fast },
      -missedPrayers,
      missedFast ? -1 : 0,
    );
  }, [selectedKey, setDay]);

  const streak = useMemo(() => computeStreak(data.days), [data.days, todayStamp]);
  const totalFasted = useMemo(
    () => Object.values(data.days).filter(d => d.fast === 'fasted').length, [data.days]);
  const totalPrayed = useMemo(
    () => Object.values(data.days).reduce((n, d) => n + prayedCount(d), 0), [data.days]);

  // Previous weeks are reachable: on Monday, yesterday (Sunday) used
  // to be impossible to log or correct at all.
  const week = useMemo(() => {
    const base = new Date(`${todayStamp}T12:00:00`);
    const monday = addDays(base, -((base.getDay() + 6) % 7) + weekOffset * 7);
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }, [todayStamp, weekOffset]);
  const shiftWeek = useCallback((dir: number) => {
    setWeekOffset(prev => {
      const next = Math.min(0, prev + dir);
      if (next !== prev) {
        const base = new Date(`${dayKey(new Date())}T12:00:00`);
        const monday = addDays(base, -((base.getDay() + 6) % 7) + next * 7);
        const keys = Array.from({ length: 7 }, (_, i) => dayKey(addDays(monday, i)));
        if (!keys.includes(selectedRef.current)) {
          setSelectedKey(next === 0 ? dayKey(new Date()) : keys[0]);
        }
      }
      return next;
    });
  }, []);

  const badges = [
    { label: 'First full day', earned: Object.values(data.days).some(d => prayedCount(d) === 5) },
    { label: '3-day streak', earned: streak >= 3 },
    { label: '7-day streak', earned: streak >= 7 },
    { label: '30-day streak', earned: streak >= 30 },
    { label: '10 fasts logged', earned: totalFasted >= 10 },
    { label: '100 prayers logged', earned: totalPrayed >= 100 },
  ];

  const statusColor = (st?: PrayerStatus) =>
    st === 'ontime' ? colors.primary
      : st === 'late' || st === 'qada' ? colors.goldLight
        : colors.muted;

  const selectedDate = new Date(`${selectedKey}T12:00:00`);
  const selectedLabel = isToday
    ? 'Today'
    : selectedDate.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: insets.bottom + 148 }}>
      <ScreenSub text="A gentle record, kept only on this device" />
      {!loaded ? <SkeletonRows count={5} /> : (
      <FadeIn>
        <View style={[s.summary, {
          backgroundColor: colors.surface, borderColor: colors.border,
        }]}>
          <View style={[s.summaryTile, {
            backgroundColor: streak > 0 ? '#9A3412' : colors.primarySoft,
          }]}>
            <Icon name="flame.fill" size={24}
              color={streak > 0 ? '#FFFFFF' : colors.primary} weight="medium" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.5} style={[s.summaryText, { color: colors.text }]}>
              {streak > 0
                ? `${streak}-day streak — may Allah accept it`
                : 'Every prayer counts. Log today to begin.'}
            </Text>
            <Text style={[s.summarySub, { color: colors.muted }]}>
              Missed one? Mark it, make it up when you can. Nothing here is
              lost, and paused days never break a streak.
            </Text>
          </View>
        </View>

        <SectionHeader title={weekOffset === 0 ? 'This week'
          : `Week of ${week[0].toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`} />
        <Group>
          <View style={s.weekNav}>
            <PressScale onPress={() => shiftWeek(-1)} haptic="selection"
              accessibilityLabel="Previous week"
              style={[s.weekNavBtn, { backgroundColor: colors.surface2 }]}>
              <Icon name="chevron.left" size={15} color={colors.primary} weight="semibold" />
            </PressScale>
            <Text style={[s.weekNavLabel, { color: colors.muted }]}>
              {weekOffset === 0 ? 'Tap a day to log it'
                : weekOffset === -1 ? 'Last week' : `${-weekOffset} weeks ago`}
            </Text>
            <PressScale onPress={() => shiftWeek(1)} haptic="selection"
              disabled={weekOffset === 0}
              accessibilityLabel="Next week"
              style={[s.weekNavBtn, { backgroundColor: colors.surface2 },
                weekOffset === 0 && { opacity: 0.35 }]}>
              <Icon name="chevron.right" size={15} color={colors.primary} weight="semibold" />
            </PressScale>
          </View>
          <View style={s.weekRow}>
            {week.map(d => {
              const key = dayKey(d);
              const dayLog = data.days[key];
              const count = prayedCount(dayLog);
              const selected = key === selectedKey;
              const future = key > today;
              return (
                <PressScale key={key} disabled={future} haptic="selection"
                  accessibilityLabel={`${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}${key === today ? ', today' : ''}: ${dayLog?.paused ? 'paused day' : `${count} of 5 prayers prayed`}`}
                  accessibilityHint={future ? undefined : 'Double tap to log this day'}
                  selected={selected}
                  onPress={() => setSelectedKey(key)}
                  style={[s.dayCell, selected && { backgroundColor: colors.primarySoft }]}>
                  <Text maxFontSizeMultiplier={1.3}
                    style={[s.dayName, { color: selected ? colors.primary : colors.muted }]}>
                    {d.toLocaleDateString(undefined, { weekday: 'narrow' })}
                  </Text>
                  <Text maxFontSizeMultiplier={1.3}
                    style={[s.dayNum, { color: colors.text, opacity: future ? 0.35 : 1 }]}>
                    {d.getDate()}
                  </Text>
                  <View style={s.dots} accessibilityElementsHidden>
                    {dayLog?.paused
                      ? <Icon name="pause.circle.fill" size={12} color={colors.gold} />
                      : PRAYERS.map(p => (
                        <View key={p} style={[s.dot, {
                          backgroundColor: dayLog?.prayers[p] && dayLog.prayers[p] !== 'missed'
                            ? colors.primary : colors.surface2,
                        }]} />
                      ))}
                  </View>
                </PressScale>
              );
            })}
          </View>
        </Group>

        <SectionHeader title={selectedLabel} />
        <Group>
          <View style={[s.pauseRow, {
            borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
          }]}>
            <View style={{ flex: 1 }}>
              <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]}>
                Paused day
              </Text>
              <Text style={[s.rowSub, { color: colors.muted }]}>
                Menstruation, travel or illness — prayers aren’t owed and
                the streak rests.
              </Text>
            </View>
            <Switch value={!!log.paused}
              onValueChange={setPaused}
              accessibilityHint="Menstruation, travel or illness. Prayers are not owed and the streak rests." 
              trackColor={{ true: colors.primary, false: colors.surface2 }}
              ios_backgroundColor={colors.surface2}
              accessibilityLabel="Paused day" />
          </View>
          {PRAYERS.map((prayer, i) => {
            const current = log.prayers[prayer];
            return (
              <View key={prayer} style={[s.prayerRow,
                i < PRAYERS.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
                }]}>
                <View style={s.prayerHead}>
                  <Icon name={current ? STATUSES.find(x => x.key === current)!.icon : 'circle'}
                    size={22} color={statusColor(current)} weight="medium" />
                  <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]}>
                    {prayer}
                  </Text>
                  {!!current && (
                    <Text style={[s.statusLabel, { color: statusColor(current) }]}>
                      {STATUSES.find(x => x.key === current)!.label}
                    </Text>
                  )}
                </View>
                <View style={[s.statusRow, log.paused && { opacity: 0.45 }]}>
                  {STATUSES.map(st => {
                    const active = current === st.key;
                    return (
                      <PressScale key={st.key} haptic="selection" selected={active} role="radio"
                        disabled={!!log.paused}
                        accessibilityLabel={`${prayer}: ${st.label}${active ? ', selected. Tap to clear' : ''}`}
                        onPress={() => setPrayer(prayer, st.key)}
                        style={[s.statusChip, {
                          backgroundColor: active ? colors.primarySoft : colors.surface2,
                          borderColor: active ? colors.primary : 'transparent',
                        }]}>
                        <Text maxFontSizeMultiplier={1.4} style={[s.statusChipText, {
                          color: active ? colors.primary : colors.muted,
                          fontWeight: '600',
                        }]}>{st.label}</Text>
                      </PressScale>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </Group>
        {!log.paused && (
          <View style={s.progressWrap}>
            <AnimatedProgress pct={prayedCount(log) / 5} height={5}
              label={`Prayers ${isToday ? 'today' : 'that day'}: ${prayedCount(log)} of 5`} />
            <Text style={[s.progressLabel, { color: colors.muted }]}>
              {prayedCount(log)} of 5 prayed{isToday ? ' today' : ''}
            </Text>
          </View>
        )}

        <SectionHeader title="Fasting" />
        <Group>
          <View style={s.fastRow}>
            {([
              { key: 'fasted' as FastStatus, label: 'Fasted' },
              { key: 'missed' as FastStatus, label: 'Missed — to make up' },
              { key: 'excused' as FastStatus, label: 'Excused' },
            ]).map(f => {
              const active = log.fast === f.key;
              return (
                <PressScale key={f.key} haptic="selection" selected={active} role="radio"
                  accessibilityLabel={`Fast ${selectedLabel.toLowerCase()}: ${f.label}${active ? ', selected. Tap to clear' : ''}`}
                  onPress={() => setFast(f.key)}
                  style={[s.statusChip, s.fastChip, {
                    backgroundColor: active ? colors.primarySoft : colors.surface2,
                    borderColor: active ? colors.primary : 'transparent',
                  }]}>
                  <Text maxFontSizeMultiplier={1.4} style={[s.statusChipText, {
                    color: active ? colors.primary : colors.muted,
                    fontWeight: '600',
                  }]}>{f.label}</Text>
                </PressScale>
              );
            })}
          </View>
        </Group>

        <SectionHeader title="Making up" />
        <Group>
          {([
            {
              title: 'Qada prayers owed', value: data.qadaOwed,
              sub: 'Marking a prayer missed adds one — tap minus as you make them up',
              set: (v: number) => persist({ ...dataRef.current, qadaOwed: Math.max(0, v) }),
            },
            {
              title: 'Fasts owed', value: data.fastsOwed,
              sub: 'Ramadan or other fasts to make up',
              set: (v: number) => persist({ ...dataRef.current, fastsOwed: Math.max(0, v) }),
            },
          ]).map((row, i, arr) => (
            <View key={row.title} style={[s.counterRow,
              i < arr.length - 1 && {
                borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
              }]}>
              <View style={{ flex: 1 }}>
                <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]}>
                  {row.title}
                </Text>
                <Text style={[s.rowSub, { color: colors.muted }]}>{row.sub}</Text>
              </View>
              <PressScale haptic="selection" disabled={row.value === 0}
                accessibilityLabel={`One fewer ${row.title.toLowerCase()}`}
                onPress={() => row.set(row.value - 1)}
                style={[s.stepBtn, { backgroundColor: colors.surface2 }]}>
                <Icon name="minus" size={16} color={colors.primary} weight="semibold" />
              </PressScale>
              <AnimatedCount value={row.value}
                style={[s.counterValue, { color: colors.text }]} />
              <PressScale haptic="selection"
                accessibilityLabel={`One more ${row.title.toLowerCase()}`}
                onPress={() => row.set(row.value + 1)}
                style={[s.stepBtn, { backgroundColor: colors.surface2 }]}>
                <Icon name="plus" size={16} color={colors.primary} weight="semibold" />
              </PressScale>
            </View>
          ))}
        </Group>

        <SectionHeader title="Milestones" />
        <Text maxFontSizeMultiplier={1.6} style={[s.caption, { color: colors.muted }]}>
          {badges.filter(b => b.earned).length} of {badges.length} earned — one prayer at a time.
        </Text>
        <Group>
          {badges.map((b, i) => (
            <View key={b.label} style={[s.badgeRow,
              i < badges.length - 1 && {
                borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
              }]}>
              <Icon name={b.earned ? 'checkmark.seal.fill' : 'seal'}
                size={22} color={b.earned ? colors.gold : colors.muted} weight="medium" />
              <Text maxFontSizeMultiplier={1.6}
                accessibilityLabel={`${b.label}: ${b.earned ? 'earned' : 'not yet earned'}`}
                style={[s.badgeLabel, { color: b.earned ? colors.text : colors.muted }]}>
                {b.label}
              </Text>
              {b.earned && <Text style={[s.earned, { color: colors.primary }]}>Earned</Text>}
            </View>
          ))}
        </Group>
      </FadeIn>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  summary: {
    flexDirection: 'row', alignItems: 'center', gap: 16,
    marginHorizontal: space.gutter, marginTop: space.sm,
    borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: 20,
  },
  summaryTile: {
    width: 52, height: 52, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
  },
  summaryText: { fontSize: 19, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2 },
  summarySub: { fontSize: 14, lineHeight: 20, marginTop: 4 },
  caption: {
    paddingHorizontal: space.gutter, marginBottom: space.md,
    ...typeScale.footnote, lineHeight: 19,
  },
  weekNav: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingTop: 14,
  },
  weekNavBtn: {
    width: 44, height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
  },
  weekNavLabel: { fontSize: 13, fontWeight: '600' },
  weekRow: { flexDirection: 'row', paddingHorizontal: 10, paddingTop: 6, paddingBottom: 14, gap: 2 },
  dayCell: {
    flex: 1, alignItems: 'center', gap: 4, borderRadius: radius.lg,
    paddingVertical: 12, minHeight: 82, justifyContent: 'center',
  },
  dayName: { fontSize: 12, fontWeight: '600' },
  dayNum: { fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dots: { flexDirection: 'row', gap: 3, height: 12, alignItems: 'center' },
  dot: { width: 5, height: 5, borderRadius: 3 },
  pauseRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 18 },
  rowTitle: { fontSize: 16, fontWeight: '600', letterSpacing: -0.1 },
  rowSub: { ...typeScale.footnote, marginTop: 2 },
  prayerRow: { paddingHorizontal: 18, paddingVertical: 16, gap: 12 },
  prayerHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statusLabel: { marginLeft: 'auto', fontSize: 13, fontWeight: '600' },
  statusRow: { flexDirection: 'row', gap: 8 },
  statusChip: {
    flex: 1, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: 6,
    minHeight: 48, alignItems: 'center', justifyContent: 'center',
  },
  statusChipText: { fontSize: 14 },
  progressWrap: { paddingHorizontal: space.gutter, marginTop: 16, gap: 8 },
  progressLabel: { fontSize: 13, fontVariant: ['tabular-nums'] },
  fastRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', padding: 18 },
  fastChip: { flexGrow: 1, flexBasis: '30%', alignItems: 'center', paddingHorizontal: 10 },
  counterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingVertical: 16 },
  stepBtn: { width: 48, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  counterValue: {
    fontSize: 19, fontWeight: '700', minWidth: 36, textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, minHeight: 60 },
  badgeLabel: { flex: 1, fontSize: 15, fontWeight: '500' },
  earned: { fontSize: 13, fontWeight: '600' },
});
