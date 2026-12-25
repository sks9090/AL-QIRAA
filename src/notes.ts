import AsyncStorage from './storage';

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
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;

const seed = (): Library => ({
  notes: [],
  collections: ['Favourites', 'Duas', 'Memorising'].map((name, i) => ({
    id: `seed-${i}`, name, createdAt: Date.now(),
  })),
});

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
  for (const c of Array.isArray(parsed?.collections) ? parsed.collections : []) {
    if (!c || typeof c.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name.trim()) continue;
    const nameKey = c.name.trim().toLowerCase();
    if (seenCollectionIds.has(c.id) || seenCollectionNames.has(nameKey)) continue;
    seenCollectionIds.add(c.id); seenCollectionNames.add(nameKey);
    collections.push({
      id: c.id, name: c.name.trim().slice(0, 40),
      createdAt: Number.isFinite(c.createdAt) ? c.createdAt : Date.now(),
    });
  }
  const byAyah = new Map<string, AyahNote>();
  for (const n of Array.isArray(parsed?.notes) ? parsed.notes : []) {
    if (!n || !Number.isInteger(n.surah) || n.surah < 1 || n.surah > 114
      || !Number.isInteger(n.ayah) || n.ayah < 1 || n.ayah > 286) continue;
    const note: AyahNote = {
      id: typeof n.id === 'string' && n.id ? n.id : uid(),
      surah: n.surah, ayah: n.ayah,
      surahName: typeof n.surahName === 'string' ? n.surahName : '',
      arabic: typeof n.arabic === 'string' ? n.arabic : '',
      translation: typeof n.translation === 'string' ? n.translation : '',
      color: HIGHLIGHT_COLORS.some(c => c.id === n.color) ? n.color : null,
      note: typeof n.note === 'string' ? n.note : '',
      collectionIds: Array.isArray(n.collectionIds)
        ? [...new Set<string>(n.collectionIds.filter((x: any): x is string =>
            typeof x === 'string' && seenCollectionIds.has(x)))]
        : [],
      createdAt: Number.isFinite(n.createdAt) ? n.createdAt : Date.now(),
      updatedAt: Number.isFinite(n.updatedAt) ? n.updatedAt : Date.now(),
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
    note: typeof draft.note === 'string' ? draft.note : '',
    collectionIds: Array.isArray(draft.collectionIds)
      ? draft.collectionIds.filter(x => typeof x === 'string') : [],
  };
  const lib = await loadLibrary();
  if (!Number.isInteger(draft.surah) || draft.surah < 1 || draft.surah > 114
    || !Number.isInteger(draft.ayah) || draft.ayah < 1 || draft.ayah > 286) return lib;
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
  const trimmed = (typeof name === 'string' ? name : '').trim().slice(0, 40);
  const lib = await loadLibrary();
  if (!trimmed) return { lib, collection: null };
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
  n && Number.isInteger(n.surah) && n.surah >= 1 && n.surah <= 114
  && Number.isInteger(n.ayah) && n.ayah >= 1 && n.ayah <= 286
  && typeof n.note === 'string';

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
  let parsed: any;
  try { parsed = JSON.parse(json); } catch { throw new Error('That file is not a valid ALQIRAA backup.'); }
  const incomingNotes: any[] = Array.isArray(parsed?.notes) ? parsed.notes : [];
  const incomingCollections: any[] = Array.isArray(parsed?.collections) ? parsed.collections : [];
  if (incomingNotes.length === 0 && incomingCollections.length === 0) {
    throw new Error('No notes or collections found in that file. Export from ALQIRAA first.');
  }

  const lib = await loadLibrary();
  const collections = [...lib.collections];
  const idMap = new Map<string, string>();
  let newCollections = 0;
  for (const c of incomingCollections.slice(0, 500)) {
    if (!c || typeof c.name !== 'string' || !c.name.trim()) continue;
    const match = collections.find(x => x.name.toLowerCase() === c.name.trim().toLowerCase());
    if (match) { if (typeof c.id === 'string') idMap.set(c.id, match.id); continue; }
    const created: Collection = { id: uid(), name: c.name.trim().slice(0, 40), createdAt: Date.now() };
    collections.push(created);
    if (typeof c.id === 'string') idMap.set(c.id, created.id);
    newCollections++;
  }

  const notes = [...lib.notes];
  let added = 0; let updated = 0; let skipped = 0;
  for (const raw of incomingNotes.slice(0, 20000)) {
    if (!isValidNote(raw)) { skipped++; continue; }
    const mapped: AyahNote = {
      id: uid(),
      surah: raw.surah, ayah: raw.ayah,
      surahName: typeof raw.surahName === 'string' ? raw.surahName : '',
      arabic: typeof raw.arabic === 'string' ? raw.arabic : '',
      translation: typeof raw.translation === 'string' ? raw.translation : '',
      color: HIGHLIGHT_COLORS.some(c => c.id === raw.color) ? raw.color : null,
      note: raw.note,
      collectionIds: (Array.isArray(raw.collectionIds) ? raw.collectionIds : [])
        .map((id: string) => idMap.get(id)).filter(Boolean) as string[],
      createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
      updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
    };
    const idx = notes.findIndex(n => n.surah === mapped.surah && n.ayah === mapped.ayah);
    if (idx < 0) { notes.unshift(mapped); added++; }
    else if (mapped.updatedAt > notes[idx].updatedAt) {
      notes[idx] = { ...mapped, id: notes[idx].id, createdAt: notes[idx].createdAt };
      updated++;
    } else skipped++;
  }

  await persist({ notes, collections });
  return { added, updated, skipped, collections: newCollections };
}
