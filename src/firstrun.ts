import { Linking, Platform, Share } from 'react-native';
import AsyncStorage from './storage';
import Constants from 'expo-constants';
import * as StoreReview from 'expo-store-review';

/**
 * First-run / lifecycle helpers: app-open counting, the store review
 * prompt, share + feedback, and "What's New" version gating.
 *
 * Coordinator wiring (app/_layout.tsx, once, after mount):
 *
 *   import { recordAppOpen, maybePromptReview, shouldShowWhatsNew }
 *     from '../src/firstrun';
 *   useEffect(() => {
 *     (async () => {
 *       await recordAppOpen();
 *       // Existing users updating to a new version see What's New;
 *       // brand-new users never do (they just finished onboarding).
 *       if (await shouldShowWhatsNew()) router.push('/whats-new');
 *     })();
 *   }, []);
 *
 * And after a genuinely good moment (finished a reading session, hit a
 * streak milestone — NOT on cold start), call:
 *
 *   maybePromptReview();            // stats derived from reading history
 *   // or maybePromptReview({ ayahsRead, streak }) with live store values
 *
 * More-tab rows: shareApp(), openFeedback(), router.push('/whats-new').
 */

/* ------------------------------------------------------------------ */
/* Constants — fill in before store submission                         */
/* ------------------------------------------------------------------ */

export const APP_VERSION: string = Constants.expoConfig?.version ?? '1.0.0';

/**
 * TODO (release): replace with the real store listings once published,
 * e.g. 'https://apps.apple.com/app/id0000000000'. Until then shareApp()
 * falls back to the native store URL from app config (if set) and then
 * to plain text telling people to search for ALQIRAA.
 */
export const APP_STORE_URL: string | null = null;
export const PLAY_STORE_URL: string | null = null;

/**
 * TODO (release): point this at a real monitored inbox before shipping.
 * It is the only contact channel the feedback row opens.
 */
export const FEEDBACK_EMAIL = 'feedback@alqiraa.app';

/** AsyncStorage key for the greeting name captured in onboarding. */
export const PROFILE_NAME_KEY = 'alqiraa:profileName';

const KEYS = {
  appOpens: 'alqiraa:appOpens',
  firstOpenAt: 'alqiraa:firstOpenAt',
  lastReviewPromptAt: 'alqiraa:lastReviewPromptAt',
  whatsNewSeenVersion: 'alqiraa:whatsNewSeenVersion',
  onboarded: 'alqiraa:onboarded',
  history: 'alqiraa:history',
} as const;

/* ------------------------------------------------------------------ */
/* Profile name                                                        */
/* ------------------------------------------------------------------ */

export async function getProfileName(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(PROFILE_NAME_KEY))?.trim() ?? '';
  } catch {
    return '';
  }
}

export async function setProfileName(name: string): Promise<void> {
  try {
    const trimmed = name.trim();
    if (trimmed) await AsyncStorage.setItem(PROFILE_NAME_KEY, trimmed);
    else await AsyncStorage.removeItem(PROFILE_NAME_KEY);
  } catch { /* greeting name is a nicety, never block on it */ }
}

/* ------------------------------------------------------------------ */
/* App opens + review prompt                                           */
/* ------------------------------------------------------------------ */

export const REVIEW_RULES = {
  /** Never prompt before this many launches (so never on first launch). */
  minAppOpens: 3,
  /** Engagement gate: this many ayahs read in total… */
  minAyahsRead: 20,
  /** …or a reading streak this long. */
  minStreakDays: 3,
  /** At most one prompt per this many days, whatever the OS allows. */
  cooldownDays: 90,
} as const;

// Guards against double-counting when the root layout remounts within
// one process (Fast Refresh, error-boundary retry). A real cold start
// is a fresh process, so this resets exactly when it should.
let countedThisLaunch = false;

/** Call once per cold start. Returns the total number of app opens. */
export async function recordAppOpen(): Promise<number> {
  // Claim synchronously: two concurrent calls (layout remount) both
  // passed the old check while the first read was in flight.
  if (countedThisLaunch) return getAppOpens();
  countedThisLaunch = true;
  try {
    const raw = await AsyncStorage.getItem(KEYS.appOpens);
    const opens = Math.max(0, Math.floor(Number(raw) || 0));
    const next = opens + 1;
    await AsyncStorage.setItem(KEYS.appOpens, String(next));
    if (!(await AsyncStorage.getItem(KEYS.firstOpenAt))) {
      await AsyncStorage.setItem(KEYS.firstOpenAt, String(Date.now()));
    }
    return next;
  } catch {
    return 0;
  }
}

export async function getAppOpens(): Promise<number> {
  try {
    return Number(await AsyncStorage.getItem(KEYS.appOpens)) || 0;
  } catch {
    return 0;
  }
}

/** Total ayahs read + current streak, derived from the store's history. */
async function deriveReadingStats(): Promise<{ ayahsRead: number; streak: number }> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.history);
    if (!raw) return { ayahsRead: 0, streak: 0 };
    const parsed: unknown = JSON.parse(raw);
    const history: Record<string, number> = {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [day, n] of Object.entries(parsed)) {
        const count = Number(n);
        if (Number.isFinite(count) && count > 0) history[day] = count;
      }
    }
    const ayahsRead = Object.values(history).reduce((sum, n) => sum + n, 0);
    // History keys are local calendar days (see store.tsx); using
    // UTC here made the streak wrong either side of midnight.
    const dayKey = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let streak = 0;
    const day = new Date();
    if (!history[dayKey(day)]) day.setDate(day.getDate() - 1);
    while (history[dayKey(day)] && streak < 3660) {
      streak++;
      day.setDate(day.getDate() - 1);
    }
    return { ayahsRead, streak };
  } catch {
    return { ayahsRead: 0, streak: 0 };
  }
}

export type ReviewStats = { ayahsRead?: number; streak?: number };

/**
 * Ask for a store review, but only from a user who has actually had a
 * good experience: at least 3 app opens AND (>=20 ayahs read OR a
 * >=3-day streak), at most once every 90 days, never on first launch.
 * Safe to call often — every gate is checked here. Returns true only
 * if the native prompt was actually requested.
 *
 * Pass live stats from the store when available; otherwise they are
 * derived from the on-device reading history.
 */
let reviewPromptInFlight = false;

export async function maybePromptReview(stats?: ReviewStats): Promise<boolean> {
  if (reviewPromptInFlight) return false;
  reviewPromptInFlight = true;
  try {
    const opens = await getAppOpens();
    if (opens < REVIEW_RULES.minAppOpens) return false;

    const derived = (stats?.ayahsRead == null || stats?.streak == null)
      ? await deriveReadingStats()
      : null;
    const ayahsRead = stats?.ayahsRead ?? derived?.ayahsRead ?? 0;
    const streak = stats?.streak ?? derived?.streak ?? 0;
    if (ayahsRead < REVIEW_RULES.minAyahsRead && streak < REVIEW_RULES.minStreakDays) {
      return false;
    }

    const lastPrompt = Number(await AsyncStorage.getItem(KEYS.lastReviewPromptAt)) || 0;
    const cooldownMs = REVIEW_RULES.cooldownDays * 24 * 60 * 60 * 1000;
    if (lastPrompt && Date.now() - lastPrompt < cooldownMs) return false;

    // No native review flow here (web, TestFlight, sideload): don't burn
    // the 90-day cooldown — a later store build may still prompt.
    if (!(await StoreReview.isAvailableAsync().catch(() => false))) return false;
    if (!(await StoreReview.hasAction().catch(() => false))) return false;

    // Stamp BEFORE requesting: iOS/Android may silently not show the
    // prompt (their own quotas), and that still counts as our one ask.
    await AsyncStorage.setItem(KEYS.lastReviewPromptAt, String(Date.now()));
    await StoreReview.requestReview();
    return true;
  } catch {
    return false;
  } finally {
    reviewPromptInFlight = false;
  }
}

/* ------------------------------------------------------------------ */
/* Share + feedback                                                    */
/* ------------------------------------------------------------------ */

function storeUrl(): string | null {
  const configured = Platform.OS === 'ios' ? APP_STORE_URL
    : Platform.OS === 'android' ? PLAY_STORE_URL
    : null;
  return configured ?? StoreReview.storeUrl();
}

/** Native share sheet with the store link once listings exist. */
export async function shareApp(): Promise<void> {
  const url = storeUrl();
  const message = url
    ? `ALQIRAA — the complete Quran, hadith, prayer times and adhkar. Free forever: no ads, no paywall. ${url}`
    : 'ALQIRAA — the complete Quran, hadith, prayer times and adhkar. Free forever: no ads, no paywall. Search "ALQIRAA" on the App Store or Google Play.';
  try {
    await Share.share(
      Platform.OS === 'ios' && url
        ? { message, url, title: 'ALQIRAA' }
        : { message, title: 'ALQIRAA' },
    );
  } catch { /* user dismissed the sheet */ }
}

/** Feedback email. Nothing about the device is added. */
export async function openFeedback(): Promise<void> {
  const subject = 'ALQIRAA feedback';
  const body = '';
  const mailto = `mailto:${FEEDBACK_EMAIL}`
    + `?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  try {
    await Linking.openURL(mailto);
  } catch {
    // No mail app configured: hand the text to the share sheet instead
    // of dead-ending the user.
    try {
      await Share.share({ message: `${subject}\n${body}`, title: subject });
    } catch { /* dismissed */ }
  }
}

/** Deep-link to this app's page in the system Settings (permission recovery). */
export async function openAppSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch { /* settings unavailable (web) */ }
}

/* ------------------------------------------------------------------ */
/* What's New                                                          */
/* ------------------------------------------------------------------ */

export type WhatsNewItem = { icon: string; title: string; body: string };
export type WhatsNewRelease = {
  version: string;
  title: string;
  intro: string;
  items: WhatsNewItem[];
};

/**
 * Release notes, newest first. Add an entry at the top on every release
 * and bump app.json's version to match: existing users then see
 * /whats-new once on next launch; new users never do.
 */
export const WHATS_NEW_RELEASES: WhatsNewRelease[] = [
  {
    version: '2.46.0',
    title: "What's New",
    intro: 'Kids voice, clearer and slower.',
    items: [
      { icon: 'speaker.wave.2.fill', title: 'A clearer Kids voice', body: 'Kids now uses the clearest voice on your phone, speaks slower with pauses between the letter and its word, and reads stories sentence by sentence. Parents can choose the voice and speed in the parent corner.' },
    ],
  },
  {
    version: '2.45.0',
    title: "What's New",
    intro: 'Kids, one back button and stars up top.',
    items: [
      { icon: 'star.fill', title: 'Kids header, cleaned up', body: 'Kids now has one back button — the header one — and the star count lives in the header, native on iPhone and matching on Android. Every mode title is fully visible again.' },
    ],
  },
  {
    version: '2.44.0',
    title: "What's New",
    intro: 'Kids, a whole little world.',
    items: [
      { icon: 'sparkles', title: "What's New in Kids", body: 'Kids rebuilt: letter sounds and tracing, games, repeat-after-me, daily missions, wudu and prayer steps, Arabic words, prophet stories, a quiz, certificates and a parent corner with child profiles.' },
    ],
  },
  {
    version: '2.43.0',
    title: "What's New",
    intro: 'Your memorisation, your plan.',
    items: [
      { icon: 'graduationcap.fill', title: 'Plan your own Hifz', body: 'Name your plan, pick your goal surahs or the whole Quran, choose where to start, and set any pace, study days, revision spacing and target date — the plan is yours.' },
    ],
  },
  {
    version: '2.42.0',
    title: "What's New",
    intro: 'The whole Quran, one tap offline.',
    items: [
      { icon: 'book.pages.fill', title: 'Complete Quran pack', body: 'Downloads now starts with a Complete Quran pack — all 114 surahs, text and recitation, in one tap. Already-saved surahs are skipped, so it resumes where it left off.' },
    ],
  },
  {
    version: '2.41.0',
    title: "What's New",
    intro: 'Backup buttons, the same size.',
    items: [
      { icon: 'checkmark.seal.fill', title: 'Save and Restore, equal', body: 'The Save backup and Restore backup buttons are now exactly the same size — same pill, same text, same icon.' },
    ],
  },
  {
    version: '2.40.0',
    title: "What's New",
    intro: 'Beautiful Android icons, redrawn.',
    items: [
      { icon: 'sparkles', title: 'Every Android icon redrawn', body: 'All Android icons have been redrawn to match the iPhone shapes, weights and sizes — cleaner, bolder and more consistent everywhere.' },
      { icon: 'checkmark.seal.fill', title: 'Colourful tiles, polished', body: 'Android icon tiles are brighter with larger glyphs and matching colours for every family, so lists look calm and clear.' },
    ],
  },
  {
    version: '2.39.0',
    title: "What's New",
    intro: 'Smoother Android tabs, cleaner icons.',
    items: [
      { icon: 'bolt.fill', title: 'Smoother Android tab switching', body: 'Moving between Home, Quran, Ask, Prayer and More on Android should feel smoother and more responsive.' },
      { icon: 'checkmark.seal.fill', title: 'Cleaner Android icons', body: 'Android icons have been cleaned up to match the iPhone shapes more consistently.' },
    ],
  },
  {
    version: '2.38.0',
    title: "What's New",
    intro: 'Android, smooth at last.',
    items: [
      { icon: 'bolt.fill', title: 'Android tabs that keep up', body: 'Tabs you are not looking at now truly rest instead of working in the background, so switching on Android is instant and scrolling stays smooth.' },
      { icon: 'checkmark.seal.fill', title: 'Icons fixed on Android', body: 'Android icons with cut-out detail now draw cleanly, matching the iPhone shapes instead of looking broken.' },
    ],
  },
  {
    version: '2.37.0',
    title: "What's New",
    intro: 'Every device, old and new.',
    items: [
      { icon: 'bolt.fill', title: 'Old phones, relaxed', body: 'Older phones now do lighter work — smaller pictures, calmer playback, less memory — so ALQIRAA stays smooth. Android 7 / iOS 16.4 or newer.' },
      { icon: 'sparkles', title: 'iPad, desktop and TV', body: 'Every screen adapts to iPad, tablets, laptops, desktops and TV displays with a centred layout. Tablets can rotate.' },
      { icon: 'bell.fill', title: 'Prayer alerts on time', body: 'On newer Android, ALQIRAA asks for exact-alarm permission so prayer alerts are never silently delayed.' },
    ],
  },
  {
    version: '2.36.0',
    title: "What's New",
    intro: 'Tabs swap cleanly, no ghosting.',
    items: [
      { icon: 'bolt.fill', title: 'No overlapping screens', body: 'Switching between Home, Quran, Ask, Prayer and More on Android now swaps instantly with a solid screen — the previous tab no longer shows through or overlaps the next one.' },
    ],
  },
  {
    version: '2.35.0',
    title: "What's New",
    intro: 'Everything opens instantly.',
    items: [
      { icon: 'bolt.fill', title: 'Instant everywhere', body: 'Tabs, lists and screens now open the moment you tap — no waiting, no blank flashes, no lag.' },
      { icon: 'checkmark.seal.fill', title: 'Changes land instantly', body: 'Counters, reminders and settings change the instant you touch them, and saved content shows immediately while it refreshes quietly.' },
    ],
  },
  {
    version: '2.34.0',
    title: "What's New",
    intro: 'Same icons everywhere, smoother tabs.',
    items: [
      { icon: 'house.fill', title: 'Android matches iPhone', body: 'Every icon on Android now follows the iPhone icon exactly — same filled shape, same weight — instead of a different-looking set.' },
      { icon: 'bolt.fill', title: 'Tabs without the lag', body: 'The Android tab pill glides the moment you tap, and the whole app is faster and lighter underneath.' },
    ],
  },
  {
    version: '2.33.0',
    title: "What's New",
    intro: 'A thousand small things, made right.',
    items: [
      { icon: 'checkmark.seal.fill', title: 'Quoted words stay exact', body: 'Quran and hadith text is never rewritten by the app language, and Ask finds the famous answers it used to miss.' },
      { icon: 'bell.fill', title: 'Alerts that behave', body: 'Silent prayers are truly silent on Android, your own reminders survive turning prayer alerts off, and whole-surah downloads now finish properly.' },
      { icon: 'person.crop.circle.fill', title: 'Sign in again, instantly', body: 'Signing out and back in works without restarting, and every surah is reachable when adding to your playlist.' },
    ],
  },
  {
    version: '2.32.6',
    title: "What's New",
    intro: 'Just faces, no artwork.',
    items: [
      { icon: 'person.crop.circle.fill', title: 'Real faces, plain', body: 'Reciters with a freely-shareable portrait now show just their real face — no artwork ring, no background treatment. Where no such portrait exists, a plain initial stands in instead of decorative artwork.' },
    ],
  },
  {
    version: '2.32.4',
    title: "What's New",
    intro: 'Your playlist name sticks.',
    items: [
      { icon: 'music.note.list', title: 'Name it anything', body: 'Deleting My Playlist to type your own name no longer snaps back — clear it, type whatever you like, and it stays yours.' },
    ],
  },
  {
    version: '2.32.3',
    title: "What's New",
    intro: 'Playlist names, no ghosting.',
    items: [
      { icon: 'music.note.list', title: 'Name it anything', body: 'Type any playlist name you like — it starts as My Playlist and is fully yours to rename. The header stays still while you type, with no doubled or ghosting text.' },
    ],
  },
  {
    version: '2.32.2',
    title: "What's New",
    intro: 'Clear of the Android buttons, smoother Qibla.',
    items: [
      { icon: 'checkmark.circle.fill', title: 'Nothing hides under Android buttons', body: 'On Android phones with the three system buttons, the tab pill, mini-player and reciter grid now sit clear above them instead of sliding underneath. The reciter search bar also stands apart from the grid.' },
      { icon: 'location.north.line.fill', title: 'Qibla glides', body: 'The Qibla compass now turns smoothly on Android and iPhone.' },
    ],
  },
  {
    version: '2.32.1',
    title: "What's New",
    intro: 'Android tabs fixed.',
    items: [
      { icon: 'checkmark.circle.fill', title: 'Tabs tap again', body: 'On Android the floating tab pill now responds to every tap — Home, Quran, Ask, Prayer and More all navigate as they should.' },
    ],
  },
  {
    version: '2.32.0',
    title: "What's New",
    intro: 'Android, beautiful like iPhone.',
    items: [
      { icon: 'sparkles', title: 'Android looks like iPhone', body: 'On Android the tabs are now a floating glass pill, headers are centred with a glass back button, and buttons feel like iPhone — no more plain Material bars. iPhone is unchanged.' },
    ],
  },
  {
    version: '2.31.0',
    title: "What's New",
    intro: 'Only your playlists.',
    items: [
      { icon: 'music.note.list', title: 'No premade playlists', body: 'Ready-made playlists are gone. Your Playlists holds only playlists you create yourself — your surahs, your order, your picture.' },
      { icon: 'person.2.fill', title: 'More real faces', body: 'Seven more reciters now show their real face, found with a free licence and credited. Where no freely-shareable portrait exists, we keep unique artwork rather than use a photo we have no right to share.' },
    ],
  },
  {
    version: '2.30.1',
    title: "What's New",
    intro: 'Small fix, clear edges.',
    items: [
      { icon: 'checkmark.circle.fill', title: 'Streak text fits', body: 'The daily goal and streak line on Home now wraps inside the screen instead of clipping at the right edge.' },
    ],
  },
  {
    version: '2.30.0',
    title: "What's New",
    intro: 'Your Playlists, plain and clear.',
    items: [
      { icon: 'music.note.list', title: 'Your Playlists', body: 'Your Playlists is only playlists you create. Nothing premade — your surahs, your order, your picture.' },
      { icon: 'person.2.fill', title: '97 reciters, every one pictured', body: 'The reciter library grew from 41 to 97 voices, each with a picture and no duplicates. Voices with a freely-shareable portrait show their real face; the rest have unique artwork. Some voices are whole-surah recordings and are labelled Whole surah.' },
      { icon: 'play.circle.fill', title: 'Mini-player stays out of the way', body: 'The mini-player no longer covers buttons on sign-in or sign-up, and every screen now has room to scroll clear of it.' },
      { icon: 'chevron.left', title: 'Native back button', body: 'Back is the real native header button everywhere — no custom pill.' },
    ],
  },
  {
    version: '2.29.0',
    title: "What's New",
    intro: 'Playlists, clearer.',
    items: [
      { icon: 'person.crop.circle.fill', title: 'See your reciter', body: 'Your playlist now shows the reciter\u2019s face beside their name, not a generic person icon.' },
      { icon: 'music.note.list', title: 'Clear Add and Play', body: 'Adding surahs is a clear labelled button, and every surah row has a labelled Play button so it is obvious what tapping does.' },
      { icon: 'checkmark.circle.fill', title: 'No ghosting title', body: 'Renaming a playlist no longer makes the header title double or overlap while you type.' },
    ],
  },
  {
    version: '2.28.0',
    title: "What's New",
    intro: 'Clean, exact navigation.',
    items: [
      { icon: 'checkmark.circle.fill', title: 'No more ghosting screens', body: 'Moving between Profile, More and Edit Profile is now a clean native slide \u2014 no doubled or overlapping text while screens change.' },
      { icon: 'mappin.and.ellipse', title: 'Rows take you to the exact place', body: 'Tapping Appearance, Translation, Reciter or Prayer location in Profile now opens More scrolled to that exact section, highlighted, so you can see where it lives.' },
    ],
  },
  {
    version: '2.27.0',
    title: "What's New",
    intro: 'Your playlists, your way.',
    items: [
      { icon: 'music.note.list', title: 'Playlists you can adjust', body: 'Create your own playlists and adjust everything \u2014 title, description, cover picture, colour, icon, reciter, surahs, ayah ranges and order. Play or shuffle with the native player, and your playlists sync with your account.' },
      { icon: 'checkmark.circle.fill', title: 'Numbers stay sharp', body: 'Tapping a card or counter no longer makes numbers and text blurry \u2014 press feedback is a gentle highlight only, and counters like the adhkar 3/3 stay crystal clear.' },
    ],
  },
  {
    version: '2.26.0',
    title: "What's New",
    intro: 'A warmer welcome.',
    items: [
      { icon: 'person.crop.circle.fill', title: 'Beautiful sign-in pages', body: 'Sign in, sign up and verification now match the rest of ALQIRAA \u2014 the emerald hero, your logo, colourful icons and grouped cards, in every app language. Continuing without an account is unchanged: the full app, free.' },
    ],
  },
  {
    version: '2.25.0',
    title: "What's New",
    intro: 'Prayer names, in full.',
    items: [
      { icon: 'clock.fill', title: 'No more cut-off prayer names', body: 'Sunrise, Jumu\u2018ah and Maghrib now show in full on the Prayer screen, with the Arabic name on its own line so its letters never split \u2014 in every app language.' },
    ],
  },
  {
    version: '2.24.0',
    title: "What's New",
    intro: 'Soomaali waa halkan — Somali is here.',
    items: [
      { icon: 'globe', title: 'Somali, the whole app', body: 'Choose Soomaali and everything follows — every screen, settings, calculation methods, policies, errors and prayer notifications, just like the other languages. More → Appearance → App language.' },
    ],
  },
  {
    version: '2.23.0',
    title: "What's New",
    intro: 'The whole app, in your language.',
    items: [
      { icon: 'globe', title: 'Full app language', body: 'Choose Arabic, Urdu, French, Spanish, Turkish, Indonesian or Malay and everything follows — every screen, settings, calculation methods, policies, errors and prayer notifications. Arabic and Urdu read right-to-left. More → Appearance → App language.' },
    ],
  },
  {
    version: '2.22.0',
    title: "What's New",
    intro: 'Everything checked, everything smoother.',
    items: [
      { icon: 'checkmark.shield.fill', title: 'A full functionality pass', body: 'Every screen and control was audited and the rough edges fixed: no flicker when screens open, the Play whole surah button stays while playing, switching reciter back cancels cleanly, search answers instantly, and sign-out, clearing data and prayer alerts are safer than ever.' },
    ],
  },
  {
    version: '2.21.0',
    title: "What's New",
    intro: 'Switching reciter, seamlessly.',
    items: [
      { icon: 'waveform', title: 'No more stall when you switch voice', body: 'Pick a different reciter mid-surah and the current voice keeps reciting while the new one quietly gets ready — then it takes over smoothly. No silence, no loading wait, even on a slow connection or short surahs like An-Naas.' },
    ],
  },
  {
    version: '2.20.0',
    title: "What's New",
    intro: 'A calmer Android experience.',
    items: [
      { icon: 'checkmark.shield.fill', title: 'No more lock-screen error', body: 'On Android the “Failed to activate lock screen controls” message is gone for good: lock-screen and background playback now only switch on in the installed store version, where they truly exist, and recitation plays exactly as before.' },
    ],
  },
  {
    version: '2.19.0',
    title: "What's New",
    intro: 'Memorise, download, share — and a more beautiful app.',
    items: [
      { icon: 'graduationcap.fill', title: 'Hifz memorisation plan', body: 'A daily portion at your pace — Juz Amma first or from Al-Faatiha — with revision that returns after 1, 3, 7, 14 and 30 days so nothing you memorise goes stale. Find it on Home and in More.' },
      { icon: 'arrow.down.circle.fill', title: 'Offline packs', body: 'Complete Quran, Juz Amma, Daily essentials, Before sleep, Ramadan nights and Traveller — one tap in Downloads saves text and recitation together, ready for flights and quiet masjids.' },
      { icon: 'hands.sparkles.fill', title: 'A bigger dua library', body: 'Family & children, Work & provision and Gratitude join the library — 16 occasions in all — and you can now search every dua by need: try “debt” or “parents”.' },
      { icon: 'square.and.arrow.up', title: 'Share ayah cards', body: 'Tap any ayah, choose Share card, pick Emerald, Midnight or Ivory, and pass the ayah on beautifully.' },
      { icon: 'app.badge', title: 'Widgets & watch, ready', body: 'Next-prayer Home and Lock Screen widgets, Live Activity and watch timeline are built and syncing — they appear in the installed store version. More → Widgets & watch explains it all honestly.' },
      { icon: 'envelope.badge.fill', title: 'Sign-in that catches typos', body: 'Type gmial.com and ALQIRAA gently offers the fix before the code goes to the wrong inbox. Codes still auto-verify the moment the sixth digit lands.' },
    ],
  },
  {
    version: '2.18.0',
    title: "What's New",
    intro: 'Faster everywhere, on iPhone and Android.',
    items: [
      { icon: 'bolt.fill', title: 'Performance, end to end', body: 'Startup, tab switching, scrolling, the reader, Ask typing, the player and the qibla compass were all audited and lightened: screens you are not looking at stop working, lists recycle further ahead, prayer days are remembered instead of recalculated, and first-launch screens no longer slow down every launch.' },
    ],
  },
  {
    version: '2.17.0',
    title: "What's New",
    intro: 'A clearer adhan, a calmer player.',
    items: [
      { icon: 'speaker.wave.2.fill', title: 'Adhan, beautifully clear', body: 'Every adhan voice was remade from the original recording — stereo, cleaned, fuller and even in volume, with no harsh clipping. Previews in Prayer → Adhan now start the instant you tap.' },
      { icon: 'play.circle.fill', title: 'Player loading, fixed', body: 'No more spinner stuck on the pause button or a clock frozen at 0:00. Loading is a simple label, and if a stream stalls the player quietly retries instead of sitting silent.' },
    ],
  },
  {
    version: '2.16.0',
    title: "What's New",
    intro: 'The adhan, at last.',
    items: [
      { icon: 'speaker.wave.2.fill', title: 'Real adhan voices', body: 'Madinah, Makkah, Beautiful Adhan, Aaqib Azeez and a Fajr dawn voice — choose yours in Prayer → Adhan, hear the full adhan, set volume, and switch each prayer on or off. Fajr can have its own voice.' },
      { icon: 'bell.fill', title: 'Tap the alert, hear it all', body: 'Phones limit alert sounds to 30 seconds, so the alert plays the opening — tap it and the full adhan plays in the app. In Expo Go the alert uses your phone tone for now; the store version sounds the adhan itself.' },
    ],
  },
  {
    version: '2.15.0',
    title: "What's New",
    intro: 'Ask, without the gap — on iPhone too.',
    items: [
      { icon: 'text.bubble.fill', title: 'Ask sits where it should', body: 'On iPhone the message box now rests right above the tabs, and right above the keyboard while you type — the big empty gap underneath it is gone, same as Android.' },
    ],
  },
  {
    version: '2.14.0',
    title: "What's New",
    intro: 'Faster on Android. Ask, without the gap.',
    items: [
      { icon: 'bolt.fill', title: 'Android, much smoother', body: 'Scrolling, lists and the qibla compass are lighter on Android, and typing in Ask no longer lags behind your fingers.' },
      { icon: 'text.bubble.fill', title: 'Ask sits where it should', body: 'The message box now rests right above the tabs, and right above the keyboard while you type — no more big empty gap underneath it.' },
    ],
  },
  {
    version: '2.13.0',
    title: "What's New",
    intro: 'Accurate wherever you are. Reminders that are yours.',
    items: [
      { icon: 'globe', title: 'Worldwide location sync', body: 'Enter any city or use your location: prayer times in that place’s own timezone, the calculation method most masjids there use, qibla, nearby masjids and halal places, Ramadan suhoor/iftar and the Hijri date all follow the same place — even after a flight.' },
      { icon: 'bell.badge.fill', title: 'My reminders', body: 'Set your own reminders by clock or by prayer — “10 min before Fajr”, “after Maghrib”, morning adhkar, a nightly Quran goal, Al-Kahf on Fridays. Daily, weekdays or weekly, real notifications, rescheduled when you travel.' },
    ],
  },
  {
    version: '2.12.0',
    title: "What's New",
    intro: 'Tabs, back to normal.',
    items: [
      { icon: 'house.fill', title: 'All five tabs, always', body: 'The tab bar no longer shrinks away while you scroll. Home, Quran, Ask, Prayer and More stay visible, exactly where you expect them.' },
    ],
  },
  {
    version: '2.11.0',
    title: "What's New",
    intro: 'One clean player bar. Search that tries harder.',
    items: [
      { icon: 'play.circle.fill', title: 'One player bar, everywhere', body: 'The double stacked bars in the reader are gone for good — one bar controls your recitation wherever it started, and it keeps playing when you move around. Only the X stops it.' },
      { icon: 'magnifyingglass', title: 'Rough spelling still finds it', body: 'Search is more forgiving: type a surah badly and the closest matches appear with “Did you mean…?” instead of an empty screen.' },
    ],
  },
  {
    version: '2.10.0',
    title: "What's New",
    intro: 'Search that understands you.',
    items: [
      { icon: 'magnifyingglass', title: 'Spelling does not need to be exact', body: 'Type a surah how it sounds — kaf, yasin, baqarah — and ALQIRAA finds it, with a “Did you mean…?” when it is guessing. References work too: try “kaf 10”.' },
      { icon: 'person.2.fill', title: 'Reciters, forgiving too', body: 'Mishari, Sudais, Dosari — rough spellings find the right sheikh. Hadith and 99 Names search forgive typos the same way.' },
    ],
  },
  {
    version: '2.9.0',
    title: "What's New",
    intro: 'Direction you can trust. Recitation that flows.',
    items: [
      { icon: 'location.north.line.fill', title: 'Qibla, recalculated', body: 'Every direction checked again — true-north heading, declination, tilt compensation and calibration — so the arrow points where you actually pray.' },
      { icon: 'play.circle.fill', title: 'Continuous recitation', body: 'Ayahs now flow into each other like one track, carry on into the next surah, and keep playing when you leave the reader. Only the X stops it.' },
      { icon: 'book.pages.fill', title: 'Mushaf, unclipped', body: 'Page text no longer cuts off at the edges or bottom, the highlight is softer, and one clean player bar replaces the double stack.' },
    ],
  },
  {
    version: '2.8.0',
    title: "What's New",
    intro: 'No duplicates. Every sheikh, once.',
    items: [
      { icon: 'person.2.fill', title: 'One entry per reciter', body: 'Al-Husary, Al-Minshawi and Abdul Basit appeared more than once for their different styles. Now each reciter appears once — 41 reciters, 46 voices — and you pick Murattal, Mujawwad or Muallim inside their entry.' },
      { icon: 'camera.fill', title: 'More real portraits', body: 'We searched hard for a real, freely-shareable portrait of every reciter and added every one that exists. Where no such photo exists, unique artwork stands in — we will not use a photo we have no right to share.' },
    ],
  },
  {
    version: '2.7.0',
    title: "What's New",
    intro: 'Every voice has a face. Every sound, richer.',
    items: [
      { icon: 'person.2.fill', title: 'All 46, pictured', body: 'Every reciter now has their own picture — a real portrait where one can be shared freely, and unique designed artwork for everyone else. No two look alike.' },
      { icon: 'speaker.wave.2.fill', title: 'Richer sound', body: 'Several beloved voices now stream at higher quality, with steady loudness and no distortion when you switch reciters.' },
      { icon: 'bolt.fill', title: 'Silky smooth', body: 'Scrolling and animation are tuned for high-refresh displays, so everything glides.' },
    ],
  },
  {
    version: '2.6.0',
    title: "What's New",
    intro: 'Every screen, redesigned with a human touch.',
    items: [
      { icon: 'sparkles', title: 'A new feel everywhere', body: 'Every screen has been redesigned — warmer, roomier, more alive, and still instant.' },
      { icon: 'person.2.fill', title: 'Faces that show', body: 'Reciter portraits load properly now, and All 46 opens the full reciter list.' },
      { icon: 'location.north.line.fill', title: 'Clearer Qibla', body: 'A bigger Kaaba marker and clearer turn guidance, so you can face the Qibla with confidence.' },
    ],
  },
  {
    version: '2.5.0',
    title: "What's New",
    intro: 'Warmer, livelier, more human.',
    items: [
      { icon: 'heart.fill', title: 'A warmer welcome', body: 'Home now greets you by name with a gentle line that changes every day.' },
      { icon: 'person.2.fill', title: 'Voices you love', body: 'Your reciters\' faces are right on Home — tap a face and listen straight away.' },
      { icon: 'flame.fill', title: 'Streaks worth keeping', body: 'Your daily goal and reading streak now celebrate you properly.' },
    ],
  },
  {
    version: '2.4.0',
    title: "What's New",
    intro: 'Calmer, faster, more native.',
    items: [
      { icon: 'bolt.fill', title: 'Instant screens', body: 'No more staggered fade-ins — every screen is simply there, like the apps you already use.' },
      { icon: 'checkmark.circle.fill', title: 'Grouped home', body: 'Continue reading, Adhkar and Ask now sit in one clean list instead of stacked cards.' },
    ],
  },
  {
    version: '2.3.0',
    title: "What's New",
    intro: 'Built like a professional team built it.',
    items: [
      { icon: 'bolt.fill', title: 'Native speed', body: 'Buttons and entrances now animate on the phone\'s graphics thread, and long lists recycle their rows — scrolling stays smooth everywhere.' },
      { icon: 'lock.shield.fill', title: 'Faster, safer storage', body: 'Your settings and bookmarks now live in fast on-device storage, and sign-in stays in the phone\'s secure keychain.' },
    ],
  },
  {
    version: '2.2.1',
    title: "What's New",
    intro: 'Everything you tap does something.',
    items: [
      { icon: 'mic.fill', title: 'Ask by voice', body: 'The mic in Ask really records now — play your voice note back, and in the store build your words become text automatically.' },
      { icon: 'checkmark.circle.fill', title: 'No dead buttons', body: 'We audited every button in the app. Anything that did not do something real was fixed or removed.' },
    ],
  },
  {
    version: '2.2.0',
    title: "What's New",
    intro: 'Faster, stronger, in your language.',
    items: [
      { icon: 'globe', title: '9 app languages', body: 'Use ALQIRAA in English, Arabic, Urdu, French, Spanish, Turkish, Indonesian, Malay or Somali — change it any time in More.' },
      { icon: 'bolt.fill', title: 'Faster everywhere', body: 'Screens you have opened load instantly, lists scroll more smoothly, and the Quran list works even on a first launch with no connection.' },
      { icon: 'arrow.clockwise', title: 'More reliable', body: 'If a connection hiccups, the app quietly tries again instead of showing you an error.' },
    ],
  },
  {
    version: '2.1.1',
    title: "What's New",
    intro: 'Ask has its own home.',
    items: [
      { icon: 'waveform', title: 'Gapless recitation', body: 'Ayahs now flow into each other with no gap, like one continuous reading.' },
      { icon: 'text.bubble.fill', title: 'Ask tab', body: 'Ask ALQIRAA now has its own tab, with topics like Duas, Salah, Fasting, Family and Hardship, sharper answers, and your recent questions kept on your phone.' },
    ],
  },
  {
    version: '2.1.0',
    title: "What's New",
    intro: 'Ask, and see the source.',
    items: [
      { icon: 'waveform', title: '46 reciters, with faces', body: 'Search a much bigger library of voices — murattal, mujawwad and teaching styles — with portraits where licence-safe photos exist and previews for every reciter.' },
      { icon: 'play.circle.fill', title: 'Listen like music', body: 'Whole surahs play continuously as one track with a draggable timeline, elapsed and remaining time, next and previous surah, and a mini-player above the tab bar.' },
      { icon: 'text.bubble.fill', title: 'Ask ALQIRAA', body: 'Ask about a topic, a dua for an occasion, or a verse. Every answer comes from the Quran, hadith, tafsir or duas in the app, with its source shown underneath — never a guess, never a fatwa. Free forever, like everything here.' },
    ],
  },
  {
    version: '2.0.2',
    title: "What's New",
    intro: 'Calmer, cleaner.',
    items: [
      { icon: 'location.north.line.fill', title: 'Qibla that guides you', body: 'A clear gold arrow to the Kaaba and simple instructions — turn left or right, and by how much — until you are facing the Qibla.' },
      { icon: 'moon.stars.fill', title: 'A quieter prayer card', body: 'No more cartoon sun. The prayer card is now simply the sky itself — dawn, day, dusk and night light that shifts with the time, with the next prayer front and centre.' },
    ],
  },
  {
    version: '2.0.0',
    title: "What's New",
    intro: 'A more beautiful ALQIRAA, made for you.',
    items: [
      { icon: 'moon.stars.fill', title: 'Sky that tells the time', body: 'The prayer card shifts from dawn to day to dusk to night, so the time of day reads at a glance.' },
      { icon: 'book.pages.fill', title: 'Tajweed colours', body: 'Coloured letters in the reader to help your pronunciation, with a clear legend.' },
      { icon: 'waveform', title: 'Practise your recitation', body: 'Listen, record yourself, and compare side by side, word by word.' },
      { icon: 'moon.stars.fill', title: 'Ramadan, kids, and nearby places', body: 'Suhoor and iftar countdowns, a joyful kids corner, and mosques and halal food near you.' },
      { icon: 'text.book.closed.fill', title: 'More languages', body: 'Thirty translations and nine tafsirs, all free, like everything in ALQIRAA.' },
    ],
  },
  {
    version: '1.9.0',
    title: "What's New",
    intro: 'More voices, calmer Android.',
    items: [
      {
        icon: 'waveform',
        title: 'Eighteen reciters',
        body: 'Choose from eighteen beloved voices, each with a preview — tap play in More or during setup to hear them first.',
      },
      {
        icon: 'checkmark.circle.fill',
        title: 'Android polish',
        body: 'No more stray system messages while listening, the Continue button sits clear of the list, and setup screens fit properly.',
      },
    ],
  },
  {
    version: '1.8.0',
    title: "What's New",
    intro: 'Our true face, and yours.',
    items: [
      {
        icon: 'sparkles',
        title: 'The ALQIRAA mark',
        body: 'The app icon and opening screen now carry the ALQIRAA emblem exactly as it was designed.',
      },
      {
        icon: 'person.fill',
        title: 'Your picture, up front',
        body: 'Home now shows your own profile picture — or your initials — at the top. Tap it to open your profile.',
      },
    ],
  },
  {
    version: '1.7.0',
    title: "What's New",
    intro: 'Every icon, on every phone — and a smoother compass.',
    items: [
      {
        icon: 'play.fill',
        title: 'Play buttons you can see',
        body: 'Icons now appear properly on Android as well as iPhone — play, pause, bookmarks, tabs, everything.',
      },
      {
        icon: 'location.north.fill',
        title: 'Smoother Qibla compass',
        body: 'The compass turns more smoothly on Android, with the same designs and the same true direction.',
      },
      {
        icon: 'book.fill',
        title: 'Still free, still complete',
        body: 'No ads, no paywall, no account required — everything ALQIRAA has is yours.',
      },
    ],
  },
  {
    version: '1.6.0',
    title: "What's New",
    intro: 'Clearer privacy, plainer words, the same complete ALQIRAA.',
    items: [
      {
        icon: 'lock.shield.fill',
        title: 'Privacy, in plain words',
        body: 'Our privacy policy, terms and credits have been rewritten to say simply what stays on your phone, what an optional account holds, and what is never collected.',
      },
      {
        icon: 'sparkles',
        title: 'Calmer throughout',
        body: 'Wording across the app is simpler and clearer, with the same free, complete ALQIRAA underneath.',
      },
      {
        icon: 'book.fill',
        title: 'Still free, still complete',
        body: 'No ads, no paywall, no account required — everything ALQIRAA has is yours.',
      },
    ],
  }
];

/** The latest release notes (what /whats-new renders). */
export const WHATS_NEW: WhatsNewRelease = WHATS_NEW_RELEASES[0];

/** Numeric dotted-version compare: -1, 0 or 1. */
function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(n => Number(n) || 0);
  const pb = b.split('.').map(n => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * True when an existing (already-onboarded) user has not yet seen the
 * notes for the current version. Brand-new installs return false —
 * onboarding is their introduction, and finishing it marks the current
 * version as seen.
 */
export async function shouldShowWhatsNew(): Promise<boolean> {
  try {
    const [onboarded, seen] = await Promise.all([
      AsyncStorage.getItem(KEYS.onboarded),
      AsyncStorage.getItem(KEYS.whatsNewSeenVersion),
    ]);
    if (!onboarded) return false;
    if (!seen) return true;
    return compareVersions(seen, WHATS_NEW.version) < 0;
  } catch {
    return false;
  }
}

export async function markWhatsNewSeen(version: string = WHATS_NEW.version): Promise<void> {
  try {
    await AsyncStorage.setItem(KEYS.whatsNewSeenVersion, version);
  } catch { /* will simply show again next launch */ }
}
