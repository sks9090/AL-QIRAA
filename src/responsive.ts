import { Dimensions, PixelRatio, Platform, useWindowDimensions } from 'react-native';

/**
 * v51 device compatibility — one place that decides how ALQIRAA
 * adapts to the device it is actually on:
 *  - old phones (Android 7+/iOS 16.4+ is the Expo SDK 58 floor)
 *  - small phones, large phones, iPad/tablets and foldables
 *  - desktop/laptop web and TV-sized displays
 * Screens read these helpers instead of inventing their own
 * breakpoints, so every screen behaves the same way everywhere.
 */

export const BREAKPOINTS = { compact: 600, medium: 1024, expanded: 1440 } as const;

/** Widest the app column ever gets. Phones are full-bleed; iPad,
 *  desktop and TV get a centred, readable column instead of rows
 *  stretched edge-to-edge across a huge display. */
export function contentMaxWidth(width: number): number {
  if (width < BREAKPOINTS.compact) return width;
  if (width < BREAKPOINTS.medium) return 860;
  return 1180;
}

export type DeviceClass = 'phone' | 'tablet' | 'desktop' | 'tv';
export function deviceClass(width: number): DeviceClass {
  if ((Platform as { isTV?: boolean }).isTV) return 'tv';
  if (width >= BREAKPOINTS.medium) return 'desktop';
  if (width >= BREAKPOINTS.compact) return 'tablet';
  return 'phone';
}

/** Old/slow device tier: older Android (API <= 29, Android 10 and
 *  below — typically 2-3GB RAM) or older iOS (< 17). These devices
 *  get lighter work: fewer preloaded audio players, calmer status
 *  ticks, smaller image decodes. Modern devices are untouched, so
 *  there is no speed regression where the hardware is fast. */
export const IS_CONSTRAINED_DEVICE: boolean = (() => {
  try {
    if (Platform.OS === 'android') return Number(Platform.Version) <= 29;
    if (Platform.OS === 'ios') return parseInt(String(Platform.Version), 10) < 17;
  } catch { /* unknown platform: treat as modern */ }
  return false;
})();

export function useResponsive() {
  const { width, height, fontScale } = useWindowDimensions();
  const cls = deviceClass(width);
  return {
    width, height, fontScale,
    deviceClass: cls,
    isPhone: cls === 'phone',
    isTablet: cls === 'tablet',
    isDesktop: cls === 'desktop',
    isTV: cls === 'tv',
    isLargeScreen: width >= BREAKPOINTS.compact,
    isSmallScreen: width < 360 || height < 700,
    contentMaxWidth: contentMaxWidth(width),
    /** Grid columns that grow with the display instead of stretching. */
    columns: (phone: number, tablet: number, desktop: number) =>
      width >= BREAKPOINTS.medium ? desktop : width >= BREAKPOINTS.compact ? tablet : phone,
  };
}

/** Static snapshot for non-component code (players, caches). */
export const INITIAL_WIDTH = Dimensions.get('window').width;
export const PIXEL_RATIO = PixelRatio.get();
