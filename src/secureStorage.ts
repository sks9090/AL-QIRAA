/** Session tokens in the OS keystore/keychain (expo-secure-store),
 *  not plain AsyncStorage. Values are chunked (SecureStore caps
 *  item size); legacy AsyncStorage sessions migrate on first read
 *  and are then erased. Falls back to AsyncStorage only where the
 *  keystore is unavailable, so sign-in never breaks. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const CHUNK = 1600;
const safeKey = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, '_');

async function available(): Promise<boolean> {
  try { return await SecureStore.isAvailableAsync(); } catch { return false; }
}

const locks = new Map<string, Promise<unknown>>();
function locked<T>(key:string, fn:()=>Promise<T>):Promise<T>{
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn); locks.set(key, run.catch(()=>{})); return run;
}
export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const k = safeKey(key);
    if (await available()) {
      try {
        const countRaw = await SecureStore.getItemAsync(`${k}.n`);
        const count = Number(countRaw);
        if (countRaw != null && count === 0) return '';
        if (Number.isInteger(count) && count > 0) {
          let out = '';
          for (let i = 0; i < count; i++) {
            const part = await SecureStore.getItemAsync(`${k}.${i}`);
            if (part == null) return null;
            out += part;
          }
          return out;
        }
      } catch { /* fall through to legacy */ }
    }
    const legacy = await AsyncStorage.getItem(key).catch(() => null);
    if (legacy) {
      await secureStorage.setItem(key, legacy).catch(() => {});
      AsyncStorage.removeItem(key).catch(() => {});
    }
    return legacy;
  },
  setItem(key: string, value: string): Promise<void> { return locked(key, () => secureStorage.setItemInner(key, value)); },
  async setItemInner(key: string, value: string): Promise<void> {
    const k = safeKey(key);
    if (!(await available())) { await AsyncStorage.setItem(key, value); return; }
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK) parts.push(value.slice(i, i + CHUNK));
    for (let i = 0; i < parts.length; i++) {
      await SecureStore.setItemAsync(`${k}.${i}`, parts[i]);
    }
    const oldCount = Number(await SecureStore.getItemAsync(`${k}.n`).catch(()=>null));
    await SecureStore.setItemAsync(`${k}.n`, String(parts.length));
    if (Number.isInteger(oldCount)) for (let i=parts.length;i<oldCount;i++) await SecureStore.deleteItemAsync(`${k}.${i}`).catch(()=>{});
    AsyncStorage.removeItem(key).catch(() => {});
  },
  removeItem(key: string): Promise<void> { return locked(key, () => secureStorage.removeItemInner(key)); },
  async removeItemInner(key: string): Promise<void> {
    const k = safeKey(key);
    try {
      const count = Number(await SecureStore.getItemAsync(`${k}.n`));
      if (Number.isInteger(count)) {
        for (let i = 0; i < count; i++) await SecureStore.deleteItemAsync(`${k}.${i}`).catch(() => {});
      }
      for (let i = Number.isInteger(count)?count:0; i < (Number.isInteger(count)?count:0)+8; i++)
        await SecureStore.deleteItemAsync(`${k}.${i}`).catch(() => {});
      await SecureStore.deleteItemAsync(`${k}.n`).catch(() => {});
    } catch { /* best effort */ }
    await AsyncStorage.removeItem(key).catch(() => {});
  },
};
