#!/usr/bin/env node
/** Kids rebuild guard (Zakaria, 2026-12-26: "it's really just
 *  alphabets"). Unit-tests src/kids.ts pure logic: v1 migration,
 *  multi-profile sanitise bounds, stars/badges maths, daily
 *  mission + streak, seeded games/quiz (answers always present,
 *  choices distinct), content integrity (28 letters, steps,
 *  stories, words). Source assertions pin child-safety wiring:
 *  no external links out of Kids, speech honesty fallback,
 *  parent gate, tracing canvas. */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LETTERS, KID_SURAHS, KID_DUAS, STORIES, WORD_CATEGORIES,
  WUDU_STEPS, PRAYER_STEPS, MISSIONS, BADGES, MAX_STARS,
  emptyKidsState, emptyProgress, sanitiseKidsState, sanitiseProgress,
  kidStars, missionForDay, missionStreak, findLetterRound,
  memoryDeck, quizQuestions, wordsQuiz,
  LETTER_SPEAK, SPEECH_RATES, chunkSentences, isClearVoice,
  pickVoice, spokenWord, voiceScore, voicesForLanguage,
} from '../src/kids.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const ok = (cond, m) => { if (!cond) errors.push(m); };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b),
  `${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

/* --- content integrity --- */
eq(LETTERS.length, 28, '28 Arabic letters');
eq(new Set(LETTERS.map(l => l.letter)).size, 28, 'letters distinct');
ok(LETTERS.every(l => l.name && l.sound && l.word && l.meaning), 'letters complete');
ok(KID_SURAHS.length >= 10 && KID_DUAS.length >= 6, 'surahs + duas present');
eq(STORIES.length, 7, '7 prophet stories');
ok(STORIES.every(s => s.body.length > 200 && s.title && s.icon), 'stories substantial');
ok(WUDU_STEPS.length >= 7 && PRAYER_STEPS.length >= 7, 'wudu/prayer steps present');
eq(WORD_CATEGORIES.map(c => c.id), ['numbers', 'colours', 'animals', 'family'],
  'word categories');
ok(WORD_CATEGORIES.every(c => c.words.length >= 8), 'word sets full');
ok(MISSIONS.length >= 7, 'mission pool');

/* --- v1 migration is lossless --- */
const v1 = sanitiseKidsState({
  lettersSeen: ['ا', 'ب'], surahsDone: [112], duasDone: ['before-eating'],
});
eq(v1.profiles.length, 1, 'v1 migrates to one profile');
eq(v1.profiles[0].progress.lettersSeen, ['ا', 'ب'], 'v1 letters kept');
eq(v1.profiles[0].progress.surahsDone, [112], 'v1 surahs kept');
eq(kidStars(v1.profiles[0].progress), 2 + 5 + 3, 'v1 stars preserved');

/* --- sanitise bounds hostile input --- */
const hostile = sanitiseKidsState({
  profiles: [
    { id: 'a', name: 'x'.repeat(100), progress: {
      lettersSeen: Array(99).fill('ا'), surahsDone: [0, 115, 112, 'x'],
      gameLevels: { find: 999, 'bad key!': 5 },
      missionLog: { '2026-12-26': 'deed', 'not-a-date': 'x' },
      repeatDone: ['112:1', 'junk'],
    } },
    { id: 'a', name: 'dupe', progress: {} },
    'garbage', null,
    { id: 'b', name: 'Two', progress: {} },
    { id: 'c', name: 'Three', progress: {} },
    { id: 'd', name: 'Four', progress: {} },
    { id: 'e', name: 'Five', progress: {} },
  ],
  activeId: 'missing', soundOn: 'yes', missionOn: false,
});
ok(hostile.profiles.length <= 4, 'profiles capped at 4');
eq(hostile.profiles[0].name.length, 24, 'name capped');
eq(hostile.profiles[0].progress.surahsDone, [112], 'surahs bounded');
eq(hostile.profiles[0].progress.gameLevels.find, 10, 'game level capped');
ok(!('bad key!' in hostile.profiles[0].progress.gameLevels), 'bad game key dropped');
eq(Object.keys(hostile.profiles[0].progress.missionLog), ['2026-12-26'],
  'mission log dates validated');
eq(hostile.profiles[0].progress.repeatDone, ['112:1'], 'repeat keys validated');
eq(hostile.activeId, hostile.profiles[0].id, 'activeId falls back');
eq(hostile.missionOn, false, 'mission toggle kept');
eq(sanitiseKidsState(null).profiles.length, 1, 'null state safe');
eq(sanitiseProgress('x'), emptyProgress(), 'garbage progress safe');

/* --- stars & badges --- */
const full = emptyProgress();
full.lettersSeen = LETTERS.map(l => l.letter);
full.traced = LETTERS.map(l => l.letter);
full.surahsDone = KID_SURAHS.map(s => s.n);
full.duasDone = KID_DUAS.map(d => d.id);
full.storiesDone = STORIES.map(s => s.id);
full.wordsSeen = WORD_CATEGORIES.flatMap(c => c.words.map(w => w.id));
full.wuduDone = true; full.prayerDone = true;
full.gameLevels = { find: 10, memory: 10, listen: 10, quiz: 10, 'words-quiz': 10 };
eq(kidStars(full), MAX_STARS, 'full progress = MAX_STARS');
ok(BADGES[BADGES.length - 1].stars <= MAX_STARS, 'top badge reachable');
ok(BADGES.every((b, i) => i === 0 || b.stars > BADGES[i - 1].stars),
  'badges increasing');

/* --- mission + streak --- */
eq(missionForDay('2026-12-26'), missionForDay('2026-12-26'), 'mission deterministic');
const mp = emptyProgress();
mp.missionLog = { '2026-12-24': 'deed', '2026-12-25': 'letter', '2026-12-26': 'dua' };
eq(missionStreak(mp, '2026-12-26'), 3, 'streak counts consecutive days');
eq(missionStreak(mp, '2026-12-27'), 3, 'streak survives unfinished today');
eq(missionStreak(mp, '2026-12-29'), 0, 'streak breaks after a missed day');

/* --- games & quiz are always winnable --- */
for (const seed of [1, 42, 99991]) {
  for (const level of [1, 2, 3, 10]) {
    const r = findLetterRound(seed, level);
    ok(r.choices.includes(r.target), `find round target in choices s${seed} l${level}`);
    eq(new Set(r.choices.map(c => c.letter)).size, r.choices.length,
      'find choices distinct');
    const deck = memoryDeck(seed, level);
    eq(deck.length % 2, 0, 'memory deck even');
    const counts = {};
    deck.forEach(c => { counts[c.pairId] = (counts[c.pairId] ?? 0) + 1; });
    ok(Object.values(counts).every(v => v === 2), 'memory pairs complete');
  }
  for (const q of [...quizQuestions(seed), ...wordsQuiz(seed, 'animals')]) {
    ok(q.choices.includes(q.answer), 'quiz answer among choices');
    eq(new Set(q.choices).size, q.choices.length, 'quiz choices distinct');
    ok(q.prompt && q.arabic, 'quiz prompt + arabic present');
  }
}

/* --- source wiring: safety + honesty --- */
const screen = readFileSync(join(root, 'app/kids.tsx'), 'utf8');
ok(!/Linking\.openURL|WebBrowser|openBrowserAsync/.test(screen),
  'no external links out of Kids');
ok(screen.includes('getAvailableVoicesAsync'), 'speech voice checked');
ok(screen.includes('no Arabic voice'), 'honest speech fallback copy');
ok(screen.includes('PanResponder'), 'tracing canvas wired');
ok(screen.includes('Parent corner'), 'parent corner present');
ok(screen.includes('claimAudio'), 'repeat audio uses single-player claim');
ok(screen.includes('Share.share'), 'certificate share wired');
ok(!/console\.log/.test(screen), 'no console.log in Kids');

/* --- one back button only (Zakaria, 2026-12-26 screenshot):
 * the header back is the sole back control; Kids sub-modes must
 * not render an internal circular back button duplicating it
 * (it overlapped the mode title, clipping "Wudu & prayer"). */
ok(!screen.includes('Back to Kids home'), 'no internal Kids back button');
ok(!screen.includes('backBtn') && !screen.includes('BackBar'),
  'no internal back-bar component/styles in Kids');
ok(!/chevron\.left/.test(screen), 'no chevron back icon inside Kids');
const layout = readFileSync(join(root, 'app/_layout.tsx'), 'utf8');
ok(/<Stack\.Screen name="kids" options=\{\{ title:/.test(layout)
  && !/<Stack\.Screen name="kids"[^>]*headerShown: false/.test(layout),
  'Kids keeps the header (its back button is the one back control)');
/* Mode title row must be overlap-safe: title flexes/shrinks with
 * minWidth 0 and wraps, stars pill never shrinks into it. */
ok(/modeTitle: \{[^}]*flex: 1, flexShrink: 1, minWidth: 0/.test(screen),
  'mode title flexes with minWidth 0 (no overlap/clipping)');
ok((screen.match(/<ModeBar title=/g) ?? []).length >= 10,
  'every Kids sub-mode uses the title-only ModeBar');
/* Star count in the header only (Zakaria, 2026-12-26): native
 * SF Symbol on iOS, original-glyph custom pill on Android,
 * live from kidStars(data); no in-page duplicate pill. */
ok(screen.includes('headerRight'), 'Kids star count is in the header');
ok(screen.includes('<SymbolView name="star.fill"'),
  'iOS header star is the native SF Symbol');
ok(/Platform\.OS === 'ios' \? \(\s*<SymbolView/.test(screen)
  && screen.includes('<Icon name="star.fill"'),
  'Android header star uses the original glyph, not SF Symbols');
ok(!/s\.starPill/.test(screen), 'no in-page star pill duplicate');
ok(screen.includes('const stars = kidStars(data)'),
  'header star count is live per active profile');

/* --- clear Kids voice (Zakaria, 2026-12-26: "the voice is so
 * AI and not clear at all"): clearest device voice wins,
 * never a wrong-language voice, natural pitch, slow rates,
 * letter/word as separate utterances, stories chunked,
 * numbers spoken as words, parent picker wired. */
const fakeVoices = [
  { identifier: 'com.apple.voice.compact.ar-SA.Maged', name: 'Maged', language: 'ar-SA', quality: 'Default' },
  { identifier: 'com.apple.voice.enhanced.ar-SA.Maged', name: 'Maged (Enhanced)', language: 'ar-SA', quality: 'Enhanced' },
  { identifier: 'com.apple.voice.premium.en-US.Ava', name: 'Ava (Premium)', language: 'en-US', quality: 'Enhanced' },
  { identifier: 'ar-xa-x-ard-local', name: 'Arabic', language: 'ar', quality: 'Default' },
  { identifier: 'ar-xa-x-arc-network', name: 'Arabic', language: 'ar', quality: 'Default' },
  { identifier: 'com.apple.voice.eloquence.ar-SA.Reed', name: 'Reed', language: 'ar-SA', quality: 'Default' },
];
eq(pickVoice(fakeVoices, 'ar-SA')?.identifier,
  'com.apple.voice.enhanced.ar-SA.Maged', 'enhanced Arabic voice beats compact default');
eq(pickVoice(fakeVoices, 'ar-SA', 'ar-xa-x-ard-local')?.identifier,
  'ar-xa-x-ard-local', 'parent-chosen voice wins while it exists');
eq(pickVoice(fakeVoices, 'ar-SA', 'gone-voice')?.identifier,
  'com.apple.voice.enhanced.ar-SA.Maged', 'missing chosen voice falls back to clearest');
eq(pickVoice(fakeVoices, 'so-SO'), null, 'no voice for language = honest null');
ok(voicesForLanguage(fakeVoices, 'ar-SA').every(v => v.language.startsWith('ar')),
  'never a wrong-language voice');
ok(voiceScore(fakeVoices[4], 'ar-SA') > voiceScore(fakeVoices[3], 'ar-SA'),
  'network voice beats local compact');
ok(isClearVoice(fakeVoices[1]) && !isClearVoice(fakeVoices[0]),
  'clear-voice detection for parent note');
ok(SPEECH_RATES.slow.letter < SPEECH_RATES.normal.letter
  && SPEECH_RATES.slow.letter <= 0.6 && SPEECH_RATES.slow.story <= 0.85,
  'child-clear slow rates bounded');
eq(Object.keys(LETTER_SPEAK).length, 28, 'all 28 letter names vocalised');
ok(LETTERS.every(l => LETTER_SPEAK[l.letter]), 'every letter has a spoken name');
const numberWords = WORD_CATEGORIES[0].words.map(spokenWord);
ok(numberWords.every(w => !/^[٠-٩0-9]+$/.test(w)),
  'numbers spoken as words, never bare digits');
eq(numberWords[0], 'وَاحِد', 'one spoken vocalised');
const chunks = chunkSentences('One sentence here. Another one follows! And a third? Yes.');
eq(chunks.length, 4, 'story split into sentences');
ok(chunkSentences('word '.repeat(80)).every(c => c.length <= 165),
  'long story text clause-chunked');
eq(chunkSentences('  '), [], 'empty story = no utterances');
const hostileVoice = sanitiseKidsState({
  profiles: [{ id: 'a', name: '', progress: {} }], activeId: 'a',
  voiceId: 'bad voice!', storyVoiceId: 'x'.repeat(300), speechSpeed: 'fast',
});
eq(hostileVoice.voiceId, null, 'hostile voice id dropped');
eq(hostileVoice.storyVoiceId, null, 'oversized story voice id dropped');
eq(hostileVoice.speechSpeed, 'slow', 'speed bounded to slow/normal');
ok(screen.includes('pickVoice(') && screen.includes('voice: voice.identifier'),
  'speech actually uses the picked voice');
ok(screen.includes('pitch: 1.0'), 'natural pitch, no chipmunk');
ok(!/pitch: 1\.05|rate: 0\.72|rate: 0\.85/.test(screen),
  'old unclear pitch/rates gone');
ok(screen.includes('chunkSentences(translate(lang, englishBody))'),
  'stories spoken sentence by sentence');
ok(screen.includes("speakArabicParts(word ? [name, word] : [name], 'letter')"),
  'letter name and word are separate utterances');
ok(screen.includes('spokenWord(w)'), 'words world speaks spoken forms');
ok(screen.includes('Kids voice') && screen.includes('Slow and clear')
  && screen.includes('Clearer voice'),
  'parent voice picker + speed wired');
ok(!/speakArabic\([^)]*dua/i.test(screen) && !screen.includes('speakStory(story.body) === false'),
  'no TTS for duas/Quran stays');


if (errors.length) {
  console.error(`check-kids FAIL (${errors.length}):`);
  errors.forEach(e => console.error(' -', e));
  process.exit(1);
}
console.log('check-kids OK: content, migration, stars, mission, games, quiz, safety wiring');
