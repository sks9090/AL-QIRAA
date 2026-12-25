import Constants, { ExecutionEnvironment } from 'expo-constants';

/**
 * Voice input for Ask.
 *
 * Speech-to-text uses the phone's own recogniser via
 * expo-speech-recognition (free, MIT, SDK 58). That is a native
 * module: it runs in development/store builds, NOT in Expo Go.
 * So it is loaded lazily and only outside Expo Go — importing it
 * unconditionally would break the Expo Go build.
 *
 * In Expo Go the mic still really records (expo-audio, in ask.tsx)
 * and plays back; only transcription waits for a real build.
 * Nothing here is decor: every path either transcribes, records,
 * or says plainly why it cannot.
 */

export const IS_REAL_BUILD =
  Constants.appOwnership !== 'expo'
  && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

type SpeechModule = {
  requestPermissionsAsync: () => Promise<{ granted: boolean }>;
  start: (opts: Record<string, unknown>) => void;
  stop: () => void;
  abort: () => void;
  addListener: (event: string, cb: (e: any) => void) => { remove: () => void };
  isRecognitionAvailable?: () => boolean;
};

let cached: SpeechModule | null | undefined;

export function speechModule(): SpeechModule | null {
  if (!IS_REAL_BUILD) return null;
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-speech-recognition');
    cached = (mod?.ExpoSpeechRecognitionModule ?? null) as SpeechModule | null;
    if (cached?.isRecognitionAvailable && !cached.isRecognitionAvailable()) cached = null;
  } catch {
    cached = null;
  }
  return cached;
}

export const transcriptionAvailable = () => speechModule() !== null;
