import { androidFrozen } from '../../src/FreezeTab';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput } from '../../src/TText';
import { Alert } from '../../src/alert';
import { Image as ExpoImage } from 'expo-image';
import {
  ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Switch, View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import {
  activateLockScreen, claimAudio, deactivateLockScreen, ensurePlaybackAudioMode,
  forgetAudioClaims, killPlayer, nextAudioOwner, RECITATION_PLAYER_OPTIONS,
  tunePlayer,
} from '../../src/playback';
import { withTimeout } from '../../src/net';
import * as StoreReview from 'expo-store-review';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { METHODS, RECITERS, TRANSLATIONS, useStore, findReciter, useColors } from '../../src/store';
import { useAuth } from '../../src/auth';
import { openFeedback, shareApp } from '../../src/firstrun';
import {
  Chip, FadeIn, Group, GroupFootnote, haptic, Header, Icon, IconTile, ReciterAvatar,
  PressScale, PrimaryButton, Row, SectionHeader,
} from '../../src/ui';
import { ARABIC_FONT, ARABIC_LINE_HEIGHT, BISMILLAH, radius, space, type as typeScale } from '../../src/theme';
import { initialsOf } from '../../src/profileUtil';
import { placeFromSettings, syncPrayerNotifications, wipeDeviceArtifacts } from '../../src/notifications';
import { detectPlace, geocodeCity, placeSettingsPatch } from '../../src/location';
import { suggestedMethodForPlace } from '../../src/region';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { audioUrl } from '../../src/api';
import { UI_LANGUAGES, t, type UiLanguage } from '../../src/i18n';

/**
 * More — organised like iOS Settings / Quran.com, one job per section:
 *
 *   Profile          who you are, today's reading, account entry
 *   Library          your stuff + the extra destinations (hadith, names…)
 *   Reading          translation, what's shown, font sizes, daily goal
 *   Audio            reciter, offline audio
 *   Prayer           location, calculation method, link to prayer settings
 *   Appearance       theme (system / light / dark)
 *   About & legal    share, rate, feedback, what's new, privacy/terms/sources
 *
 * Long pickers (translation, reciter, calculation method) collapse to a
 * single row showing the current value and expand in place — that, plus
 * merging the two old "Reading" blocks into one, is most of the cleanup.
 * Prayer alerts/madhab/adjustments live on the Prayer tab; this screen
 * links there instead of duplicating them.
 */

async function rateApp() {
  try {
    if (await StoreReview.hasAction()) {
      await StoreReview.requestReview();
      return;
    }
  } catch { /* fall through */ }
  Alert.alert('Jazakumullah khayran', 'Ratings open once ALQIRAA is live on the store. Thank you for your support.');
}

type PickerId = 'translation' | 'reciter' | 'method' | 'language';

/**
 * One collapsed row (icon · title · current value · chevron) that expands
 * in place to the full checkmark list. Replaces the old always-open lists
 * of 5 translations + 5 reciters + 13 methods.
 */
function Picker<T extends string | number>({ icon, title, options, value, open, onToggle, onSelect, last, avatars, onPreview, previewingId }: {
  icon: string;
  title: string;
  options: { id: T; label: string; arabic?: string }[];
  value: T;
  open: boolean;
  onToggle: () => void;
  onSelect: (id: T) => void;
  /** True when this picker is the last thing in its group (and closed). */
  last?: boolean;
  avatars?: boolean;
  onPreview?: (id: T) => void;
  previewingId?: T | null;
}) {
  const colors = useColors();
  const [query, setQuery] = useState('');
  // Opening the reciter picker used to mount every reciter row (with
  // avatar) in one frame. Cap the initial render; search still runs
  // over the full list, and "Show all" mounts the rest on demand.
  // Expansion is keyed to the open-session + query, so reopening or
  // typing re-caps without an effect resetting state after paint.
  const [session, setSession] = useState(0);
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) setSession(n => n + 1);
  }
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const expandKey = `${session}:${query}`;
  const expanded = expandedKey === expandKey;
  const current = options.find(o => o.id === value);
  const chevron = useMemo(() => (
    <Icon name={open ? 'chevron.down' : 'chevron.right'} size={12}
      color={colors.muted} weight="semibold" />
  ), [open, colors]);
  const shown = query.trim()
    ? options.filter(o => `${o.label} ${o.arabic ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
    : options;
  const CAP = 24;
  const capped = !expanded && shown.length > CAP
    ? (current && shown.includes(current) && !shown.slice(0, CAP).includes(current)
      // Keep the selected reciter visible in the capped list.
      ? [...shown.slice(0, CAP - 1), current]
      : shown.slice(0, CAP))
    : shown;
  return (
    <>
      {/* Current choice as subtitle: long labels (calculation methods)
          would otherwise squeeze the title against the chevron. */}
      <Row icon={icon} title={title} subtitle={current?.label}
        last={last && !open} onPress={onToggle}
        right={chevron} />
      {open && (
        <View accessibilityRole="radiogroup" accessibilityLabel={title}>
          {options.length > 12 && (
            <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
              <TextInput value={query} onChangeText={setQuery}
                placeholder={`Search ${options.length} reciters…`}
                placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false}
                accessibilityLabel={`Search ${title}`}
                style={{
                  minHeight: 44, borderRadius: 12, paddingHorizontal: 14,
                  backgroundColor: colors.surface2, color: colors.text, fontSize: 16,
                }} />
              {shown.length === 0 && (
                <Text style={{ color: colors.muted, fontSize: 14, marginTop: 10 }}>
                  No reciter matches “{query}”.
                </Text>
              )}
            </View>
          )}
          {capped.map((o, i) => (
        <Pressable key={String(o.id)} accessibilityRole="radio"
          accessibilityLabel={o.label}
          accessibilityState={{ selected: o.id === value, checked: o.id === value }}
          onPress={() => { haptic('selection'); onSelect(o.id); }}
          style={({ pressed }) => pressed && { backgroundColor: colors.pressed }}>
          <View style={[s.optionRow, !(last && i === capped.length - 1 && capped.length === shown.length) && {
            borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
          }]}>
            {!!avatars && <ReciterAvatar id={String(o.id)} label={o.label} arabic={o.arabic} photo={(o as any).photo} focus={(o as any).photoFocus} size={38} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text maxFontSizeMultiplier={1.6} numberOfLines={1}
                style={[s.optionTitle, { color: colors.text }]}>{o.label}</Text>
              {!!o.arabic && (
                <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
                  style={[s.optionArabic, { color: colors.muted }]}>{o.arabic}</Text>
              )}
            </View>
            {!!onPreview && (
              <Pressable onPress={() => onPreview(o.id)} hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={previewingId === o.id ? `Stop preview of ${o.label}` : `Preview ${o.label}`}
                style={({ pressed }) => [s.previewBtn, { backgroundColor: colors.primarySoft }, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                <Icon name={previewingId === o.id ? 'stop.fill' : 'play.fill'} size={14}
                  color={colors.primary} weight="semibold" />
              </Pressable>
            )}
            {o.id === value && (
              <Icon name="checkmark" size={17} color={colors.primary} weight="semibold" />
            )}
          </View>
        </Pressable>
          ))}
          {shown.length > CAP && (
            <Pressable accessibilityRole="button"
              accessibilityLabel={expanded ? `Show fewer ${title} options` : `Show all ${shown.length} ${title} options`}
              onPress={() => { haptic('selection'); setExpandedKey(expanded ? null : expandKey); }}
              style={({ pressed }) => pressed && { backgroundColor: colors.pressed }}>
              <View style={[s.optionRow, !last && {
                borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
              }]}>
                <Text maxFontSizeMultiplier={1.6} style={[s.optionTitle, { color: colors.primary, fontWeight: '600' }]}>
                  {expanded ? 'Show fewer' : `Show all ${shown.length}`}
                </Text>
                <Icon name={expanded ? 'chevron.up' : 'chevron.down'} size={12}
                  color={colors.primary} weight="semibold" />
              </View>
            </Pressable>
          )}
        </View>
      )}
    </>
  );
}

/** One switch row. Memoised with stable onChange callbacks from
 * More, so a tab-switch re-render bails instead of rebuilding the
 * row + Switch. */
const SwitchRow = memo(function SwitchRow({ icon, title, subtitle, value, onChange, last }: {
  icon: string; title: string; subtitle?: string;
  value: boolean; onChange: (on: boolean) => void; last?: boolean;
}) {
  const colors = useColors();
  const trackColor = useMemo(
    () => ({ true: colors.primary, false: colors.surface2 }), [colors]);
  return (
    <Row icon={icon} title={title} subtitle={subtitle} last={last}
      right={(
        <Switch value={value}
          onValueChange={on => { haptic('selection'); onChange(on); }}
          trackColor={trackColor}
          ios_backgroundColor={colors.surface2}
          accessibilityLabel={title} />
      )} />
  );
});

function More() {
  const { colors, settings, update, bookmarks, toggleBookmark, clearAll, streak, readToday } = useStore();
  const auth = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // v42: deep-link anchor — Profile rows land on their exact section,
  // highlighted, instead of dumping the user at the top/bottom of More.
  const params = useLocalSearchParams<{ section?: string }>();
  const scrollRef = useRef<{ scrollTo: (o: { y: number; animated: boolean }) => void } | null>(null);
  const sectionY = useRef<Record<string, number>>({});
  const [highlight, setHighlight] = useState<string | null>(null);
  const anchor = (name: string) => (e: { nativeEvent: { layout: { y: number } } }) => {
    sectionY.current[name] = e.nativeEvent.layout.y;
  };
  const anchorStyle = (name: string) => highlight === name ? {
    backgroundColor: colors.primarySoft, borderRadius: 20,
    marginHorizontal: 10, paddingBottom: 6,
  } : undefined;
  useFocusEffect(useCallback(() => {
    const sec = typeof params.section === 'string' ? params.section : null;
    if (!sec) return;
    setHighlight(sec);
    const t1 = setTimeout(() => {
      const y = sectionY.current[sec];
      if (y != null) scrollRef.current?.scrollTo({ y: Math.max(0, y - insets.top - 12), animated: false });
    }, 60);
    const t2 = setTimeout(() => setHighlight(null), 2600);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [params.section, insets.top]));
  const [city, setCity] = useState(settings.city);
  const [country, setCountry] = useState(settings.country);
  const [locating, setLocating] = useState(false);
  const [openPicker, setOpenPicker] = useState<PickerId | null>(null);
  const [showAllBookmarks, setShowAllBookmarks] = useState(false);
  const [brokenAvatarUri, setBrokenAvatarUri] = useState<string | null>(null);
  // Optimistic appearance choice: the checkmark moves on the tap
  // itself; the app-wide theme swap (every mounted tab re-renders)
  // is deferred until the press feedback has painted, so switching
  // feels instant instead of freezing on the tap.
  const [pendingTheme, setPendingTheme] = useState<'system' | 'light' | 'dark' | null>(null);
  const themeTaskRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (themeTaskRef.current) clearTimeout(themeTaskRef.current); }, []);
  const chooseTheme = useCallback((key: 'system' | 'light' | 'dark') => {
    setPendingTheme(key);
    if (themeTaskRef.current) clearTimeout(themeTaskRef.current);
    // Two frames: let the checkmark paint first, then swap the theme.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      themeTaskRef.current = setTimeout(() => {
        update({ themePreference: key });
        setPendingTheme(null);
      }, 0);
    }));
  }, [update]);
  const [clearing, setClearing] = useState(false);
  const [previewingReciter, setPreviewingReciter] = useState<string | null>(null);
  const previewPlayerRef = useRef<AudioPlayer | null>(null);
  const previewOwnerRef = useRef(nextAudioOwner('preview-more'));
  const stopPreview = useCallback(() => {
    deactivateLockScreen(previewPlayerRef.current);
    killPlayer(previewPlayerRef.current);
    previewPlayerRef.current = null;
    forgetAudioClaims({ owner: previewOwnerRef.current });
    setPreviewingReciter(null);
  }, []);
  useEffect(() => stopPreview, [stopPreview]);
  const togglePreview = useCallback((id: string) => {
    if (previewingReciter === id) { stopPreview(); return; }
    stopPreview();
    try {
      ensurePlaybackAudioMode(true).catch(() => {});
      const player = tunePlayer(createAudioPlayer(
        { uri: audioUrl(id, 1) }, RECITATION_PLAYER_OPTIONS));
      previewPlayerRef.current = player;
      setPreviewingReciter(id);
      player.addListener('playbackStatusUpdate', (status: any) => {
        if (previewPlayerRef.current !== player) return;
        if (status.didJustFinish || status.error) stopPreview();
      });
      claimAudio(() => {
        deactivateLockScreen(player); killPlayer(player);
        if (previewPlayerRef.current === player) stopPreview();
      }, { owner: previewOwnerRef.current, player });
      player.play();
      activateLockScreen(player, {
        title: findReciter(id)?.surahAudio ? 'Al-Fatiha · Whole surah' : 'Al-Fatiha · Ayah 1',
        artist: findReciter(id)?.label ?? 'ALQIRAA',
        albumTitle: 'ALQIRAA',
        artworkUrl: findReciter(id)?.photo,
      });
      setTimeout(() => { if (previewPlayerRef.current === player) stopPreview(); }, 30000);
    } catch { setPreviewingReciter(null); }
  }, [previewingReciter, stopPreview]);
  const countryRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const placeDirtyRef = useRef(false);

  // Keep the manual-city fields in step when the stored place changes
  // elsewhere (location sync, account sync, clear-all) — but never
  // overwrite what the user is in the middle of typing.
  useEffect(() => { if (!placeDirtyRef.current) setCity(settings.city); }, [settings.city]);
  useEffect(() => { if (!placeDirtyRef.current) setCountry(settings.country); }, [settings.country]);

  const togglePicker = useCallback((id: PickerId) => {
    setOpenPicker(prev => (prev === id ? null : id));
  }, []);

  // Row is memoised, but an inline `onPress={() => ...}`
  // is a new function identity on every render, so every row
  // re-rendered whenever More did (e.g. on tab switch/unfreeze).
  // Cache one stable handler per route / picker id instead.
  const routerRef = useRef(router);
  routerRef.current = router;
  const navCacheRef = useRef(new Map<string, () => void>());
  const navTo = (route: string) => {
    let fn = navCacheRef.current.get(route);
    if (!fn) {
      fn = () => routerRef.current.push(route as never);
      navCacheRef.current.set(route, fn);
    }
    return fn;
  };
  const toggleCacheRef = useRef(new Map<PickerId, () => void>());
  const togglePickerFor = (id: PickerId) => {
    let fn = toggleCacheRef.current.get(id);
    if (!fn) {
      fn = () => togglePicker(id);
      toggleCacheRef.current.set(id, fn);
    }
    return fn;
  };
  const selectTranslation = useCallback((id: string) => {
    update({ translation: id }); setOpenPicker(null);
  }, [update]);
  const selectReciter = useCallback((id: string) => {
    stopPreview(); update({ reciter: id }); setOpenPicker(null);
  }, [stopPreview, update]);
  const toggleReciterPicker = useCallback(() => {
    if (openPicker === 'reciter') stopPreview();
    togglePicker('reciter');
  }, [openPicker, stopPreview, togglePicker]);
  const selectLanguage = useCallback((id: string) => {
    update({ uiLanguage: id as UiLanguage }); setOpenPicker(null);
  }, [update]);
  const selectMethod = useCallback((id: number) => {
    const next = { ...settings, method: id, methodAuto: false };
    update({ method: id, methodAuto: false });
    syncPrayerNotifications(next, placeFromSettings(next), true).catch(() => {});
    setOpenPicker(null);
  }, [settings, update]);
  const setShowTranslation = useCallback((on: boolean) => {
    update({ showTranslation: on });
  }, [update]);
  const setShowTransliteration = useCallback((on: boolean) => {
    update({ showTransliteration: on });
  }, [update]);
  const setMethodAuto = useCallback((on: boolean) => {
    const method = on
      ? suggestedMethodForPlace({
        countryCode: settings.countryCode, country: settings.country,
        latitude: settings.latitude, longitude: settings.longitude,
      })
      : settings.method;
    const next = { ...settings, methodAuto: on, method };
    update({ methodAuto: on, method });
    syncPrayerNotifications(next, placeFromSettings(next), true).catch(() => {});
  }, [settings, update]);
  const toggleShowAllBookmarks = useCallback(() => {
    setShowAllBookmarks(v => !v);
  }, []);
  // Stable option-list identities (were re-mapped every render).
  const reciterOptions = useMemo(() => RECITERS.map(r => ({ ...r })), []);
  const languageOptions = useMemo(
    () => UI_LANGUAGES.map(l => ({ id: l.id, label: `${l.native} · ${l.label}` })), []);

  /**
   * "Use my location": foreground permission only. On grant we take one
   * position fix, reverse-geocode it to a city for display, and store
   * coords + city so prayer/qibla follow where the user actually is.
   * Denied/error: explain, keep the manual city untouched.
   */
  const syncLocation = useCallback(async () => {
    if (locating) return;
    setLocating(true);
    try {
      const place = await detectPlace(true);
      if (!place) {
        Alert.alert(
          'Location permission needed',
          'ALQIRAA only uses your location while the app is open, to calculate accurate prayer times and qibla for where you are. Nothing is tracked or shared for ads. You can allow it in your phone settings, or keep entering your city manually below.',
        );
        return;
      }
      const patch = placeSettingsPatch(place, settings, true);
      const next = { ...settings, ...patch };
      update(patch);
      // Reschedule prayer alerts + reminders for the new region now.
      syncPrayerNotifications(next, placeFromSettings(next), true).catch(() => {});
      placeDirtyRef.current = false;
      if (place.city) setCity(place.city);
      if (place.country) setCountry(place.country);
      haptic('success');
    } catch {
      Alert.alert(
        'Could not get your location',
        'Your position could not be determined just now. Your manual city is unchanged — try again, or enter your city below.',
      );
    } finally {
      setLocating(false);
    }
  }, [update, locating, settings]);

  const onToggleLocation = useCallback((on: boolean) => {
    haptic('selection');
    if (on) syncLocation();
    else update({ useLocation: false });
  }, [syncLocation, update]);

  const [savingPlace, setSavingPlace] = useState(false);
  const saveManualLocation = useCallback(async () => {
    if (!city.trim()) {
      Alert.alert('Enter a city',
        'Prayer times need a city to calculate for. Enter yours, or turn on Use my location above.');
      return;
    }
    if (savingPlace) return;
    setSavingPlace(true);
    try {
      // Geocode worldwide so prayer/qibla/finder/Ramadan/reminders all
      // sync to this city's coordinates + timezone, not just its name.
      const place = await geocodeCity(city, country);
      placeDirtyRef.current = false;
      if (place) {
        const patch = placeSettingsPatch(place, settings, false);
        const next = { ...settings, ...patch };
        update(patch);
        setCity(place.city);
        setCountry(place.country);
        syncPrayerNotifications(next, placeFromSettings(next), true).catch(() => {});
        haptic('success');
        return;
      }
      Alert.alert(
        'City not found',
        `We could not find “${city.trim()}${country.trim() ? `, ${country.trim()}` : ''}”. Check the spelling and add the country — or save the name only and times will be looked up by name.`,
        [
          { text: 'Keep editing', style: 'cancel' },
          {
            text: 'Save name only',
            onPress: () => {
              const patch: Partial<typeof settings> = {
                city: city.trim(),
                country: country.trim() || settings.country,
                useLocation: false, latitude: null, longitude: null,
                timezone: null, countryCode: null,
                ...(settings.methodAuto
                  ? { method: suggestedMethodForPlace({ country: country.trim() }) } : {}),
              };
              const next = { ...settings, ...patch };
              update(patch);
              syncPrayerNotifications(next, placeFromSettings(next), true).catch(() => {});
              haptic('success');
            },
          },
        ],
      );
    } finally {
      setSavingPlace(false);
    }
  }, [city, country, settings, update, savingPlace]);

  /**
   * Clear all data, honestly: signed in, this signs out first (else
   * sync would immediately push the wiped defaults over the account,
   * or union-merge the cloud bookmarks straight back), cancels the
   * scheduled prayer notifications, and resets the local profile so
   * the name/photo don't linger in memory after their storage is gone.
   * Cloud data itself is untouched — deleting that is Delete account.
   */
  const clearAllData = useCallback(async () => {
    if (clearing) return;
    setClearing(true);
    try {
      if (auth.user) {
        const res = await auth.signOut().catch(() => null);
        if (!res?.ok) {
          // Wiping while still signed in would let sync resurrect
          // the data (or push the wipe over the account): stop and
          // say so instead of reporting a clear that did not stick.
          Alert.alert('Could not sign out', res && !res.ok ? res.error
            : "Something didn't work just now. Please try again.");
          return;
        }
      }
      await clearAll();
      await auth.resetLocalProfile().catch(() => {});
      // Cancels scheduled prayer/reminder notifications and deletes
      // the export backup, practice recordings, profile photo /
      // playlist covers and image caches; verifies the wipe landed.
      const wiped = await wipeDeviceArtifacts().catch(() => false);
      placeDirtyRef.current = false;
      setCity('Dublin');
      setCountry('Ireland');
      setShowAllBookmarks(false);
      if (wiped) haptic('success');
      else {
        Alert.alert('Clear all data',
          "Something didn't work just now. Please try again.");
      }
    } catch {
      Alert.alert('Clear all data',
        "Something didn't work just now. Please try again.");
    } finally {
      setClearing(false);
    }
  }, [auth, clearAll, clearing]);

  const locationSynced = settings.useLocation && settings.latitude !== null;
  const placeKnown = settings.latitude !== null && settings.longitude !== null;
  // Saving also switches GPS off, so it stays available while synced.
  const locationDirty = city.trim() !== settings.city || country.trim() !== settings.country;
  const reciterLabel = findReciter(settings.reciter)?.label;
  const visibleBookmarks = useMemo(
    () => (showAllBookmarks ? bookmarks : bookmarks.slice(0, 3)),
    [bookmarks, showAllBookmarks]);
  const bookmarksChevron = useMemo(() => (
    <Icon name={showAllBookmarks ? 'chevron.up' : 'chevron.down'} size={12}
      color={colors.muted} weight="semibold" />
  ), [showAllBookmarks, colors]);
  // One identity for every switch on the screen, not a fresh object
  // per row per render.
  const switchTrack = useMemo(
    () => ({ true: colors.primary, false: colors.surface2 }), [colors]);
  const profileTitle = auth.profileName.trim() || 'Profile';
  const profileSub = auth.user
    ? 'Signed in'
    : 'Sign in optional — everything works without an account';

  return (
    <ScrollView ref={scrollRef as never} style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 148 }}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets>
      <Header title="More" sub="Your library and settings" />

      {/* ------------------------------------------------ Profile */}
      <FadeIn delay={20}>
        <Group style={{ marginTop: space.xs }}
          footnote={`${readToday} of ${settings.dailyGoal} ayahs read today${streak > 0 ? ` · ${streak}-day streak` : ''}`}>
          <Pressable accessibilityRole="button"
            accessibilityLabel={`Profile, ${profileTitle}. ${profileSub}`}
            onPress={() => { haptic(); router.push('/profile'); }}
            style={({ pressed }) => pressed && { backgroundColor: colors.pressed }}>
            <View style={s.profileRow}>
              {auth.profile.avatarUri && brokenAvatarUri !== auth.profile.avatarUri ? (
                <ExpoImage source={{ uri: auth.profile.avatarUri }} cachePolicy="memory-disk" style={s.profileAvatar}
                  onError={() => setBrokenAvatarUri(auth.profile.avatarUri)}
                  accessibilityLabel="Profile picture" resizeMode="cover" />
              ) : auth.profileName.trim() ? (
                <View style={[s.profileAvatar, s.profileInitialsAvatar,
                  { backgroundColor: auth.profile.avatarColor || colors.primary }]}>
                  <Text style={s.profileInitials}>{initialsOf(auth.profileName)}</Text>
                </View>
              ) : (
                <View style={[s.profileAvatar, s.profileInitialsAvatar,
                  { backgroundColor: auth.profile.avatarColor || colors.primary }]}>
                  <Icon name="person.fill" size={26} color="#FFFFFF" weight="semibold" />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text maxFontSizeMultiplier={1.6} style={[s.profileTitle, { color: colors.text }]} numberOfLines={1}>
                  {profileTitle}
                </Text>
                <Text maxFontSizeMultiplier={1.6} style={[s.rowSub, { color: colors.muted }]} numberOfLines={2}>
                  {profileSub}
                </Text>
              </View>
              <Icon name="chevron.right" size={13} color={colors.muted} weight="semibold" />
            </View>
          </Pressable>
        </Group>
      </FadeIn>

      {/* ------------------------------------------------ Library */}
      <FadeIn delay={40}>
        <SectionHeader grouped title="Library" />
        <Group>
          <Row icon="music.note.list" title="Your Playlists"
            subtitle="Your surahs, your order, your picture — fully editable"
            onPress={navTo('/playlists')} />
          <Row icon="hands.sparkles.fill" title="Adhkar" subtitle="Morning, evening and daily duas with counters" onPress={navTo('/adhkar')} />
          <Row icon="graduationcap.fill" title="Hifz memorisation"
            subtitle="Daily portion and spaced revision, at your pace"
            onPress={navTo('/hifz')} />
          {bookmarks.length === 0 ? (
            <Row icon="bookmark.fill" title="No bookmarks yet" last
              subtitle="Tap any ayah while reading and choose Bookmark." />
          ) : (
            <>
              {visibleBookmarks.map((b, i) => (
                <Pressable key={`${b.surah}:${b.ayah}`} accessibilityRole="button"
                  accessibilityLabel={`Open bookmark, ${b.surahName} ${b.surah}:${b.ayah}`}
                  onPress={() => { haptic(); router.push(`/surah/${b.surah}?ayah=${b.ayah}`); }}
                  style={({ pressed }) => pressed && { backgroundColor: colors.pressed }}>
                  <View style={[s.bookmarkRow, (i < visibleBookmarks.length - 1 || bookmarks.length > 3) && {
                    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
                  }]}>
                    <IconTile icon="bookmark.fill" />
                    <View style={{ flex: 1 }}>
                      <View style={s.bookmarkTitleLine}>
                        <Text maxFontSizeMultiplier={1.6} style={[s.bookmarkTitle, { color: colors.text }]} numberOfLines={1}>
                          {b.surahName}
                        </Text>
                        <Text style={[s.verseKey, { color: colors.muted }]}>{b.surah}:{b.ayah}</Text>
                      </View>
                      <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.3} numberOfLines={1}
                        style={[s.bookmarkArabic, { color: colors.muted }]}>{b.arabic}</Text>
                    </View>
                    <PressScale onPress={() => toggleBookmark(b)} haptic="selection"
                      accessibilityLabel={`Remove bookmark, ${b.surahName} ${b.surah}:${b.ayah}`}
                      style={s.iconButton}>
                      <Icon name="trash" size={18} color={colors.danger} />
                    </PressScale>
                  </View>
                </Pressable>
              ))}
              {bookmarks.length > 3 && (
                <Row title={showAllBookmarks ? 'Show fewer bookmarks' : `Show all ${bookmarks.length} bookmarks`}
                  last onPress={toggleShowAllBookmarks}
                  right={bookmarksChevron} />
              )}
            </>
          )}
        </Group>

        <Group style={{ marginTop: space.lg }}>
          <Row icon="note.text" title="Notes & collections"
            subtitle="Highlights, collections and backup"
            onPress={navTo('/downloads?tab=library')} />
          <Row icon="checkmark.circle" title="Prayer tracker"
            subtitle="Log prayers and fasts, gently" onPress={navTo('/tracker')} />
          <Row icon="book.closed.fill" title="Hadith"
            subtitle="Collections and saved hadith" onPress={navTo('/hadith')} />
          <Row icon="sparkles" title="99 Names of Allah"
            subtitle="Asma ul-Husna" onPress={navTo('/names')} />
          <Row icon="calendar" title="Hijri calendar"
            subtitle="Months and prayer times" onPress={navTo('/calendar')} />
          <Row icon="circle.dotted" title="Tasbih counter"
            subtitle="Digital dhikr counter" onPress={navTo('/tasbih')} />
          <Row icon="text.bubble.fill" title="Ask ALQIRAA"
            subtitle="Answers from the Quran, hadith and duas, with sources"
            onPress={navTo('/ask')} />
          <Row icon="moon.stars.fill" title="Ramadan"
            subtitle="Suhoor, iftar, taraweeh and your Quran goal"
            onPress={navTo('/ramadan')} />
          <Row icon="star.fill" title="Kids"
            subtitle="Letters, short surahs and duas with stars"
            onPress={navTo('/kids')} />
          <Row icon="bell.badge.fill" title="My reminders"
            subtitle="Adhkar, Quran goal, or anything — by clock or prayer"
            onPress={navTo('/reminders')} />
          <Row icon="building.columns.fill" title="Mosques & Halal" last
            subtitle="Nearby masjids and halal food"
            onPress={navTo('/places')} />
        </Group>
        <GroupFootnote>
          Everything here is free and works without an account — bookmarks and notes stay on this device unless you sign in to sync.
        </GroupFootnote>
      </FadeIn>

      {/* ------------------------------------------------ Reading */}
      <FadeIn delay={80} onLayout={anchor('reading')} style={anchorStyle('reading')}>
        <SectionHeader grouped title="Reading" />
        <Group>
          <Picker icon="character.book.closed.fill" title="Translation"
            options={TRANSLATIONS} value={settings.translation}
            open={openPicker === 'translation'}
            onToggle={togglePickerFor('translation')}
            onSelect={selectTranslation} />
          <SwitchRow icon="text.book.closed" title="Show translation"
            value={settings.showTranslation} onChange={setShowTranslation} />
          <SwitchRow icon="character" title="Show transliteration"
            subtitle="Pronunciation under the Arabic"
            value={settings.showTransliteration} onChange={setShowTransliteration} />
          <View style={[s.chipRow, {
            borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
          }]}>
            <View style={s.chipTitleLine}>
              <IconTile icon="textformat.size" size={34} />
              <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]}>Arabic font size</Text>
            </View>
            <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
              style={[s.fontPreview, {
                color: colors.text, fontSize: settings.arabicSize,
                lineHeight: settings.arabicSize * ARABIC_LINE_HEIGHT,
              }]}>
              {BISMILLAH}
            </Text>
            <View style={s.wrap}>
              {[28, 32, 36, 40, 44].map(n => (
                <Chip key={n} label={String(n)} active={settings.arabicSize === n}
                  onPress={() => update({ arabicSize: n })} />
              ))}
            </View>
          </View>
          <View style={[s.chipRow, {
            borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
          }]}>
            <View style={s.chipTitleLine}>
              <IconTile icon="textformat" size={34} />
              <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]}>Translation font size</Text>
            </View>
            <Text maxFontSizeMultiplier={1.2}
              style={[s.translationPreview, {
                color: colors.muted, fontSize: settings.translationSize,
                lineHeight: settings.translationSize * 1.55,
              }]}>
              In the name of Allah, the Most Gracious, the Most Merciful.
            </Text>
            <View style={s.wrap}>
              {[14, 16, 18, 20].map(n => (
                <Chip key={n} label={String(n)} active={settings.translationSize === n}
                  onPress={() => update({ translationSize: n })} />
              ))}
            </View>
          </View>
          <View style={s.chipRow}>
            <View style={s.chipTitleLine}>
              <IconTile icon="target" size={34} />
              <View style={{ flex: 1 }}>
                <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]}>Daily goal</Text>
                <Text maxFontSizeMultiplier={1.6} style={[s.rowSub, { color: colors.muted }]}>Ayahs per day</Text>
              </View>
            </View>
            <View style={s.wrap}>
              {[5, 10, 20, 50].map(n => (
                <Chip key={n} label={String(n)} active={settings.dailyGoal === n}
                  onPress={() => update({ dailyGoal: n })} />
              ))}
            </View>
          </View>
        </Group>
        <GroupFootnote>
          Font sizes and your daily goal apply everywhere you read, and can be changed again at any time.
        </GroupFootnote>
      </FadeIn>

      {/* ------------------------------------------------ Audio */}
      <FadeIn delay={120} onLayout={anchor('audio')} style={anchorStyle('audio')}>
        <SectionHeader grouped title="Audio" />
        <Group>
          <Picker icon="waveform" title="Reciter" avatars
            options={reciterOptions} value={findReciter(settings.reciter)?.id ?? settings.reciter}
            open={openPicker === 'reciter'}
            onToggle={toggleReciterPicker}
            onPreview={togglePreview} previewingId={previewingReciter}
            onSelect={selectReciter} />
          {(() => { const sel = findReciter(settings.reciter); return sel?.styles ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingVertical: 10 }}>
              {sel.styles.map(st => (
                <Chip key={st.id} label={st.label} active={settings.reciter === st.id}
                  onPress={() => update({ reciter: st.id })} />
              ))}
            </View>) : null; })()}
          <Row icon="arrow.down.circle.fill" title="Downloads" last
            subtitle={`Offline Quran text and ${reciterLabel ?? 'recitation'} audio`}
            onPress={navTo('/downloads')} />
        </Group>
        <GroupFootnote>
          Downloaded recitation plays offline and never expires. Tap the play button beside a reciter to hear a preview.
        </GroupFootnote>
      </FadeIn>

      {/* ------------------------------------------------ Prayer */}
      <FadeIn delay={160} onLayout={anchor('prayer')} style={anchorStyle('prayer')}>
        <SectionHeader grouped title="Prayer" />
        <Group>
          <View style={[s.locationRow, {
            borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
          }]}>
            <IconTile icon="location.fill" />
            <View style={{ flex: 1 }}>
              <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]}>Use my location</Text>
              <Text maxFontSizeMultiplier={1.6} style={[s.rowSub, { color: locationSynced ? colors.primary : colors.muted }]}
                numberOfLines={2}>
                {locating
                  ? 'Finding where you are…'
                  : locationSynced
                    ? `Synced · ${settings.city}${settings.country ? `, ${settings.country}` : ''} — prayer times follow you`
                    : 'Prayer times and qibla for where you actually are'}
              </Text>
            </View>
            {locating
              ? <ActivityIndicator color={colors.primary} />
              : (
                <Switch value={settings.useLocation} onValueChange={onToggleLocation}
                  trackColor={switchTrack}
                  ios_backgroundColor={colors.surface2}
                  accessibilityLabel="Use my location" />
              )}
          </View>
          {locationSynced && (
            <Pressable onPress={syncLocation} accessibilityRole="button"
              accessibilityLabel="Refresh my location"
              style={({ pressed }) => [s.refreshRow, pressed && { backgroundColor: colors.pressed },
                { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator }]}>
              <Icon name="arrow.clockwise" size={15} color={colors.primary} weight="semibold" />
              <Text maxFontSizeMultiplier={1.6} style={[s.refreshText, { color: colors.primary }]}>Refresh location</Text>
            </Pressable>
          )}
          <View style={[s.inputRow, {
            borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
          }]}>
            <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, s.inputLabel, { color: colors.text }]}>City</Text>
            <TextInput value={city} onChangeText={t => { placeDirtyRef.current = true; setCity(t); }} placeholder="City"
              placeholderTextColor={colors.muted} accessibilityLabel="City"
              autoCapitalize="words" autoCorrect={false} returnKeyType="next"
              autoComplete="address-line2" textContentType="addressCity"
              onSubmitEditing={() => countryRef.current?.focus()}
              style={[s.input, { color: colors.text }]} />
          </View>
          <View style={s.inputRow}>
            <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, s.inputLabel, { color: colors.text }]}>Country</Text>
            <TextInput ref={countryRef} value={country} onChangeText={t => { placeDirtyRef.current = true; setCountry(t); }} placeholder="Country"
              placeholderTextColor={colors.muted} accessibilityLabel="Country"
              autoCapitalize="words" autoCorrect={false} returnKeyType="done"
              autoComplete="country" textContentType="countryName"
              onSubmitEditing={saveManualLocation}
              style={[s.input, { color: colors.text }]} />
          </View>
        </Group>
        <GroupFootnote>
          {settings.useLocation
            ? 'Saving a manual city turns location sync off. Prayer, qibla, nearby places, Ramadan and reminders all follow the saved place in its local time.'
            : placeKnown
              ? `Synced to ${settings.city}${settings.country ? `, ${settings.country}` : ''} — prayer, qibla, nearby places, Ramadan and reminders follow this place. Times are calculated on your phone.`
              : 'Enter any city worldwide and everything syncs to it — prayer times in its local time, qibla, nearby masjids and halal places, Ramadan and reminders.'}
        </GroupFootnote>
        <View style={{ marginHorizontal: space.gutter, marginTop: space.md }}>
          <PrimaryButton
            label={savingPlace ? 'Finding city…' : locationDirty ? 'Save location' : 'Location saved'}
            icon={locationDirty ? 'mappin.and.ellipse' : 'checkmark'}
            disabled={!locationDirty || savingPlace} onPress={saveManualLocation} />
        </View>

        <Group style={{ marginTop: space.lg }}>
          <Picker icon="moon.stars.fill" title="Calculation method"
            options={METHODS} value={settings.method}
            open={openPicker === 'method'}
            onToggle={togglePickerFor('method')}
            onSelect={selectMethod} />
          <SwitchRow icon="globe" title="Auto method for my region"
            subtitle={settings.methodAuto
              ? 'On — follows the convention where you are'
              : 'Off — your chosen method stays everywhere'}
            value={settings.methodAuto} onChange={setMethodAuto} />
          <Row icon="bell.badge.fill" title="My reminders"
            subtitle="Your own reminders — by clock or by prayer"
            onPress={navTo('/reminders')} />
          <Row icon="app.badge" title="Widgets & watch"
            subtitle="Next prayer on your Home and Lock Screen"
            onPress={navTo('/widgets')} />
          <Row icon="speaker.wave.2.fill" title="Adhan"
            subtitle="Voice, Fajr voice, volume and each prayer"
            value={settings.adhanEnabled ? 'On' : 'Off'}
            onPress={navTo('/adhan')} />
          <Row icon="bell.fill" title="Notifications & prayer settings" last
            subtitle="Alerts, Asr madhab, time format and adjustments"
            value={settings.notifications ? 'On' : 'Off'}
            onPress={navTo('/prayer')} />
        </Group>
        <GroupFootnote>
          The calculation method sets Fajr and Isha angles for your region. Auto picks the convention most masjids where you are publish; choosing one yourself turns auto off. Changes reschedule alerts and reminders straight away.
        </GroupFootnote>
      </FadeIn>

      {/* ------------------------------------------------ Appearance */}
      <FadeIn delay={200} onLayout={anchor('appearance')} style={anchorStyle('appearance')}>
        <SectionHeader grouped title={t(settings.uiLanguage,'appearance')} />
        <Group>
          <Picker icon="globe" title={t(settings.uiLanguage,'language')} last
            options={languageOptions}
            value={settings.uiLanguage}
            open={openPicker === 'language'}
            onToggle={togglePickerFor('language')}
            onSelect={selectLanguage} />
        </Group>
        <View style={s.themePreviews}>
          {([
            { key: 'system' as const, label: 'System', bg: '#ECE6D9', surface: '#FFFFFF', line: '#CFC6B2', text: '#1C1A17' },
            { key: 'light' as const, label: 'Light', bg: '#F8F6F1', surface: '#FFFFFF', line: '#DCD3BE', text: '#1C1A17' },
            { key: 'dark' as const, label: 'Dark', bg: '#0A100D', surface: '#131A16', line: '#2C3A31', text: '#F3F0E8' },
          ]).map(t => {
            const active = (pendingTheme ?? settings.themePreference) === t.key;
            return (
              <PressScale key={t.key} haptic="selection"
                onPress={() => chooseTheme(t.key)}
                accessibilityLabel={`${t.label} appearance`} selected={active}
                style={[s.themePreview, {
                  backgroundColor: t.bg,
                  borderColor: active ? colors.primary : colors.border,
                  borderWidth: 2,
                }]}>
                <View style={[s.themeHero, { backgroundColor: '#0A5C3F' }]} />
                <View style={[s.themeCard, { backgroundColor: t.surface }]}>
                  <View style={[s.themeLine, { backgroundColor: t.line, width: '72%' }]} />
                  <View style={[s.themeLine, { backgroundColor: t.line, width: '48%' }]} />
                </View>
                <View style={s.themeLabelRow}>
                  <Icon name={t.key === 'light' ? 'sun.max.fill' : t.key === 'dark' ? 'moon.fill' : 'circle.lefthalf.filled'} size={15}
                    color={active ? colors.primary : t.text} weight="medium" />
                  <Text maxFontSizeMultiplier={1.15} numberOfLines={1}
                    style={[s.themeLabel, { color: t.text }]}>{t.label}</Text>
                  <View style={s.themeCheck}>
                    {active && <Icon name="checkmark.circle.fill" size={18} color={colors.primary} />}
                  </View>
                </View>
              </PressScale>
            );
          })}
        </View>
        <GroupFootnote>
          {(pendingTheme ?? settings.themePreference) === 'system'
            ? 'System follows your phone’s light and dark setting.'
            : `Always ${pendingTheme ?? settings.themePreference}, whatever your phone is set to.`}
        </GroupFootnote>
      </FadeIn>

      {/* ------------------------------------------------ About & legal */}
      <FadeIn delay={240}>
        <SectionHeader grouped title="About & legal" />
        <View style={{ paddingHorizontal: space.gutter }}>
          <View style={s.aboutHead}>
            <Image source={require('../../assets/logo.png')} style={s.aboutLogo}
              accessibilityLabel="ALQIRAA logo" resizeMode="cover" />
            <View style={{ flex: 1 }}>
              <Text maxFontSizeMultiplier={1.5} style={[s.aboutTitle, { color: colors.text }]}>
                Read, reflect, remember.
              </Text>
            </View>
          </View>
          <Text maxFontSizeMultiplier={1.6} style={[s.aboutMission, { color: colors.muted }]}>
            Free forever: no ads, no paywall, no subscriptions, no tracking — everything
            other apps charge for, given freely. Provided by Zakaria for the Muslim community,
            in the spirit of sadaqah jariyah.
          </Text>
        </View>

        <Group style={{ marginTop: space.lg }}>
          <Row icon="square.and.arrow.up" title="Share ALQIRAA"
            subtitle="Sadaqah jariyah — pass the khayr on" onPress={shareApp} />
          <Row icon="star.fill" title="Rate ALQIRAA"
            subtitle="A kind rating helps others find it" onPress={rateApp} />
          <Row icon="envelope.fill" title="Send feedback"
            subtitle="Bugs, ideas, corrections — we read it all" onPress={openFeedback} />
          <Row icon="sparkles" title="What’s new" last
            subtitle="Latest features and improvements" onPress={navTo('/whats-new')} />
        </Group>

        <Group style={{ marginTop: space.lg }}>
          <Row icon="lock.shield.fill" title="Privacy policy"
            onPress={navTo('/legal?page=privacy')} />
          <Row icon="doc.text.fill" title="Terms of use"
            onPress={navTo('/legal?page=terms')} />
          <Row icon="info.circle.fill" title="Credits & licences"
            onPress={navTo('/legal?page=credits')} />
          <Row icon="app.badge" title="Version" last
            value={Constants.expoConfig?.version ?? '1.0.0'} />
        </Group>

        <Group style={{ marginTop: space.xxl }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Clear all data"
            accessibilityState={{ disabled: clearing }}
            disabled={clearing}
            onPress={() => Alert.alert('Clear all data?',
              auth.user
                ? 'Bookmarks, settings, saved content and reading history will be removed from this device, and you will be signed out. Your account data stays with your account — use Delete account in your profile to remove that.'
                : 'Bookmarks, settings, saved content and reading history will be removed from this device.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Clear', style: 'destructive', onPress: () => { void clearAllData(); } },
              ])}
            style={({ pressed }) => [s.clearRow, pressed && { backgroundColor: colors.pressed }]}>
            <Text maxFontSizeMultiplier={1.6} style={{ color: colors.danger, fontSize: 16, fontWeight: '600' }}>
              {clearing ? 'Clearing…' : 'Clear all data'}
            </Text>
          </Pressable>
        </Group>
        <GroupFootnote>
          Removes bookmarks, settings and reading history from this device.
        </GroupFootnote>
      </FadeIn>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 13, minHeight: 72 },
  profileAvatar: {
    width: 44, height: 44, borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.08)',
  },
  profileTitle: { ...typeScale.headline, fontWeight: '700' },
  profileInitialsAvatar: { alignItems: 'center', justifyContent: 'center' },
  profileInitials: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', letterSpacing: 0.3 },
  rowTitle: { fontSize: 16, letterSpacing: -0.2 },
  rowSub: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  optionRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingLeft: 66, paddingRight: 16, paddingVertical: 11, minHeight: 48,
  },
  optionTitle: { fontSize: 16, letterSpacing: -0.2 },
  optionArabic: { fontSize: 13, marginTop: 1 },
  previewBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  bookmarkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 62 },
  bookmarkTitle: { fontSize: 16, fontWeight: '600', letterSpacing: -0.1 },
  bookmarkTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  verseKey: { ...typeScale.caption, fontWeight: '700', fontVariant: ['tabular-nums'] },
  // 32/17 = 1.88x line-height: Scheherazade marks clip below 1.8x.
  bookmarkArabic: { fontFamily: ARABIC_FONT, fontSize: 17, lineHeight: 34, writingDirection: 'rtl', textAlign: 'left' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13, minHeight: 66 },
  refreshRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 66, paddingRight: 16, minHeight: 48 },
  refreshText: { fontSize: 15, fontWeight: '600' },
  coords: { flex: 1, textAlign: 'right', fontSize: 12, fontVariant: ['tabular-nums'] },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 54 },
  inputLabel: { minWidth: 72 },
  input: { flex: 1, fontSize: 16, textAlign: 'right', paddingVertical: 14, minHeight: 52 },
  themePreviews: { flexDirection: 'row', gap: 12, marginHorizontal: space.gutter, marginTop: space.lg },
  themePreview: { flex: 1, borderRadius: radius.lg, padding: 10, gap: 9, overflow: 'hidden' },
  themeHero: { height: 34, borderRadius: 10 },
  themeCard: { borderRadius: 10, padding: 10, gap: 7 },
  themeLine: { height: 7, borderRadius: 4 },
  themeLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 24 },
  themeLabel: { fontSize: 14, fontWeight: '700', flex: 1, flexShrink: 1 },
  // Fixed slot, always reserved: the checkmark can never push the
  // label or spill outside the card, selected or not.
  themeCheck: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  chipRow: { paddingHorizontal: 16, paddingVertical: 15 },
  chipTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fontPreview: { fontFamily: ARABIC_FONT, textAlign: 'center', writingDirection: 'rtl', marginTop: 8 },
  translationPreview: { marginTop: 10, marginLeft: 46 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 13, marginLeft: 46 },
  aboutHead: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  aboutLogo: {
    width: 72, height: 72, borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.35)',
  },
  aboutTitle: { ...typeScale.title, marginTop: 7 },
  aboutMission: { ...typeScale.subhead, lineHeight: 23, marginTop: 14 },
  clearRow: { alignItems: 'center', justifyContent: 'center', minHeight: 54 },
});

// v52: real Android freeze for blurred tabs (see src/FreezeTab.tsx).
export default androidFrozen(More);
