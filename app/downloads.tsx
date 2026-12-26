import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput } from '../src/TText';
import { Alert } from '../src/alert';
import {
  FlatList, Platform, Pressable, ScrollView, Share, StyleSheet, View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Directory, File, Paths } from 'expo-file-system';
import { fetchSurahs, SurahMeta } from '../src/api';
import {
  deleteAllAudio, deleteAllText, deleteSurahAudio, deleteSurahText, downloadAllText,
  downloadSurahAudio, downloadSurahText, EST_TEXT_ALL_BYTES, estAudioBytes,
  formatBytes, isExpensiveConnection, listAudioDownloads, listTextDownloads, storageTotals,
  type AudioSurahState, type StorageTotals,
} from '../src/downloads';
import {
  deleteCollection, deleteNote, exportLibraryJSON, highlightTint, importLibraryJSON,
  Library, loadLibrary, subscribeLibrary,
} from '../src/notes';
import { RECITERS, TRANSLATIONS, findReciter, useTheme, useSettings } from '../src/store';
import { OFFLINE_PACKS, OfflinePack, packProgress } from '../src/offlinePacks';
import { BUNDLED_SURAHS } from '../src/surahMeta';
import {
  AnimatedProgress, arabicText, Chip, EmptyState, haptic, Icon,
  IconTile, PressScale, PrimaryButton, ScreenSub, SearchField, SectionHeader,
  Segmented, SkeletonRows, type ThemeColors,
} from '../src/ui';
import { radius, space, type as typeScale } from '../src/theme';

/** SectionHeader already carries the 20pt gutter; inside this
 *  screen's padded containers it would double to 40pt. */
function SectionTitle({ title }: { title: string }) {
  return (
    <View style={{ marginHorizontal: -space.gutter }}>
      <SectionHeader title={title} />
    </View>
  );
}

/** A download job outlives this screen instance (leaving the screen
 *  does not cancel it), so the "one job at a time" guard must too —
 *  otherwise re-entering starts a second job over the same files. */
let activeJobController: AbortController | null = null;
/** Whole-surah voices store one file per surah, per-ayah voices one
 *  per ayah — completeness must expect the right count or whole-
 *  surah downloads look forever unfinished (1/286 · Resume). */
const expectedAudioFiles = (reciterId: string, ayahs: number) =>
  findReciter(reciterId)?.surahAudio ? 1 : ayahs;

type Job = {
  label: string;
  done: number;
  total: number;
  bytes: number;
  controller: AbortController;
} | null;

/**
 * One surah's download row. Memoised with primitive props: job
 * progress re-renders this screen ~4x/sec, and the old inline row
 * rebuilt all 114 rows (and their icons) on every tick.
 */
const SurahDownloadRow = memo(function SurahDownloadRow({
  surah, reciter, textBytes, audioFiles, audioBytes, expectedFiles, disabled, colors, onText, onAudio,
}: {
  surah: SurahMeta; reciter: string; textBytes?: number; audioFiles?: number; audioBytes?: number; expectedFiles: number;
  disabled: boolean; colors: ThemeColors;
  onText: (s: SurahMeta) => void; onAudio: (s: SurahMeta) => void;
}) {
  const audioComplete = audioFiles !== undefined && audioFiles >= expectedFiles;
  const hasAudio = audioFiles !== undefined;
  return (
    <View style={[styles.surahRow, { borderBottomColor: colors.separator }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }} numberOfLines={1}
          maxFontSizeMultiplier={1.5}>
          {surah.number}. {surah.englishName}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] }}>
          {surah.numberOfAyahs} ayahs
          {textBytes ? ` · text ${formatBytes(textBytes)}` : ''}
          {hasAudio ? ` · audio ${audioFiles}/${surah.numberOfAyahs} · ${formatBytes(audioBytes ?? 0)}` : ''}
          {!textBytes && !hasAudio ? ` · audio ≈ ${formatBytes(estAudioBytes(reciter, surah.numberOfAyahs))}` : ''}
        </Text>
      </View>
      <PressScale onPress={() => onText(surah)} disabled={disabled} haptic="selection"
        selected={!!textBytes}
        accessibilityLabel={textBytes
          ? `Delete ${surah.englishName} text, downloaded`
          : `Download ${surah.englishName} text`}
        style={[styles.miniBtn, { backgroundColor: textBytes ? colors.primarySoft : colors.surface2 }]}>
        <Icon name={textBytes ? 'checkmark' : 'text.book.closed'} size={15}
          color={textBytes ? colors.primary : colors.muted} weight="semibold" />
        <Text style={[styles.miniBtnText, { color: textBytes ? colors.primary : colors.muted }]}>Text</Text>
      </PressScale>
      <PressScale onPress={() => onAudio(surah)} disabled={disabled} haptic="selection"
        selected={audioComplete}
        accessibilityLabel={audioComplete
          ? `Delete ${surah.englishName} audio, downloaded`
          : hasAudio
            ? `Resume downloading ${surah.englishName} audio, ${audioFiles} of ${surah.numberOfAyahs} ayahs saved`
            : `Download ${surah.englishName} audio`}
        style={[styles.miniBtn, { backgroundColor: audioComplete ? colors.primarySoft : colors.surface2 }]}>
        <Icon name={audioComplete ? 'checkmark' : hasAudio ? 'arrow.down.circle' : 'speaker.wave.2'} size={15}
          color={audioComplete ? colors.primary : colors.muted} weight="semibold" />
        <Text style={[styles.miniBtnText, { color: audioComplete ? colors.primary : colors.muted }]}>
          {hasAudio && !audioComplete ? 'Resume' : 'Audio'}
        </Text>
      </PressScale>
    </View>
  );
});

/* Save/Restore backup: identical metrics for both buttons, by
 * construction. Never give one button its own size. */
const BACKUP_BUTTON_METRICS = { fixedLabelSize: 14, fixedIconSize: 16, fixedPaddingHorizontal: 12 } as const;
const BACKUP_BUTTON_STYLE = { flex: 1, minHeight: 58, paddingVertical: 10 } as const;

export default function Downloads() {
  const { colors, resolvedTheme } = useTheme();
  const { settings } = useSettings();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // More links Notes & collections straight to the library tab:
  // /downloads?tab=library. Plain /downloads still opens Downloads.
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'downloads' | 'library'>(
    params.tab === 'library' ? 'library' : 'downloads',
  );
  useEffect(() => {
    if (params.tab === 'library' || params.tab === 'downloads') setTab(params.tab);
  }, [params.tab]);
  const [surahs, setSurahs] = useState<SurahMeta[]>([]);
  const [surahsLoaded, setSurahsLoaded] = useState(false);
  const [surahQuery, setSurahQuery] = useState('');
  const [translation, setTranslation] = useState(settings.translation);
  const [reciter, setReciter] = useState(settings.reciter);
  const [job, setJob] = useState<Job>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [library, setLibrary] = useState<Library>({ notes: [], collections: [] });
  const [collectionFilter, setCollectionFilter] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);
  const jobRef = useRef<Job>(null);
  jobRef.current = job;

  useEffect(() => {
    let alive = true;
    fetchSurahs().then(list => { if (alive) setSurahs(list); }).catch(() => {
      if (alive) setMessage('The surah list could not load just now — downloads already on this phone are shown below. Reopen this screen when you are back online to download more.');
    }).finally(() => { if (alive) setSurahsLoaded(true); });
    return () => { alive = false; };
  }, []);
  // Follow the reader's translation/reciter if they change elsewhere;
  // picking a different chip here does not change settings, so this
  // never fights the user's local choice.
  useEffect(() => { setTranslation(settings.translation); }, [settings.translation]);
  useEffect(() => { setReciter(settings.reciter); }, [settings.reciter]);
  useEffect(() => {
    loadLibrary().then(setLibrary).catch(() => {});
    return subscribeLibrary(setLibrary);
  }, []);
  useEffect(() => {
    if (activeJobController && !jobRef.current) {
      setMessage('A download is still running in the background. Finished files are kept, and starting it again later resumes where it stopped.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Filesystem scans (every translation/reciter directory, then
  // every ayah file) used to run synchronously in render, blocking
  // first paint. Paint the screen with empty totals first, then
  // scan after first paint and fill the numbers in with a
  // single state update. Chip changes / post-job refresh rescan
  // the same deferred way, keeping the previous numbers on screen
  // until the new scan lands.
  const [fsScan, setFsScan] = useState<{
    scanned: boolean;
    totals: StorageTotals;
    textMap: Map<number, number>;
    audioMap: Map<number, AudioSurahState>;
  }>(() => ({
    scanned: false,
    totals: {
      textBytes: 0, textSurahs: 0, audioBytes: 0, audioSurahs: 0,
      totalBytes: 0, freeBytes: null,
    },
    textMap: new Map(), audioMap: new Map(),
  }));
  useEffect(() => {
    // Double rAF: the first frame paints, the second guarantees the
    // scan starts after that paint is on screen (InteractionManager
    // was removed from react-native core).
    let cancelled = false;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        if (cancelled) return;
        setFsScan({
          scanned: true,
          totals: storageTotals(),
          textMap: listTextDownloads(translation),
          audioMap: listAudioDownloads(reciter),
        });
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [translation, reciter, refresh]);
  const { scanned, totals, textMap, audioMap } = fsScan;
  const totalAyahs = useMemo(() => surahs.reduce((a, s) => a + s.numberOfAyahs, 0) || 6236, [surahs]);
  const audioEstimate = estAudioBytes(reciter, totalAyahs);

  const bump = useCallback(() => setRefresh(r => r + 1), []);

  const runJob = useCallback(async (
    label: string,
    work: (signal: AbortSignal, report: (done: number, total: number, bytes: number, current?: string) => void) => Promise<string>,
  ) => {
    if (jobRef.current) return;
    if (activeJobController) {
      setMessage('A download is already running. It keeps going in the background — reopen Downloads to check on it.');
      return;
    }
    const controller = new AbortController();
    activeJobController = controller;
    setMessage(null);
    setJob({ label, done: 0, total: 1, bytes: 0, controller });
    // Audio progress fires per network chunk; re-rendering the whole
    // 114-row list that often is pure jank. Report at most ~4x/sec,
    // always on a unit change.
    let lastReportAt = 0; let lastDone = -1;
    try {
      const result = await work(controller.signal, (done, total, bytes, current) => {
        const now = Date.now();
        if (done === lastDone && now - lastReportAt < 250) return;
        lastDone = done; lastReportAt = now;
        setJob(prev => prev ? { ...prev, done, total, bytes, label: current ? `${label} · ${current}` : label } : prev);
      });
      setMessage(controller.signal.aborted ? 'Download cancelled. Finished files are kept and will be skipped next time.' : result);
      if (!controller.signal.aborted) haptic('success');
    } catch {
      setMessage('Download paused — connection lost. Finished files are kept, so retrying resumes where it stopped.');
    } finally {
      if (activeJobController === controller) activeJobController = null;
      setJob(null);
      bump();
    }
  }, [bump]);

  const downloadAllTextJob = useCallback(() => {
    const names: Record<number, string> = {};
    surahs.forEach(s => { names[s.number] = s.englishName; });
    runJob('Downloading text', async (signal, report) => {
      const res = await downloadAllText(translation,
        p => report(p.done, p.total, p.bytes, p.current), signal, names);
      return res.failed.length
        ? `${res.downloaded} of 114 surahs saved (${formatBytes(res.bytes)}). ${res.failed.length} failed — run again to retry just those.`
        : `All 114 surahs saved offline · ${formatBytes(res.bytes)}.`;
    });
  }, [runJob, surahs, translation]);

  const downloadAllAudioJob = useCallback(() => {
    Alert.alert(
      'Download all recitation audio?',
      `That is roughly ${formatBytes(audioEstimate)} for ${findReciter(reciter)?.label} — the exact size is shown as it downloads. You can cancel any time and resume later. Wi-Fi strongly recommended.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Download',
          onPress: () => runJob('Downloading audio', async (signal, report) => {
            let doneAyahs = 0; let bytes = 0; let failedSurahs = 0;
            for (const s of surahs) {
              if (signal.aborted) break;
              const existing = listAudioDownloads(reciter).get(s.number);
              if (existing && existing.files >= expectedAudioFiles(reciter, s.numberOfAyahs)) {
                doneAyahs += s.numberOfAyahs; bytes += existing.bytes;
                report(doneAyahs, totalAyahs, bytes, s.englishName);
                continue;
              }
              try {
                const baseDone = doneAyahs; const baseBytes = bytes;
                const res = await downloadSurahAudio(s.number, reciter, translation, p => {
                  report(baseDone + p.done, totalAyahs, baseBytes + p.bytes, s.englishName);
                }, signal);
                doneAyahs += s.numberOfAyahs;
                bytes += res.bytes;
                if (res.failed) failedSurahs++;
              } catch {
                if (signal.aborted) break;
                failedSurahs++;
                doneAyahs += s.numberOfAyahs;
              }
            }
            return failedSurahs
              ? `Audio saved (${formatBytes(bytes)}) with ${failedSurahs} surahs incomplete — run again to resume.`
              : `Full recitation saved offline · ${formatBytes(bytes)}.`;
          }),
        },
      ],
    );
  }, [audioEstimate, reciter, runJob, surahs, totalAyahs, translation]);

  const perSurah = useCallback((s: SurahMeta, kind: 'text' | 'audio') => {
    if (kind === 'text') {
      runJob(`Downloading ${s.englishName} text`, async (signal, report) => {
        report(0, 1, 0);
        const bytes = await downloadSurahText(s.number, translation, signal);
        report(1, 1, bytes);
        return `${s.englishName} text saved · ${formatBytes(bytes)}.`;
      });
    } else {
      runJob(`Downloading ${s.englishName} audio`, async (signal, report) => {
        const res = await downloadSurahAudio(s.number, reciter, translation,
          p => report(p.done, p.total, p.bytes), signal);
        return res.failed
          ? `${s.englishName} audio saved with ${res.failed} ayahs missing · ${formatBytes(res.bytes)}. Run again to resume.`
          : `${s.englishName} audio saved · ${formatBytes(res.bytes)}.`;
      });
    }
  }, [runJob, translation, reciter]);


  /* ---------------- offline packs ---------------- */
  const ayahCounts = useMemo(
    () => Object.fromEntries(BUNDLED_SURAHS.map(s => [s.number, s.numberOfAyahs])),
    []);
  const packJob = useCallback((pack: OfflinePack) => {
    const names = new Map(BUNDLED_SURAHS.map(s => [s.number, s.englishName]));
    const start = () => runJob(`Downloading ${pack.title}`, async (signal, report) => {
      // Units are surahs; text then audio per surah, skipping
      // whatever is already saved so re-running a pack resumes.
      let bytes = 0; let failed = 0;
      for (let i = 0; i < pack.surahs.length; i++) {
        if (signal.aborted) break;
        const n = pack.surahs[i];
        report(i, pack.surahs.length, bytes, names.get(n));
        try {
          if (!listTextDownloads(translation).has(n)) {
            bytes += await downloadSurahText(n, translation, signal);
          }
          const existing = listAudioDownloads(reciter).get(n);
          if (!existing || existing.files < expectedAudioFiles(reciter, ayahCounts[n] ?? 0)) {
            const res = await downloadSurahAudio(n, reciter, translation,
              p => report(i, pack.surahs.length, bytes + p.bytes, names.get(n)), signal);
            bytes += res.bytes;
            if (res.failed) failed++;
          } else {
            bytes += existing.bytes;
          }
        } catch {
          if (signal.aborted) break;
          failed++;
        }
        report(i + 1, pack.surahs.length, bytes, names.get(n));
      }
      return failed
        ? `${pack.title} saved with ${failed} surahs incomplete — run the pack again to resume just those.`
        : `${pack.title} is on this phone — text and recitation, ready offline.`;
    });
    // One tap must not silently burn metered data on a whole pack:
    // on an expensive connection, confirm with the bitrate-aware
    // estimate first (same copy as Download all audio).
    void isExpensiveConnection().then(expensive => {
      if (!expensive) { start(); return; }
      const estAyahs = pack.surahs.reduce((a, n) => a + (ayahCounts[n] ?? 0), 0);
      Alert.alert(
        'Download all recitation audio?',
        `That is roughly ${formatBytes(estAudioBytes(reciter, estAyahs))} for ${findReciter(reciter)?.label} — the exact size is shown as it downloads. You can cancel any time and resume later. Wi-Fi strongly recommended.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Download', onPress: start },
        ],
      );
    }).catch(() => start());
  }, [ayahCounts, reciter, runJob, translation]);

  const confirmDelete = useCallback((title: string, body: string, onDelete: () => void) => {
    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { onDelete(); haptic('selection'); bump(); } },
    ]);
  }, [bump]);

  /* ---------------- export / import ---------------- */
  const exportingRef = useRef(false);
  const exportLibrary = useCallback(async () => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    try {
      const json = await exportLibraryJSON();
      const dir = new Directory(Paths.cache, 'alqiraa-export');
      if (!dir.exists) dir.create({ intermediates: true });
      const file = new File(dir, 'alqiraa-library.json');
      if (file.exists) file.delete();
      file.create();
      await file.write(json);
      if (Platform.OS === 'android') {
        // Android share targets ignore file URLs in RN's Share; send
        // the JSON itself so the backup actually arrives.
        await Share.share({ title: 'ALQIRAA library backup', message: json });
      } else {
        await Share.share({
          title: 'ALQIRAA library backup',
          message: 'ALQIRAA notes, highlights and collections backup.',
          url: file.uri,
        });
      }
    } catch {
      // Some Android share targets ignore file URLs; fall back to text.
      try {
        await Share.share({ message: await exportLibraryJSON() });
      } catch { setMessage('Backup was cancelled.'); }
    } finally { exportingRef.current = false; }
  }, []);

  const importingRef = useRef(false);
  const doImport = useCallback(async (json: string) => {
    if (importingRef.current) return;
    // A real backup is far under this; anything bigger is not one
    // and must not be parsed into memory wholesale.
    if (json.length > 5_000_000) {
      setMessage('That backup could not be restored. Save a fresh one from ALQIRAA and try again.');
      return;
    }
    importingRef.current = true;
    try {
      const res = await importLibraryJSON(json);
      haptic('success');
      setMessage(`Restored: ${res.added} added, ${res.updated} updated, ${res.skipped} kept as-is (already newer here), ${res.collections} new collections.`);
      setImportText(''); setShowImport(false);
    } catch (e: any) {
      const msg = typeof e?.message === 'string' ? e.message : '';
      setMessage(/not a valid ALQIRAA backup|No notes or collections/.test(msg)
        ? msg
        : 'That backup could not be restored. Save a fresh one from ALQIRAA and try again.');
    } finally { importingRef.current = false; }
  }, []);

  const importFromFile = useCallback(async () => {
    try {
      const picked: any = await File.pickFileAsync({ mimeTypes: ['application/json', 'text/plain'] });
      if (picked?.canceled) return;
      const file: File | undefined = picked?.result ?? picked;
      if (!file?.text) { setShowImport(true); return; }
      // Reject before reading: a multi-GB "backup" must never be
      // loaded into memory just to discover it is not one.
      if (typeof file.size === 'number' && file.size > 5 * 1024 * 1024) {
        setMessage('That backup could not be restored. Save a fresh one from ALQIRAA and try again.');
        return;
      }
      await doImport(await file.text());
    } catch {
      setShowImport(true);
      setMessage('File picker unavailable here — paste your backup instead.');
    }
  }, [doImport]);

  const visibleSurahs = useMemo(() => {
    const q = surahQuery.trim();
    if (!q) return surahs;
    const nq = q.toLowerCase().replace(/[^a-z0-9]/g, '');
    return surahs.filter(x =>
      (nq.length > 0 && (x.englishName.toLowerCase().replace(/[^a-z0-9]/g, '').includes(nq)
        || x.englishNameTranslation.toLowerCase().replace(/[^a-z0-9]/g, '').includes(nq)))
      || x.name.includes(q)
      || String(x.number) === q);
  }, [surahs, surahQuery]);

  // A filter pointing at a collection that no longer exists (deleted
  // here or in the reader) must not strand the user on an empty list
  // with a delete button for a ghost.
  const effectiveFilter = collectionFilter
    && library.collections.some(c => c.id === collectionFilter) ? collectionFilter : null;
  const visibleNotes = useMemo(() => library.notes
    .filter(n => !effectiveFilter || n.collectionIds.includes(effectiveFilter))
    .sort((a, b) => b.updatedAt - a.updatedAt), [library, effectiveFilter]);

  const onSurahText = useCallback((s: SurahMeta) => {
    const textBytes = listTextDownloads(translation).get(s.number);
    if (textBytes) {
      confirmDelete(`Delete ${s.englishName} text?`,
        'The downloaded Arabic and translation for this surah will be removed.',
        () => deleteSurahText(s.number, translation));
    } else perSurah(s, 'text');
  }, [confirmDelete, perSurah, translation]);
  const onSurahAudio = useCallback((s: SurahMeta) => {
    const audio = listAudioDownloads(reciter).get(s.number);
    if (audio && audio.files >= expectedAudioFiles(reciter, s.numberOfAyahs)) {
      confirmDelete(`Delete ${s.englishName} audio?`,
        `${formatBytes(audio.bytes)} of recitation audio will be removed.`,
        () => deleteSurahAudio(s.number, reciter));
    } else perSurah(s, 'audio');
  }, [confirmDelete, perSurah, reciter]);

  const surahRow = useCallback(({ item: s }: { item: SurahMeta }) => {
    const audio = audioMap.get(s.number);
    return (
      <SurahDownloadRow surah={s} reciter={reciter} colors={colors} disabled={!!job}
        textBytes={textMap.get(s.number)}
        audioFiles={audio?.files} audioBytes={audio?.bytes}
        expectedFiles={expectedAudioFiles(reciter, s.numberOfAyahs)}
        onText={onSurahText} onAudio={onSurahAudio} />
    );
  }, [textMap, audioMap, colors, job, onSurahText, onSurahAudio, reciter]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 8 }}>
      <ScreenSub text="Offline Quran, recitation audio, notes and collections — free, on this device" />
      <Segmented
        options={[
          { key: 'downloads', label: 'Downloads' },
          { key: 'library', label: `Library${library.notes.length ? ` · ${library.notes.length}` : ''}` },
        ]}
        value={tab} onChange={setTab} />
      <View style={{ height: space.lg }} />

      {!!job && (
        <View style={[styles.jobCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>
                {job.label}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>
                {job.done} of {job.total} · {formatBytes(job.bytes)} so far{job.total ? ` · ${Math.round((job.done / job.total) * 100)}%` : ''}
              </Text>
            </View>
            <PressScale onPress={() => job.controller.abort()} haptic="selection"
              accessibilityLabel="Cancel download"
              style={[styles.cancelBtn, { backgroundColor: colors.surface2 }]}>
              <Text style={{ color: colors.danger, fontWeight: '700', fontSize: 14 }}>Cancel</Text>
            </PressScale>
          </View>
          <View style={{ marginTop: 12 }}>
            <AnimatedProgress pct={job.total ? job.done / job.total : 0} height={6} label="Download progress" />
          </View>
        </View>
      )}
      {!!message && (
        <View accessibilityLiveRegion="polite"
          style={[styles.messageCard, { backgroundColor: colors.primarySoft, borderColor: colors.border }]}>
          <Icon name="info.circle.fill" size={17} color={colors.primary} weight="medium" />
          <Text style={[styles.message, { color: colors.text }]}>{message}</Text>
          <PressScale onPress={() => setMessage(null)} haptic="selection"
            accessibilityLabel="Dismiss message" style={styles.messageClose}>
            <Icon name="xmark" size={13} color={colors.muted} weight="semibold" />
          </PressScale>
        </View>
      )}

      {tab === 'downloads' && surahs.length > 0 && (
        <>
          <SearchField value={surahQuery} onChangeText={setSurahQuery}
            placeholder="Search surahs" />
          <View style={{ height: space.md }} />
        </>
      )}
      {tab === 'downloads' ? (
        <FlatList data={visibleSurahs} keyExtractor={s => String(s.number)} renderItem={surahRow}
          ListEmptyComponent={!surahsLoaded ? (
            <View style={{ marginHorizontal: -space.gutter }}><SkeletonRows count={5} /></View>
          ) : surahQuery.trim() ? (
            <View>
              <EmptyState icon="magnifyingglass" title="No results"
                message={`No surah matches “${surahQuery.trim()}”.`} />
              <PrimaryButton label="Clear search" icon="xmark.circle.fill"
                onPress={() => setSurahQuery('')} />
            </View>
          ) : (
            <EmptyState icon="arrow.down.circle" title="Surah list unavailable"
              message="Downloads already on this phone still work. Reopen this screen when you are back online." />
          )}
          initialNumToRender={10} maxToRenderPerBatch={6} windowSize={5}
          removeClippedSubviews updateCellsBatchingPeriod={50}
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingHorizontal: space.gutter, paddingBottom: insets.bottom + 148 }}
          ListHeaderComponent={(
            <View style={surahQuery.trim() ? { display: 'none' } : undefined}>
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>On this device</Text>
                <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 4 }}>
                  {!scanned ? 'Checking what is saved on this device…' : <>{formatBytes(totals.totalBytes)} total · text {formatBytes(totals.textBytes)}
                  {' '}({totals.textSurahs} surahs of text) · audio {formatBytes(totals.audioBytes)}
                  {' '}({totals.audioSurahs} surahs of audio)
                  {totals.freeBytes !== null ? ` · ${formatBytes(totals.freeBytes)} free` : ''}</>}
                </Text>
                <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 6 }}>
                  Anything downloaded opens with no connection — plane, masjid
                  basement, anywhere.
                </Text>
              </View>


              <SectionTitle title="Offline packs" />
              <Text style={[styles.help, { color: colors.muted }]}>
                One tap saves a whole set — text plus {findReciter(reciter)?.label ?? 'recitation'} audio.
                Already-saved surahs are skipped, so a pack also resumes itself.
              </Text>
              <View style={{ gap: space.sm }}>
                {OFFLINE_PACKS.map(pack => {
                  const prog = packProgress(pack, textMap, audioMap, ayahCounts);
                  const estAyahs = pack.surahs.reduce((a, n) => a + (ayahCounts[n] ?? 0), 0);
                  return (
                    <View key={pack.id} style={[styles.packCard,
                      { backgroundColor: colors.surface, borderColor: colors.border }]}>
                      <IconTile icon={pack.icon} size={44} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text maxFontSizeMultiplier={1.5} numberOfLines={1}
                          style={[styles.cardTitle, { color: colors.text }]}>{pack.title}</Text>
                        <Text maxFontSizeMultiplier={1.6} numberOfLines={2}
                          style={{ color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 2 }}>
                          {pack.subtitle}
                        </Text>
                        <Text maxFontSizeMultiplier={1.6}
                          style={{ color: prog.complete ? colors.primary : colors.muted,
                            fontSize: 12, fontWeight: '600', marginTop: 4, fontVariant: ['tabular-nums'] }}>
                          {prog.complete
                            ? 'Saved on this phone — ready offline'
                            : `${pack.surahs.length} surahs · audio ≈ ${formatBytes(estAudioBytes(reciter, estAyahs))} · text ${prog.textDone}/${prog.total} · audio ${prog.audioDone}/${prog.total}`}
                        </Text>
                      </View>
                      <PressScale disabled={!!job} onPress={() => packJob(pack)} haptic="selection"
                        accessibilityLabel={prog.complete
                          ? `Re-check ${pack.title} offline pack`
                          : `Download ${pack.title} offline pack`}
                        style={[styles.miniBtn,
                          { backgroundColor: prog.complete ? colors.primarySoft : colors.primary }]}>
                        <Icon name={prog.complete ? 'checkmark' : 'arrow.down.circle.fill'} size={15}
                          color={prog.complete ? colors.primary : colors.onPrimary} weight="semibold" />
                        <Text style={[styles.miniBtnText,
                          { color: prog.complete ? colors.primary : colors.onPrimary }]}>
                          {prog.complete ? 'Saved' : 'Get'}
                        </Text>
                      </PressScale>
                    </View>
                  );
                })}
              </View>

              <SectionTitle title="Quran text" />
              <Text style={[styles.help, { color: colors.muted }]}>
                Arabic plus one translation, all 114 surahs: about{' '}
                {formatBytes(EST_TEXT_ALL_BYTES)} estimated, measured exactly once downloaded.
              </Text>
              <View style={styles.chipRow}>
                {TRANSLATIONS.map(t => (
                  <Chip key={t.id} label={t.label} active={translation === t.id}
                    onPress={() => setTranslation(t.id)} />
                ))}
              </View>
              <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: space.md, fontVariant: ['tabular-nums'] }}>
                {textMap.size} of 114 surahs downloaded for this translation
                {textMap.size ? ` · ${formatBytes([...textMap.values()].reduce((a, b) => a + b, 0))}` : ''}
              </Text>
              <View style={{ marginTop: space.lg, gap: space.sm }}>
                <PrimaryButton icon="arrow.down.circle.fill"
                  label={textMap.size >= 114 ? 'Text complete — re-check' : 'Download all text'}
                  disabled={!!job} onPress={downloadAllTextJob} />
                {textMap.size > 0 && (
                  <Pressable disabled={!!job}
                    onPress={() => confirmDelete('Delete downloaded text?',
                      'All downloaded surahs for this translation will be removed. Reading will need a connection again.',
                      () => deleteAllText(translation))}
                    accessibilityRole="button" accessibilityLabel="Delete all downloaded text" accessibilityState={{ disabled: !!job }}
                    style={({ pressed }) => [styles.deleteRow, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                    <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '600' }}>
                      Delete this translation's downloads
                    </Text>
                  </Pressable>
                )}
              </View>

              <SectionTitle title="Recitation audio" />
              <Text style={[styles.help, { color: colors.muted }]}>
                Recitation audio, ayah by ayah. The full Quran is roughly{' '}
                {formatBytes(audioEstimate)} estimated for one reciter; single
                surahs are listed below with their estimates.
              </Text>
              <View style={styles.chipRow}>
                {RECITERS.map(r => (
                  <Chip key={r.id} label={r.label} active={reciter === r.id}
                    onPress={() => setReciter(r.id)} />
                ))}
              </View>
              <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: space.md, fontVariant: ['tabular-nums'] }}>
                {audioMap.size} surahs with audio for this reciter
                {audioMap.size ? ` · ${formatBytes([...audioMap.values()].reduce((a, b) => a + b.bytes, 0))}` : ''}
              </Text>
              <View style={{ marginTop: space.lg, gap: space.sm }}>
                <PrimaryButton icon="arrow.down.circle.fill"
                  label={`Download all audio (≈${formatBytes(audioEstimate)})`}
                  disabled={!!job || surahs.length === 0} onPress={downloadAllAudioJob} />
                {audioMap.size > 0 && (
                  <Pressable disabled={!!job}
                    onPress={() => confirmDelete('Delete downloaded audio?',
                      'All downloaded recitation audio for this reciter will be removed.',
                      () => deleteAllAudio(reciter))}
                    accessibilityRole="button" accessibilityLabel="Delete all downloaded audio" accessibilityState={{ disabled: !!job }}
                    style={({ pressed }) => [styles.deleteRow, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                    <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '600' }}>
                      Delete this reciter's audio
                    </Text>
                  </Pressable>
                )}
              </View>

              <SectionTitle title="Per surah" />
              <Text style={[styles.help, { color: colors.muted }]}>
                Tap Text or Audio to download; tap a completed one again to
                delete it. Partial audio shows Resume and continues where
                it stopped.
              </Text>
            </View>
          )} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: space.gutter, paddingBottom: insets.bottom + 148 }}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Your library, no account needed</Text>
            <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 4 }}>
              {library.notes.length} notes & highlights · {library.collections.length} collections.
              Save a backup to move them to another phone or keep them safe.
              Restoring merges — newer edits win, nothing is overwritten blindly.
              A backup contains your notes and highlights — share it only where you trust.
            </Text>
            {/* Save and Restore are equals: same pill, same text size,
                same icon size, side by side. ONE shared metrics object
                spread into both, fixed size with no auto-shrink — the
                shrink made "Restore backup" smaller than "Save backup"
                (Zakaria, 2026-12-26). 14pt fits "Restore backup" on one
                line in a half-width pill; longer translations wrap to
                two lines at the same 14pt in the same 58pt pill. */}
            <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.lg, alignItems: 'stretch' }}>
              <View style={{ flex: 1 }}>
                <PrimaryButton icon="square.and.arrow.up" label="Save backup" onPress={exportLibrary}
                  {...BACKUP_BUTTON_METRICS} style={BACKUP_BUTTON_STYLE} />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton icon="square.and.arrow.down" label="Restore backup" onPress={importFromFile}
                  {...BACKUP_BUTTON_METRICS} style={BACKUP_BUTTON_STYLE} />
              </View>
            </View>
            <Pressable onPress={() => setShowImport(v => !v)}
              accessibilityRole="button" accessibilityLabel="Paste backup"
              style={({ pressed }) => [styles.deleteRow, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text style={{ color: colors.primary, fontSize: 14, fontWeight: '600' }}>
                {showImport ? 'Hide paste option' : 'Paste backup instead'}
              </Text>
            </Pressable>
            {showImport && (
              <View>
                <TextInput value={importText} onChangeText={setImportText}
                  placeholder="Paste your ALQIRAA backup"
                  placeholderTextColor={colors.muted} multiline
                  maxLength={5000000} autoComplete="off" spellCheck={false}
                  autoCapitalize="none" autoCorrect={false}
                  accessibilityLabel="Backup"
                  style={[styles.importInput, {
                    backgroundColor: colors.surface2, color: colors.text, borderColor: colors.border,
                  }]} />
                <View style={{ marginTop: space.md }}>
                  <PrimaryButton label="Restore pasted backup"
                    disabled={!importText.trim()} onPress={() => doImport(importText)} />
                </View>
              </View>
            )}
          </View>

          <SectionTitle title="Collections" />
          <View style={styles.chipRow}>
            <Chip label="All" active={effectiveFilter === null}
              onPress={() => setCollectionFilter(null)} />
            {library.collections.map(c => (
              <Chip key={c.id}
                label={`${c.name} · ${library.notes.filter(n => n.collectionIds.includes(c.id)).length}`}
                active={effectiveFilter === c.id}
                onPress={() => setCollectionFilter(collectionFilter === c.id ? null : c.id)} />
            ))}
          </View>
          {effectiveFilter && (
            <Pressable
              onPress={() => confirmDelete('Delete this collection?',
                'Notes stay; they just leave the collection.',
                () => { deleteCollection(effectiveFilter).catch(() => {}); setCollectionFilter(null); })}
              accessibilityRole="button" accessibilityLabel="Delete selected collection"
              accessibilityHint="Notes stay; they just leave the collection"
              style={({ pressed }) => [styles.deleteRow, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text style={{ color: colors.danger, fontSize: 14, fontWeight: '600' }}>
                Delete selected collection
              </Text>
            </Pressable>
          )}

          <SectionTitle title="Notes & highlights" />
          {visibleNotes.length === 0 ? (
            <EmptyState icon="note.text" title="Nothing saved yet"
              message="Long-press any ayah while reading to highlight it, add a note, or file it into a collection." />
          ) : visibleNotes.map(n => (
            <Pressable key={n.id}
              onPress={() => { haptic(); router.push(`/surah/${n.surah}?ayah=${n.ayah}`); }}
              accessibilityRole="button"
              accessibilityLabel={`Note on ${n.surahName || `Surah ${n.surah}`} ${n.surah}:${n.ayah}${n.note ? `. ${n.note}` : ''}`}
              accessibilityHint="Double tap to open this ayah"
              style={({ pressed }) => [
                styles.noteCard,
                { backgroundColor: highlightTint(n.color, resolvedTheme) ?? colors.surface, borderColor: colors.border },
                pressed && { backgroundColor: 'rgba(127,127,127,0.16)' },
              ]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={[styles.versePill, { backgroundColor: colors.primarySoft }]}>
                  <Text style={[styles.verseKey, { color: colors.primary }]}>{n.surah}:{n.ayah}</Text>
                </View>
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700', flex: 1 }} numberOfLines={1}>
                  {n.surahName || `Surah ${n.surah}`}
                </Text>
                <PressScale
                  onPress={() => confirmDelete('Delete this note?',
                    'The note and highlight for this ayah will be removed.',
                    () => { deleteNote(n.id).catch(() => {}); })}
                  haptic="selection" accessibilityLabel={`Delete note on ${n.surah}:${n.ayah}`} style={styles.noteDelete}>
                  <Icon name="trash" size={16} color={colors.muted} weight="medium" />
                </PressScale>
              </View>
              {!!n.arabic && (
                <Text style={[arabicText(22), { color: colors.text, marginTop: space.sm }]} numberOfLines={2}>
                  {n.arabic}
                </Text>
              )}
              {!!n.translation && (
                <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: space.sm }} numberOfLines={3}>
                  {n.translation}
                </Text>
              )}
              {!!n.note && (
                <Text style={{ color: colors.text, fontSize: 15, lineHeight: 23, marginTop: space.md }}>
                  {n.note}
                </Text>
              )}
              {n.collectionIds.length > 0 && (
                <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700', marginTop: space.sm }}>
                  {n.collectionIds
                    .map(cid => library.collections.find(c => c.id === cid)?.name)
                    .filter(Boolean).join(' · ')}
                </Text>
              )}
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  jobCard: {
    marginHorizontal: space.gutter, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    padding: space.lg, marginBottom: space.lg,
  },
  cancelBtn: { borderRadius: radius.pill, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  messageCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: space.sm,
    marginHorizontal: space.gutter, borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth, padding: space.lg, marginBottom: space.lg,
  },
  message: { flex: 1, fontSize: 14, lineHeight: 21 },
  messageClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', margin: -10 },
  card: {
    borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.xl, marginBottom: space.sm,
  },
  cardTitle: { ...typeScale.headline, fontWeight: '700' },
  help: { fontSize: 14, lineHeight: 21, marginBottom: space.md },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  deleteRow: { alignItems: 'center', paddingVertical: space.sm, minHeight: 48, justifyContent: 'center' },
  surahRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingVertical: space.lg, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  miniBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: radius.pill, paddingHorizontal: space.lg, minHeight: 44,
  },
  miniBtnText: { fontSize: 14, fontWeight: '700' },
  importInput: {
    borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 120, marginTop: space.sm,
    fontSize: 13, lineHeight: 18, textAlignVertical: 'top',
  },
  noteCard: {
    borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    padding: space.lg, marginBottom: space.md,
  },
  packCard: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.lg,
  },
  versePill: { borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.xs },
  verseKey: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  noteDelete: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
});
