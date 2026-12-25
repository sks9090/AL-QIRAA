import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

/**
 * Fast storage layer. In development/store builds this is MMKV
 * (synchronous, memory-mapped, ~30x faster than AsyncStorage).
 * Expo Go cannot load the MMKV native module, so there we fall
 * back to AsyncStorage with the exact same interface. Existing
 * AsyncStorage values migrate into MMKV on first read, so an
 * upgrade never loses settings/bookmarks/history.
 */
const IS_REAL_BUILD =
  Constants.appOwnership !== 'expo' &&
  Constants.executionEnvironment !== 'storeClient';

type Mmkv = {
  getString: (k: string) => string | undefined;
  set: (k: string, v: string) => void;
  remove: (k: string) => boolean;
  getAllKeys: () => string[];
};

let mmkv: Mmkv | null = null;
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

async function getItem(key: string): Promise<string | null> {
  if (mmkv) {
    const v = mmkv.getString(key);
    if (v !== undefined) return v;
    const legacy = await AsyncStorage.getItem(key).catch(() => null);
    if (legacy != null) {
      mmkv.set(key, legacy);
      AsyncStorage.removeItem(key).catch(() => {});
    }
    return legacy;
  }
  return AsyncStorage.getItem(key);
}

async function setItem(key: string, value: string): Promise<void> {
  if (mmkv) { mmkv.set(key, value); return; }
  return AsyncStorage.setItem(key, value);
}

async function removeItem(key: string): Promise<void> {
  if (mmkv) mmkv.remove(key);
  return AsyncStorage.removeItem(key);
}

async function getAllKeys(): Promise<readonly string[]> {
  const legacy = await AsyncStorage.getAllKeys().catch(() => [] as string[]);
  if (!mmkv) return legacy;
  return Array.from(new Set([...mmkv.getAllKeys(), ...legacy]));
}

async function multiRemove(keys: readonly string[]): Promise<void> {
  if (mmkv) keys.forEach(k => mmkv!.remove(k));
  return AsyncStorage.multiRemove([...keys]);
}

const storage = { getItem, setItem, removeItem, getAllKeys, multiRemove };
export default storage;
