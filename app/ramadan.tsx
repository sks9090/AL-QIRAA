import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Mask, Path, Rect } from 'react-native-svg';
import { useStore } from '../src/store';
import { fetchPrayer } from '../src/api';
import {
  computePrayerDay, formatTime, hijriFromDate, isValidCoords,
} from '../src/prayerCalc';
import {
  AnimatedProgress, Chip, FadeIn, Group, haptic, HeroGradient, Icon,
  PressScale, ScreenSub, SectionHeader,
} from '../src/ui';
import { ARABIC_FONT, radius, space, type as typeScale } from '../src/theme';

/**
 * Ramadan mode — alive all year, not a seasonal dead screen.
 *
 * In Ramadan: day count, live suhoor/iftar countdowns from the
 * user's own prayer times (on-device when coords are known),
 * taraweeh tracker, daily checklist, and a Quran khatmah goal
 * with honest pacing. Outside Ramadan: countdown to 1 Ramadan,
 * a preview of the first day's suhoor/iftar for their place, and
 * the same checklist/tracker for voluntary fasts and night prayer.
 *
 * Hijri dates come from the local islamic-umalqura calendar
 * (src/prayerCalc.ts) — no network. Moon sighting can shift the
 * start by a day where the user lives; the copy says so.
 * Everything logged stays on this device.
 */

const STORAGE_KEY = 'alqiraa:ramadan:v1';

type RamadanData = {
  /** dateKey -> rak'ahs prayed that night */
  taraweeh: Record<string, number>;
  /** dateKey -> checklist item id -> done */
  checklist: Record<string, Record<string, boolean>>;
  /** Juz completed toward this Ramadan's khatmah. */
  juzDone: number;
  /** Hijri year the juz count belongs to (resets next Ramadan). */
  juzYear: number;
};
const EMPTY: RamadanData = { taraweeh: {}, checklist: {}, juzDone: 0, juzYear: 0 };

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
};
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

function sanitise(raw: unknown): RamadanData {
  if (!raw || typeof raw !== 'object') return EMPTY;
  const r = raw as Partial<RamadanData>;
  const taraweeh: Record<string, number> = {};
  if (r.taraweeh && typeof r.taraweeh === 'object') {
    for (const [k, v] of Object.entries(r.taraweeh)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number'
        && Number.isFinite(v) && v > 0) {
        taraweeh[k] = Math.min(40, Math.floor(v));
      }
    }
  }
  const checklist: RamadanData['checklist'] = {};
  if (r.checklist && typeof r.checklist === 'object') {
    for (const [k, v] of Object.entries(r.checklist)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
      const day: Record<string, boolean> = {};
      for (const [id, done] of Object.entries(v as Record<string, unknown>)) {
        if (done === true) day[id] = true;
      }
      checklist[k] = day;
    }
  }
  return {
    taraweeh, checklist,
    juzDone: typeof r.juzDone === 'number' && Number.isFinite(r.juzDone)
      ? Math.min(30, Math.max(0, Math.floor(r.juzDone))) : 0,
    juzYear: typeof r.juzYear === 'number' && Number.isFinite(r.juzYear)
      ? Math.floor(r.juzYear) : 0,
  };
}

/**
 * Gregorian date of the next 1 Ramadan (or the current one's start
 * when `current`). The mean Hijri month is 29.53 days, so an
 * estimate lands within a few days; a ±25-day scan of the local
 * calendar then finds the exact 1 Ramadan without hundreds of
 * Intl calls.
 */
function ramadanStart(today: Date, current: boolean): Date | null {
  const h = hijriFromDate(today);
  if (!h?.monthNumber || !h.dayNumber) return null;
  const approx = current
    ? -(h.dayNumber - 1)
    : ((9 - h.monthNumber + 12) % 12) * 29.53 - (h.dayNumber - 1);
  const centre = addDays(today, Math.round(approx));
  for (let offset = -25; offset <= 25; offset++) {
    const candidate = addDays(centre, offset);
    const ch = hijriFromDate(candidate);
    if (ch?.monthNumber === 9 && ch.dayNumber === 1) {
      if (current || candidate > startOfDay(today)) return candidate;
    }
  }
  return null;
}

/** 29 or 30, from the local calendar (null if it cannot tell). */
function ramadanLength(start: Date): number | null {
  const after29 = hijriFromDate(addDays(start, 29));
  if (!after29?.monthNumber) return null;
  return after29.monthNumber === 10 ? 29 : 30;
}

type DayTimes = { fajr: Date; maghrib: Date; isha: Date };

function parseTiming(timing: string | undefined, date: Date): Date | null {
  const m = (timing ?? '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const d = startOfDay(date);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return Number(m[1]) <= 23 && Number(m[2]) <= 59 ? d : null;
}

function countdownText(to: Date, now: Date): string {
  const s = Math.max(0, Math.floor((to.getTime() - now.getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m ${String(sec).padStart(2, '0')}s`;
}

const CHECKLIST_RAMADAN = [
  { id: 'suhoor', label: 'Ate suhoor', sub: 'Even a date and water — there is blessing in it' },
  { id: 'prayers', label: 'Five prayers', sub: 'On time where you can' },
  { id: 'quran', label: 'Read Quran', sub: 'Toward your khatmah goal below' },
  { id: 'dhikr', label: 'Dhikr & dua', sub: 'Especially in the hour before iftar' },
  { id: 'kindness', label: 'Charity or kindness', sub: 'Feed someone, help someone, forgive someone' },
  { id: 'taraweeh', label: 'Taraweeh', sub: 'Even a few rak’ahs at home count' },
];
const CHECKLIST_EVERYDAY = [
  { id: 'prayers', label: 'Five prayers', sub: 'On time where you can' },
  { id: 'quran', label: 'Read Quran', sub: 'A page a day builds the Ramadan habit' },
  { id: 'dhikr', label: 'Morning & evening adhkar', sub: 'A few quiet minutes' },
  { id: 'kindness', label: 'Charity or kindness', sub: 'Small and sincere beats big and rare' },
  { id: 'night', label: 'Night prayer', sub: 'Even two rak’ahs before Fajr' },
];

/** Hand-drawn crescent, stars and lanterns — no stock art. */
function RamadanArt({ gold, soft }: { gold: string; soft: string }) {
  const star = (cx: number, cy: number, r: number) =>
    `M${cx} ${cy - r} L${cx + r * 0.28} ${cy - r * 0.28} L${cx + r} ${cy} `
    + `L${cx + r * 0.28} ${cy + r * 0.28} L${cx} ${cy + r} `
    + `L${cx - r * 0.28} ${cy + r * 0.28} L${cx - r} ${cy} `
    + `L${cx - r * 0.28} ${cy - r * 0.28} Z`;
  const lantern = (x: number, drop: number, scale: number) => (
    <React.Fragment key={x}>
      <Path d={`M${x} 0 L${x} ${drop}`} stroke={soft} strokeWidth={1} opacity={0.6} />
      <Path
        d={`M${x - 7 * scale} ${drop + 8 * scale} L${x} ${drop} L${x + 7 * scale} ${drop + 8 * scale} `
          + `L${x + 5 * scale} ${drop + 24 * scale} L${x - 5 * scale} ${drop + 24 * scale} Z`}
        fill="none" stroke={gold} strokeWidth={1.4} />
      <Circle cx={x} cy={drop + 15 * scale} r={3.2 * scale} fill={gold} opacity={0.9} />
    </React.Fragment>
  );
  return (
    <Svg width={150} height={96} viewBox="0 0 150 96" accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Defs>
        <Mask id="crescent">
          <Rect x={0} y={0} width={150} height={96} fill="black" />
          <Circle cx={104} cy={42} r={30} fill="white" />
          <Circle cx={118} cy={34} r={26} fill="black" />
        </Mask>
      </Defs>
      <Rect x={60} y={0} width={90} height={96} fill={gold} mask="url(#crescent)" />
      <Path d={star(52, 26, 7)} fill={gold} />
      <Path d={star(30, 58, 5)} fill={soft} opacity={0.85} />
      <Path d={star(70, 76, 4.5)} fill={gold} opacity={0.8} />
      <Path d={star(132, 80, 4)} fill={soft} opacity={0.7} />
      {lantern(18, 10, 0.9)}
      {lantern(44, 4, 0.65)}
    </Svg>
  );
}

export default function Ramadan() {
  const { colors, settings } = useStore();
  const insets = useSafeAreaInsets();
  const [now, setNow] = useState(() => new Date());
  const [data, setData] = useState<RamadanData>(EMPTY);
  const dataRef = useRef<RamadanData>(EMPTY);
  const [todayTimes, setTodayTimes] = useState<DayTimes | null>(null);
  const [tomorrowFajr, setTomorrowFajr] = useState<Date | null>(null);
  const [preview, setPreview] = useState<{ date: Date; times: DayTimes } | null>(null);
  const [timesError, setTimesError] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then(raw => {
        if (!alive) return;
        const parsed = sanitise(raw ? JSON.parse(raw) : null);
        dataRef.current = parsed;
        setData(parsed);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const save = useCallback((next: RamadanData) => {
    dataRef.current = next;
    setData(next);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const hijri = useMemo(() => hijriFromDate(now), [now.getDate()]); // eslint-disable-line react-hooks/exhaustive-deps
  const inRamadan = hijri?.monthNumber === 9;
  const ramadanDay = inRamadan ? hijri?.dayNumber ?? null : null;
  const start = useMemo(
    () => ramadanStart(new Date(), inRamadan),
    [inRamadan, now.getDate()], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const length = useMemo(() => (start ? ramadanLength(start) : null), [start]);
  const daysUntil = !inRamadan && start
    ? Math.round((startOfDay(start).getTime() - startOfDay(now).getTime()) / 86400000)
    : null;
  const daysLeft = inRamadan && length && ramadanDay ? length - ramadanDay + 1 : null;

  // Prayer times: on-device from coords when known (nothing sent),
  // otherwise the saved city — the same contract as the Prayer tab.
  const coords = settings.useLocation
    && isValidCoords({ latitude: settings.latitude ?? NaN, longitude: settings.longitude ?? NaN })
    ? { latitude: settings.latitude!, longitude: settings.longitude! }
    : null;
  const calcOpts = useMemo(() => ({
    method: settings.method, madhab: settings.madhab,
    highLatitude: settings.highLatitude, adjustments: settings.adjustments,
  }), [settings.method, settings.madhab, settings.highLatitude, settings.adjustments]);

  useEffect(() => {
    let alive = true;
    const today = new Date();
    const tomorrow = addDays(today, 1);
    const dayTimes = async (date: Date): Promise<DayTimes | null> => {
      if (coords) {
        const day = computePrayerDay(coords, date, calcOpts);
        return { fajr: day.times.Fajr, maghrib: day.times.Maghrib, isha: day.times.Isha };
      }
      const p = await fetchPrayer(settings.city, settings.country,
        settings.method, date, null, calcOpts);
      const fajr = parseTiming(p.timings.Fajr, date);
      const maghrib = parseTiming(p.timings.Maghrib, date);
      const isha = parseTiming(p.timings.Isha, date);
      return fajr && maghrib && isha ? { fajr, maghrib, isha } : null;
    };
    (async () => {
      try {
        const [t, tm] = await Promise.all([dayTimes(today), dayTimes(tomorrow)]);
        if (!alive) return;
        setTodayTimes(t);
        setTomorrowFajr(tm?.fajr ?? null);
        setTimesError(!t);
        if (!inRamadan && start) {
          const p = await dayTimes(start).catch(() => null);
          if (alive && p) setPreview({ date: start, times: p });
        }
      } catch {
        if (alive) setTimesError(true);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.city, settings.country, settings.method, coords?.latitude, coords?.longitude,
    calcOpts, inRamadan, start?.getTime()]);

  const fmt = (d: Date) => formatTime(d, settings.timeFormat);
  const todayKey = dayKey(now);
  const checklistItems = inRamadan ? CHECKLIST_RAMADAN : CHECKLIST_EVERYDAY;
  const doneToday = data.checklist[todayKey] ?? {};
  const doneCount = checklistItems.filter(i => doneToday[i.id]).length;
  const rakahsTonight = data.taraweeh[todayKey] ?? 0;
  const nightsLogged = useMemo(() => {
    const since = start && inRamadan ? dayKey(start) : dayKey(addDays(new Date(), -40));
    return Object.entries(data.taraweeh)
      .filter(([k, v]) => k >= since && v > 0).length;
  }, [data.taraweeh, start, inRamadan]);
  const totalRakahs = useMemo(() => {
    const since = start && inRamadan ? dayKey(start) : dayKey(addDays(new Date(), -40));
    return Object.entries(data.taraweeh)
      .filter(([k]) => k >= since).reduce((sum, [, v]) => sum + v, 0);
  }, [data.taraweeh, start, inRamadan]);

  const juzYear = hijri?.yearNumber ?? 0;
  const juzDone = data.juzYear === juzYear ? data.juzDone : 0;
  const juzPerDay = daysLeft && juzDone < 30
    ? (30 - juzDone) / daysLeft : null;

  const toggleChecklist = (id: string) => {
    haptic('selection');
    const cur = dataRef.current;
    const day = { ...(cur.checklist[todayKey] ?? {}) };
    if (day[id]) delete day[id]; else day[id] = true;
    save({ ...cur, checklist: { ...cur.checklist, [todayKey]: day } });
  };
  const setRakahs = (n: number) => {
    haptic('selection');
    const cur = dataRef.current;
    const clamped = Math.min(40, Math.max(0, n));
    const taraweeh = { ...cur.taraweeh };
    if (clamped === 0) delete taraweeh[todayKey];
    else taraweeh[todayKey] = clamped;
    // Logging taraweeh also ticks the checklist item, and vice versa
    // is left to the user (home taraweeh may not be counted here).
    const day = { ...(cur.checklist[todayKey] ?? {}) };
    if (clamped > 0 && inRamadan) day.taraweeh = true;
    if (clamped === 0) delete day.taraweeh;
    save({ ...cur, taraweeh, checklist: { ...cur.checklist, [todayKey]: day } });
  };
  const setJuz = (n: number) => {
    haptic('selection');
    save({
      ...dataRef.current,
      juzDone: Math.min(30, Math.max(0, n)), juzYear,
    });
  };

  // Fasting phase right now.
  const phase = todayTimes
    ? now < todayTimes.fajr ? 'suhoor'
      : now < todayTimes.maghrib ? 'fasting' : 'iftar-done'
    : null;
  const fastProgress = todayTimes && phase === 'fasting'
    ? (now.getTime() - todayTimes.fajr.getTime())
      / (todayTimes.maghrib.getTime() - todayTimes.fajr.getTime())
    : phase === 'iftar-done' ? 1 : 0;

  const heroTitle = inRamadan
    ? `Ramadan ${ramadanDay ?? ''}${length ? ` of ${length}` : ''}`
    : daysUntil !== null
      ? daysUntil === 1 ? 'Ramadan begins tomorrow' : `${daysUntil} days to Ramadan`
      : 'Ramadan';
  const heroSub = inRamadan
    ? phase === 'fasting' && todayTimes
      ? `Iftar at ${fmt(todayTimes.maghrib)} — in ${countdownText(todayTimes.maghrib, now)}`
      : phase === 'suhoor' && todayTimes
        ? `Suhoor ends at Fajr, ${fmt(todayTimes.fajr)} — in ${countdownText(todayTimes.fajr, now)}`
        : phase === 'iftar-done' && tomorrowFajr
          ? `Iftar done, alhamdulillah. Suhoor ends tomorrow at ${fmt(tomorrowFajr)}`
          : 'May Allah accept your fast'
    : start
      ? `1 Ramadan ${hijri ? (hijri.monthNumber! > 9 ? hijri.yearNumber! + 1 : hijri.yearNumber) : ''} · `
        + start.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
        + ' (moon sighting may shift it by a day)'
      : 'The month of the Quran, mercy and forgiveness';

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 4, paddingBottom: insets.bottom + 40 }}>
      <ScreenSub text={inRamadan
        ? 'Your fast, taraweeh and Quran goal — all in one place.'
        : 'Prepare now, so Ramadan finds you ready.'} />

      <FadeIn delay={20} style={{ marginHorizontal: space.gutter, marginTop: space.md }}>
        <HeroGradient>
          <View style={s.heroRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text maxFontSizeMultiplier={1.4} style={[s.heroKicker, { color: colors.heroGold }]}>
                {inRamadan ? 'RAMADAN MUBARAK' : 'COUNTDOWN'}
              </Text>
              <Text accessibilityRole="header" maxFontSizeMultiplier={1.35}
                style={[s.heroTitle, { color: colors.heroText }]}>{heroTitle}</Text>
              <Text maxFontSizeMultiplier={1.5} style={[s.heroSub, { color: colors.heroMuted }]}>
                {heroSub}
              </Text>
              {inRamadan && todayTimes && (
                <View style={{ marginTop: 14 }}>
                  <AnimatedProgress pct={fastProgress} color={colors.heroGold}
                    label="Progress through today's fast" />
                </View>
              )}
            </View>
            <RamadanArt gold={colors.heroGold} soft={colors.heroMuted} />
          </View>
        </HeroGradient>
      </FadeIn>

      {inRamadan && ramadanDay !== null && ramadanDay >= 21 && (
        <FadeIn delay={30}>
          <View style={[s.banner, { backgroundColor: colors.primarySoft, borderColor: colors.border }]}>
            <Icon name="moon.stars.fill" size={20} color={colors.primary} weight="medium" />
            <View style={{ flex: 1 }}>
              <Text maxFontSizeMultiplier={1.6} style={[s.bannerTitle, { color: colors.text }]}>
                The last ten nights
              </Text>
              <Text maxFontSizeMultiplier={1.6} style={[s.bannerSub, { color: colors.muted }]}>
                Seek Laylatul Qadr in the odd nights. Aisha (may Allah be pleased with her)
                was taught to say:
              </Text>
              <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.3}
                style={[s.duaArabic, { color: colors.text }]}>
                اللَّهُمَّ إِنَّكَ عَفُوٌّ تُحِبُّ الْعَفْوَ فَاعْفُ عَنِّي
              </Text>
              <Text maxFontSizeMultiplier={1.6} style={[s.bannerSub, { color: colors.muted }]}>
                “O Allah, You are Pardoning and love pardon, so pardon me.”
              </Text>
            </View>
          </View>
        </FadeIn>
      )}

      {/* Suhoor / iftar */}
      <FadeIn delay={40}>
        <SectionHeader title={inRamadan ? 'Today’s fast' : 'First day preview'} />
        {todayTimes ? (
          <Group>
            <View style={s.timesRow}>
              <View style={s.timeCell}>
                <Icon name="sunrise.fill" size={20} color={colors.gold} weight="medium" />
                <Text maxFontSizeMultiplier={1.5} style={[s.timeLabel, { color: colors.muted }]}>
                  {inRamadan ? 'Suhoor ends (Fajr)' : 'Suhoor ends (Fajr today)'}
                </Text>
                <Text maxFontSizeMultiplier={1.3} style={[s.timeValue, { color: colors.text }]}>
                  {fmt(todayTimes.fajr)}
                </Text>
                {phase === 'suhoor' && (
                  <Text style={[s.countdown, { color: colors.primary }]}>
                    in {countdownText(todayTimes.fajr, now)}
                  </Text>
                )}
              </View>
              <View style={[s.timeDivider, { backgroundColor: colors.separator }]} />
              <View style={s.timeCell}>
                <Icon name="sunset.fill" size={20} color={colors.gold} weight="medium" />
                <Text maxFontSizeMultiplier={1.5} style={[s.timeLabel, { color: colors.muted }]}>
                  {inRamadan ? 'Iftar (Maghrib)' : 'Iftar (Maghrib today)'}
                </Text>
                <Text maxFontSizeMultiplier={1.3} style={[s.timeValue, { color: colors.text }]}>
                  {fmt(todayTimes.maghrib)}
                </Text>
                {phase === 'fasting' && (
                  <Text style={[s.countdown, { color: colors.primary }]}>
                    in {countdownText(todayTimes.maghrib, now)}
                  </Text>
                )}
                {phase === 'iftar-done' && inRamadan && (
                  <Text style={[s.countdown, { color: colors.primary }]}>Done — taqabbal Allah</Text>
                )}
              </View>
            </View>
            {!inRamadan && preview && (
              <View style={[s.previewRow, { borderTopColor: colors.separator }]}>
                <Icon name="calendar" size={16} color={colors.primary} weight="medium" />
                <Text maxFontSizeMultiplier={1.6} style={[s.previewText, { color: colors.muted }]}>
                  On 1 Ramadan ({preview.date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })})
                  {' '}in {settings.city || 'your place'}: suhoor ends {fmt(preview.times.fajr)},
                  iftar {fmt(preview.times.maghrib)}.
                </Text>
              </View>
            )}
          </Group>
        ) : (
          <Group>
            <View style={s.previewRow}>
              <Icon name="clock" size={16} color={colors.muted} weight="medium" />
              <Text maxFontSizeMultiplier={1.6} style={[s.previewText, { color: colors.muted }]}>
                {timesError
                  ? 'Suhoor and iftar times could not load — you may be offline. They follow your Fajr and Maghrib on the Prayer tab.'
                  : 'Loading suhoor and iftar times for your place…'}
              </Text>
            </View>
          </Group>
        )}
        <Text maxFontSizeMultiplier={1.6} style={[s.caption, { color: colors.muted }]}>
          Suhoor ends at Fajr; many stop a few minutes before as a precaution.
          Iftar is at Maghrib. Times follow your calculation method and place.
        </Text>
      </FadeIn>

      {/* Daily checklist */}
      <FadeIn delay={60}>
        <SectionHeader title={inRamadan ? 'Today in Ramadan' : 'Daily checklist'} />
        <Group>
          {checklistItems.map((item, i) => {
            const done = !!doneToday[item.id];
            return (
              <Pressable key={item.id} onPress={() => toggleChecklist(item.id)}
                accessibilityRole="checkbox" accessibilityLabel={item.label}
                accessibilityState={{ checked: done }}
                style={({ pressed }) => [s.checkRow, pressed && { backgroundColor: colors.pressed },
                  i < checklistItems.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                  }]}>
                <Icon name={done ? 'checkmark.circle.fill' : 'circle'} size={26}
                  color={done ? colors.primary : colors.muted} weight="medium" />
                <View style={{ flex: 1 }}>
                  <Text maxFontSizeMultiplier={1.6}
                    style={[s.checkLabel, { color: colors.text },
                      done && { color: colors.muted }]}>{item.label}</Text>
                  <Text maxFontSizeMultiplier={1.6} style={[s.checkSub, { color: colors.muted }]}>
                    {item.sub}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </Group>
        <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.6}
          style={[s.caption, { color: colors.muted }]}>
          {doneCount === checklistItems.length
            ? 'All done today — may Allah accept it.'
            : `${doneCount} of ${checklistItems.length} done today. Gentle and steady wins.`}
        </Text>
      </FadeIn>

      {/* Taraweeh / night prayer */}
      <FadeIn delay={80}>
        <SectionHeader title={inRamadan ? 'Taraweeh tonight' : 'Night prayer'} />
        <Group>
          <View style={s.stepperRow}>
            <PressScale onPress={() => setRakahs(rakahsTonight - 2)}
              disabled={rakahsTonight === 0}
              accessibilityLabel="Two fewer rak'ahs"
              style={[s.stepButton, { backgroundColor: colors.primarySoft }]}>
              <Icon name="minus" size={20} color={colors.primary} weight="semibold" />
            </PressScale>
            <View style={s.stepperCentre}>
              <Text maxFontSizeMultiplier={1.3} style={[s.stepperValue, { color: colors.text }]}>
                {rakahsTonight}
              </Text>
              <Text maxFontSizeMultiplier={1.5} style={[s.stepperLabel, { color: colors.muted }]}>
                rak’ahs tonight
              </Text>
            </View>
            <PressScale onPress={() => setRakahs(rakahsTonight + 2)}
              accessibilityLabel="Two more rak'ahs"
              style={[s.stepButton, { backgroundColor: colors.primary }]}>
              <Icon name="plus" size={20} color={colors.onPrimary} weight="semibold" />
            </PressScale>
          </View>
          <View style={s.chipRow}>
            {[8, 12, 20].map(n => (
              <Chip key={n} label={`${n} rak’ahs`} active={rakahsTonight === n}
                accessibilityLabel={`Set tonight to ${n} rak'ahs`}
                onPress={() => setRakahs(n)} />
            ))}
            {rakahsTonight > 0 && (
              <Chip label="Clear" accessibilityLabel="Clear tonight's rak'ahs"
                onPress={() => setRakahs(0)} />
            )}
          </View>
        </Group>
        <Text maxFontSizeMultiplier={1.6} style={[s.caption, { color: colors.muted }]}>
          {nightsLogged > 0
            ? `${nightsLogged} ${nightsLogged === 1 ? 'night' : 'nights'} logged`
              + `${inRamadan ? ' this Ramadan' : ' recently'} · ${totalRakahs} rak’ahs in total. `
              + 'Witr is extra — log it if you like, or not; Allah sees it either way.'
            : inRamadan
              ? 'Log tonight after Isha. Eight, twenty, or two at home — consistency is the point.'
              : 'Build the habit before Ramadan: a few rak’ahs after Isha, logged here.'}
        </Text>
      </FadeIn>

      {/* Quran goal */}
      <FadeIn delay={100}>
        <SectionHeader title="Quran goal" />
        <Group>
          <View style={s.goalBody}>
            <View style={s.goalHead}>
              <Icon name="book.fill" size={20} color={colors.primary} weight="medium" />
              <Text maxFontSizeMultiplier={1.6} style={[s.goalTitle, { color: colors.text }]}>
                {juzDone >= 30 ? 'Khatmah complete — alhamdulillah!'
                  : inRamadan ? 'Finish the Quran this Ramadan'
                    : 'One khatmah in Ramadan'}
              </Text>
            </View>
            <AnimatedProgress pct={juzDone / 30} label="Khatmah progress" />
            <Text maxFontSizeMultiplier={1.6} style={[s.goalSub, { color: colors.muted }]}>
              {juzDone} of 30 juz read
              {juzPerDay !== null
                ? ` · about ${juzPerDay <= 1 ? '1' : juzPerDay.toFixed(1)} juz a day`
                  + ` (${Math.ceil(juzPerDay * 20)} pages) finishes in time`
                : !inRamadan && juzDone < 30
                  ? ' · 1 juz a day (about 20 pages) finishes within the month'
                  : ''}
            </Text>
            <View style={s.stepperRow}>
              <PressScale onPress={() => setJuz(juzDone - 1)} disabled={juzDone === 0}
                accessibilityLabel="One juz fewer"
                style={[s.stepButton, { backgroundColor: colors.primarySoft }]}>
                <Icon name="minus" size={20} color={colors.primary} weight="semibold" />
              </PressScale>
              <View style={s.stepperCentre}>
                <Text maxFontSizeMultiplier={1.3} style={[s.stepperValue, { color: colors.text }]}>
                  {juzDone}
                </Text>
                <Text maxFontSizeMultiplier={1.5} style={[s.stepperLabel, { color: colors.muted }]}>
                  juz done
                </Text>
              </View>
              <PressScale onPress={() => setJuz(juzDone + 1)} disabled={juzDone >= 30}
                accessibilityLabel="One more juz finished"
                style={[s.stepButton, { backgroundColor: colors.primary }]}>
                <Icon name="plus" size={20} color={colors.onPrimary} weight="semibold" />
              </PressScale>
            </View>
          </View>
        </Group>
      </FadeIn>

      {/* Iftar dua */}
      <FadeIn delay={120}>
        <SectionHeader title="Dua at iftar" />
        <Group>
          <View style={s.goalBody}>
            <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.3}
              style={[s.duaArabic, { color: colors.text, textAlign: 'center' }]}>
              ذَهَبَ الظَّمَأُ وَابْتَلَّتِ الْعُرُوقُ وَثَبَتَ الْأَجْرُ إِنْ شَاءَ اللَّهُ
            </Text>
            <Text maxFontSizeMultiplier={1.6} style={[s.duaTranslit, { color: colors.muted }]}>
              Dhahabaẓ-ẓama’u wabtallatil-‘urūqu wa thabatal-ajru in shā’ Allāh
            </Text>
            <Text maxFontSizeMultiplier={1.6} style={[s.duaMeaning, { color: colors.muted }]}>
              “The thirst has gone, the veins are moistened, and the reward is
              confirmed, if Allah wills.”
            </Text>
          </View>
        </Group>
        <Text maxFontSizeMultiplier={1.6} style={[s.caption, { color: colors.muted }]}>
          Everything here is stored only on this device. Free forever, like the rest of ALQIRAA.
        </Text>
      </FadeIn>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 20 },
  heroKicker: { ...typeScale.caption, fontWeight: '700', letterSpacing: 1.2 },
  heroTitle: { ...typeScale.title, fontSize: 26, lineHeight: 32, marginTop: 6 },
  heroSub: { ...typeScale.subhead, lineHeight: 21, marginTop: 6 },
  banner: {
    flexDirection: 'row', gap: 12, marginHorizontal: space.gutter,
    marginTop: space.lg, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
  },
  bannerTitle: { ...typeScale.headline },
  bannerSub: { ...typeScale.subhead, lineHeight: 21, marginTop: 4 },
  duaArabic: {
    fontFamily: ARABIC_FONT, fontSize: 24, lineHeight: 48,
    writingDirection: 'rtl', marginTop: 8,
  },
  duaTranslit: { textAlign: 'center', ...typeScale.subhead, marginTop: 6 },
  duaMeaning: { textAlign: 'center', ...typeScale.subhead, lineHeight: 21, marginTop: 4 },
  timesRow: { flexDirection: 'row', alignItems: 'stretch' },
  timeCell: { flex: 1, alignItems: 'center', paddingVertical: 18, paddingHorizontal: 10, gap: 5 },
  timeDivider: { width: StyleSheet.hairlineWidth, marginVertical: 16 },
  timeLabel: { ...typeScale.footnote, fontWeight: '600', textAlign: 'center' },
  timeValue: { fontSize: 30, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  countdown: { ...typeScale.footnote, fontWeight: '700', fontVariant: ['tabular-nums'] },
  previewRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth,
  },
  previewText: { flex: 1, ...typeScale.subhead, lineHeight: 21 },
  caption: {
    paddingHorizontal: space.gutter, marginTop: 10,
    ...typeScale.footnote, lineHeight: 19,
  },
  checkRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingHorizontal: 16, paddingVertical: 13, minHeight: 60,
  },
  checkLabel: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  checkSub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  stepperRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 16,
  },
  stepButton: {
    width: 56, height: 56, borderRadius: 28,
    alignItems: 'center', justifyContent: 'center',
  },
  stepperCentre: { alignItems: 'center' },
  stepperValue: { fontSize: 36, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  stepperLabel: { ...typeScale.footnote, marginTop: 2 },
  chipRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 8,
    paddingHorizontal: 20, paddingBottom: 18, justifyContent: 'center',
  },
  goalBody: { padding: 18, gap: 12 },
  goalHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  goalTitle: { ...typeScale.headline, flex: 1 },
  goalSub: { ...typeScale.subhead, lineHeight: 21 },
});
