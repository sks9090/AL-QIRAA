// Regression guard for the v28 Android pass (Zakaria: Android laggy,
// Ask composer laggy with a big gap above the tabs).
//  - Ask typing state must live in the Composer, not the screen root
//    (root state re-rendered the whole chat per keystroke).
//  - Android must not pad the composer by insets.bottom + 72 (the tab
//    bar is already inset by NativeTabs — that pad WAS the gap) and
//    must not use KeyboardAvoidingView 'height' (double-counts
//    adjustResize).
//  - The keyboard must overlay the Android tab bar so the composer
//    sits right above the keyboard while typing.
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
check(/IS_ANDROID\s*\n?\s*\? keyboardUp \? space\.md : androidTabClearance\(insets\.bottom\) \+ space\.sm/.test(ask),
  'ask: Android composer pad must clear floating tab pill / space.md above keyboard');
check(tabs.includes('tabBarHideOnKeyboard: true'),
  'tabs: keyboard must hide Android custom tab pill');
check(tabs.includes('minimizeBehavior="never"'), 'tabs: minimizeBehavior must stay "never"');
check(appJson.expo.android.softwareKeyboardLayoutMode === 'resize',
  'app.json: Android softwareKeyboardLayoutMode must be "resize"');
check(theme.includes('elevation: ANDROID ? 0 : 1'),
  'theme: Android card/segment elevation must stay flat');
check(widget.includes("requireOptionalNativeModule('ExpoWidgets')"),
  'widgets: must check ExpoWidgets native module before importing');
if (fail) process.exit(1);
console.log('check-android-perf: composer isolated + flush, flat Android surfaces, widget guarded ✓');
