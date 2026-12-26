/**
 * Ask ALQIRAA — grounded answers, no guessing.
 *
 * There is deliberately no language model here and no paid service:
 * an answer is composed only from passages actually retrieved from
 * the Quran (translation + Arabic), tafsir, hadith and the adhkar /
 * duas already in the app, each shown with its source underneath.
 * If nothing relevant is found, the answer says so plainly instead
 * of inventing one. Free forever, and the adhkar part works fully
 * offline; Quran Arabic works offline once that text is saved.
 */
import {
  fetchAyah, fetchSurah, fetchSurahs, fetchTafsir, isArabicQuery,
  normalizeArabicForSearch, parseReference, searchQuran, TAFSIRS,
} from './api';
import { ADHKAR_CATEGORIES } from './adhkar';
import { COLLECTIONS, fetchHadithSection, fetchSections } from './hadith';

export type AskSource = {
  kind: 'quran' | 'hadith' | 'dua' | 'tafsir';
  title: string;
  citation: string;
  arabic?: string;
  transliteration?: string;
  text: string;
  /** In-app route that opens this source in full. */
  route: string;
  score: number;
};

export type AskAnswer = {
  intro: string;
  sources: AskSource[];
  followUps: string[];
  /** True when part of the search could not run (e.g. offline). */
  partial?: boolean;
};

export const SUGGESTED_QUESTIONS = [
  'What should I say before sleeping?',
  'Dua for wearing new clothes',
  'What does the Quran say about patience?',
  'Dua for anxiety and grief',
  'What is said about intentions?',
  'Dua for my parents',
  'Verses about gratitude',
  'What should I say when I wake up?',
];


export type AskTopic = { id: string; label: string; icon: string; questions: string[] };

/** Topic shelves on the Ask tab — specific, answerable questions. */
export const ASK_TOPICS: AskTopic[] = [
  { id: 'duas', label: 'Duas', icon: 'hands.sparkles.fill', questions: [
    'What should I say before sleeping?', 'Dua for wearing new clothes',
    'Dua for my parents', 'What should I say when I wake up?',
    'Dua before eating', 'Dua when leaving the home'] },
  { id: 'salah', label: 'Salah', icon: 'clock.fill', questions: [
    'What does the Quran say about prayer?', 'Verses about establishing prayer',
    'What is said about prayer at its appointed times?', 'Dua after prayer'] },
  { id: 'fasting', label: 'Fasting', icon: 'moon.stars.fill', questions: [
    'What does the Quran say about fasting?', 'Verses about Ramadan',
    'What is said about Laylatul Qadr?', 'Dua when breaking the fast'] },
  { id: 'family', label: 'Family', icon: 'person.2.fill', questions: [
    'Dua for my parents', 'What does the Quran say about parents?',
    'Verses about children', 'What is said about kindness to mother and father?'] },
  { id: 'hardship', label: 'Hardship', icon: 'heart.fill', questions: [
    'Dua for anxiety and grief', 'What does the Quran say about patience?',
    'Verses about hardship and ease', 'Dua in times of distress'] },
  { id: 'gratitude', label: 'Gratitude', icon: 'sparkles', questions: [
    'Verses about gratitude', 'What is said about thanking Allah?',
    'Dua of gratitude in the morning'] },
  { id: 'forgiveness', label: 'Forgiveness', icon: 'arrow.uturn.backward.circle.fill', questions: [
    'Verses about forgiveness', 'Dua for forgiveness',
    'What does the Quran say about repentance?'] },
  { id: 'knowledge', label: 'Knowledge', icon: 'book.pages.fill', questions: [
    'Verses about knowledge', 'Dua for knowledge',
    'What is said about intentions?'] },
];

const STOP = new Set(('a an the and or of to in on for with is are was were be been am do does did before after new wearing '
  + 'what when where who whom why how which can could should would i me my we our you your he she '
  + 'they them it its this that these those there here about into from at by as if then than so '
  + 'say says said tell give show find verse verses ayah ayahs surah quran hadith dua duas please '
  + 'islam islamic muslim prophet muhammad allah god lord').split(' '));

/** Topic words people use -> words the sources actually use. */
const SYNONYMS: Record<string, string[]> = {
  sleep: ['sleep', 'night', 'bed'], sleeping: ['sleep', 'night'],
  wake: ['waking', 'morning'], waking: ['waking'],
  clothes: ['clothing', 'garment', 'clothed'], clothing: ['clothing', 'garment'],
  anxiety: ['anxiety', 'grief', 'distress', 'worry'], anxious: ['anxiety', 'grief'],
  sad: ['grief', 'sorrow', 'distress'], sadness: ['grief', 'sorrow'],
  patience: ['patience', 'patient', 'steadfast'], patient: ['patience', 'patient'],
  gratitude: ['grateful', 'gratitude', 'thankful', 'thanks'], grateful: ['grateful', 'thanks'],
  forgiveness: ['forgive', 'forgiveness', 'repent'], forgive: ['forgive', 'forgiveness'],
  parents: ['parents', 'mother', 'father'], mother: ['mother', 'parents'],
  father: ['father', 'parents'], children: ['children', 'offspring'],
  wealth: ['wealth', 'provision', 'sustenance'], money: ['wealth', 'provision'],
  rizq: ['provision', 'sustenance'], debt: ['debt'], debts: ['debt'],
  knowledge: ['knowledge', 'learn'], exam: ['knowledge', 'ease', 'chest'],
  travel: ['journey', 'travel', 'travelling'], travelling: ['journey', 'travel'],
  eat: ['eating', 'food'], eating: ['eating', 'food'], food: ['food', 'eating'],
  anger: ['anger', 'angry'], angry: ['anger'],
  illness: ['illness', 'sick', 'healing', 'cure'], sick: ['sick', 'illness', 'healing'],
  death: ['death', 'die', 'hereafter'], dying: ['death'],
  marriage: ['marriage', 'wife', 'husband', 'spouse'], wife: ['wife', 'spouse'],
  husband: ['husband', 'spouse'], heart: ['heart', 'hearts'],
  protection: ['protection', 'protect', 'refuge'], protect: ['protect', 'refuge'],
  morning: ['morning'], evening: ['evening'], night: ['night'],
  intentions: ['intentions', 'intention'], intention: ['intentions'],
  charity: ['charity', 'give', 'spend'], fasting: ['fasting', 'fast'],
  prayer: ['prayer', 'pray'], salah: ['prayer'], jannah: ['paradise', 'garden'],
  paradise: ['paradise', 'garden'], hell: ['hell', 'fire'],
  mercy: ['mercy', 'merciful'], love: ['love', 'loves'],
  fear: ['fear', 'afraid'], hope: ['hope'], trust: ['trust', 'reliance'],
  home: ['home', 'house'], house: ['home', 'house'],
  masjid: ['mosque', 'masjid'], mosque: ['mosque'],
  rain: ['rain'], wind: ['wind'], thunder: ['thunder'],
  friday: ['friday', 'jumuah'], ramadan: ['ramadan', 'fasting'],
  laylatul: ['laylatul', 'qadr', 'decree'], qadr: ['qadr', 'decree'],
  istighfar: ['forgiveness', 'astaghfirullah'], salawat: ['blessings', 'prophet'],
  wudu: ['ablution', 'wash'], ablution: ['ablution'],
  hardship: ['hardship', 'distress', 'trial', 'ease'], trial: ['trial', 'hardship'],
  ease: ['ease', 'relief'], distress: ['distress', 'grief'],
  repentance: ['repent', 'repentance', 'forgive'], repent: ['repent', 'forgive'],
  appointed: ['appointed', 'times'], establishing: ['establish', 'prayer'],
  kindness: ['kindness', 'kind', 'goodness'], breaking: ['breaking', 'fast'],
  iftar: ['breaking', 'fast'], suhoor: ['dawn', 'fast'], taraweeh: ['night', 'prayer'],
  zakat: ['charity', 'zakat', 'give'], hajj: ['pilgrimage', 'hajj'],
  envy: ['envy'], jealousy: ['envy'], backbiting: ['backbiting', 'slander'],
  honesty: ['truthful', 'truth'], truth: ['truth', 'truthful'],
  provision: ['provision', 'sustenance'], success: ['success', 'prosper'],
  guidance: ['guidance', 'guide', 'straight'], astray: ['astray', 'guidance'],
};

function keywords(question: string): string[] {
  const words = question.toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/).map(w => w.replace(/^'+|'+$/g, '')).filter(w => w.length > 2 && !STOP.has(w));
  const out: string[] = [];
  for (const w of words) {
    if (!out.includes(w)) out.push(w);
    for (const s of SYNONYMS[w] ?? []) if (!out.includes(s)) out.push(s);
  }
  return out.slice(0, 12);
}

const wordReCache = new Map<string, RegExp>();
const wordRe = (w: string): RegExp => {
  let re = wordReCache.get(w);
  if (!re) {
    if (wordReCache.size >= 256) wordReCache.clear();
    re = new RegExp(`[^a-z]${w.replace(/[^a-z0-9'-]/g, '')}[^a-z]`);
    wordReCache.set(w, re);
  }
  return re;
};

const hits = (text: string, words: string[]) => {
  const t = ` ${text.toLowerCase()} `;
  // Whole-word hits count fully; a stem inside a longer word
  // (patient -> patiently) counts half, so ranking favours the
  // passage that actually uses the topic word. Regexes are compiled
  // once per keyword, not once per keyword per passage.
  return words.reduce((n, w) => {
    if (wordRe(w).test(t)) return n + 1;
    return n + (t.includes(w) ? 0.5 : 0);
  }, 0);
};

/* Cancellation + rate-limit state. A new question supersedes the
 * previous one: its pipeline stops launching further searches
 * instead of stacking overlapping work against free upstream APIs. */
let activeAsk: AbortController | null = null;
let activeAskKey = '';
let activeAskPromise: Promise<AskAnswer> | null = null;
let rateLimitedUntil = 0;

const abortError = () => {
  const e = new Error('aborted'); e.name = 'AbortError'; return e;
};
const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw abortError();
};
/** True (and arms the cooldown) when an upstream said 429. The
 *  Retry-After value is honoured when the error carries one. */
const noteRateLimit = (e: unknown): boolean => {
  const msg = e instanceof Error ? e.message : String(e ?? '');
  if (!/\b429\b|rate.?limit|too many/i.test(msg)) return false;
  const m = msg.match(/retry[- ]?after[^0-9]*(\d+)/i);
  const secs = m ? Math.min(3600, Math.max(5, Number(m[1]))) : 60;
  rateLimitedUntil = Date.now() + secs * 1000;
  return true;
};

/* Quran search cache: re-asking (history/suggested chips) must not
 * repeat up to 4 full-result searches. TTL + in-flight dedupe,
 * bounded; failures are never cached. */
type SearchMatches = Awaited<ReturnType<typeof searchQuran>>;
const quranSearchCache = new Map<string, { at: number; value: SearchMatches }>();
const quranSearchInFlight = new Map<string, Promise<SearchMatches>>();
function cachedSearchQuran(query: string, translation: string): Promise<SearchMatches> {
  const key = `${translation}\n${query.toLowerCase()}`;
  const hit = quranSearchCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return Promise.resolve(hit.value);
  const pending = quranSearchInFlight.get(key);
  if (pending) return pending;
  const job = searchQuran(query, translation).then(value => {
    if (quranSearchCache.size >= 50) quranSearchCache.clear();
    quranSearchCache.set(key, { at: Date.now(), value });
    return value;
  }).finally(() => { quranSearchInFlight.delete(key); });
  quranSearchInFlight.set(key, job);
  return job;
}

/** Bonus when several topic words appear together, in order. */
const phraseBonus = (text: string, words: string[]) => {
  const t = text.toLowerCase();
  let bonus = 0;
  for (let i = 0; i + 1 < words.length; i++) {
    if (t.includes(`${words[i]} ${words[i + 1]}`)) bonus += 2;
  }
  return bonus;
};

/* ---------------- Adhkar & duas (on-device, always offline) ------- */

function searchAdhkar(question: string, words: string[]): AskSource[] {
  const q = question.toLowerCase();
  const arabicQ = isArabicQuery(question) ? normalizeArabicForSearch(question) : '';
  const scored: AskSource[] = [];
  for (const cat of ADHKAR_CATEGORIES) {
    for (const item of cat.items) {
      let score = 0;
      score += hits(item.title, words) * 4;
      score += hits(`${cat.title} ${cat.subtitle}`, words) * 3;
      score += hits(item.translation, words) * 2 + phraseBonus(item.translation, words);
      score += hits(item.transliteration, words);
      if (words.some(w => cat.id.includes(w))) score += 5;
      if (q.includes('sleep') && cat.id === 'sleep') score += 6;
      if ((q.includes('wake') || q.includes('waking')) && cat.id === 'waking') score += 6;
      if (arabicQ && normalizeArabicForSearch(item.arabic).includes(arabicQ)) score += 8;
      if (score < 2) continue; // one whole-word hit is enough; rank decides
      scored.push({
        kind: 'dua',
        title: item.title,
        citation: `${cat.title} · ${item.source}${item.count > 1 ? ` · ×${item.count}` : ''}`,
        arabic: item.arabic,
        transliteration: item.transliteration,
        text: item.translation,
        route: `/adhkar/${cat.id}`,
        score,
      });
    }
  }
  // The same text appears in morning/evening/etc — keep the best copy.
  const seen = new Map<string, AskSource>();
  for (const s of scored.sort((a, b) => b.score - a.score)) {
    const key = s.arabic ?? s.title;
    if (!seen.has(key)) seen.set(key, s);
  }
  return [...seen.values()].slice(0, 3);
}

/* ---------------- Quran ------------------------------------------- */

async function searchQuranSources(
  question: string, words: string[], translation: string, signal?: AbortSignal,
): Promise<{ sources: AskSource[]; partial: boolean }> {
  throwIfAborted(signal);
  // A direct reference ("2:255", "Al-Kahf 10") is answered exactly.
  // parseReference can only match text ending in digits, so ordinary
  // questions skip the surah-list load entirely — cold or offline
  // that load used to sit serially in front of every search.
  if (/\d$/.test(question.trim())) try {
    const surahs = await fetchSurahs();
    throwIfAborted(signal);
    const ref = parseReference(question, surahs);
    if (ref) {
      const { meta, ayahs } = await fetchSurah(ref.surah, translation);
      const ayah = ayahs[ref.ayah - 1];
      if (ayah) {
        return {
          partial: false,
          sources: [{
            kind: 'quran',
            title: `Surah ${meta.englishName}`,
            citation: `Quran ${ref.surah}:${ref.ayah}`,
            arabic: ayah.arabic, text: ayah.translation,
            route: `/surah/${ref.surah}?ayah=${ref.ayah}`, score: 100,
          }],
        };
      }
    }
  } catch (e) {
    if (signal?.aborted) throw abortError();
    if (noteRateLimit(e)) return { sources: [], partial: true };
    /* otherwise fall through to keyword search */
  }

  const queries = isArabicQuery(question)
    ? [question.trim()]
    : [...new Set(words.slice(0, 4))];
  const byRef = new Map<string, AskSource & { global: number }>();
  let partial = false;
  // All keyword searches at once (at most 4 — the same requests the
  // serial loop made, one round trip instead of up to four), then
  // merged in query order below so scoring, dedupe and caps behave
  // exactly as they did serially.
  type QueryResult =
    | { ok: true; matches: SearchMatches['matches'] }
    | { ok: false; error: unknown };
  let results: QueryResult[] = [];
  if (Date.now() < rateLimitedUntil) {
    partial = true;
  } else {
    results = await Promise.all(queries.map(async (query): Promise<QueryResult> => {
      try {
        const { matches } = await cachedSearchQuran(query, translation);
        return { ok: true, matches };
      } catch (error) {
        return { ok: false, error };
      }
    }));
  }
  throwIfAborted(signal);
  for (const result of results) {
    if (!result.ok) {
      partial = true;
      noteRateLimit(result.error); // arm cooldown for fills/tafsir
      continue;
    }
    {
      const matches = result.matches;
      for (const m of matches.slice(0, 60)) {
        const key = `${m.surahNumber}:${m.numberInSurah}`;
        const score = 6 + hits(m.text, words) * 2 + phraseBonus(m.text, words) - Math.min(3, m.text.length / 220);
        const existing = byRef.get(key);
        if (existing) { existing.score += 3; continue; }
        byRef.set(key, {
          kind: 'quran',
          title: `Surah ${m.surahName}`,
          citation: `Quran ${m.surahNumber}:${m.numberInSurah}`,
          arabic: m.arabic ? m.text : undefined,
          text: m.arabic ? '' : m.text,
          route: `/surah/${m.surahNumber}?ayah=${m.numberInSurah}`,
          score, global: m.number,
        });
      }
    }
    if (byRef.size >= 40) break;
  }
  const top = [...byRef.values()].sort((a, b) => b.score - a.score).slice(0, 3);
  // Fill in the Arabic (or translation) for the winners, all at
  // once (at most 3, each cache-backed) instead of one by one.
  const needsFill = top.filter(s => !(s.arabic && s.text));
  if (needsFill.length && Date.now() < rateLimitedUntil) {
    partial = true;
  } else {
    await Promise.all(needsFill.map(async s => {
      try {
        const ayah = await fetchAyah(s.global, translation);
        s.arabic = s.arabic ?? ayah.arabic;
        s.text = s.text || ayah.translation;
      } catch (e) {
        partial = true;
        noteRateLimit(e);
      }
    }));
  }
  throwIfAborted(signal);
  return { sources: top.map(({ global: _g, ...s }) => s), partial };
}

/* ---------------- Hadith ------------------------------------------ */

async function searchHadithSources(words: string[], signal?: AbortSignal): Promise<{ sources: AskSource[]; partial: boolean }> {
  throwIfAborted(signal);
  if (words.length === 0) return { sources: [], partial: false };
  let partial = false;
  // Small complete collections always; big collections only in the
  // sections whose titles match — never a blind crawl of everything.
  const jobs: { collection: string; section: number }[] = [
    { collection: 'nawawi', section: 1 },
    { collection: 'qudsi', section: 1 },
  ];
  // Both big collections' section lists at once; jobs are still
  // assembled in bukhari-then-muslim order.
  if (Date.now() < rateLimitedUntil) {
    partial = true;
  } else {
    const sectionLists = await Promise.all(['bukhari', 'muslim'].map(async id => {
      try {
        return { id, sections: await fetchSections(id) };
      } catch (e) {
        partial = true;
        noteRateLimit(e);
        return { id, sections: [] as { n: number; title: string }[] };
      }
    }));
    throwIfAborted(signal);
    for (const { id, sections } of sectionLists) {
      sections
        .map(sec => ({ sec, score: hits(sec.title, words) }))
        .filter(x => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
        .forEach(x => jobs.push({ collection: id, section: x.sec.n }));
    }
  }
  throwIfAborted(signal);
  const nameOf = (id: string) => COLLECTIONS.find(c => c.id === id)?.name ?? id;
  const scored: AskSource[] = [];
  await Promise.all(jobs.map(async job => {
    if (signal?.aborted || Date.now() < rateLimitedUntil) { partial = true; return; }
    try {
      const list = await fetchHadithSection(job.collection, job.section);
      for (const h of list) {
        const score = hits(h.text, words) * 2 + phraseBonus(h.text, words);
        if (score < 2) continue; // one whole-word hit is enough; rank decides
        scored.push({
          kind: 'hadith',
          title: nameOf(job.collection),
          citation: `${nameOf(job.collection)} ${h.number}${h.grades.length ? ` · ${h.grades.join('; ')}` : ''}`,
          arabic: h.arabic || undefined,
          text: h.text.length > 700 ? `${h.text.slice(0, 700).trim()}…` : h.text,
          route: `/hadith/${job.collection}?section=${job.section}`,
          score,
        });
      }
    } catch (e) { partial = true; noteRateLimit(e); }
  }));
  throwIfAborted(signal);
  const seen = new Set<string>();
  const sources = scored.sort((a, b) => b.score - a.score)
    .filter(s => !seen.has(s.citation) && seen.add(s.citation))
    .slice(0, 2);
  return { sources, partial };
}

/* ---------------- Compose ----------------------------------------- */

const FOLLOW_UPS: [RegExp, string[]][] = [
  [/sleep|night/i, ['What should I say when I wake up?', 'Verses about gratitude', 'Dua for anxiety and grief']],
  [/anxiety|grief|sad|worry|hardship|distress/i, ['What does the Quran say about patience?', 'Dua for my parents', 'Verses about hardship and ease']],
  [/patience|patient/i, ['Dua for anxiety and grief', 'Verses about gratitude', 'Verses about forgiveness']],
  [/cloth/i, ['What should I say before sleeping?', 'Dua before eating', 'Dua for my parents']],
  [/prayer|salah/i, ['Verses about establishing prayer', 'Dua after prayer', 'What is said about intentions?']],
  [/fast|ramadan/i, ['What is said about Laylatul Qadr?', 'Dua when breaking the fast', 'Verses about gratitude']],
  [/parent|mother|father|family|children/i, ['Verses about children', 'What does the Quran say about parents?', 'Dua for my parents']],
  [/forgiv|repent/i, ['Dua for forgiveness', 'Verses about mercy', 'What does the Quran say about repentance?']],
  [/gratitude|grateful|thank/i, ['Dua of gratitude in the morning', 'Verses about patience', 'What should I say when I wake up?']],
  [/knowledge|intention/i, ['Dua for knowledge', 'Verses about knowledge', 'What is said about intentions?']],
];

/** Resolve with `fallback` if `job` has not settled within `ms`.
 *  The job keeps running (warming caches for the next question);
 *  Promise.race keeps a handler on it, so a late rejection is never
 *  unhandled. */
function withDeadline<T>(job: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    job,
    new Promise<T>(resolve => { timer = setTimeout(() => resolve(fallback), ms); }),
  ]).finally(() => clearTimeout(timer));
}

type BranchResult = { sources: AskSource[]; partial: boolean };

async function askAlqiraaInner(
  question: string, translation: string, tafsirId: number, signal: AbortSignal,
): Promise<AskAnswer> {
  const q = question.trim().slice(0, 300);
  const words = keywords(q);
  // Local duas are known instantly. The answer shape is a single
  // promise (no streaming/callback), so they cannot be delivered
  // ahead of the network branches without changing that shape —
  // instead, when duas exist the branches get a soft deadline:
  // cached/offline sources still land in milliseconds, a normal
  // online round trip is well inside it, but a hung connection can
  // no longer withhold the duas behind a 12–20s fetch timeout.
  // With no local dua there is nothing to withhold, so the branches
  // are awaited in full as before. A branch cut off by the deadline
  // reports partial, exactly like a failed one.
  const duas = searchAdhkar(q, words);
  const wantsDua = /\b(dua|say|recite|before|when|wearing|sleep|wake|eat|travel|enter|leave)\b/i.test(q);
  const ruling = /\b(haram|halal|permissible|allowed|forbidden|sin|fatwa|ruling)\b/i.test(q);
  const bound = (job: Promise<BranchResult>): Promise<BranchResult> =>
    duas.length
      ? withDeadline(job, 4000, { sources: [], partial: true })
      : job;

  const hadithJob = bound(searchHadithSources(words, signal));
  hadithJob.catch(() => {}); // awaited below; guard if quran throws first
  const quran = await bound(searchQuranSources(q, words, translation, signal));
  throwIfAborted(signal);

  // Tafsir for the leading verse starts now, in parallel with the
  // hadith branch still running, instead of serially after it.
  // quran.sources is score-ordered and the pool below can drop at
  // most its lowest entry, so its first entry is the eventual lead;
  // the citation is re-checked against the composed lead before
  // the tafsir is attached, so a mismatch can only discard it.
  const leadRef = !wantsDua ? quran.sources[0]?.citation.match(/(\d+):(\d+)/) : null;
  const tafsirJob: Promise<AskSource | null> | null =
    leadRef && !signal.aborted && Date.now() >= rateLimitedUntil
      ? (async (): Promise<AskSource | null> => {
          try {
            const text = await fetchTafsir(Number(leadRef[1]), Number(leadRef[2]), tafsirId);
            const label = TAFSIRS.find(t => t.id === tafsirId)?.label ?? 'Tafsir';
            if (text.trim().length <= 40) return null;
            return {
              kind: 'tafsir',
              title: label,
              citation: `${label} on Quran ${leadRef[1]}:${leadRef[2]}`,
              text: text.length > 650 ? `${text.slice(0, 650).trim()}…` : text,
              route: quran.sources[0].route, score: 0,
            };
          } catch (e) {
            noteRateLimit(e); // tafsir is a bonus, never a blocker
            return null;
          }
        })()
      : null;

  const hadith = await hadithJob;
  throwIfAborted(signal);

  const pool = wantsDua
    ? [...duas.map(d => ({ ...d, score: d.score + 6 })),
       ...quran.sources.slice(0, 2), ...hadith.sources.slice(0, 1)]
    : [...quran.sources, ...hadith.sources, ...duas.slice(0, 1)];
  // One copy of each passage, best first.
  const seenSrc = new Set<string>();
  let sources: AskSource[] = pool
    .sort((a, b) => b.score - a.score)
    .filter(src => {
      const key = `${src.kind}:${src.citation}`;
      if (seenSrc.has(key)) return false;
      seenSrc.add(key);
      return true;
    })
    .slice(0, 5);

  // Attach the tafsir if it landed (it has had the hadith branch's
  // whole runtime plus a short grace period; a cached tafsir is
  // instant). Past the grace period the answer goes out without it
  // rather than waiting on a bonus — the fetch still completes in
  // the background and warms the cache for the next question.
  if (tafsirJob && sources.length) {
    const tafsir = await withDeadline(tafsirJob, 800, null);
    const lead = sources.find(s => s.kind === 'quran');
    if (tafsir && lead && tafsir.citation.endsWith(`on Quran ${lead.citation.replace('Quran ', '')}`)) {
      sources = [...sources, { ...tafsir, route: lead.route }];
    }
  }
  throwIfAborted(signal);

  const followUps = (FOLLOW_UPS.find(([re]) => re.test(q))?.[1]
    ?? ['What should I say before sleeping?', 'What does the Quran say about patience?', 'Verses about gratitude'])
    .filter(f => f.toLowerCase() !== q.toLowerCase()).slice(0, 3);

  if (sources.length === 0) {
    return {
      intro: 'I could not find a passage about that in the Quran, hadith or duas I can search. '
        + 'Try fewer words, a topic like “patience” or “gratitude”, a dua occasion like “before sleeping”, '
        + 'or a reference like 2:255. I only answer from sources I can show you — I will not guess.',
      sources: [], followUps,
      partial: quran.partial || hadith.partial,
    };
  }

  const intro = ruling
    ? 'ALQIRAA does not give rulings or fatwas. Here are the closest passages from the sources, '
      + 'shown exactly as they are — for a ruling on your situation, please ask a qualified scholar.'
    : wantsDua && duas.length
      ? 'Here is what is reported for this, with its source underneath each one. Tap any card to open it in full.'
      : 'Here are the closest passages I found, each with its source underneath. Tap any card to read it in context.';

  return { intro, sources, followUps, partial: quran.partial || hadith.partial };
}

/** Ask, superseding any question still in flight: the previous
 *  pipeline is aborted (it stops launching new searches; a fetch
 *  already on the wire in api/hadith cannot be recalled from here)
 *  and an identical repeat joins the in-flight answer instead of
 *  starting a second pipeline. An external signal (e.g. unmount /
 *  "New question") cancels the same way. */
/** Cancel the in-flight question, if any (New question / unmount). */
export function cancelAskAlqiraa(): void {
  activeAsk?.abort();
}

export function askAlqiraa(
  question: string, translation: string, tafsirId: number,
  externalSignal?: AbortSignal,
): Promise<AskAnswer> {
  const key = `${translation}\n${tafsirId}\n${question.trim().toLowerCase().slice(0, 300)}`;
  if (activeAskPromise && activeAskKey === key && !activeAsk?.signal.aborted) {
    return activeAskPromise;
  }
  activeAsk?.abort();
  const controller = new AbortController();
  activeAsk = controller;
  activeAskKey = key;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const job = askAlqiraaInner(question, translation, tafsirId, controller.signal)
    .finally(() => {
      externalSignal?.removeEventListener('abort', onExternalAbort);
      if (activeAsk === controller) {
        activeAsk = null; activeAskKey = ''; activeAskPromise = null;
      }
    });
  activeAskPromise = job;
  return job;
}
