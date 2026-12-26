import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { fetchWithTimeout } from './net';
import { findReciter, reciterAudioUrl, reciterBitrate } from './reciters';
import { BUNDLED_SURAHS } from './surahMeta';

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

/** Bitrate-aware estimate: the constant above assumes 128 kbps, which
 *  understates 192 kbps reciters by ~50% and overstates 32-64 kbps
 *  ones. UI estimate sites should use these instead of the constant. */
export function estAudioPerAyahBytes(reciter: string): number {
  return EST_AUDIO_PER_AYAH_BYTES * (reciterBitrate(reciter) / 128);
}
export function estAudioBytes(reciter: string, ayahs: number): number {
  return estAudioPerAyahBytes(reciter) * Math.max(0, ayahs);
}

/* Hard bounds. A misbehaving/compromised CDN must not fill the disk:
 * the longest single ayah at 192 kbps is a few MB, the longest
 * whole-surah file (Al-Baqarah, 128 kbps) is ~100-170 MB. Caps are
 * generous multiples of reality, enforced during the download. */
const MAX_AYAH_AUDIO_BYTES = 32 * 1024 * 1024;
const MAX_SURAH_AUDIO_BYTES = 320 * 1024 * 1024;
const MIN_AYAH_AUDIO_BYTES = 1024;
const MIN_SURAH_AUDIO_BYTES = 64 * 1024;
const MAX_SURAH_TEXT_BYTES = 8 * 1024 * 1024;
/** Never start/continue a job that would leave less than this free. */
const FREE_SPACE_MARGIN = 32 * 1024 * 1024;

function freeBytesNow(): number | null {
  try { const f = Paths.availableDiskSpace; return f > 0 ? f : null; } catch { return null; }
}
/** Throws when known free space cannot hold `estimate` + margin.
 *  Unknown free space (web/tests) never blocks a download. */
function assertFreeSpace(estimate: number): void {
  const free = freeBytesNow();
  if (free !== null && free < estimate + FREE_SPACE_MARGIN) {
    throw new Error('Not enough storage for this download');
  }
}
const expectedAyahs = (surah: number): number =>
  BUNDLED_SURAHS[surah - 1]?.numberOfAyahs ?? 0;
const firstGlobalAyah = (surah: number): number =>
  BUNDLED_SURAHS.slice(0, surah - 1).reduce((a, x) => a + x.numberOfAyahs, 1);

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
type Job<T> = { promise: Promise<T>; abort: AbortController; generation: number };
const textJobs = new Map<string, Job<number>>();
const audioJobs = new Map<string, Job<{ files: number; bytes: number; failed: number }>>();
/** Bumped by deleteAllDownloads. Jobs capture it at start and check
 *  before every write/move, so a job that outlives a clear-all can
 *  never resurrect wiped files. */
let wipeGeneration = 0;
const isStale = (generation: number) => generation !== wipeGeneration;
/** Set while deleteAllDownloads runs. A job started in that window
 *  used to capture the post-bump generation, escape the wipe's job
 *  list, and either be deleted mid-write or resurrect files after
 *  clear-all; such jobs now queue behind the wipe instead. */
let wipePromise: Promise<void> | null = null;

/** Register a job with its own AbortController (linked to the first
 *  caller's signal) so deleteAllDownloads can cancel it even when
 *  the caller passed no signal. Later callers join the same job. */
function startJob<T>(
  jobs: Map<string, Job<T>>, key: string, signal: AbortSignal | undefined,
  run: (signal: AbortSignal, generation: number) => Promise<T>,
): Promise<T> {
  const existing = jobs.get(key);
  if (existing) return existing.promise;
  const abort = new AbortController();
  if (signal) {
    if (signal.aborted) abort.abort();
    else signal.addEventListener('abort', () => abort.abort(), { once: true });
  }
  const generation = wipeGeneration;
  const begin = (): Promise<T> => {
    if (abort.signal.aborted) return Promise.reject(new Error('Download cancelled'));
    // Queued behind a wipe: capture the generation as it stands
    // when the job actually starts, not when it was requested.
    return run(abort.signal, wipePromise ? wipeGeneration : generation);
  };
  const job: Job<T> = {
    abort, generation,
    promise: (wipePromise
      ? wipePromise.catch(() => undefined).then(begin)
      : begin())
      .finally(() => { if (jobs.get(key) === job) jobs.delete(key); }),
  };
  jobs.set(key, job);
  return job.promise;
}

const audioCdnUrl = reciterAudioUrl;

/* ------------------------------------------------------------------ */
/* MP3 validation                                                      */
/*                                                                     */
/* File.downloadFileAsync exposes no response headers, so content-   */
/* type cannot be checked; magic bytes are the check. A 200 HTML     */
/* error/challenge page or truncated body must never be stored (or   */
/* kept) as recitation audio.                                        */
/* ------------------------------------------------------------------ */

/** MPEG audio frame header at `o`, or null. Rejects reserved
 *  version/layer, free/bad bitrate and reserved sample rate. */
function mp3FrameAt(b: Uint8Array, o: number): boolean {
  if (o + 4 > b.length) return false;
  const h = (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
  if ((h >>> 21) !== 0x7ff) return false; // frame sync
  const version = (h >>> 19) & 3; const layer = (h >>> 17) & 3;
  const bitrate = (h >>> 12) & 15; const rate = (h >>> 10) & 3;
  return version !== 1 && layer !== 0 && bitrate !== 0 && bitrate !== 15 && rate !== 3;
}

/** Byte length of the Layer III frame at `o`, or null when the
 *  header is not Layer III (all recitation sources are; other
 *  layers keep the single-header check). Lets validation require
 *  a second valid frame exactly one frame later, so a coincidental
 *  frame-sync inside an HTML error page cannot pass as audio. */
function mp3FrameLen(b: Uint8Array, o: number): number | null {
  if (o + 4 > b.length || !mp3FrameAt(b, o)) return null;
  const h = (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
  const version = (h >>> 19) & 3; const layer = (h >>> 17) & 3;
  if (layer !== 1) return null; // not Layer III
  const bitrateIdx = (h >>> 12) & 15; const rateIdx = (h >>> 10) & 3;
  const padding = (h >>> 9) & 1;
  const bitrate = (version === 3
    ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
    : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[bitrateIdx];
  const rate = (version === 3 ? [44100, 48000, 32000]
    : version === 2 ? [22050, 24000, 16000] : [11025, 12000, 8000])[rateIdx];
  if (!bitrate || !rate) return null;
  return Math.floor(((version === 3 ? 144 : 72) * bitrate * 1000) / rate) + padding;
}

/** 'ok' = plausible MP3, 'bad' = positively not (evict/reject),
 *  'unknown' = header unreadable on this platform (do not evict). */
type Mp3Verdict = 'ok' | 'bad' | 'unknown';
const validatedAudio = new Map<string, number>(); // uri -> size
function mp3Verdict(f: File, maxBytes: number, minBytes: number): Mp3Verdict {
  try {
    if (!f.exists || f.size < minBytes || f.size > maxBytes) return 'bad';
    if (validatedAudio.get(f.uri) === f.size) return 'ok';
    const handle = f.open(FileMode.ReadOnly);
    try {
      const head = handle.readBytesSync(8192);
      let frameAt = -1;
      if (head.length >= 10 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
        // ID3v2: 10-byte header + synchsafe tag size (+10 footer).
        const tagSize = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14)
          | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
        frameAt = 10 + tagSize + ((head[5] & 0x10) ? 10 : 0);
      } else {
        // Bare frames, possibly after a little padding/junk.
        for (let o = 0; o + 4 <= head.length && frameAt < 0; o++) {
          if (mp3FrameAt(head, o)) frameAt = o;
        }
      }
      let ok = false;
      if (frameAt >= 0 && frameAt + 4 <= f.size) {
        handle.offset = frameAt;
        const first = handle.readBytesSync(4);
        ok = mp3FrameAt(first, 0);
        const len = ok ? mp3FrameLen(first, 0) : null;
        if (len !== null) {
          // Require the next frame header exactly one frame later;
          // a first frame running past EOF is a truncated file.
          if (frameAt + len + 4 > f.size) ok = false;
          else {
            handle.offset = frameAt + len;
            ok = mp3FrameAt(handle.readBytesSync(4), 0);
          }
        }
      }
      if (ok) {
        if (validatedAudio.size > 7000) validatedAudio.clear();
        validatedAudio.set(f.uri, f.size);
      }
      return ok ? 'ok' : 'bad';
    } finally { try { handle.close(); } catch { /* noop */ } }
  } catch { return 'unknown'; }
}
const audioCaps = (wholeSurah: boolean) => wholeSurah
  ? { max: MAX_SURAH_AUDIO_BYTES, min: MIN_SURAH_AUDIO_BYTES }
  : { max: MAX_AYAH_AUDIO_BYTES, min: MIN_AYAH_AUDIO_BYTES };

/** Delete one cached ayah file (e.g. after a playback failure) so
 *  the next play streams and a re-download refetches it. Playback
 *  screens should call this on local-file load error; localAudioUri
 *  already auto-evicts files that fail header validation. */
export function evictLocalAudio(reciter: string, surah: number, globalAyah: number): void {
  try {
    const f = new File(audioSurahDir(reciter, surah), `${globalAyah}.mp3`);
    validatedAudio.delete(f.uri);
    if (f.exists) f.delete();
  } catch { /* already gone */ }
}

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
    if (!f.exists || f.size === 0 || f.size > MAX_SURAH_TEXT_BYTES) return null;
    const parsed = JSON.parse(await f.text()) as SurahText;
    // Validate the whole shape, not just presence: a file whose
    // ayahs lack arabic/number fields used to crash the reader
    // (stripBismillah / page grouping) instead of falling back to
    // the network. Completeness too — never present a partial surah.
    const m = parsed?.meta;
    if (!m || m.number !== surah || m.numberOfAyahs !== expectedAyahs(surah)
      || typeof m.name !== 'string' || !m.name
      || typeof m.englishName !== 'string' || !m.englishName
      || typeof m.englishNameTranslation !== 'string'
      || typeof m.revelationType !== 'string'
      || !Array.isArray(parsed.ayahs) || parsed.ayahs.length !== m.numberOfAyahs) return null;
    const first = firstGlobalAyah(surah);
    for (let i = 0; i < parsed.ayahs.length; i++) {
      const a = parsed.ayahs[i];
      if (!a || a.numberInSurah !== i + 1 || a.number !== first + i
        || typeof a.arabic !== 'string' || !a.arabic || a.arabic.length > 50000
        || typeof a.translation !== 'string' || a.translation.length > 50000
        || !Number.isInteger(a.juz) || a.juz < 1 || a.juz > 30
        || (a.page !== undefined && (!Number.isInteger(a.page) || a.page < 1 || a.page > 604))) return null;
    }
    return { meta: parsed.meta, ayahs: parsed.ayahs };
  } catch { return null; }
}

export function isTextDownloaded(surah: number, translation: string): boolean {
  // Cheap sync bounds only; full shape validation is readLocalSurah,
  // which downloadAllText runs before skipping a surah as complete.
  try {
    const f = textFile(translation, surah);
    return f.exists && f.size > 0 && f.size <= MAX_SURAH_TEXT_BYTES;
  } catch { return false; }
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
        if (n >= 1 && n <= 114 && entry.size > 0 && entry.size <= MAX_SURAH_TEXT_BYTES) out.set(n, entry.size);
      }
    }
  } catch { /* unreadable dir reads as empty; downloads can be redone */ }
  return out;
}

/** JSON with a hard body cap: Content-Length precheck plus a cap on
 *  the text actually read, so a huge/slow body cannot stream into
 *  memory unbounded via res.json(). */
async function fetchJsonCapped(url: string, signal: AbortSignal | undefined, maxBytes: number): Promise<any> {
  const res = await fetchWithTimeout(url, { timeoutMs: 30000, signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('Response too large');
  // fetchWithTimeout's timer covers headers only; race the body
  // read against its own deadline + the caller's abort so a
  // slow-drip body cannot hang the job indefinitely.
  const text = await Promise.race([
    res.text(),
    new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error('Response timed out')), 30000);
      signal?.addEventListener('abort', () => {
        clearTimeout(timer); reject(new Error('Download cancelled'));
      }, { once: true });
    }),
  ]);
  if (text.length > maxBytes) throw new Error('Response too large');
  return JSON.parse(text);
}

async function fetchSurahText(surah: number, translation: string, signal?: AbortSignal): Promise<SurahText> {
  const url = `https://api.alquran.cloud/v1/surah/${surah}/editions/quran-uthmani,${translation}`;
  const j = await fetchJsonCapped(url, signal, MAX_SURAH_TEXT_BYTES);
  const [ar, en] = j.data ?? [];
  if (!ar?.ayahs?.length) throw new Error('Empty surah response');
  // A response missing the translation edition (or with a different
  // ayah count) must not be saved as a "complete" offline surah with
  // blank translations forever — fail so the job reports it.
  const first = firstGlobalAyah(surah);
  const metaOk = typeof ar.name === 'string' && !!ar.name
    && typeof ar.englishName === 'string' && !!ar.englishName
    && typeof ar.englishNameTranslation === 'string'
    && typeof ar.revelationType === 'string';
  // Translation must be real strings aligned ayah-for-ayah; a
  // wholesale-blank edition must not be saved as complete. (A rare
  // legitimately empty ayah is tolerated: >=90% must be non-empty.)
  const enOk = Array.isArray(en?.ayahs) && en.number === surah
    && en.ayahs.length === ar.ayahs.length
    && en.ayahs.every((a: any, i: number) => a?.numberInSurah === i + 1
      && a?.number === first + i && typeof a?.text === 'string' && a.text.length <= 50000)
    && en.ayahs.filter((a: any) => a.text).length >= Math.ceil(en.ayahs.length * 0.9);
  if (!enOk || !metaOk
    || ar.number !== surah || ar.numberOfAyahs !== expectedAyahs(surah)
    || ar.ayahs.length !== ar.numberOfAyahs
    || ar.ayahs.some((a: any, i: number) =>
      a?.numberInSurah !== i + 1 || a?.number !== first + i
      || typeof a?.text !== 'string' || !a.text || a.text.length > 50000
      || !Number.isInteger(a?.juz) || a.juz < 1 || a.juz > 30
      || (a?.page !== undefined && (!Number.isInteger(a.page) || a.page < 1 || a.page > 604)))) {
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
      translation: en.ayahs[i].text, juz: a.juz,
      page: typeof a.page === 'number' ? a.page : undefined,
    })),
    downloadedAt: Date.now(),
  };
}

/** Download (or refresh) one surah's text. Returns measured bytes. */
export function downloadSurahText(
  surah: number, translation: string, signal?: AbortSignal,
): Promise<number> {
  if (!(surah >= 1 && surah <= 114)) return Promise.reject(new Error('Invalid surah'));
  return startJob(textJobs, `${translation}:${surah}`, signal,
    (sig, gen) => downloadSurahTextInner(surah, translation, sig, gen));
}

async function downloadSurahTextInner(
  surah: number, translation: string, signal?: AbortSignal, generation = wipeGeneration,
): Promise<number> {
  assertFreeSpace(MAX_SURAH_TEXT_BYTES);
  const data = await fetchSurahText(surah, translation, signal);
  if (signal?.aborted || isStale(generation)) throw new Error('Download cancelled');
  ensureDir(textDir(translation));
  const f = textFile(translation, surah);
  // Write via a temp file then move, so a kill mid-write never leaves
  // a truncated JSON that readLocalSurah would have to reject forever.
  const tmp = new File(textDir(translation), `${surah}.json.part`);
  if (tmp.exists) tmp.delete();
  tmp.create();
  await tmp.write(JSON.stringify(data));
  if (signal?.aborted || isStale(generation)) {
    try { tmp.delete(); } catch { /* ignore */ }
    throw new Error('Download cancelled');
  }
  if (f.exists) f.delete();
  await tmp.move(f);
  if (isStale(generation)) { // wiped mid-move: do not resurrect
    try { f.delete(); } catch { /* ignore */ }
    throw new Error('Download cancelled');
  }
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
  const generation = wipeGeneration;
  // A file that fails full validation is missing, not complete:
  // verify before skipping so malformed downloads self-heal.
  const listed = listTextDownloads(translation);
  const have = new Map<number, number>();
  for (const [n, size] of listed) {
    if (signal?.aborted || isStale(generation)) break;
    if (await readLocalSurah(n, translation)) have.set(n, size);
  }
  const todo = Array.from({ length: 114 }, (_, i) => i + 1).filter(n => !have.has(n));
  if (todo.length) assertFreeSpace(EST_TEXT_ALL_BYTES * (todo.length / 114));
  let done = 114 - todo.length;
  let bytes = [...have.values()].reduce((a, b) => a + b, 0);
  const failed: number[] = [];
  onProgress?.({ done, total: 114, bytes });

  let cursor = 0;
  const worker = async () => {
    while (cursor < todo.length) {
      if (signal?.aborted || isStale(generation)) return;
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
    if (!f.exists || f.size === 0) return null;
    const caps = audioCaps(!!findReciter(reciter)?.surahAudio);
    if (mp3Verdict(f, caps.max, caps.min) === 'bad') {
      // Corrupt/poisoned cache: evict so playback falls back to the
      // remote stream now and a re-download refetches it, instead
      // of failing on the same bad file forever.
      evictLocalAudio(reciter, surah, globalAyah);
      return null;
    }
    return f.uri;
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
      const caps = audioCaps(!!findReciter(reciter)?.surahAudio);
      for (const f of entry.list()) {
        if (f instanceof File && f.name.endsWith('.mp3') && f.size > 0) {
          // Invalid files are not "downloaded": evict so resume
          // refetches instead of counting a poisoned file complete.
          if (mp3Verdict(f, caps.max, caps.min) === 'bad') {
            validatedAudio.delete(f.uri);
            try { f.delete(); } catch { /* ignore */ }
          } else { files++; bytes += f.size; }
        }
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
  const j = await fetchJsonCapped(
    `https://api.alquran.cloud/v1/surah/${surah}/quran-uthmani`, signal, MAX_SURAH_TEXT_BYTES);
  // Completeness: right surah, exact ayah count, sequential
  // numberInSurah and consecutive global numbers. A partial or
  // wrong-surah 200 must fail, not download a subset and report
  // the surah saved.
  const ayahs = j.data?.ayahs;
  const first = firstGlobalAyah(surah);
  if (j.data?.number !== surah || !Array.isArray(ayahs)
    || ayahs.length !== expectedAyahs(surah)
    || ayahs.some((a: any, i: number) =>
      a?.numberInSurah !== i + 1 || a?.number !== first + i)) {
    throw new Error('Incomplete ayah list response');
  }
  return ayahs.map((a: any) => a.number as number);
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
  if (!(surah >= 1 && surah <= 114)) return Promise.reject(new Error('Invalid surah'));
  return startJob(audioJobs, `${reciter}:${surah}`, signal,
    (sig, gen) => downloadSurahAudioInner(surah, reciter, translation, onProgress, sig, gen));
}

async function downloadSurahAudioInner(
  surah: number,
  reciter: string,
  translation: string,
  onProgress?: (p: DownloadProgress) => void,
  signal?: AbortSignal,
  generation = wipeGeneration,
): Promise<{ files: number; bytes: number; failed: number }> {
  const wholeSurah = !!findReciter(reciter)?.surahAudio;
  const caps = audioCaps(wholeSurah);
  assertFreeSpace(0); // refuse outright on a (nearly) full disk
  const allGlobals = await globalAyahNumbers(surah, translation, signal);
  if (allGlobals.length !== expectedAyahs(surah)) {
    throw new Error('Could not list ayahs for this surah');
  }
  // Whole-surah voices: one file for the surah, stored under its
  // first ayah — never the same file downloaded per ayah.
  const globals = wholeSurah ? [allGlobals[0]] : allGlobals;
  if (signal?.aborted || isStale(generation)) throw new Error('Download cancelled');
  // Free-space preflight against what is actually missing, using
  // the bitrate-aware estimate, before downloading any file.
  const missing = globals.filter(g => {
    const f = new File(audioSurahDir(reciter, surah), `${g}.mp3`);
    // A poisoned existing file will be evicted and refetched below,
    // so it counts toward the space this job actually needs.
    return !(f.exists && f.size > 0 && mp3Verdict(f, caps.max, caps.min) !== 'bad');
  }).length;
  assertFreeSpace(wholeSurah && missing
    ? estAudioBytes(reciter, allGlobals.length)
    : estAudioPerAyahBytes(reciter) * missing);
  ensureDir(audioSurahDir(reciter, surah));
  // Job-level byte budget: per-file caps alone still let a CDN that
  // serves max-size junk for every ayah consume far more than the
  // estimate the user consented to.
  const jobBudget = Math.max(estAudioBytes(reciter, allGlobals.length) * 3,
    estAudioBytes(reciter, allGlobals.length) + 64 * 1024 * 1024);
  let done = 0; let bytes = 0; let failed = 0; let downloadedBytes = 0;
  for (const g of globals) {
    if (signal?.aborted || isStale(generation)) break;
    const dest = new File(audioSurahDir(reciter, surah), `${g}.mp3`);
    if (dest.exists && dest.size > 0) {
      if (mp3Verdict(dest, caps.max, caps.min) !== 'bad') {
        done++; bytes += dest.size;
        onProgress?.({ done, total: globals.length, bytes });
        continue;
      }
      evictLocalAudio(reciter, surah, g); // poisoned: refetch below
    }
    // Stop the whole job rather than grinding through every ayah
    // when the disk is (nearly) full or the budget is blown.
    const free = freeBytesNow();
    if ((free !== null && free < FREE_SPACE_MARGIN) || downloadedBytes > jobBudget) {
      failed += globals.length - done;
      done = globals.length;
      onProgress?.({ done, total: globals.length, bytes });
      break;
    }
    try {
      const before = bytes;
      // Stall watchdog: a dead connection must not hang the job (and
      // its spinner) forever. No progress for 25s -> abort this file,
      // count it failed, move on; re-running resumes what's missing.
      const stall = new AbortController();
      const onCallerAbort = () => stall.abort();
      if (signal) {
        if (signal.aborted) stall.abort();
        else signal.addEventListener('abort', onCallerAbort, { once: true });
      }
      let lastProgressAt = Date.now();
      let lastBytes = -1;
      let expectedTotal = -1;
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
          onProgress: ({ bytesWritten, totalBytes }) => {
            if (bytesWritten !== lastBytes) {
              lastBytes = bytesWritten;
              lastProgressAt = Date.now();
            }
            if (totalBytes > 0) expectedTotal = totalBytes;
            // Per-file size cap, enforced while streaming: abort as
            // soon as the declared or actual size exceeds it.
            if (bytesWritten > caps.max || totalBytes > caps.max
              || downloadedBytes + bytesWritten > jobBudget) stall.abort();
            onProgress?.({ done, total: globals.length, bytes: before + bytesWritten });
          },
        });
      } finally {
        clearInterval(watchdog);
        signal?.removeEventListener('abort', onCallerAbort);
      }
      if (signal?.aborted || isStale(generation)) throw new Error('Download cancelled');
      // Validate before trusting: size bounds, completeness against
      // Content-Length when known, and MP3 magic bytes.
      if (!part.exists || part.size < caps.min || part.size > caps.max
        || (expectedTotal > 0 && part.size !== expectedTotal)
        || mp3Verdict(part, caps.max, caps.min) === 'bad') {
        throw new Error('Invalid audio file');
      }
      if (dest.exists) dest.delete();
      await part.move(dest);
      if (isStale(generation)) { // wiped mid-move: do not resurrect
        evictLocalAudio(reciter, surah, g);
        throw new Error('Download cancelled');
      }
      validatedAudio.set(dest.uri, dest.size);
      bytes += dest.size;
      downloadedBytes += dest.size;
    } catch (e) {
      try {
        const part = new File(audioSurahDir(reciter, surah), `${g}.mp3.part`);
        if (part.exists) part.delete();
      } catch { /* ignore */ }
      if (signal?.aborted || isStale(generation)) break;
      failed++;
      // Disk-full: remaining ayahs will fail the same way; stop now
      // instead of hammering a full disk surah after surah.
      const msg = e instanceof Error ? e.message : '';
      if (/no space|enospc|disk full/i.test(msg)) {
        failed += globals.length - done - 1;
        done = globals.length - 1;
      }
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

export function deleteAllDownloads(): Promise<void> {
  if (wipePromise) {
    // A repeat clear-all also cancels jobs queued behind the wipe.
    [...textJobs.values(), ...audioJobs.values()]
      .forEach(j => { try { j.abort.abort(); } catch { /* noop */ } });
    return wipePromise;
  }
  wipePromise = deleteAllDownloadsInner()
    .finally(() => { wipePromise = null; });
  return wipePromise;
}

async function deleteAllDownloadsInner(): Promise<void> {
  // Cancel in-flight jobs first and bump the generation so any job
  // that outlives the wait checks stale before writing and cannot
  // resurrect wiped files after clear-all / account deletion.
  wipeGeneration++;
  const jobs = [...textJobs.values(), ...audioJobs.values()];
  jobs.forEach(j => { try { j.abort.abort(); } catch { /* noop */ } });
  if (jobs.length) {
    await Promise.race([
      Promise.allSettled(jobs.map(j => j.promise)),
      new Promise(r => setTimeout(r, 10000)),
    ]);
  }
  validatedAudio.clear();
  let firstError: unknown = null;
  try { const d = root(); if (d.exists) d.delete(); } catch (e) { firstError = e; }
  // The library-export share file lives in cache, outside the
  // downloads root; it holds full notes/highlights JSON and must
  // not survive a wipe either.
  try {
    const exp = new Directory(Paths.cache, 'alqiraa-export');
    if (exp.exists) exp.delete();
  } catch (e) { firstError ??= e; }
  if (firstError) throw firstError;
}

/** True on a metered/expensive connection (cellular, hotspot).
 *  The downloads UI should confirm before starting large pack /
 *  all-audio jobs when this is true; per-surah jobs the user
 *  explicitly tapped are not blocked here. */
export async function isExpensiveConnection(): Promise<boolean> {
  try {
    const NetInfo = (await import('@react-native-community/netinfo')).default;
    const state = await NetInfo.fetch();
    return state.details?.isConnectionExpensive === true;
  } catch { return false; }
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
