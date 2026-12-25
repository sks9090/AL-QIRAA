# ALQIRAA design notes (v2 redesign)

Zakaria's verdict on v1: native tabs good, everything else "AI slop". This
redesign studies how the established Quran apps actually look (screenshots
reviewed: Quran.com, Muslim Pro, Pillars, Athan Pro) and adopts their UX
patterns, with ALQIRAA's own identity. No artwork/logos/text copied.

## What the reference apps do (observed)
- **Quran.com**: plain white background, hairline-separated list rows, diamond
  number medallion, English name + meaning left, Arabic name + "N Ayahs" right.
  No cards, no borders, no decoration. Segmented Surah/Juz control, search at top.
  Reader: verse blocks separated by hairlines, small action icon row per verse.
- **Pillars**: calm dark navy, one prayer card: current/next prayer name + time
  large, then a single row of the five prayers with times. Huge restraint,
  one accent (peach), lots of empty space.
- **Athan Pro / Muslim Pro**: next-prayer hero (name, time left), then a grouped
  white list of today's prayers with the current one highlighted, bell toggles,
  Hijri + Gregorian date and location at top.

## System adopted
- Light-first: warm off-white `#FAF8F3`, white grouped surfaces, hairline
  separators `#E8E2D6`, ink `#1A1F1C`, secondary `#6B756E`.
- One primary: deep green `#0B6B4F` (tints for selected states). Gold `#B08A2E`
  only for Arabic ornament/verse markers — never borders everywhere.
- Dark theme: near-black green `#0C120F`, surface `#161E1A`, same hierarchy.
- Type: system sans (SF) for UI, iOS scale (34 large title / 17 body / 15
  secondary / 13 caption). Scheherazade New (OFL, bundled) for all Arabic/Quranic text.
- 4/8pt spacing, 20pt screen margins, grouped inset lists (iOS Settings style),
  16pt card radius, flat surfaces — no gradients, no shadows except hero.
- Icons: SF Symbols (expo-symbols) — no emoji anywhere in UI.
- Components: ScreenHeader, Segmented, SearchField, Group/Row, SectionHeader,
  Skeleton rows, EmptyState. Every screen uses only these.

## v3 polish (Zakaria: "excellent, but still some AI slop — make it better")
- Foundation: haptics, PressScale physics, khatam PatternWatermark, HeroGradient
  (Home/Prayer heroes + About/Profile/Reader header only), AnimatedProgress,
  sliding segmented indicator, focus-ring search, shimmer skeletons, flat
  hairline cards (shadows only hero/segment), contrast-audited colours.
- Slop killed: uppercase eyebrow kickers -> quiet sentence case; gradient
  hero rationed; Home directory tile grid -> Library rows; More split
  Library vs Settings; dev debris removed; weights capped 700.
- His logo (bright green medallion) is icon/splash/onboarding/About;
  hero gradient harmonised toward his green, primary stays accessible deep green.
- Portrait locked at runtime; countdown/compass/list re-render isolation.
- Prayer calculated on-device (adhan) — GPS never leaves the phone.

## v4 (25 Dec 2026) — teardown-driven overhaul

Fresh App Store screenshots of Quran.com, Muslim Pro, Pillars, Athan Pro,
Athan, Tarteel and Quranly were studied screen-by-screen
(`design-refs/TEARDOWN.md`, internal only, gitignored). Diagnosis: v3
applied six visual ideas (gradient hero + star pattern + grouped cards +
icon tiles + chips + stat progress) to every screen; each leader has one.
Colour ratio was inverted — heroes made 40–60% of screens saturated green
vs the leaders' ~90% paper / 8% ink / 2% accent.

Changes, per screen vs reference:
- **System**: borderless surfaces, hairline separation, section headers
  13pt uppercase muted, radii ≤16, weights ≤700, outline icons (filled =
  selected only), plain skeleton rows (no shimmer), press scale 0.98 with
  no bounce, row icon tiles stripped app-wide, metadata as muted text not
  pills.
- **Home** (Muslim Pro hero × Pillars arc): date header + logo, the app's
  one saturated surface (flat deep-green hero, sun-arc, plain prayer
  strip), continue row, verse/hadith as plain blocks with a 3pt gold rule,
  Library/Today stacks cut to one quiet line.
- **Quran list** (Athan Pro anatomy, Quran.com restraint): full-bleed
  hairline list, outline medallions, quiet last-read text, search results
  as plain blocks with matched word bold in ink, floating Continue pill.
- **Reader** (Quran.com): no hero — top bar with centred two-line title,
  surah plate (double-ruled cartouche), plain Bismillah, ayahs on the page
  with muted verse-key text and play/bookmark/ellipsis only (note, share,
  tafsir, word-by-word in the ayah sheet), single floating pill player
  (play / reciter / sliders), display options in their own sheet.
- **Prayer** (Pillars): light wash instead of green hero, 34–40pt prayer
  name, sun-arc in primary/gold, plain rows, in-row alert cycling kept.
- **Adhkar** (Athan completion): plain hairline blocks, huge light count,
  2pt progress, whole block is the tap target.
- **Hadith** (Quran.com typography): plain blocks, muted reference line,
  no ornament dividers or cards.
- **More/Profile** (Quran.com grouped lists): heroes and stat cards
  removed, plain profile header, stats as one quiet line.
- **Onboarding** (Quranly calm): plain welcome, kickers removed, benefit
  rows without icon tiles, plain "Free forever · No ads · No paywall" line.
  Flow kept (Zakaria asked for the full first-download touches).
- **What's New**: plain header, no gradient.

Network resilience (same release): every fetch has a timeout with abort,
cached content renders first, errors are calm human copy with retry, a
subtle offline banner appears when connectivity drops, and no raw error
strings, status codes or stack traces can reach the UI (`src/net.ts`).

## v5 (25 Dec 2026) — palette built from the logo
Zakaria: change the tiny accents / greenish thing, make it ten times
better — then corrected: based on the logo colour, since the logo is
green. So one hue family derived from his logo green `#00BF62`, three
depths: bright logo emerald as the rationed accent (dark primary
`#35D48C`, selected/next/progress), deep forest shade of the same hue
for buttons and hero (`#087A4B` light, hero `#0A5C3F→#052E20`), warm
ivory paper + brass ornament (`#9A7B2D`, text-safe `#7A5F1E`) instead
of generic green-on-cream. Dark is the same family at midnight
(green-black `#0A100D`). All pairs WCAG-audited (see store.tsx).
Polish: brass tick on section headers, brass medallion rings, primary
button shadow in brand hue, pulsing skeletons (reduce-motion aware),
hero radius 22 with pattern at 0.035, What's New 1.1.0.
