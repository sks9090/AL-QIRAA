import AsyncStorage from '@react-native-async-storage/async-storage';
import { IS_REAL_BUILD } from './buildEnv';

/**
 * Fast storage layer. In development/store builds this is MMKV
 * (synchronous, memory-mapped, ~30x faster than AsyncStorage).
 * Expo Go cannot load the MMKV native module, so there we fall
 * back to AsyncStorage with the exact same interface. Existing
 * AsyncStorage values migrate into MMKV on first read, so an
 * upgrade never loses settings/bookmarks/history.
 */

type Mmkv = {
  getString: (k: string) => string | undefined;
  set: (k: string, v: string) => void;
  remove: (k: string) => boolean;
  getAllKeys: () => string[];
};

let mmkv: Mmkv | null = null;
const mmkvGet = (k: string) => { try { return mmkv?.getString(k); } catch { mmkv = null; return undefined; } };
const mmkvSet = (k: string, v: string) => { try { mmkv?.set(k, v); return !!mmkv; } catch { mmkv = null; return false; } };
if (IS_REAL_BUILD) {
  try {
    // Lazy require: importing MMKV in Expo Go would crash at load.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createMMKV } = require('react-native-mmkv');
    mmkv = createMMKV({ id: 'alqiraa' }) as Mmkv;
  } catch {
    mmkv = null;
  }
}

export const storageBackend = mmkv ? 'mmkv' : 'async-storage';

/** Migration-race guard. A first read that misses MMKV awaits the
 *  legacy AsyncStorage copy; without this, a setItem/removeItem
 *  landing during that await was overwritten/resurrected when the
 *  migration resumed and blindly wrote the stale legacy value.
 *  Every write bumps the key's epoch; a migration only commits if
 *  the epoch is unchanged (and MMKV is still empty), otherwise it
 *  returns whatever the newer write left. Concurrent first reads
 *  share one migration. */
const epochs = new Map<string, number>();
const migrations = new Map<string, Promise<string | null>>();
const bumpEpoch = (key: string) => epochs.set(key, (epochs.get(key) ?? 0) + 1);

async function getItem(key: string): Promise<string | null> {
  if (mmkv) {
    const v = mmkv.getString(key);
    if (v !== undefined) return v;
    const pending = migrations.get(key);
    if (pending) return pending;
    const epoch = epochs.get(key) ?? 0;
    const migration = (async (): Promise<string | null> => {
      const legacy = await AsyncStorage.getItem(key).catch(() => null);
      if ((epochs.get(key) ?? 0) !== epoch) {
        // A newer write/remove won while we read: never clobber or
        // resurrect. The legacy copy is superseded either way.
        if (legacy != null) AsyncStorage.removeItem(key).catch(() => {});
        return mmkv!.getString(key) ?? null;
      }
      if (legacy != null) {
        if (mmkv!.getString(key) === undefined) mmkv!.set(key, legacy);
        AsyncStorage.removeItem(key).catch(() => {});
        return mmkv!.getString(key) ?? legacy;
      }
      return null;
    })().finally(() => {
      if (migrations.get(key) === migration) migrations.delete(key);
    });
    migrations.set(key, migration);
    return migration;
  }
  return AsyncStorage.getItem(key);
}

async function setItem(key: string, value: string): Promise<void> {
  bumpEpoch(key);
  if (mmkv && mmkvSet(key, value)) { AsyncStorage.removeItem(key).catch(()=>{}); return; }
  return AsyncStorage.setItem(key, value);
}

async function removeItem(key: string): Promise<void> {
  bumpEpoch(key);
  if (mmkv) mmkv.remove(key);
  return AsyncStorage.removeItem(key);
}

async function getAllKeys(): Promise<readonly string[]> {
  const legacy = await AsyncStorage.getAllKeys().catch(() => [] as string[]);
  if (!mmkv) return legacy;
  return Array.from(new Set([...mmkv.getAllKeys(), ...legacy]));
}

async function multiRemove(keys: readonly string[]): Promise<void> {
  keys.forEach(bumpEpoch);
  if (mmkv) keys.forEach(k => mmkv!.remove(k));
  return AsyncStorage.multiRemove([...keys]);
}

const storage = { getItem, setItem, removeItem, getAllKeys, multiRemove };
export default storage;
