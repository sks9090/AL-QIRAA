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
