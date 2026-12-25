/**
 * Platform fallback for TypeScript/web resolution only. Metro picks
 * PrayerWidget.ios.tsx / PrayerWidget.android.tsx on device; this file
 * is never executed in Expo Go (see widgets/syncPrayerWidget.ts).
 */
export { default } from './PrayerWidget.ios';
