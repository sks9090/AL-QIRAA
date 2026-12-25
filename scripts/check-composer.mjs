// Regression guard for the Ask composer gap (regressed on Android in
// v27, then on iOS in v28 — Zakaria's screenshot, arrow on the gap).
//
// Root cause both times: padding the composer by a tab-bar-sized
// constant on top of an inset that already accounts for the tab bar.
//  - Android: NativeTabs insets the scene above the Material bar and
//    adjustResize makes the window bottom the keyboard top, so the
//    pad is a plain space.md in both states.
//  - iOS: insets.bottom inside a NativeTabs scene already includes
//    the tab bar (~80pt on a floating-pill phone), so closed =
//    insets.bottom + space.sm (8pt above the bar); keyboard up =
//    space.md on top of KeyboardAvoidingView 'padding' (pill rests
//    right on the keyboard).
// Any insets.bottom + <number> in the composer code is the bug
// coming back — fail the build.
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const askRaw = read('app/(tabs)/ask.tsx');
const tabs = read('app/(tabs)/_layout.tsx');
const appJson = JSON.parse(read('app.json'));
// Strip comments so the history notes above the formula (which name
// the old bad pad) don't trip the code checks.
const ask = askRaw
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');
let fail = 0;
const check = (cond, msg) => { if (!cond) { console.error(msg); fail++; } };

// The exact three-state formula, nothing else.
check(/paddingBottom: IS_ANDROID\s*\n?\s*\? keyboardUp \? space\.md : androidTabClearance\(insets\.bottom\) \+ space\.sm\s*\n?\s*: keyboardUp \? space\.md : insets\.bottom \+ space\.sm,/.test(ask),
  'ask: composer paddingBottom must be Android keyboard space.md / Android closed androidTabClearance+space.sm / iOS keyboard space.md / iOS closed insets.bottom + space.sm');
// The regression itself: a numeric tab-bar-sized pad on the inset.
check(!/insets\.bottom \+ \d/.test(ask),
  'ask: insets.bottom + <number> double-counts the tab bar (the composer gap) — use space.sm/space.md');
check(!/paddingBottom: (?!.*androidTabClearance)[^,]*\+\s*(5\d|6\d|7\d|8\d|9\d|\d{3,})/.test(ask),
  'ask: composer paddingBottom must not add a tab-bar-sized constant');
// iOS keyboard: KAV padding with no extra offset, so space.md is
// the whole gap above the keyboard.
check(ask.includes('behavior="padding" keyboardVerticalOffset={0}'),
  'ask: iOS KeyboardAvoidingView must stay behavior="padding" offset 0');
check(/keyboardWillShow/.test(ask) && /keyboardWillHide/.test(ask),
  'ask: iOS keyboardUp tracking must stay (drops tab clearance while typing)');
// Android keyboard overlays the tab bar; window resizes to it.
check(tabs.includes('tabBarHideOnKeyboard: true'),
  'tabs: keyboard must hide the Android custom tab pill');
check(appJson.expo.android.softwareKeyboardLayoutMode === 'resize',
  'app.json: Android softwareKeyboardLayoutMode must be "resize"');
// Normal tabs, always visible (the gap is measured against them).
check(tabs.includes('minimizeBehavior="never"'), 'tabs: minimizeBehavior must stay "never"');
if (fail) process.exit(1);
console.log('check-composer: Ask pill flush above tabs/keyboard on iOS + Android ✓');
