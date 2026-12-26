import AsyncStorage from './storage';
import { fetchWithTimeout } from './net';

const BASE = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1';

export const COLLECTIONS = [
  { id: 'bukhari', name: 'Sahih al-Bukhari', arabic: 'صحيح البخاري', grade: 'Sahih (authentic)' },
  { id: 'muslim', name: 'Sahih Muslim', arabic: 'صحيح مسلم', grade: 'Sahih (authentic)' },
  { id: 'abudawud', name: 'Sunan Abu Dawud', arabic: 'سنن أبي داود', grade: 'Mixed grades — see references' },
  { id: 'tirmidhi', name: 'Jami at-Tirmidhi', arabic: 'جامع الترمذي', grade: 'Mixed grades — see references' },
  { id: 'nasai', name: "Sunan an-Nasa'i", arabic: 'سنن النسائي', grade: 'Mixed grades — see references' },
  { id: 'ibnmajah', name: 'Sunan Ibn Majah', arabic: 'سنن ابن ماجه', grade: 'Mixed grades — see references' },
  { id: 'nawawi', name: '40 Hadith of an-Nawawi', arabic: 'الأربعون النووية', grade: 'Widely accepted collection' },
  { id: 'qudsi', name: '40 Hadith Qudsi', arabic: 'الأربعون القدسية', grade: 'Widely accepted collection' },
  { id: 'malik', name: 'Muwatta Malik', arabic: 'موطأ مالك', grade: 'Early collection' },
] as const;

export type Hadith = { number: number; arabicNumber: number; text: string; arabic: string; grades: string[] };

export const isCollectionId = (id: unknown): id is string =>
  typeof id === 'string' && COLLECTIONS.some(c => c.id === id);

/** Cached payloads expire: a poisoned/wrong response must not be
 *  served forever. Entries are envelopes { t, v }; anything else
 *  (legacy raw JSON, corrupt, future-stamped, wrong shape) is
 *  evicted and refetched, never trusted. */
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_CACHED_CHARS = 8_000_000;

const isRecord = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** In-memory layer over the AsyncStorage cache: repeat reads in the
 *  same launch skip storage + JSON.parse entirely, and concurrent
 *  callers (e.g. the parallel collection warmup, which all need the
 *  one shared info.json) share a single in-flight load instead of
 *  stampeding storage/network. Same TTL + validation as disk —
 *  a memory hit is re-validated per caller, since info.json is
 *  validated per collection. Bounded: parsed sections are large. */
const MEMORY_MAX_ENTRIES = 16;
const memoryCache = new Map<string, { t: number; v: unknown }>();
const inFlight = new Map<string, Promise<any>>();

function remember(key: string, t: number, v: unknown): void {
  memoryCache.delete(key); // refresh LRU position
  memoryCache.set(key, { t, v });
  while (memoryCache.size > MEMORY_MAX_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest === undefined) break;
    memoryCache.delete(oldest);
  }
}

async function loadCachedJson(
  key: string, url: string, validate: (v: unknown) => boolean,
): Promise<any> {
  let stale: unknown;
  const mem = memoryCache.get(key);
  if (mem && mem.t <= Date.now() && validate(mem.v)) {
    if (Date.now() - mem.t < CACHE_TTL_MS) {
      remember(key, mem.t, mem.v);
      return mem.v;
    }
    stale = mem.v; // validated but expired: refetch, fall back offline
  } else if (mem) {
    memoryCache.delete(key);
  }
  const raw = stale === undefined
    ? await AsyncStorage.getItem(key).catch(() => null)
    : null;
  if (raw) {
    try {
      const entry: unknown = JSON.parse(raw);
      if (isRecord(entry) && typeof entry.t === 'number'
        && entry.t <= Date.now() && validate(entry.v)) {
        if (Date.now() - entry.t < CACHE_TTL_MS) {
          remember(key, entry.t, entry.v);
          return entry.v;
        }
        stale = entry.v; // validated but expired: refetch, fall back offline
      } else {
        await AsyncStorage.removeItem(key).catch(() => {});
      }
    } catch {
      // A corrupt cache entry used to fail every load forever (the
      // parse threw before any refetch could happen). Evict + refetch.
      await AsyncStorage.removeItem(key).catch(() => {});
    }
  }
  let json: unknown;
  try {
    const res = await fetchWithTimeout(url, { timeoutMs: 20000 });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    json = await res.json();
  } catch (e) {
    if (stale !== undefined) return stale;
    throw e;
  }
  // Never cache (or serve) a payload whose shape is wrong: a
  // compromised/misbehaving CDN response would otherwise stick.
  if (!validate(json)) {
    if (stale !== undefined) return stale;
    throw new Error('Unexpected hadith data');
  }
  const t = Date.now();
  remember(key, t, json);
  // Very large sections can exceed AsyncStorage limits on Android;
  // a failed cache write just means refetching next time.
  const packed = JSON.stringify({ t, v: json });
  if (packed.length <= MAX_CACHED_CHARS) {
    AsyncStorage.setItem(key, packed).catch(() => {});
  }
  return json;
}

async function cachedJson(
  key: string, url: string, validate: (v: unknown) => boolean,
): Promise<any> {
  const pending = inFlight.get(key);
  if (pending) {
    // Shared load was validated for its first caller; info.json is
    // validated per collection, so re-validate for this caller and
    // fall through to an own load if it doesn't satisfy us (or if
    // it failed for the first caller's validation, not ours).
    try {
      const shared = await pending;
      if (validate(shared)) return shared;
    } catch { /* own load below */ }
  }
  const load = loadCachedJson(key, url, validate);
  inFlight.set(key, load);
  try {
    return await load;
  } finally {
    if (inFlight.get(key) === load) inFlight.delete(key);
  }
}

const validInfo = (collection: string) => (v: unknown): boolean => {
  if (!isRecord(v)) return false;
  const sections = v[collection]?.metadata?.sections;
  return isRecord(sections)
    && Object.values(sections).every(x => typeof x === 'string');
};

const validSection = (v: unknown): boolean =>
  isRecord(v) && Array.isArray(v.hadiths)
  && v.hadiths.every((h: unknown) => isRecord(h)
    && (typeof h.text === 'string' || typeof h.hadithnumber === 'number'));

export async function fetchSections(collection: string): Promise<{ n: number; title: string }[]> {
  if (!isCollectionId(collection)) throw new Error('unknown collection');
  const info = await cachedJson('alqiraa:hadith:info', `${BASE}/info.json`, validInfo(collection));
  const sections = info?.[collection]?.metadata?.sections ?? {};
  if (!sections || typeof sections !== 'object') return [];
  return Object.entries(sections)
    .filter(([k, v]) => k !== '0' && typeof v === 'string' && v.trim())
    .map(([k, v]) => ({ n: Number(k), title: v as string }))
    .filter(sec => Number.isInteger(sec.n) && sec.n > 0)
    .sort((a, b) => a.n - b.n);
}

const asText = (v: unknown): string => (typeof v === 'string' ? v : '');
const asNumber = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

export async function fetchHadithSection(collection: string, section: number): Promise<Hadith[]> {
  if (!isCollectionId(collection) || !Number.isInteger(section) || section < 1) {
    throw new Error('unknown hadith section');
  }
  const [en, ar] = await Promise.all([
    cachedJson(`alqiraa:hadith:${collection}:${section}:en`,
      `${BASE}/editions/eng-${collection}/sections/${section}.min.json`, validSection),
    cachedJson(`alqiraa:hadith:${collection}:${section}:ar`,
      `${BASE}/editions/ara-${collection}/sections/${section}.min.json`, validSection).catch(() => null),
  ]);
  const arList = Array.isArray(ar?.hadiths) ? ar.hadiths : [];
  const arMap = new Map<number, string>(
    arList.map((h: any) => [asNumber(h?.hadithnumber), asText(h?.text)]));
  const enList = Array.isArray(en?.hadiths) ? en.hadiths : [];
  return enList
    .filter((h: any) => h && typeof h === 'object' && asText(h.text).trim())
    .map((h: any) => ({
      number: asNumber(h.hadithnumber),
      arabicNumber: asNumber(h.arabicnumber),
      text: asText(h.text),
      arabic: arMap.get(asNumber(h.hadithnumber)) ?? '',
      grades: (Array.isArray(h.grades) ? h.grades : [])
        .filter((g: any) => g && (asText(g.name) || asText(g.grade)))
        .map((g: any) => [asText(g.name), asText(g.grade)].filter(Boolean).join(': ')),
    }));
}

/** Deterministic hadith of the day from the 40 Nawawi (small, always cached fast).
 *  Rotates at local midnight, not UTC. */
export async function hadithOfTheDay(): Promise<Hadith & { collectionName: string }> {
  const list = await fetchHadithSection('nawawi', 1);
  if (list.length === 0) throw new Error('no hadith available');
  const now = new Date();
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  return { ...list[day % list.length], collectionName: '40 Hadith of an-Nawawi' };
}
