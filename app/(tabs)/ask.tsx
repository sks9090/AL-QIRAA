import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import {
  AudioPlayer, createAudioPlayer, RecordingPresets, requestRecordingPermissionsAsync,
  setAudioModeAsync, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import { speechModule } from '../../src/voice';
import { claimAudio, killPlayer } from '../../src/playback';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { askAlqiraa, ASK_TOPICS, SUGGESTED_QUESTIONS, AskAnswer, AskSource } from '../../src/ask';
import { useStore } from '../../src/store';
import { arabicText, Card, Chip, FadeIn, haptic, Header, Icon, PressScale, SectionHeader } from '../../src/ui';
import { radius, space } from '../../src/theme';

type Turn = { question: string; answer?: AskAnswer; failed?: boolean };

const HISTORY_KEY = 'alqiraa:askHistory:v1';
const MAX_HISTORY = 12;

const KIND_LABEL: Record<AskSource['kind'], string> = {
  quran: 'Quran', hadith: 'Hadith', dua: 'Dua', tafsir: 'Tafsir',
};
const KIND_ICON: Record<AskSource['kind'], string> = {
  quran: 'book.pages.fill', hadith: 'text.book.closed.fill',
  dua: 'hands.sparkles.fill', tafsir: 'doc.text.fill',
};

export default function Ask() {
  const { colors, settings } = useStore();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [topic, setTopic] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [keyboardUp, setKeyboardUp] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [recordedSecs, setRecordedSecs] = useState(0);
  const [playingNote, setPlayingNote] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const recording = recorderState.isRecording;
  const notePlayerRef = useRef<AudioPlayer | null>(null);
  const speechListenersRef = useRef<{ remove: () => void }[]>([]);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardUp(false));
    const showA = Keyboard.addListener('keyboardDidShow', () => setKeyboardUp(true));
    const hideA = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false));
    return () => { show.remove(); hide.remove(); showA.remove(); hideA.remove(); };
  }, []);

  useEffect(() => () => {
    speechListenersRef.current.forEach(l => l.remove());
    try { speechModule()?.abort(); } catch { /* noop */ }
    notePlayerRef.current?.remove();
    if (recorder.isRecording) recorder.stop().catch(() => {});
  }, [recorder]);

  const stopListening = useCallback(() => {
    try { speechModule()?.stop(); } catch { /* noop */ }
    setListening(false);
  }, []);

  const toggleMic = useCallback(async () => {
    setVoiceNote(null);
    // Real builds: phone's own speech recognition fills the box.
    const speech = speechModule();
    if (speech) {
      if (listening) { stopListening(); return; }
      const perm = await speech.requestPermissionsAsync().catch(() => null);
      if (!perm?.granted) {
        setVoiceNote('Microphone permission is needed for voice input. You can allow it in your phone Settings.');
        return;
      }
      speechListenersRef.current.forEach(l => l.remove());
      speechListenersRef.current = [
        speech.addListener('result', (e: any) => {
          const text = e?.results?.[0]?.transcript;
          if (typeof text === 'string' && text) setInput(text);
        }),
        speech.addListener('end', () => setListening(false)),
        speech.addListener('error', () => {
          setListening(false);
          setVoiceNote('Voice input could not hear that — try again, or type your question.');
        }),
      ];
      try {
        speech.start({ lang: 'en-US', interimResults: true, continuous: false });
        setListening(true);
        haptic('light');
      } catch {
        setVoiceNote('Voice input could not start on this device — typing works as normal.');
      }
      return;
    }
    // Expo Go has no speech recogniser: the mic really records a
    // voice note you can play back. Transcription switches on in
    // the store build, where the phone recogniser is available.
    if (recording) {
      try {
        await recorder.stop();
        setRecordedUri(recorder.uri);
        setRecordedSecs(Math.max(1, Math.round(recorderState.durationMillis / 1000)));
        haptic('success');
      } catch {
        setVoiceNote('Recording could not be saved. Please try again.');
      }
      return;
    }
    const perm = await requestRecordingPermissionsAsync().catch(() => null);
    if (!perm?.granted) {
      setVoiceNote('Microphone permission is needed to record. You can allow it in your phone Settings, then come back.');
      return;
    }
    try {
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      haptic('light');
    } catch {
      setVoiceNote('Recording could not start on this device.');
    }
  }, [listening, recording, recorder, recorderState.durationMillis, stopListening]);

  const playNote = useCallback(() => {
    if (!recordedUri) return;
    if (playingNote) {
      try { notePlayerRef.current?.pause(); } catch { /* noop */ }
      setPlayingNote(false);
      return;
    }
    setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
    notePlayerRef.current?.remove();
    const player = createAudioPlayer({ uri: recordedUri });
    notePlayerRef.current = player;
    player.addListener('playbackStatusUpdate', (status: any) => {
      if (notePlayerRef.current !== player) return;
      if (status.didJustFinish || status.error) setPlayingNote(false);
    });
    claimAudio(() => killPlayer(player));
    player.play();
    setPlayingNote(true);
  }, [recordedUri, playingNote]);

  useEffect(() => {
    AsyncStorage.getItem(HISTORY_KEY).then(raw => {
      if (!raw) return;
      try {
        const saved = JSON.parse(raw);
        if (Array.isArray(saved)) {
          setHistory(saved.filter(x => typeof x === 'string').slice(0, MAX_HISTORY));
        }
      } catch { /* a corrupt history is simply no history */ }
    }).catch(() => {});
  }, []);
  const scrollRef = useRef<any>(null);
  const busyRef = useRef(false);

  const ask = useCallback(async (raw: string) => {
    const question = raw.trim();
    if (!question || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setInput('');
    setHistory(h => {
      const next = [question, ...h.filter(x => x.toLowerCase() !== question.toLowerCase())]
        .slice(0, MAX_HISTORY);
      AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
    setTurns(t => [...t, { question }]);
    requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    try {
      const answer = await askAlqiraa(question, settings.translation, settings.tafsir);
      setTurns(t => t.map((turn, i) => (i === t.length - 1 ? { ...turn, answer } : turn)));
    } catch {
      setTurns(t => t.map((turn, i) => (i === t.length - 1 ? { ...turn, failed: true } : turn)));
    } finally {
      busyRef.current = false;
      setBusy(false);
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    }
  }, [settings.translation, settings.tafsir]);

  const sourceCard = (s: AskSource, key: string) => (
    <PressScale key={key} haptic="light" onPress={() => router.push(s.route as never)}
      accessibilityLabel={`${KIND_LABEL[s.kind]}. ${s.citation}. ${s.text} Tap to open in full.`}
      style={styles.sourceWrap}>
      <Card style={styles.sourceCard}>
        <View style={styles.sourceHead}>
          <View style={[styles.kindBadge, { backgroundColor: colors.primarySoft }]}>
            <Icon name={KIND_ICON[s.kind]} size={13} color={colors.primary} weight="semibold" />
            <Text maxFontSizeMultiplier={1.4} style={[styles.kindText, { color: colors.primary }]}>
              {KIND_LABEL[s.kind]}
            </Text>
          </View>
          <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
            style={[styles.citation, { color: colors.goldLight }]}>{s.citation}</Text>
          <Icon name="chevron.right" size={12} color={colors.muted} weight="semibold" />
        </View>
        {!!s.arabic && (
          <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.3}
            style={[arabicText(24), styles.arabic, { color: colors.text }]}>{s.arabic}</Text>
        )}
        {!!s.transliteration && (
          <Text maxFontSizeMultiplier={1.5} style={[styles.translit, { color: colors.muted }]}>
            {s.transliteration}
          </Text>
        )}
        {!!s.text && (
          <Text maxFontSizeMultiplier={1.6} style={[styles.sourceText, { color: colors.text }]}>
            {s.text}
          </Text>
        )}
        <Text maxFontSizeMultiplier={1.4} style={[styles.sourceTitle, { color: colors.muted }]}>
          {s.title} — tap to open
        </Text>
      </Card>
    </PressScale>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}>
      <ScrollView ref={scrollRef} style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: turns.length === 0 ? insets.top + 8 : space.md, paddingBottom: space.xl }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}>
        {turns.length === 0 && (
          <FadeIn>
            <Header title="Ask"
              sub="Answers from the Quran, hadith, tafsir and duas — with sources. Never a guess, never a fatwa." />
            <View style={styles.topics}>
              {ASK_TOPICS.map(t => (
                <Chip key={t.id} label={t.label} active={topic === t.id}
                  onPress={() => setTopic(topic === t.id ? null : t.id)} />
              ))}
            </View>
            <View style={styles.suggestions}>
              {(ASK_TOPICS.find(t => t.id === topic)?.questions ?? SUGGESTED_QUESTIONS)
                .map(q => <Chip key={q} label={q} onPress={() => ask(q)} />)}
            </View>
            {history.length > 0 && (
              <>
                <SectionHeader title="Recent questions" action="Clear"
                  onAction={() => {
                    setHistory([]);
                    AsyncStorage.removeItem(HISTORY_KEY).catch(() => {});
                  }} />
                <View style={styles.suggestions}>
                  {history.map(q => <Chip key={q} label={q} onPress={() => ask(q)} />)}
                </View>
              </>
            )}
            <Text maxFontSizeMultiplier={1.5} style={[styles.note, { color: colors.muted }]}>
              Try a topic, a dua for an occasion, or a reference like 2:255.
              Every answer shows its source underneath — tap a card to read it in full.
              Free forever, like everything in ALQIRAA.
            </Text>
          </FadeIn>
        )}

        {turns.length > 0 && (
          <View style={styles.chatHead}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.4}
              style={[styles.chatTitle, { color: colors.text }]}>Ask ALQIRAA</Text>
            <Chip label="New question" onPress={() => { setTurns([]); setTopic(null); }} />
          </View>
        )}
        {turns.map((turn, i) => (
          <View key={i} style={{ marginTop: space.lg }}>
            <View style={[styles.userBubble, { backgroundColor: colors.primary }]}>
              <Text maxFontSizeMultiplier={1.6} style={[styles.userText, { color: colors.onPrimary }]}>
                {turn.question}
              </Text>
            </View>
            {!turn.answer && !turn.failed && (
              <View style={styles.searching} accessibilityLiveRegion="polite">
                <ActivityIndicator color={colors.primary} />
                <Text maxFontSizeMultiplier={1.5} style={[styles.searchingText, { color: colors.muted }]}>
                  Searching the Quran, hadith and duas…
                </Text>
              </View>
            )}
            {turn.failed && (
              <Text maxFontSizeMultiplier={1.6} style={[styles.intro, { color: colors.muted }]}>
                That search could not finish just now. Check your connection and ask again —
                duas in the app still work offline.
              </Text>
            )}
            {turn.answer && (
              <FadeIn>
                <Text maxFontSizeMultiplier={1.6} style={[styles.intro, { color: colors.text }]}>
                  {turn.answer.intro}
                </Text>
                {turn.answer.sources.map((s, j) => sourceCard(s, `${i}-${j}`))}
                {turn.answer.partial && turn.answer.sources.length > 0 && (
                  <Text maxFontSizeMultiplier={1.5} style={[styles.partial, { color: colors.muted }]}>
                    Some sources could not be searched just now, so this may not be everything.
                  </Text>
                )}
                {i === turns.length - 1 && !busy && (
                  <View style={styles.followUps}>
                    {turn.answer.followUps.map(q => (
                      <Chip key={q} label={q} onPress={() => ask(q)} />
                    ))}
                  </View>
                )}
              </FadeIn>
            )}
          </View>
        ))}
      </ScrollView>

      <View style={{ paddingHorizontal: space.md, paddingBottom: keyboardUp ? 8 : insets.bottom + 64, backgroundColor: colors.bg }}>
        {(recording || listening || recordedUri || voiceNote) && (
          <View style={[styles.voiceBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Icon name={recording || listening ? 'waveform' : 'mic.fill'} size={18}
              color={recording || listening ? colors.danger : colors.primary} weight="semibold" />
            <Text maxFontSizeMultiplier={1.4} style={[styles.voiceText, { color: colors.text }]}>
              {listening ? 'Listening… speak now, tap the mic to stop.'
                : recording ? `Recording… ${Math.floor(recorderState.durationMillis / 1000)}s — tap the mic to stop.`
                : voiceNote ?? `Voice note · ${recordedSecs}s. Play it back, or type your question — speech-to-text switches on in the store build.`}
            </Text>
            {!!recordedUri && !recording && (
              <>
                <Pressable onPress={playNote} hitSlop={8} accessibilityRole="button"
                  accessibilityLabel={playingNote ? 'Pause voice note' : 'Play voice note'}
                  style={({pressed})=>[styles.voiceBtn,{backgroundColor:colors.primary,opacity:pressed?0.8:1}]}>
                  <Icon name={playingNote ? 'pause.fill' : 'play.fill'} size={16} color={colors.onPrimary} weight="bold" />
                </Pressable>
                <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel="Delete voice note"
                  onPress={() => { setRecordedUri(null); setPlayingNote(false); try { notePlayerRef.current?.pause(); } catch { /* noop */ } }}
                  style={({pressed})=>[styles.voiceBtn,{opacity:pressed?0.6:1}]}>
                  <Icon name="trash" size={17} color={colors.danger} weight="medium" />
                </Pressable>
              </>
            )}
          </View>
        )}
        <View style={[styles.composerPill, {
          backgroundColor: colors.surface, borderColor: colors.border,
          shadowColor: colors.shadow,
        }]}>
          <Pressable onPress={() => { setTurns([]); }} hitSlop={6}
            accessibilityRole="button" accessibilityLabel="Topics and suggestions"
            style={({pressed})=>[styles.circleBtn,{opacity:pressed?0.6:1}]}>
            <Icon name="plus" size={22} color={colors.text} weight="medium" />
          </Pressable>
          <TextInput
            value={input} onChangeText={setInput}
            placeholder="Ask ALQIRAA…"
            placeholderTextColor={colors.muted}
            multiline maxLength={300} returnKeyType="send" blurOnSubmit={false}
            onSubmitEditing={() => ask(input)}
            accessibilityLabel="Your question"
            style={[styles.input, { color: colors.text }]} />
          {input.trim() && !listening ? (
            <Pressable onPress={() => ask(input)} disabled={busy} hitSlop={6}
              accessibilityRole="button" accessibilityLabel="Send question"
              accessibilityState={{ disabled: busy }}
              style={({pressed})=>[styles.send,{backgroundColor:colors.primary,opacity:busy?0.4:pressed?0.8:1}]}>
              <Icon name="arrow.up" size={20} color={colors.onPrimary} weight="bold" />
            </Pressable>
          ) : (
            <Pressable hitSlop={6} accessibilityRole="button"
              accessibilityLabel={recording || listening ? 'Stop voice input' : 'Ask by voice'}
              onPress={toggleMic}
              style={({pressed})=>[styles.circleBtn,{
                opacity:pressed?0.6:1,
                backgroundColor: recording || listening ? colors.danger : 'transparent',
              }]}>
              <Icon name={recording || listening ? 'stop.fill' : 'mic.fill'} size={20}
                color={recording || listening ? '#FFFFFF' : colors.text} weight="medium" />
            </Pressable>
          )}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  topics: {
    flexDirection: 'row', flexWrap: 'wrap', gap: space.sm,
    paddingHorizontal: space.gutter, marginTop: space.md,
  },
  note: {
    fontSize: 13, lineHeight: 19, textAlign: 'center',
    paddingHorizontal: space.xxl, marginTop: space.xxl,
  },
  chatHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: space.gutter,
  },
  chatTitle: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3 },
  suggestions: {
    flexDirection: 'row', flexWrap: 'wrap', gap: space.sm,
    paddingHorizontal: space.gutter, marginTop: space.lg, justifyContent: 'flex-start',
  },
  userBubble: {
    alignSelf: 'flex-end', maxWidth: '85%', marginHorizontal: space.gutter,
    borderRadius: 20, borderBottomRightRadius: 6,
    paddingHorizontal: space.lg, paddingVertical: 10,
  },
  userText: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  searching: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.gutter, marginTop: space.lg,
  },
  searchingText: { fontSize: 15, lineHeight: 21 },
  intro: { fontSize: 16, lineHeight: 23, paddingHorizontal: space.gutter, marginTop: space.lg },
  sourceWrap: { marginHorizontal: space.gutter, marginTop: space.md },
  sourceCard: { padding: space.lg },
  sourceHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  kindBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 4,
  },
  kindText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  citation: { flex: 1, fontSize: 13, fontWeight: '600' },
  arabic: { textAlign: 'right', marginTop: space.md },
  translit: { fontSize: 14, lineHeight: 20, fontStyle: 'italic', marginTop: space.sm },
  sourceText: { fontSize: 16, lineHeight: 24, marginTop: space.sm },
  sourceTitle: { fontSize: 13, lineHeight: 18, marginTop: space.md },
  partial: { fontSize: 13, lineHeight: 19, paddingHorizontal: space.gutter, marginTop: space.md },
  followUps: {
    flexDirection: 'row', flexWrap: 'wrap', gap: space.sm,
    paddingHorizontal: space.gutter, marginTop: space.lg,
  },
  composerPill: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 2,
    borderRadius: 28, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6, paddingVertical: 6,
    shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  input: {
    flex: 1, minHeight: 40, maxHeight: 120,
    paddingHorizontal: 6, paddingVertical: 9,
    fontSize: 16, lineHeight: 22,
  },
  circleBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  voiceBar: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    borderRadius: 20, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md, paddingVertical: 10, marginBottom: 8,
  },
  voiceText: { flex: 1, fontSize: 14, lineHeight: 19 },
  voiceBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  send: {
    width: 40, height: 40, borderRadius: 20,
    alignItems: 'center', justifyContent: 'center',
  },
});
