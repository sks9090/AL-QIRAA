/** Session tokens in the OS keystore/keychain (expo-secure-store),
 *  never plain AsyncStorage. Values are chunked (SecureStore caps
 *  item size) under alternating generation keys: new chunks are
 *  written first and the manifest flips last, so a crash or torn
 *  write leaves the previous value intact instead of splicing old
 *  and new chunks. Legacy AsyncStorage sessions migrate (under the
 *  per-key lock) on first read and are then erased; once a secure
 *  value exists the legacy copy is never served again, so a stale
 *  rotated token cannot resurrect. Where the keystore is
 *  unavailable (web, keystore failure) storage is memory-only:
 *  the session works for this run and is never downgraded to
 *  plaintext localStorage/AsyncStorage. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const CHUNK_BYTES = 1200; // safely under SecureStore's ~2048-byte cap
const SWEEP = 32; // chunks swept on remove (covers >38KB values)
const OPTS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const safeKey = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, '_');

async function available(): Promise<boolean> {
  try { return await SecureStore.isAvailableAsync(); } catch { return false; }
}

/** Memory-only fallback store (web / no keystore): never persisted. */
const memory = new Map<string, string>();

const locks = new Map<string, Promise<unknown>>();
function locked<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn); locks.set(key, run.catch(() => {})); return run;
}

/** Split on code-point boundaries with a UTF-8 byte budget, so a
 *  chunk never exceeds the byte cap or splits a surrogate pair. */
function chunkValue(value: string): string[] {
  const parts: string[] = [];
  let cur = ''; let bytes = 0;
  for (const ch of value) {
    const cp = ch.codePointAt(0) ?? 0;
    const b = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bytes + b > CHUNK_BYTES && cur) { parts.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  if (cur || parts.length === 0) parts.push(cur);
  return parts;
}

const hash = (v: string): string => {
  let h = 5381;
  for (let i = 0; i < v.length; i++) h = ((h << 5) + h + v.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

type Manifest = { gen: 'a' | 'b'; count: number; len: number; sum: string };
async function readManifest(k: string): Promise<Manifest | null> {
  // A read ERROR must not look like "no manifest": setInner would
  // then overwrite the live generation in place, splicing chunks.
  const raw = await SecureStore.getItemAsync(`${k}.m`);
  if (!raw) return null;
  const [gen, count, len, sum] = raw.split(':');
  if ((gen !== 'a' && gen !== 'b') || !sum) return null;
  const c = Number(count); const l = Number(len);
  if (!Number.isInteger(c) || c < 0 || !Number.isInteger(l) || l < 0) return null;
  return { gen, count: c, len: l, sum };
}

async function deleteChunks(
  k: string, gen: 'a' | 'b' | null, count: number, from = 0,
): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (let i = from; i < count; i++) {
    const key = gen ? `${k}.${gen}.${i}` : `${k}.${i}`;
    jobs.push((async () => {
      try { await SecureStore.deleteItemAsync(key); } catch { /* best effort */ }
    })());
  }
  await Promise.all(jobs);
}

async function getInner(key: string): Promise<string | null> {
  if (memory.has(key)) return memory.get(key) ?? null;
  const k = safeKey(key);
  if (await available()) {
    const manifest = await readManifest(k).catch(() => undefined);
    if (manifest === undefined) return null; // unreadable: fail closed
    if (manifest) {
      let out = '';
      for (let i = 0; i < manifest.count; i++) {
        const part = await SecureStore.getItemAsync(`${k}.${manifest.gen}.${i}`).catch(() => null);
        if (part == null) return null; // torn value: fail closed, no legacy fallback
        out += part;
      }
      if (out.length !== manifest.len || hash(out) !== manifest.sum) return null;
      return out;
    }
    // Pre-generation format: `${k}.n` count + `${k}.i` chunks.
    const countRaw = await SecureStore.getItemAsync(`${k}.n`).catch(() => null);
    if (countRaw != null) {
      const count = Number(countRaw);
      if (!Number.isInteger(count) || count < 0) return null;
      let out = '';
      for (let i = 0; i < count; i++) {
        const part = await SecureStore.getItemAsync(`${k}.${i}`).catch(() => null);
        if (part == null) return null;
        out += part;
      }
      // Rewrite in generation format so the chunks also gain
      // WHEN_UNLOCKED_THIS_DEVICE_ONLY (pre-generation items used
      // the migratable default accessibility).
      await setInner(key, out).catch(() => {});
      return out;
    }
    // No secure value has ever existed: one-time legacy migration.
    const legacy = await AsyncStorage.getItem(key).catch(() => null);
    if (legacy) {
      // Migrate, then erase the plaintext copy either way: keeping
      // it after a failed secure write would leave the refresh
      // token in AsyncStorage indefinitely. The value is still
      // returned once, so this run keeps its session in memory.
      await setInner(key, legacy).catch(() => {});
      await AsyncStorage.removeItem(key).catch(() => {});
      return legacy;
    }
    return null;
  }
  // No keystore: memory-only. Erase any legacy plaintext copy so a
  // refresh token does not linger in localStorage/AsyncStorage.
  await AsyncStorage.removeItem(key).catch(() => {});
  return null;
}

async function setInner(key: string, value: string): Promise<void> {
  const k = safeKey(key);
  if (!(await available())) { memory.set(key, value); return; }
  const old = await readManifest(k);
  const gen: 'a' | 'b' = old?.gen === 'a' ? 'b' : 'a';
  const parts = chunkValue(value);
  try {
    for (let i = 0; i < parts.length; i++) {
      await SecureStore.setItemAsync(`${k}.${gen}.${i}`, parts[i], OPTS);
    }
    // Commit point: flip the manifest only once every chunk landed.
    await SecureStore.setItemAsync(
      `${k}.m`, `${gen}:${parts.length}:${value.length}:${hash(value)}`, OPTS);
  } catch (e) {
    // The old manifest (if any) still points at the intact old
    // generation; drop the half-written new chunks so no orphan
    // token fragments linger, then fail closed.
    await deleteChunks(k, gen, parts.length);
    throw e;
  }
  memory.delete(key);
  // Reclaim the previous generation, any surplus chunks this
  // generation held two writes ago, and pre-generation chunks, so
  // rotated token fragments do not persist as orphans.
  if (old) await deleteChunks(k, old.gen, Math.max(SWEEP, old.count));
  await deleteChunks(k, gen, SWEEP, parts.length);
  const legacyCount = Number(await SecureStore.getItemAsync(`${k}.n`).catch(() => null));
  if (Number.isInteger(legacyCount) && legacyCount > 0) {
    await deleteChunks(k, null, legacyCount);
    await SecureStore.deleteItemAsync(`${k}.n`).catch(() => {});
  }
  await AsyncStorage.removeItem(key).catch(() => {});
}

async function removeInner(key: string): Promise<void> {
  memory.delete(key);
  const k = safeKey(key);
  const manifest = await readManifest(k).catch(() => null);
  // Sweep both generations and the pre-generation format: a missing
  // or corrupt manifest must not strand token chunks in the keychain.
  await Promise.all([
    deleteChunks(k, 'a', Math.max(SWEEP, manifest?.gen === 'a' ? manifest.count : 0)),
    deleteChunks(k, 'b', Math.max(SWEEP, manifest?.gen === 'b' ? manifest.count : 0)),
    deleteChunks(k, null, SWEEP),
  ]);
  await SecureStore.deleteItemAsync(`${k}.m`).catch(() => {});
  await SecureStore.deleteItemAsync(`${k}.n`).catch(() => {});
  await AsyncStorage.removeItem(key).catch(() => {});
}

export const secureStorage = {
  getItem(key: string): Promise<string | null> { return locked(key, () => getInner(key)); },
  setItem(key: string, value: string): Promise<void> { return locked(key, () => setInner(key, value)); },
  removeItem(key: string): Promise<void> { return locked(key, () => removeInner(key)); },
};
