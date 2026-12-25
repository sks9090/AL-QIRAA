/**
 * Adhan voices — licence-safe recordings only, bundled with the app.
 *
 * Every recording was verified on its Wikimedia Commons file page
 * (2026-12-25) and is used under the licence shown. Famous muezzin
 * recordings with no verifiable licence are deliberately NOT bundled.
 * Processing (v31, from the original Commons masters, not the old
 * 64kbps mono copies): stereo kept, gentle noise reduction, mud cut,
 * presence/air lift, slight stereo widening, soft compression,
 * two-pass loudness to -14 LUFS with true peak under -1.1 dBTP
 * (no clipping), 160kbps stereo MP3. The two close/dry recordings
 * (Beautiful, Aaqib Azeez) get a whisper of generated hall; the
 * mosque recordings keep their own natural space. Notification
 * WAVs are the opening 29.5s at 32kHz mono (was 16kHz).
 * Full-length MP3 plays in-app (preview / tap a prayer alert);
 * the ≤29.5s WAV is the notification sound (iOS caps notification
 * sounds at 30 seconds; Expo Go cannot bundle custom sounds at all,
 * so there the system tone plays and the full adhan is one tap away
 * in this app — see app/adhan.tsx).
 */
import type { ObligatoryPrayer } from './prayerCalc';

export type AdhanVoiceId = 'madinah' | 'makkah' | 'beautiful' | 'azeez' | 'fajr';

export type AdhanVoice = {
  id: AdhanVoiceId;
  label: string;
  subtitle: string;
  /** Full-length bundled recording (in-app playback). */
  full: number;
  /** Notification file name (iOS, with extension). */
  soundFile: string;
  /** Android raw resource name (no extension, underscores only). */
  androidSound: string;
  durationLabel: string;
  credit: string;
};

export const ADHAN_VOICES: AdhanVoice[] = [
  {
    id: 'madinah',
    label: 'Madinah',
    subtitle: "Prophet's Mosque · Masjid an-Nabawi",
    full: require('../assets/adhan/adhan_madinah.mp3'),
    soundFile: 'adhan_madinah.wav',
    androidSound: 'adhan_madinah',
    durationLabel: '3:06',
    credit: '"Call to prayer from the Prophet\'s Mosque" by ejaz215, CC BY 3.0, via Wikimedia Commons. Trimmed, cleaned and loudness-matched.',
  },
  {
    id: 'makkah',
    label: 'Makkah',
    subtitle: 'Masjid al-Haram',
    full: require('../assets/adhan/adhan_makkah.mp3'),
    soundFile: 'adhan_makkah.wav',
    androidSound: 'adhan_makkah',
    durationLabel: '3:10',
    credit: '"Adhan, Great Mosque of Mecca" by Seyfula Islam, CC BY 3.0, via Wikimedia Commons. Audio extracted, trimmed, cleaned and loudness-matched.',
  },
  {
    id: 'beautiful',
    label: 'Beautiful Adhan',
    subtitle: 'A clear, close recording',
    full: require('../assets/adhan/adhan_beautiful.mp3'),
    soundFile: 'adhan_beautiful.wav',
    androidSound: 'adhan_beautiful',
    durationLabel: '2:34',
    credit: '"Beautiful adhan" by Adam-synagda, CC0 1.0, via Wikimedia Commons. Cleaned and loudness-matched.',
  },
  {
    id: 'azeez',
    label: 'Aaqib Azeez',
    subtitle: 'Short and simple, as the Sunnah',
    full: require('../assets/adhan/adhan_azeez.mp3'),
    soundFile: 'adhan_azeez.wav',
    androidSound: 'adhan_azeez',
    durationLabel: '1:27',
    credit: '"The Adhan" recited by Aaqib Azeez, recorded by Atcovi, CC0 1.0, via Wikimedia Commons. Cleaned and loudness-matched.',
  },
  {
    id: 'fajr',
    label: 'Fajr · Malmö',
    subtitle: 'Besim Azemi · with "as-salatu khayrun min an-nawm"',
    full: require('../assets/adhan/adhan_fajr.mp3'),
    soundFile: 'adhan_fajr.wav',
    androidSound: 'adhan_fajr',
    durationLabel: '4:03',
    credit: '"Eid al-Fitr Fajr azan at Malmö Mosque" by Islamic Center Malmö (Besim Azemi), CC BY 3.0, via Wikimedia Commons. Audio extracted, trimmed, cleaned and loudness-matched.',
  },
];

export const DEFAULT_ADHAN_VOICE: AdhanVoiceId = 'madinah';
/** Fajr gets its own dawn adhan by default; 'same' uses the main voice. */
export const DEFAULT_FAJR_VOICE: AdhanVoiceId | 'same' = 'fajr';

export function isAdhanVoiceId(v: unknown): v is AdhanVoiceId {
  return ADHAN_VOICES.some(voice => voice.id === v);
}

export function adhanVoice(id: unknown): AdhanVoice {
  return ADHAN_VOICES.find(voice => voice.id === id)
    ?? ADHAN_VOICES.find(voice => voice.id === DEFAULT_ADHAN_VOICE)!;
}

/** Which voice sounds for a prayer, honouring the Fajr choice. */
export function voiceForPrayer(
  prayer: ObligatoryPrayer,
  mainVoice: unknown,
  fajrVoice: unknown,
): AdhanVoice {
  if (prayer === 'Fajr' && isAdhanVoiceId(fajrVoice)) return adhanVoice(fajrVoice);
  return adhanVoice(mainVoice);
}

export function clampAdhanVolume(v: unknown, fallback = 0.9): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0, n));
}
