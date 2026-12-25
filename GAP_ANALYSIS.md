# ALQIRAA — Comparative Gap Analysis

**Date:** 25 Dec 2026 · **Scope:** research only, no code changed for this report.
**References studied:** Quran.com, Muslim Pro, Pillars, Athan (Islamic Finder; Athan Pro noted where it differs), Tarteel, Quranly — App Store / Google Play listings, official feature pages, review/complaint summaries, and store screenshots (downloaded and visually inspected: 14 images across the six apps).
**Mandate applied:** copy the best patterns, beat them by being free with no ads/paywall/tracking, zero AI slop.

> **Snapshot warning:** the codebase was being edited in parallel during this study (file line counts grew between reads on 2026-12-25 ~02:00 UTC). Inventory below is accurate to that snapshot; re-verify any single claim before acting on it.

---

## 0. Executive verdict

ALQIRAA is **already broader than most references** — it is the only one of the seven that combines Quran reader + prayer + qibla + adhkar + hadith library + 99 Names + Hijri calendar + tasbih, free, with no account. Muslim Pro/Athan match that breadth but paywall/ads it; Quran.com, Pillars, Tarteel, Quranly are each deep in **one** job and absent elsewhere.

ALQIRAA is **shallower than the best-in-class at every single job**:

| Job | Best reference | ALQIRAA today |
|---|---|---|
| Reading/study | Quran.com (100+ translations, ~20 tafsirs, notes/highlights/collections, sync) | 5 English translations, 1 tafsir, flat bookmarks |
| Prayer | Pillars (on-device calc, per-prayer alerts, tracker, widgets/Live Activities, mosque times) | API times, one global toggle, no tracker, no widgets |
| Hifz | Tarteel (AI listens, word-level mistake detection, mistake history, analytics) | Hide/reveal + repeat ×1–5 only |
| Habit | Quranly (adaptive goal, verses/pages/time/hasanat, challenges) | Static goal, streak that counts opening a surah |
| Breadth/utility | Muslim Pro / Athan (duas library, fasting, finders, guides, stories) | Thin adhkar (18 entries), no duas library, no fasting |

**The winning strategy is not more features.** It is: (1) make prayer *trustworthy* (on-device calculation, correct madhab/high-latitude handling, per-prayer adhan alerts that actually fire), (2) make the reader *a real mushaf + study tool* (page mode, gapless/background audio with range repeat + speed, notes/highlights, more translations/tafsirs, true offline), (3) make habit/hifz *honest* (reading actually measured, spaced repetition, mistake log), and (4) ship the glanceable surfaces everyone else has (widgets, Live Activity). Everything else is P2.

**Positioning sentence ALQIRAA can own and none of them can:** *"Everything Muslim Pro charges for and Pillars/Tarteel/Quranly each do one of — free, ad-free, no account, works offline, your location never leaves the phone."* That last clause is currently **false** (see P0-1) and must be made true before it is marketed.

---

## 1. ALQIRAA today — inventory vs reality

Stack: Expo SDK 58 / RN 0.88 / React 19.3 / TS strict, expo-router NativeTabs (Home · Quran · Prayer · Adhkar · More), Amiri for Arabic, light cream `#FAF8F3` + deep green `#0B6B4F`, dark green-black theme. Data: AlQuran Cloud (text/translation/audio), Quran.com API (word-by-word, tafsir), Aladhan (prayer/Hijri/qibla/99 Names), fawazahmed0 hadith-api via jsDelivr. AsyncStorage cache-first with stale fallback. No accounts/analytics/ads — true in code.

### What genuinely exists
- **Home:** Hijri+Gregorian date, next-prayer countdown, verse of the day (30-verse rotation), hadith of the day (40 Nawawi rotation), continue reading, khatmah %, daily goal + streak.
- **Quran list:** 114 surahs, Surah/Juz/Search segmented control, translation full-text search (highlighted matches, capped 60), bookmark dots.
- **Reader:** Uthmani Arabic + 1 of 5 English translations, ayah view + "mushaf" view, word-by-word + transliteration sheet, Tafsir Ibn Kathir (abridged), per-ayah and chained surah audio (5 reciters), repeat ×1–5, hide/reveal hifz, bookmarks, share/copy, font-size controls, last-read, playing-ayah highlight + auto-scroll, floating control bar.
- **Hadith:** 9 collections (Bukhari, Muslim, Abu Dawud, Tirmidhi, Nasa'i, Ibn Majah, Muwatta, 40 Nawawi, 40 Qudsi), Arabic+English by book, in-book search, gradings where provided, save/share.
- **Prayer:** today + tomorrow, next-prayer hero + countdown, optional local notifications (next 7 days), live qibla compass (magnetometer, alignment haptic), GPS location sync with manual city fallback, 7 calculation methods.
- **Adhkar/tasbih:** morning/evening/duas with Arabic, transliteration, translation, source, tap counters, progress; standalone tasbih.
- **More:** bookmarks, translation/reciter pickers, city/method, light/dark, daily goal, 99 Names, Hijri calendar, legal/credits, clear-all-data.
- **Onboarding:** welcome, location (GPS or city/country), translation, reciter. Error boundary, skeletons, empty/error states, accessibility labels, haptics throughout.

### Partial / misleading (the honest list)
1. **"Mushaf mode" is not a mushaf.** It is justified flowing text in a rounded card — no 604-page Madani pagination, no 15-line page, no page numbers, no juz/hizb markers in-flow. Anyone who memorised from a printed mushaf (visual memory is page-anchored) will feel this instantly. Quran.com's screenshot is a real mushaf page.
2. **Offline = "whatever you already opened."** No bundled Quran text, no download manager, no offline audio. First launch offline = empty app. Muslim Pro paywalls offline; Quran.com/Tarteel/Quranly ship it free — ALQIRAA must beat the paywall, not match the absence.
3. **Prayer times require network + send coordinates to Aladhan.** Pillars' entire brand is on-device calculation; ALQIRAA currently leaks precise GPS to a third-party API on every refresh, contradicting its own privacy pitch. Also: no Hanafi Asr (school) setting, no high-latitude rule, no per-prayer minute adjustments, only 7 of ~23 methods, no mosque/iqama times.
4. **Notifications are the weakest link.** One global on/off, default notification sound (no adhan, not even partial), no per-prayer control, no pre-prayer reminder, no Fajr alarm, scheduled only 7 days and only re-scheduled on toggle/refresh — and `schedulePrayerNotifications(city, country, method)` schedules by **city**, ignoring GPS coords even when location sync is on. If the user travels and doesn't open the app, alerts are wrong or stop after a week. This is the #1 complaint category for every competitor; ALQIRAA is currently worse than all of them.
5. **Audio is per-ayah MP3 chaining.** Audible gaps between ayahs, no gapless chapter audio, no playback speed, no A–B/range repeat (repeat applies per ayah, max ×5, no ∞), no background playback config (`shouldPlayInBackground` never set), no lock-screen/Now Playing controls, no sleep timer, no reciter switch from the player, no word-level highlight sync. Tarteel/Quran.com both do word-follow; Quran.com Android advertises gapless audio.
6. **Streak/goal is gameable and therefore meaningless.** `markRead(1)` fires when a surah is opened; read-today counts opens, not ayahs read/listened. Quranly's whole product is credible measurement (verses/pages/time); a fake streak is worse than none — users notice.
7. **Bookmarks are a flat list.** `Bookmark.note` exists in the type but there is no UI for notes, no collections/tags/folders, no highlights, no search/sort/export. Quran.com users complain their tag system is unintuitive — the bar to beat is low, but ALQIRAA is below it.
8. **Search is translation-only, English-only, 60-result cap, no Arabic search, no transliteration search, no root/word search, no filters (surah/juz), no recent searches, no "2:255" reference jump.** Quran.com searches by topic/keyword across translations; Athan advertises word/surah/ayah lookup.
9. **Adhkar is 18 entries total** (6 morning / 6 evening / 6 duas) vs Hisnul Muslim's ~130 chapters that Muslim Pro (132 dua chapters) and Athan ship. No after-prayer adhkar set, no situational duas (travel, illness, etc.), counts not persisted across sessions/days, no reminders.
10. **Settings depth is thin:** no system-theme follow (light/dark manual only), no Arabic font choice (Amiri only; no Indo-Pak/Naskh/tajweed-coloured), no translation font/line-height, no 12/24h toggle, no transliteration toggle in reader (only in sheet), no second translation side-by-side (Quranly added dual translation), no data export/import/backup, no app language/i18n at all (English UI, English translations only — excludes most of the ummah).
11. **Defaults are hardcoded to Dublin, Ireland / MWL** if onboarding is skipped; onboarding asks city as free text (typos = wrong times silently) instead of a place picker with confirmation map/coords.
12. **No glanceable surfaces:** no widgets, no Live Activity, no watch app, no shortcuts/app intents, no deep-link handling beyond scheme declaration.
13. **Accessibility is labels-only:** no Dynamic Type scaling strategy (fixed font sizes everywhere), no VoiceOver rotor/custom actions for ayahs, no reduce-motion respect, no dyslexia-friendly font option (Quran.com reviewers explicitly praise theirs), tap targets on ayah actions rely on hitSlop.

---

## 2. Per-app teardown

### 2.1 Quran.com — the free reader standard
- **Positioning:** waqf/nonprofit (Quran Foundation), free, ad-free, no IAP; web + iOS + Android; recently added Quran ID account sync (bookmarks/collections/highlights/notes/progress) on iPhone. Sources: https://quran.com/about-us · https://apps.apple.com/kz/app/quran-by-quran-com-%D9%82%D8%B1%D8%A2%D9%86/id1118663303 · https://play.google.com/store/apps/details?id=com.quran.labs.androidquran&feature=apps_topselling_free
- **Standout:** real Madani mushaf pages (screenshot: ornate surah plate, 15-line page, ayah medallions), 100+ translations / ~20 tafsirs (web), word-by-word meaning + audio follow-along highlighting, gapless audio with repeat (Android), downloadable translations/recitations for offline, notes/highlights/collections, reading goals/plans + streaks (web), learning plans, voice search (web), dyslexic font option, dim-other-ayahs while playing, translation footnotes, two-tap highlight.
- **Design language (screenshots):** plain white, hairline rows, diamond number medallion, English name+meaning left, Arabic + "N Ayahs" right; zero decoration, zero cards. Reader is text-first; chrome disappears. This restraint *is* the brand.
- **Complaints:** bookmark/tag system unintuitive (no folders, tags truncate), sync long missing (now arriving), feature parity gaps between web/iOS/Android (speed control, word-by-word), audio timing cuts/Bismillah repeat bugs, font-size regressions after updates, translation quality disputes, icon change backlash. **No monetisation complaints — there is nothing to buy.** That is the moat ALQIRAA shares and must protect.
- **Copy:** mushaf page fidelity, word-highlight sync, notes/highlights/collections, dual/multiple translations, offline downloads, dim-others focus mode, dyslexia font, footnotes. **Beat:** they have no prayer/adhkar/hadith/habit depth; their tags are beatable with simple collections; goals live on web, not in-app.

### 2.2 Muslim Pro — the cluttered super-app everyone resents and uses
- **Positioning:** "essential Muslim lifestyle app", 160M+ downloads claim, prayer+Quran+qibla+tracker+duas+tasbih+Qalbox streaming+halal/mosque finders+live classes+Umrah booking+AI chatbot (AiDeen)+community (Ummah Pro)+quests. Sources: https://apps.apple.com/us/app/muslim-pro-quran-athan/id388389451?platform=mac · https://play.google.com/store/apps/details?id=com.bitsmedia.android.muslimpro
- **Standout:** breadth, per-prayer custom adhan voices, prayer & fasting tracker with streaks/quests, widgets, Apple Watch/TV, many UI languages, mosque/halal finders, Ramadan suhoor/iftar.
- **Design language (screenshots):** illustrated mosque/sun hero, dense dashboard cards, promo banners ("send to a friend", "what's new"), green/purple promo gradients. Screenshot home screen is ~40% non-worship content. This is the anti-pattern: every card competes with the next prayer.
- **Monetisation complaints (severe, consistent):** Premium $12.99/mo or $34.99/yr; offline Quran, ad-free, widgets, reciters, themes paywalled; free tier has banner/interstitial ads including **casino/credit-card ads next to prayer times**, ads blocking quick checks for minutes, legacy purchasers dumped back to free-with-ads, no family sharing, adhan audio broken/buffering, prayer-time discrepancies, historic location-data scandal (X-Mode SDK, 2020) still cited. Review summaries: "too many ads and expensive subscription" is the top complaint.
- **Copy:** per-prayer adhan choice, fasting tracker, widgets, multi-language UI, mosque finder (later). **Never copy:** ads, quests/gamified worship, streaming/community/booking scope creep, account wall, illustrated promo heroes.

### 2.3 Pillars — the privacy/minimalist prayer specialist
- **Positioning:** free ad-free prayer app born as a reaction to Muslim Pro's data scandal; on-device calculation, no account, location never sent. iPhone/iPad/Watch/Android. Sources: https://thepillarsapp.com/prayer-tracker-app · https://thepillarsapp.com/prayer-notifications · https://apps.apple.com/ca/app/pillars-prayer-times-qibla/id1559086853
- **Standout:** calm single-purpose design; 23 calculation methods, standard/Hanafi Asr, per-prayer adjustments, high-latitude options, local mosque athan/iqama times; per-prayer silent/notification/partial-athan, pre-prayer reminders (Premium), full athan + Fajr Smart Alarm via iOS 26.1 alarm system (Premium), PrayFirst app-blocking (Premium); prayer tracker (on-time/qada, streak badges to 100 days, menstruation pause), fasting tracker with make-up counting; Tahajjud/Duha (middle/last-third) times; Home/Lock Screen widgets + Live Activities (Ramadan suhoor/iftar countdown); Apple Watch (Premium).
- **Design language (screenshots + DESIGN.md observation):** dark navy, one prayer card, huge type, one peach accent, enormous empty space. Widget screenshot: single blue card, next prayer + five times, nothing else. Restraint as luxury.
- **Monetisation complaints:** core genuinely free/ad-free (praised), but Premium is pricey ($11.99–13.99/mo, $49.99–59.99/yr, family ~$88–105) for Watch/themes/full-athan/PrayFirst; recent onboarding questionnaire feels like a premium push and confuses existing users; qibla glitches, widget update/battery complaints, requests for pre-prayer notifications/snooze/monthly tracker view.
- **Copy:** on-device calc + privacy architecture, per-prayer alert modes, tracker with qada + menstruation pause, fasting make-ups, Tahajjud/Duha, widgets/Live Activity, mosque times, onboarding with a clear "skip, use free" path. **Beat:** Pillars has no Quran/hadith/adhkar at all, and charges for full athan/Watch — ALQIRAA gives the whole stack free.

### 2.4 Athan (Islamic Finder) — breadth with a friendlier price, same ad problem
- **Positioning:** all-in-one prayer/Quran/dua with daily goals/tasks/streaks, stories (short videos), Hajj/Umrah guides, menstrual mode, widgets. (Distinct from "Athan Pro" by QuanticApps — dynamic wallpapers, AR qibla, radio, sleep stories, lifetime option; reviewers there complain about two overlapping premium tiers and watch-time bugs.) Sources: https://apps.apple.com/mu/app/athan-prayer-times-dua-azkar/id505858403 · https://appslupa.com/app/athan-prayer-times-dua-azkar/id505858403 · https://apps.apple.com/us/app/athan-pro-muslim-prayer-times/id743843090
- **Standout:** daily goals/tasks (log prayers, listen, tasbih, sadaqah, nafl — customisable), Quran in 45+ translation languages with transliteration toggle + font control + ayah share, dua/athkar library, menstrual mode, prayer widget, guides.
- **Design language (screenshots):** dark teal, card-grid of features ("All Duas / Hajj Journey / Athkar / Quran / Names"), photo-background widgets, bright green promo gradients. Competent but generic; feature-grid home = directory, not a companion.
- **Monetisation complaints:** Premium ~$3.99/mo / $19.99/yr (+ remove-ads $4.99, packs) — cheaper than rivals, billing complaints low (~1.5% of reviews) — but disruptive ads during prayer/Quran reading, subscription restore issues, crashes/freezes in Quran reader, inconsistent qibla, notifications not firing, tracking data disappearing, menstruation consideration gaps.
- **Copy:** customisable daily goals/tasks, menstrual mode, transliteration toggle in reader, guides content model. **Never copy:** stories/video feed, photo widgets, feature-grid home, ads.

### 2.5 Tarteel — the hifz specialist
- **Positioning:** AI Quran memorisation; hide verses, recite, AI follows your voice and reveals words, flags word-level mistakes/skips/tashkeel. Sources: https://appshunter.io/ios/compare-apps/1391009396-6740580512/tarteel-ai-quran-memorization-vs-dawn-and-dusk-dhikr · https://www.nextfor.ai/products/tarteel-ai
- **Standout:** real-time mistake detection, voice search ("Shazam for Quran"), hidden-verse/peek modes, Madani/Indo-Pak scripts, hide ayah markers, smart goals (memorise/revise/read), streaks + heatmap analytics, historical mistake log, unlimited qari listening with follow-along, family plan, free Premium for those who can't afford it (Alim program).
- **Design language (screenshots):** clean light UI, big reciter photo player (music-app pattern: circular artwork, scrubber, skip controls), mic-centric recording screen, playful illustration in marketing only. Player feels like Spotify — familiar, not sacred-kitsch.
- **Monetisation complaints:** flagship mistake detection is Premium (~$12.99/mo, ~$90–99/yr); pricing is the #1 complaint, repeated requests for one-time purchase; detection checks *which words*, not tajweed rules (explicitly requested, absent); false flags when reciting fast/looping; needs mic + stable internet (not offline); freezes on specific ayahs.
- **Copy:** hide/peek/reveal granularity (word-level peek), mistake log, heatmap of weak ayahs, voice search, script choice, hide-markers test mode, music-app player. **Beat:** free, offline-capable hifz loop (repeat/range/spaced repetition) without pretending to do AI tajweed; be honest that speech recognition ≠ a teacher.

### 2.6 Quranly — the habit specialist
- **Positioning:** "habit-building Quran app that works": adaptive goal algorithm increases reading based on performance; tracks verses/pages/time/hasanat; challenges, leaderboards/community, reminders. Sources: https://apps.apple.com/au/app/quran-by-quranly/id1559233786 · https://mwm.ai:443/apps/quran-by-quranly/1559233786
- **Standout:** tiny starting goal (3 verses) that grows, visual progress (week/month/year), hasanat counter, streak with leeway for a missed day, dual translation, auto-next verse, transliteration + tajweed support, clean UI praised in reviews.
- **Design language (screenshots):** lavender/purple, one big daily-goal card ("1/3 — Read Quran" CTA), stat rows beneath. Single-job home screen; nothing else competes.
- **Monetisation complaints (the cautionary tale):** $4.99/mo; the famous "I can't afford it" free path with "this is between you and Allah" guilt copy — reviewers call it judgemental/manipulative; free access later removed/broken ("subscription expired" locking out a 700-day streak, "you shouldn't be here"); streak resets; offline/dark-mode gaps; "beast mode/zombie mode" emoji gamification called inappropriate for Quran. **This is exactly the dark pattern ALQIRAA's free-forever promise must be seen to refuse.**
- **Copy:** adaptive micro-goal, verses/pages/time metrics, streak leeway, dual translation, auto-next. **Never copy:** guilt paywall, leaderboards, beast-mode gamification, account-gated streaks. Hasanat counting: use with care — motivating for some, theologically glib for others; make it optional/off by default if included.


---

## 3. Feature matrix (● have · ◐ partial · ○ missing)

| Feature | ALQIRAA | Quran.com | Muslim Pro | Pillars | Athan | Tarteel | Quranly |
|---|---|---|---|---|---|---|---|
| Mushaf page mode (604pp) | ○ flowing text | ● | ◐ | ○ no Quran | ◐ | ● Madani/Indo-Pak | ◐ |
| Ayah-by-ayah reader | ● | ● | ● | ○ | ● | ● | ● |
| Translations (count/langs) | ◐ 5 EN | ● 100+/60 langs | ● many | ○ | ● 45+ langs | ◐ | ◐ dual |
| Tafsir | ◐ 1 | ● ~20 | ◐ | ○ | ◐ | ○ | ○ |
| Word-by-word + translit | ◐ sheet only | ● inline+audio | ◐ | ○ | ◐ translit | ○ | ◐ |
| Tajweed colouring | ○ | ◐ | ◐ premium | ○ | ◐ | ○ | ◐ |
| Gapless audio | ○ per-ayah | ● Android | ◐ | ○ | ◐ | ● | ◐ |
| Word highlight sync | ○ | ● | ◐ | ○ | ○ | ● follow | ○ |
| Speed control | ○ | ◐ | ● | ○ | ◐ | ● | ● |
| Range/A–B repeat, ∞ | ◐ ×1–5/ayah | ● | ● | ○ | ◐ | ● | ◐ |
| Background + lock-screen audio | ○ | ● | ● | ○ | ● | ● | ● |
| Offline text/audio downloads | ○ cache-only | ● free | ◐ premium | ● calc | ◐ | ◐ | ◐ |
| Bookmarks | ● flat | ● | ● | ○ | ● | ● | ● |
| Notes / highlights / collections | ○ | ● | ◐ | ○ | ○ | ○ | ○ |
| Search (Arabic/topic/ref) | ◐ EN translation | ● | ● | ○ | ● | ● voice | ◐ |
| Hifz hide/reveal | ◐ ayah-level | ◐ | ◐ | ○ | ○ | ● word-level | ○ |
| AI mistake detection | ○ | ○ | ○ | ○ | ○ | ● premium | ○ |
| Mistake log / SRS revision | ○ | ○ | ○ | ○ | ○ | ● premium | ○ |
| Reading goals/streak (honest) | ◐ gameable | ◐ web | ● quests | ○ | ● tasks | ● | ● adaptive |
| Prayer times | ● API | ○ | ● | ● on-device | ● | ○ | ○ |
| Madhab Asr / high-lat / adjustments | ○ | ○ | ● | ● | ● | ○ | ○ |
| Mosque/iqama times | ○ | ○ | ◐ finder | ● beta | ○ | ○ | ○ |
| Per-prayer alerts / adhan sound | ○ global, default sound | ○ | ● custom voices | ● modes | ● | ○ | ○ |
| Full adhan / Fajr alarm | ○ | ○ | ◐ | ● premium iOS26 | ◐ | ○ | ○ |
| Prayer tracker (qada, menses pause) | ○ | ○ | ● | ● | ● | ○ | ○ |
| Fasting tracker / Ramadan mode | ○ | ○ | ● | ● | ● | ○ | ○ |
| Qibla compass | ● | ○ | ● | ● | ● | ○ | ○ |
| Adhkar / duas library | ◐ 18 entries | ○ | ● 132 ch. | ○ | ● | ○ | ○ |
| Hadith library | ● 9 collections | ○ | ◐ | ○ | ◐ daily | ○ | ○ |
| 99 Names / Hijri calendar | ● / ● | ○ | ● | ◐ | ● | ○ | ○ |
| Widgets / Live Activities | ○ | ○ | ● premium | ● | ● | ○ | ○ |
| Watch app | ○ | ○ | ● | ● premium | ◐ | ○ | ○ |
| Accounts / cross-device sync | ○ none | ● Quran ID | ● | ○ none | ● | ● | ● |
| Ads / paywall | **none** | **none** | ads + $34.99/yr | premium $49.99/yr | ads + $19.99/yr | premium ~$99/yr | $4.99/mo + guilt gate |
| UI languages | EN only | 15 | many | 8 | many | several | limited |

Reading the matrix: ALQIRAA's column is the widest; every ◐/○ in a row where a rival has ● is a user who keeps that rival installed. The goal is not to delete rivals by breadth — it is to make each ALQIRAA ◐ into a ● that is *free*, so the rival's paywall becomes indefensible.

---

## 4. Prioritised gap list

Effort: S ≤1 day · M ≤1 week · L >1 week. Feasibility states Expo Go vs dev-build/native/paid explicitly. **Nothing below requires a paid API.** The only paid items in the whole roadmap are Apple/Google developer accounts (already known) — everything else is free APIs, bundled data, or on-device.

### P0 — trust-breakers (fix before any store submission)

**P0-1. On-device prayer calculation; stop sending GPS to Aladhan.**
Why: privacy is the #1 switch reason in this category (Pillars exists because of it); current design contradicts ALQIRAA's own promise and breaks offline/travel. How: bundle `adhan` JS library (MIT, high-precision, 13 methods, qibla, Sunnah times) — pure JS, works in Expo Go. Keep Aladhan only as optional Hijri/calendar fallback or drop entirely. https://github.com/batoulapps/adhan-js · Effort **M**.

**P0-2. Prayer settings depth: Hanafi Asr, all methods, high-latitude rule, per-prayer minute adjustments, 12/24h.**
Why: wrong Asr for Hanafis = app deleted; high-latitude (UK/Europe summer Fajr/Isha) is where "inaccurate prayer times" reviews come from; mosque-matching adjustments are how users reconcile app vs local timetable. How: `adhan` params + Aladhan `school`/`tune`/`latitudeAdjustmentMethod` equivalents if API kept (https://aladhan.com/calculation-methods). Expo Go ✓. Effort **M**.

**P0-3. Notification system rebuild: per-prayer mode (off / silent / notification / partial adhan), pre-prayer reminder (5/10/15/30m), schedule 30+ days from on-device calc, reschedule on location/method/timezone change and on app open, use GPS coords not city string.**
Why: alerts that don't fire / fire wrong is the top complaint for Athan, Muslim Pro, Pillars alike; current 7-day city-based schedule fails travellers silently. How: expo-notifications local scheduling; partial adhan = bundled ≤30s `.wav` via config plugin (iOS hard limit: longer = default sound plays) + Android notification channel per mode. Custom sound needs a **dev build** to verify (plugin doesn't apply in Expo Go); scheduling logic itself works in Expo Go. https://www.applaunchclub.co/blog/how-to-add-custom-notification-sounds-to-your-expo-app · Effort **M**.

**P0-4. Bundled offline Quran + download manager.**
Why: "offline" is paywalled by Muslim Pro and free in Quran.com — ALQIRAA must be free *and* real. First-launch-offline currently = broken app; plane/masjid-basement use is core. How: bundle Uthmani text + 1–2 translations + surah metadata as JSON/SQLite (~2–5 MB compressed, Tanzil/AlQuran Cloud data, check licence/attribution); optional per-surah/per-reciter audio downloads via expo-file-system with storage management screen. Expo Go ✓ (file-system included). Effort **M–L**.

**P0-5. Real audio player: gapless chapter audio, background playback, lock-screen controls, speed (0.5–2×), range repeat (from–to ayah, repeat count incl. ∞, repeat delay), sleep timer, reciter switch in-player.**
Why: listening is half the product; per-ayah chaining with gaps + dying on lock is immediately felt vs Tarteel/Quran.com. How: Quran.com API chapter recitations + segment timings (free v4; note newer Quran Foundation API needs OAuth/backend — legacy `api.quran.com/api/v4` is free/no-auth but "transitioning", so cache aggressively and keep AlQuran Cloud fallback) https://github.com/moka-apps/noor-mobile/blob/HEAD/research/noor-web-archive/quran-api-research.md · Background/lock-screen: expo-audio config plugin `enableBackgroundPlayback` + `setAudioModeAsync({shouldPlayInBackground:true, interruptionMode:'doNotMix'})` + `player.setActiveForLockScreen(...)` — **dev build required to test/ship; Expo Go will not show it** https://www.applaunchclub.co/blog/how-to-add-audio-to-your-expo-app · Effort **L**.

**P0-6. Honest reading measurement.**
Why: streak/goal credibility is Quranly's whole moat; counting surah-opens as reading is detectable slop. How: count ayahs actually scrolled into view (viewability) + ayahs listened to completion; daily goal in ayahs *or* minutes *or* pages; streak with one-day leeway (Quranly) and no punishment copy. Expo Go ✓. Effort **M**.

**P0-7. Place picker instead of free-text city; confirm location on a map/coords readout; travel mode (auto-update on significant location change, with permission copy).**
Why: typo'd city = silently wrong prayer times; Dublin default is a slop tell for every non-Irish user. How: expo-location reverse geocode (already used) + bundled city dataset search (offline, free) or Aladhan city search; show "times for X (lat, lon) · method Y" provenance line on Prayer screen like Pillars. Expo Go ✓. Effort **M**.

### P1 — best-in-class parity (the "100× better" layer)

**P1-1. True mushaf page mode:** 604-page Madani pagination, page swipe (RTL), page/juz/hizb/rubʿ markers, tap-ayah menu, page bookmark, landscape two-page on tablet. How: page-boundary metadata (Tanzil, CC BY) + reflowed text per page first (S–M); QCF per-page glyph fonts for facsimile fidelity later — **licensing is the blocker, not tech** (604 fonts ~46–188 MB, KFGQPC terms need verification before bundling/redistribution) https://github.com/ahmedhagag1/muslim-companion/blob/HEAD/docs/MUSHAF_RESEARCH.md · Expo Go ✓ for reflow; font download manager for QCF. Effort **L**.

**P1-2. Word-by-word follow-along highlighting + tap-word meaning inline** (not just sheet). How: Quran.com API words + audio segments (see P0-5). Expo Go ✓. Effort **M**.

**P1-3. Notes, highlights (multi-colour), collections** replacing flat bookmarks; search/sort/export (JSON/share sheet). Beat Quran.com's complained-about tags with simple named collections. Expo Go ✓ (AsyncStorage/SQLite). Effort **M**.

**P1-4. Translations/tafsirs expansion:** language picker, 20+ translations across major languages (Urdu, Indonesian, Turkish, French, Spanish, Bengali, Malay…), 3–5 tafsirs (Ibn Kathir, Ma'arif, Jalalayn, Sa'di…), dual-translation view, translation footnotes. How: Quran.com API resources catalogue (free). Expo Go ✓. Effort **M**. *Content-accuracy note: every added translation is a liability — show translator/source on screen, allow reporting.*

**P1-5. Search upgrade:** Arabic (diacritic-insensitive), transliteration, reference jump (`2:255`, `Al-Kahf 10`), surah/juz filter, recent searches, result count + pagination beyond 60. How: bundled text index (P0-4) makes this instant/offline. Expo Go ✓. Effort **M**.

**P1-6. Prayer + fasting tracker:** mark on-time/qada/missed, week/month view, streak with menstruation/travel/illness pause, fasting log with make-up counter, Ramadan mode (suhoor/iftar countdown, taraweeh/qiyam optional). Copy Pillars' non-guilt tone exactly. Expo Go ✓. Effort **M–L**.

**P1-7. Widgets + Live Activity:** next-prayer widget (small/medium, Lock Screen), verse-of-day widget, Ramadan suhoor/iftar Live Activity, prayer-countdown Live Activity. How: `expo-widgets` (alpha, SDK 58+, iOS widgets/Live Activities + opt-in Android widgets) — **dev build required, not in Expo Go** https://docs.expo.dev/versions/v59.0.0/sdk/widgets/ · Design from Pillars screenshot: one card, next prayer huge, five times small, nothing else. Effort **M–L** (alpha risk: pin version, expect breaking changes).

**P1-8. Hifz system (honest, no fake AI):** word-level peek (tap word to reveal), hide ayah markers, range selection, repeat with delay + auto-advance, spaced-repetition revision queue (SM-2 style), mistake/self-grade log ("I stumbled here" button), heatmap of weak ayahs, memorisation plan (pages/week → completion date). Expo Go ✓. Effort **L**.
**P1-8b. Optional voice follow (experimental, labelled as such):** on-device speech recognition (`@jamsch/expo-speech-recognition`, ar-SA, `requiresOnDeviceRecognition`) to reveal words as recited + flag likely skips. **Dev build required** (native module, not Expo Go); accuracy for Quranic Arabic via general ASR is unproven — must be framed as "follow-along aid, not correction", never tajweed judgement. Tarteel charges ~$99/yr for the real thing; a free honest approximation is a differentiator only if it doesn't false-flag constantly (their #2 complaint). https://micdrop.dev/blog/speech-to-text-react-native · Effort **L + evaluation spike first**.

**P1-9. Adhkar/duas library to Hisnul Muslim depth:** after-prayer adhkar, morning/evening full sets, situational duas by chapter, persistence of daily completion, optional reminders tied to Fajr/Maghrib. How: bundle curated JSON with sources/gradings (content licensing/accuracy review needed — do not scrape blindly). Expo Go ✓. Effort **M** (mostly content QA).

**P1-10. Settings depth:** follow-system theme + sepia/paper reader theme, Arabic font choice (Amiri / Naskh / Indo-Pak), tajweed colouring toggle, transliteration inline toggle, line-height, keep-screen-awake while reading, haptics on/off, data export/import (bookmarks/notes/settings JSON — the no-account answer to sync), clear-cache with sizes. Expo Go ✓. Effort **M**.

**P1-11. Onboarding redo:** 3 screens max — (1) free/no-ads/no-account promise, (2) location with *why* + skip path that still works, (3) translation/reciter with live preview + notification opt-in *after* first value (not upfront). Pillars' recent questionnaire backlash and Quranly's guilt gate are the anti-patterns; ALQIRAA's onboarding should be quotably clean. Expo Go ✓. Effort **S–M**.

**P1-12. Accessibility pass:** Dynamic Type (scale UI text, cap sensibly in reader), VoiceOver custom actions per ayah (play/bookmark/note), reduce-motion, dyslexia-friendly font option for translation, minimum 44pt targets without hitSlop reliance, contrast audit in both themes (partially done — finish it), RTL layout audit for Arabic UI strings. Expo Go ✓. Effort **M**.

### P2 — differentiators / later
- **P2-1. Mosque times** (athan + iqama from local mosque): Pillars beta, MAWAQIT-style data is fragmented/permissioned; manual iqama offsets per prayer is the free 80% version. Effort M (manual) / L (data partnerships).
- **P2-2. Full adhan alarm + Fajr smart alarm** via iOS 26 AlarmKit (rings through silent/Focus): native module/config plugin, **dev build + iOS 26 only**, Android = exact-alarm + foreground service. Pillars charges Premium for this; free = headline feature. Effort L.
- **P2-3. PrayFirst-style app blocking** (Screen Time / FamilyControls entitlement — Apple approval required, native). Effort L + entitlement risk.
- **P2-4. Apple Watch app** (prayer times, complications, tasbih, qibla): native target via expo-apple-targets or bare workflow. Effort L.
- **P2-5. i18n:** UI in Arabic, Urdu, Indonesian, Turkish, French, Spanish + RTL. Effort M–L (strings + QA).
- **P2-6. Khatmah planner:** finish-by-date / pages-per-day plans, Ramadan 30-day plan, group khatmah *without accounts* (share-sheet progress codes) — Quran.com planner parity. Effort M.
- **P2-7. Share cards:** ayah image cards (beautiful, watermark-free, source-attributed) — Muslim Pro/Athan share is plain text; this is organic growth. Expo Go ✓ (view-shot needs dev build check). Effort M.
- **P2-8. Zakat calculator, Hajj/Umrah guides, halal/mosque finder, Islamic calendar events/notifications, names-of-Allah audio:** breadth fillers from Muslim Pro/Athan; each S–M, none core. Finder needs places data (paid API risk — use OpenStreetMap/Overpass free tier carefully).
- **P2-9. Sync without accounts:** iCloud (iOS) / export-import file / optional Quran ID-style account *only if* users demand it. Accounts = privacy surface + support burden; defer.
- **P2-10. CarPlay/Android Auto audio, Siri/App Intents shortcuts** ("next prayer", "play Al-Kahf"). Native, L.

### Explicitly do NOT build
Ads, paywall, guilt-gate, quests/leaderboards/beast-mode, stories/video feed, AI fatwa chatbot, community/social feed, Umrah booking, hasanat-as-score by default, account wall, illustrated promo heroes, photo-background widgets. Each is a documented complaint or scope-creep tell in a reference app.


---

## 5. Design / flow gaps, screen by screen (vs screenshots)

Reference screenshot observations: Quran.com = white hairline list, diamond medallions, no cards. Pillars = dark navy, one card, peach accent, vast whitespace; widget = one blue card. Muslim Pro = illustrated hero + dense promo dashboard (anti-pattern). Athan = dark-teal feature grid + photo widgets (generic). Tarteel = music-app player, big reciter artwork, clean light UI. Quranly = one purple goal card + stat rows, single job.

ALQIRAA's DESIGN.md system (warm off-white, hairlines, one green, gold only for ornament, SF type scale, grouped inset lists) is the right direction and already closer to Quran.com/Pillars than to Muslim Pro/Athan. The slop tells are in execution drift:

**Global slop tells to kill**
1. **Gradient hero on nearly every screen** (Home, Prayer, Surah, Names, More, onboarding). DESIGN.md says "flat surfaces — no gradients, no shadows except hero", yet `HeroGradient` + tinted shadows are the default header treatment. One hero (next prayer) is a pattern; six is a template. Flatten: surah header, names, more, legal should be plain large-title + hairlines like Quran.com.
2. **Eyebrow kickers everywhere** (`letterSpacing: 1.6–2`, 11px 800-weight uppercase: heroKicker, heroEyebrow, aboutEyebrow, section labels). This is the single most recognisable AI-template tell in the codebase. Keep at most one (next prayer); delete the rest, use sentence-case section headers.
3. **Everything is a 20–28pt-radius card with shadow** (adhkar cards, mushaf card, feature tiles, calendar cards, hadith cards, floating player). Quran.com/Pillars use hairline rows and one card per screen. Cards should mean "tappable object", not "container for text".
4. **Feature-tile grid on Home** (88pt tiles) = Athan's directory pattern. Home should be: next prayer → continue reading → today's goal → verse/hadith. Tiles duplicate the tab bar.
5. **Stat-card rows** (streak/goal/khatmah % as big-number cards) = Quranly/Muslim Pro gamification furniture. One quiet progress line beats three stat cards.
6. **Chips/pills for everything** (verse-key pill, next pill, location pill, countdown pill, juz chips). Pills are fine for filters; verse keys should be the Quran.com diamond medallion or plain muted text.
7. **Hardcoded Dublin + free-text city** (see P0-7) and **"Expo SDK 58 · com.wiley.alqiraa"** shown in More — developer debris in a worship app.
8. **Lowercase error-boundary copy** ("something went wrong / try again") vs sentence case elsewhere — inconsistency reads as unfinished.

**Per screen**
- **Home:** vs Quranly (one goal card) and Pillars (one prayer card) — ALQIRAA stacks hero + prayer strip + continue + stats + feature tiles + verse + hadith. Cut to prayer hero, continue-reading row, one-line goal/streak, verse *or* hadith (rotate), nothing else. Date/location provenance as one muted line.
- **Quran list:** closest to Quran.com already; keep. Add: last-read row pinned, page/juz jump, recent surahs, Arabic-name search. Remove bookmark-dot badge clutter or make it the medallion fill.
- **Reader:** vs Quran.com mushaf page + Tarteel player — ALQIRAA's floating pill control bar (radius 28, heavy shadow) floats over text and shrinks reading area (a Quran.com landscape complaint too). Move controls to a bottom bar that hides on scroll/tap (immersive), add scrubber + speed + range in an expanded player sheet (Tarteel pattern), reciter name/photo-less identity row, dim non-playing ayahs. Ayah action icons (play/bookmark/share/tafsir on every ayah) = visual noise ×286 in Al-Baqarah; Quran.com uses tap-ayah → menu. Keep play only; rest in menu/long-press.
- **Prayer:** vs Pillars — hero + grouped list is right; add per-row alert-mode icon (bell/partial/silent) tappable in place (Muslim Pro/Pillars pattern), current-prayer progress, Tahajjud/Duha expandable, provenance line (place · method · madhab), qibla as its own calm screen not a card under the list. Countdown should show time *remaining in current prayer* too, not only to next.
- **Adhkar:** card-per-dhikr with progress ring is heavy for 100× repetition; best pattern is one dhikr per screen, huge tap area, count huge, swipe next (tasbih already does this — unify). Persist daily completion; show morning/evening by time with manual override (exists).
- **Hadith:** collection grid → book list → reader is fine; add narrator/grade chips consistently, search across all collections, "hadith of the day" deep-link to context. Long hadith text needs the reader's typography controls.
- **More/Settings:** currently a junk drawer (bookmarks + settings + explore + about + legal). Split: **Library** (bookmarks/notes/collections/saved hadith/downloads) vs **Settings** (grouped iOS-style: Reading, Audio, Prayer, Notifications, Appearance, Data). Settings rows must show current value + chevron (partially done); pickers as pushed screens with checkmarks, not inline chip clouds (translation/reciter/method chips don't scale to P1-4 counts).
- **Onboarding:** see P1-11. No questionnaire, no premium tease, skip always visible, location permission primed with reason *before* the system prompt.
- **Calendar/Names/Tasbih:** calendar needs event markers + Ramadan highlighting + month prayer timetable export; names grid is fine but hero gradient goes; tasbih needs phrase presets (33/100), vibration pattern options, session history — and volume-button counting is a known user request (native, dev build).

**Performance/feel gaps:** FlatList virtualisation exists; still needed — image/font preload audit, reader scroll jank test on Al-Baqarah (286 ayahs) + mushaf mode, audio start latency (prefetch next ayah/chapter), skeleton→content layout shift, 1s countdown re-render isolation (tick state currently re-renders screens), AsyncStorage JSON parse of large hadith sections on main thread (move to SQLite for P0-4/P1-3), startup time with bundled data.

---

## 6. Deep-dive notes

**Reader/audio controls depth (target spec):** play/pause, prev/next ayah, scrub within chapter audio, speed, repeat (ayah/range ×N/∞ + delay), reciter picker in-player, translation toggle + dual translation, transliteration toggle, tajweed toggle, font size (Arabic + translation separately), script (Uthmani/Indo-Pak), mushaf/ayah mode, keep-awake, dim-others, sleep timer, background + lock-screen + headphone controls, download state per surah. Quran.com/Tarteel between them have all of these; ALQIRAA has ~40%.

**Prayer/location/notifications (target spec):** on-device calc; method + madhab + high-latitude + adjustments; mosque/iqama offsets; per-prayer alert mode + pre-reminder; partial adhan (bundled, licence-checked recording) + full adhan alarm on iOS 26/Android exact alarm; travel auto-update; timezone-change reschedule; notification actions (mark prayed / snooze); Ramadan suhoor/iftar alerts; white-days/Jumu'ah reminders (Pillars Premium — free here). Test matrix: DST transitions, date-line, high latitude summer, location permission denied/revoked, notifications permission denied, battery-optimised Android OEMs.

**Hifz:** see P1-8/8b. Sequence matters: range repeat + peek + SRS + mistake log (all free, offline, honest) before any speech recognition experiment. Never market ASR as tajweed correction.

**Settings depth:** see P1-10. Rule: every setting shows its current value, explains itself in one muted line, and takes effect immediately with preview (reader settings preview on a sample ayah — Quran.com pattern).

**Onboarding:** see P1-11. Measure: time-to-first-ayah and time-to-correct-prayer-times, both <60s, zero account, zero paywall, skippable location.

**Accessibility:** see P1-12. Add: Arabic text must be VoiceOver-readable with correct language tagging; countdowns must not spam VoiceOver; colour-independent prayer-state indication (not green-only).

**Widgets/Live Activities readiness:** data layer must expose next-prayer + today's times + verse + streak as a shared snapshot (App Group via expo-widgets); on-device calc (P0-1) is a prerequisite — widget timelines cannot fetch Aladhan reliably. Design: Pillars restraint, ALQIRAA green/cream, Dynamic Type + tinted mode support, deep-link to Prayer/Reader.

**Data/licence risks to clear before shipping:** Quran text/translation/tafsir licences + attribution (Tanzil CC BY, AlQuran Cloud editions vary, Quran.com API terms + legacy-API deprecation), recitation audio rights per reciter, adhan recording rights, hadith dataset provenance/gradings, QCF font terms (P1-1), Hisnul Muslim text sourcing. "Free API" ≠ "free to redistribute in a store app" — verify each, credit in-app (legal screen exists; extend it).

---

## 7. Sources

- Quran.com: https://quran.com/about-us · https://apps.apple.com/kz/app/quran-by-quran-com-%D9%82%D8%B1%D8%A2%D9%86/id1118663303 · https://play.google.com/store/apps/details?id=com.quran.labs.androidquran&feature=apps_topselling_free
- Muslim Pro: https://apps.apple.com/us/app/muslim-pro-quran-athan/id388389451?platform=mac · https://play.google.com/store/apps/details?id=com.bitsmedia.android.muslimpro · https://appshunter.io/ios/app/muslim-pro/id388389451
- Pillars: https://thepillarsapp.com/prayer-tracker-app · https://thepillarsapp.com/prayer-notifications · https://apps.apple.com/ca/app/pillars-prayer-times-qibla/id1559086853 · https://mamunlabs.dev/muslim-tech/pillars-app/
- Athan: https://apps.apple.com/mu/app/athan-prayer-times-dua-azkar/id505858403 · https://appslupa.com/app/athan-prayer-times-dua-azkar/id505858403 · Athan Pro: https://apps.apple.com/us/app/athan-pro-muslim-prayer-times/id743843090
- Tarteel: https://appshunter.io/ios/compare-apps/1391009396-6740580512/tarteel-ai-quran-memorization-vs-dawn-and-dusk-dhikr · https://www.nextfor.ai/products/tarteel-ai · https://almubeenquran.com/hifz-apps/
- Quranly: https://apps.apple.com/au/app/quran-by-quranly/id1559233786 · https://mwm.ai:443/apps/quran-by-quranly/1559233786
- Feasibility: https://github.com/batoulapps/adhan-js · https://aladhan.com/calculation-methods · https://github.com/moka-apps/noor-mobile/blob/HEAD/research/noor-web-archive/quran-api-research.md · https://docs.expo.dev/versions/v59.0.0/sdk/widgets/ · https://www.applaunchclub.co/blog/how-to-add-audio-to-your-expo-app · https://www.applaunchclub.co/blog/how-to-add-custom-notification-sounds-to-your-expo-app · https://micdrop.dev/blog/speech-to-text-react-native · https://github.com/ahmedhagag1/muslim-companion/blob/HEAD/docs/MUSHAF_RESEARCH.md
- Screenshots: App Store/Google Play listing images via image search, downloaded and visually inspected 2026-12-25 (Quran.com mushaf/list/bookmarks, Muslim Pro dashboard/qibla/times, Pillars widget, Athan grid/widget/reminders, Tarteel player, Quranly goal card). Prices/ratings are store-listing snapshots on that date and vary by region.

*Method note: competitor claims are from their own listings/official pages; complaint themes are from store reviews and review-summary pages. No competitor code, artwork, or text was copied — patterns only, per mandate.*


---

## Addendum — v7 gap sweep (25 Dec 2026)

Fresh sweep vs Quran.com, Muslim Pro, Pillars, Athan Pro, Tarteel, Quranly, Bayyinah. Most of the original P0/P1 list was closed in v3–v6 (on-device prayer, per-prayer alerts, tracker, offline downloads, notes/highlights/collections, range repeat/speed/sleep, honest streak, adhkar library, optional account/sync). Closed in v7:

- **Play whole surah** one-tap continuous recitation with follow-along (Quran.com/Muslim Pro pattern), from reader header and surah list.
- **Mushaf page mode**: true 604-page Madani pagination from API page metadata, RTL swipe-right paging, remembered page/mode, tap-ayah actions, recitation page-follow. (True QCF page-font rendering still licence-blocked; text is Scheherazade New OFL, paginated by Madani page boundaries.)
- **Go to page** jump (`page 293` in Quran search).
- **About this surah** introductions (Quran.com chapter info, credited).
- **Qibla design themes** (Emerald/Midnight/Ivory/Slate, persisted) + smoothed sensor pipeline (Muslim Pro/Pillars pattern).
- **Native stack headers** with system back chevron + swipe-back on every pushed screen.
- Hierarchical SF Symbols everywhere; native-driver counters.

Still open, honestly: AI recitation checking/mistake detection (Tarteel — needs speech model, paid/large), widgets/Live Activity + lock-screen audio + custom adhan sound (dev/production build), Apple/Google sign-in (developer accounts + OAuth setup), custom SMTP for email OTP codes, mosque/halal finders (places data licensing/quality), more translations/tafsirs (licence review per edition), QCF mushaf font (licence), Bayyinah-style courses/video (content production). None of these will ever be paywalled in ALQIRAA; they are blocked on builds, licences or accounts, not on charging users.


## Addendum — v10 (25 Dec 2026)

Closed: offline diacritic-insensitive Arabic search (local Uthmani index, imla'i/Uthmani variant bridging, honest degraded fallback) + full search paging beyond 120; immersive reader chrome + drag-dismiss sheets + full ayah VoiceOver; tab/pushed-screen a11y, Dynamic Type caps, Reduce Motion, memoisation pass. Splash/auth logo enlarged, exact artwork, uncropped. Still open honestly: AI recitation checking, widgets/Live Activity/lock-screen audio/custom adhan (dev build), Apple/Google/Facebook sign-in + SMTP (accounts), mosque/halal finders (data), more translations/tafsirs + QCF font (licences), translation offline index, cross-account merge policy decision.
