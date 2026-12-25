import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

/**
 * The ONE build-environment decision for the whole app.
 *
 * Native surfaces that only exist in a real (dev/store) build —
 * lock-screen/background audio, MMKV, speech recognition, widgets,
 * bundled notification sounds — must never be touched in Expo Go:
 * the native side logs a console error / toast that JS cannot catch
 * ("Failed to activate lock screen controls - service binding
 * failed" on Android). Four modules used to each roll their own
 * slightly different check; now every gate reads this file.
 *
 * Expo Go is detected by ANY signal reporting it, because no single
 * signal is reliable on every platform/SDK:
 *  - appOwnership === 'expo'        (deprecated, null on some builds)
 *  - executionEnvironment storeClient (Expo Go *or* dev client)
 *  - expoGoConfig present           (only populated in Expo Go)
 *  - expoVersion present            (Expo Go app version; null in
 *                                    real builds and on web)
 * A dev client reports storeClient, so it is treated as not-real:
 * lock-screen/background surfaces stay off there too. That is the
 * safe direction — playback itself is unaffected, and the store
 * build (standalone/bare) gets every surface.
 */
export const IS_EXPO_GO =
  Constants.appOwnership === 'expo'
  || Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  || Constants.expoGoConfig != null
  || Constants.expoVersion != null;

/** True only in a real (standalone/bare) build — never Expo Go,
 *  never web. Gate every native-only surface on this. */
export const IS_REAL_BUILD = Platform.OS !== 'web' && !IS_EXPO_GO;

/**
 * Known Expo Go-only native noise. These messages come from native
 * modules reporting a surface Expo Go does not provide; they are
 * not app bugs and the user can do nothing about them, so in Expo
 * Go they are dropped from console.error/console.warn (which is
 * what paints the red/yellow LogBox toast) instead of alarming the
 * user. The list is deliberately narrow — anything else still
 * surfaces exactly as before, and real builds are untouched.
 */
const EXPO_GO_NOISE: readonly string[] = [
  'Failed to activate lock screen controls',
  'Cannot update lock screen metadata',
  "expo-audio couldn't acquire audio focus",
  'setActiveForLockScreen',
  'ExpoWidgets',
  'expo-widgets',
  'expo-speech-recognition',
  'ExpoSpeechRecognition',
  'react-native-mmkv',
  'MMKV',
  'getExpoPushTokenAsync',
  'expo-notifications: Android Push notifications',
  'Push notifications are not available in Expo Go',
];

let guardsInstalled = false;

/** Install the Expo Go console filter. Idempotent; no-op in real
 *  builds. Called once from the root layout before anything plays. */
export function installExpoGoGuards(): void {
  if (guardsInstalled || !IS_EXPO_GO) return;
  guardsInstalled = true;
  const isNoise = (args: unknown[]): boolean => {
    const text = args
      .map(a => (a instanceof Error ? a.message : String(a ?? '')))
      .join(' ');
    return EXPO_GO_NOISE.some(p => text.includes(p));
  };
  const origError = console.error.bind(console);
  const origWarn = console.warn.bind(console);
  console.error = (...args: unknown[]) => {
    if (!isNoise(args)) origError(...args);
  };
  console.warn = (...args: unknown[]) => {
    if (!isNoise(args)) origWarn(...args);
  };
  // LogBox reads the same console stream, but ignoreLogs also
  // covers messages logged before this module loaded.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { LogBox } = require('react-native');
    LogBox?.ignoreLogs?.(EXPO_GO_NOISE.map(p => new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))));
  } catch { /* LogBox unavailable — console filter still applies */ }
}
