#!/usr/bin/env node
/* Save backup / Restore backup must stay exactly the same size.
 * Zakaria, 2026-12-26: "one it's kind of big and the other one is
 * kind of small... make the size the same" — the longer Restore label
 * was auto-shrunk by adjustsFontSizeToFit while Save stayed full size.
 * This guard fails if the pair ever diverges again:
 * - both buttons spread the ONE shared BACKUP_BUTTON_METRICS object
 *   and the ONE shared BACKUP_BUTTON_STYLE (equal flex/minHeight)
 * - PrimaryButton's fixed-size branch never auto-shrinks the label
 * - the shared metrics keep label/icon/padding pinned to one value */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let n = 0;
const ok = (cond, msg) => { n++; if (!cond) { console.error('check-backup-buttons FAIL:', msg); process.exit(1); } };

const downloads = readFileSync(join(root, 'app/downloads.tsx'), 'utf8');
const ui = readFileSync(join(root, 'src/ui.tsx'), 'utf8');

// One shared metrics + style definition, with pinned equal values.
ok(/const BACKUP_BUTTON_METRICS = \{ fixedLabelSize: 14, fixedIconSize: 16, fixedPaddingHorizontal: 12 \}/.test(downloads),
  'BACKUP_BUTTON_METRICS must pin fixedLabelSize 14 / fixedIconSize 16 / fixedPaddingHorizontal 12');
ok(/const BACKUP_BUTTON_STYLE = \{ flex: 1, minHeight: 58, paddingVertical: 10 \}/.test(downloads),
  'BACKUP_BUTTON_STYLE must pin flex 1 / minHeight 58 / paddingVertical 10 for both pills');

// Both buttons use the shared objects; neither sets its own sizing.
for (const label of ['Save backup', 'Restore backup']) {
  const i = downloads.indexOf(`label="${label}"`);
  ok(i >= 0, `${label} button missing`);
  const snippet = downloads.slice(i, i + 220);
  ok(snippet.includes('{...BACKUP_BUTTON_METRICS}'), `${label} must spread BACKUP_BUTTON_METRICS`);
  ok(snippet.includes('style={BACKUP_BUTTON_STYLE}'), `${label} must use BACKUP_BUTTON_STYLE`);
  ok(!/fixedLabelSize|fixedIconSize|fixedPaddingHorizontal|minHeight|fontSize/.test(snippet.replace('{...BACKUP_BUTTON_METRICS}', '')),
    `${label} must not set its own size props`);
}
ok((downloads.match(/\{\.\.\.BACKUP_BUTTON_METRICS\}/g) ?? []).length === 2,
  'exactly the two backup buttons spread BACKUP_BUTTON_METRICS');
// Equal halves, side by side.
ok((downloads.match(/<View style=\{\{ flex: 1 \}\}>\s*<PrimaryButton icon="square\.and\.arrow\.(up|down)"/g) ?? []).length === 2,
  'both backup buttons sit in equal flex:1 halves');

// PrimaryButton fixed branch: fixed font size/line height, icon size
// from the shared prop, and crucially NO adjustsFontSizeToFit there.
const fixedBranch = ui.match(/\{fixed\s*\? <Text[^>]*>/)?.[0] ?? '';
ok(fixedBranch.includes('numberOfLines={2}'), 'fixed label wraps to 2 lines instead of shrinking');
ok(fixedBranch.includes('fontSize: fixedLabelSize'), 'fixed label uses the shared fixedLabelSize');
ok(!fixedBranch.includes('adjustsFontSizeToFit'), 'fixed label must NOT auto-shrink (the original bug)');
ok(ui.includes('size={fixedIconSize ?? 17}'), 'icon size comes from the shared fixedIconSize');
ok(ui.includes('paddingHorizontal: fixedPaddingHorizontal'), 'padding comes from the shared fixedPaddingHorizontal');

console.log(`check-backup-buttons: ${n} checks passed`);
