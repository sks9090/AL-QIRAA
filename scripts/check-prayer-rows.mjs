#!/usr/bin/env node
/**
 * v39 guard: Prayer rows must never truncate Sunrise/Jumu'ah/Maghrib
 * or wrap the Arabic name mid-word (splitting its letters).
 * The name + Arabic stack in the flexible column; Arabic is one line
 * and never shrinks. Tomorrow strip names wrap, never truncate.
 */
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../app/(tabs)/prayer.tsx', import.meta.url), 'utf8');
const fails = [];
const need = (cond, msg) => { if (!cond) fails.push(msg); };

need(src.includes('style={s.prayerNameBlock}'), 'prayer name/Arabic stacked block missing');
need(/prayerNameBlock: \{ flex: 1, minWidth: 0 \}/.test(src), 'prayerNameBlock must flex with minWidth 0');
need(/prayerArabic: \{[^}]*flexShrink: 0/.test(src), 'prayerArabic must not shrink (letters split)');
need(!/prayerArabic: \{[^}]*flexShrink: 1/.test(src), 'prayerArabic flexShrink 1 regressed');
need(/numberOfLines=\{1\}\n\s+style=\{\[ARABIC_ROW/.test(src), 'Arabic row name must be numberOfLines 1');
need(src.includes('adjustsFontSizeToFit'), 'prayer name must shrink-to-fit instead of truncating');
need(/tomorrowName: \{[^}]*textAlign: 'center'/.test(src), 'tomorrow names centred');
need(/numberOfLines=\{2\} adjustsFontSizeToFit/.test(src), 'tomorrow names wrap to 2 lines, not truncate');

if (fails.length) {
  console.error('check-prayer-rows FAILED:\n- ' + fails.join('\n- '));
  process.exit(1);
}
console.log('check-prayer-rows OK: full prayer names, Arabic one line, tomorrow wraps');
