import AsyncStorage from './storage';
import { AYAH_COUNTS } from './queue';
import { BUNDLED_SURAHS } from './surahMeta';

/**
 * Notes, highlights and collections — the no-account study layer.
 * Everything lives in one AsyncStorage document (notes are small;
 * the heavy offline content lives as files, see downloads.ts).
 * Export/import is plain JSON the user can share or file away:
 * that is the sync story for people who never make an account.
 */

export const HIGHLIGHT_COLORS = [
  { id: 'gold', label: 'Gold', light: '#F6E7BC', dark: '#4A3D17', swatch: '#D9B968' },
  { id: 'green', label: 'Green', light: '#D8EDDD', dark: '#1D3A28', swatch: '#4CAF7D' },
  { id: 'blue', label: 'Blue', light: '#D9E8F5', dark: '#1E3247', swatch: '#5B93C9' },
  { id: 'rose', label: 'Rose', light: '#F6DEDC', dark: '#472825', swatch: '#D98A80' },
  { id: 'violet', label: 'Violet', light: '#E6DEF3', dark: '#33294A', swatch: '#9B85C9' },
] as const;
export type HighlightColorId = (typeof HIGHLIGHT_COLORS)[number]['id'];

export function highlightTint(id: HighlightColorId | null | undefined, theme: 'dark' | 'light'): string | null {
  const c = HIGHLIGHT_COLORS.find(x => x.id === id);
  return c ? c[theme] : null;
}

export type AyahNote = {
  id: string;
  surah: number;
  ayah: number; // numberInSurah
  surahName: string;
  arabic: string;
  translation: string;
  color: HighlightColorId | null;
  note: string;
  collectionIds: string[];
  createdAt: number;
  updatedAt: number;
};

export type Collection = { id: string; name: string; createdAt: number };

export type Library = { notes: AyahNote[]; collections: Collection[] };

const KEY = 'alqiraa:library:v1';

// Hard caps, enforced on every entry point (editor save, storage
// load, backup import). A backup is untrusted input: without these a
// crafted file could persist unbounded strings/counts and freeze the
// library on every open. 6,236 = total ayahs = max distinct notes.
const MAX_IMPORT_CHARS = 5_000_000;
const MAX_NOTES = 6236;
const MAX_COLLECTIONS = 500;
const MAX_NOTE_CHARS = 5000;
const MAX_FIELD_CHARS = 2000; // arabic / translation snapshots

/** NFC-normalise and strip bidi controls / zero-width spoofing chars
 *  (U+202A-202E, U+2066-2069, U+061C, U+200B, U+2060, U+FEFF, LRM/RLM).
 *  ZWNJ/ZWJ (U+200C/U+200D) are preserved: Arabic/Persian need them. */
function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.normalize('NFC')
    .replace(/[\u061C\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, '')
    .slice(0, max);
}

/** Timestamps from storage/backups are clamped to [.., now]: a
 *  future-dated imported note must not win merges forever. */
function clampTs(value: unknown, now: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.min(value, now) : now;
}

const isValidAyahRef = (surah: unknown, ayah: unknown): boolean =>
  Number.isInteger(surah) && (surah as number) >= 1 && (surah as number) <= 114
  && Number.isInteger(ayah) && (ayah as number) >= 1
  && (ayah as number) <= AYAH_COUNTS[(surah as number) - 1];

/** Canonical surah name from bundled metadata — never trust a name
 *  that arrived in a backup file. */
const canonicalSurahName = (surah: number): string =>
  BUNDLED_SURAHS[surah - 1]?.englishName ?? '';
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;

// No premade collections: users create their own (same rule as
// playlists). Existing seed-* collections on a device are kept if
// the user put notes in them; untouched seeds are dropped on load.
const seed = (): Library => ({ notes: [], collections: [] });

let cache: Library | null = null;
let loadPromise: Promise<Library> | null = null;
const listeners = new Set<(lib: Library) => void>();

/** Storage is never trusted: an old version, a hand-edited backup or
 *  a half-written document must not crash the reader/library with
 *  e.g. `n.collectionIds.includes is not a function`. Anything that
 *  does not match the shape is dropped or coerced, once, at load. */
function sanitiseLibrary(parsed: any): Library {
  const collections: Collection[] = [];
  const seenCollectionIds = new Set<string>();
  const seenCollectionNames = new Set<string>();
  const now = Date.now();
  for (const c of Array.isArray(parsed?.collections) ? parsed.collections : []) {
    if (collections.length >= MAX_COLLECTIONS) break;
    if (!c || typeof c.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name.trim()) continue;
    const id = c.id.slice(0, 64);
    const name = cleanText(c.name, 40).trim();
    if (!name) continue;
    const nameKey = name.toLowerCase();
    if (seenCollectionIds.has(id) || seenCollectionNames.has(nameKey)) continue;
    seenCollectionIds.add(id); seenCollectionNames.add(nameKey);
    collections.push({ id, name, createdAt: clampTs(c.createdAt, now) });
  }
  const byAyah = new Map<string, AyahNote>();
  for (const n of Array.isArray(parsed?.notes) ? parsed.notes : []) {
    if (!n || !isValidAyahRef(n.surah, n.ayah)) continue;
    const note: AyahNote = {
      id: typeof n.id === 'string' && n.id ? n.id.slice(0, 64) : uid(),
      surah: n.surah, ayah: n.ayah,
      surahName: canonicalSurahName(n.surah),
      arabic: cleanText(n.arabic, MAX_FIELD_CHARS),
      translation: cleanText(n.translation, MAX_FIELD_CHARS),
      color: HIGHLIGHT_COLORS.some(c => c.id === n.color) ? n.color : null,
      note: cleanText(n.note, MAX_NOTE_CHARS),
      collectionIds: Array.isArray(n.collectionIds)
        ? [...new Set<string>(n.collectionIds.filter((x: any): x is string =>
            typeof x === 'string' && seenCollectionIds.has(x)))].slice(0, MAX_COLLECTIONS)
        : [],
      createdAt: clampTs(n.createdAt, now),
      updatedAt: clampTs(n.updatedAt, now),
    };
    const key = `${note.surah}:${note.ayah}`;
    const prev = byAyah.get(key);
    if (!prev || note.updatedAt > prev.updatedAt) byAyah.set(key, note);
  }
  return { notes: [...byAyah.values()], collections };
}

/** Every mutation runs through one queue. Without it, two saves in
 *  the same tick (double-tap Save, create-collection + save, import
 *  racing an edit) both computed from the same library and the
 *  second persist silently overwrote the first. */
let mutationQueue: Promise<unknown> = Promise.resolve();
function mutate<T>(fn: () => Promise<T>): Promise<T> {
  const run = mutationQueue.then(fn, fn);
  mutationQueue = run.then(() => {}, () => {});
  return run;
}

export function resetNotesCache(){ cache=null; loadPromise=null; }

/** Account-switch wipe: notes/highlights/collections belong to the
 *  previous account and must not be shown to (or kept for) the next.
 *  Runs through the mutation queue so an in-flight save cannot
 *  resurrect the library after the wipe, and notifies listeners so
 *  open screens drop the old notes immediately. */
export function clearNotesLibrary(): Promise<void> {
  return mutate(async () => {
    cache = seed();
    loadPromise = null;
    await AsyncStorage.multiRemove([KEY, `${KEY}:corrupt`]).catch(() => {});
    listeners.forEach(fn => { try { fn(cache!); } catch { /* listener isolation */ } });
  });
}
export function subscribeLibrary(fn: (lib: Library) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

async function persist(lib: Library): Promise<Library> {
  cache = lib;
  await AsyncStorage.setItem(KEY, JSON.stringify(lib)).catch(() => {});
  listeners.forEach(fn => { try { fn(lib); } catch { /* one bad listener must not break saving */ } });
  return lib;
}

export function loadLibrary(): Promise<Library> {
  if (cache) return Promise.resolve(cache);
  // Concurrent first loads share one read/seed instead of racing
  // two seeds (the second overwriting anything saved in between).
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (raw) {
        cache = sanitiseLibrary(JSON.parse(raw));
        return cache;
      }
    } catch {
      // Corrupt payload: quarantine it, never overwrite with seed.
      try { const raw = await AsyncStorage.getItem(KEY);
        if (raw) await AsyncStorage.setItem(KEY+':corrupt', raw); } catch {}
      cache = seed(); return cache;
    }
    // First run only: seed starter collections. Once anything is
    // persisted (including deleting them all) this never re-seeds.
    return persist(seed());
  })().finally(() => { loadPromise = null; });
  return loadPromise;
}

export function noteFor(lib: Library, surah: number, ayah: number): AyahNote | undefined {
  return lib.notes.find(n => n.surah === surah && n.ayah === ayah);
}

export type NoteDraft = {
  surah: number; ayah: number; surahName: string; arabic: string; translation: string;
  color: HighlightColorId | null; note: string; collectionIds: string[];
};

/** Create or update the single note/highlight record for an ayah.
 *  A draft with no colour, no text and no collections deletes it —
 *  clearing everything in the editor means "remove", not an empty row. */
export function saveNote(draft: NoteDraft): Promise<Library> { return mutate(() => saveNoteInner(draft)); }
async function saveNoteInner(draft: NoteDraft): Promise<Library> {
  draft = {
    ...draft,
    // Authoritative editor cap (same limit as import), so no caller
    // can persist an unbounded note.
    note: cleanText(draft.note, MAX_NOTE_CHARS),
    surahName: canonicalSurahName(draft.surah),
    arabic: cleanText(draft.arabic, MAX_FIELD_CHARS),
    translation: cleanText(draft.translation, MAX_FIELD_CHARS),
    collectionIds: Array.isArray(draft.collectionIds)
      ? [...new Set(draft.collectionIds.filter(x => typeof x === 'string'))].slice(0, MAX_COLLECTIONS) : [],
  };
  const lib = await loadLibrary();
  if (!isValidAyahRef(draft.surah, draft.ayah)) return lib;
  const existing = noteFor(lib, draft.surah, draft.ayah);
  const empty = !draft.color && !draft.note.trim() && draft.collectionIds.length === 0;
  let notes: AyahNote[];
  if (empty) {
    notes = lib.notes.filter(n => n !== existing);
  } else if (existing) {
    notes = lib.notes.map(n => n === existing
      ? { ...n, ...draft, note: draft.note.trim(), updatedAt: Date.now() }
      : n);
  } else {
    notes = [{
      ...draft, id: uid(), note: draft.note.trim(),
      createdAt: Date.now(), updatedAt: Date.now(),
    }, ...lib.notes];
  }
  return persist({ ...lib, notes });
}

export function deleteNote(id: string): Promise<Library> { return mutate(() => deleteNoteInner(id)); }
async function deleteNoteInner(id: string): Promise<Library> {
  const lib = await loadLibrary();
  return persist({ ...lib, notes: lib.notes.filter(n => n.id !== id) });
}

export function createCollection(name: string): Promise<{ lib: Library; collection: Collection | null }> { return mutate(() => createCollectionInner(name)); }
async function createCollectionInner(name: string): Promise<{ lib: Library; collection: Collection | null }> {
  const trimmed = cleanText(name, 40).trim();
  const lib = await loadLibrary();
  if (!trimmed || lib.collections.length >= MAX_COLLECTIONS) return { lib, collection: null };
  const existing = lib.collections.find(c => c.name.toLowerCase() === trimmed.toLowerCase());
  if (existing) return { lib, collection: existing };
  const collection: Collection = { id: uid(), name: trimmed, createdAt: Date.now() };
  return { lib: await persist({ ...lib, collections: [...lib.collections, collection] }), collection };
}

export function deleteCollection(id: string): Promise<Library> { return mutate(() => deleteCollectionInner(id)); }
async function deleteCollectionInner(id: string): Promise<Library> {
  const lib = await loadLibrary();
  return persist({
    collections: lib.collections.filter(c => c.id !== id),
    notes: lib.notes.map(n => ({ ...n, collectionIds: n.collectionIds.filter(x => x !== id) })),
  });
}

/* ------------------------------------------------------------------ */
/* Export / import (no-account sync)                                   */
/* ------------------------------------------------------------------ */

export type LibraryExport = {
  app: 'ALQIRAA';
  kind: 'library';
  version: 1;
  exportedAt: string;
  notes: AyahNote[];
  collections: Collection[];
};

export async function exportLibraryJSON(): Promise<string> {
  const lib = await loadLibrary();
  const payload: LibraryExport = {
    app: 'ALQIRAA', kind: 'library', version: 1,
    exportedAt: new Date().toISOString(),
    notes: lib.notes, collections: lib.collections,
  };
  return JSON.stringify(payload, null, 2);
}

const isValidNote = (n: any): n is AyahNote =>
  n && isValidAyahRef(n.surah, n.ayah) && typeof n.note === 'string';

/** Merge an exported library into this one. Collections match by
 *  name (ids differ across devices); notes match by surah:ayah and
 *  the newer updatedAt wins, so importing an old backup never
 *  clobbers fresher edits. Returns honest counts for the UI. */
export function importLibraryJSON(
  json: string,
): Promise<{ added: number; updated: number; skipped: number; collections: number }> {
  return mutate(() => importLibraryJSONInner(json));
}
async function importLibraryJSONInner(
  json: string,
): Promise<{ added: number; updated: number; skipped: number; collections: number }> {
  // Reject oversized paste/file contents before parsing (the file
  // picker path also lands here; its pre-read size check lives in
  // the import UI).
  if (typeof json !== 'string' || json.length > MAX_IMPORT_CHARS) {
    throw new Error('That file is not a valid ALQIRAA backup.');
  }
  let parsed: any;
  try { parsed = JSON.parse(json); } catch { throw new Error('That file is not a valid ALQIRAA backup.'); }
  if (!parsed || parsed.app !== 'ALQIRAA' || parsed.kind !== 'library' || parsed.version !== 1) {
    throw new Error('That file is not a valid ALQIRAA backup.');
  }
  const incomingNotes: any[] = Array.isArray(parsed?.notes) ? parsed.notes : [];
  const incomingCollections: any[] = Array.isArray(parsed?.collections) ? parsed.collections : [];
  if (incomingNotes.length === 0 && incomingCollections.length === 0) {
    throw new Error('No notes or collections found in that file. Export from ALQIRAA first.');
  }

  const lib = await loadLibrary();
  const collections = [...lib.collections];
  const idMap = new Map<string, string>();
  let newCollections = 0;
  const now = Date.now();
  for (const c of incomingCollections.slice(0, MAX_COLLECTIONS)) {
    if (!c || typeof c.name !== 'string') continue;
    const name = cleanText(c.name, 40).trim();
    if (!name) continue;
    const match = collections.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (match) { if (typeof c.id === 'string') idMap.set(c.id.slice(0, 64), match.id); continue; }
    if (collections.length >= MAX_COLLECTIONS) continue;
    const created: Collection = { id: uid(), name, createdAt: clampTs(c.createdAt, now) };
    collections.push(created);
    if (typeof c.id === 'string') idMap.set(c.id.slice(0, 64), created.id);
    newCollections++;
  }

  const notes = [...lib.notes];
  const indexByAyah = new Map(notes.map((n, i) => [`${n.surah}:${n.ayah}`, i]));
  let added = 0; let updated = 0; let skipped = 0;
  for (const raw of incomingNotes.slice(0, MAX_NOTES)) {
    if (!isValidNote(raw)) { skipped++; continue; }
    const mapped: AyahNote = {
      id: uid(),
      surah: raw.surah, ayah: raw.ayah,
      // Scripture text is never taken from a backup: surahName is
      // re-derived from bundled metadata and arabic/translation are
      // dropped (blank until re-saved from the reader), so a crafted
      // backup cannot present fake/bidi-reordered text as the verse.
      surahName: canonicalSurahName(raw.surah),
      arabic: '',
      translation: '',
      color: HIGHLIGHT_COLORS.some(c => c.id === raw.color) ? raw.color : null,
      note: cleanText(raw.note, MAX_NOTE_CHARS),
      collectionIds: [...new Set((Array.isArray(raw.collectionIds) ? raw.collectionIds : [])
        .slice(0, MAX_COLLECTIONS)
        .map((id: any) => (typeof id === 'string' ? idMap.get(id.slice(0, 64)) : undefined))
        .filter(Boolean) as string[])],
      createdAt: clampTs(raw.createdAt, now),
      updatedAt: clampTs(raw.updatedAt, now),
    };
    const idx = indexByAyah.get(`${mapped.surah}:${mapped.ayah}`);
    if (idx === undefined) {
      if (notes.length >= MAX_NOTES) { skipped++; continue; }
      indexByAyah.set(`${mapped.surah}:${mapped.ayah}`, notes.length);
      notes.push(mapped); added++;
    } else if (mapped.updatedAt > notes[idx].updatedAt) {
      // Keep locally-derived verse text when merging over an
      // existing note instead of blanking it with the import's.
      notes[idx] = {
        ...mapped, id: notes[idx].id, createdAt: notes[idx].createdAt,
        arabic: notes[idx].arabic, translation: notes[idx].translation,
      };
      updated++;
    } else skipped++;
  }

  await persist({ notes, collections });
  return { added, updated, skipped, collections: newCollections };
}
