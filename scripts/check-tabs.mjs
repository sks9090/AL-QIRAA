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
for (const needle of ['glideTo(index)', "withTiming(target, { duration: 240", "animation: 'none'"]) {
  if (!src.includes(needle)) { console.error('v48 android tab smoothness missing', needle); fail++; }
}
if (src.includes('withSpring')) { console.error('android tab spring lag banned'); fail++; }
if (fail) process.exit(1);
console.log('check-tabs: Android optimistic UI-thread capsule glide, no lag ✓');

// v50: Android tab ghosting (video proof) must not regress.
for (const needle of ['freezeOnBlur: true', 'lazy: true', 'sceneStyle: { backgroundColor: colors.bg }']) {
  if (!src.includes(needle)) { console.error('v50 android anti-ghosting missing', needle); fail++; }
}
if (src.includes('freezeOnBlur: false') || src.includes('lazy: false')) { console.error('v50: live pre-mounted tabs cause ghosting/lag'); fail++; }
for (const f of ['prayer.tsx','quran.tsx']) {
  const tab = readFileSync(new URL(`../app/(tabs)/${f}`, import.meta.url), 'utf8');
  if (tab.includes('removeClippedSubviews')) { console.error(`v50: removeClippedSubviews ghosts on Android tab reattach (${f})`); fail++; }
}
if (fail) process.exit(1);
console.log('check-tabs: Android opaque scene, frozen blurred tabs, no clipped-subview ghosting \u2713');
