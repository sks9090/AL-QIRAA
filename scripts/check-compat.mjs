/* v51 compatibility guard: old+new devices, responsive everywhere,
 * no lag regression. Fails if the OS floor drifts up silently, the
 * responsive column disappears, or the v50 tab fix regresses. */
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let fail = 0;
const check = (c, m) => { if (!c) { console.error('FAIL', m); fail++; } };
const app = JSON.parse(read('app.json')).expo;
const plugin = app.plugins.find(p => Array.isArray(p) && p[0] === 'expo-build-properties');
check(!!plugin, 'expo-build-properties plugin missing (OS floor unpinned)');
check(plugin?.[1]?.android?.minSdkVersion === 24, 'Android minSdk must stay 24 (Android 7+)');
check(plugin?.[1]?.ios?.deploymentTarget === '16.4', 'iOS deploymentTarget must stay 16.4');
check(app.ios.deploymentTarget === '16.4', 'app.json ios.deploymentTarget must be 16.4');
check(app.ios.supportsTablet === true, 'iPad support must stay on');
check(app.orientation === 'default', 'orientation must allow tablet/TV landscape (phones lock at runtime)');
check(app.android.permissions.includes('SCHEDULE_EXACT_ALARM'), 'exact-alarm permission missing');
const root = read('app/_layout.tsx');
check(root.includes('contentMaxWidth(windowWidth)'), 'responsive centred column missing in root layout');
check(root.includes('windowWidth < 600'), 'phone-only portrait lock missing');
const tabs = read('app/(tabs)/_layout.tsx');
check(!tabs.includes('freezeOnBlur:') && read('src/FreezeTab.tsx').includes('react-freeze') && tabs.includes('lazy: true') &&
      tabs.includes("animation: 'none'") && tabs.includes('sceneStyle'),
  'v52 Android real-freeze tab fix regressed');
const resp = read('src/responsive.ts');
check(resp.includes('IS_CONSTRAINED_DEVICE') && resp.includes('contentMaxWidth'),
  'responsive/device-tier module incomplete');
const playback = read('src/playback.ts');
check(playback.includes('IS_CONSTRAINED_DEVICE ? 2 : 5'), 'old-device preload tier missing');
if (fail) process.exit(1);
console.log('check-compat: Android 7+/iOS 16.4+ pinned, responsive column, old-device tiers, v52 real-freeze tabs intact ✓');
