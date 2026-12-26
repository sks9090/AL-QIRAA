/**
 * Kids content + pure logic (v58). Everything here is data or a
 * pure function so scripts/check-kids.mjs can unit-test it:
 * stars, daily mission + streak, game/quiz generation (seeded,
 * gentle), words world, wudu/prayer steps, prophet stories, and
 * sanitised multi-profile persistence with lossless migration
 * from the v1 single-child shape.
 *
 * Child safety: no links, no chat, no accounts, no data leaves
 * the device. Stories are original retellings in our own words —
 * never presented as scripture, no invented dialogue quoted as
 * revelation.
 */

export type KidsProgress = {
  lettersSeen: string[];
  traced: string[];
  surahsDone: number[];
  duasDone: string[];
  storiesDone: string[];
  wordsSeen: string[];
  wuduDone: boolean;
  prayerDone: boolean;
  /** Highest completed level per game (1-based), capped. */
  gameLevels: Record<string, number>;
  /** Day key (YYYY-MM-DD) -> mission id completed that day. */
  missionLog: Record<string, string>;
  /** "surah:ayah" repeated with repeat-after-me. */
  repeatDone: string[];
};
export type KidsProfile = { id: string; name: string; progress: KidsProgress };
export type KidsState = {
  profiles: KidsProfile[];
  activeId: string;
  soundOn: boolean;
  missionOn: boolean;
  /** Parent-chosen Arabic voice identifier (null = clearest auto). */
  voiceId: string | null;
  /** Parent-chosen story voice identifier (null = clearest auto). */
  storyVoiceId: string | null;
  /** Parent-chosen speaking speed; 'slow' is the clearest default. */
  speechSpeed: 'slow' | 'normal';
};

export const emptyProgress = (): KidsProgress => ({
  lettersSeen: [], traced: [], surahsDone: [], duasDone: [],
  storiesDone: [], wordsSeen: [], wuduDone: false, prayerDone: false,
  gameLevels: {}, missionLog: {}, repeatDone: [],
});
export const emptyKidsState = (): KidsState => ({
  profiles: [{ id: 'child-1', name: '', progress: emptyProgress() }],
  activeId: 'child-1', soundOn: true, missionOn: true,
  voiceId: null, storyVoiceId: null, speechSpeed: 'slow',
});
export const MAX_PROFILES = 4;
export const MAX_GAME_LEVEL = 10;

const strList = (v: unknown, cap: number): string[] => Array.isArray(v)
  ? [...new Set(v.filter((x): x is string =>
      typeof x === 'string' && x.length > 0 && x.length <= 64))].slice(0, cap)
  : [];
const voiceIdOf = (v: unknown): string | null =>
  typeof v === 'string' && /^[\w.\-:]{1,160}$/.test(v) ? v : null;
const dayKeyRe = /^\d{4}-\d{2}-\d{2}$/;

export function sanitiseProgress(raw: unknown): KidsProgress {
  const base = emptyProgress();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const r = raw as Record<string, unknown>;
  base.lettersSeen = strList(r.lettersSeen, 28);
  base.traced = strList(r.traced, 28);
  base.surahsDone = Array.isArray(r.surahsDone)
    ? [...new Set(r.surahsDone.filter((x): x is number =>
        typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 114))].slice(0, 114)
    : [];
  base.duasDone = strList(r.duasDone, 32);
  base.storiesDone = strList(r.storiesDone, 32);
  base.wordsSeen = strList(r.wordsSeen, 128);
  base.repeatDone = strList(r.repeatDone, 256)
    .filter(k => /^\d{1,3}:\d{1,3}$/.test(k));
  base.wuduDone = r.wuduDone === true;
  base.prayerDone = r.prayerDone === true;
  if (r.gameLevels && typeof r.gameLevels === 'object' && !Array.isArray(r.gameLevels)) {
    for (const [k, v] of Object.entries(r.gameLevels as Record<string, unknown>)) {
      if (/^[a-z-]{1,24}$/.test(k) && typeof v === 'number' && Number.isFinite(v)) {
        base.gameLevels[k] = Math.max(0, Math.min(MAX_GAME_LEVEL, Math.floor(v)));
      }
    }
  }
  if (r.missionLog && typeof r.missionLog === 'object' && !Array.isArray(r.missionLog)) {
    const entries = Object.entries(r.missionLog as Record<string, unknown>)
      .filter(([k, v]) => dayKeyRe.test(k) && typeof v === 'string' && v.length <= 32)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-366);
    for (const [k, v] of entries) base.missionLog[k] = v as string;
  }
  return base;
}

/** Accepts the v1 shape ({lettersSeen,surahsDone,duasDone}) and
 *  migrates it losslessly into the first profile. */
export function sanitiseKidsState(raw: unknown): KidsState {
  const base = emptyKidsState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.profiles)) {
    // v1 migration.
    base.profiles[0].progress = sanitiseProgress(r);
    return base;
  }
  const profiles: KidsProfile[] = [];
  for (const p of r.profiles) {
    if (profiles.length >= MAX_PROFILES) break;
    if (!p || typeof p !== 'object') continue;
    const pr = p as Record<string, unknown>;
    const id = typeof pr.id === 'string' && /^[a-z0-9-]{1,32}$/.test(pr.id)
      ? pr.id : `child-${profiles.length + 1}`;
    if (profiles.some(x => x.id === id)) continue;
    profiles.push({
      id,
      name: typeof pr.name === 'string'
        ? pr.name.replace(/[‪-‮⁦-⁩]/g, '').slice(0, 24) : '',
      progress: sanitiseProgress(pr.progress),
    });
  }
  if (!profiles.length) return base;
  return {
    profiles,
    activeId: profiles.some(p => p.id === r.activeId)
      ? r.activeId as string : profiles[0].id,
    soundOn: r.soundOn !== false,
    missionOn: r.missionOn !== false,
    voiceId: voiceIdOf(r.voiceId),
    storyVoiceId: voiceIdOf(r.storyVoiceId),
    speechSpeed: r.speechSpeed === 'normal' ? 'normal' : 'slow',
  };
}

/* ---------------- content ---------------- */

export const LETTERS: {
  letter: string; name: string; sound: string;
  word: string; wordSound: string; meaning: string;
}[] = [
  { letter: 'ا', name: 'Alif', sound: 'a', word: 'أَسَد', wordSound: 'asad', meaning: 'lion' },
  { letter: 'ب', name: 'Baa', sound: 'b', word: 'بَاب', wordSound: 'baab', meaning: 'door' },
  { letter: 'ت', name: 'Taa', sound: 't', word: 'تُفَّاح', wordSound: 'tuffaah', meaning: 'apple' },
  { letter: 'ث', name: 'Thaa', sound: 'th', word: 'ثَعْلَب', wordSound: 'tha‘lab', meaning: 'fox' },
  { letter: 'ج', name: 'Jeem', sound: 'j', word: 'جَمَل', wordSound: 'jamal', meaning: 'camel' },
  { letter: 'ح', name: 'Haa', sound: 'h', word: 'حِصَان', wordSound: 'hisaan', meaning: 'horse' },
  { letter: 'خ', name: 'Khaa', sound: 'kh', word: 'خُبْز', wordSound: 'khubz', meaning: 'bread' },
  { letter: 'د', name: 'Daal', sound: 'd', word: 'دَار', wordSound: 'daar', meaning: 'house' },
  { letter: 'ذ', name: 'Dhaal', sound: 'dh', word: 'ذَهَب', wordSound: 'dhahab', meaning: 'gold' },
  { letter: 'ر', name: 'Raa', sound: 'r', word: 'رُمَّان', wordSound: 'rummaan', meaning: 'pomegranate' },
  { letter: 'ز', name: 'Zaay', sound: 'z', word: 'زَهْرَة', wordSound: 'zahra', meaning: 'flower' },
  { letter: 'س', name: 'Seen', sound: 's', word: 'سَمَك', wordSound: 'samak', meaning: 'fish' },
  { letter: 'ش', name: 'Sheen', sound: 'sh', word: 'شَمْس', wordSound: 'shams', meaning: 'sun' },
  { letter: 'ص', name: 'Saad', sound: 's (heavy)', word: 'صَقْر', wordSound: 'saqr', meaning: 'falcon' },
  { letter: 'ض', name: 'Daad', sound: 'd (heavy)', word: 'ضَوْء', wordSound: 'daw’', meaning: 'light' },
  { letter: 'ط', name: 'Taa (heavy)', sound: 't (heavy)', word: 'طَائِر', wordSound: 'taa’ir', meaning: 'bird' },
  { letter: 'ظ', name: 'Zaa (heavy)', sound: 'dh (heavy)', word: 'ظَبْي', wordSound: 'dhaby', meaning: 'gazelle' },
  { letter: 'ع', name: 'Ayn', sound: '‘', word: 'عَيْن', wordSound: '‘ayn', meaning: 'eye' },
  { letter: 'غ', name: 'Ghayn', sound: 'gh', word: 'غَيْمَة', wordSound: 'ghayma', meaning: 'cloud' },
  { letter: 'ف', name: 'Faa', sound: 'f', word: 'فِيل', wordSound: 'feel', meaning: 'elephant' },
  { letter: 'ق', name: 'Qaaf', sound: 'q', word: 'قَمَر', wordSound: 'qamar', meaning: 'moon' },
  { letter: 'ك', name: 'Kaaf', sound: 'k', word: 'كِتَاب', wordSound: 'kitaab', meaning: 'book' },
  { letter: 'ل', name: 'Laam', sound: 'l', word: 'لَيْمُون', wordSound: 'laymoon', meaning: 'lemon' },
  { letter: 'م', name: 'Meem', sound: 'm', word: 'مَسْجِد', wordSound: 'masjid', meaning: 'mosque' },
  { letter: 'ن', name: 'Noon', sound: 'n', word: 'نَجْمَة', wordSound: 'najma', meaning: 'star' },
  { letter: 'ه', name: 'Haa (soft)', sound: 'h', word: 'هِلَال', wordSound: 'hilaal', meaning: 'crescent moon' },
  { letter: 'و', name: 'Waaw', sound: 'w', word: 'وَرْدَة', wordSound: 'warda', meaning: 'rose' },
  { letter: 'ي', name: 'Yaa', sound: 'y', word: 'يَد', wordSound: 'yad', meaning: 'hand' },
];

export const KID_SURAHS: { n: number; arabic: string; name: string; meaning: string; ayahs: number }[] = [
  { n: 1, arabic: 'الفاتحة', name: 'Al-Fatiha', meaning: 'The Opening', ayahs: 7 },
  { n: 103, arabic: 'العصر', name: 'Al-Asr', meaning: 'Time', ayahs: 3 },
  { n: 105, arabic: 'الفيل', name: 'Al-Fil', meaning: 'The Elephant', ayahs: 5 },
  { n: 106, arabic: 'قريش', name: 'Quraysh', meaning: 'Quraysh', ayahs: 4 },
  { n: 108, arabic: 'الكوثر', name: 'Al-Kawthar', meaning: 'Abundance', ayahs: 3 },
  { n: 109, arabic: 'الكافرون', name: 'Al-Kafirun', meaning: 'The Disbelievers', ayahs: 6 },
  { n: 110, arabic: 'النصر', name: 'An-Nasr', meaning: 'The Help', ayahs: 3 },
  { n: 112, arabic: 'الإخلاص', name: 'Al-Ikhlas', meaning: 'Sincerity', ayahs: 4 },
  { n: 113, arabic: 'الفلق', name: 'Al-Falaq', meaning: 'The Daybreak', ayahs: 5 },
  { n: 114, arabic: 'الناس', name: 'An-Nas', meaning: 'Mankind', ayahs: 6 },
];

export const KID_DUAS: {
  id: string; title: string; arabic: string; sound: string; meaning: string;
}[] = [
  { id: 'before-eating', title: 'Before eating', arabic: 'بِسْمِ اللَّهِ', sound: 'Bismillah', meaning: 'In the name of Allah.' },
  { id: 'after-eating', title: 'After eating', arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَطْعَمَنِي هَذَا وَرَزَقَنِيهِ مِنْ غَيْرِ حَوْلٍ مِنِّي وَلَا قُوَّةٍ', sound: 'Alhamdu lillahil-ladhi at‘amani hadha wa razaqanihi min ghayri hawlin minni wa la quwwah', meaning: 'All praise is for Allah, who fed me this and gave it to me, with no power from myself.' },
  { id: 'before-sleep', title: 'Before sleeping', arabic: 'بِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا', sound: 'Bismika Allahumma amutu wa ahya', meaning: 'In Your name, O Allah, I die and I live.' },
  { id: 'waking', title: 'When waking up', arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَحْيَانَا بَعْدَ مَا أَمَاتَنَا وَإِلَيْهِ النُّشُورُ', sound: 'Alhamdu lillahil-ladhi ahyana ba‘da ma amatana wa ilayhin-nushur', meaning: 'All praise is for Allah, who gave us life after He caused us to die, and to Him is the return.' },
  { id: 'leaving-home', title: 'Leaving home', arabic: 'بِسْمِ اللَّهِ تَوَكَّلْتُ عَلَى اللَّهِ وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ', sound: 'Bismillah, tawakkaltu ‘alallah, wa la hawla wa la quwwata illa billah', meaning: 'In the name of Allah, I trust in Allah; there is no power except with Allah.' },
  { id: 'for-parents', title: 'For my parents', arabic: 'رَبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا', sound: 'Rabbir-hamhuma kama rabbayani saghira', meaning: 'My Lord, have mercy on them as they raised me when I was small. (Quran 17:24)' },
];

export type KidWord = { id: string; arabic: string; sound: string; meaning: string; colour?: string };
export const WORD_CATEGORIES: { id: string; title: string; icon: string; words: KidWord[] }[] = [
  { id: 'numbers', title: 'Numbers', icon: 'character', words: [
    ['١', 'wahid', 'one'], ['٢', 'ithnaan', 'two'], ['٣', 'thalaatha', 'three'],
    ['٤', 'arba‘a', 'four'], ['٥', 'khamsa', 'five'], ['٦', 'sitta', 'six'],
    ['٧', 'sab‘a', 'seven'], ['٨', 'thamaaniya', 'eight'], ['٩', 'tis‘a', 'nine'],
    ['١٠', '‘ashara', 'ten'],
  ].map(([arabic, sound, meaning], i) => ({ id: `numbers-${i + 1}`, arabic, sound, meaning })) },
  { id: 'colours', title: 'Colours', icon: 'sparkles', words: [
    { id: 'colours-red', arabic: 'أَحْمَر', sound: 'ahmar', meaning: 'red', colour: '#DC2626' },
    { id: 'colours-blue', arabic: 'أَزْرَق', sound: 'azraq', meaning: 'blue', colour: '#2563EB' },
    { id: 'colours-green', arabic: 'أَخْضَر', sound: 'akhdar', meaning: 'green', colour: '#16A34A' },
    { id: 'colours-yellow', arabic: 'أَصْفَر', sound: 'asfar', meaning: 'yellow', colour: '#CA8A04' },
    { id: 'colours-orange', arabic: 'بُرْتُقَالِيّ', sound: 'burtuqaali', meaning: 'orange', colour: '#EA580C' },
    { id: 'colours-purple', arabic: 'بَنَفْسَجِيّ', sound: 'banafsaji', meaning: 'purple', colour: '#7C3AED' },
    { id: 'colours-pink', arabic: 'وَرْدِيّ', sound: 'wardi', meaning: 'pink', colour: '#DB2777' },
    { id: 'colours-white', arabic: 'أَبْيَض', sound: 'abyad', meaning: 'white', colour: '#F8FAFC' },
    { id: 'colours-black', arabic: 'أَسْوَد', sound: 'aswad', meaning: 'black', colour: '#111827' },
    { id: 'colours-brown', arabic: 'بُنِّيّ', sound: 'bunni', meaning: 'brown', colour: '#92400E' },
  ] },
  { id: 'animals', title: 'Animals', icon: 'leaf.fill', words: [
    ['قِطّ', 'qitt', 'cat'], ['كَلْب', 'kalb', 'dog'], ['حِصَان', 'hisaan', 'horse'],
    ['جَمَل', 'jamal', 'camel'], ['فِيل', 'feel', 'elephant'], ['أَسَد', 'asad', 'lion'],
    ['سَمَكَة', 'samaka', 'fish'], ['طَائِر', 'taa’ir', 'bird'], ['بَطَّة', 'batta', 'duck'],
    ['أَرْنَب', 'arnab', 'rabbit'],
  ].map(([arabic, sound, meaning]) => ({ id: `animals-${meaning}`, arabic, sound, meaning })) },
  { id: 'family', title: 'Family', icon: 'person.2.fill', words: [
    ['أَب', 'ab', 'father'], ['أُمّ', 'umm', 'mother'], ['أَخ', 'akh', 'brother'],
    ['أُخْت', 'ukht', 'sister'], ['جَدّ', 'jadd', 'grandfather'], ['جَدَّة', 'jadda', 'grandmother'],
    ['طِفْل', 'tifl', 'child'], ['عَائِلَة', '‘aa’ila', 'family'],
  ].map(([arabic, sound, meaning]) => ({ id: `family-${meaning}`, arabic, sound, meaning })) },
];

export type KidStep = { icon: string; title: string; body: string };
export const WUDU_STEPS: KidStep[] = [
  { icon: 'heart.fill', title: 'Say Bismillah', body: 'Begin in the name of Allah, and mean it in your heart.' },
  { icon: 'hands.sparkles.fill', title: 'Wash your hands', body: 'Wash both hands up to the wrists, three times.' },
  { icon: 'speaker.wave.2.fill', title: 'Rinse your mouth', body: 'Take water in your right hand and rinse your mouth, three times.' },
  { icon: 'speaker.wave.2.fill', title: 'Clean your nose', body: 'Sniff a little water in and blow it out gently, three times.' },
  { icon: 'sun.max.fill', title: 'Wash your face', body: 'Wash your whole face, three times.' },
  { icon: 'arrow.up.circle.fill', title: 'Wash your arms', body: 'Wash each arm up to the elbow, three times. Start with the right.' },
  { icon: 'hands.sparkles.fill', title: 'Wipe your head and ears', body: 'With wet hands, wipe your head once, then inside and behind your ears.' },
  { icon: 'checkmark.seal.fill', title: 'Wash your feet', body: 'Wash each foot up to the ankle, three times. Start with the right. You are ready to pray!' },
];
export const PRAYER_STEPS: KidStep[] = [
  { icon: 'location.north.fill', title: 'Face the Qibla', body: 'Stand facing the Kaaba in Makkah, calm and ready.' },
  { icon: 'hands.sparkles.fill', title: 'Say Allahu Akbar', body: 'Raise your hands to your ears and say: Allahu Akbar. Allah is the Greatest.' },
  { icon: 'book.pages.fill', title: 'Read Al-Fatiha', body: 'Stand with your hands folded and read Surah Al-Fatiha, then a short surah.' },
  { icon: 'arrow.down.circle.fill', title: 'Bow — Ruku', body: 'Bow with your hands on your knees and say: Subhana Rabbiyal-Azeem, three times.' },
  { icon: 'arrow.up.circle.fill', title: 'Stand up', body: 'Stand straight and say: Sami‘allahu liman hamidah. Rabbana wa lakal-hamd.' },
  { icon: 'moon.stars.fill', title: 'Prostrate — Sujud', body: 'Put your forehead on the ground and say: Subhana Rabbiyal-A‘la, three times. You are closest to Allah here.' },
  { icon: 'person.fill', title: 'Sit and rest', body: 'Sit for a moment, then prostrate once more. That is one rak‘ah!' },
  { icon: 'person.fill', title: 'Sit for Tashahhud', body: 'In the last sitting, read At-Tahiyyat slowly. For prayers with more rak‘ahs, stand and repeat the rak‘ah steps first.' },
  { icon: 'checkmark.seal.fill', title: 'Finish with Tasleem', body: 'After the last sitting, turn your head right, then left, saying: Assalamu alaikum wa rahmatullah.' },
];

export type KidStory = { id: string; title: string; icon: string; body: string };
export const STORIES: KidStory[] = [
  { id: 'adam', title: 'Prophet Adam', icon: 'leaf.fill', body: 'Allah created Adam, the first human, and taught him the names of things. The angels bowed to Adam because Allah told them to, but Iblis refused because he was proud. Adam and his wife Hawwa lived in a beautiful garden, but they made a mistake and had to leave it. Adam said sorry to Allah, and Allah forgave him. That teaches us: when we make a mistake, we say sorry and try again.' },
  { id: 'nuh', title: 'Prophet Nuh', icon: 'sparkles', body: 'Prophet Nuh called his people to worship Allah alone for a very, very long time, but most of them would not listen. Allah told Nuh to build a big ship. People laughed, but Nuh trusted Allah and built it, and the believers and pairs of animals went inside. Then rain fell and water rose, and the ship kept them safe. Nuh teaches us to be patient and trust Allah.' },
  { id: 'ibrahim', title: 'Prophet Ibrahim', icon: 'flame.fill', body: 'Prophet Ibrahim knew that statues cannot hear or help, so he worshipped Allah alone. His people were angry and threw him into a huge fire, but Allah made the fire cool and safe for him. Later, Ibrahim and his son Ismail built the Kaaba in Makkah, the house of Allah that Muslims face when they pray. Ibrahim teaches us to be brave and love Allah most.' },
  { id: 'yusuf', title: 'Prophet Yusuf', icon: 'moon.stars.fill', body: 'Prophet Yusuf was a kind boy whose brothers were jealous of him. He went through hard times far from home, but he stayed patient, honest and kind to everyone. Allah gave him a special gift: understanding dreams. In the end Yusuf became an important helper in Egypt, forgave his brothers, and was reunited with his father. Yusuf teaches us that patience and forgiveness make hearts happy.' },
  { id: 'musa', title: 'Prophet Musa', icon: 'bolt.fill', body: 'Prophet Musa grew up in the palace of Pharaoh, a cruel king. Allah chose Musa to tell Pharaoh to let the people go free. Pharaoh refused again and again, even after seeing signs from Allah. At the sea, Allah opened a path through the water so Musa and his people could cross safely. Musa teaches us to stand up for what is right and trust Allah.' },
  { id: 'isa', title: 'Prophet Isa', icon: 'heart.fill', body: 'Prophet Isa was born to Maryam, a pure and devoted woman, by the power of Allah. Even as a baby, Isa spoke to defend his mother. When he grew up, he called people to worship Allah alone, healed the sick and helped the poor, all by Allah’s permission. Isa teaches us kindness, mercy and helping people who are hurting.' },
  { id: 'muhammad', title: 'Prophet Muhammad ﷺ', icon: 'star.fill', body: 'Prophet Muhammad ﷺ was known as Al-Amin, the trustworthy one, even before he became a prophet. Allah sent him the Quran and he taught people to worship Allah alone, be honest, help neighbours and be gentle with children and animals. He smiled often, forgave people who hurt him, and loved cleanliness and kindness. He is our best example.' },
];

export const MISSIONS: { id: string; title: string; body: string; icon: string }[] = [
  { id: 'letter', title: 'Letter explorer', body: 'Find one new Arabic letter and say its sound out loud.', icon: 'character' },
  { id: 'dua', title: 'Dua of the day', body: 'Say one little dua at the right moment today.', icon: 'hands.sparkles.fill' },
  { id: 'listen', title: 'Listen together', body: 'Listen to one short surah with a grown-up.', icon: 'play.circle.fill' },
  { id: 'deed', title: 'Kind deed', body: 'Do one kind deed: help, share, or say a kind word.', icon: 'heart.fill' },
  { id: 'trace', title: 'Trace a letter', body: 'Trace one Arabic letter with your finger.', icon: 'pencil' },
  { id: 'word', title: 'New word', body: 'Learn one new Arabic word and teach it to someone.', icon: 'text.bubble.fill' },
  { id: 'thanks', title: 'Say Alhamdulillah', body: 'Name three good things and say Alhamdulillah for each.', icon: 'sun.max.fill' },
];

/* ---------------- stars & badges ---------------- */

export const STARS = {
  letter: 1, traced: 1, surah: 5, dua: 3, story: 3,
  wudu: 5, prayer: 5, wordCategory: 3, gameLevel: 2, mission: 2,
} as const;
export const BADGES = [
  { stars: 5, label: 'First Steps' },
  { stars: 25, label: 'Letter Explorer' },
  { stars: 60, label: 'Surah Star' },
  { stars: 110, label: 'Dua Hero' },
  { stars: 170, label: 'Quran Champion' },
];
export const MAX_STARS = LETTERS.length * (STARS.letter + STARS.traced)
  + KID_SURAHS.length * STARS.surah + KID_DUAS.length * STARS.dua
  + STORIES.length * STARS.story + STARS.wudu + STARS.prayer
  + WORD_CATEGORIES.length * STARS.wordCategory
  + 5 * MAX_GAME_LEVEL * STARS.gameLevel;

export function contentStars(p: KidsProgress): number {
  return kidStars(p) - Object.keys(p.missionLog).length * STARS.mission;
}

export function kidStars(p: KidsProgress): number {
  const catsDone = WORD_CATEGORIES.filter(c =>
    c.words.every(w => p.wordsSeen.includes(w.id))).length;
  const gameStars = Object.values(p.gameLevels)
    .reduce((a, v) => a + Math.min(MAX_GAME_LEVEL, v), 0) * STARS.gameLevel;
  return p.lettersSeen.length * STARS.letter
    + p.traced.length * STARS.traced
    + p.surahsDone.length * STARS.surah
    + p.duasDone.length * STARS.dua
    + p.storiesDone.length * STARS.story
    + (p.wuduDone ? STARS.wudu : 0) + (p.prayerDone ? STARS.prayer : 0)
    + catsDone * STARS.wordCategory + gameStars
    + Object.keys(p.missionLog).length * STARS.mission;
}

/* ---------------- mission & streak ---------------- */

export const dayKeyOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function missionForDay(dayKey: string): typeof MISSIONS[number] {
  let h = 0;
  for (const ch of dayKey) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MISSIONS[h % MISSIONS.length];
}

export function missionStreak(p: KidsProgress, todayKey: string): number {
  const addDays = (key: string, days: number) => {
    const [y, m, d] = key.split('-').map(Number);
    return dayKeyOf(new Date(y, m - 1, d + days));
  };
  let streak = 0;
  let cursor = p.missionLog[todayKey] ? todayKey : addDays(todayKey, -1);
  while (p.missionLog[cursor]) { streak++; cursor = addDays(cursor, -1); }
  return streak;
}

/* ---------------- seeded games & quiz ---------------- */

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const pickDistinct = <T,>(items: readonly T[], count: number, rand: () => number): T[] =>
  shuffled(items, rand).slice(0, Math.min(count, items.length));

export type FindRound = { target: typeof LETTERS[number]; choices: typeof LETTERS[number][] };
export function findLetterRound(seed: number, level: number): FindRound {
  const rand = rng(seed);
  const choices = pickDistinct(LETTERS, level >= 3 ? 6 : level === 2 ? 4 : 3, rand);
  return { target: choices[Math.floor(rand() * choices.length)], choices };
}

export type MemoryCard = { key: string; pairId: string; face: string; isWord: boolean };
export function memoryDeck(seed: number, level: number): MemoryCard[] {
  const rand = rng(seed);
  const pairs = pickDistinct(LETTERS, level >= 3 ? 6 : level === 2 ? 4 : 3, rand);
  const cards: MemoryCard[] = pairs.flatMap(l => [
    { key: `${l.letter}-letter`, pairId: l.letter, face: l.letter, isWord: false },
    { key: `${l.letter}-word`, pairId: l.letter, face: l.word, isWord: true },
  ]);
  return shuffled(cards, rand);
}

export type QuizQuestion = {
  prompt: string; arabic?: string; choices: string[]; answer: string;
};
export function quizQuestions(seed: number, count = 5): QuizQuestion[] {
  const rand = rng(seed);
  const out: QuizQuestion[] = [];
  const letters = pickDistinct(LETTERS, count, rand);
  letters.forEach((l, i) => {
    const kind = i % 3;
    if (kind === 0) {
      const wrong = pickDistinct(LETTERS.filter(x => x !== l), 2, rand).map(x => x.name);
      out.push({
        prompt: 'Which letter is this?', arabic: l.letter,
        choices: shuffled([l.name, ...wrong], rand), answer: l.name,
      });
    } else if (kind === 1) {
      const wrong = pickDistinct(LETTERS.filter(x => x !== l), 2, rand).map(x => x.meaning);
      out.push({
        prompt: 'What does this word mean?', arabic: l.word,
        choices: shuffled([l.meaning, ...wrong], rand), answer: l.meaning,
      });
    } else {
      const allWords = WORD_CATEGORIES.flatMap(c => c.words);
      const w = allWords[Math.floor(rand() * allWords.length)];
      const wrong = pickDistinct(allWords.filter(x => x.id !== w.id), 2, rand).map(x => x.meaning);
      out.push({
        prompt: 'What does this word mean?', arabic: w.arabic,
        choices: shuffled([w.meaning, ...wrong], rand), answer: w.meaning,
      });
    }
  });
  return out;
}

export function wordsQuiz(seed: number, categoryId: string, count = 5): QuizQuestion[] {
  const rand = rng(seed);
  const cat = WORD_CATEGORIES.find(c => c.id === categoryId) ?? WORD_CATEGORIES[0];
  return pickDistinct(cat.words, count, rand).map(w => {
    const wrong = pickDistinct(cat.words.filter(x => x.id !== w.id), 2, rand).map(x => x.meaning);
    return {
      prompt: 'What does this word mean?', arabic: w.arabic,
      choices: shuffled([w.meaning, ...wrong], rand), answer: w.meaning,
    };
  });
}


/* ---------------- kids voice (v60 clarity) ----------------
 * Zakaria: "the voice is so AI and not clear at all... make it
 * more understandable so the child will understand." Root
 * causes were: no voice ever chosen (the phone's default
 * compact voice spoke), pitch raised, letter+word rushed in
 * one utterance, whole stories in one long utterance, and
 * numbers fed to the voice as bare digits. Pure logic here so
 * check-kids can pin it; app/kids.tsx wires it to expo-speech.
 * Bundled pre-recorded clips were investigated and rejected:
 * the only free Arabic TTS voice (Piper ar_JO-kareem) rests on
 * a dataset with no stated licence and a non-commercial
 * lineage, so it cannot ship in this open-source app. */

export type KidVoice = {
  identifier: string; name: string; language: string;
  quality?: string;
};

/** Fully vocalised letter names — what the voice actually says. */
export const LETTER_SPEAK: Record<string, string> = {
  'ا': 'أَلِف', 'ب': 'بَاء', 'ت': 'تَاء', 'ث': 'ثَاء', 'ج': 'جِيم', 'ح': 'حَاء',
  'خ': 'خَاء', 'د': 'دَال', 'ذ': 'ذَال', 'ر': 'رَاء', 'ز': 'زَاي', 'س': 'سِين',
  'ش': 'شِين', 'ص': 'صَاد', 'ض': 'ضَاد', 'ط': 'طَاء', 'ظ': 'ظَاء', 'ع': 'عَيْن',
  'غ': 'غَيْن', 'ف': 'فَاء', 'ق': 'قَاف', 'ك': 'كَاف', 'ل': 'لَام', 'م': 'مِيم',
  'ن': 'نُون', 'ه': 'هَاء', 'و': 'وَاو', 'ي': 'يَاء',
};

/** Spoken form where the displayed Arabic would be misread:
 *  numbers are shown as digits, so the voice gets the fully
 *  vocalised number word instead of a bare digit. */
const SPOKEN_OVERRIDES: Record<string, string> = {
  'numbers-1': 'وَاحِد', 'numbers-2': 'اِثْنَان', 'numbers-3': 'ثَلَاثَة',
  'numbers-4': 'أَرْبَعَة', 'numbers-5': 'خَمْسَة', 'numbers-6': 'سِتَّة',
  'numbers-7': 'سَبْعَة', 'numbers-8': 'ثَمَانِيَة', 'numbers-9': 'تِسْعَة',
  'numbers-10': 'عَشَرَة',
  'family-father': 'أَبٌ', 'family-mother': 'أُمٌّ', 'family-brother': 'أَخٌ',
  'family-sister': 'أُخْتٌ', 'family-grandfather': 'جَدٌّ',
  'family-grandmother': 'جَدَّةٌ', 'family-child': 'طِفْلٌ',
  'family-family': 'عَائِلَةٌ',
};
export function spokenWord(w: KidWord): string {
  return SPOKEN_OVERRIDES[w.id] ?? w.arabic;
}

/** Preferred locale per language: Modern Standard Arabic for
 *  letters/words (a dialect voice mangles letter names). */
export const SPEECH_LOCALE: Record<string, string> = {
  ar: 'ar-SA', en: 'en-GB', ur: 'ur-PK', fr: 'fr-FR', es: 'es-ES',
  tr: 'tr-TR', id: 'id-ID', ms: 'ms-MY', so: 'so-SO',
};

const normTag = (t: string) => t.toLowerCase().replace(/_/g, '-');

/** Higher = clearer. Enhanced/premium device voices are
 *  dramatically clearer than the compact default; network
 *  Google voices beat local compact ones; compact/eloquence
 *  (robotic) voices are pushed to the back. */
export function voiceScore(v: KidVoice, wantTag: string): number {
  const lang = normTag(v.language ?? '');
  const want = normTag(wantTag);
  const wantBase = want.split('-')[0];
  if (!lang.startsWith(wantBase)) return -Infinity; // never wrong language
  let score = 0;
  if (lang === want) score += 30;
  else if (lang.startsWith(wantBase + '-')) score += 10;
  const id = (v.identifier ?? '').toLowerCase();
  const name = (v.name ?? '').toLowerCase();
  if ((v.quality ?? '').toLowerCase() === 'enhanced') score += 60;
  if (id.includes('premium') || name.includes('premium')) score += 70;
  if (id.includes('enhanced') || name.includes('enhanced')) score += 60;
  if (id.includes('siri')) score += 55;
  if (id.includes('-network') || id.includes('_network')) score += 35;
  if (id.includes('compact')) score -= 40;
  if (id.includes('eloquence') || name.includes('eloquence')) score -= 30;
  if (id.includes('novelty') || id.includes('super-compact')) score -= 40;
  return score;
}

export function voicesForLanguage(
  voices: KidVoice[], wantTag: string,
): KidVoice[] {
  return voices
    .filter(v => Number.isFinite(voiceScore(v, wantTag)))
    .sort((a, b) => voiceScore(b, wantTag) - voiceScore(a, wantTag)
      || a.name.localeCompare(b.name));
}

/** Parent's pick wins while it still exists on the phone and
 *  matches the language; otherwise the clearest voice. */
export function pickVoice(
  voices: KidVoice[], wantTag: string, preferredId?: string | null,
): KidVoice | null {
  const ranked = voicesForLanguage(voices, wantTag);
  if (!ranked.length) return null;
  if (preferredId) {
    const chosen = ranked.find(v => v.identifier === preferredId);
    if (chosen) return chosen;
  }
  return ranked[0];
}

export function isClearVoice(v: KidVoice): boolean {
  const id = (v.identifier ?? '').toLowerCase();
  const name = (v.name ?? '').toLowerCase();
  return (v.quality ?? '').toLowerCase() === 'enhanced'
    || id.includes('premium') || id.includes('enhanced')
    || id.includes('siri') || id.includes('-network')
    || name.includes('premium') || name.includes('enhanced');
}

/** Child-clear rates. Single letters/words slowest; stories
 *  natural but unhurried. Pitch stays natural (1.0) — raised
 *  pitch was part of the unclear "AI voice" sound. */
export const SPEECH_RATES = {
  slow: { letter: 0.55, word: 0.6, story: 0.78 },
  normal: { letter: 0.72, word: 0.78, story: 0.92 },
} as const;

/** Split a story into sentence-sized utterances (clause-split
 *  anything very long) so the voice breathes instead of
 *  rushing one long mumble. Works for Arabic/Urdu punctuation
 *  and Latin scripts alike. */
export function chunkSentences(text: string, maxLen = 160): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?؟۔…]+[.!?؟۔…]+["'»”)]*\s*|[^.!?؟۔…]+$/g) ?? [clean];
  const out: string[] = [];
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    if (s.length <= maxLen) { out.push(s); continue; }
    let rest = s;
    while (rest.length > maxLen) {
      let cut = Math.max(
        rest.lastIndexOf('، ', maxLen), rest.lastIndexOf(', ', maxLen),
        rest.lastIndexOf('; ', maxLen), rest.lastIndexOf('؛ ', maxLen),
        rest.lastIndexOf(' — ', maxLen), rest.lastIndexOf(' ', maxLen),
      );
      if (cut < 40) cut = maxLen;
      out.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}
