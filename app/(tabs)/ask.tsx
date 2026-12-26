import { androidFrozen } from '../../src/FreezeTab';
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Text, TextInput } from '../../src/TText';
import {
  ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '../../src/storage';
import { askAlqiraa, cancelAskAlqiraa, ASK_TOPICS, SUGGESTED_QUESTIONS, AskAnswer, AskSource } from '../../src/ask';
import { useColors, useSettings } from '../../src/store';
import { arabicText, Card, Chip, FadeIn, Header, Icon, PressScale, SectionHeader, type ThemeColors } from '../../src/ui';
import { radius, space } from '../../src/theme';

type Turn = { id: number; question: string; answer?: AskAnswer; failed?: boolean };

const HISTORY_KEY = 'alqiraa:askHistory:v1';
const MAX_HISTORY = 12;
/** Chat turns kept in memory/rendered; older ones drop off. */
const MAX_TURNS = 30;
const IS_ANDROID = Platform.OS === 'android';

const KIND_LABEL: Record<AskSource['kind'], string> = {
  quran: 'Quran', hadith: 'Hadith', dua: 'Dua', tafsir: 'Tafsir',
};
const TOPIC_ICON: Record<string, string> = {
  duas: 'heart.fill', salah: 'clock.fill', fasting: 'calendar',
  family: 'person.2.fill', hardship: 'leaf.fill', gratitude: 'sparkles',
  forgiveness: 'arrow.uturn.backward.circle.fill', knowledge: 'book.pages.fill',
};
const KIND_ICON: Record<AskSource['kind'], string> = {
  quran: 'book.pages.fill', hadith: 'text.book.closed.fill',
  dua: 'heart.fill', tafsir: 'doc.text.fill',
};

/* ------------------------------------------------------------------ */
/* Memoised pieces. Typing lives ONLY in Composer's local state, so a */
/* keystroke re-renders the pill — never the topic shelf, the chat    */
/* history or the source cards above it. That whole-screen re-render */
/* per keystroke (plus KeyboardAvoidingView 'height' fighting        */
/* Android's adjustResize) was the Android typing lag.               */
/* ------------------------------------------------------------------ */

const SourceCard = memo(function SourceCard({ source, colors, onOpen }: {
  source: AskSource; colors: ThemeColors; onOpen: (route: string) => void;
}) {
  const s = source;
  return (
    <PressScale haptic="light" onPress={() => onOpen(s.route)}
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
            style={[arabicText(26), styles.arabic, { color: colors.text }]}>{s.arabic}</Text>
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
        <View style={styles.sourceFoot}>
          <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
            style={[styles.sourceTitle, { color: colors.muted }]}>{s.title}</Text>
          <Text maxFontSizeMultiplier={1.4} style={[styles.sourceOpen, { color: colors.primary }]}>
            Open in full
          </Text>
          <Icon name="chevron.right" size={12} color={colors.primary} weight="semibold" />
        </View>
      </Card>
    </PressScale>
  );
});

const TurnView = memo(function TurnView({ turn, colors, showFollowUps, onOpen, onFollowUp }: {
  turn: Turn; colors: ThemeColors; showFollowUps: boolean;
  onOpen: (route: string) => void; onFollowUp: (q: string) => void;
}) {
  return (
    <View style={{ marginTop: space.xxl }}>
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
          {turn.answer.sources.map((s, j) => (
            <SourceCard key={j} source={s} colors={colors} onOpen={onOpen} />
          ))}
          {turn.answer.partial && turn.answer.sources.length > 0 && (
            <Text maxFontSizeMultiplier={1.5} style={[styles.partial, { color: colors.muted }]}>
              Some sources could not be searched just now, so this may not be everything.
            </Text>
          )}
          {showFollowUps && turn.answer.followUps.length > 0 && (
            <>
              <Text maxFontSizeMultiplier={1.4} style={[styles.shelfTitle, styles.followTitle, { color: colors.muted }]}>
                Keep exploring
              </Text>
              <View style={styles.followUps}>
                {turn.answer.followUps.map(q => (
                  <Chip key={q} label={q} onPress={() => onFollowUp(q)} />
                ))}
              </View>
            </>
          )}
        </FadeIn>
      )}
    </View>
  );
});

const AskHome = memo(function AskHome({ colors, topic, history, onTopic, onAsk, onClearHistory }: {
  colors: ThemeColors; topic: string | null; history: string[];
  onTopic: (id: string | null) => void; onAsk: (q: string) => void;
  onClearHistory: () => void;
}) {
  return (
    <FadeIn>
      <Header title="Ask"
        sub="Answers from the Quran, hadith, tafsir and duas — with sources. Never a guess, never a fatwa." />
      <ScrollView horizontal showsHorizontalScrollIndicator={false}
        style={styles.topicRail}
        contentContainerStyle={styles.topicRailContent}>
        {ASK_TOPICS.map(topicItem => {
          const active = topic === topicItem.id;
          return (
            <PressScale key={topicItem.id} haptic="selection" selected={active}
              onPress={() => onTopic(active ? null : topicItem.id)}
              accessibilityLabel={topicItem.label}
              style={[styles.topicChip, active
                ? { backgroundColor: colors.primary, borderColor: colors.primary }
                : { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Icon name={TOPIC_ICON[topicItem.id] ?? 'book.pages.fill'} size={16}
                color={active ? colors.onPrimary : colors.primary} weight="semibold" />
              <Text maxFontSizeMultiplier={1.3}
                style={[styles.topicChipText, { color: active ? colors.onPrimary : colors.text }]}>
                {topicItem.label}
              </Text>
            </PressScale>
          );
        })}
      </ScrollView>

      <Text maxFontSizeMultiplier={1.4} style={[styles.shelfTitle, { color: colors.muted }]}>
        {topic ? ASK_TOPICS.find(x => x.id === topic)?.label : 'Start with a question'}
      </Text>
      <View style={[styles.shelf, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {(ASK_TOPICS.find(x => x.id === topic)?.questions ?? SUGGESTED_QUESTIONS)
          .map((q, i, all) => (
            <Pressable key={q} onPress={() => onAsk(q)} accessibilityRole="button"
              accessibilityLabel={q}
              style={({ pressed }) => [styles.shelfRow,
                pressed && { backgroundColor: colors.pressed }]}>
              <Text maxFontSizeMultiplier={1.5} style={[styles.shelfText, { color: colors.text }]}>
                {q}
              </Text>
              <Icon name="arrow.up.right" size={15} color={colors.primary} weight="semibold" />
              {i < all.length - 1 && (
                <View pointerEvents="none"
                  style={[styles.shelfSep, { backgroundColor: colors.separator }]} />
              )}
            </Pressable>
          ))}
      </View>

      {history.length > 0 && (
        <>
          <SectionHeader title="Recent questions" action="Clear" onAction={onClearHistory} />
          <View style={[styles.shelf, styles.shelfRecent,
            { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {history.map((q, i) => (
              <Pressable key={q} onPress={() => onAsk(q)} accessibilityRole="button"
                accessibilityLabel={q}
                style={({ pressed }) => [styles.shelfRow,
                  pressed && { backgroundColor: colors.pressed }]}>
                <Icon name="clock.arrow.circlepath" size={16} color={colors.muted} weight="medium" />
                <Text maxFontSizeMultiplier={1.5} numberOfLines={2}
                  style={[styles.shelfText, { color: colors.text }]}>{q}</Text>
                {i < history.length - 1 && (
                  <View pointerEvents="none"
                    style={[styles.shelfSep, { backgroundColor: colors.separator }]} />
                )}
              </Pressable>
            ))}
          </View>
        </>
      )}
      <Text maxFontSizeMultiplier={1.5} style={[styles.note, { color: colors.muted }]}>
        Every answer shows its source underneath — tap a card to read it in full.
        Free forever, like everything in ALQIRAA.
      </Text>
    </FadeIn>
  );
});

/**
 * The composer owns its text. Nothing above it re-renders while
 * typing; the parent only hears about a question on send.
 */
const Composer = memo(function Composer({ colors, busy, showNew, onSend, onNew }: {
  colors: ThemeColors; busy: boolean; showNew: boolean;
  onSend: (q: string) => void; onNew: () => void;
}) {
  const [input, setInput] = useState('');
  const send = useCallback(() => {
    if (!input.trim() || busy) return;
    onSend(input);
    setInput('');
  }, [input, busy, onSend]);
  return (
    <View style={[styles.composerPill, {
      backgroundColor: colors.surface, borderColor: colors.border,
      shadowColor: colors.shadow,
    }]}>
      {showNew && (
        <Pressable onPress={onNew} hitSlop={6}
          accessibilityRole="button" accessibilityLabel="New question — topics and suggestions"
          style={({ pressed }) => [styles.circleBtn,
            { backgroundColor: pressed ? colors.pressed : colors.surface2 }]}>
          <Icon name="plus" size={20} color={colors.text} weight="medium" />
        </Pressable>
      )}
      <TextInput
        value={input} onChangeText={setInput}
        placeholder="Ask ALQIRAA…"
        placeholderTextColor={colors.muted}
        multiline maxLength={300} returnKeyType="send" blurOnSubmit={false}
        onSubmitEditing={send}
        accessibilityLabel="Your question"
        style={[styles.input, { color: colors.text }]} />
      {input.trim() ? (
        <Pressable onPress={send} disabled={busy} hitSlop={6}
          accessibilityRole="button" accessibilityLabel="Send question"
          accessibilityState={{ disabled: busy }}
          style={({ pressed }) => [styles.send,
            { backgroundColor: colors.primary, opacity: busy ? 0.4 : pressed ? 0.8 : 1 }]}>
          <Icon name="arrow.up" size={20} color={colors.onPrimary} weight="bold" />
        </Pressable>
      ) : null}
    </View>
  );
});

function Ask() {
  const colors = useColors();
  const { settings } = useSettings();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [topic, setTopic] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  // Raw stored string the in-memory history was built from.
  // undefined = never loaded; null = no stored history.
  const historyRawRef = useRef<string | null | undefined>(undefined);
  // iOS only: while the keyboard is up the composer drops its
  // tab-bar clearance and sits on the keyboard instead. Android
  // needs no such state — see the layout note below.
  const [keyboardUp, setKeyboardUp] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener(IS_ANDROID ? 'keyboardDidShow' : 'keyboardWillShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener(IS_ANDROID ? 'keyboardDidHide' : 'keyboardWillHide', () => setKeyboardUp(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  // Reload on every focus, not just mount: Clear All Data (More
  // tab) deletes the stored history, and a stale in-memory copy
  // would resurrect it on the next question's write. But only
  // setHistory when the stored string actually changed: an
  // unconditional new array identity on every focus busts the
  // memoised AskHome and re-renders the topic rail + shelf rows
  // mid tab-switch, even though nothing changed.
  useFocusEffect(useCallback(() => {
    let alive = true;
    AsyncStorage.getItem(HISTORY_KEY).then(raw => {
      if (!alive || raw === historyRawRef.current) return;
      historyRawRef.current = raw;
      if (!raw) { setHistory([]); return; }
      try {
        const saved = JSON.parse(raw);
        setHistory(Array.isArray(saved)
          ? saved.filter(x => typeof x === 'string').slice(0, MAX_HISTORY)
          : []);
      } catch { setHistory([]); /* a corrupt history is simply no history */ }
    }).catch(() => {});
    return () => { alive = false; };
  }, []));

  // Leaving for good cancels any in-flight search pipeline.
  useEffect(() => () => { cancelAskAlqiraa(); }, []);
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const busyRef = useRef(false);
  const askGenRef = useRef(0);

  const scrollToEnd = useCallback(() => {
    // Instant on Android: an animated scroll over a long chat is a
    // long UI-thread animation competing with card layout.
    requestAnimationFrame(() =>
      scrollRef.current?.scrollToEnd({ animated: !IS_ANDROID }));
  }, []);

  const ask = useCallback(async (raw: string) => {
    const question = raw.trim();
    if (!question || busyRef.current) return;
    busyRef.current = true;
    const gen = ++askGenRef.current;
    setBusy(true);
    setHistory(h => {
      const next = [question, ...h.filter(x => x.toLowerCase() !== question.toLowerCase())]
        .slice(0, MAX_HISTORY);
      const raw = JSON.stringify(next);
      historyRawRef.current = raw;
      AsyncStorage.setItem(HISTORY_KEY, raw).catch(() => {});
      return next;
    });
    setTurns(t => [...t, { id: gen, question }].slice(-MAX_TURNS));
    scrollToEnd();
    try {
      const answer = await askAlqiraa(question, settings.translation, settings.tafsir);
      if (gen === askGenRef.current)
        // Map by turn id, not index: the cap above shifts indices.
        setTurns(t => t.map(turn => (turn.id === gen ? { ...turn, answer } : turn)));
    } catch {
      if (gen === askGenRef.current)
        setTurns(t => t.map(turn => (turn.id === gen ? { ...turn, failed: true } : turn)));
    } finally {
      if (gen === askGenRef.current) { busyRef.current = false; setBusy(false); }
      scrollToEnd();
    }
  }, [settings.translation, settings.tafsir, scrollToEnd]);

  const onAsk = useCallback((q: string) => { void ask(q); }, [ask]);
  const onOpen = useCallback((route: string) => router.push(route as never), [router]);
  const onNew = useCallback(() => {
    cancelAskAlqiraa();
    askGenRef.current++; busyRef.current = false; setBusy(false); setTurns([]); setTopic(null);
  }, []);
  const onClearHistory = useCallback(() => {
    historyRawRef.current = null;
    setHistory([]);
    AsyncStorage.removeItem(HISTORY_KEY).catch(() => {});
  }, []);

  const body = (
    <>
      <ScrollView ref={scrollRef} style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: turns.length === 0 ? insets.top + 12 : insets.top + space.md, paddingBottom: 148 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={IS_ANDROID ? 'on-drag' : 'interactive'}>
        {turns.length === 0 && (
          <AskHome colors={colors} topic={topic} history={history}
            onTopic={setTopic} onAsk={onAsk} onClearHistory={onClearHistory} />
        )}

        {turns.length > 0 && (
          <View style={styles.chatHead}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.4}
              style={[styles.chatTitle, { color: colors.text }]}>Ask ALQIRAA</Text>
            <Chip label="New question" onPress={onNew} />
          </View>
        )}
        {turns.map((turn, i) => (
          <TurnView key={turn.id} turn={turn} colors={colors}
            showFollowUps={i === turns.length - 1 && !busy}
            onOpen={onOpen} onFollowUp={onAsk} />
        ))}
      </ScrollView>

      {/*
        Composer placement, no gap on either platform:
        - Android (v46.1): custom floating iPhone-style tab pill is
          IN FLOW below the scene (absolute pill = untappable on
          Android), so closed pad = space.sm flush above the pill;
          keyboard hides the pill and
          adjustResize makes window bottom the keyboard top, so
          space.md sits it right above the keyboard.
          The old insets.bottom + 72 pad double-counted the tab bar
          (the big gap), and KeyboardAvoidingView 'height'
          double-counted the keyboard (the lag + float).
        - iOS: insets.bottom inside a NativeTabs scene ALREADY
          includes the tab bar (home indicator + bar height, ~80pt
          on a floating-pill phone), so insets.bottom + space.sm
          rests the pill 8pt above the bar. The old
          insets.bottom + 72 double-counted the bar — that was the
          big gap in Zakaria's screenshot, same root cause as the
          Android gap. While the keyboard is up,
          KeyboardAvoidingView 'padding' lifts the pill and a plain
          space.md pad sits it right on the keyboard.
        scripts/check-composer.mjs guards both formulas — this gap
        has regressed twice, do not re-add a tab-bar-sized constant.
      */}
      <View style={{
        paddingHorizontal: space.gutter, paddingTop: space.md,
        paddingBottom: IS_ANDROID
          ? keyboardUp ? space.md : space.sm
          : keyboardUp ? space.md : insets.bottom + space.sm,
        backgroundColor: colors.bg,
      }}>
        <Composer colors={colors} busy={busy} showNew={turns.length > 0}
          onSend={onAsk} onNew={onNew} />
      </View>
    </>
  );

  if (IS_ANDROID) {
    return <View style={{ flex: 1, backgroundColor: colors.bg }}>{body}</View>;
  }
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }}
      behavior="padding" keyboardVerticalOffset={0}>
      {body}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  // Topic rail + full-width question shelf (leader chat pattern):
  // one topic at a time, questions as roomy tappable rows — no
  // chip soup, nothing decorative.
  topicRail: { marginTop: space.lg, maxHeight: 64 },
  topicRailContent: {
    paddingHorizontal: space.gutter, gap: space.md, paddingVertical: space.sm,
  },
  topicChip: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg, minHeight: 48,
  },
  topicChipText: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  shelfTitle: {
    fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: 0.6,
    textTransform: 'uppercase', paddingHorizontal: space.gutter,
    marginTop: space.xxl, marginBottom: space.md,
  },
  shelf: {
    marginHorizontal: space.gutter, borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden',
  },
  shelfRecent: { marginTop: 0 },
  shelfRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.xl, paddingVertical: space.lg, minHeight: 60,
  },
  shelfText: { flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '500', letterSpacing: -0.1 },
  shelfSep: {
    position: 'absolute', left: space.xl, right: 0, bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  note: {
    fontSize: 13, lineHeight: 19, textAlign: 'center',
    paddingHorizontal: space.xxxl, marginTop: space.xxxl,
  },
  chatHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: space.gutter,
  },
  chatTitle: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  userBubble: {
    alignSelf: 'flex-end', maxWidth: '85%', marginHorizontal: space.gutter,
    borderRadius: 22, borderBottomRightRadius: 8,
    paddingHorizontal: space.xl, paddingVertical: space.md,
  },
  userText: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  searching: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.gutter, marginTop: space.xl,
  },
  searchingText: { fontSize: 15, lineHeight: 21 },
  intro: { fontSize: 16, lineHeight: 24, paddingHorizontal: space.gutter, marginTop: space.xl },
  sourceWrap: { marginHorizontal: space.gutter, marginTop: space.lg },
  sourceCard: { padding: space.xl, borderRadius: radius.xl },
  sourceHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  kindBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5,
  },
  kindText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  citation: { flex: 1, fontSize: 13, fontWeight: '600' },
  arabic: { textAlign: 'right', marginTop: space.lg },
  translit: { fontSize: 14, lineHeight: 20, fontStyle: 'italic', marginTop: space.md },
  sourceText: { fontSize: 16, lineHeight: 25, marginTop: space.md },
  sourceFoot: {
    flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: space.lg,
  },
  sourceTitle: { flex: 1, fontSize: 13, lineHeight: 18 },
  sourceOpen: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  partial: { fontSize: 13, lineHeight: 19, paddingHorizontal: space.gutter, marginTop: space.lg },
  followTitle: { marginTop: space.xxl, marginBottom: space.md },
  followUps: {
    flexDirection: 'row', flexWrap: 'wrap', gap: space.md,
    paddingHorizontal: space.gutter,
  },
  composerPill: {
    flexDirection: 'row', alignItems: 'flex-end', gap: space.sm,
    borderRadius: 28, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.sm, paddingVertical: space.sm, minHeight: 60,
    shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 4 },
    // Android elevation is a shadow render pass on every frame the
    // pill moves with the keyboard; 2 reads the same at this size.
    elevation: IS_ANDROID ? 2 : 4,
  },
  input: {
    flex: 1, minHeight: 44, maxHeight: 120,
    paddingHorizontal: space.sm, paddingVertical: 11,
    fontSize: 16, lineHeight: 22,
  },
  circleBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  send: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
  },
});

// v52: real Android freeze for blurred tabs (see src/FreezeTab.tsx).
export default androidFrozen(Ask);
