import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../src/TText';
import {
  Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { localeTag } from '../src/i18n';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { fetchHijriMonth, HijriDay } from '../src/api';
import {
  computePrayerDay, formatTiming, hijriFromDate, isValidCoords,
} from '../src/prayerCalc';
import type { Settings } from '../src/store';
import { civilDateToLocalDate, civilToday, resolveTimeZone } from '../src/region';
import { useColors, useSettings } from '../src/store';
import { Card, ErrorBox, FadeIn, haptic, ScreenSub, Icon, PressScale, SkeletonRows, type ThemeColors } from '../src/ui';
import { radius, space, type as typeScale } from '../src/theme';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HIJRI_MONTHS = ['Muharram', 'Safar', 'Rabi al-awwal', 'Rabi al-thani',
  'Jumada al-awwal', 'Jumada al-thani', 'Rajab', 'Shaban', 'Ramadan',
  'Shawwal', 'Dhul-Qadah', 'Dhul-Hijjah'];

/** "25 Dec 2026" -> Date (local), or null. */
function parseGregorian(readable: string): Date | null {
  if (!readable || typeof readable !== 'string') return null;
  const [d, mon, y] = readable.split(' ');
  const m = MONTHS_SHORT.indexOf(mon);
  const day = Number(d); const year = Number(y);
  if (m < 0 || !Number.isInteger(day) || day < 1 || day > 31
    || !Number.isInteger(year)) return null;
  const date = new Date(year, m, day);
  return date.getDate() === day ? date : null;
}

const readableOf = (d: Date) =>
  `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;

/**
 * Offline fallback month, built entirely on-device from the Intl
 * islamic-umalqura calendar. The calendar used to be a dead error
 * box offline even though every date in it is computable locally.
 * Fajr/Maghrib are included when synced coords are known; city-only
 * users get the dates with times omitted rather than invented.
 * Moon sighting can shift a month boundary by a day — the UI says so.
 */
function buildLocalMonth(hYear: number, hMonth: number, settings: Settings): HijriDay[] | null {
  const tz = resolveTimeZone(settings.timezone);
  const todayHijri = hijriFromDate(new Date(), tz);
  if (!todayHijri?.monthNumber || !todayHijri.yearNumber || !todayHijri.dayNumber) return null;
  const approxDays = Math.round(
    ((hYear - todayHijri.yearNumber) * 12 + (hMonth - todayHijri.monthNumber)) * 29.53)
    - (todayHijri.dayNumber - 1);
  let start: Date | null = null;
  for (let offset = approxDays - 45; offset <= approxDays + 45; offset++) {
    const candidate = new Date();
    candidate.setDate(candidate.getDate() + offset);
    const h = hijriFromDate(candidate);
    if (h?.yearNumber === hYear && h.monthNumber === hMonth && h.dayNumber === 1) {
      start = candidate;
      break;
    }
  }
  if (!start) return null;
  const coords = { latitude: settings.latitude ?? NaN, longitude: settings.longitude ?? NaN };
  const days: HijriDay[] = [];
  for (let i = 0; i < 31; i++) {
    const date = new Date(start);
    date.setDate(date.getDate() + i);
    const h = hijriFromDate(date, tz);
    if (!h || h.yearNumber !== hYear || h.monthNumber !== hMonth) break;
    let fajr = ''; let maghrib = '';
    if (coords && isValidCoords(coords)) {
      try {
        const day = computePrayerDay(coords, date, {
          method: settings.method, madhab: settings.madhab,
          highLatitude: settings.highLatitude, adjustments: settings.adjustments,
          timeZone: tz,
        });
        fajr = day.timings.Fajr;
        maghrib = day.timings.Maghrib;
      } catch { /* dates still useful without times */ }
    }
    days.push({
      gregorian: readableOf(date),
      hijriDay: String(h.dayNumber),
      hijriMonth: HIJRI_MONTHS[hMonth - 1],
      hijriYear: String(hYear),
      weekday: date.toLocaleDateString(localeTag(settings.uiLanguage), { weekday: 'long' }),
      fajr, maghrib,
    });
  }
  return days.length >= 29 ? days : null;
}

const DayCell = memo(function DayCell({ day, isToday, isFriday, isRamadan, selected, colors, onPress }: {
  day: HijriDay; isToday: boolean; isFriday: boolean; isRamadan: boolean;
  selected: boolean; colors: ThemeColors; onPress: (d: HijriDay) => void;
}) {
  const gregDay = (day.gregorian ?? '').split(' ')[0] ?? '';
  return (
    <Pressable onPress={() => onPress(day)} accessibilityRole="button"
      accessibilityLabel={`${day.weekday} ${day.hijriDay} ${day.hijriMonth}, ${day.gregorian}${isToday ? ', today' : ''}${isFriday ? ', Jumuah' : ''}`}
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        s.cell,
        selected && !isToday && { backgroundColor: colors.primarySoft, borderColor: colors.primary },
        isToday && { backgroundColor: colors.primary, borderColor: colors.primary },
        pressed && { backgroundColor: 'rgba(127,127,127,0.16)' },
      ]}>
      <Text maxFontSizeMultiplier={1.25} style={[s.cellHijri,
        { color: isToday ? colors.onPrimary : colors.text },
        isToday && { fontWeight: '700' }]}>
        {day.hijriDay}
      </Text>
      <Text maxFontSizeMultiplier={1.25} style={[s.cellGreg,
        { color: isToday ? colors.onPrimary : colors.muted, opacity: isToday ? 0.85 : 1 }]}>
        {gregDay}
      </Text>
      <View style={s.cellDots}>
        {isFriday && <View style={[s.dot,
          { backgroundColor: isToday ? colors.onPrimary : colors.gold }]} />}
        {isRamadan && <Icon name="moon.fill" size={8}
          color={isToday ? colors.onPrimary : colors.gold} />}
      </View>
    </Pressable>
  );
});

export default function Calendar() {
  const colors = useColors();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();
  // Initialise from the local Hijri date synchronously. The screen
  // used to start on a hardcoded month (Rajab 1448), fetch that
  // wrong month, then jump — and stay wrong forever if that first
  // city fetch failed offline.
  const [initialHijri] = useState(() => hijriFromDate(new Date(), resolveTimeZone(settings.timezone)));
  // Optimistic local month: the grid is computable on-device, so
  // first paint shows the real month instead of a skeleton while
  // load() runs (and, without coords, while the fetch is in flight).
  const [initialDays] = useState<HijriDay[]>(() => (
    initialHijri?.yearNumber && initialHijri.monthNumber
      ? buildLocalMonth(initialHijri.yearNumber, initialHijri.monthNumber, settings) ?? []
      : []));
  const [days, setDays] = useState<HijriDay[]>(initialDays);
  const [hYear, setHYear] = useState(initialHijri?.yearNumber ?? 1448);
  const [hMonth, setHMonth] = useState(initialHijri?.monthNumber ?? 7);
  const [todayHijri, setTodayHijri] = useState<{ y: number; m: number } | null>(
    initialHijri?.yearNumber && initialHijri.monthNumber
      ? { y: initialHijri.yearNumber, m: initialHijri.monthNumber } : null);
  const [selected, setSelected] = useState<HijriDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [localFallback, setLocalFallback] = useState(false);
  const [loading, setLoading] = useState(initialDays.length === 0);
  const loadGenRef = useRef(0);
  const daysForRef = useRef(initialDays.length && initialHijri?.yearNumber && initialHijri.monthNumber
    ? `${initialHijri.yearNumber}-${initialHijri.monthNumber}` : '');
  const daysRef = useRef(days);
  daysRef.current = days;
  // Revisited months render from cache instantly; the settings
  // signature in the key keeps prayer times honest after a change.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const monthCacheRef = useRef(new Map<string, HijriDay[]>());
  const localMonth = useCallback((y: number, m: number): HijriDay[] | null => {
    const st = settingsRef.current;
    const key = [y, m, st.latitude, st.longitude, st.timezone, st.method,
      st.madhab, st.highLatitude, JSON.stringify(st.adjustments), st.uiLanguage].join('|');
    const hit = monthCacheRef.current.get(key);
    if (hit) return hit;
    const built = buildLocalMonth(y, m, st);
    if (built) monthCacheRef.current.set(key, built);
    return built;
  }, []);

  const load = useCallback(async () => {
    const gen = ++loadGenRef.current;
    const targetKey = `${hYear}-${hMonth}`;
    setError(null);
    // Optimistic local month, applied synchronously: month changes
    // swap grid-for-grid with no skeleton and no cleared selection.
    // Only a first load with nothing local to show may skeleton.
    const optimistic = localMonth(hYear, hMonth);
    if (optimistic) {
      daysForRef.current = targetKey;
      setDays(optimistic);
      setLocalFallback(false);
      setLoading(false);
    } else if (daysRef.current.length === 0) {
      setLoading(true);
    }
    try {
      // Saved place known (GPS or manual city): the local month is
      // final — exact Fajr/Maghrib for that region, works offline.
      const hasCoords = settings.latitude !== null && settings.longitude !== null;
      if (hasCoords && optimistic) {
        setLocalFallback(false);
        return;
      }
      const fetched = await fetchHijriMonth(
        settings.city, settings.country, settings.method, hYear, hMonth);
      if (gen !== loadGenRef.current) return;
      if (!fetched.length) throw new Error('empty month');
      daysForRef.current = targetKey;
      setLocalFallback(false);
      setDays(fetched);
    } catch {
      if (gen !== loadGenRef.current) return;
      const local = localMonth(hYear, hMonth);
      if (local) {
        daysForRef.current = targetKey;
        setLocalFallback(true);
        setDays(local);
      } else {
        setError('The Hijri calendar could not load just now. It will be here when you are back online.');
      }
    } finally { if (gen === loadGenRef.current) setLoading(false); }
  }, [settings.city, settings.country, settings.method, settings.latitude, settings.longitude, settings.timezone, settings.madhab, settings.highLatitude, settings.adjustments, hYear, hMonth, localMonth]);
  useEffect(() => { load(); }, [load]);

  const [todayReadable, setTodayReadable] = useState(() => readableOf(civilDateToLocalDate(civilToday(resolveTimeZone(settings.timezone)))));
  // Left open across midnight (or returned to next day), "today"
  // must move — and if the user was viewing the then-current month,
  // follow them into the new one.
  const viewingRef = useRef({ hYear, hMonth, todayHijri });
  viewingRef.current = { hYear, hMonth, todayHijri };
  useFocusEffect(useCallback(() => {
    setTodayReadable(readableOf(civilDateToLocalDate(civilToday(resolveTimeZone(settingsRef.current.timezone)))));
    const h = hijriFromDate(new Date(), resolveTimeZone(settingsRef.current.timezone));
    if (!h?.yearNumber || !h.monthNumber) return;
    const prev = viewingRef.current;
    if (prev.todayHijri
      && (prev.todayHijri.y !== h.yearNumber || prev.todayHijri.m !== h.monthNumber)) {
      if (prev.hYear === prev.todayHijri.y && prev.hMonth === prev.todayHijri.m) {
        setHYear(h.yearNumber);
        setHMonth(h.monthNumber);
      }
      setTodayHijri({ y: h.yearNumber, m: h.monthNumber });
    }
  }, []));

  // Default selection: today when it is in view, otherwise the 1st.
  useEffect(() => {
    if (!days.length) return;
    setSelected(prev =>
      prev && days.some(d => d.gregorian === prev.gregorian)
        ? prev
        : days.find(d => d.gregorian === todayReadable) ?? days[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  // Compute from current values directly: calling setHYear inside a
  // setHMonth updater is impure, and React may invoke updaters twice
  // (StrictMode dev), skipping a year.
  const shift = useCallback((dir: number) => {
    haptic('selection');
    let nextMonth = hMonth + dir;
    let nextYear = hYear;
    if (nextMonth > 12) { nextMonth = 1; nextYear += 1; }
    if (nextMonth < 1) { nextMonth = 12; nextYear -= 1; }
    // Grid and title change in one batch — never the old grid (or a
    // skeleton) under the new month's title.
    const local = localMonth(nextYear, nextMonth);
    if (local) { daysForRef.current = `${nextYear}-${nextMonth}`; setDays(local); }
    setHMonth(nextMonth);
    setHYear(nextYear);
  }, [hMonth, hYear, localMonth]);

  const goToday = useCallback(() => {
    if (!todayHijri) return;
    const local = localMonth(todayHijri.y, todayHijri.m);
    if (local) { daysForRef.current = `${todayHijri.y}-${todayHijri.m}`; setDays(local); }
    setHYear(todayHijri.y); setHMonth(todayHijri.m);
  }, [todayHijri, localMonth]);

  const pickDay = useCallback((d: HijriDay) => { haptic('selection'); setSelected(d); }, []);

  const isRamadan = hMonth === 9;
  const viewingToday = todayHijri !== null && todayHijri.y === hYear && todayHijri.m === hMonth;
  // Countdown is from today, not from whichever month is being
  // previewed (viewing Shawwal used to claim Ramadan was 11 months
  // away even when it had just ended).
  const monthsToRamadan = todayHijri ? (9 - todayHijri.m + 12) % 12 : 0;
  const ramadanNote = !days[0] ? ''
    : isRamadan && viewingToday
      ? 'Ramadan Mubarak — Fajr is suhoor end, Maghrib is iftar.'
      : isRamadan
        ? 'Previewing Ramadan — Fajr is suhoor end, Maghrib is iftar.'
        : viewingToday && monthsToRamadan > 0
          ? `Ramadan begins in about ${monthsToRamadan} Hijri month${monthsToRamadan === 1 ? '' : 's'} — use the arrows to preview it.`
          : '';
  const monthTitle = `${HIJRI_MONTHS[hMonth - 1]} ${hYear} AH`;
  const gregRange = days.length
    ? `${days[0].gregorian} – ${days[days.length - 1].gregorian}` : '';
  // Monday-first grid offset from the 1st day's Gregorian date.
  const offset = useMemo(() => {
    const first = days[0] ? parseGregorian(days[0].gregorian) : null;
    return first ? (first.getDay() + 6) % 7 : 0;
  }, [days]);
  const cells = useMemo<(HijriDay | null)[]>(
    () => [...Array.from({ length: offset }, () => null), ...days], [offset, days]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: insets.bottom + 148 }}>
      <ScreenSub text={`${monthTitle} · ${settings.city}`} />

      <View style={s.nav}>
        <PressScale onPress={() => shift(-1)} accessibilityLabel="Previous month"
          style={[s.navButton, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Icon name="chevron.left" size={16} color={colors.primary} weight="semibold" />
        </PressScale>
        <View style={{ flex: 1 }}>
          <View style={s.monthTitleRow}>
            {isRamadan && <Icon name="moon.stars.fill" size={17} color={colors.gold} />}
            <Text accessibilityRole="header" accessibilityLiveRegion="polite"
              maxFontSizeMultiplier={1.4} style={[s.monthTitle, { color: colors.text }]}>{monthTitle}</Text>
          </View>
          {!!gregRange && <Text style={[s.gregRange, { color: colors.muted }]}>{gregRange}</Text>}
        </View>
        <PressScale onPress={() => shift(1)} accessibilityLabel="Next month"
          style={[s.navButton, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Icon name="chevron.right" size={16} color={colors.primary} weight="semibold" />
        </PressScale>
      </View>

      {!!todayHijri && !viewingToday && (
        <PressScale onPress={goToday} accessibilityLabel="Go to current month"
          style={[s.todayPill, { backgroundColor: colors.primarySoft }]}>
          <Icon name="calendar" size={14} color={colors.primary} weight="semibold" />
          <Text style={[s.todayPillText, { color: colors.primary }]}>Back to this month</Text>
        </PressScale>
      )}

      {!!ramadanNote && (
        <Card style={{
          marginHorizontal: space.gutter, marginBottom: 18, padding: 20,
          backgroundColor: isRamadan ? colors.primarySoft : colors.surface,
          borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
        }}>
          <View style={s.noteRow}>
            <View style={[s.noteIcon, { backgroundColor: isRamadan ? colors.primary : colors.surface2 }]}>
              <Icon name="moon.stars.fill" size={18}
                color={isRamadan ? colors.onPrimary : colors.gold} />
            </View>
            <Text style={[s.note, { color: colors.text }]}>{ramadanNote}</Text>
          </View>
        </Card>
      )}

      {localFallback && days.length > 0 && (
        <Text style={[s.fallbackNote, { color: colors.muted }]}>
          Showing the calculated calendar from this phone — local moon
          sighting may shift a month boundary by a day.
        </Text>
      )}
      {error && <ErrorBox message={error} onRetry={load} />}
      {loading && days.length === 0 ? <SkeletonRows /> : days.length > 0 && (
        <FadeIn>
          <View style={[s.gridCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={s.weekRow}>
              {WEEKDAYS.map((w, i) => (
                <Text key={w} style={[s.weekday,
                  { color: i === 4 ? colors.gold : colors.muted }]}>{w}</Text>
              ))}
            </View>
            <View style={s.grid}>
              {cells.map((d, i) => d === null
                ? <View key={`blank-${i}`} style={s.cellBlank} />
                : (
                  <DayCell key={d.gregorian} day={d}
                    isToday={d.gregorian === todayReadable}
                    isFriday={(parseGregorian(d.gregorian)?.getDay() ?? -1) === 5}
                    isRamadan={isRamadan}
                    selected={selected?.gregorian === d.gregorian}
                    colors={colors}
                    onPress={pickDay} />
                ))}
            </View>
            <View style={[s.legend, { borderTopColor: colors.separator }]}>
              <View style={s.legendItem}>
                <View style={[s.legendRing, { borderColor: colors.primary, backgroundColor: colors.primary }]} />
                <Text style={[s.legendText, { color: colors.muted }]}>Today</Text>
              </View>
              <View style={s.legendItem}>
                <View style={[s.dot, { backgroundColor: colors.gold }]} />
                <Text style={[s.legendText, { color: colors.muted }]}>Jumu‘ah</Text>
              </View>
              {isRamadan && (
                <View style={s.legendItem}>
                  <Icon name="moon.fill" size={10} color={colors.gold} />
                  <Text style={[s.legendText, { color: colors.muted }]}>Ramadan</Text>
                </View>
              )}
              <View style={{ flex: 1 }} />
              <Text style={[s.legendText, { color: colors.muted }]}>Hijri · Gregorian</Text>
            </View>
          </View>

          {!!selected && (
            <FadeIn key={selected.gregorian}>
            <View accessibilityLiveRegion="polite"
              style={[s.detail, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[s.detailTitle, { color: colors.text }]}>
                  {selected.hijriDay} {selected.hijriMonth} {selected.hijriYear} AH
                  {selected.gregorian === todayReadable ? ' · Today' : ''}
                </Text>
                <Text style={[s.detailSub, { color: colors.muted }]}>
                  {selected.weekday} · {selected.gregorian}
                </Text>
              </View>
              <View style={s.detailTimes}>
                <View style={s.detailTime}>
                  <View style={[s.detailIcon, { backgroundColor: colors.primarySoft }]}>
                    <Icon name="sunrise.fill" size={19} color={colors.primary} weight="medium" />
                  </View>
                  <View>
                    <Text style={[s.detailTimeLabel, { color: colors.muted }]}>
                      {isRamadan ? 'Suhoor ends' : 'Fajr'}
                    </Text>
                    <Text style={[s.detailTimeValue, { color: colors.text }]}>
                      {formatTiming(selected.fajr, settings.timeFormat) || '—'}
                    </Text>
                  </View>
                </View>
                <View style={s.detailTime}>
                  <View style={[s.detailIcon, { backgroundColor: colors.primarySoft }]}>
                    <Icon name="sunset.fill" size={19} color={colors.primary} weight="medium" />
                  </View>
                  <View>
                    <Text style={[s.detailTimeLabel, { color: colors.muted }]}>
                      {isRamadan ? 'Iftar' : 'Maghrib'}
                    </Text>
                    <Text style={[s.detailTimeValue, { color: colors.text }]}>
                      {formatTiming(selected.maghrib, settings.timeFormat) || '—'}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
            </FadeIn>
          )}
        </FadeIn>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.gutter, marginTop: space.sm, marginBottom: 18, gap: 12 },
  navButton: {
    width: 48, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  monthTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  monthTitle: { textAlign: 'center', fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.3 },
  gregRange: { textAlign: 'center', fontSize: 13, marginTop: 3, fontVariant: ['tabular-nums'] },
  todayPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center',
    borderRadius: radius.pill, paddingHorizontal: 14, minHeight: 44, marginBottom: 14,
  },
  todayPillText: { fontSize: 14, fontWeight: '700' },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  noteIcon: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  note: { flex: 1, ...typeScale.subhead, lineHeight: 21 },
  fallbackNote: {
    ...typeScale.footnote, paddingHorizontal: space.gutter, marginBottom: 14,
  },
  gridCard: {
    marginHorizontal: space.gutter, borderRadius: radius.xl, padding: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  weekRow: { flexDirection: 'row', marginBottom: 10 },
  weekday: {
    flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '600',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: {
    width: `${100 / 7}%`, aspectRatio: 0.84, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent',
  },
  cellBlank: { width: `${100 / 7}%`, aspectRatio: 0.84 },
  cellHijri: { fontSize: 18, fontWeight: '600', fontVariant: ['tabular-nums'] },
  cellGreg: { fontSize: 11, marginTop: 1, fontVariant: ['tabular-nums'] },
  cellDots: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 10, marginTop: 2 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  legend: {
    flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 16, paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendRing: { width: 14, height: 14, borderRadius: 5, borderWidth: 2 },
  legendText: { fontSize: 12, fontWeight: '600' },
  detail: {
    marginHorizontal: space.gutter, marginTop: 16, borderRadius: radius.xl, padding: 22,
    borderWidth: StyleSheet.hairlineWidth, gap: 18,
  },
  detailTitle: { fontSize: 19, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2 },
  detailSub: { ...typeScale.footnote, marginTop: 3 },
  detailTimes: { flexDirection: 'row', gap: 12 },
  detailTime: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  detailIcon: {
    width: 42, height: 42, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center',
  },
  detailTimeLabel: { fontSize: 12, fontWeight: '600' },
  detailTimeValue: { fontSize: 20, fontWeight: '700', marginTop: 1, fontVariant: ['tabular-nums'] },
});
