import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '../../src/storage';
import { askAlqiraa, ASK_TOPICS, SUGGESTED_QUESTIONS, AskAnswer, AskSource } from '../../src/ask';
import { useStore } from '../../src/store';
import { arabicText, Card, Chip, FadeIn, Header, Icon, PressScale, SectionHeader } from '../../src/ui';
import { radius, space } from '../../src/theme';

type Turn = { question: string; answer?: AskAnswer; failed?: boolean };

const HISTORY_KEY = 'alqiraa:askHistory:v1';
const MAX_HISTORY = 12;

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

  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardUp(false));
    const showA = Keyboard.addListener('keyboardDidShow', () => setKeyboardUp(true));
    const hideA = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false));
    return () => { show.remove(); hide.remove(); showA.remove(); hideA.remove(); };
  }, []);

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

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={0}>
      <ScrollView ref={scrollRef} style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: turns.length === 0 ? insets.top + 12 : insets.top + space.md, paddingBottom: space.xxxl }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}>
        {turns.length === 0 && (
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
                    onPress={() => setTopic(active ? null : topicItem.id)}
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
                  <Pressable key={q} onPress={() => ask(q)} accessibilityRole="button"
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
                <SectionHeader title="Recent questions" action="Clear"
                  onAction={() => {
                    setHistory([]);
                    AsyncStorage.removeItem(HISTORY_KEY).catch(() => {});
                  }} />
                <View style={[styles.shelf, styles.shelfRecent,
                  { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  {history.map((q, i) => (
                    <Pressable key={q} onPress={() => ask(q)} accessibilityRole="button"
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
        )}

        {turns.length > 0 && (
          <View style={styles.chatHead}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.4}
              style={[styles.chatTitle, { color: colors.text }]}>Ask ALQIRAA</Text>
            <Chip label="New question" onPress={() => { setTurns([]); setTopic(null); }} />
          </View>
        )}
        {turns.map((turn, i) => (
          <View key={i} style={{ marginTop: space.xxl }}>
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
                {i === turns.length - 1 && !busy && turn.answer.followUps.length > 0 && (
                  <>
                    <Text maxFontSizeMultiplier={1.4} style={[styles.shelfTitle, styles.followTitle, { color: colors.muted }]}>
                      Keep exploring
                    </Text>
                    <View style={styles.followUps}>
                      {turn.answer.followUps.map(q => (
                        <Chip key={q} label={q} onPress={() => ask(q)} />
                      ))}
                    </View>
                  </>
                )}
              </FadeIn>
            )}
          </View>
        ))}
      </ScrollView>

      <View style={{ paddingHorizontal: space.gutter, paddingTop: space.md, paddingBottom: keyboardUp ? space.md : insets.bottom + 72, backgroundColor: colors.bg }}>
        <View style={[styles.composerPill, {
          backgroundColor: colors.surface, borderColor: colors.border,
          shadowColor: colors.shadow,
        }]}>
          {turns.length > 0 && (
            <Pressable onPress={() => { setTurns([]); setTopic(null); }} hitSlop={6}
              accessibilityRole="button" accessibilityLabel="New question — topics and suggestions"
              style={({ pressed }) => [styles.circleBtn,
                { backgroundColor: colors.surface2, opacity: pressed ? 0.6 : 1 }]}>
              <Icon name="plus" size={20} color={colors.text} weight="medium" />
            </Pressable>
          )}
          <TextInput
            value={input} onChangeText={setInput}
            placeholder="Ask ALQIRAA…"
            placeholderTextColor={colors.muted}
            multiline maxLength={300} returnKeyType="send" blurOnSubmit={false}
            onSubmitEditing={() => ask(input)}
            accessibilityLabel="Your question"
            style={[styles.input, { color: colors.text }]} />
          {input.trim() ? (
            <Pressable onPress={() => ask(input)} disabled={busy} hitSlop={6}
              accessibilityRole="button" accessibilityLabel="Send question"
              accessibilityState={{ disabled: busy }}
              style={({pressed})=>[styles.send,{backgroundColor:colors.primary,opacity:busy?0.4:pressed?0.8:1}]}>
              <Icon name="arrow.up" size={20} color={colors.onPrimary} weight="bold" />
            </Pressable>
          ) : null}
        </View>
      </View>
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
    elevation: 4,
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
