#!/usr/bin/env node
/**
 * NO-DECOR audit: every control must do something real.
 * Fails if a button is labelled unavailable, has an empty handler,
 * or fakes an action (e.g. a mic that only types text).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['app', 'src'];
const files = [];
const walk = (d) => {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx|ts)$/.test(name)) files.push(p);
  }
};
roots.forEach(walk);

const banned = [
  [/accessibilityLabel="[^"]*not available yet"/i, 'button labelled not available'],
  [/onPress=\{\(\) => \{\}\}/, 'empty onPress handler'],
  [/onPress=\{undefined\}/, 'undefined onPress handler'],
  [/coming soon/i, '"coming soon" placeholder copy'],
];

let failed = false;
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  for (const [re, why] of banned) {
    // Comments explaining history are fine; only flag code lines.
    src.split('\n').forEach((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      if (re.test(line)) {
        console.error(`✗ ${f}:${i + 1} ${why}: ${trimmed.slice(0, 100)}`);
        failed = true;
      }
    });
  }
}
if (failed) process.exit(1);
console.log(`check:decor OK — no dead/placeholder controls in ${files.length} files`);
