#!/usr/bin/env node
/* v40 guard: auth pages stay aligned with the app design system. */
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/AuthRouter.tsx', import.meta.url), 'utf8');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };
need(src.includes('<HeroGradient style={s.splashHero}>'), 'splash emerald hero missing');
need(src.includes('<HeroGradient style={s.formHero}>'), 'form emerald hero missing');
need(src.includes('BISMILLAH'), 'Bismillah missing');
need((src.match(/<IconTile/g) || []).length >= 4, 'chubby IconTiles missing');
need(src.includes("icon={label.startsWith('Email') ? 'envelope.fill'"), 'field icon tiles missing');
need(src.includes('<Group style={s.guestGroup}>'), 'guest grouped row missing');
need(src.includes("title=\"Continue without signing\""), 'guest flow changed');
need(src.includes("finish('guest')"), 'guest finish missing');
need(src.includes('<SecondaryButton label="Sign up"'), 'sign-up secondary button missing');
need(!src.includes('coming soon'), 'decor coming-soon copy regressed');
need((src.match(/\{socialButtons\}/g) || []).length >= 3, 'social buttons must show on splash + sign in + sign up');
for (const p of ['google','apple','facebook']) need(src.includes(`auth.providers?.${p}`), p + ' button must gate on provider enabled');
if (fails.length) { console.error('check-auth-design FAILED:\n- ' + fails.join('\n- ')); process.exit(1); }
console.log('check-auth-design OK: hero, logo, chubby tiles, grouped guest row');
