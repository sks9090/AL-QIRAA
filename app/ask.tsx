import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { askAlqiraa, SUGGESTED_QUESTIONS, AskAnswer, AskSource } from '../src/ask';
import { useStore } from '../src/store';
import { arabicText, Card, Chip, FadeIn, Icon, PressScale } from '../src/ui';
import { radius, space } from '../src/theme';

type Turn = { question: string; answer?: AskAnswer; failed?: boolean };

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
  const scrollRef = useRef<any>(null);
  const busyRef = useRef(false);

  const ask = useCallback(async (raw: string) => {
    const question = raw.trim();
    if (!question || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setInput('');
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
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
      <ScrollView ref={scrollRef} style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: space.md, paddingBottom: space.xl }}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}>
        {turns.length === 0 && (
          <FadeIn>
            <View style={styles.welcome}>
              <View style={[styles.welcomeIcon, { backgroundColor: colors.primarySoft }]}>
                <Icon name="text.bubble.fill" size={26} color={colors.primary} weight="semibold" />
              </View>
              <Text accessibilityRole="header" maxFontSizeMultiplier={1.4}
                style={[styles.welcomeTitle, { color: colors.text }]}>Ask ALQIRAA</Text>
              <Text maxFontSizeMultiplier={1.6} style={[styles.welcomeBody, { color: colors.muted }]}>
                Ask about a topic, a dua for an occasion, or a verse.
                Every answer comes from the Quran, hadith, tafsir or duas
                in this app, with its source shown underneath — never a guess,
                never a fatwa. Free forever.
              </Text>
            </View>
            <View style={styles.suggestions}>
              {SUGGESTED_QUESTIONS.map(q => (
                <Chip key={q} label={q} onPress={() => ask(q)} />
              ))}
            </View>
          </FadeIn>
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

      <View style={[styles.composer, {
        backgroundColor: colors.bg, borderTopColor: colors.separator,
        paddingBottom: Math.max(insets.bottom, space.md),
      }]}>
        <TextInput
          value={input} onChangeText={setInput}
          placeholder="Ask about a verse, topic or dua…"
          placeholderTextColor={colors.muted}
          multiline maxLength={300} returnKeyType="send" blurOnSubmit={false}
          onSubmitEditing={() => ask(input)}
          accessibilityLabel="Your question"
          style={[styles.input, {
            backgroundColor: colors.surface, borderColor: colors.border, color: colors.text,
          }]} />
        <Pressable onPress={() => ask(input)} disabled={busy || !input.trim()}
          accessibilityRole="button" accessibilityLabel="Ask"
          accessibilityState={{ disabled: busy || !input.trim() }}
          hitSlop={6}
          style={({ pressed }) => [styles.send, {
            backgroundColor: colors.primary,
            opacity: busy || !input.trim() ? 0.4 : pressed ? 0.8 : 1,
          }]}>
          <Icon name="arrow.up.circle.fill" size={24} color={colors.onPrimary} weight="semibold" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  welcome: { alignItems: 'center', paddingHorizontal: space.xxl, paddingTop: space.xl },
  welcomeIcon: {
    width: 60, height: 60, borderRadius: 30,
    alignItems: 'center', justifyContent: 'center', marginBottom: space.lg,
  },
  welcomeTitle: { fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.4, textAlign: 'center' },
  welcomeBody: { fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: space.sm },
  suggestions: {
    flexDirection: 'row', flexWrap: 'wrap', gap: space.sm,
    paddingHorizontal: space.gutter, marginTop: space.xxl, justifyContent: 'center',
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
  composer: {
    flexDirection: 'row', alignItems: 'flex-end', gap: space.sm,
    paddingHorizontal: space.gutter, paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1, minHeight: 48, maxHeight: 120, borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg, paddingVertical: 12,
    fontSize: 16, lineHeight: 22,
  },
  send: {
    width: 48, height: 48, borderRadius: 24,
    alignItems: 'center', justifyContent: 'center',
  },
});
