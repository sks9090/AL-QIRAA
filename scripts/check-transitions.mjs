// v42 guard: no entrance fade (ghosting), exact-section anchors.
import { readFileSync } from 'node:fs';
const ui = readFileSync('src/ui.tsx','utf8');
const layout = readFileSync('app/_layout.tsx','utf8');
const profile = readFileSync('app/profile.tsx','utf8');
const more = readFileSync('app/(tabs)/more.tsx','utf8');
const prayer = readFileSync('app/(tabs)/prayer.tsx','utf8');
const fail = m => { console.error('check-transitions FAIL:', m); process.exit(1); };
const fade = ui.slice(ui.indexOf('export const FadeIn'), ui.indexOf('Pressable with a native-style'));
if (/opacity:|withTiming|Reanimated\.View/.test(fade)) fail('FadeIn must be opaque/instant');
if (!layout.includes("animation: 'slide_from_right'")) fail('native slide missing');
if (!layout.includes('contentStyle: { backgroundColor: colors.bg }')) fail('opaque content bg missing');
for (const sec of ['reading','audio','prayer','appearance'])
  if (!profile.includes(`/more?section=${sec}`)) fail(`profile row -> ${sec} missing`);
if (profile.includes("navigate('/more')") && (profile.match(/navigate\('\/more'\)/g)||[]).length > 1) fail('bare /more row remains');
if (!prayer.includes('/more?section=prayer')) fail('prayer place row anchor missing');
for (const sec of ['reading','audio','prayer','appearance'])
  if (!more.includes(`anchor('${sec}')`) || !more.includes(`anchorStyle('${sec}')`)) fail(`more anchor ${sec} missing`);
if (!more.includes('scrollTo') || !more.includes('setHighlight')) fail('scroll+highlight missing');
// Native back everywhere: no custom headerLeft, no back pill,
// auth uses the native Stack header (not headerShown:false).
const auth = readFileSync('src/AuthRouter.tsx','utf8');
if (/headerLeft/.test(layout+auth)) fail('custom headerLeft back found');
if (layout.includes('name="auth"') && /name="auth"[^>]*headerShown: false/.test(layout)) fail('auth header hidden (custom back)');
if (/borderRadius: radius\.pill[^}]*Back|s\.back[^}]*radius\.pill/.test(auth)) fail('custom back pill in auth');
if (auth.includes('backgroundColor: colors.surface, borderColor: colors.border }, pressed') && auth.includes('accessibilityLabel="Back"')) fail('custom back pill in auth');
const uiSrc = readFileSync('src/ui.tsx','utf8');
if (uiSrc.includes('export function BackButton')) fail('custom BackButton component remains');
// Social automatic only on Sign up, never Sign in/splash.
const socialUses = (auth.match(/\{socialButtons\}/g) || []).length;
if (socialUses !== 1) fail(`social buttons must render once (Sign up only), found ${socialUses}`);
const signupAt = auth.indexOf("step === 'signup'");
const socialAt = auth.indexOf('{socialButtons}');
if (!(socialAt > signupAt)) fail('social buttons not inside Sign up step');
console.log('check-transitions OK: opaque screens, native slide, exact-section anchors, native back, social signup-only');
