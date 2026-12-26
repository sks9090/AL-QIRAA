import { Platform } from 'react-native';
import { IS_EXPO_GO } from './buildEnv';

export const BISMILLAH = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';

/**
 * Arabic/Quranic type: Scheherazade New 4.500 (SIL, OFL 1.1 — see
 * FONTS.md), bundled in assets/fonts and loaded in app/_layout.tsx.
 * Chosen over the previous Amiri / Amiri Quran after rendering the
 * same vocalised ayahs at the same sizes: Scheherazade's letterforms
 * and diacritics sit noticeably larger and clearer at reading sizes,
 * and it covers the full Quranic annotation marks (U+06D6–U+06ED,
 * U+08E2) that Amiri lacks. KFGQPC Uthmanic was rejected — its
 * licence does not clearly permit bundling in a distributed app.
 *
 * UI type stays the system font (SF on iOS, Roboto on Android) —
 * that is what makes an app read as native/official, and no bundled
 * UI face improves on it here.
 */
export const ARABIC_FONT = 'ScheherazadeNew';
export const ARABIC_FONT_BOLD = 'ScheherazadeNew-Bold';

/**
 * Line-height multiple for vocalised Arabic. Scheherazade New's own
 * metrics span 2.04em (ascent 1.343 + descent 0.697); measured ink
 * on fully-vocalised ayahs reaches ~1.79em (stacked maddah/shadda
 * above, kasra/tanween below). 1.95 keeps adjacent lines' marks
 * clear without the airy 2.04, and never clips first/last lines the
 * way the old Amiri-tuned 1.85 could with this face. Any Arabic set
 * outside arabicText() should use at least this multiple.
 */
export const ARABIC_LINE_HEIGHT = 1.95;

// 4/8pt spacing scale. `gutter` is the one screen edge inset every
// card/group/header aligns to — mixed 16/20 edges read as generated.
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, gutter: 20 };

/**
 * One radius family: cards/groups/buttons 16, fields/tiles 12,
 * small controls 10, hero 20 (the single deliberate step up),
 * pills fully round. Nothing else.
 */
export const radius = { sm: 10, md: 14, lg: 20, card: 20, xl: 24, pill: 999 };

/** v46 Android-only iPhone-style chrome geometry. iOS keeps native. */
export const ANDROID_TAB_BAR_HEIGHT = 64;
/** Android system-nav reserve. Expo Go on 3-button-nav phones reports
 *  insets.bottom = 0 while the translucent system bar (||| O <, ~48dp)
 *  still overlays the app — the tab pill and Reciters grid slid under
 *  it (Zakaria's screenshot). A reported inset is trusted (gesture nav
 *  reports ~16-24); zero means unreported, so reserve the full
 *  3-button bar. Nothing tappable may sit inside this reserve. */
export const androidBottomReserve = (bottomInset: number) =>
  bottomInset > 0 ? Math.max(bottomInset, 12) : IS_EXPO_GO ? 48 : 0;
export const androidTabClearance = (bottomInset: number) =>
  ANDROID_TAB_BAR_HEIGHT + androidBottomReserve(bottomInset);

/**
 * iOS type scale. Weights stay at 400/500/600/700 — anything heavier
 * reads as generated. Large titles track tight, captions track loose.
 */
export const type = {
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: -0.6 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2 },
  body: { fontSize: 17, lineHeight: 24, fontWeight: '400', letterSpacing: -0.2 },
  callout: { fontSize: 16, lineHeight: 21, fontWeight: '400', letterSpacing: -0.2 },
  subhead: { fontSize: 15, lineHeight: 20, fontWeight: '400', letterSpacing: -0.1 },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400', letterSpacing: 0 },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0.4 },
} as const;

/**
 * The single shadow spec per surface kind — pair with `colors.shadow`
 * (or `colors.primary` for buttons) and set opacity at the use site,
 * since light and dark themes need very different strengths. Cards
 * get ONE soft shadow plus a hairline border (see surfaceStyle in
 * ui.tsx); the border is what defines the card in dark mode, where
 * shadows are invisible.
 */
// Android elevation renders a shadow pass for EVERY elevated surface
// on every scroll frame — with a card/group on nearly every row that
// was a real scroll cost, and the hairline border already defines
// the card there. So Android surfaces are flat (hero keeps a whisper
// of lift); iOS shadow* values are untouched.
const ANDROID = Platform.OS === 'android';
export const shadow = {
  card: { shadowOffset: { width: 0, height: 2 }, shadowRadius: 12, elevation: ANDROID ? 0 : 1 },
  hero: { shadowOffset: { width: 0, height: 8 }, shadowRadius: 20, elevation: ANDROID ? 2 : 4 },
  button: { shadowOffset: { width: 0, height: 4 }, shadowRadius: 12, elevation: ANDROID ? 1 : 2 },
  segment: { shadowOffset: { width: 0, height: 1 }, shadowRadius: 4, elevation: ANDROID ? 0 : 1 },
} as const;

/** Shared motion timings so every screen moves at the same pace. */
export const motion = {
  fade: 240,
  // Critically-damped-ish: settles fast, never overshoots/bounces —
  // bounce on cards is a generated-UI tell.
  pressSpring: { stiffness: 340, damping: 30, mass: 0.9 },
  progress: 650,
} as const;
