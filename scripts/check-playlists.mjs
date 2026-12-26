#!/usr/bin/env node
/* v41/v44 guard: Your Playlists are user-owned, not hardcoded;
 * and tapped numbers/text never blur.
 * - playlist CRUD/reorder/cover/reciter/shuffle/sync wiring exists
 * - PressScale has no scale/opacity press feedback (highlight only)
 * - AnimatedCount has no scale pop; adhkar counter stays sharp
 * - no pressed-opacity feedback anywhere in app/src */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = f => readFileSync(join(root, f), 'utf8');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

const playlists = read('src/playlists.ts');
for (const fn of ['createPlaylist', 'sanitizePlaylists',
  'mergePlaylists', 'playlistsForSync', 'moveItem', 'playlistQueue']) {
  need(playlists.includes(`function ${fn}`) || playlists.includes(`const ${fn}`),
    `playlists.ts missing ${fn}`);
}
need(playlists.includes('deletedAt'), 'delete tombstone missing');
need(playlists.includes('coverUri'), 'cover picture missing');

const detail = read('app/playlists/[id].tsx');
for (const s of ['launchImageLibraryAsync', 'Add Surahs', 'Playlist Reciter',
  'Shuffle', 'moveItem', 'Delete Playlist', 'Duplicate Playlist',
  'headerRight', 'Cover colour', 'Cover icon']) {
  need(detail.includes(s), `playlist detail missing ${s}`);
}
const index = read('app/playlists/index.tsx');
need(index.includes('New Playlist') && index.includes('visiblePlaylists'),
  'playlist list missing create/yours');
const home = read('app/(tabs)/index.tsx');
need(home.includes('PlaylistCard') && home.includes('New Playlist'),
  'home rail missing user playlists');
const player = read('app/now-playing.tsx');
need(player.includes('playlistQueue') && player.includes('PlaylistCover')
  && player.includes('Your Playlist'), 'player playlist support missing');
need(player.includes("from '@react-native-community/slider'"),
  'native slider missing');
const store = read('src/store.tsx');
need(store.includes('alqiraa:playlists') && store.includes('savePlaylist'),
  'playlist persistence missing');
need(detail.includes('ReciterAvatar id={reciter.id}'),
  'playlist reciter row must show the reciter face, not a generic icon');
need(!detail.includes('<Row icon="person.fill" title="Reciter"'),
  'generic person icon on playlist reciter row');
need(detail.includes('action="Add surahs"') && detail.includes('rowPlayText'),
  'Add/Play clarity missing');
need(detail.includes("title: 'Edit Playlist'") && !detail.includes('headerTitle'),
  'playlist header must be static Edit Playlist, never typed text (ghosting)');
need(!/Stack\.Screen[\s\S]{0,200}?title:\s*[^\n]*(playlist\.title|headerTitle)/.test(detail),
  'typed playlist title must never feed the native header');
const layout = read('app/_layout.tsx');
need(layout.includes('playlists/[id]') && layout.includes("'Edit Playlist'"),
  'layout playlist header must match static Edit Playlist (no swap on mount)');
need(!player.includes("title: playlist?.title"),
  'now-playing header must not carry typed playlist title');
need(home.includes('title="Your Playlists"'), 'home rail must be Your Playlists');
for (const f of ['app/(tabs)/index.tsx','app/playlists/index.tsx','app/now-playing.tsx','src/firstrun.ts','README.md']) {
  need(!read(f).includes('Made For You'), `${f} still says Made For You`);
  need(!/Curated mix|MIXES|mixById|playlistFromMix/.test(read(f)), `${f} still has premade playlists`);
}
const sync = read('src/sync.ts');
need(sync.includes('mergePlaylists') && sync.includes('playlistsForSync'),
  'playlist sync missing');

/* Sharp press feedback */
const ui = read('src/ui.tsx');
const pressScale = ui.slice(ui.indexOf('export const PressScale'),
  ui.indexOf('Islamic geometric'));
need(!/transform|opacity:/.test(pressScale.replace(/\/\*[\s\S]*?\*\//g, '')),
  'PressScale must not scale/fade content (blurry numbers)');
need(pressScale.includes('backgroundColor'), 'PressScale highlight missing');
const animatedCount = ui.slice(ui.indexOf('export const AnimatedCount'),
  ui.indexOf('iOS large-title'));
need(!/transform|Animated\./.test(animatedCount.replace(/\/\*[\s\S]*?\*\//g, '')),
  'AnimatedCount must not scale digits');
need(animatedCount.includes('tabular-nums'), 'AnimatedCount tabular missing');
const adhkar = read('app/adhkar/[category].tsx');
need(adhkar.includes('AnimatedCount') && adhkar.includes('countPill'),
  'adhkar counter missing');

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
for (const file of [...walk(join(root, 'app')), ...walk(join(root, 'src'))]) {
  if (!file.endsWith('.tsx')) continue;
  const src = readFileSync(file, 'utf8');
  if (/pressed\s*&&\s*\{\s*opacity/.test(src) || /opacity:\s*pressed/.test(src)
    || /\(pressed \|\|[^)]*\)\s*&&\s*\{\s*opacity/.test(src)) {
    fails.push(`${file.slice(root.length)}: pressed opacity blurs text/numbers`);
  }
  if (src.includes('android_ripple')) {
    fails.push(`${file.slice(root.length)}: android ripple over content`);
  }
}

if (fails.length) {
  console.error('check-playlists FAILED:\n- ' + fails.join('\n- '));
  process.exit(1);
}
console.log('check-playlists OK: user playlists editable/synced, press feedback sharp');
