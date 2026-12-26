# ALQIRAA — Store Listing Drafts

Everything below is ready to paste. No submission has been made — that needs
Zakaria's own Apple Developer / Google Play accounts.

## Apple App Store

- **Name:** ALQIRAA — Quran & Hadith
- **Subtitle (30 chars):** Free forever. No ads.
- **Category:** Reference (primary), Education (secondary)
- **Age rating:** 4+ (no objectionable content; religious educational content)
- **Price:** Free, no in-app purchases
- **Keywords (100 chars):** quran,hadith,prayer times,qibla,adhkar,dua,islam,muslim,ramadan,tasbih,hijri,tafsir
- **Promotional text:** The complete Quran, hadith, prayer times and adhkar — everything other apps paywall, free forever. No ads. No tracking.
- **Description:**

ALQIRAA (القراءة — "the reading") is the complete Islamic companion, given freely to the Muslim community. No ads. No paywall. No subscriptions. No tracking. Everything, free forever.

QURAN
• All 114 surahs in beautiful Uthmani Arabic with 30 translations to choose from
• Recitation from 97 reciters (102 voices), ayah-by-ayah and whole-surah — play a verse or the whole surah, with repeat for memorisation
• Word-by-word meanings and transliteration, and 9 tafsirs, word-by-word meanings and transliteration
• Mushaf-style continuous reading and ayah-by-ayah mode, browse by surah or juz, full-text search
• Hifz mode: hide verses and reveal to test recall; bookmarks, last-read, daily goal and streak

HADITH
• Sahih al-Bukhari, Sahih Muslim, Abu Dawud, Tirmidhi, Nasa'i, Ibn Majah, Muwatta Malik, 40 Nawawi and 40 Qudsi — Arabic and English, with references and gradings where provided
• Hadith of the day, search within books, save and share

PRAYER & DAILY LIFE
• Accurate prayer times for your city with your choice of calculation method, live countdown, and optional local reminders
• Qibla compass, Hijri calendar with Ramadan preview, 99 Names of Allah
• Morning & evening adhkar with counters, duas, and a tasbih counter
• Verse of the day, dark emerald and light cream themes, adjustable Arabic font

PRIVATE BY DESIGN
Optional account (never required), no ads, no analytics, no tracking. Prayer times are calculated on-device — your precise location never leaves your phone. Signed out, bookmarks and settings never leave your phone; signed in, they sync to your account and can be deleted in-app. Content is fetched from trusted content providers and cached/downloaded for offline reading. Nearby mosques/halal places send only approximate coordinates to a map provider.

Built by Zakaria, in the spirit of sadaqah jariyah. May it benefit everyone who reads, listens and remembers.

- **Privacy label (App Privacy):** If accounts ship: Contact Info (email) + User Content (bookmarks/notes/settings) linked to user, for app functionality only, no tracking. Location: not collected; approximate coordinates only for nearby places search. Microphone: recitation practice only, on-device. If accounts are disabled in the submitted build: Data Not Collected.
- **Privacy policy URL:** host the in-app Privacy Policy text (app/legal.tsx) at a public URL before submission (e.g. GitHub Pages from the AL-QIRAA repo) and paste that URL.
- **Support URL:** same site/repo issues page.
- **Screenshots needed:** 6.7" and 6.5" iPhone (Home, Reader, Prayer/Qibla, Hadith, Adhkar). Take from a production/preview build; no fake screenshots.

## Google Play

- **Title:** ALQIRAA — Quran & Hadith (Free, No Ads)
- **Short description (80 chars):** Quran, hadith, prayer times & adhkar. Free forever, no ads.
- **Category:** Books & Reference
- **Content rating:** Everyone (religious educational content; complete the IARC questionnaire honestly — no violence, playlists/notes stay private to the user, no sharing of personal data)
- **Price:** Free, no in-app purchases, contains no ads
- **Full description:** use the Apple description above.
- **Data safety form:** Optional account: email + synced user content collected for app functionality, encrypted in transit (HTTPS), deletable in-app (delete account + clear all data). Precise location is used on-device only and not collected/shared. No ads, no tracking, no data sold.
- **Target audience:** 13+ recommended for store-policy simplicity (content itself is suitable for all ages; no data collected from children).

## Publish steps & costs (Zakaria's accounts)

1. **Apple:** enrol in the Apple Developer Program ($99/year) at developer.apple.com. Create the app in App Store Connect with bundle ID `com.wiley.alqiraa`. Fill `eas.json` submit placeholders (Apple ID, ASC app ID, team ID). Then:
   `npx eas build --platform ios --profile production` and `npx eas submit --platform ios`.
2. **Google Play:** register a Play Console account ($25 one-time). Create the app with package `com.wiley.alqiraa`, complete Data Safety + content rating, add a service-account key for EAS submit (path in eas.json), then:
   `npx eas build --platform android --profile production` and `npx eas submit --platform android`.
3. Host the privacy policy publicly and link it in both listings.
4. EAS cloud builds have a free tier with monthly limits; local builds are also possible with Xcode/Android Studio. No other costs: all data APIs are free.


Requires Android 7 or newer, or iOS 16.4 or newer. Supports phones, tablets/iPad, desktop web and TV-sized displays.
