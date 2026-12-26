import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../src/TText';
import {
  AppState, Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { File } from 'expo-file-system';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AudioPlayer, createAudioPlayer, RecordingPresets, requestRecordingPermissionsAsync,
  setAudioModeAsync, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import {
  activateLockScreen, claimAudio, deactivateLockScreen, ensurePlaybackAudioMode,
  forgetAudioClaims, killPlayer, nextAudioOwner, RECITATION_PLAYER_OPTIONS,
  tunePlayer,
} from '../src/playback';
import { audioUrl, Ayah, fetchSurah, SurahMeta } from '../src/api';
import {
  formatClock, normalizeArabicWord, SelfMark, selfCheckSummary, splitWords,
} from '../src/recitation';
import { RECITERS, findReciter, useTheme, useSettings } from '../src/store';
import { tajweedColor, tajweedSegments } from '../src/tajweed';
import { radius, space, type } from '../src/theme';
import { arabicText, ErrorBox, haptic, Icon, PressScale, SkeletonRows } from '../src/ui';

/**
 * Recitation practice for one ayah: listen -> record -> compare ->
 * self-check word by word.
 *
 * Honest by design: there is NO automatic scoring here. Automatic
 * checking needs on-device speech recognition, which requires a
 * development build (see src/recitation.ts); until then the learner
 * marks their own words after hearing both recordings side by side,
 * and the screen says exactly that.
 */
/** Practice is ayah-by-ayah; whole-surah voices have no per-ayah
 *  files, so practice honestly uses the first per-ayah voice. */
/** Hard cap on one take: well beyond the longest ayah recited
 *  slowly, so a forgotten recording cannot capture ambient audio
 *  (or grow a voice file) without limit. */
const MAX_RECORDING_MS = 5 * 60 * 1000;

/** Delete a practice take from disk. Recordings are voice data:
 *  replaced/abandoned takes must not linger in the cache dir
 *  relying on OS eviction. */
function deleteRecordingFile(uri: string | null | undefined) {
  if (!uri) return;
  try { const f = new File(uri); if (f.exists) f.delete(); } catch { /* already gone */ }
}

/** Practice uses the first per-ayah voice (see above). */
function practiceReciterId(id: string): string {
  return findReciter(id)?.surahAudio ? RECITERS[0].id : id;
}

export default function Practice() {
  const params = useLocalSearchParams<{ surah?: string; ayah?: string }>();
  const surahNo = Math.min(114, Math.max(1, Number(params.surah) || 1));
  const startAyah = Math.max(1, Number(params.ayah) || 1);
  const { colors, resolvedTheme } = useTheme();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();

  const [meta, setMeta] = useState<SurahMeta | null>(null);
  const [ayahs, setAyahs] = useState<Ayah[]>([]);
  const [error, setError] = useState(false);
  const [ayahNo, setAyahNo] = useState(startAyah);
  const [marks, setMarks] = useState<SelfMark[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const [reciterPlaying, setReciterPlaying] = useState(false);
  const [minePlaying, setMinePlaying] = useState(false);
  const [followWord, setFollowWord] = useState<number | null>(null);
  const [myUri, setMyUri] = useState<string | null>(null);
  const [mySeconds, setMySeconds] = useState(0);

  const myUriRef = useRef<string | null>(null);
  const stoppingRef = useRef(false);
  const reciterRef = useRef<AudioPlayer | null>(null);
  const mineRef = useRef<AudioPlayer | null>(null);
  const ownerRef = useRef(nextAudioOwner('practice'));
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const recording = recorderState.isRecording;

  const ayah = ayahs.find(a => a.numberInSurah === ayahNo) ?? null;

  const words = useMemo(() => {
    if (!ayah) return [];
    let w = splitWords(ayah.arabic);
    // Ayah 1 of most surahs arrives with the bismillah prefixed;
    // practice the ayah itself, not the plate heading.
    if (ayah.numberInSurah === 1 && surahNo !== 1 && w.length > 4
      && w.slice(0, 4).map(normalizeArabicWord).join(' ') === 'بسم الله الرحمن الرحيم') {
      w = w.slice(4);
    }
    return w;
  }, [ayah, surahNo]);
  const summary = selfCheckSummary(marks);

  const load = useCallback(() => {
    setError(false);
    fetchSurah(surahNo, settings.translation)
      .then(({ meta: m, ayahs: a }) => {
        setMeta(m); setAyahs(a);
        setAyahNo(prev => Math.min(prev, a.length || prev));
      })
      .catch(() => setError(true));
  }, [surahNo, settings.translation]);
  useEffect(load, [load]);

  // Fresh ayah = fresh attempt.
  useEffect(() => {
    setMarks(words.map(() => 'unmarked'));
    deleteRecordingFile(myUriRef.current); myUriRef.current = null;
    setMyUri(null); setMySeconds(0); setFollowWord(null);
    stopPlayers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ayahNo, words.length]);

  useEffect(() => () => {
    deactivateLockScreen(reciterRef.current);
    deactivateLockScreen(mineRef.current);
    killPlayer(reciterRef.current);
    killPlayer(mineRef.current);
    forgetAudioClaims({ owner: ownerRef.current });
    deleteRecordingFile(myUriRef.current); myUriRef.current = null;
    if (recorder.isRecording) {
      recorder.stop()
        .then(() => deleteRecordingFile(recorder.uri))
        .catch(() => deleteRecordingFile(recorder.uri));
    }
  }, [recorder]);

  function stopPlayers() {
    // Remove, don't just pause: a paused-but-claimed player keeps
    // the audio session (and a stale Now Playing) alive.
    deactivateLockScreen(reciterRef.current);
    deactivateLockScreen(mineRef.current);
    killPlayer(reciterRef.current);
    killPlayer(mineRef.current);
    reciterRef.current = null;
    mineRef.current = null;
    forgetAudioClaims({ owner: ownerRef.current });
    if (recorder.isRecording) {
      recorder.stop()
        .then(() => deleteRecordingFile(recorder.uri))
        .catch(() => deleteRecordingFile(recorder.uri));
    }
    setReciterPlaying(false); setMinePlaying(false); setFollowWord(null);
  }

  const playReciter = useCallback(() => {
    if (!ayah) return;
    if (reciterPlaying) { stopPlayers(); return; }
    stopPlayers();
    setNotice(null);
    ensurePlaybackAudioMode(true).catch(() => {});
    const player = tunePlayer(createAudioPlayer(
      { uri: audioUrl(practiceReciterId(settings.reciter), ayah.number) }, RECITATION_PLAYER_OPTIONS));
    reciterRef.current = player;
    player.addListener('playbackStatusUpdate', (status: any) => {
      if (reciterRef.current !== player) return;
      if (status.error) {
        stopPlayers();
        setNotice('The recitation could not load — you may be offline.');
        return;
      }
      // Word follow-along is estimated from playback position
      // (even pace across the ayah), not exact word timing.
      if (status.isLoaded && status.duration > 0 && words.length > 0) {
        const idx = Math.min(words.length - 1,
          Math.floor((status.currentTime / status.duration) * words.length));
        setFollowWord(idx);
      }
      if (status.didJustFinish) stopPlayers();
    });
    claimAudio(() => {
      deactivateLockScreen(player); killPlayer(player);
      if (reciterRef.current === player) stopPlayers();
    }, { owner: ownerRef.current, player });
    player.play();
    activateLockScreen(player, {
      title: `Surah ${surahNo} · Ayah ${ayahNo}`,
      artist: findReciter(practiceReciterId(settings.reciter))?.label ?? 'ALQIRAA',
      albumTitle: 'ALQIRAA Practice',
      artworkUrl: findReciter(practiceReciterId(settings.reciter))?.photo,
    });
    setReciterPlaying(true);
  }, [ayah, ayahNo, reciterPlaying, settings.reciter, surahNo, words.length]);

  /** Stop and keep the take (manual stop, duration cap and
   *  backgrounding all land here); any previous take is deleted. */
  const finishRecording = useCallback(async () => {
    if (stoppingRef.current || !recorder.isRecording) return;
    stoppingRef.current = true;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (myUriRef.current && myUriRef.current !== uri) {
        deleteRecordingFile(myUriRef.current);
      }
      myUriRef.current = uri;
      setMyUri(uri);
      setMySeconds(Math.round(recorderState.durationMillis / 1000));
      haptic('success');
    } catch {
      setNotice('Recording could not be saved. Please try again.');
    } finally {
      stoppingRef.current = false;
    }
  }, [recorder, recorderState.durationMillis]);
  const finishRef = useRef(finishRecording);
  finishRef.current = finishRecording;

  // Duration cap + never record while backgrounded.
  useEffect(() => {
    if (!recording) return;
    const cap = setTimeout(() => { finishRef.current(); }, MAX_RECORDING_MS);
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') finishRef.current();
    });
    return () => { clearTimeout(cap); sub.remove(); };
  }, [recording]);

  // Covered by another screen = not practising: stop capturing
  // (the take is kept for comparison on return, as on background).
  useFocusEffect(useCallback(() => () => { finishRef.current(); }, []));

  const toggleRecord = useCallback(async () => {
    setNotice(null);
    if (recording) { await finishRecording(); return; }
    stopPlayers();
    const perm = await requestRecordingPermissionsAsync().catch(() => null);
    if (!perm?.granted) {
      setNotice('Microphone permission is needed to record yourself. '
        + 'You can allow it in your phone Settings, then come back.');
      return;
    }
    try {
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true, shouldPlayInBackground: false });
      // Recording again replaces the old take — delete it from disk,
      // not just from state.
      deleteRecordingFile(myUriRef.current); myUriRef.current = null;
      setMyUri(null); setMySeconds(0);
      await recorder.prepareToRecordAsync();
      // Recording is audio too: claim it so background recitation
      // stops instead of bleeding into the take, and a later claim
      // stops the recording rather than overlapping it.
      claimAudio(() => {
        if (recorder.isRecording) {
          recorder.stop()
            .then(() => deleteRecordingFile(recorder.uri))
            .catch(() => deleteRecordingFile(recorder.uri));
        }
      }, { owner: ownerRef.current });
      recorder.record();
      haptic('light');
    } catch {
      setNotice('Recording could not start on this device.');
    }
  }, [recording, recorder, finishRecording]);

  const playMine = useCallback(() => {
    if (!myUri) return;
    if (minePlaying) { stopPlayers(); return; }
    stopPlayers();
    ensurePlaybackAudioMode(true).catch(() => {});
    const player = tunePlayer(createAudioPlayer({ uri: myUri }, RECITATION_PLAYER_OPTIONS));
    mineRef.current = player;
    player.addListener('playbackStatusUpdate', (status: any) => {
      if (mineRef.current !== player) return;
      if (status.didJustFinish || status.error) stopPlayers();
    });
    claimAudio(() => {
      deactivateLockScreen(player); killPlayer(player);
      if (mineRef.current === player) stopPlayers();
    }, { owner: ownerRef.current, player });
    player.play();
    activateLockScreen(player, {
      title: 'Your recording',
      artist: `Surah ${surahNo} · Ayah ${ayahNo}`,
      albumTitle: 'ALQIRAA Practice',
    });
    setMinePlaying(true);
  }, [ayahNo, minePlaying, myUri, surahNo]);

  const cycleMark = (i: number) => {
    haptic('selection');
    setMarks(prev => prev.map((m, k) => (k !== i ? m
      : m === 'unmarked' ? 'good' : m === 'good' ? 'stumbled' : 'unmarked')));
  };

  const reciterLabel = findReciter(practiceReciterId(settings.reciter))?.label ?? 'Reciter';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{
        title: meta ? `Practise · ${meta.englishName} ${surahNo}:${ayahNo}` : 'Practise',
      }} />
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: space.gutter, paddingTop: space.lg,
          paddingBottom: insets.bottom + 148, gap: space.xl,
        }}
        showsVerticalScrollIndicator={false}>

        <View style={[s.honest, { backgroundColor: colors.primarySoft }]}>
          <Icon name="info.circle.fill" size={17} color={colors.primary} weight="semibold" />
          <Text style={{ color: colors.text, ...type.footnote, flex: 1, lineHeight: 19 }}>
            Listen, record yourself, then compare and mark each word.
            This is self-checking — the app does not score your
            recitation automatically yet.
          </Text>
        </View>

        {error ? (
          <ErrorBox message="This surah could not load. It needs a connection the first time, then it is saved on your phone."
            onRetry={load} />
        ) : !ayah ? (
          <SkeletonRows count={3} />
        ) : (
          <>
            {/* The ayah, word by word */}
            <View style={[s.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={s.cardHead}>
                <Text style={[s.cardTitle, { color: colors.muted }]}>
                  {meta?.englishName} · {surahNo}:{ayahNo}
                </Text>
                <View style={{ flex: 1 }} />
                <PressScale onPress={() => setAyahNo(Math.max(1, ayahNo - 1))}
                  disabled={ayahNo <= 1} haptic="selection"
                  accessibilityLabel="Previous ayah" style={s.navBtn}>
                  <Icon name="chevron.left" size={16}
                    color={ayahNo <= 1 ? colors.border : colors.primary} weight="semibold" />
                </PressScale>
                <PressScale onPress={() => setAyahNo(Math.min(ayahs.length, ayahNo + 1))}
                  disabled={ayahNo >= ayahs.length} haptic="selection"
                  accessibilityLabel="Next ayah" style={s.navBtn}>
                  <Icon name="chevron.right" size={16}
                    color={ayahNo >= ayahs.length ? colors.border : colors.primary} weight="semibold" />
                </PressScale>
              </View>

              <View style={s.words}>
                {words.map((w, i) => {
                  const mark = marks[i] ?? 'unmarked';
                  const following = followWord === i && reciterPlaying;
                  return (
                    <Pressable key={i} onPress={() => cycleMark(i)}
                      accessibilityRole="button"
                      accessibilityLabel={`Word ${i + 1}: ${w}. ${
                        mark === 'good' ? 'Marked good'
                          : mark === 'stumbled' ? 'Marked stumbled' : 'Not marked yet'
                      }. Tap to change.`}
                      style={({ pressed }) => [s.word, {
                        backgroundColor: following ? colors.primarySoft
                          : mark === 'good' ? colors.primarySoft
                          : mark === 'stumbled' ? colors.surface2
                          : 'transparent',
                        borderColor: following ? colors.primary
                          : mark === 'good' ? colors.primary
                          : mark === 'stumbled' ? colors.danger
                          : colors.separator,
                      }]}>
                      <Text accessibilityLanguage="ar" style={[arabicText(26), { color: colors.text }]}>
                        {settings.showTajweed
                          ? tajweedSegments(w).map((seg, k) => (
                            <Text key={k} style={seg.rule
                              ? { color: tajweedColor(seg.rule, resolvedTheme) } : undefined}>
                              {seg.text}
                            </Text>
                          ))
                          : w}
                      </Text>
                      {mark !== 'unmarked' && (
                        <Icon
                          name={mark === 'good' ? 'checkmark.circle.fill' : 'exclamationmark.circle.fill'}
                          size={14}
                          color={mark === 'good' ? colors.primary : colors.danger} />
                      )}
                    </Pressable>
                  );
                })}
              </View>

              {!!ayah.translation && (
                <Text style={{ color: colors.muted, ...type.subhead, lineHeight: 23, marginTop: space.lg }}>
                  {ayah.translation}
                </Text>
              )}
              <Text style={{ color: colors.muted, ...type.footnote, lineHeight: 19, marginTop: space.md }}>
                Tap a word after listening back: once for “good”, again
                for “stumbled”, again to clear.
                {summary.total > 0 && (summary.complete
                  ? `  All ${summary.total} words marked — ${summary.good} good, ${summary.stumbled} to work on.`
                  : `  ${summary.good + summary.stumbled} of ${summary.total} marked.`)}
              </Text>
            </View>

            {/* Listen / record / compare */}
            <View style={[s.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[s.cardTitle, { color: colors.muted }]}>1 · Listen</Text>
              <PressScale onPress={playReciter} haptic="light"
                accessibilityLabel={reciterPlaying ? 'Stop the recitation' : `Listen to ${reciterLabel}`}
                style={[s.bigBtn, { backgroundColor: colors.primarySoft }]}>
                <Icon name={reciterPlaying ? 'stop.fill' : 'play.fill'} size={20}
                  color={colors.primary} weight="semibold" />
                <Text style={{ color: colors.primary, ...type.headline }}>
                  {reciterPlaying ? 'Stop' : `Listen · ${reciterLabel}`}
                </Text>
              </PressScale>

              <Text style={[s.cardTitle, { color: colors.muted, marginTop: space.xl }]}>
                2 · Record yourself
              </Text>
              <PressScale onPress={toggleRecord} haptic="light"
                accessibilityLabel={recording ? 'Stop recording' : 'Start recording'}
                style={[s.bigBtn, {
                  backgroundColor: recording ? colors.danger : colors.primary,
                }]}>
                <Icon name={recording ? 'stop.fill' : 'waveform'} size={20}
                  color="#FFFFFF" weight="semibold" />
                <Text style={{ color: '#FFFFFF', ...type.headline }}>
                  {recording
                    ? `Recording… ${formatClock(recorderState.durationMillis / 1000)} — tap to stop`
                    : myUri ? 'Record again' : 'Record'}
                </Text>
              </PressScale>
              <Text style={{ color: colors.muted, ...type.footnote, lineHeight: 19, marginTop: space.md }}>
                Your recording stays on this phone and is replaced when
                you record again or move to another ayah.
              </Text>

              <Text style={[s.cardTitle, { color: colors.muted, marginTop: space.xl }]}>
                3 · Compare
              </Text>
              <View style={s.compareRow}>
                <PressScale onPress={playReciter} haptic="selection"
                  accessibilityLabel="Play the reciter again"
                  style={[s.compareBtn, { backgroundColor: colors.surface2 }]}>
                  <Icon name="speaker.wave.2.fill" size={18} color={colors.text} />
                  <Text style={{ color: colors.text, ...type.subhead, fontWeight: '600' }}>
                    Reciter
                  </Text>
                </PressScale>
                <PressScale onPress={playMine} haptic="selection" disabled={!myUri}
                  accessibilityLabel={myUri ? 'Play your recording' : 'Record yourself first'}
                  style={[s.compareBtn, {
                    backgroundColor: colors.surface2, opacity: myUri ? 1 : 0.45,
                  }]}>
                  <Icon name={minePlaying ? 'pause.fill' : 'play.fill'} size={18} color={colors.text} />
                  <Text style={{ color: colors.text, ...type.subhead, fontWeight: '600' }}>
                    You{myUri && mySeconds > 0 ? ` · ${formatClock(mySeconds)}` : ''}
                  </Text>
                </PressScale>
              </View>
              {!myUri && (
                <Text style={{ color: colors.muted, ...type.footnote, lineHeight: 19, marginTop: space.md }}>
                  Record yourself above, then play both back and mark
                  the words you stumbled on.
                </Text>
              )}
            </View>

            {!!notice && (
              <View style={[s.honest, { backgroundColor: colors.surface2 }]}>
                <Icon name="exclamationmark.circle.fill" size={17} color={colors.danger} />
                <Text style={{ color: colors.text, ...type.footnote, flex: 1, lineHeight: 19 }}>
                  {notice}
                </Text>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  honest: {
    flexDirection: 'row', gap: space.md, alignItems: 'flex-start',
    borderRadius: radius.card, padding: space.lg,
  },
  card: {
    borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth,
    padding: space.xl,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.lg },
  cardTitle: {
    ...type.footnote, fontWeight: '600', letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  navBtn: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
  },
  words: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: space.md },
  word: {
    borderWidth: 1, borderRadius: radius.lg,
    paddingHorizontal: space.lg, paddingVertical: space.xs,
    alignItems: 'center', gap: space.xs, minHeight: 56, justifyContent: 'center',
  },
  bigBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: space.sm, borderRadius: radius.card, minHeight: 60,
    paddingHorizontal: space.lg, marginTop: space.md,
  },
  compareRow: { flexDirection: 'row', gap: space.md, marginTop: space.md },
  compareBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: space.sm, borderRadius: radius.card, minHeight: 56,
    paddingHorizontal: space.md,
  },
});
