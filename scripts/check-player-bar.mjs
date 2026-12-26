// One-player-bar checks: compile the real src/playerBar.ts and prove
// the global mini-player can never stack on a route that renders its
// own bar — reader (any surah, any playback owner) or Now Playing.
import { execSync } from 'child_process';
import { createRequire } from 'module';
import { mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const out = mkdtempSync(join(tmpdir(), 'alqiraa-playerbar-'));
execSync(
  `./node_modules/.bin/tsc src/playerBar.ts --ignoreConfig --module commonjs --target es2020 --outDir ${out}`,
  { stdio: 'pipe' },
);
const require = createRequire(import.meta.url);
const { routeHasOwnPlayerBar, routeHidesMiniPlayer, shouldShowMiniPlayer, MINI_PLAYER_CLEARANCE } = require(join(out, 'playerBar.js'));

let checks = 0;
const fail = msg => { console.error('FAIL:', msg); process.exit(1); };
const eq = (got, want, msg) => { checks++; if (got !== want) fail(`${msg}: got ${got}, want ${want}`); };

const miniFromReader = { fromReader: true, surahNo: 18 };
const miniFromNowPlaying = { surahNo: 18 }; // no fromReader — the screenshot bug
const miniOtherSurah = { fromReader: true, surahNo: 67 };

// Reader route: mini hidden whoever owns playback, whichever surah.
for (const mini of [miniFromReader, miniFromNowPlaying, miniOtherSurah]) {
  eq(shouldShowMiniPlayer('/surah/18', mini), false, 'mini hidden in reader');
  eq(shouldShowMiniPlayer('/surah/2', mini), false, 'mini hidden in any reader');
  eq(shouldShowMiniPlayer('/surah/18/', mini), false, 'trailing slash reader');
  eq(shouldShowMiniPlayer('/surah/18?ayah=19', mini), false, 'reader with query');
}
// Now Playing route: mini hidden.
eq(shouldShowMiniPlayer('/now-playing', miniFromNowPlaying), false, 'mini hidden in now-playing');
eq(shouldShowMiniPlayer('/now-playing?surah=18&ayah=19', miniFromNowPlaying), false, 'now-playing query');
// Everywhere else: mini shows (Spotify-style persistence).
for (const path of ['/', '/quran', '/prayer', '/more', '/adhkar', '/playlists', '/reciters']) {
  eq(shouldShowMiniPlayer(path, miniFromNowPlaying), true, `mini shows on ${path}`);
}
// Auth: mini never covers Sign up / Sign in buttons.
for (const path of ['/auth', '/auth-callback', '/auth?first=1']) {
  eq(shouldShowMiniPlayer(path, miniFromNowPlaying), false, `mini hidden on ${path}`);
  eq(routeHidesMiniPlayer(path), true, `routeHidesMiniPlayer ${path}`);
}
eq(MINI_PLAYER_CLEARANCE >= 140, true, 'mini clearance reserves scroll room');
// No session: no bar from the mini anywhere.
eq(shouldShowMiniPlayer('/', null), false, 'no mini, no bar');
eq(shouldShowMiniPlayer('/surah/18', null), false, 'no mini in reader');
// Lookalike routes are not reader routes.
eq(routeHasOwnPlayerBar('/surahs'), false, '/surahs is not a reader');
eq(routeHasOwnPlayerBar('/surah'), false, '/surah alone is not a reader');
eq(routeHasOwnPlayerBar('/surah/18/extra'), false, 'nested path is not the reader');

// Wiring: MiniPlayer must use this decision, and the reader bar must
// control an external session instead of leaving it bar-less.
const miniSrc = readFileSync('src/MiniPlayer.tsx', 'utf8');
checks++; if (!miniSrc.includes('shouldShowMiniPlayer(pathname, mini ?? shown)') && miniSrc.includes('!routeAllows')) fail('MiniPlayer does not use shouldShowMiniPlayer');
const readerSrc = readFileSync('app/surah/[id].tsx', 'utf8');
checks++; if (!readerSrc.includes('externalMini')) fail('reader bar does not adopt external mini session');

console.log(`check-player-bar: ${checks} checks passed`);
