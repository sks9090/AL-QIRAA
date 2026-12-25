# Fonts

## Arabic / Quranic text — Scheherazade New 4.500

Bundled in `assets/fonts/` and loaded with `expo-font` in `app/_layout.tsx`:

| File | Family name used in code | Size | SHA-256 |
| --- | --- | --- | --- |
| `ScheherazadeNew-Regular.ttf` | `ScheherazadeNew` (`ARABIC_FONT`) | 331,504 B | `794bac8dc9e83d1d620bc471ea694f5f31d0965ce8006490a79dfc51a2d283b3` |
| `ScheherazadeNew-Bold.ttf` | `ScheherazadeNew-Bold` (`ARABIC_FONT_BOLD`) | 593,472 B | `91363517a63dbc7448b5814226d33d845b26b32a461cd159ea0b3f23c7effd2d` |

- Source: SIL Global, <https://software.sil.org/scheherazade/> (official
  `ScheherazadeNew-4.500.zip` release; files copied unmodified).
- Copyright (c) 1994–2026, SIL Global (https://www.sil.org/), with
  Reserved Font Names "Scheherazade" and "SIL".
- Licence: **SIL Open Font License 1.1** — full text in
  `assets/fonts/OFL-ScheherazadeNew.txt`, shipped with the fonts as the
  licence requires. OFL permits bundling/embedding in a distributed app,
  including a free app with no paywall, provided the fonts are not sold
  by themselves and derivative works don't use the reserved names.
  We ship the fonts unmodified under their original names, so both
  conditions are met.

### Why this face (v6)

Evaluated against the previously bundled Amiri 1.002 and Amiri Quran
1.002 (both OFL) by rendering the same fully-vocalised ayahs at
22/28/36pt: Scheherazade New's letterforms and diacritics render
noticeably larger and clearer at the same point size, and it covers
the complete Quranic annotation marks (U+06D6–U+06ED and U+08E2;
Amiri lacks U+08E2). Amiri Quran's outlines are identical to Amiri's,
so it offered no legibility gain. KFGQPC Uthmanic was not used: its
licence does not clearly permit bundling/redistribution in an app.

Line height for Arabic is `ARABIC_LINE_HEIGHT = 1.95` (see
`src/theme.ts` for the metric reasoning); use `arabicText()` from
`src/ui.tsx` rather than setting Arabic styles by hand.

## UI text — system font

No bundled UI font. Latin/UI text uses the platform system font
(SF on iOS, Roboto on Android), which is what makes the app read as
native. Do not add a UI display face without a clear win over SF.
