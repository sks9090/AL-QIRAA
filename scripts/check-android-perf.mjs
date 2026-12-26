// Regression guard for the v28 Android pass (Zakaria: Android laggy,
// Ask composer laggy with a big gap above the tabs).
//  - Ask typing state must live in the Composer, not the screen root
//    (root state re-rendered the whole chat per keystroke).
//  - Android must not pad the composer by insets.bottom + 72 (the tab
//    bar is already inset by NativeTabs — that pad WAS the gap) and
//    must not use KeyboardAvoidingView 'height' (double-counts
//    adjustResize).
//  - The keyboard must collapse the Android tab pill (staying
//    mounted, never unmounted) so the composer sits right above
//    the keyboard while typing without a remount hang after.
//  - Android card surfaces stay flat (elevation shadow passes were a
//    scroll cost); widget sync must check the native module exists
//    before importing expo-widgets (Expo Go error spam).
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ask = read('app/(tabs)/ask.tsx');
const tabs = read('app/(tabs)/_layout.tsx');
const theme = read('src/theme.ts');
const widget = read('widgets/syncPrayerWidget.ts');
const appJson = JSON.parse(read('app.json'));
let fail = 0;
const check = (cond, msg) => { if (!cond) { console.error(msg); fail++; } };

check(!/const \[input, setInput\] = useState\(''\);\n  const \[turns/.test(ask),
  'ask: input state must not live in the screen root');
check(ask.includes('const Composer = memo('), 'ask: Composer must be memoised/isolated');
check(!ask.includes("behavior={Platform.OS === 'ios' ? 'padding' : 'height'}"),
  "ask: KeyboardAvoidingView 'height' on Android double-counts adjustResize");
check(/IS_ANDROID\s*\n?\s*\? keyboardUp \? space\.md : space\.sm/.test(ask),
  'ask: Android composer pad must be space.sm above in-flow pill / space.md above keyboard');
check(!tabs.includes('tabBarHideOnKeyboard'),
  'tabs: tabBarHideOnKeyboard unmounts the Android pill — collapse it mounted instead (v53)');
check(!tabs.includes('if (keyboardUp) return null'),
  'tabs: keyboard must collapse the Android pill, not unmount it (v53)');
check(tabs.includes('keyboardUp'),
  'tabs: Android pill must still track the keyboard so it can collapse mounted (v53)');
check(/(?:const|let)\s+TabButton\s*=\s*(?:React\.)?memo\(/.test(tabs),
  'tabs: Android TabButton must be memoised (v53)');
// v53: bounded list draw distance + once-per-key load effects, so
// entering a tab never redoes heavy first-load work.
const quran = read('app/(tabs)/quran.tsx');
const drawDistances = [...quran.matchAll(/drawDistance=\{(\d+(?:\.\d+)?)\}/g)].map(m => Number(m[1]));
check(drawDistances.length > 0 && drawDistances.every(d => d <= 350),
  'quran: FlashList drawDistance must be present and <= 350 (v53)');
for (const f of ['index.tsx', 'prayer.tsx', 'quran.tsx']) {
  check(read(`app/(tabs)/${f}`).includes('if (ranForRef.current === load) return;'),
    `${f}: load effect must be guarded by ranForRef (v53)`);
}
check(tabs.includes('minimizeBehavior="never"'), 'tabs: minimizeBehavior must stay "never"');
check(appJson.expo.android.softwareKeyboardLayoutMode === 'resize',
  'app.json: Android softwareKeyboardLayoutMode must be "resize"');
check(theme.includes('elevation: ANDROID ? 0 : 1'),
  'theme: Android card/segment elevation must stay flat');
check(widget.includes("requireOptionalNativeModule('ExpoWidgets')"),
  'widgets: must check ExpoWidgets native module before importing');
if (fail) process.exit(1);
console.log('check-android-perf: composer isolated + flush, flat Android surfaces, widget guarded ✓');
