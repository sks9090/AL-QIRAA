// v36 functionality guards: compile pure logic + static assertions
// for the audit fixes so they cannot regress.
import { execSync } from 'child_process';
import { createRequire } from 'module';
import { mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'alqiraa-v36-'));
execSync(`./node_modules/.bin/tsc src/region.ts src/reciterSwitch.ts --ignoreConfig --module commonjs --target es2020 --outDir ${out}`, { cwd: root, stdio: 'pipe' });
const require = createRequire(import.meta.url);
const { zonedWallToInstant, formatHHMMInZone } = require(join(out, 'region.js'));
const { decideBeginSwitch } = require(join(out, 'reciterSwitch.js'));
let n = 0; const eq=(a,b,m)=>{n++; if(a!==b){console.error('FAIL',m,a,b);process.exit(1);}};
const has=(f,s,m)=>{n++; if(!readFileSync(join(root,f),'utf8').includes(s)){console.error('FAIL',m);process.exit(1);}};
const hasnt=(f,s,m)=>{n++; if(readFileSync(join(root,f),'utf8').includes(s)){console.error('FAIL',m);process.exit(1);}};
// DST gap -> first valid instant (02:00 BST), ambiguous -> first (01:30 BST)
eq(formatHHMMInZone(zonedWallToInstant({year:2026,month:3,day:29},1,30,'Europe/London'),'Europe/London'),'02:00','dst gap');
eq(zonedWallToInstant({year:2026,month:10,day:25},1,30,'Europe/London').toISOString(),'2026-10-25T00:30:00.000Z','dst ambiguous first');
eq(decideBeginSwitch({audible:'a',target:'a',pendingTarget:'b',hasLiveQueue:true}),'cancel-pending','switch back cancels');
has('src/api.ts','memCache.delete(key)','poisoned cache evict');
has('src/auth.tsx','secureStorage.removeItem(k)','session token cleared from keychain');
has('src/auth.tsx','sessionGenRef','session resurrection guard');
has('src/auth.tsx','upsertBookmark','bookmark note apply');
has('src/store.tsx','wipeGen','wipe generation');
has('src/store.tsx','migratedArabic30','arabic30 migration once');
has('src/notifications.ts','upcoming.length === 0) return -1','offline keeps schedule');
has('src/notifications.ts','notifications: settings.notifications','signature master toggle');
has('src/ui.tsx','flat?.opacity !== 0','pressscale sharp highlight, invisible stays invisible');
hasnt('src/ui.tsx','baseOpacity','pressscale no opacity fade (blurry numbers)');
has('src/ui.tsx','delay > 0 ? 0 : 1','fadein no flash');
has('app/surah/[id].tsx','(!playing || wholePlaying)','play whole stays');
has('app/(tabs)/ask.tsx','askGenRef','ask new cancels');
has('app/(tabs)/more.tsx','stopPreview(); update({ reciter: id })','preview stops on select');
has('app/downloads.tsx',"display: 'none'","downloads search header hidden");
hasnt('app/now-playing.tsx','accessibilityLabel={`Reciter ${reciter.label}, your last selected reciter`}','reciter pill not fake');
console.log(`check-v36: ${n} checks passed`);
