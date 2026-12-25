import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../../src/TText';
import { Image as ExpoImage } from 'expo-image';
import {
  RefreshControl, ScrollView, StyleSheet, View,
} from 'react-native';
import { localeTag } from '../../src/i18n';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchAyah, fetchSurahs, nextPrayer, PrayerData } from '../../src/api';
import { useStore, useColors, findReciter } from '../../src/store';
import { useAuth } from '../../src/auth';
import { AnimatedProgress, arabicText, Card, ErrorBox, FadeIn, Icon, PatternWatermark, PressScale, ReciterAvatar, Group, Row, SectionHeader, SkeletonRows, SkyHero } from '../../src/ui';
import { LinearGradient } from 'expo-linear-gradient';
import { MIXES, mixAyahCount, type Mix } from '../../src/mixes';
import {
  createPlaylist, playlistAyahCount, visiblePlaylists, type Playlist,
} from '../../src/playlists';
import { PlaylistCover } from '../../src/PlaylistCover';
import { RECITERS } from '../../src/reciters';
import { MosqueArtwork } from '../../src/MosqueArtwork';
import { hadithOfTheDay, Hadith } from '../../src/hadith';
import { radius, space, type } from '../../src/theme';
import { calcOptionsFrom, CountdownPill, fetchPrayerAt, resolveLocation } from '../../src/prayerShared';
import { syncPrayerNotifications } from '../../src/notifications';
import {
  addCivilDays, civilDateToLocalDate, civilToday,
} from '../../src/region';
import { initialsOf } from '../../src/profileUtil';
import { formatTiming } from '../../src/prayerCalc';

// Well-known verses rotated daily (global ayah numbers).
const DAILY = [262, 255, 201, 152, 286, 153, 425, 493, 282, 116, 313, 350, 572, 614, 640, 1120, 1738, 1901, 2145, 2490, 2760, 3135, 3420, 3812, 4099, 4401, 4690, 5025, 5402, 6222];
const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const;
const PRAYER_ICONS: Record<string, string> = {
  Fajr: 'sun.horizon', Dhuhr: 'sun.max.fill', Asr: 'sun.min.fill',
  Maghrib: 'sunset.fill', Isha: 'moon.fill',
};
// Warm, human lines that rotate daily — the app should feel like
// someone made it for you, not generated at you.
const DAILY_WARMTH = [
  'A few ayahs with your heart present beats a page in a hurry.',
  'Begin with Bismillah, and let today be gentle.',
  'The Quran was sent as a healing — take your dose today.',
  'Small and steady is beloved. One surah is enough to start.',
  'Your next prayer is an appointment with the One who loves you.',
  'Listen to a voice you love; let the words settle.',
  'Make one dua for someone else today, and the angels say: and for you too.',
];
const PRAYER_ARABIC: Record<string, string> = {
  Fajr: 'الفجر', Dhuhr: 'الظهر', Asr: 'العصر', Maghrib: 'المغرب', Isha: 'العشاء',
};

type Colors = ReturnType<typeof useStore>['colors'];

/** One prayer in the hero strip. Primitives + stable theme colours
 *  only, so verse/hadith arriving (or the next-prayer tick) never
 *  re-renders cells whose name/time/state did not change. */
/* v32: precomputed once — was sort+filter+findIndex on every render. */
const HOME_RECITER_RAIL = [...RECITERS]
  .sort((a, b) => Number(!!b.photo) - Number(!!a.photo))
  .filter((r, i, a) => a.findIndex(x => x.label === r.label) === i)
  .slice(0, 14);
const PrayerStripCell = memo(function PrayerStripCell({ name, label, time, isNext, past, colors }: {
  name: string; label: string; time: string; isNext: boolean; past: boolean; colors: Colors;
}) {
  const fg = isNext ? colors.heroGold : colors.heroText;
  return (
    <View style={[s.prayerCell, past && { opacity: 0.45 }]}>
      <Icon name={PRAYER_ICONS[name]} size={15} color={fg} weight="medium" />
      <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={[s.prayerCellName, { color: fg, fontWeight: isNext ? '700' : '600' }]}>
        {label}
      </Text>
      <Text maxFontSizeMultiplier={1.2} style={[s.prayerCellTime, { color: fg, fontWeight: isNext ? '700' : '600' }]}>
        {time}
      </Text>
    </View>
  );
});

/** One curated mix in the Your Playlists rail: drawn mosque artwork in
 *  the mix's own night palette, title beneath, and a play button
 *  that starts the full-screen player without opening the mix. */
const MixCard = memo(function MixCard({ mix, onOpen, onPlay }: {
  mix: Mix; onOpen: (mix: Mix) => void; onPlay: (mix: Mix) => void;
}) {
  return (
    <PressScale onPress={() => onOpen(mix)} haptic="light"
      accessibilityLabel={`${mix.title} mix. ${mix.tagline}. ${mix.items.length} surahs, ${mixAyahCount(mix)} ayahs.`}
      style={s.mixCard}>
      <LinearGradient colors={[mix.palette[0], mix.palette[1]]}
        start={{ x: 0, y: 0 }} end={{ x: 0.3, y: 1 }} style={s.mixCardInner}>
        <View>
          <MosqueArtwork palette={mix.palette} seed={mix.id} height={104} />
          <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
            style={[arabicText(24), s.mixArabic]}>{mix.arabic}</Text>
          <PressScale onPress={() => onPlay(mix)} haptic="light" hitSlop={6}
            accessibilityLabel={`Play ${mix.title} mix now`}
            style={[s.mixPlay, { backgroundColor: mix.palette[2] }]}>
            <Icon name="play.fill" size={15} color={mix.palette[1]} weight="bold" solid />
          </PressScale>
        </View>
        <View style={s.mixText}>
          <View style={s.mixTitleRow}>
            <Icon name={mix.icon} size={14} color={mix.palette[2]} weight="semibold" solid />
            <Text maxFontSizeMultiplier={1.35} numberOfLines={1} style={s.mixTitle}>{mix.title}</Text>
          </View>
          <Text maxFontSizeMultiplier={1.4} numberOfLines={2} style={s.mixTagline}>{mix.tagline}</Text>
          <Text maxFontSizeMultiplier={1.4} style={s.mixMeta}>
            Curated mix · {mix.items.length} surahs · {mixAyahCount(mix).toLocaleString()} ayahs
          </Text>
        </View>
      </LinearGradient>
    </PressScale>
  );
});

/** One of the user's own playlists in the Your Playlists rail:
 *  their cover picture (or drawn cover), their title, gold play. */
const PlaylistCard = memo(function PlaylistCard({ playlist, onOpen, onPlay }: {
  playlist: Playlist; onOpen: (p: Playlist) => void; onPlay: (p: Playlist) => void;
}) {
  const colors = useColors();
  return (
    <PressScale onPress={() => onOpen(playlist)} haptic="light"
      accessibilityLabel={`${playlist.title} playlist. ${playlist.items.length} surahs, ${playlistAyahCount(playlist)} ayahs.`}
      style={s.mixCard}>
      <View>
        <PlaylistCover playlist={playlist} height={104} radius={radius.card} />
        <PressScale onPress={() => onPlay(playlist)} haptic="light" hitSlop={6}
          accessibilityLabel={`Play ${playlist.title} playlist now`}
          style={[s.mixPlay, { backgroundColor: '#E3C878' }]}>
          <Icon name="play.fill" size={15} color="#052E20" weight="bold" solid />
        </PressScale>
      </View>
      <View style={s.playlistText}>
        <View style={s.mixTitleRow}>
          <Icon name={playlist.icon} size={14} color="#9A7B2D" weight="semibold" solid />
          <Text maxFontSizeMultiplier={1.35} numberOfLines={1}
            style={[s.mixTitle, { color: colors.text }]}>{playlist.title}</Text>
        </View>
        <Text maxFontSizeMultiplier={1.4} numberOfLines={2}
          style={[s.playlistMeta, { color: colors.muted }]}>
          {playlist.items.length} {playlist.items.length === 1 ? 'surah' : 'surahs'} ·{' '}
          {playlistAyahCount(playlist).toLocaleString()} ayahs · Yours
        </Text>
      </View>
    </PressScale>
  );
});

export default function Home() {
  const { colors, settings, update, lastRead, streak, readToday, playlists, savePlaylist } = useStore();
  const auth = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [prayer, setPrayer] = useState<PrayerData | null>(null);
  const [tomorrow, setTomorrow] = useState<PrayerData | null>(null);
  const [place, setPlace] = useState({ city: settings.city, country: settings.country });
  const [synced, setSynced] = useState(false);
  const [verse, setVerse] = useState<{ arabic: string; translation: string; surahName: string; surahNumber: number; numberInSurah: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hadith, setHadith] = useState<(Hadith & { collectionName: string }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [dailyLoading, setDailyLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [, setTick] = useState(0);
  const [brokenAvatarUri, setBrokenAvatarUri] = useState('');

  const useLocation = settings.useLocation;

  // Only the newest load may write state: a settings change or a
  // pull-to-refresh mid-flight must not let the slower, older
  // response overwrite fresher prayer/verse data.
  const loadSeqRef = useRef(0);
  const loadedDateRef = useRef('');
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const fresh = () => seq === loadSeqRef.current;
    setLoading(true); setDailyLoading(true); setError(null);
    try {
      // Local calendar day: the verse/hadith rotate at the user's
      // midnight, not UTC's.
      const nowDate = new Date();
      const day = Math.floor(
        Date.UTC(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()) / 86400000);
      // Sync to the user's actual location first (cached 5 min, shared with
      // the Prayer tab), then fetch timings by coordinates when synced.
      const loc = await resolveLocation(settings, update);
      if (!fresh()) return;
      setPlace({ city: loc.city, country: loc.country });
      setSynced(loc.synced);
      const calc = { ...calcOptionsFrom(settings), timeZone: loc.timezone };
      const civil = civilToday(loc.timezone);
      const tmr = civilDateToLocalDate(addCivilDays(civil, 1));
      // Prayer first and on its own: with a location fix it is
      // calculated on-device, so a flaky network must never take the
      // prayer hero down with it. Verse/hadith load independently and
      // simply stay absent (or cached) when offline.
      const [p, tm] = await Promise.all([
        fetchPrayerAt(loc.city, loc.country, settings.method, civilDateToLocalDate(civil), loc.coords, calc),
        fetchPrayerAt(loc.city, loc.country, settings.method, tmr, loc.coords, calc),
      ]);
      if (!fresh()) return;
      loadedDateRef.current = new Date().toDateString();
      setPrayer(p); setTomorrow(tm);
      const dailyGlobal = DAILY[day % DAILY.length];
      const versePromise = Promise.all([
        fetchAyah(dailyGlobal, settings.translation),
        fetchSurahs().catch(() => null),
      ]).then(([v, surahs]) => {
        if (!fresh()) return;
        let surahNumber = 0;
        if (surahs) {
          let seen = 0;
          for (const m of surahs) {
            if (dailyGlobal <= seen + m.numberOfAyahs) { surahNumber = m.number; break; }
            seen += m.numberOfAyahs;
          }
        }
        setVerse({ ...v, surahNumber });
      }).catch(() => {});
      // App-open top-up of the 30-day prayer notification schedule.
      syncPrayerNotifications(settings, {
        city: loc.city, country: loc.country, coords: loc.coords, timezone: loc.timezone,
      }).catch(() => {});
      const hadithPromise = hadithOfTheDay()
        .then(h => { if (fresh()) setHadith(h); }).catch(() => {});
      // The daily card has its own loading state: the prayer load
      // finishing first used to drop the skeleton, then the verse
      // popped in and shoved the page down.
      void Promise.allSettled([versePromise, hadithPromise])
        .then(() => { if (fresh()) setDailyLoading(false); });
    } catch {
      if (fresh()) {
        setError('Prayer times could not load just now. Anything you have opened before still works offline — pull down to try again.');
        setDailyLoading(false);
      }
    } finally { if (fresh()) setLoading(false); }
    // Primitive deps only (see prayer.tsx): lat/lng writes from the sync
    // itself must not retrigger load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.city, settings.country, settings.method, settings.madhab,
    settings.highLatitude, JSON.stringify(settings.adjustments),
    settings.translation, useLocation, update]);

  useEffect(() => { load(); }, [load]);

  // Tabs stay mounted: coming back tomorrow (or after a timezone
  // change) must not keep yesterday's date, verse and Fajr. The
  // Prayer tab already guards this; Home now matches it.
  const loadRef = useRef(load);
  loadRef.current = load;
  useFocusEffect(useCallback(() => {
    if (loadedDateRef.current && loadedDateRef.current !== new Date().toDateString()) {
      loadRef.current();
    }
  }, []));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try { await load(); } finally { setRefreshing(false); }
  }, [load]);

  // City-fallback timings can arrive as "05:12 (EET)"; strip any
  // suffix before arithmetic so next-prayer / past-state maths
  // never sees NaN minutes. (Display already regex-parses.)
  const cleanTimings = useMemo(() => {
    if (!prayer) return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(prayer.timings)) {
      const m = String(v).match(/(\d{1,2}):(\d{2})/);
      if (m) out[k] = `${m[1].padStart(2, '0')}:${m[2]}`;
    }
    return out;
  }, [prayer]);
  const next = cleanTimings ? nextPrayer(cleanTimings, new Date(), prayer?.timezone) : null;

  // Wake once when the next prayer arrives; the countdown pill ticks alone.
  const nextAtMs = next?.at.getTime() ?? null;
  useEffect(() => {
    if (nextAtMs === null) return;
    const id = setTimeout(() => setTick(t => t + 1), Math.max(1000, nextAtMs - Date.now() + 1000));
    return () => clearTimeout(id);
  }, [nextAtMs]);

  // After Isha there is no next prayer today, so the wake-up above
  // never fires: reload at midnight so date, Hijri day and Fajr
  // roll over instead of going stale overnight.
  useEffect(() => {
    if (!prayer || nextAtMs !== null) return;
    const midnight = new Date(); midnight.setHours(24, 0, 1, 0);
    const id = setTimeout(() => load(), Math.max(1000, midnight.getTime() - Date.now()));
    return () => clearTimeout(id);
  }, [prayer, nextAtMs, load]);

  const khatmah = lastRead && Number.isFinite(lastRead.globalAyah)
    ? Math.min(100, Math.max(0, Math.round((lastRead.globalAyah / 6236) * 100))) : 0;
  const hijri = prayer
    ? `${prayer.hijri.day} ${prayer.hijri.monthEn} ${prayer.hijri.year} AH · ${place.city}`
    : place.city;
  const nextName = next ? next.name : 'Fajr';
  const now = new Date();

  // One daily text, not two stacked cards: verse and hadith alternate by day.
  const showVerse = Math.floor(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000) % 2 === 0;

  // Friday: Dhuhr is Jumu‘ah, and the day carries Surah Al-Kahf —
  // the pattern leading Quran apps surface on the home screen.
  const isFriday = now.getDay() === 5;
  // The voice every mix and the player use: whichever reciter was
  // last selected (settings.reciter is the single source of truth).
  const reciter = findReciter(settings.reciter) ?? RECITERS[0];
  const openMix = useCallback((mix: Mix) => router.push(`/mixes/${mix.id}`), [router]);
  const playMix = useCallback((mix: Mix) => router.push(`/now-playing?mix=${mix.id}`), [router]);
  const displayName = (name: string) => (isFriday && name === 'Dhuhr' ? 'Jumu‘ah' : name);

  // After Isha, count down to tomorrow's real Fajr (the Prayer tab
  // already does) instead of a vague "Tomorrow" pill.
  const tomorrowFajrAt = useMemo(() => {
    if (next || !tomorrow) return null;
    const m = (tomorrow.timings.Fajr ?? '').match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const at = new Date(); at.setDate(at.getDate() + 1);
    at.setHours(Number(m[1]), Number(m[2]), 0, 0);
    return at;
  }, [next, tomorrow]);

  const isPast = (name: string) => {
    // After Isha, nextName falls back to Fajr for the hero (tomorrow's
    // Fajr) — today's Fajr in the strip is still in the past.
    if (!prayer || (next && nextName === name)) return false;
    const match = (cleanTimings?.[name] ?? '').match(/(\d{1,2}):(\d{2})/);
    if (!match) return false;
    const h = Number(match[1]); const m = Number(match[2]);
    const at = new Date(now); at.setHours(h, m, 0, 0);
    return at <= now;
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + space.sm, paddingBottom: 148 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}>
      <View style={s.topRow}>
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={1.35} style={[s.topDate, { color: colors.text }]} numberOfLines={1}>
            {auth.profileName.trim() ? `Assalamu alaikum, ${auth.profileName.trim()}` : 'Assalamu alaikum'}
          </Text>
          <Text maxFontSizeMultiplier={1.6} style={[s.topSub, { color: colors.muted }]} numberOfLines={2}>
            {hijri} · {new Date().toLocaleDateString(localeTag(settings.uiLanguage), { weekday: 'long', day: 'numeric', month: 'long' })}
          </Text>
          <Text maxFontSizeMultiplier={1.6} style={[s.warmth, { color: colors.primary }]} numberOfLines={2}>
            {DAILY_WARMTH[Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000) % DAILY_WARMTH.length]}
          </Text>
        </View>
        <PressScale onPress={() => router.push('/profile')} haptic="selection" hitSlop={4}
          accessibilityLabel="Your profile" style={s.logoBtn}>
          {auth.profile.avatarUri && brokenAvatarUri !== auth.profile.avatarUri ? (
            <ExpoImage source={{ uri: auth.profile.avatarUri }} cachePolicy="memory-disk"
              onError={() => setBrokenAvatarUri(auth.profile.avatarUri)}
              style={[s.avatar, { borderColor: colors.border }]}
              accessibilityLabel="Profile picture" resizeMode="cover" />
          ) : auth.profileName.trim() ? (
            <View style={[s.avatar, s.avatarInitials,
              { backgroundColor: auth.profile.avatarColor || colors.primary }]}>
              <Text maxFontSizeMultiplier={1.2} style={s.avatarInitialsText}>
                {initialsOf(auth.profileName)}
              </Text>
            </View>
          ) : (
            <View style={[s.avatar, s.avatarInitials,
              { backgroundColor: auth.profile.avatarColor || colors.primary }]}>
              <Icon name="person.fill" size={22} color="#FFFFFF" weight="semibold" />
            </View>
          )}
        </PressScale>
      </View>

      {error && !prayer && <ErrorBox message={error} onRetry={load} />}
      {loading && !prayer && <SkeletonRows count={4} />}

      {prayer && (
        <View>
          <PressScale onPress={() => router.push('/prayer')}
            accessibilityLabel={`Next prayer ${displayName(nextName)} at ${formatTiming(next ? prayer.timings[nextName] : tomorrow?.timings.Fajr, settings.timeFormat)}. ${PRAYERS.map(n => `${displayName(n)} ${formatTiming(prayer.timings[n], settings.timeFormat)}`).join(', ')}. Open prayer times.`}
            haptic="light" style={s.heroWrap}>
            <SkyHero timings={cleanTimings ?? prayer.timings}>
              <View style={s.heroTopRow}>
                <View style={s.locationLine}
                  accessibilityLabel={synced ? `Location synced to ${place.city}, ${place.country}` : `${place.city}, ${place.country}`}>
                  <Icon name="location.fill" size={13} color={colors.heroMuted} />
                  <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
                    style={[s.locationText, { color: colors.heroMuted }]}>
                    {place.city}, {place.country}
                  </Text>
                  {synced && <Icon name="checkmark.circle.fill" size={14} color={colors.heroGold} />}
                </View>
                <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                  maxFontSizeMultiplier={1.3}
                  style={[arabicText(22), s.heroArabic, { color: colors.heroText }]}>
                  {isFriday && nextName === 'Dhuhr' ? 'الجمعة' : PRAYER_ARABIC[nextName]}
                </Text>
              </View>

              <Text maxFontSizeMultiplier={1.4} style={[s.heroLabel, { color: colors.heroMuted }]}>Next prayer</Text>
              <View style={s.heroMain}>
                <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit
                  minimumFontScale={0.75} style={[s.heroName, { color: colors.heroText }]}>{displayName(nextName)}</Text>
                <Text maxFontSizeMultiplier={1.25} numberOfLines={1} adjustsFontSizeToFit
                  minimumFontScale={0.75} style={[s.heroTime, { color: colors.heroText }]}>
                  {formatTiming(next ? prayer.timings[nextName] : tomorrow?.timings.Fajr, settings.timeFormat)}
                </Text>
              </View>
              <View style={s.heroCountdownRow}>
                <CountdownPill at={next?.at ?? tomorrowFajrAt} fallback="Tomorrow" />
              </View>

              <View style={s.prayerStrip} accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants">
                {PRAYERS.map(name => (
                  <PrayerStripCell key={name} name={name} label={displayName(name)}
                    time={formatTiming(prayer.timings[name], settings.timeFormat)}
                    isNext={!!next && nextName === name} past={isPast(name)}
                    colors={colors} />
                ))}
              </View>
            </SkyHero>
          </PressScale>
        </View>
      )}

      <FadeIn delay={90}>
        <View style={s.duoRow}>
          <PressScale onPress={() => router.push('/quran')} haptic="light"
            accessibilityLabel="Browse surahs. All 114 surahs, with search, juz and page."
            style={s.duoCardWrap}>
            <LinearGradient colors={[colors.heroFrom, colors.heroTo]}
              start={{ x: 0, y: 0 }} end={{ x: 0.35, y: 1 }} style={s.duoCard}>
              <PatternWatermark color={colors.heroGold} opacity={0.07} size={56} />
              <Icon name="book.pages.fill" size={26} color={colors.heroGold} weight="semibold" />
              <Text maxFontSizeMultiplier={1.35} style={[s.duoTitle, { color: colors.heroText }]}>
                Browse Surahs
              </Text>
              <Text maxFontSizeMultiplier={1.4} style={[s.duoSub, { color: colors.heroMuted }]}>
                114 surahs · search, juz & page
              </Text>
            </LinearGradient>
          </PressScale>

          <PressScale haptic="light"
            accessibilityLabel={`Last selected reciter, ${reciter.label}. Play ${lastRead ? `${lastRead.surahName} from ayah ${lastRead.ayah}` : 'Al-Faatiha'}.`}
            onPress={() => router.push(
              `/now-playing?surah=${lastRead?.surah ?? 1}&ayah=${lastRead?.ayah ?? 1}`)}
            style={s.duoCardWrap}>
            <Card style={s.duoCardPlain}>
              <View style={s.reciterTopRow}>
                <ReciterAvatar id={reciter.id} label={reciter.label} arabic={reciter.arabic} photo={reciter.photo} size={38} />
                <View style={[s.reciterPlay, { backgroundColor: colors.primary }]}>
                  <Icon name="play.fill" size={14} color={colors.onPrimary} weight="bold" solid />
                </View>
              </View>
              <Text maxFontSizeMultiplier={1.3} style={[s.duoEyebrow, { color: colors.muted }]}>
                Last selected
              </Text>
              <Text maxFontSizeMultiplier={1.35} numberOfLines={1}
                style={[s.duoTitle, { color: colors.text }]}>{reciter.label}</Text>
              <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
                style={[s.duoSub, { color: colors.muted }]}>
                {lastRead ? `Continue ${lastRead.surahName} · ayah ${lastRead.ayah}` : 'Tap to listen'}
              </Text>
            </Card>
          </PressScale>
        </View>
      </FadeIn>

      <Group style={{ marginTop: space.lg }}
        footnote="Your place is saved as you read — continue, remember Allah, or ask a question, all from here.">
        <Row icon="book.fill" title={lastRead ? `Continue ${lastRead.surahName}` : 'Start reading'}
          subtitle={lastRead ? `Ayah ${lastRead.ayah} · ${khatmah}% of the Quran` : 'Al-Faatiha · the opening surah'}
          onPress={() => lastRead ? router.push(`/surah/${lastRead.surah}?ayah=${lastRead.ayah}`) : router.push('/surah/1')} />
        <Row icon="hands.sparkles.fill" title="Adhkar" subtitle="Morning, evening and daily duas"
          onPress={() => router.push('/adhkar')} />
        <Row icon="graduationcap.fill" title="Hifz" subtitle="Memorise a little every day, revise on time"
          onPress={() => router.push('/hifz')} />
        <Row icon="text.bubble.fill" title="Ask ALQIRAA" subtitle="Answers from the Quran, hadith and duas"
          onPress={() => router.push('/ask')} />
        <Row icon="bell.badge.fill" title="My reminders" subtitle="By clock or by prayer — yours to set" last
          onPress={() => router.push('/reminders')} />
      </Group>

      <SectionHeader title="Voices you love" action="All 97" onAction={() => router.push('/reciters')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.voiceRail}>
        {HOME_RECITER_RAIL.map(r => {
          const active = r.id === settings.reciter;
          return (
            <PressScale key={r.id} haptic="selection" selected={active} role="radio"
              accessibilityLabel={`Listen with ${r.label}${r.style ? `, ${r.style}` : ''}${active ? ', selected' : ''}`}
              onPress={() => { update({ reciter: r.id }); router.push(`/now-playing?surah=${lastRead?.surah ?? 1}&ayah=${lastRead?.ayah ?? 1}`); }}
              style={s.voiceItem}>
              <View style={[s.voiceRing, active && { borderColor: colors.primary, borderWidth: 2.5 }]}>
                <ReciterAvatar id={r.id} label={r.label} arabic={r.arabic} photo={r.photo} size={80} />
              </View>
              <Text maxFontSizeMultiplier={1.3} numberOfLines={2}
                style={[s.voiceName, { color: active ? colors.primary : colors.text }]}>{r.label}</Text>
              {!!r.style && <Text maxFontSizeMultiplier={1.3} style={[s.voiceStyle, { color: colors.muted }]}>{r.style}</Text>}
            </PressScale>
          );
        })}
      </ScrollView>

      <FadeIn delay={120}>
        <SectionHeader title="Your Playlists" action="See all"
          onAction={() => router.push('/playlists')} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false}
          decelerationRate="fast" snapToInterval={180}
          contentContainerStyle={s.mixRail}>
          {visiblePlaylists(playlists).map(p => (
            <PlaylistCard key={p.id} playlist={p}
              onOpen={pl => router.push(`/playlists/${pl.id}`)}
              onPlay={pl => router.push(`/now-playing?playlist=${pl.id}`)} />
          ))}
          <PressScale haptic="light" accessibilityLabel="New playlist"
            onPress={() => {
              const p = createPlaylist();
              savePlaylist(p);
              router.push(`/playlists/${p.id}?edit=1`);
            }}
            style={s.mixCard}>
            <View style={[s.newPlaylistCover, { backgroundColor: colors.primarySoft }]}>
              <Icon name="plus" size={34} color={colors.primary} weight="bold" solid />
            </View>
            <View style={s.playlistText}>
              <Text maxFontSizeMultiplier={1.35} numberOfLines={1}
                style={[s.mixTitle, { color: colors.primary }]}>New Playlist</Text>
              <Text maxFontSizeMultiplier={1.4} numberOfLines={2}
                style={[s.playlistMeta, { color: colors.muted }]}>
                Your surahs, your order, your picture
              </Text>
            </View>
          </PressScale>
          {MIXES.map(mix => (
            <MixCard key={mix.id} mix={mix} onOpen={openMix} onPlay={playMix} />
          ))}
        </ScrollView>
      </FadeIn>

      {isFriday && (
        <FadeIn delay={150}>
          <SectionHeader title="Jumu‘ah · Friday" />
          <PressScale haptic="light"
            accessibilityLabel="Read Surah Al-Kahf, the Friday surah"
            onPress={() => router.push('/surah/18')}
            style={s.cardWrap}>
            <Card style={s.continueCard}>
              <View style={s.continueRow}>
                <View style={{ flex: 1 }}>
                  <Text maxFontSizeMultiplier={1.6} style={[s.continueTitle, { color: colors.text }]}>Surah Al-Kahf</Text>
                  <Text maxFontSizeMultiplier={1.6} style={[s.continueSub, { color: colors.muted }]}>
                    The Friday surah · 110 ayahs
                  </Text>
                </View>
                <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.3}
                  style={[arabicText(22), { color: colors.primary }]}>الكهف</Text>
                <Icon name="chevron.right" size={13} color={colors.muted} weight="semibold" />
              </View>
            </Card>
          </PressScale>
        </FadeIn>
      )}

      {verse && showVerse && (
        <FadeIn delay={180}>
          <SectionHeader title="Verse of the day" />
          <PressScale haptic="light"
            disabled={!verse.surahNumber}
            accessibilityLabel={verse.surahNumber
              ? `Verse of the day, Surah ${verse.surahName} ayah ${verse.numberInSurah}. Tap to read the full surah.`
              : `Verse of the day, ${verse.surahName} ayah ${verse.numberInSurah}`}
            onPress={() => verse.surahNumber
              && router.push(`/surah/${verse.surahNumber}?ayah=${verse.numberInSurah}`)}
            style={s.verseTap}>
            <View style={[s.dailyBlock, { borderLeftColor: colors.gold }]}>
              <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.3}
                style={[arabicText(Math.min(30, Math.max(24, settings.arabicSize))), { color: colors.text }]}>{verse.arabic}</Text>
              <Text maxFontSizeMultiplier={1.2} style={[s.translation, { color: colors.text, fontSize: settings.translationSize, lineHeight: settings.translationSize * 1.55 }]}>
                {verse.translation}
              </Text>
              <View style={s.verseRefRow}>
                <Text style={[s.dailyRef, { color: colors.muted, marginTop: 0 }]}>
                  {verse.surahNumber
                    ? `Surah ${verse.surahName} ${verse.surahNumber}:${verse.numberInSurah}`
                    : `${verse.surahName} · ${verse.numberInSurah}`}
                </Text>
                {!!verse.surahNumber && (
                  <View style={s.verseReadRow}>
                    <Text style={[s.verseReadText, { color: colors.primary }]}>
                      Read the full surah
                    </Text>
                    <Icon name="chevron.right" size={11} color={colors.primary} weight="semibold" />
                  </View>
                )}
              </View>
            </View>
          </PressScale>
        </FadeIn>
      )}

      {hadith && (!showVerse || !verse) && (
        <FadeIn delay={180}>
          <SectionHeader title="Hadith of the day" action="All hadith" onAction={() => router.push('/hadith')} />
          <PressScale onPress={() => router.push('/hadith')}
            accessibilityLabel={`Hadith of the day, ${hadith.collectionName} ${hadith.number}. Open hadith.`}
            haptic="light" style={s.cardWrap}>
            <View style={[s.dailyBlock, { borderLeftColor: colors.gold }]}>
              {!!hadith.arabic && (
                <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.3}
                  style={[arabicText(22), { color: colors.text }]}>{hadith.arabic}</Text>
              )}
              <Text maxFontSizeMultiplier={1.6} numberOfLines={4} style={[s.translation, { color: colors.text }]}>{hadith.text}</Text>
              <View style={s.verseRefRow}>
                <Text maxFontSizeMultiplier={1.6} style={[s.dailyRef, { color: colors.muted, marginTop: 0 }]}>
                  {hadith.collectionName} · {hadith.number}
                </Text>
                <View style={s.verseReadRow}>
                  <Text maxFontSizeMultiplier={1.6} style={[s.verseReadText, { color: colors.primary }]}>
                    Read more
                  </Text>
                  <Icon name="chevron.right" size={11} color={colors.primary} weight="semibold" />
                </View>
              </View>
            </View>
          </PressScale>
        </FadeIn>
      )}

      {dailyLoading && !verse && !hadith && (
        <View>
          <SectionHeader title={showVerse ? 'Verse of the day' : 'Hadith of the day'} />
          <SkeletonRows count={2} />
        </View>
      )}

      <View style={s.goalBlock} accessible accessibilityRole="progressbar"
        accessibilityLabel={readToday >= settings.dailyGoal
          ? `Daily goal reached, ${readToday} ayahs read today${streak > 0 ? `, ${streak}-day streak` : ''}`
          : `${readToday} of ${settings.dailyGoal} ayahs read today${streak > 0 ? `, ${streak}-day streak` : ''}`}
        accessibilityValue={{ min: 0, max: settings.dailyGoal, now: Math.min(readToday, settings.dailyGoal) }}>
        <View style={s.goalLabels}>
          <Text maxFontSizeMultiplier={1.6} numberOfLines={2} style={[s.progressLabel, s.goalLabelLeft, { color: readToday >= settings.dailyGoal ? colors.primary : colors.muted, fontWeight: readToday >= settings.dailyGoal ? '700' : '400' }]}>
            {readToday >= settings.dailyGoal ? 'MashaAllah — daily goal reached' : 'Daily goal'}
          </Text>
          <Text maxFontSizeMultiplier={1.6} numberOfLines={2} style={[s.progressLabel, s.tabular, s.goalLabelRight, { color: colors.muted }]}>
            {readToday} of {settings.dailyGoal} ayahs
          </Text>
        </View>
        <AnimatedProgress pct={settings.dailyGoal > 0 ? readToday / settings.dailyGoal : 0} height={3} />
        {streak > 0 && (
          <View style={s.streakRow}>
            <Icon name="flame.fill" size={15} color="#E8590C" weight="semibold" solid />
            <Text maxFontSizeMultiplier={1.6} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}
              style={[s.progressLabel, s.streakText, { color: colors.text }]}>
              {streak}-day streak · keep the flame alive
            </Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  // One 20pt gutter (space.gutter) for header, hero, cards and the
  // daily block alike — the old 16/20 mix read as generated.
  dailyBlock: {
    marginHorizontal: space.gutter, borderLeftWidth: 3,
    paddingLeft: space.lg, paddingVertical: space.xs,
  },
  verseTap: { minHeight: 48 },
  verseRefRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: space.md, marginTop: space.md,
  },
  verseReadRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  verseReadText: { ...type.footnote, fontWeight: '700' },
  dailyRef: { ...type.footnote, fontWeight: '600', marginTop: space.md, flexShrink: 1 },
  goalBlock: { marginHorizontal: space.gutter, marginTop: space.xl, gap: space.sm },
  goalLabels: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.md },
  goalLabelLeft: { flex: 1, flexShrink: 1, minWidth: 0 },
  goalLabelRight: { flexShrink: 1, minWidth: 0, textAlign: 'right' },
  streakRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  streakText: { flex: 1, flexShrink: 1, minWidth: 0, fontWeight: '600' },
  tabular: { fontVariant: ['tabular-nums'] },
  heroWrap: { marginHorizontal: space.gutter },
  topRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.gutter, paddingTop: space.sm, paddingBottom: space.xl,
  },
  topDate: { ...type.title },
  topSub: { ...type.subhead, marginTop: 2 },
  warmth: { ...type.subhead, fontWeight: '600', marginTop: space.sm },
  voiceRail: { paddingHorizontal: space.gutter, gap: space.lg, paddingBottom: space.xs },
  voiceItem: { width: 86, alignItems: 'center', gap: 5 },
  voiceRing: { borderRadius: 42, borderWidth: 2, borderColor: 'transparent', padding: 2 },
  voiceName: { ...type.caption, textAlign: 'center', fontWeight: '600', minHeight: 28 },
  voiceStyle: { ...type.caption, textAlign: 'center' },
  logoBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  avatar: {
    width: 42, height: 42, borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
  },
  avatarInitials: { alignItems: 'center', justifyContent: 'center' },
  avatarInitialsText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  heroArabic: { lineHeight: 34, opacity: 0.9 },
  locationLine: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30, flexShrink: 1 },
  locationText: { ...type.footnote, fontWeight: '600', flexShrink: 1 },
  heroLabel: {
    ...type.footnote, fontWeight: '600', letterSpacing: 0.6,
    textTransform: 'uppercase', marginTop: space.lg,
  },
  heroMain: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md, marginTop: space.xs },
  heroName: { fontSize: 40, lineHeight: 46, fontWeight: '700', letterSpacing: -0.8, flexShrink: 1 },
  heroTime: {
    fontSize: 40, lineHeight: 46, fontWeight: '300', letterSpacing: -0.8,
    fontVariant: ['tabular-nums'], flexShrink: 1,
  },
  heroCountdownRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md },
  prayerStrip: {
    // No drawn line through the Salah strip — spacing alone, like a
    // native iOS summary row.
    flexDirection: 'row', marginTop: space.xl, paddingTop: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.16)',
  },
  prayerCell: { flex: 1, alignItems: 'center', gap: space.xs, paddingVertical: space.xs },
  prayerCellName: { ...type.caption, letterSpacing: 0.1 },
  prayerCellTime: { ...type.footnote, fontVariant: ['tabular-nums'] },
  cardWrap: { marginHorizontal: space.gutter },
  continueCard: { padding: space.xl },
  continueRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg, minHeight: 48 },
  continueTitle: { ...type.headline, fontWeight: '700' },
  continueSub: { ...type.subhead, marginTop: 2 },
  progressWrap: { marginTop: space.lg },
  progressLabels: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.md, marginTop: space.sm },
  progressLabel: { ...type.footnote },
  translation: { ...type.callout, lineHeight: 25, marginTop: space.lg },
  // Browse Surahs + last-selected reciter, side by side under the hero.
  duoRow: {
    flexDirection: 'row', gap: space.md,
    paddingHorizontal: space.gutter, marginTop: space.lg,
  },
  duoCardWrap: { flex: 1 },
  duoCard: {
    flex: 1, borderRadius: radius.card, overflow: 'hidden',
    padding: space.lg, minHeight: 132, justifyContent: 'flex-end',
  },
  duoCardPlain: { flex: 1, padding: space.lg, minHeight: 132, justifyContent: 'flex-end' },
  duoEyebrow: {
    ...type.caption, textTransform: 'uppercase', letterSpacing: 0.8, marginTop: space.md,
  },
  duoTitle: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, marginTop: 2 },
  duoSub: { ...type.footnote, marginTop: 2 },
  reciterTopRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  reciterPlay: {
    width: 34, height: 34, borderRadius: 17,
    alignItems: 'center', justifyContent: 'center',
  },
  // Your Playlists rail: dark premium cards, drawn artwork, gold play.
  mixRail: { paddingHorizontal: space.gutter, gap: space.md, paddingBottom: space.xs },
  mixCard: { width: 168 },
  mixCardInner: { borderRadius: radius.card, overflow: 'hidden', flex: 1 },
  mixArabic: {
    position: 'absolute', top: space.sm, left: 0, right: 0,
    textAlign: 'center', color: 'rgba(255,255,255,0.92)',
  },
  mixPlay: {
    position: 'absolute', right: space.md, bottom: -16, zIndex: 2,
    width: 38, height: 38, borderRadius: 19,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000000', shadowOpacity: 0.35, shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 }, elevation: 4,
  },
  mixText: { padding: space.lg, paddingTop: space.xl },
  mixTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mixTitle: { fontSize: 16, fontWeight: '700', letterSpacing: -0.2, color: '#FFFFFF', flexShrink: 1 },
  mixTagline: { ...type.footnote, color: 'rgba(255,255,255,0.78)', marginTop: 3, minHeight: 36 },
  mixMeta: { ...type.caption, color: 'rgba(255,255,255,0.55)', marginTop: space.sm },
  playlistText: { paddingTop: space.xl },
  playlistMeta: { ...type.footnote, color: '#6E675C', marginTop: 3, minHeight: 36 },
  newPlaylistCover: {
    height: 104, borderRadius: radius.card,
    alignItems: 'center', justifyContent: 'center',
  },
});
