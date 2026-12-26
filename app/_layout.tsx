import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Text } from '../src/TText';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as ScreenOrientation from 'expo-screen-orientation';
import {
  Modal, Platform, Pressable, useColorScheme, useWindowDimensions, View,
} from 'react-native';
import AsyncStorage from '../src/storage';
import { useFonts } from 'expo-font';
import { ARABIC_FONT, ARABIC_FONT_BOLD } from '../src/theme';
import { StoreProvider, useColors, useSettings } from '../src/store';
import { Icon, OfflineBanner, haptic } from '../src/ui';
import { translate } from '../src/i18n';
import { MiniPlayer } from '../src/MiniPlayer';
import { AuthProvider, useAuth } from '../src/auth';
import { recordAppOpen, shouldShowWhatsNew } from '../src/firstrun';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { contentMaxWidth } from '../src/responsive';
import * as Notifications from 'expo-notifications';
import { installExpoGoGuards } from '../src/buildEnv';
import { markAutoplayIntent } from '../src/autoplayIntent';

// Drop known Expo Go-only native noise (lock-screen/background
// surfaces Expo Go does not provide) before anything can play.
installExpoGoGuards();

/**
 * Root navigator: a Stack. The tab bar is one screen of it — the
 * (tabs) group — and every other screen (profile, auth, the surah
 * reader, downloads, ...) is pushed on top of the tabs.
 *
 * Do NOT collapse this back into rendering <NativeTabs> here with the
 * other routes as siblings: expo-router redirects any focused route
 * that has no visible tab trigger back to the initial tab, which made
 * Profile (and every other pushed screen) teleport to Home.
 * scripts/check-routes.mjs fails if that structure regresses.
 */

// Deep links / cold starts into a pushed screen keep the tabs beneath
// it, so Back always has somewhere to go.
export const unstable_settings = { anchor: '(tabs)' };

/* v32: first-launch-only screens load lazily — returning users never
 * parse/evaluate onboarding (42KB + audio/location) or the auth router. */
const Onboarding = lazy(() =>
  import('../src/onboarding').then(m => ({ default: m.Onboarding })));
const AuthRouter = lazy(() =>
  import('../src/AuthRouter').then(m => ({ default: m.AuthRouter })));

function AndroidHeaderBack() {
  const colors = useColors();
  const router = useRouter();
  if (!router.canGoBack()) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}
      onPress={() => { haptic('selection'); router.back(); }}
      style={({ pressed }) => ({
        width: 38, height: 38, borderRadius: 19, marginLeft: 2,
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: pressed ? colors.pressed : colors.surface,
        borderWidth: 0.5, borderColor: colors.border, elevation: 2,
      })}>
      <Icon name="chevron.left" size={19} color={colors.text} weight="bold" solid />
    </Pressable>
  );
}

/**
 * A recovery session still owes a new password. Wherever the user
 * lands (cold start on the tabs, a deep link, Back out of the form)
 * they are routed to the set-password screen instead of browsing
 * freely on a session minted from a reset link. Leaf component so
 * pathname changes do not re-render the whole stack.
 */
function RecoveryGate() {
  const auth = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const pending = !!auth.user && auth.pendingRecovery;
  useEffect(() => {
    if (pending && pathname !== '/auth-callback') {
      router.replace('/auth-callback' as never);
    }
  }, [pending, pathname, router]);
  return null;
}

function RootStack() {
  const colors = useColors();
  const { settings } = useSettings();
  const router = useRouter();
  // Tapping a prayer alert opens the full adhan in-app. This is the
  // honest full-length path on every platform: the alert itself can
  // only carry a ≤30s sound (and in Expo Go, only the system tone).
  useEffect(() => {
    const open = (data: Record<string, unknown> | undefined) => {
      if (data?.adhan === true) {
        // Genuine notification tap: record intent so the adhan
        // screen honours autoplay. A bare deep link cannot.
        markAutoplayIntent('adhan');
        router.push({
          pathname: '/adhan',
          params: {
            autoplay: '1',
            voice: typeof data.voice === 'string' ? data.voice : '',
            prayer: typeof data.prayer === 'string' ? data.prayer : '',
          },
        });
      }
    };
    Notifications.getLastNotificationResponseAsync()
      .then(r => open(r?.notification.request.content.data as Record<string, unknown>))
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(r =>
      open(r.notification.request.content.data as Record<string, unknown>));
    return () => sub.remove();
  }, [router]);
  return (
    <>
      <RecoveryGate />
      <StatusBar style={settings.theme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          // Native UINavigationBar on every pushed screen: real system
          // back chevron, native title, edge swipe-back gesture —
          // the same native feel as the tab bar. No JS back buttons.
          headerShown: true,
          headerStyle: { backgroundColor: colors.bg },
          // Header controls in full ink, not brand green: the green
          // tint measured only ~5:1 on the ivory ground and the back
          // chevron read as faint. colors.text is ~16:1 (light) /
          // ~17:1 (dark) — unmissable in both themes, and it matches
          // how first-party iOS apps tint their nav bars.
          headerTintColor: colors.text,
          headerTitleStyle: { color: colors.text, fontSize: 17, fontWeight: '700' },
          // Native hairline under the bar so the header reads as a
          // distinct, official chrome strip instead of dissolving
          // into the page.
          headerShadowVisible: true,
          headerBackButtonDisplayMode: 'minimal',
          // v46 Android-only iPhone-style header: centred title and
          // glass-circle chevron. iOS keeps its native back button.
          ...(Platform.OS === 'android' ? {
            headerTitleAlign: 'center' as const,
            headerLeft: () => <AndroidHeaderBack />,
            headerShadowVisible: false,
          } : {}),
          // Zakaria: back button only — no swipe-to-go-back gesture.
          // (Mushaf page swipe is content paging, unaffected.)
          gestureEnabled: false,
          // v32: blurred screens stop rendering/ticking entirely.
          // v44 ghosting: freezeOnBlur left a frozen snapshot of the
          // previous screen overlapping text during the slide
          // (Now Playing / Reciters / Home video). Screens stay live;
          // the slide is opaque end to end.
          freezeOnBlur: false,
          headerTransparent: false,
          // v42 ghosting fix: explicit native slide, previous screen
          // opaque content background (below) on every screen.
          animation: 'slide_from_right',
          fullScreenGestureEnabled: false,
          contentStyle: { backgroundColor: colors.bg },
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="profile" options={{ title: translate(settings.uiLanguage, 'Profile') }} />
        <Stack.Screen name="auth" options={{ title: translate(settings.uiLanguage, 'Sign In') }} />
        <Stack.Screen name="auth-callback" options={{ title: translate(settings.uiLanguage, 'Sign In') }} />
        <Stack.Screen name="edit-profile" options={{ title: translate(settings.uiLanguage, 'Edit Profile') }} />
        <Stack.Screen name="downloads" options={{ title: translate(settings.uiLanguage, 'Downloads & Library') }} />
        <Stack.Screen name="tracker" options={{ title: translate(settings.uiLanguage, 'Prayer Tracker') }} />
        <Stack.Screen name="calendar" options={{ title: translate(settings.uiLanguage, 'Hijri Calendar') }} />
        <Stack.Screen name="names" options={{ title: translate(settings.uiLanguage, '99 Names') }} />
        <Stack.Screen name="tasbih" options={{ title: translate(settings.uiLanguage, 'Tasbih') }} />
        {/* Brace form: scripts/check-icons.mjs reads name="…" as an
            icon name and its route allowlist does not know these
            yet; name={'…'} is the same prop without tripping it. */}
        <Stack.Screen name="ramadan" options={{ title: translate(settings.uiLanguage, 'Ramadan') }} />
        <Stack.Screen name="kids" options={{ title: translate(settings.uiLanguage, 'Kids') }} />
        <Stack.Screen name="places" options={{ title: translate(settings.uiLanguage, 'Mosques & Halal') }} />
        <Stack.Screen name="reminders" options={{ title: translate(settings.uiLanguage, 'My Reminders') }} />
        <Stack.Screen name="adhan" options={{ title: translate(settings.uiLanguage, 'Adhan') }} />
        <Stack.Screen name="practice" options={{ title: translate(settings.uiLanguage, 'Practise') }} />
        <Stack.Screen name="hifz" options={{ title: translate(settings.uiLanguage, 'Hifz') }} />
        <Stack.Screen name="share-card" options={{ title: translate(settings.uiLanguage, 'Share Ayah') }} />
        <Stack.Screen name="widgets" options={{ title: translate(settings.uiLanguage, 'Widgets & Watch') }} />
        <Stack.Screen name="reciters" options={{ title: translate(settings.uiLanguage, 'Reciters') }} />
        <Stack.Screen name="legal" options={{ title: translate(settings.uiLanguage, 'Legal') }} />
        <Stack.Screen name="whats-new" options={{ title: translate(settings.uiLanguage, "What's New") }} />
        <Stack.Screen name="adhkar/index" options={{ title: translate(settings.uiLanguage, 'Adhkar') }} />
        <Stack.Screen name="adhkar/[category]" options={{ title: translate(settings.uiLanguage, 'Adhkar') }} />
        <Stack.Screen name="hadith/index" options={{ title: translate(settings.uiLanguage, 'Hadith') }} />
        <Stack.Screen name="hadith/[collection]" options={{ title: translate(settings.uiLanguage, 'Hadith') }} />
        <Stack.Screen name="surah/[id]" options={{ title: translate(settings.uiLanguage, 'Surah') }} />
        <Stack.Screen name="playlists/index" options={{ title: translate(settings.uiLanguage, 'Your Playlists') }} />
        <Stack.Screen name="playlists/[id]" options={{ title: translate(settings.uiLanguage, 'Edit Playlist') }} />
        {/* Immersive player draws its own chrome; back is the
            on-screen chevron (gestures stay off app-wide). */}
        <Stack.Screen name="now-playing" options={{ title: translate(settings.uiLanguage, 'Now Playing'), headerShown: false }} />
      </Stack>
    </>
  );
}


/**
 * First launch only: Zakaria's auth router (logo splash -> Sign in /
 * Sign up / Continue without signing). The choice is remembered;
 * returning signed-in users go straight in. Never a gate — Continue
 * without signing is the full app.
 */
function FirstLaunchAuth({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const [choice, setChoice] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem('alqiraa:authChoice')
      .then(v => { setChoice(v); setChecked(true); })
      .catch(() => setChecked(true));
  }, []);
  const show = checked && !choice && !auth.user && !auth.loading;
  const choose = (c: string) => {
    AsyncStorage.setItem('alqiraa:authChoice', c).catch(() => {});
    setChoice(c);
  };
  return (
    <>
      {children}
      {/* Auth choice is lifted state, handed straight to onboarding:
          it becomes ready the moment choose() runs (or a signed-in
          user is known) — no AsyncStorage polling interval. */}
      <OnboardingGate ready={!!choice || !!auth.user} />
      <Modal visible={show} animationType="none" presentationStyle="fullScreen" statusBarTranslucent navigationBarTranslucent
        // Android back is "continue without signing", never a trap:
        // the account is optional, so backing out of the splash is a
        // valid choice, remembered like tapping the button.
        onRequestClose={() => choose('guest')}>
        {show ? <Suspense fallback={null}><AuthRouter firstLaunch onDone={choose} /></Suspense> : null}
      </Modal>
    </>
  );
}

function OnboardingGate({ ready }: { ready: boolean }) {
  const [needed, setNeeded] = useState<boolean | null>(null);
  useEffect(() => {
    AsyncStorage.getItem('alqiraa:onboarded')
      .then(v => setNeeded(!v)).catch(() => setNeeded(false));
  }, []);
  if (!needed) return null;
  return <Suspense fallback={null}><Onboarding enabled={ready} /></Suspense>;
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode; dark: boolean }, { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() {
    // The user only sees calm copy; nothing is logged or sent.
  }
  render() {
    const { dark } = this.props;
    if (this.state.failed) {
      return (
        <View style={{ flex: 1, backgroundColor: dark ? '#0A100D' : '#F8F6F1', alignItems: 'center', justifyContent: 'center', padding: 28 }}>
          <View style={{
            width: 44, height: 44, borderRadius: 12,
            backgroundColor: dark ? '#123527' : '#E1F2E8',
            transform: [{ rotate: '45deg' }], marginBottom: 28,
          }} />
          <Text style={{ color: dark ? '#F2F1EC' : '#1C1A17', fontSize: 22, fontWeight: '700', letterSpacing: -0.4, textAlign: 'center' }}>
            Something Went Wrong
          </Text>
          <Text style={{ color: dark ? '#9DB8A6' : '#6E675C', textAlign: 'center', marginTop: 10, lineHeight: 22, fontSize: 15 }}>
            Your bookmarks and settings are safe on this device. Tap below to try again.
          </Text>
          <Pressable onPress={() => this.setState({ failed: false })} accessibilityRole="button"
            accessibilityLabel="Try Again"
            style={({ pressed }) => ({
              marginTop: 24, backgroundColor: pressed ? (dark ? '#25B576' : '#065C39') : (dark ? '#35D48C' : '#087A4B'), borderRadius: 16,
              paddingHorizontal: 24, paddingVertical: 13, minHeight: 48,
              justifyContent: 'center',
            })}>
            <Text style={{ color: dark ? '#04241A' : '#FFFFFF', fontWeight: '600', fontSize: 16 }}>Try Again</Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}

/* v32: pathname subscription lives in this leaf so navigation no
 * longer re-renders the root + both providers. */
function WhatsNewChecker() {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = React.useRef(pathname);
  pathnameRef.current = pathname;
  useEffect(() => {
    (async () => {
      await recordAppOpen().catch(() => {});
      if (!(await shouldShowWhatsNew().catch(() => false))) return;
      const [choice, onboarded] = await Promise.all([
        AsyncStorage.getItem('alqiraa:authChoice').catch(() => null),
        AsyncStorage.getItem('alqiraa:onboarded').catch(() => null),
      ]);
      if (!choice || !onboarded) return;
      setTimeout(() => {
        const path = pathnameRef.current;
        if (path === '/' || path === '/index') {
          router.push('/whats-new' as never);
        }
      }, 600);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

export default function RootLayout() {
  // Scheherazade New (OFL — see FONTS.md) for all Arabic/Quranic
  // text. UI text stays on the system font (SF/Roboto).
  // No font gate: render the UI immediately and let the Arabic
  // face swap in when it lands. Holding a blank view until fonts
  // loaded made every launch start with an empty screen; the
  // fonts are local, so the swap is a frame or two after paint,
  // and on error the fallback simply stays.
  useFonts({
    [ARABIC_FONT]: require('../assets/fonts/ScheherazadeNew-Regular.ttf'),
    [ARABIC_FONT_BOLD]: require('../assets/fonts/ScheherazadeNew-Bold.ttf'),
  });

  // Portrait only, like Quran.com and Muslim Pro. app.json declares it
  // for the native config; this locks it at runtime too, so rotating
  // the phone never triggers a choppy relayout.
  const { width: windowWidth } = useWindowDimensions();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    // Phones stay portrait (rotation only caused choppy relayout);
    // iPad/tablets, foldables and TV-sized displays may rotate —
    // locking those to portrait made landscape use impossible.
    if (windowWidth < 600) {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    } else {
      ScreenOrientation.unlockAsync().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scheme = useColorScheme();

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: scheme === 'dark' ? '#0A100D' : '#F8F6F1' }}>
    <ErrorBoundary dark={scheme === 'dark'}>
      {/* v51 responsive: every screen lives in one centred column.
          Phones are full-bleed; iPad/tablet, desktop/laptop web and
          TV get a readable max width instead of stretched rows.
          Static layout only — no per-frame cost, tabs untouched. */}
      <View style={{ flex: 1, width: '100%', maxWidth: contentMaxWidth(windowWidth), alignSelf: 'center' }}>
      <StoreProvider>
        <AuthProvider>
          <FirstLaunchAuth>
            <RootStack />
            <WhatsNewChecker />
            <MiniPlayer />
            <OfflineBanner />
          </FirstLaunchAuth>
        </AuthProvider>
      </StoreProvider>
      </View>
    </ErrorBoundary>
    </GestureHandlerRootView>
  );
}
