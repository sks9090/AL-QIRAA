# Widgets, Live Activity, adhan & lock-screen audio — what is real, what needs a build

Prepared 2026-12-25 (v14 area D). Everything here is free: `expo-widgets`
and `@expo/ui` are MIT-licensed Expo packages, no paid service, no server.

## The honest summary

| Feature | Expo Go (today) | Development / store build |
| --- | --- | --- |
| Prayer notifications (per-prayer off/silent/sound, pre-reminder) | ✅ works | ✅ works |
| Adhan as the notification sound | ❌ default tone (Expo Go cannot bundle custom sounds); tap alert → full adhan in-app | ✅ 5 licence-safe voices bundled, ≤29.5s opening per voice |
| Full-length adhan auto-playing at prayer time | ❌ | ❌ on iOS (Apple forbids it — see below); notification plays ≤30s |
| Lock Screen widget (iOS accessory circular/rectangular/inline) | ❌ | ✅ code + config ready, needs first dev build to see it |
| Home-screen widget (iOS small/medium, Android) | ❌ | ✅ code + config ready |
| Live Activity countdown (Lock Screen / Dynamic Island) | ❌ | ✅ code ready; starts when the app is opened within 8h of the next prayer |
| Quran audio on lock screen with play/pause controls | ❌ (gated off, commit 83948f8) | ✅ already wired in the reader + config |

Nothing in this change can break Expo Go: `expo-widgets` is only ever
dynamic-imported behind an Expo Go guard (`widgets/syncPrayerWidget.ts`),
because its native module does not exist in Expo Go and would throw on
import. Verified: `npx tsc --noEmit`, `npx expo config --type public`,
`npx expo prebuild` (in a throwaway copy — generated the
`ExpoWidgetsTarget` extension, App Group entitlement,
`NSSupportsLiveActivities`, Android `PrayerWidgetProvider` receiver),
and Metro bundle exports for iOS and Android all pass. What has **not**
happened yet: an actual EAS/dev build installed on a phone. The widget
has never been seen rendered — that needs Zakaria's build (steps below).

## What was added

- **Packages** (`npx expo install`, SDK 58-matched): `expo-widgets ~58.0.35`,
  `@expo/ui ~58.2.1`. This is Expo's own free widgets library (iOS widgets +
  Live Activities + opt-in Android widgets). The older community route,
  `@bacons/apple-targets` 5.0.0, was checked on npm and rejected: its
  dependencies pin SDK 55-era `@expo/prebuild-config`, a mismatch risk on
  SDK 58, and it would mean hand-written Swift plus a hand-rolled
  ActivityKit bridge. (`expo-apple-targets` does not exist on npm.)
- **`widgets/PrayerWidget.ios.tsx`** — next-prayer widget: home-screen
  small/medium plus all three Lock Screen accessory families. The
  countdown is SwiftUI timer text, so it ticks every second on the Lock
  Screen with no app process running.
- **`widgets/PrayerWidget.android.tsx`** — Android home-screen widget
  (Jetpack Compose). Android has no widget timeline or ticking timer in
  expo-widgets, so it shows next prayer + time and refreshes on every
  app open / settings change. Stock Android has no Lock Screen widgets;
  this is a home-screen widget.
- **`widgets/PrayerLiveActivity.ios.tsx`** — Live Activity with Lock
  Screen banner, Dynamic Island compact/minimal/expanded, ticking
  countdown. No `widgets[]` entry in app.json (expo-widgets registers
  Live Activities at runtime).
- **`widgets/syncPrayerWidget.ts`** — Expo-Go-safe sync: iOS gets a
  12-entry timeline (the widget rolls to the following prayer by itself
  at each prayer time), Android gets a snapshot, and the Live Activity
  is started/updated when the next prayer is within 8 hours (the
  ActivityKit maximum) and ended otherwise. App Group:
  `group.com.wiley.alqiraa`; widget extension bundle id
  `com.wiley.alqiraa.ExpoWidgetsTarget`.
- **`src/notifications.ts`** — every (re)schedule now also syncs the
  widget/Live Activity (even if notifications are off or permission is
  denied — the Lock Screen countdown is not a notification), and each
  prayer has a sound mode: `'adhan'` (default) or `'default'`, read from
  `settings.prayerSounds[prayer]` once a settings UI writes it;
  `settings.adhanEnabled === false` forces the default tone everywhere,
  `settings.liveActivityEnabled === false` disables the Live Activity.
  Pre-reminders always use the default tone, never the adhan.
- **`app.json`** — expo-widgets plugin config (families, initial layouts,
  Android enabled), App Group entitlement, `NSSupportsLiveActivities`,
  `UIBackgroundModes: ["audio"]`, Android foreground-service media
  permissions. Also removed the `RECORD_AUDIO` permission that
  expo-audio/expo-image-picker added by default (`recordAudioAndroid:
  false`, `microphonePermission: false`) — ALQIRAA never records.
- **`eas.json`** — added a `development-device` profile (dev client,
  real device, APK on Android). The existing `development` profile is
  iOS-simulator-only and cannot install on a phone, which is where Lock
  Screen widgets/Live Activities/adhan sound must be tested.

## Adhan audio: licence status (read this before bundling anything)

**Update (v30): five licence-safe recordings ARE bundled** in
`assets/adhan/` (full MP3 + ≤29.5s notification WAV per voice),
catalogued with credits in `src/adhan.ts`, listed in the
expo-notifications plugin `sounds`, `ADHAN_BUNDLED = true`.
Voices: Madinah (ejaz215, CC BY 3.0), Makkah (Seyfula Islam,
CC BY 3.0), Beautiful Adhan (Adam-synagda, CC0), Aaqib Azeez
(Atcovi, CC0), Fajr Malmö (Islamic Center Malmö / Besim Azemi,
CC BY 3.0) — all verified on their Wikimedia Commons file pages
2026-12-25, trimmed and loudness-matched. Settings live in
`app/adhan.tsx` (voice, Fajr voice, per-prayer on/off, volume,
full preview); Android uses one notification channel per voice.
The research notes below are kept for provenance.

Licence-clear candidates were verified on the primary source
(Freesound, checked 2026-12-25), both **CC0 1.0** (public domain
dedication — copy/modify/distribute, even commercially, no permission
or credit required):

1. **"Call Of Prayer – ADHAN – Marrakech.WAV" by Redalemage** —
   https://freesound.org/people/Redalemage/sounds/583206 — Maghrib adhan
   recorded from a café terrace at Jemaa El-Fna, Marrakech; 3:06,
   96 kHz/24-bit stereo WAV, 102 MB. Field recording: expect café/city
   ambience around the call.
2. **"الأذان (Adhan/Call to Prayer)" by sonically_sound** —
   https://freesound.org/people/sonically_sound/sounds/639494 — 4:52.

Why they are not bundled yet: Freesound downloads require a (free)
login, and the recordings could not be auditioned from here, so their
completeness and quality are unverified. Shipping an unheard field
recording as "the adhan" — possibly distant, partial, or with talking
over it — would be worse than the default tone. Zakaria (or whoever
builds) should listen first and pick.

Rejected sources, deliberately: famous muezzin recordings (Mishary
Alafasy, Makkah/Madinah Haramain, aladhan.com downloads, the
`Kiwifu/adhan-mp3` GitHub repo) carry **no verifiable licence** —
"free for Islamic apps" on a repo page is not a licence from the
rights holder. Wikimedia Commons adhan videos are mostly CC BY /
CC BY-SA (usable with attribution/share-alike, but video-derived and
provenance has been questioned on Commons itself). Do not bundle any
of those without a licence you can point to.

### To switch the adhan on (5 minutes, once a recording is chosen)

1. Download the chosen CC0 recording (free Freesound account) and
   **listen to all of it**.
2. Trim/convert to the notification file: the first ≤30 seconds
   (iOS hard cap — longer files are replaced by the default tone),
   mono WAV, e.g. `ffmpeg -i in.wav -t 30 -ac 1 -ar 44100 assets/adhan.wav`.
   Keep the full-length file too if an in-app "play full adhan" button
   is added later.
3. In `app.json`, add `"sounds": ["./assets/adhan.wav"]` to the
   `expo-notifications` plugin entry.
4. In `src/notifications.ts`, set `ADHAN_BUNDLED = true`.
5. Make a **new** development/production build (sounds are baked into
   the binary; an OTA update cannot add them) and test on a real phone.
   Note Android: users who already have the app keep old notification
   channels; the adhan uses its own new `prayer-adhan` channel, so it
   applies cleanly.

### "Full adhan" — the platform truth

- **iOS:** a local notification can play at most 30 seconds of custom
  sound, and iOS will not launch the app in the background at prayer
  time to play the rest. No prayer app on iOS auto-plays a full adhan
  from a killed state; they play the opening takbir/adhan excerpt.
  Full adhan = tap the notification → app plays it in-app (needs a
  small screen/player hook, not in this change's file scope; the
  notification already carries `data: { prayer, adhan: true }`).
- **Android:** longer channel sounds are possible, and a foreground
  service could play the full adhan, but that needs exact-alarm +
  foreground-service policy justification on Google Play and careful
  battery handling. Not wired; the ≤30s file works on both platforms
  today once dropped in.

## Live Activity limits (honest)

- It **starts only while the app is in the foreground** (on app open /
  settings change, when the next prayer is ≤8h away). iOS does not let
  a local notification start a Live Activity, and remote start needs an
  APNs push server — ALQIRAA has no server and this stays free, so
  there is deliberately no push (`enablePushNotifications: false`).
  In practice: open ALQIRAA once during the day and the countdown sits
  on the Lock Screen until that prayer; the accessory widget is the
  always-there surface.
- Users can disable Live Activities per-app in iOS Settings; the sync
  then no-ops silently.
- The countdown text itself needs no updates — SwiftUI ticks it.

## Lock-screen audio controls (Quran recitation)

Already wired in the reader (`app/surah/[id].tsx`, not touched here):
`setAudioModeAsync({ shouldPlayInBackground })` and
`player.setActiveForLockScreen(true, { title, artist, albumTitle })`,
both gated to real builds because Expo Go on Android throws a native
toast. Config side is complete: `expo-audio` plugin
`enableBackgroundPlayback: true`, iOS `UIBackgroundModes: ["audio"]`,
Android `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_MEDIA_PLAYBACK`
permissions and the media-session service the plugin generates
(verified in the prebuild copy). This will simply start working in
the first dev/store build; nothing to configure.

## Exact steps for Zakaria to see the Lock Screen widget

Free route (Android phone): the EAS free tier or a local build both
work; a store build needs the paid developer accounts later.

1. `eas build --profile development-device --platform android`
   (or `--platform ios` with an Apple Developer account for a real
   iPhone; iOS Lock Screen widgets need iOS 16+).
2. Install the build, open ALQIRAA once, set location/prayer settings
   (this syncs the widget timeline).
3. Android: long-press home screen → Widgets → ALQIRAA → "Next Prayer".
   iPhone: long-press Lock Screen → Customize → add the ALQIRAA
   circular/rectangular/inline widget; home-screen widget via the
   usual widget gallery. The Live Activity appears on the Lock Screen
   automatically after opening the app within 8h of a prayer.
4. Adhan sound: follow "To switch the adhan on" above, then rebuild.

## Settings UI still needed (other areas)

`src/notifications.ts` already honours, defensively, three settings
that no screen writes yet: `prayerSounds` (per-prayer adhan/default),
`adhanEnabled`, `liveActivityEnabled`. A settings screen only has to
persist those keys; scheduling, channels, widget and Live Activity
pick them up on the next sync.
