import { Directory, File, Paths } from 'expo-file-system';
import { fetchWithTimeout } from './net';
import { findReciter, reciterAudioUrl } from './reciters';

/**
 * Offline downloads: real files under Paths.document/alqiraa, never
 * AsyncStorage blobs — so sizes shown in the UI are measured bytes on
 * disk (file.size), not estimates, and there is no per-value size cap.
 *
 * Layout:
 *   text/{translation}/{surah}.json   Arabic + translation + meta
 *   audio/{reciter}/{surah}/{globalAyah}.mp3
 *
 * The directory tree IS the manifest: listing it can never drift from
 * reality the way a separately stored index can after a crash mid-write.
 * This module deliberately imports nothing from src/api.ts (api.ts
 * imports readLocalSurah from here for local-first reads; a cycle would
 * make load order fragile), so the two endpoint templates are repeated.
 */

export type SurahMeta = {
  number: number; name: string; englishName: string;
  englishNameTranslation: string; revelationType: string; numberOfAyahs: number;
};
export type Ayah = {
  number: number; numberInSurah: number; arabic: string; translation: string; juz: number;
  page?: number; // Madani mushaf page 1-604
};
export type SurahText = { meta: SurahMeta; ayahs: Ayah[]; downloadedAt: number };

export type DownloadProgress = {
  /** Units finished (surahs for text, ayah files for audio). */
  done: number;
  total: number;
  /** Bytes written so far in this job (measured, where known). */
  bytes: number;
  /** Label for the unit currently in flight, e.g. "Al-Kahf". */
  current?: string;
};

/** Rough pre-download estimates, labelled as estimates in the UI.
 *  Text: measured JSON for Arabic + one English translation lands
 *  around 4–7 MB for all 114 surahs depending on the translation.
 *  Audio: 128 kbps MP3 is 16 KB/s; a full recitation runs roughly
 *  24–32 hours, i.e. about 1.4–1.8 GB. Per ayah that averages out
 *  near 0.45 MB, but long ayahs cost far more than short ones. */
export const EST_TEXT_ALL_BYTES = 5.5 * 1024 * 1024;
export const EST_AUDIO_PER_AYAH_BYTES = 0.45 * 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = bytes; let u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  // 1023.96 KB must read "1.0 MB", never "1024 KB".
  if (v >= 999.95 && u < units.length - 1) { v /= 1024; u++; }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[u]}`;
}

const root = () => new Directory(Paths.document, 'alqiraa');
const seg=(v:string)=>{const s=v.replace(/[^a-zA-Z0-9._-]/g,'_'); return s==='.'||s==='..'||!s?'_':s;};
const textDir = (translation: string) => new Directory(root(), 'text', seg(translation));
const audioReciterDir = (reciter: string) => new Directory(root(), 'audio', seg(reciter));
const audioSurahDir = (reciter: string, surah: number) =>
  new Directory(root(), 'audio', seg(reciter), String(surah));

function ensureDir(dir: Directory): Directory {
  if (!dir.exists) {
    try { dir.create({ intermediates: true }); }
    catch { if (!dir.exists) throw new Error('Could not create download folder'); }
  }
  return dir;
}

/** One in-flight job per surah, shared by every caller. The reader
 *  and the downloads screen can both start the same surah; without
 *  this they wrote the same .part/destination file concurrently and
 *  could leave it truncated. A second caller joins the first job
 *  (its own abort signal therefore does not cancel the shared job). */
const textJobs = new Map<string, Promise<number>>();
const audioJobs = new Map<string, Promise<{ files: number; bytes: number; failed: number }>>();

const audioCdnUrl = reciterAudioUrl;

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

function textFile(translation: string, surah: number): File {
  return new File(textDir(translation), `${surah}.json`);
}

/** Local-first read for the reader. Returns null when not downloaded
 *  or when the file is corrupt (caller falls back to network/cache). */
export async function readLocalSurah(
  surah: number, translation: string,
): Promise<{ meta: SurahMeta; ayahs: Ayah[] } | null> {
  try {
    const f = textFile(translation, surah);
    if (!f.exists || f.size === 0) return null;
    const parsed = JSON.parse(await f.text()) as SurahText;
    // Validate the whole shape, not just presence: a file whose
    // ayahs lack arabic/number fields used to crash the reader
    // (stripBismillah / page grouping) instead of falling back to
    // the network. Completeness too — never present a partial surah.
    const m = parsed?.meta;
    if (!m || m.number !== surah || !Number.isInteger(m.numberOfAyahs)
      || typeof m.name !== 'string' || typeof m.englishName !== 'string'
      || !Array.isArray(parsed.ayahs) || parsed.ayahs.length !== m.numberOfAyahs) return null;
    for (let i = 0; i < parsed.ayahs.length; i++) {
      const a = parsed.ayahs[i];
      if (!a || a.numberInSurah !== i + 1 || !Number.isInteger(a.number)
        || typeof a.arabic !== 'string' || !a.arabic
        || typeof a.translation !== 'string' || !Number.isInteger(a.juz)) return null;
    }
    return { meta: parsed.meta, ayahs: parsed.ayahs };
  } catch { return null; }
}

export function isTextDownloaded(surah: number, translation: string): boolean {
  try { const f = textFile(translation, surah); return f.exists && f.size > 0; }
  catch { return false; }
}

/** Map of surah number -> measured bytes for one translation. */
export function listTextDownloads(translation: string): Map<number, number> {
  const out = new Map<number, number>();
  try {
    const dir = textDir(translation);
    if (!dir.exists) return out;
    for (const entry of dir.list()) {
      // Clean up .part files orphaned by a killed download (they are
      // invisible to storage totals and would sit there forever) —
      // but never one a live job is writing right now.
      if (entry instanceof File && entry.name.endsWith('.json.part')) {
        const n = Number(entry.name.slice(0, -10));
        if (!textJobs.has(`${translation}:${n}`)) { try { entry.delete(); } catch { /* ignore */ } }
        continue;
      }
      if (entry instanceof File && entry.name.endsWith('.json')) {
        const n = Number(entry.name.slice(0, -5));
        if (n >= 1 && n <= 114 && entry.size > 0) out.set(n, entry.size);
      }
    }
  } catch { /* unreadable dir reads as empty; downloads can be redone */ }
  return out;
}

async function fetchSurahText(surah: number, translation: string, signal?: AbortSignal): Promise<SurahText> {
  const url = `https://api.alquran.cloud/v1/surah/${surah}/editions/quran-uthmani,${translation}`;
  const res = await fetchWithTimeout(url, { timeoutMs: 30000, signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  const [ar, en] = j.data ?? [];
  if (!ar?.ayahs?.length) throw new Error('Empty surah response');
  // A response missing the translation edition (or with a different
  // ayah count) must not be saved as a "complete" offline surah with
  // blank translations forever — fail so the job reports it.
  if (!en?.ayahs || en.ayahs.length !== ar.ayahs.length
    || ar.number !== surah || ar.ayahs.length !== ar.numberOfAyahs
    || ar.ayahs.some((a: any, i: number) =>
      a?.numberInSurah !== i + 1 || typeof a?.text !== 'string' || !a.text)) {
    throw new Error('Incomplete surah response');
  }
  return {
    meta: {
      number: ar.number, name: ar.name, englishName: ar.englishName,
      englishNameTranslation: ar.englishNameTranslation,
      revelationType: ar.revelationType, numberOfAyahs: ar.numberOfAyahs,
    },
    ayahs: ar.ayahs.map((a: any, i: number) => ({
      number: a.number, numberInSurah: a.numberInSurah, arabic: a.text,
      translation: en?.ayahs?.[i]?.text ?? '', juz: a.juz,
      page: typeof a.page === 'number' ? a.page : undefined,
    })),
    downloadedAt: Date.now(),
  };
}

/** Download (or refresh) one surah's text. Returns measured bytes. */
export function downloadSurahText(
  surah: number, translation: string, signal?: AbortSignal,
): Promise<number> {
  const key = `${translation}:${surah}`;
  const existing = textJobs.get(key);
  if (existing) return existing;
  const job = downloadSurahTextInner(surah, translation, signal)
    .finally(() => { if (textJobs.get(key) === job) textJobs.delete(key); });
  textJobs.set(key, job);
  return job;
}

async function downloadSurahTextInner(
  surah: number, translation: string, signal?: AbortSignal,
): Promise<number> {
  const data = await fetchSurahText(surah, translation, signal);
  ensureDir(textDir(translation));
  const f = textFile(translation, surah);
  // Write via a temp file then move, so a kill mid-write never leaves
  // a truncated JSON that readLocalSurah would have to reject forever.
  const tmp = new File(textDir(translation), `${surah}.json.part`);
  if (tmp.exists) tmp.delete();
  tmp.create();
  await tmp.write(JSON.stringify(data));
  if (f.exists) f.delete();
  await tmp.move(f);
  return f.size;
}

/** Download every missing surah's text for a translation (114 total).
 *  Already-downloaded surahs are skipped, so this also resumes. */
export async function downloadAllText(
  translation: string,
  onProgress?: (p: DownloadProgress) => void,
  signal?: AbortSignal,
  surahNames?: Record<number, string>,
): Promise<{ downloaded: number; failed: number[]; bytes: number }> {
  const have = listTextDownloads(translation);
  const todo = Array.from({ length: 114 }, (_, i) => i + 1).filter(n => !have.has(n));
  let done = 114 - todo.length;
  let bytes = [...have.values()].reduce((a, b) => a + b, 0);
  const failed: number[] = [];
  onProgress?.({ done, total: 114, bytes });

  let cursor = 0;
  const worker = async () => {
    while (cursor < todo.length) {
      if (signal?.aborted) return;
      const n = todo[cursor++];
      onProgress?.({ done, total: 114, bytes, current: surahNames?.[n] ?? `Surah ${n}` });
      try {
        bytes += await downloadSurahText(n, translation, signal);
      } catch {
        if (signal?.aborted) return;
        failed.push(n);
      }
      done++;
      onProgress?.({ done, total: 114, bytes, current: surahNames?.[n] ?? `Surah ${n}` });
    }
  };
  // Three in flight: fast on good connections, gentle on the free API.
  await Promise.all([worker(), worker(), worker()]);
  return { downloaded: done - failed.length, failed, bytes };
}

export function deleteSurahText(surah: number, translation: string): void {
  // Deleting under a live download just lets the job recreate it a
  // moment later, looking like the delete did nothing.
  if (textJobs.has(`${translation}:${surah}`)) return;
  try { const f = textFile(translation, surah); if (f.exists) f.delete(); } catch { /* already gone */ }
}

export function deleteAllText(translation: string): void {
  if ([...textJobs.keys()].some(k => k.startsWith(`${translation}:`))) return;
  try { const d = textDir(translation); if (d.exists) d.delete(); } catch { /* already gone */ }
}

/* ------------------------------------------------------------------ */
/* Audio                                                               */
/* ------------------------------------------------------------------ */

/** Local file URI for one ayah's recitation, or null if not downloaded.
 *  Synchronous exists-check so the player can decide source instantly. */
export function localAudioUri(reciter: string, surah: number, globalAyah: number): string | null {
  try {
    const f = new File(audioSurahDir(reciter, surah), `${globalAyah}.mp3`);
    return f.exists && f.size > 0 ? f.uri : null;
  } catch { return null; }
}

export type AudioSurahState = { files: number; bytes: number };

/** Map of surah number -> downloaded ayah-file count + measured bytes. */
export function listAudioDownloads(reciter: string): Map<number, AudioSurahState> {
  const out = new Map<number, AudioSurahState>();
  try {
    const base = audioReciterDir(reciter);
    if (!base.exists) return out;
    for (const entry of base.list()) {
      if (!(entry instanceof Directory)) continue;
      const surah = Number(entry.name);
      if (!(surah >= 1 && surah <= 114)) continue;
      let files = 0; let bytes = 0;
      for (const f of entry.list()) {
        if (f instanceof File && f.name.endsWith('.mp3') && f.size > 0) { files++; bytes += f.size; }
        else if (f instanceof File && f.name.endsWith('.mp3.part')
          && !audioJobs.has(`${reciter}:${surah}`)) {
          try { f.delete(); } catch { /* orphaned partial; ignore */ }
        }
      }
      if (files > 0) out.set(surah, { files, bytes });
    }
  } catch { /* unreadable dir reads as empty */ }
  return out;
}

/** Global ayah numbers for a surah: from downloaded text when present
 *  (fully offline), otherwise one small metadata request. */
async function globalAyahNumbers(
  surah: number, translation: string, signal?: AbortSignal,
): Promise<number[]> {
  const local = await readLocalSurah(surah, translation);
  if (local) return local.ayahs.map(a => a.number);
  const res = await fetchWithTimeout(`https://api.alquran.cloud/v1/surah/${surah}/quran-uthmani`, { timeoutMs: 20000, signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  // Never download "undefined.mp3": only real global ayah numbers.
  const numbers = (j.data?.ayahs ?? [])
    .map((a: any) => a?.number)
    .filter((n: any): n is number => Number.isInteger(n) && n >= 1 && n <= 6236);
  return [...new Set<number>(numbers)];
}

/** Download every ayah MP3 of one surah for one reciter. Existing
 *  files are skipped, so re-running resumes an interrupted job.
 *  Progress is per-file plus live bytes of the file in flight. */
export function downloadSurahAudio(
  surah: number,
  reciter: string,
  translation: string,
  onProgress?: (p: DownloadProgress) => void,
  signal?: AbortSignal,
): Promise<{ files: number; bytes: number; failed: number }> {
  const key = `${reciter}:${surah}`;
  const existing = audioJobs.get(key);
  if (existing) return existing;
  const job = downloadSurahAudioInner(surah, reciter, translation, onProgress, signal)
    .finally(() => { if (audioJobs.get(key) === job) audioJobs.delete(key); });
  audioJobs.set(key, job);
  return job;
}

async function downloadSurahAudioInner(
  surah: number,
  reciter: string,
  translation: string,
  onProgress?: (p: DownloadProgress) => void,
  signal?: AbortSignal,
): Promise<{ files: number; bytes: number; failed: number }> {
  const allGlobals = await globalAyahNumbers(surah, translation, signal);
  if (allGlobals.length === 0) throw new Error('Could not list ayahs for this surah');
  // Whole-surah voices: one file for the surah, stored under its
  // first ayah — never the same file downloaded per ayah.
  const globals = findReciter(reciter)?.surahAudio ? [allGlobals[0]] : allGlobals;
  ensureDir(audioSurahDir(reciter, surah));
  let done = 0; let bytes = 0; let failed = 0;
  for (const g of globals) {
    if (signal?.aborted) break;
    const dest = new File(audioSurahDir(reciter, surah), `${g}.mp3`);
    if (dest.exists && dest.size > 0) {
      done++; bytes += dest.size;
      onProgress?.({ done, total: globals.length, bytes });
      continue;
    }
    try {
      const before = bytes;
      // Stall watchdog: a dead connection must not hang the job (and
      // its spinner) forever. No progress for 25s → abort this file,
      // count it failed, move on; re-running resumes what's missing.
      const stall = new AbortController();
      const onCallerAbort = () => stall.abort();
      if (signal) {
        if (signal.aborted) stall.abort();
        else signal.addEventListener('abort', onCallerAbort, { once: true });
      }
      let lastProgressAt = Date.now();
      let lastBytes = -1;
      const watchdog = setInterval(() => {
        if (Date.now() - lastProgressAt > 25000) stall.abort();
      }, 5000);
      // Download to a .part file, then move into place. Writing
      // straight to the destination meant an app-kill mid-file left
      // a partial MP3 that every later run treated as complete
      // (exists + size > 0) — truncated recitation, never resumed.
      const part = new File(audioSurahDir(reciter, surah), `${g}.mp3.part`);
      try { if (part.exists) part.delete(); } catch { /* ignore */ }
      try {
        await File.downloadFileAsync(audioCdnUrl(reciter, g), part, {
          idempotent: true,
          signal: stall.signal,
          onProgress: ({ bytesWritten }) => {
            if (bytesWritten !== lastBytes) {
              lastBytes = bytesWritten;
              lastProgressAt = Date.now();
            }
            onProgress?.({ done, total: globals.length, bytes: before + bytesWritten });
          },
        });
      } finally {
        clearInterval(watchdog);
        signal?.removeEventListener('abort', onCallerAbort);
      }
      if (!part.exists || part.size === 0) throw new Error('Empty audio file');
      if (dest.exists) dest.delete();
      await part.move(dest);
      bytes += dest.size;
    } catch {
      try {
        const part = new File(audioSurahDir(reciter, surah), `${g}.mp3.part`);
        if (part.exists) part.delete();
      } catch { /* ignore */ }
      if (signal?.aborted) break;
      failed++;
    }
    done++;
    onProgress?.({ done, total: globals.length, bytes });
  }
  return { files: done - failed, bytes, failed };
}

export function deleteSurahAudio(surah: number, reciter: string): void {
  if (audioJobs.has(`${reciter}:${surah}`)) return;
  try { const d = audioSurahDir(reciter, surah); if (d.exists) d.delete(); } catch { /* already gone */ }
}

export async function deleteAllDownloads(): Promise<void> {
  try { const d = root(); if (d.exists) d.delete(); } catch {}
}
export function deleteAllAudio(reciter: string): void {
  if ([...audioJobs.keys()].some(k => k.startsWith(`${reciter}:`))) return;
  try { const d = audioReciterDir(reciter); if (d.exists) d.delete(); } catch { /* already gone */ }
}

/* ------------------------------------------------------------------ */
/* Totals                                                              */
/* ------------------------------------------------------------------ */

export type StorageTotals = {
  textBytes: number; textSurahs: number;
  audioBytes: number; audioSurahs: number;
  totalBytes: number; freeBytes: number | null;
};

/** Measured totals across every downloaded translation and reciter. */
export function storageTotals(): StorageTotals {
  let textBytes = 0; let textSurahs = 0; let audioBytes = 0; let audioSurahs = 0;
  try {
    const textRoot = new Directory(root(), 'text');
    if (textRoot.exists) {
      for (const entry of textRoot.list()) {
        if (entry instanceof Directory) {
          for (const [, size] of listTextDownloads(entry.name)) { textBytes += size; textSurahs++; }
        }
      }
    }
    const audioRoot = new Directory(root(), 'audio');
    if (audioRoot.exists) {
      for (const entry of audioRoot.list()) {
        if (entry instanceof Directory) {
          for (const [, st] of listAudioDownloads(entry.name)) { audioBytes += st.bytes; audioSurahs++; }
        }
      }
    }
  } catch { /* partial totals beat a crash on the downloads screen */ }
  let freeBytes: number | null = null;
  try { const free = Paths.availableDiskSpace; freeBytes = free > 0 ? free : null; } catch { freeBytes = null; }
  return {
    textBytes, textSurahs, audioBytes, audioSurahs,
    totalBytes: textBytes + audioBytes, freeBytes,
  };
}
