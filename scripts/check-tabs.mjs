// Regression guard: the tab bar must never minimise on scroll.
// Zakaria: users won't understand a bar that hides every tab but
// the current one. All five tabs stay visible, always.
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../app/(tabs)/_layout.tsx', import.meta.url), 'utf8');
const triggers = [...src.matchAll(/<NativeTabs\.Trigger name="([a-z]+)"/g)].map(m => m[1]);
const expected = ['index', 'quran', 'ask', 'prayer', 'more'];
let fail = 0;
if (JSON.stringify(triggers) !== JSON.stringify(expected)) { console.error('tabs:', triggers, 'expected', expected); fail++; }
if (!src.includes('minimizeBehavior="never"')) { console.error('minimizeBehavior must be "never"'); fail++; }
if (/minimizeBehavior="(onScrollDown|onScrollUp|automatic)"/.test(src)) { console.error('tab bar minimising is banned'); fail++; }
if (fail) process.exit(1);
console.log('check-tabs: 5 tabs always visible, minimizeBehavior=never ✓');

// v46 Android custom iPhone-style tabs; iOS native unchanged.
for (const needle of ['AndroidTabBar','tabBarHideOnKeyboard: true',"Platform.OS === 'android'",'androidCapsule']) {
  if (!src.includes(needle)) { console.error('android tabs missing', needle); fail++; }
}
if (/android_ripple|rippleColor=\{colors\.primarySoft\}[\s\S]*AndroidTabBar/.test(src) && src.indexOf('AndroidTabBar') < src.indexOf('rippleColor')) { console.error('android ripple'); fail++; }
if (fail) process.exit(1);
console.log('check-tabs: Android custom floating iPhone-style pill, iOS native ✓');

// v46.1: Android pill must be IN FLOW. Absolute pill inside the
// collapsed bottom-tabs container renders but Android never
// delivers touches outside parent bounds — tabs looked fine and
// did nothing. Route-based selection + canonical tabPress emit.
if (/androidWrap:\s*\{[^}]*position:\s*'absolute'/.test(src)) { console.error('android tab pill must not be absolute (untappable on Android)'); fail++; }
if (src.includes('pointerEvents="box-none"')) { console.error('android tab pill pointerEvents box-none banned'); fail++; }
for (const needle of ['paddingHorizontal: 14, paddingTop: 6', 'state.routes[state.index]?.name', 'navigateToTab(route.key)']) {
  if (!src.includes(needle)) { console.error('android tabs missing', needle); fail++; }
}
if (fail) process.exit(1);
console.log('check-tabs: Android pill in-flow + route-based navigation (tappable) ✓');
if (/navigation\.(navigate|emit)\(/.test(src)) { console.error('expo-router custom tabBar has no navigation prop — use navigateToTab/emitter'); fail++; }
if (fail) process.exit(1);

// v46.2: Android 3-button system nav must never overlay the pill/grid.
const theme = readFileSync(new URL('../src/theme.ts', import.meta.url), 'utf8');
if (!theme.includes('androidBottomReserve') || !theme.includes('IS_EXPO_GO ? 48')) { console.error('android system-nav reserve missing'); fail++; }
if (!src.includes('androidBottomReserve(insets.bottom)')) { console.error('tab pill must reserve system nav'); fail++; }
const rec = readFileSync(new URL('../app/reciters.tsx', import.meta.url), 'utf8');
if (!rec.includes('androidBottomReserve(insets.bottom)') || !rec.includes('marginBottom: space.lg')) { console.error('reciters clearance/search spacing missing'); fail++; }
const qib = readFileSync(new URL('../src/qibla.tsx', import.meta.url), 'utf8');
if (!qib.includes('useSharedValue') || !qib.includes('withTiming(currentAngle.current')) { console.error('qibla must glide on Reanimated UI thread'); fail++; }
if (fail) process.exit(1);
console.log('check-tabs: Android system-nav reserve + reciters spacing + qibla glide ✓');

// v48: Android capsule glides on UI thread from the press itself,
// no spring lag, no label weight shift, no scene animation lag.
for (const needle of ['glideTo(index)', "withTiming(target, { duration: 180", "animation: 'none'"]) {
  if (!src.includes(needle)) { console.error('v48 android tab smoothness missing', needle); fail++; }
}
if (src.includes('withSpring')) { console.error('android tab spring lag banned'); fail++; }
if (fail) process.exit(1);
console.log('check-tabs: Android optimistic UI-thread capsule glide, no lag ✓');

// v50: Android tab ghosting (video proof) must not regress.
// v52: freezeOnBlur was a no-op in expo-router; real freeze is
// src/FreezeTab.tsx wrapping every tab screen. Guard both.
for (const needle of ['lazy: true', 'sceneStyle: { backgroundColor: colors.bg }', 'onPressIn', 'glidingTo']) {
  if (!src.includes(needle)) { console.error('v50 android anti-ghosting missing', needle); fail++; }
}
if (src.includes('freezeOnBlur:') || src.includes('lazy: false')) { console.error('v52: freezeOnBlur is dead config in expo-router; live pre-mounted tabs cause ghosting/lag'); fail++; }
const freezeTab = readFileSync(new URL('../src/FreezeTab.tsx', import.meta.url), 'utf8');
for (const needle of ['react-freeze', 'useIsFocused', "Platform.OS !== 'android'"]) {
  if (!freezeTab.includes(needle)) { console.error('v52 FreezeTab missing', needle); fail++; }
}
for (const f of ['index.tsx','quran.tsx','ask.tsx','prayer.tsx','more.tsx']) {
  const tab = readFileSync(new URL(`../app/(tabs)/${f}`, import.meta.url), 'utf8');
  if (!tab.includes('androidFrozen(')) { console.error(`v52: tab ${f} not wrapped in androidFrozen`); fail++; }
}
const glyph = readFileSync(new URL('../src/IosGlyph.tsx', import.meta.url), 'utf8');
if (/<Mask|mask=\{/.test(glyph)) { console.error('v52: SVG Mask icons are broken/expensive on Android; use evenodd knockouts'); fail++; }
for (const f of ['prayer.tsx','quran.tsx']) {
  const tab = readFileSync(new URL(`../app/(tabs)/${f}`, import.meta.url), 'utf8');
  if (tab.includes('removeClippedSubviews')) { console.error(`v50: removeClippedSubviews ghosts on Android tab reattach (${f})`); fail++; }
}
if (fail) process.exit(1);
console.log('check-tabs: Android opaque scene, real react-freeze tabs, mask-free icons, no clipped-subview ghosting \u2713');
