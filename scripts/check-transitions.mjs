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
console.log('check-transitions OK: opaque screens, native slide, exact-section anchors');
