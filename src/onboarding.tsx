import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Image, KeyboardAvoidingView, Modal, Platform,
  Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import AsyncStorage from './storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import {
  activateLockScreen, claimAudio, deactivateLockScreen, ensurePlaybackAudioMode,
  forgetAudioClaims, killPlayer, nextAudioOwner, RECITATION_PLAYER_OPTIONS,
  tunePlayer,
} from './playback';
import { audioUrl } from './api';
import { withTimeout } from './net';
import { markWhatsNewSeen, openAppSettings } from './firstrun';
import { useAuth } from './auth';
import { findReciter, RECITERS, TRANSLATIONS, useStore } from './store';
import {
  arabicText, FadeIn, Group, haptic, Icon,
  PressScale, PrimaryButton, ReciterAvatar,
} from './ui';
import { ARABIC_FONT, BISMILLAH, radius, space, type as typeScale } from './theme';

/**
 * First-download experience: an 8-step pager (swipe or buttons) that
 * personalises the app and primes each permission before the system
 * prompt ever appears. Every step can be skipped, denied permissions
 * always land on a manual alternative + Settings guidance, and
 * sign-in is explicitly optional. Shown once, gated by the
 * 'alqiraa:onboarded' flag; finishing saves settings exactly as the
 * original single-screen onboarding did.
 */

const STEPS = [
  'welcome', 'name', 'translation', 'reciter',
  'location', 'notifications', 'account', 'summary',
] as const;
type Step = (typeof STEPS)[number];

type PermissionState = 'idle' | 'busy' | 'granted' | 'denied' | 'error' | 'skipped';

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

function PageHeading({ title, sub }: { title: string; sub: string }) {
  const { colors } = useStore();
  return (
    <View style={{ paddingHorizontal: space.xl }}>
      <Text style={[s.pageTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[s.pageSub, { color: colors.muted }]}>{sub}</Text>
    </View>
  );
}

function BenefitRow({ icon, title, body, last }: {
  icon: string; title: string; body: string; last?: boolean;
}) {
  const { colors } = useStore();
  return (
    <View style={[s.benefitRow, !last && {
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
    }]}>
      <Icon name={icon} size={20} color={colors.primary} weight="regular" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.rowTitle, { color: colors.text }]}>{title}</Text>
        <Text style={[s.rowSub, { color: colors.muted }]}>{body}</Text>
      </View>
    </View>
  );
}

function CheckRow({ title, subtitle, selected, onPress, last, right, left }: {
  title: string; subtitle?: string; selected: boolean;
  onPress: () => void; last?: boolean; right?: React.ReactNode; left?: React.ReactNode;
}) {
  const { colors } = useStore();
  return (
    <Pressable onPress={() => { haptic('selection'); onPress(); }}
      accessibilityRole="button" accessibilityLabel={title}
      accessibilityState={{ selected }}
      style={({ pressed }) => pressed && { backgroundColor: colors.pressed }}>
      <View style={[s.checkRow, !last && {
        borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
      }]}>
        {left}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.rowTitle, { color: colors.text }]} numberOfLines={1}>{title}</Text>
          {!!subtitle && <Text style={[s.rowSub, { color: colors.muted }]}>{subtitle}</Text>}
        </View>
        {right}
        <Icon name={selected ? 'checkmark.circle.fill' : 'circle'} size={21}
          color={selected ? colors.primary : colors.border} weight="medium" />
      </View>
    </Pressable>
  );
}

function SecondaryButton({ label, onPress, icon }: {
  label: string; onPress: () => void; icon?: string;
}) {
  const { colors } = useStore();
  return (
    <PressScale onPress={onPress} haptic="selection" accessibilityLabel={label}
      style={[s.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      {!!icon && <Icon name={icon} size={16} color={colors.primary} weight="semibold" />}
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
        style={{ color: colors.text, fontSize: 16, fontWeight: '600', letterSpacing: 0.1, flexShrink: 1, textAlign: 'center' }}>
        {label}
      </Text>
    </PressScale>
  );
}

function GuidanceNote({ icon, text, actionLabel, onAction }: {
  icon: string; text: string; actionLabel?: string; onAction?: () => void;
}) {
  const { colors } = useStore();
  return (
    <View style={[s.guidance, { backgroundColor: colors.primarySoft }]}>
      <Icon name={icon} size={17} color={colors.primary} weight="medium" />
      <View style={{ flex: 1 }}>
        <Text style={[s.guidanceText, { color: colors.text }]}>{text}</Text>
        {!!actionLabel && !!onAction && (
          <Pressable onPress={() => { haptic('selection'); onAction(); }}
            accessibilityRole="button" accessibilityLabel={actionLabel} hitSlop={6}
            style={({ pressed }) => [s.guidanceAction, pressed && { opacity: 0.5 }]}>
            <Text style={{ color: colors.primary, fontSize: 15, fontWeight: '600' }}>
              {actionLabel}
            </Text>
            <Icon name="arrow.up.right" size={12} color={colors.primary} weight="semibold" />
          </Pressable>
        )}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Onboarding                                                          */
/* ------------------------------------------------------------------ */

export function Onboarding({ enabled = true }: { enabled?: boolean }) {
  const { colors, settings, update } = useStore();
  const auth = useAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width } = useWindowDimensions();

  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [city, setCity] = useState(settings.city);
  const [country, setCountry] = useState(settings.country);
  const [locationState, setLocationState] = useState<PermissionState>('idle');
  const [showManualCity, setShowManualCity] = useState(false);
  const [notifState, setNotifState] = useState<PermissionState>('idle');
  const [playingReciter, setPlayingReciter] = useState<string | null>(null);

  const pagerRef = useRef<React.ElementRef<typeof Animated.ScrollView>>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const grantedPlace = useRef<{ city: string; country: string } | null>(null);
  const finishedRef = useRef(false);
  const nameTouched = useRef(false);
  const placeTouched = useRef(false);
  const locationInteracted = useRef(false);
  const notifInteracted = useRef(false);
  const playerRef = useRef<AudioPlayer | null>(null);
  const countryRef = useRef<React.ElementRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!enabled || finishedRef.current) return;
    AsyncStorage.getItem('alqiraa:onboarded')
      .then(v => { if (!v && !finishedRef.current) setVisible(true); })
      .catch(() => {});
  }, [enabled]);

  // Adopt stored values once they hydrate (the initial state above is
  // pre-hydration defaults). Without this, finishing onboarding
  // overwrote an existing city/name with Dublin/blank, and the name
  // written straight to storage never reached auth state, so the
  // profile stayed nameless until the next launch.
  useEffect(() => {
    if (!nameTouched.current && auth.profileName) setName(auth.profileName);
  }, [auth.profileName]);
  useEffect(() => {
    if (placeTouched.current) return;
    setCity(settings.city);
    setCountry(settings.country);
  }, [settings.city, settings.country]);
  useEffect(() => {
    if (!locationInteracted.current && settings.useLocation
      && settings.latitude !== null && settings.longitude !== null) {
      grantedPlace.current = { city: settings.city, country: settings.country };
      setLocationState(prev => (prev === 'idle' ? 'granted' : prev));
    }
    if (!notifInteracted.current && settings.notifications) {
      setNotifState(prev => (prev === 'idle' ? 'granted' : prev));
    }
  }, [settings.useLocation, settings.latitude, settings.longitude,
    settings.city, settings.country, settings.notifications]);

  const previewOwnerRef = useRef(nextAudioOwner('preview-onboarding'));
  const stopPreview = useCallback(() => {
    deactivateLockScreen(playerRef.current);
    killPlayer(playerRef.current);
    playerRef.current = null;
    forgetAudioClaims({ owner: previewOwnerRef.current });
    setPlayingReciter(null);
  }, []);
  useEffect(() => stopPreview, [stopPreview]);

  const goTo = useCallback((index: number) => {
    const next = Math.min(STEPS.length - 1, Math.max(0, index));
    if (STEPS[next] !== 'reciter') stopPreview();
    setStep(next);
    pagerRef.current?.scrollTo({ x: next * width, animated: true });
  }, [width, stopPreview]);

  const advance = useCallback(() => goTo(step + 1), [goTo, step]);

  /* ------------------------------ reciter preview ------------------------------ */

  const togglePreview = (reciterId: string) => {
    if (playingReciter === reciterId) { stopPreview(); return; }
    stopPreview();
    try {
      // Al-Fatiha, ayah 1 — a few seconds is enough to recognise a voice.
      ensurePlaybackAudioMode(true).catch(() => {});
      const player = tunePlayer(createAudioPlayer(
        { uri: audioUrl(reciterId, 1) }, RECITATION_PLAYER_OPTIONS));
      playerRef.current = player;
      setPlayingReciter(reciterId);
      player.addListener('playbackStatusUpdate', (status: { didJustFinish?: boolean; error?: string | null }) => {
        if (status.didJustFinish || status.error) stopPreview();
      });
      // Offline preview must not spin forever: give the stream 12s
      // to load, and stop a stalled stream after 30s either way
      // (Al-Fatiha ayah 1 is a few seconds long).
      setTimeout(() => {
        if (playerRef.current === player && !player.isLoaded) stopPreview();
      }, 12000);
      setTimeout(() => {
        if (playerRef.current === player) stopPreview();
      }, 30000);
      claimAudio(() => {
        deactivateLockScreen(player); killPlayer(player);
        if (playerRef.current === player) stopPreview();
      }, { owner: previewOwnerRef.current, player });
      player.play();
      activateLockScreen(player, {
        title: 'Al-Fatiha · Ayah 1',
        artist: findReciter(reciterId)?.label ?? 'ALQIRAA',
        albumTitle: 'ALQIRAA',
        artworkUrl: findReciter(reciterId)?.photo,
      });
    } catch {
      setPlayingReciter(null);
    }
  };

  /* ------------------------------ location ------------------------------ */

  const showManual = () => {
    locationInteracted.current = true;
    // Don't present the Dublin placeholder as if it were their city.
    if (!placeTouched.current && city === 'Dublin' && country === 'Ireland'
      && locationState !== 'granted') {
      placeTouched.current = true; // hydration must not refill Dublin
      setCity(''); setCountry('');
    }
    setShowManualCity(true);
  };

  const useMyLocation = async () => {
    if (locationState === 'busy') return;
    locationInteracted.current = true;
    setLocationState('busy');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setLocationState('denied');
        showManual();
        return;
      }
      const position = await withTimeout(Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }), 10000);
      const { latitude, longitude } = position.coords;
      let placeCity = '';
      let placeCountry = '';
      try {
        const [place] = await withTimeout(Location.reverseGeocodeAsync({ latitude, longitude }), 6000);
        placeCity = place?.city ?? place?.subregion ?? place?.region ?? '';
        placeCountry = place?.country ?? '';
      } catch { /* coordinates alone are enough for prayer times */ }
      // No reverse-geocode result: show no city rather than claiming
      // the placeholder default is where they are. Coordinates alone
      // drive prayer times; finish() keeps a fallback city label.
      setCity(placeCity);
      setCountry(placeCountry);
      placeTouched.current = true;
      grantedPlace.current = { city: placeCity, country: placeCountry };
      update({
        latitude, longitude, useLocation: true,
        ...(placeCity ? { city: placeCity } : {}),
        ...(placeCountry ? { country: placeCountry } : {}),
      });
      setLocationState('granted');
      setShowManualCity(false);
      haptic('success');
    } catch {
      setLocationState('error');
      showManual();
    }
  };

  /* ------------------------------ notifications ------------------------------ */

  const enableNotifications = async () => {
    if (notifState === 'busy') return;
    notifInteracted.current = true;
    setNotifState('busy');
    try {
      const permission = await Notifications.requestPermissionsAsync();
      if (!permission.granted) {
        setNotifState('denied');
        return;
      }
      update({ notifications: true });
      setNotifState('granted');
      haptic('success');
      // Schedule the first week now (fire-and-forget: it fetches 7 days
      // of timings; the Prayer tab re-schedules on toggle/refresh).
      // Dynamic import keeps the route module out of onboarding's
      // static graph — no circular-import risk with app/(tabs)/prayer.tsx.
      import('../app/(tabs)/prayer')
        .then(m => m.schedulePrayerNotifications(
          city.trim() || settings.city,
          country.trim() || settings.country,
          settings.method,
        ))
        .catch(() => {});
    } catch {
      setNotifState('error');
    }
  };

  /* ------------------------------ finish ------------------------------ */

  const finish = (thenAuth = false) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    stopPreview();
    const granted = grantedPlace.current;
    const finalCity = city.trim() || granted?.city || settings.city || 'Dublin';
    const finalCountry = country.trim() || granted?.country || settings.country || 'Ireland';
    // If the place was edited by hand after granting location, the
    // manual entry wins and prayer times follow the city instead.
    const manualOverride = !!granted && (!!granted.city || !!granted.country)
      && (finalCity !== granted.city || finalCountry !== granted.country);
    // Untouched steps preserve what was already set up (re-running
    // onboarding must not switch off location/notifications that
    // were already working).
    const keepExistingLocation = !locationInteracted.current
      && settings.useLocation && settings.latitude !== null;
    update({
      city: finalCity,
      country: finalCountry,
      notifications: notifInteracted.current
        ? notifState === 'granted'
        : settings.notifications || notifState === 'granted',
      ...(keepExistingLocation
        ? { useLocation: true }
        : manualOverride || !granted
          ? { useLocation: false, latitude: null, longitude: null }
          : { useLocation: true }),
    });
    // Through auth state, not straight to storage, so the profile
    // and home greeting see the name immediately.
    if (nameTouched.current || name.trim()) auth.setProfileName(name);
    AsyncStorage.setItem('alqiraa:onboarded', '1').catch(() => {});
    // A new install has nothing "new" to announce: onboarding was the
    // introduction, so don't follow it with a What's New screen.
    markWhatsNewSeen().catch(() => {});
    haptic('success');
    setVisible(false);
    if (thenAuth && !auth.user) {
      // Let the modal dismiss before pushing, or iOS drops the push.
      setTimeout(() => {
        try { router.push('/auth' as never); } catch { /* auth route not ready */ }
      }, 400);
    }
  };

  /* ------------------------------ footer ------------------------------ */

  const current: Step = STEPS[step];
  const translationLabel = TRANSLATIONS.find(t => t.id === settings.translation)?.label ?? settings.translation;
  const reciterLabel = findReciter(settings.reciter)?.label ?? settings.reciter;

  const footer: { primary: string; icon?: string; onPrimary: () => void; disabled?: boolean;
    secondary?: string; onSecondary?: () => void } = (() => {
    switch (current) {
      case 'welcome':
        return { primary: 'Get Started', icon: 'arrow.right', onPrimary: advance,
          secondary: 'Skip Setup', onSecondary: () => goTo(STEPS.length - 1) };
      case 'name':
        return { primary: 'Continue', onPrimary: () => { auth.setProfileName(name); advance(); } };
      case 'translation':
      case 'reciter':
        return { primary: 'Continue', onPrimary: advance };
      case 'location':
        if (locationState === 'granted') return { primary: 'Continue', onPrimary: advance };
        if (showManualCity) return { primary: 'Continue', onPrimary: advance,
          secondary: 'Use My Location Instead', onSecondary: useMyLocation };
        return { primary: locationState === 'busy' ? 'Locating…' : 'Allow Location',
          icon: 'location.fill', onPrimary: useMyLocation, disabled: locationState === 'busy',
          secondary: 'Enter My City Manually',
          onSecondary: showManual };
      case 'notifications':
        if (notifState === 'granted' || notifState === 'denied' || notifState === 'error') {
          return { primary: 'Continue', onPrimary: advance };
        }
        return { primary: notifState === 'busy' ? 'Enabling…' : 'Allow Notifications',
          icon: 'bell.fill', onPrimary: enableNotifications, disabled: notifState === 'busy',
          secondary: 'Not Now',
          onSecondary: () => { notifInteracted.current = true; setNotifState('skipped'); advance(); } };
      case 'account':
        // Already signed in (first-launch auth): don't send them
        // back into the sign-in flow they just completed.
        if (auth.user) return { primary: 'Continue', onPrimary: advance };
        return { primary: 'Sign In or Create Account', icon: 'person.crop.circle',
          onPrimary: () => finish(true),
          secondary: 'Skip for Now', onSecondary: advance };
      case 'summary':
        return { primary: 'Begin Reading', icon: 'book.fill', onPrimary: () => finish() };
    }
  })();

  /* ------------------------------ pages ------------------------------ */

  const page = (index: number, content: React.ReactNode) => (
    <Animated.View key={STEPS[index]} style={{
      width,
      opacity: scrollX.interpolate({
        inputRange: [(index - 1) * width, index * width, (index + 1) * width],
        outputRange: [0.3, 1, 0.3], extrapolate: 'clamp',
      }),
      transform: [{
        scale: scrollX.interpolate({
          inputRange: [(index - 1) * width, index * width, (index + 1) * width],
          outputRange: [0.985, 1, 0.985], extrapolate: 'clamp',
        }),
      }],
    }}>
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: space.lg, paddingBottom: space.xxl }}>
        {content}
      </ScrollView>
    </Animated.View>
  );

  const welcomePage = (
    <>
      <View style={{ paddingHorizontal: space.xl, alignItems: 'center' }}>
        <Text style={[arabicText(26), s.bismillah, { color: colors.gold }]}>{BISMILLAH}</Text>
        <Image source={require('../assets/logo.png')} style={s.logo} resizeMode="contain" accessibilityLabel="ALQIRAA logo" />
        <Text style={[s.heroTitle, { color: colors.text }]}>Welcome to ALQIRAA</Text>
        <Text style={[s.heroMission, { color: colors.muted }]}>
          The complete Quran, hadith, prayer times, adhkar and more — provided by Zakaria
          for the Muslim community, in the spirit of sadaqah jariyah.
        </Text>
        <Text style={[s.badgeLine, { color: colors.primary }]}>
          Free forever · No ads · No paywall
        </Text>
      </View>
      <Group style={{ marginTop: space.xxl }}>
        <BenefitRow icon="book" title="Quran, hadith and adhkar"
          body="Everything the other apps offer — reading, listening, memorisation, daily remembrances." />
        <BenefitRow icon="clock" title="Prayer times and qibla"
          body="Accurate times for where you are, with gentle reminders if you want them." />
        <BenefitRow icon="lock.shield" title="Private by design" last
          body="No account required and no tracking. Your data stays on your device." />
      </Group>
      <Text style={[s.note, { color: colors.muted }]}>
        A minute of setup, and ALQIRAA is yours. Everything can be changed later in More.
      </Text>
    </>
  );

  const namePage = (
    <>
      <PageHeading title="What should we call you?"
        sub="ALQIRAA will greet you by name on the home screen. This stays on your device — skip it if you prefer." />
      <Group style={{ marginTop: space.xxl }}>
        <View style={s.inputRow}>
          <Icon name="person.fill" size={16} color={colors.primary} weight="medium" />
          <TextInput value={name} onChangeText={t => { nameTouched.current = true; setName(t); }} placeholder="Your name"
            placeholderTextColor={colors.muted} accessibilityLabel="Your name"
            autoCapitalize="words" autoCorrect={false} returnKeyType="next"
            autoComplete="name" textContentType="name"
            onSubmitEditing={advance} maxLength={40}
            style={[s.input, { color: colors.text }]} />
          {!!name && (
            <Pressable onPress={() => { haptic('selection'); nameTouched.current = true; setName(''); }} hitSlop={8}
              accessibilityRole="button" accessibilityLabel="Clear name"
              style={({ pressed }) => pressed && { opacity: 0.5 }}>
              <Icon name="xmark.circle.fill" size={17} color={colors.muted} />
            </Pressable>
          )}
        </View>
      </Group>
      <View style={[s.greetingCard, { backgroundColor: colors.primarySoft }]}>
        <Text style={[s.greetingArabic, { color: colors.primary }]}>السلام عليكم</Text>
        <Text style={[s.greetingText, { color: colors.text }]}>
          {name.trim() ? `Assalamu alaikum, ${name.trim()}` : 'Assalamu alaikum'}
        </Text>
        <Text style={[s.rowSub, { color: colors.muted }]}>That is how your home screen will greet you.</Text>
      </View>
    </>
  );

  const translationPage = (
    <>
      <PageHeading title="Choose your translation"
        sub="The Arabic is always the Uthmani text. Pick the English translation you will read alongside it." />
      <Group style={{ marginTop: space.xxl }}>
        {TRANSLATIONS.map((t, i) => (
          <CheckRow key={t.id} title={t.label} selected={settings.translation === t.id}
            last={i === TRANSLATIONS.length - 1}
            onPress={() => update({ translation: t.id })} />
        ))}
      </Group>
      <Text style={[s.note, { color: colors.muted }]}>
        You can switch translation anytime in More, and show or hide it while reading.
      </Text>
    </>
  );

  const reciterPage = (
    <>
      <PageHeading title="Choose your reciter"
        sub="Tap play to hear the opening of Al-Fatiha in each voice, then choose the one you will listen with." />
      <Group style={{ marginTop: space.xxl }}>
        {RECITERS.map((r, i) => (
          <CheckRow key={r.id} title={r.label} selected={settings.reciter === r.id}
            last={i === RECITERS.length - 1}
            onPress={() => update({ reciter: r.id })}
            right={(
              <Pressable
                onPress={() => { haptic('light'); togglePreview(r.id); }}
                accessibilityRole="button"
                accessibilityLabel={playingReciter === r.id
                  ? `Stop preview of ${r.label}` : `Preview ${r.label}`}
                hitSlop={4}
                style={({ pressed }) => [s.previewBtn,
                  { backgroundColor: colors.primarySoft }, pressed && { opacity: 0.6 }]}>
                <Icon name={playingReciter === r.id ? 'stop.fill' : 'play.fill'}
                  size={14} color={colors.primary} weight="semibold" />
              </Pressable>
            )} />
        ))}
      </Group>
      <Text style={[s.note, { color: colors.muted }]}>
        Recitation streams per ayah, with repeat for memorisation. Change reciter anytime in More.
      </Text>
    </>
  );

  const locationPage = (
    <>
      <PageHeading title="Prayer times for where you are"
        sub="ALQIRAA can use your location once to set accurate prayer times and the qibla direction." />
      <Group style={{ marginTop: space.xxl }}>
        <BenefitRow icon="clock" title="Accurate prayer times"
          body="Calculated for your exact position, and they follow you when you travel." />
        <BenefitRow icon="location.north.fill" title="True qibla direction"
          body="The compass bearing is worked out from where you actually are." />
        <BenefitRow icon="lock.shield" title="Never tracked or shared" last
          body="Your location is used only for prayer times and qibla — never for tracking or advertising." />
      </Group>

      {locationState === 'granted' && (
        <View style={{ marginHorizontal: space.xl, marginTop: space.lg }}>
          <GuidanceNote icon="checkmark.circle.fill"
            text={`Location on${city ? ` — prayer times set for ${city}${country ? `, ${country}` : ''}` : ''}. You can change this anytime in the Prayer tab.`} />
        </View>
      )}
      {locationState === 'denied' && (
        <View style={{ marginHorizontal: space.xl, marginTop: space.lg }}>
          <GuidanceNote icon="location.slash.fill"
            text="No problem — enter your city below and prayer times will use that instead. You can allow location later if you change your mind."
            actionLabel="Open Settings" onAction={openAppSettings} />
        </View>
      )}
      {locationState === 'error' && (
        <View style={{ marginHorizontal: space.xl, marginTop: space.lg }}>
          <GuidanceNote icon="exclamationmark.circle.fill"
            text="We could not read your location just now. Enter your city below instead — everything still works." />
        </View>
      )}

      {showManualCity && (
        <>
          <Group style={{ marginTop: space.lg }}>
            <View style={[s.inputRow, {
              borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
            }]}>
              <Text style={[s.rowTitle, { color: colors.text }]}>City</Text>
              <TextInput value={city} onChangeText={t => { placeTouched.current = true; locationInteracted.current = true; setCity(t); }} placeholder="City"
                placeholderTextColor={colors.muted} accessibilityLabel="City"
                autoCapitalize="words" autoCorrect={false} returnKeyType="next"
                autoComplete="address-line2" textContentType="addressCity"
                onSubmitEditing={() => countryRef.current?.focus()}
                style={[s.inputRight, { color: colors.text }]} />
            </View>
            <View style={s.inputRow}>
              <Text style={[s.rowTitle, { color: colors.text }]}>Country</Text>
              <TextInput ref={countryRef} value={country} onChangeText={t => { placeTouched.current = true; locationInteracted.current = true; setCountry(t); }} placeholder="Country"
                placeholderTextColor={colors.muted} accessibilityLabel="Country"
                autoCapitalize="words" autoCorrect={false} returnKeyType="done"
                autoComplete="country" textContentType="countryName"
                onSubmitEditing={advance}
                style={[s.inputRight, { color: colors.text }]} />
            </View>
          </Group>
          <Text style={[s.note, { color: colors.muted }]}>
            Prayer times and qibla will be calculated for this city. Change it anytime in More.
          </Text>
        </>
      )}
    </>
  );

  const notificationsPage = (
    <>
      <PageHeading title="Never miss a prayer"
        sub="A quiet notification at each prayer time — Fajr to Isha. Nothing else, ever: no marketing, no streak nagging." />

      <View style={[s.bannerMock, {
        backgroundColor: colors.surface, borderColor: colors.border,
        shadowColor: colors.shadow,
      }]}>
        <Image source={require('../assets/logo.png')} style={s.bannerLogo}
          accessibilityLabel="ALQIRAA logo" />
        <View style={{ flex: 1 }}>
          <View style={s.bannerTopRow}>
            <Text style={[s.bannerApp, { color: colors.muted }]}>ALQIRAA</Text>
            <Text style={[s.bannerWhen, { color: colors.muted }]}>now</Text>
          </View>
          <Text style={[s.bannerTitle, { color: colors.text }]}>Maghrib prayer</Text>
          <Text style={[s.bannerBody, { color: colors.muted }]}>
            It is time for Maghrib{city.trim() ? ` in ${city.trim()}` : ''}.
          </Text>
        </View>
      </View>

      <Group style={{ marginTop: space.lg }}>
        <BenefitRow icon="bell.fill" title="Only the five prayers"
          body="Set on your device for the week ahead, at the times you choose." />
        <BenefitRow icon="slider.horizontal.3" title="You are in control" last
          body="Turn reminders off anytime in the Prayer tab — no questions asked." />
      </Group>

      {notifState === 'granted' && (
        <View style={{ marginHorizontal: space.xl, marginTop: space.lg }}>
          <GuidanceNote icon="checkmark.circle.fill"
            text="Reminders on. Your first week of prayer notifications is being scheduled now." />
        </View>
      )}
      {(notifState === 'denied' || notifState === 'error') && (
        <View style={{ marginHorizontal: space.xl, marginTop: space.lg }}>
          <GuidanceNote icon="bell.slash.fill"
            text="Reminders stay off — the Prayer tab still shows every time and countdown. You can allow notifications later if you change your mind."
            actionLabel="Open Settings" onAction={openAppSettings} />
        </View>
      )}
    </>
  );

  const accountPage = (
    <>
      <PageHeading title="Sign in — only if you want to"
        sub="ALQIRAA is complete without an account: every surah, hadith, prayer time and adhkar is already yours, free." />
      <Group style={{ marginTop: space.xxl }}>
        <BenefitRow icon="arrow.triangle.2.circlepath" title="Sync across devices"
          body="An account keeps your bookmarks, last-read position and streak in step between phones." />
        <BenefitRow icon="checkmark.shield.fill" title="Your reading stays yours" last
          body="Signing in never unlocks features — there is no paywall to unlock. It is purely for sync." />
      </Group>
      <Text style={[s.note, { color: colors.muted }]}>
        Most people skip this and start reading. You can sign in later from your profile in More.
      </Text>
    </>
  );

  const summaryRows: { icon: string; title: string; value: string; done: boolean }[] = [
    {
      icon: 'person.fill', title: 'Greeting',
      value: name.trim() ? `Assalamu alaikum, ${name.trim()}` : 'Not set — add it anytime in More',
      done: !!name.trim(),
    },
    {
      icon: 'location.fill', title: 'Prayer location',
      value: locationState === 'granted' && !showManualCity
        ? `Your location${city.trim() ? ` · ${city.trim()}` : ''}`
        : `${city.trim() || 'Dublin'}, ${country.trim() || 'Ireland'} (manual)`,
      done: true,
    },
    {
      icon: 'bell.fill', title: 'Prayer reminders',
      value: notifState === 'granted' ? 'On — at each prayer time'
        : 'Off — turn on in the Prayer tab',
      done: notifState === 'granted',
    },
    { icon: 'text.book.closed.fill', title: 'Translation', value: translationLabel, done: true },
    { icon: 'waveform', title: 'Reciter', value: reciterLabel, done: true },
    {
      icon: 'person.crop.circle', title: 'Account',
      value: auth.user
        ? `Signed in${auth.user.email ? ` as ${auth.user.email}` : ''} — library syncs`
        : 'Optional — sign in anytime from More',
      done: !!auth.user,
    },
  ];

  const summaryPage = (
    <>
      <PageHeading title={name.trim() ? `You're all set, ${name.trim()}` : "You're all set"}
        sub="Here is your setup. Everything below can be changed later — nothing is locked in." />
      <Group style={{ marginTop: space.xxl }}>
        {summaryRows.map((row, i) => (
          <View key={row.title} style={[s.summaryRow, i < summaryRows.length - 1 && {
            borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
          }]}>
            <View style={[s.benefitIcon, { backgroundColor: colors.primarySoft }]}>
              <Icon name={row.icon} size={16} color={colors.primary} weight="medium" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[s.rowTitle, { color: colors.text }]}>{row.title}</Text>
              <Text style={[s.rowSub, { color: colors.muted }]} numberOfLines={2}>{row.value}</Text>
            </View>
            <Icon name={row.done ? 'checkmark.circle.fill' : 'circle.dashed'}
              size={20} color={row.done ? colors.primary : colors.muted} weight="medium" />
          </View>
        ))}
      </Group>
      <Text style={[s.note, { color: colors.muted }]}>
        Bismillah — start with Al-Fatiha, or pick up wherever your heart takes you.
      </Text>
    </>
  );

  const pages = [welcomePage, namePage, translationPage, reciterPage,
    locationPage, notificationsPage, accountPage, summaryPage];

  /* ------------------------------ render ------------------------------ */

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" statusBarTranslucent navigationBarTranslucent
      onRequestClose={() => { if (step > 0) goTo(step - 1); }}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <KeyboardAvoidingView style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {/* Top bar: back · progress dots · skip */}
          <View style={[s.topBar, { paddingTop: Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0) + space.sm }]}>
            <View style={s.topSide}>
              {step > 0 && (
                <Pressable onPress={() => { haptic('light'); goTo(step - 1); }}
                  accessibilityRole="button" accessibilityLabel="Back" hitSlop={4}
                  style={({ pressed }) => [s.topButton, pressed && { opacity: 0.5 }]}>
                  <Icon name="chevron.left" size={16} color={colors.primary} weight="semibold" />
                  <Text style={{ color: colors.primary, fontSize: 16 }}>Back</Text>
                </Pressable>
              )}
            </View>
            <View style={s.dots} accessibilityLabel={`Step ${step + 1} of ${STEPS.length}`}>
              {STEPS.map((key, i) => (
                <View key={key} style={[s.dot, {
                  width: i === step ? 18 : 7,
                  backgroundColor: i <= step ? colors.primary : colors.border,
                }]} />
              ))}
            </View>
            <View style={[s.topSide, { alignItems: 'flex-end' }]}>
              {current !== 'summary' && current !== 'welcome' && (
                <Pressable onPress={() => { haptic('selection'); goTo(STEPS.length - 1); }}
                  accessibilityRole="button" accessibilityLabel="Skip setup" hitSlop={4}
                  style={({ pressed }) => [s.topButton, pressed && { opacity: 0.5 }]}>
                  <Text style={{ color: colors.muted, fontSize: 16, fontWeight: '500' }}>Skip</Text>
                </Pressable>
              )}
            </View>
          </View>

          <Animated.ScrollView
            ref={pagerRef}
            horizontal pagingEnabled showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={16}
            onScroll={Animated.event(
              [{ nativeEvent: { contentOffset: { x: scrollX } } }],
              { useNativeDriver: true },
            )}
            onMomentumScrollEnd={e => {
              const index = Math.min(STEPS.length - 1, Math.max(0,
                Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width))));
              if (index !== step) {
                haptic('selection');
                if (STEPS[index] !== 'reciter') stopPreview();
                setStep(index);
              }
            }}
            style={{ flex: 1 }}>
            {pages.map((content, i) => page(i, content))}
          </Animated.ScrollView>

          {/* Footer CTA — contextual per step, always thumb-reachable */}
          <FadeIn>
            <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16) + space.lg }]}>
              {!!footer.secondary && !!footer.onSecondary && (
                <SecondaryButton label={footer.secondary} onPress={footer.onSecondary} />
              )}
              <View style={{ position: 'relative' }}>
                <PrimaryButton label={footer.primary} icon={footer.icon}
                  onPress={footer.onPrimary} disabled={footer.disabled} />
                {(locationState === 'busy' && current === 'location')
                  || (notifState === 'busy' && current === 'notifications') ? (
                    <ActivityIndicator color={colors.onPrimary} style={s.footerSpinner} />
                  ) : null}
              </View>
              <Text style={[s.footerStep, { color: colors.muted }]}>
                Step {step + 1} of {STEPS.length}
              </Text>
            </View>
          </FadeIn>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  bismillah: { textAlign: 'center' },
  logo: { width: 144, height: 150, alignSelf: 'center', marginVertical: 14 },
  badgeLine: { fontSize: 14, fontWeight: '600', marginTop: space.lg, textAlign: 'center' },
  heroTitle: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5, textAlign: 'center', marginTop: space.lg },
  heroMission: { fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: space.sm, paddingHorizontal: space.sm },
  pageTitle: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5, marginTop: space.sm },
  pageSub: { ...typeScale.subhead, lineHeight: 22, marginTop: space.sm },
  rowTitle: { fontSize: 16, fontWeight: '500', letterSpacing: -0.2 },
  rowSub: { fontSize: 13, lineHeight: 17, marginTop: 2 },
  benefitRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: 13, minHeight: 60,
  },
  benefitIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  checkRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: 11, minHeight: 52,
  },
  previewBtn: {
    width: 44, height: 44, borderRadius: 999,
    alignItems: 'center', justifyContent: 'center',
  },
  inputRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, minHeight: 56,
  },
  input: { flex: 1, fontSize: 17, paddingVertical: 14 },
  inputRight: { flex: 1, fontSize: 16, textAlign: 'right', paddingVertical: 14 },
  greetingCard: {
    marginHorizontal: space.gutter, marginTop: space.lg, borderRadius: radius.xl,
    padding: space.xl, alignItems: 'center',
  },
  greetingArabic: { fontFamily: ARABIC_FONT, fontSize: 22, lineHeight: 43 },
  greetingText: { fontSize: 19, fontWeight: '700', letterSpacing: -0.3, marginTop: space.xs },
  guidance: {
    flexDirection: 'row', gap: space.md, borderRadius: radius.lg,
    paddingHorizontal: space.lg, paddingVertical: 14,
  },
  guidanceText: { fontSize: 14, lineHeight: 20 },
  guidanceAction: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    marginTop: space.sm, minHeight: 44, alignSelf: 'flex-start',
  },
  bannerMock: {
    flexDirection: 'row', gap: space.md, marginHorizontal: space.xl, marginTop: space.xxl,
    borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: space.lg,
    shadowOffset: { width: 0, height: 8 }, shadowRadius: 20, shadowOpacity: 0.12, elevation: 3,
  },
  bannerLogo: { width: 40, height: 40, borderRadius: 10 },
  bannerTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bannerApp: { fontSize: 12, fontWeight: '600', letterSpacing: 0.6 },
  bannerWhen: { fontSize: 12 },
  bannerTitle: { fontSize: 15, fontWeight: '700', marginTop: 2 },
  bannerBody: { fontSize: 14, lineHeight: 19 },
  summaryRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: 12, minHeight: 60,
  },
  note: { fontSize: 14, lineHeight: 20, textAlign: 'center', paddingHorizontal: space.xxxl, marginTop: space.xxl },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: space.gutter,
  },
  topSide: { width: 76 },
  topButton: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    minHeight: 44, paddingHorizontal: space.xs,
  },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { height: 7, borderRadius: 4 },
  footer: { paddingHorizontal: space.xl, paddingTop: space.md, gap: space.md },
  secondaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
    borderRadius: radius.lg, borderWidth: 1, paddingVertical: 14, minHeight: 52,
  },
  footerSpinner: { position: 'absolute', right: space.xl, top: 0, bottom: 0 },
  footerStep: { fontSize: 12, fontWeight: '500', textAlign: 'center', letterSpacing: 0.3 },
});
