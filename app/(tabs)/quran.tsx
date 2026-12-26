import { androidFrozen } from '../../src/FreezeTab';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text } from '../../src/TText';
import {
  ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import AsyncStorage from '../../src/storage';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  downloadArabicSearchIndex, fetchJuzSurahs, fetchPageStart, fetchSurahs,
  isArabicQuery, isArabicSearchReady, parseReference, searchQuran,
  SearchMatch, SearchPhase, SurahMeta,
} from '../../src/api';
import { useStore, useColors } from '../../src/store';
import { arabicText, EmptyState, ErrorBox, FadeIn, haptic, Header, Icon, Medallion, PressScale, SearchField, Segmented, SkeletonRows } from '../../src/ui';
import { radius, space, type } from '../../src/theme';
import { didYouMean, fuzzyRank, SURAH_ALIASES } from '../../src/fuzzy';
import { markAutoplayIntent } from '../../src/autoplayIntent';
import { BUNDLED_SURAHS } from '../../src/surahMeta';

const revelationLabel = (t: string) => (t === 'Meccan' ? 'Makki' : t === 'Medinan' ? 'Madani' : t);
const ROW_H = 82;
/** Results render a page at a time; the full set is already on the
 *  device, so "show more" is instant and there is no result ceiling. */
const SEARCH_PAGE = 40;
const SEARCH_SUGGESTIONS = ['2:255', 'Al-Kahf 10', 'page 293', 'الرحمن', 'mercy'];

/** Emphasise the matched words inside a search result, Quran.com
 *  style. Arabic matches carry their own ranges (the typed query
 *  rarely appears verbatim under the diacritics); translation matches
 *  highlight the phrase, or each word when the phrase is reordered. */
function Highlighted({ item, query, color, highlight, highlightBg }: {
  item: SearchMatch; query: string; color: string; highlight: string; highlightBg: string;
}) {
  const { text } = item;
  const baseStyle = item.arabic
    ? [arabicText(21), s.matchArabic, { color }]
    : [s.matchText, { color }];
  const ranges: { start: number; end: number }[] = [];
  if (item.highlights?.length) {
    ranges.push(...item.highlights
      .filter(r => r.start >= 0 && r.end > r.start && r.start < text.length)
      .map(r => ({ start: r.start, end: Math.min(r.end, text.length) }))
      .sort((a, b) => a.start - b.start));
  } else if (query.trim().length >= 3) {
    const lower = text.toLowerCase();
    const collect = (term: string) => {
      let from = 0;
      for (;;) {
        const at = lower.indexOf(term, from);
        if (at < 0 || ranges.length >= 12) return;
        ranges.push({ start: at, end: at + term.length });
        from = at + term.length;
      }
    };
    collect(query.trim().toLowerCase());
    if (ranges.length === 0) {
      query.trim().toLowerCase().split(/\s+/)
        .filter(w => w.length >= 3).forEach(collect);
      ranges.sort((a, b) => a.start - b.start);
    }
  }
  if (ranges.length === 0) {
    return (
      <Text style={baseStyle} maxFontSizeMultiplier={item.arabic ? 1.25 : 1.4}>{text}</Text>
    );
  }
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (const r of ranges) {
    if (r.start < from) continue; // overlapping word matches
    if (r.start > from) parts.push(text.slice(from, r.start));
    parts.push(
      <Text key={r.start} style={item.arabic
        ? { color: highlight, backgroundColor: highlightBg }
        : { color: highlight, fontWeight: '700' }}>
        {text.slice(r.start, r.end)}
      </Text>,
    );
    from = r.end;
  }
  if (from < text.length) parts.push(text.slice(from));
  return (
    <Text style={baseStyle} maxFontSizeMultiplier={item.arabic ? 1.25 : 1.4}>{parts}</Text>
  );
}

const SurahRow = memo(function SurahRow({ item, last, lastReadAyah, animate, delay, onPress, onPlay }: {
  item: SurahMeta; last: boolean; lastReadAyah: number | null;
  animate: boolean; delay: number; onPress: (n: number) => void; onPlay: (n: number) => void;
}) {
  const colors = useColors();
  const isLastRead = lastReadAyah !== null;
  const row = (
    <Pressable onPress={() => onPress(item.number)} accessibilityRole="button"
      accessibilityLabel={`Surah ${item.englishName}${isLastRead ? `, last read ayah ${lastReadAyah}` : ''}`}
      style={({ pressed }) => [
        s.row,
        isLastRead && { backgroundColor: colors.primarySoft },
        pressed && { backgroundColor: colors.pressed },
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
      ]}>
      <Medallion n={item.number} active={isLastRead} />
      <View style={s.nameCol}>
        <View style={s.nameLine}>
          <Text style={[s.name, { color: colors.text }]} numberOfLines={1}
            adjustsFontSizeToFit minimumFontScale={0.85}
            maxFontSizeMultiplier={1.3}>{item.englishName}</Text>
          {isLastRead && (
            <View style={[s.lastReadPill, { backgroundColor: colors.surface }]}>
              <Text style={[s.lastReadText, { color: colors.primary }]} numberOfLines={1}
                adjustsFontSizeToFit minimumFontScale={0.8}
                maxFontSizeMultiplier={1.2}>
                Last read · {lastReadAyah}
              </Text>
            </View>
          )}
        </View>
        <Text style={[s.meta, { color: colors.muted }]} numberOfLines={1}
          adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.3}>
          {item.englishNameTranslation}
        </Text>
      </View>
      <View style={s.arabicCol}>
        <Text style={[arabicText(25), s.arabicName, { color: colors.text }]} numberOfLines={1}
          adjustsFontSizeToFit minimumFontScale={0.68}
          maxFontSizeMultiplier={1.2}>
          {item.name}
        </Text>
        <Text style={[s.metaRight, { color: colors.muted }]} numberOfLines={1}
          adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.3}>
          {revelationLabel(item.revelationType)} · {item.numberOfAyahs} ayahs
        </Text>
      </View>
      <Pressable onPress={() => onPlay(item.number)} hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`Play whole surah ${item.englishName}`}
        style={({ pressed }) => [s.rowPlay,
          { backgroundColor: colors.primarySoft }, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
        <Icon name="play.fill" size={17} color={colors.primary} weight="semibold" />
      </Pressable>
    </Pressable>
  );
  return animate ? <FadeIn delay={delay}>{row}</FadeIn> : row;
});

const SearchRow = memo(function SearchRow({ item, last, query, onPress }: {
  item: SearchMatch; last: boolean; query: string; onPress: (m: SearchMatch) => void;
}) {
  const colors = useColors();
  const meta = [
    item.page ? `Page ${item.page}` : null,
    item.juz ? `Juz ${item.juz}` : null,
  ].filter(Boolean).join(' · ');
  return (
    <Pressable onPress={() => onPress(item)} accessibilityRole="button"
      accessibilityLabel={`${item.surahName}, verse ${item.surahNumber}:${item.numberInSurah}${item.page ? `, page ${item.page}` : ''}. ${item.text}`}
      accessibilityHint="Opens this verse in the reader"
      style={({ pressed }) => [
        s.match,
        pressed && { backgroundColor: colors.pressed },
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
      ]}>
      <View style={s.matchHead}>
        <View style={[s.versePill, { backgroundColor: colors.primarySoft }]}>
          <Text style={[s.verseKey, { color: colors.primary }]}>
            {item.surahNumber}:{item.numberInSurah}
          </Text>
        </View>
        <Text style={[s.matchRef, { color: colors.text }]} numberOfLines={1}
          maxFontSizeMultiplier={1.3}>
          {item.surahName}
          {meta ? <Text style={{ color: colors.muted }}>{`  ·  ${meta}`}</Text> : null}
        </Text>
        <Icon name="chevron.right" size={13} color={colors.muted} weight="semibold" />
      </View>
      <Highlighted item={item} query={query} color={colors.text}
        highlight={colors.primary} highlightBg={colors.primarySoft} />
    </Pressable>
  );
});

function Quran() {
  const { colors, settings, lastRead } = useStore();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Seed from bundled metadata: the full 114-surah list is on
  // screen on the first frame, no skeleton. fetchSurahs() below
  // only refreshes it in the background.
  const [surahs, setSurahs] = useState<SurahMeta[]>(BUNDLED_SURAHS);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'surah' | 'juz' | 'search'>('surah');
  const [juz, setJuz] = useState<number | null>(null);
  const [juzSurahs, setJuzSurahs] = useState<number[]>([]);
  const [juzError, setJuzError] = useState(false);
  const [juzLoading, setJuzLoading] = useState(false);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [matchTotal, setMatchTotal] = useState(0);
  // The query the on-screen results actually answer. While a new
  // query debounces, the previous results stay up — highlighted for
  // their own query, never the half-typed one.
  const [resultQuery, setResultQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(SEARCH_PAGE);
  const [searchDegraded, setSearchDegraded] = useState(false);
  const [searchPhase, setSearchPhase] = useState<SearchPhase | null>(null);
  // Offline Arabic text: unknown until the on-disk check lands, so
  // the status row never flashes the wrong state.
  const [indexState, setIndexState] =
    useState<'unknown' | 'ready' | 'absent' | 'downloading' | 'failed'>('unknown');
  const indexReadyRef = useRef(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [searchNonce, setSearchNonce] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Entrance stagger only for the first screenful, once — never on scroll/filter.
  // Starts at mount (the seed renders immediately), so the
  // background refresh cannot replay it late.
  const entranceUntil = useRef(Date.now() + 900);

  const loadSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setError(null);
    try {
      const list = await fetchSurahs();
      if (seq !== loadSeqRef.current) return; // a newer retry won
      // Keep the seeded rows (and their identity, so memoised rows
      // do not all re-render) when the refresh matches them.
      setSurahs(prev => (prev.length === list.length && prev.every((s, i) =>
        s.number === list[i].number && s.name === list[i].name
        && s.englishName === list[i].englishName
        && s.englishNameTranslation === list[i].englishNameTranslation
        && s.revelationType === list[i].revelationType
        && s.numberOfAyahs === list[i].numberOfAyahs) ? prev : list));
    } catch {
      // The bundled seed is real metadata, so a failed refresh is
      // not an error state — the list on screen stays correct.
      if (seq === loadSeqRef.current) setLoading(false);
    } finally { if (seq === loadSeqRef.current) setLoading(false); }
  }, []);
  // Freeze-thaw guard: react-freeze disconnects/reconnects a hidden
  // tab's effects, so an unguarded effect re-ran fetchSurahs (and
  // its setState wave) on EVERY return to this tab — part of the
  // Android tab-switch hang. load has no inputs (stable identity),
  // so it runs once; the ErrorBox retry calls load() directly and
  // still works.
  const ranForRef = useRef<unknown>(null);
  useEffect(() => {
    if (ranForRef.current === load) return;
    ranForRef.current = load;
    load();
  }, [load]);

  // Reload on focus / entering search mode, not just mount: Clear
  // All Data (More tab) deletes the stored list, and a stale
  // in-memory copy would resurrect it on the next remembered
  // search. But only when recents can actually show (search mode),
  // and only setState when the stored list really changed: the
  // old version did AsyncStorage + JSON.parse + an unconditional
  // setRecentSearches(new array) on every focus, re-rendering the
  // whole tab during the switch even in surah mode.
  // recentKeyRef mirrors the current list (kept in sync by every
  // local write below, so the comparison is against what's really
  // on screen — otherwise a locally remembered search followed by
  // Clear All Data could compare equal to a stale key and the
  // deleted list would survive).
  const recentKeyRef = useRef(JSON.stringify([] as string[]));
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const loadRecentSearches = useCallback(() => {
    const keyAtStart = recentKeyRef.current;
    AsyncStorage.getItem('alqiraa:recentSearches')
      .then(raw => {
        // A local write landed while reading: it is newer than
        // this snapshot, so don't overwrite it.
        if (recentKeyRef.current !== keyAtStart) return;
        let next: string[] = [];
        if (raw) {
          const parsed = JSON.parse(raw);
          // Never trust storage shape: a corrupt/non-array value
          // used to crash the recent-searches row on .map.
          next = Array.isArray(parsed)
            ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 8)
            : [];
        }
        const key = JSON.stringify(next);
        if (key === recentKeyRef.current) return;
        recentKeyRef.current = key;
        setRecentSearches(next);
      })
      .catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => {
    if (modeRef.current === 'search') loadRecentSearches();
  }, [loadRecentSearches]));

  const rememberSearch = useCallback((q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 3) return;
    setRecentSearches(prev => {
      const next = [trimmed, ...prev.filter(x => x.toLowerCase() !== trimmed.toLowerCase())].slice(0, 8);
      recentKeyRef.current = JSON.stringify(next);
      AsyncStorage.setItem('alqiraa:recentSearches', JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const removeRecent = useCallback((q: string) => {
    haptic('selection');
    setRecentSearches(prev => {
      const next = prev.filter(x => x !== q);
      recentKeyRef.current = JSON.stringify(next);
      AsyncStorage.setItem('alqiraa:recentSearches', JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  useEffect(() => {
    let alive = true;
    isArabicSearchReady()
      .then(ready => {
        if (!alive) return;
        indexReadyRef.current = ready;
        setIndexState(prev => (prev === 'downloading' ? prev : ready ? 'ready' : 'absent'));
      })
      .catch(() => { if (alive) setIndexState(prev => (prev === 'unknown' ? 'absent' : prev)); });
    return () => { alive = false; };
  }, []);

  /** Explicit one-time download of the Arabic text. Also the retry
   *  path after a degraded (online exact-match) Arabic search. */
  const enableOfflineArabic = useCallback(async (research = false) => {
    if (indexReadyRef.current) { if (research) setSearchNonce(n => n + 1); return; }
    haptic('selection');
    setIndexState('downloading');
    try {
      await downloadArabicSearchIndex();
      indexReadyRef.current = true;
      setIndexState('ready');
      if (research) setSearchNonce(n => n + 1);
    } catch {
      setIndexState('failed');
    }
  }, []);

  const reference = useMemo(
    () => parseReference(query, surahs), [query, surahs]);
  const pageJump = useMemo(() => {
    const m = query.trim().match(/^page\s*(\d{1,3})$/i);
    if (!m) return null;
    const page = Number(m[1]);
    return page >= 1 && page <= 604 ? page : null;
  }, [query]);

  useEffect(() => {
    if (mode !== 'search' || query.trim().length < 3 || reference || pageJump) {
      // Clearing `searching` here matters: deleting back under 3
      // characters mid-flight cancelled the fetch, whose finally
      // then never cleared it — a skeleton that never resolves.
      setMatches([]); setMatchTotal(0); setResultQuery('');
      setVisibleCount(SEARCH_PAGE); setSearchDegraded(false);
      setSearchPhase(null); setSearchError(false); setSearching(false); return;
    }
    let cancelled = false;
    const trimmed = query.trim();
    // On-device Arabic search is instant, so it can answer almost as
    // fast as typing; anything that may hit the network (or trigger
    // the one-time Arabic download) waits for a pause first.
    setSearching(true); setSearchPhase('searching');
    const delay = isArabicQuery(trimmed) && indexReadyRef.current ? 150 : 500;
    const id = setTimeout(async () => {
      setSearching(true); setSearchError(false); setSearchPhase('searching');
      try {
        const result = await searchQuran(trimmed, settings.translation, {
          onPhase: phase => {
            if (cancelled) return;
            setSearchPhase(phase);
            if (phase === 'downloading-arabic') setIndexState('downloading');
          },
        });
        if (cancelled) return; // a newer query superseded this one
        setMatches(result.matches);
        setMatchTotal(result.total);
        setResultQuery(trimmed);
        setVisibleCount(SEARCH_PAGE);
        setSearchDegraded(!!result.degraded);
        if (result.source === 'offline-arabic') {
          indexReadyRef.current = true;
          setIndexState('ready');
        } else if (result.degraded) {
          setIndexState('failed');
        }
      } catch {
        if (cancelled) return;
        // Offline is not "no matches" — say so calmly, offer retry.
        // Previous results stay on screen (still labelled by their
        // own resultQuery); only a first, empty search shows the
        // error box instead of blanking to a skeleton.
        setSearchError(true);
        if (isArabicQuery(trimmed) && !indexReadyRef.current) setIndexState('failed');
      } finally {
        if (!cancelled) { setSearching(false); setSearchPhase(null); }
      }
    }, delay);
    return () => { cancelled = true; clearTimeout(id); };
  }, [query, mode, settings.translation, reference, pageJump, searchNonce]);

  const visibleMatches = useMemo(
    () => matches.slice(0, visibleCount), [matches, visibleCount]);
  const loadMoreMatches = useCallback(() => {
    setVisibleCount(c => (c >= matches.length ? c : Math.min(c + SEARCH_PAGE, matches.length)));
  }, [matches.length]);

  // Forgiving surah search: typos and transliteration variants
  // ("kaf", "yasin", "baqarah") rank their surah first instead of
  // returning nothing. Exact hits keep mushaf order.
  const surahNames = useCallback((s: SurahMeta) => [
    s.englishName, s.englishNameTranslation, s.name,
    ...(SURAH_ALIASES[s.number] ?? []),
  ], []);
  const visible = useMemo(() => {
    const q = query.trim();
    const inJuz = surahs.filter(s =>
      juz === null || juzSurahs.length === 0 || juzSurahs.includes(s.number));
    if (mode === 'search' || q === '') return inJuz;
    const byNumber = inJuz.filter(s => String(s.number) === q);
    if (byNumber.length) return byNumber;
    return fuzzyRank(q, inJuz, surahNames).map(h => h.item);
  }, [surahs, query, juz, juzSurahs, mode, surahNames]);
  const suggestion = useMemo(() => {
    const q = query.trim();
    if (mode === 'search' || q.length < 3 || reference || pageJump) return null;
    const top = didYouMean(q, surahs, surahNames);
    return top && visible[0]?.number === top.number ? top : null;
  }, [query, mode, reference, pageJump, surahs, surahNames, visible]);

  const juzSeqRef = useRef(0);
  const juzCacheRef = useRef(new Map<number, number[]>());
  const pickJuz = useCallback(async (j: number | null) => {
    const seq = ++juzSeqRef.current;
    setJuz(j); setJuzError(false);
    if (!j) { setJuzSurahs([]); setJuzLoading(false); return; }
    const cached = juzCacheRef.current.get(j);
    if (cached) { setJuzSurahs(cached); setJuzLoading(false); return; }
    // Optimistic: keep the list already on screen while this juz
    // loads instead of clearing it, which flashed all 114 surahs.
    // The subtitle withholds the count until the real list lands.
    setJuzLoading(true);
    try {
      const list = await fetchJuzSurahs(j);
      juzCacheRef.current.set(j, list);
      // Rapid chip taps: only the last pick may land, otherwise a
      // slow earlier juz overwrites the one on screen.
      if (seq !== juzSeqRef.current) return;
      setJuzSurahs(list);
    } catch {
      if (seq !== juzSeqRef.current) return;
      // Offline with no cache: fall back to the full list, say why.
      setJuzSurahs([]); setJuzError(true);
    } finally {
      if (seq === juzSeqRef.current) setJuzLoading(false);
    }
  }, []);

  // Double-taps used to push the reader twice (two stacked copies,
  // audio in both). Dedupe only a repeat of the same destination
  // (query string aside, so open-vs-play on one surah also counts)
  // inside a short window — a different destination, or the same
  // one after coming straight back, navigates instantly instead of
  // waiting out a blanket 900ms lock.
  const navRef = useRef({ dest: '', at: 0 });
  const navOnce = useCallback((route: string) => {
    const dest = route.split('?')[0];
    const now = Date.now();
    if (dest === navRef.current.dest && now - navRef.current.at < 400) return;
    navRef.current = { dest, at: now };
    router.push(route as any);
  }, [router]);
  const openSurah = useCallback((n: number) => {
    haptic();
    navOnce(`/surah/${n}`);
  }, [navOnce]);
  const playSurah = useCallback((n: number) => {
    haptic();
    // In-app play tap: record intent so the reader honours
    // autoplay. A bare deep link with autoplay=1 lands paused.
    markAutoplayIntent(`surah:${n}`);
    navOnce(`/surah/${n}?autoplay=1`);
  }, [navOnce]);
  const [pageJumping, setPageJumping] = useState(false);
  const [pageError, setPageError] = useState(false);
  const pageJumpingRef = useRef(false);
  const openPage = useCallback(async () => {
    if (!pageJump || pageJumpingRef.current) return;
    haptic(); pageJumpingRef.current = true; setPageJumping(true); setPageError(false);
    try {
      const start = await fetchPageStart(pageJump);
      rememberSearch(query);
      navOnce(`/surah/${start.surah}?ayah=${start.ayah}`);
    } catch { setPageError(true); }
    finally { pageJumpingRef.current = false; setPageJumping(false); }
  }, [pageJump, navOnce, query, rememberSearch]);
  const openMatch = useCallback((m: SearchMatch) => {
    haptic();
    rememberSearch(query);
    navOnce(`/surah/${m.surahNumber}?ayah=${m.numberInSurah}`);
  }, [navOnce, query, rememberSearch]);
  const openReference = useCallback(() => {
    if (!reference) return;
    haptic();
    rememberSearch(query);
    navOnce(`/surah/${reference.surah}?ayah=${reference.ayah}`);
  }, [reference, query, rememberSearch, navOnce]);

  const totalAyahs = useMemo(
    () => surahs.reduce((sum, x) => sum + x.numberOfAyahs, 0), [surahs]);
  const sub = mode === 'search'
    ? (pageJump
      ? `Mushaf page ${pageJump} of 604`
      : reference
      ? `Jump to ${reference.surahName} ${reference.surah}:${reference.ayah}`
      : matchTotal && resultQuery === query.trim()
        ? `${matchTotal.toLocaleString()} matching ${matchTotal === 1 ? 'verse' : 'verses'}${matchTotal > visibleMatches.length ? ` · showing ${visibleMatches.length.toLocaleString()}` : ''}`
        : 'Search every verse, or jump with 2:255 / Al-Kahf 10')
    : mode === 'juz' && juz
      ? (juzLoading ? `Juz ${juz}` : `Juz ${juz} · ${visible.length} surahs`)
      : surahs.length
        ? `114 surahs · ${totalAyahs.toLocaleString()} ayahs · 30 juz`
        : '114 surahs';

  const renderSurah = useCallback(({ item, index }: { item: SurahMeta; index: number }) => (
    <SurahRow item={item} last={index === visible.length - 1}
      lastReadAyah={lastRead?.surah === item.number ? lastRead.ayah : null}
      animate={index < 9 && Date.now() < entranceUntil.current}
      delay={Math.min(index, 8) * 35}
      onPress={openSurah} onPlay={playSurah} />
  ), [visible.length, lastRead, openSurah, playSurah]);

  const renderMatch = useCallback(({ item, index }: { item: SearchMatch; index: number }) => (
    <SearchRow item={item}
      last={index === visibleMatches.length - 1 && visibleCount >= matches.length}
      query={resultQuery} onPress={openMatch} />
  ), [visibleMatches.length, visibleCount, matches.length, resultQuery, openMatch]);

  const renderSearchFooter = useCallback(() => {
    if (matches.length <= SEARCH_PAGE) return null;
    if (visibleCount < matches.length) {
      return (
        <Pressable onPress={loadMoreMatches} accessibilityRole="button"
          accessibilityLabel={`Show more results, showing ${visibleCount} of ${matches.length}`}
          style={({ pressed }) => [s.loadMore, pressed && { backgroundColor: colors.pressed }]}>
          <Text style={{ color: colors.primary, ...type.callout, fontWeight: '700' }}>
            Show more results
          </Text>
          <Text style={{ color: colors.muted, ...type.footnote, marginTop: 2 }}>
            Showing {visibleCount.toLocaleString()} of {matches.length.toLocaleString()}
          </Text>
        </Pressable>
      );
    }
    return (
      <Text accessibilityLiveRegion="polite"
        style={[s.allShown, { color: colors.muted }]}>
        All {matches.length.toLocaleString()} results shown
      </Text>
    );
  }, [matches.length, visibleCount, loadMoreMatches, colors]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 12 }}>
      <Header title="Quran" sub={sub} right={(
        <PressScale onPress={() => navOnce('/downloads')} haptic="selection"
          accessibilityLabel="Downloads and library" style={[s.headerBtn, { backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}>
          <Icon name="arrow.down.circle" size={22} color={colors.primary} weight="semibold" />
        </PressScale>
      )} />
      <Segmented
        options={[
          { key: 'surah', label: 'Surah' },
          { key: 'juz', label: 'Juz' },
          { key: 'search', label: 'Search' },
        ]}
        value={mode}
        onChange={m => {
          setMode(m);
          if (m !== 'juz') pickJuz(null);
          // Focus reloads are skipped outside search mode, so
          // refresh recents on entry (no-op setState if unchanged).
          if (m === 'search') loadRecentSearches();
        }}
      />
      <View style={{ height: space.lg }} />
      <SearchField value={query} onChangeText={q => { setQuery(q); setPageError(false); }}
        placeholder={mode === 'search' ? 'Search, or jump: 2:255 · page 293' : 'Search surah, or jump: 2:255 · page 293'} />
      {!!suggestion && (
        <Pressable onPress={() => openSurah(suggestion.number)} accessibilityRole="button"
          accessibilityLabel={`Did you mean Surah ${suggestion.englishName}? Tap to open`}
          style={({ pressed }) => [s.indexRow, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
          <Icon name="sparkles" size={15} color={colors.primary} weight="semibold" />
          <Text style={{ color: colors.muted, ...type.footnote }}>
            Did you mean{' '}
            <Text style={{ color: colors.primary, fontWeight: '700' }}>
              Surah {suggestion.englishName}
            </Text>
            ? Tap to open
          </Text>
        </Pressable>
      )}

      {/* Hidden while degraded: the results banner / empty state
          already carries that message with its own retry. */}
      {mode === 'search' && !reference && !pageJump && !searchDegraded
        && (query.trim() === '' || isArabicQuery(query)) && indexState !== 'unknown' && (
        indexState === 'ready' ? (
          <View style={s.indexRow} accessibilityLiveRegion="polite">
            <Icon name="checkmark.circle.fill" size={15} color={colors.primary} weight="semibold" />
            <Text style={{ color: colors.muted, ...type.footnote, flex: 1 }}>
              Arabic search works offline — diacritics optional
            </Text>
          </View>
        ) : indexState === 'downloading' ? (
          <View style={s.indexRow} accessibilityLiveRegion="polite">
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={{ color: colors.muted, ...type.footnote, flex: 1 }}>
              Downloading the Arabic text for offline search…
            </Text>
          </View>
        ) : (
          <Pressable onPress={() => enableOfflineArabic()} accessibilityRole="button"
            accessibilityLabel={indexState === 'failed'
              ? 'Arabic text could not download. Try again'
              : 'Enable offline Arabic search'}
            accessibilityHint="Downloads the Arabic text once, then Arabic search works offline without diacritics"
            style={({ pressed }) => [
              s.indexCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
              pressed && { backgroundColor: colors.pressed },
            ]}>
            <Icon name={indexState === 'failed' ? 'wifi.slash' : 'arrow.down.circle'}
              size={22} color={colors.primary} weight="semibold" />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, ...type.callout, fontWeight: '700' }}>
                {indexState === 'failed'
                  ? 'Arabic text could not download'
                  : 'Enable offline Arabic search'}
              </Text>
              <Text style={{ color: colors.muted, ...type.footnote, marginTop: 2, lineHeight: 18 }}>
                {indexState === 'failed'
                  ? 'Tap to try again. Online search still works in the meantime.'
                  : 'One-time download of the Arabic text. Then search without diacritics, even offline.'}
              </Text>
            </View>
            <Icon name="chevron.right" size={14} color={colors.muted} weight="semibold" />
          </Pressable>
        )
      )}

      {mode === 'juz' && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.juzRow}
          contentContainerStyle={{ paddingHorizontal: space.gutter, gap: space.md, paddingVertical: space.sm }}>
          {[null, ...Array.from({ length: 30 }, (_, i) => i + 1)].map(j => {
            const active = juz === j;
            return (
              <PressScale key={String(j)} onPress={() => pickJuz(j)} haptic="selection"
                hitSlop={{ top: 4, bottom: 4 }} selected={active}
                accessibilityLabel={j === null ? 'All juz' : `Juz ${j}`}
                style={[s.juzChip,
                  active
                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                    : { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[s.juzChipText,
                  { color: active ? colors.onPrimary : colors.text }]}>
                  {j === null ? 'All' : j}
                </Text>
              </PressScale>
            );
          })}
        </ScrollView>
      )}
      {mode === 'juz' && juzLoading && juz !== null && (
        <Text accessibilityLiveRegion="polite"
          style={{ color: colors.muted, ...type.footnote, paddingHorizontal: space.gutter, marginTop: space.sm }}>
          Loading Juz {juz}…
        </Text>
      )}
      {mode === 'juz' && juzError && (
        <Text style={{ color: colors.muted, ...type.footnote, paddingHorizontal: space.gutter, marginTop: space.sm }}>
          Juz lists need a connection the first time. Showing all surahs for now.
        </Text>
      )}

      {!!reference && (
        <Pressable onPress={openReference} accessibilityRole="button"
          accessibilityLabel={`Jump to ${reference.surahName} ayah ${reference.ayah}`}
          style={({ pressed }) => [
            s.refCard,
            { backgroundColor: colors.primarySoft, borderColor: colors.border },
            pressed && { backgroundColor: 'rgba(127,127,127,0.16)' },
          ]}>
          <View style={[s.versePill, { backgroundColor: colors.primary }]}>
            <Text style={[s.verseKey, { color: colors.onPrimary }]}>
              {reference.surah}:{reference.ayah}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, ...type.callout, fontWeight: '700' }}>
              {reference.surahName} · Ayah {reference.ayah}
            </Text>
            <Text style={{ color: colors.muted, ...type.footnote, marginTop: 2 }}>
              Tap to jump straight there
            </Text>
          </View>
          <Icon name="arrow.right.circle.fill" size={22} color={colors.primary} weight="semibold" />
        </Pressable>
      )}

      {!!pageJump && (
        <Pressable onPress={openPage} accessibilityRole="button"
          accessibilityLabel={`Go to mushaf page ${pageJump}`}
          style={({ pressed }) => [
            s.refCard,
            { backgroundColor: colors.primarySoft, borderColor: colors.border },
            pressed && { backgroundColor: 'rgba(127,127,127,0.16)' },
          ]}>
          <View style={[s.versePill, { backgroundColor: colors.primary }]}>
            <Text style={[s.verseKey, { color: colors.onPrimary }]}>Page {pageJump}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, ...type.callout, fontWeight: '700' }}>
              Mushaf page {pageJump} of 604
            </Text>
            <Text style={{ color: colors.muted, ...type.footnote, marginTop: 2 }}>
              {pageJumping ? 'Opening…'
                : pageError ? 'That page could not load just now — check your connection and tap to retry'
                : 'Tap to open this page'}
            </Text>
          </View>
          <Icon name="book.pages.fill" size={22} color={colors.primary} weight="semibold" />
        </Pressable>
      )}

      {mode === 'search' && query.trim() === '' && recentSearches.length === 0 && (
        <View style={s.recentWrap}>
          <Text style={[s.recentTitle, { color: colors.muted }]}>Try</Text>
          <View style={s.recentChips}>
            {SEARCH_SUGGESTIONS.map(q => (
              <Pressable key={q} onPress={() => { haptic('selection'); setQuery(q); }}
                hitSlop={{ top: 2, bottom: 2 }}
                accessibilityRole="button" accessibilityLabel={`Try ${q}`}
                style={({ pressed }) => [
                  s.recentChip,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && { backgroundColor: colors.pressed },
                ]}>
                <Icon name="magnifyingglass" size={13} color={colors.muted} weight="medium" />
                <Text style={{ color: colors.text, fontSize: 14, lineHeight: 19, fontWeight: '500' }} numberOfLines={1}>{q}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {mode === 'search' && query.trim() === '' && recentSearches.length > 0 && (
        <View style={s.recentWrap}>
          <View style={s.recentHead}>
            <Text style={[s.recentTitle, { color: colors.muted }]}>Recent searches</Text>
            <Pressable
              onPress={() => {
                haptic('selection');
                recentKeyRef.current = JSON.stringify([]);
                setRecentSearches([]);
                AsyncStorage.removeItem('alqiraa:recentSearches').catch(() => {});
              }}
              accessibilityRole="button" accessibilityLabel="Clear recent searches" hitSlop={8}
              style={({ pressed }) => pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }}>
              <Text style={{ color: colors.primary, ...type.footnote, fontWeight: '600' }}>Clear</Text>
            </Pressable>
          </View>
          <View style={s.recentChips}>
            {recentSearches.map(q => (
              <Pressable key={q} onPress={() => { haptic('selection'); setQuery(q); }}
                onLongPress={() => removeRecent(q)}
                hitSlop={{ top: 2, bottom: 2 }}
                accessibilityRole="button" accessibilityLabel={`Search ${q} again`}
                accessibilityHint="Long press to remove from recent searches"
                style={({ pressed }) => [
                  s.recentChip,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && { backgroundColor: colors.pressed },
                ]}>
                <Icon name="clock.arrow.circlepath" size={13} color={colors.muted} weight="medium" />
                <Text style={{ color: colors.text, fontSize: 14, lineHeight: 19, fontWeight: '500' }} numberOfLines={1}>{q}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {!!lastRead && mode === 'surah' && query.trim() === '' && !loading && surahs.length > 0 && (
        <PressScale
          onPress={() => navOnce(`/surah/${lastRead.surah}?ayah=${lastRead.ayah}`)}
          haptic="light"
          accessibilityLabel={`Continue reading ${lastRead.surahName}, ayah ${lastRead.ayah}`}
          style={[s.continueCard, { backgroundColor: colors.primary, shadowColor: colors.primary }]}>
          <View style={s.continueIcon}>
            <Icon name="book.fill" size={20} color={colors.onPrimary} weight="semibold" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[s.continueKicker, { color: colors.onPrimary }]} maxFontSizeMultiplier={1.3}>
              Continue reading
            </Text>
            <Text style={[s.continueTitle, { color: colors.onPrimary }]} numberOfLines={1}
              maxFontSizeMultiplier={1.3}>
              {lastRead.surahName} · Ayah {lastRead.ayah}
            </Text>
          </View>
          <Icon name="chevron.right" size={16} color={colors.onPrimary} weight="semibold" />
        </PressScale>
      )}

      <View style={{ height: space.xl }} />
      {error && surahs.length === 0 && <ErrorBox message={error} onRetry={load} />}

      {mode === 'search' ? (
        reference || pageJump ? <View /> :
        searching && matches.length === 0 ? (
          <View>
            <Text accessibilityLiveRegion="polite"
              style={{ color: colors.muted, ...type.footnote, paddingHorizontal: space.gutter, marginBottom: space.md }}>
              {searchPhase === 'downloading-arabic'
                ? 'Downloading the Arabic text (one time), then searching…'
                : 'Searching…'}
            </Text>
            <SkeletonRows count={6} />
          </View>
        ) : searchError && matches.length === 0 ? (
          <ErrorBox
            message={isArabicQuery(query) && !indexReadyRef.current
              ? 'Arabic search needs a connection once to download the text, and it could not be reached just now. After that download it works offline. Surahs you have opened or downloaded still work offline.'
              : 'Search needs a connection, and it could not be reached just now. Arabic search works offline once its text has downloaded, and surahs you have opened or downloaded still work offline.'}
            onRetry={() => setSearchNonce(n => n + 1)} />
        ) : matches.length === 0 ? (
          <EmptyState icon="magnifyingglass"
            title={query.trim().length < 3 ? 'Search the Quran' : 'No matches'}
            message={query.trim().length < 3
              ? 'Type at least 3 characters to search the translation, search in Arabic (diacritics optional), or jump to a verse like 2:255 or Al-Kahf 10.'
              : searchDegraded
                ? 'No exact online matches. The Arabic text could not download, so undiacritised searches may miss verses — download it and search again.'
                : isArabicQuery(query)
                  ? 'No verses match that search. Arabic search ignores diacritics, so try a shorter word or a different spelling.'
                  : 'No verses match that search. Try a different word, or a reference like 18:10.'}
            actionLabel={searchDegraded && query.trim().length >= 3
              ? 'Download Arabic text'
              : query.trim().length >= 3 ? 'Clear search' : undefined}
            onAction={searchDegraded && query.trim().length >= 3
              ? () => enableOfflineArabic(true)
              : query.trim().length >= 3 ? () => setQuery('') : undefined} />
        ) : (
          <View style={[s.listCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {(searching || searchError) && (
              <Text accessibilityLiveRegion="polite"
                style={{ color: colors.muted, ...type.footnote, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm }}>
                {searching
                  ? (searchPhase === 'downloading-arabic'
                    ? 'Downloading the Arabic text (one time), then searching…'
                    : 'Searching…')
                  : 'Could not update just now — showing the previous results.'}
              </Text>
            )}
            {searchDegraded && (
              <Pressable onPress={() => enableOfflineArabic(true)} accessibilityRole="button"
                accessibilityLabel="These are online exact matches and may be incomplete. Download the Arabic text and search again"
                style={({ pressed }) => [
                  s.degradedBanner,
                  { backgroundColor: colors.primarySoft, borderBottomColor: colors.separator },
                  pressed && { backgroundColor: 'rgba(127,127,127,0.16)' },
                ]}>
                <Icon name="wifi.slash" size={16} color={colors.primary} weight="semibold" />
                <Text style={{ color: colors.text, ...type.footnote, lineHeight: 18, flex: 1 }}>
                  The Arabic text could not download, so these are online exact
                  matches and may be incomplete. Tap to download and search again.
                </Text>
              </Pressable>
            )}
            <FlatList data={visibleMatches}
              keyExtractor={m => `${m.surahNumber}:${m.numberInSurah}`}
              renderItem={renderMatch}
              onEndReached={loadMoreMatches} onEndReachedThreshold={0.5}
              ListFooterComponent={renderSearchFooter}
              initialNumToRender={10} maxToRenderPerBatch={6} windowSize={5}
              updateCellsBatchingPeriod={50}
              contentContainerStyle={{ paddingBottom: 148 }} />
          </View>
        )
      ) : loading ? (
        <SkeletonRows count={8} />
      ) : error && surahs.length === 0 ? (
        <View style={{ flex: 1 }} />
      ) : visible.length === 0 && !reference && !pageJump ? (
        <EmptyState icon="book.closed.fill" title="No surahs found"
          message="No surah matches that search — spelling does not need to be exact, so try how it sounds, an Arabic name, or a number from 1 to 114."
          actionLabel="Clear search" onAction={() => setQuery('')} />
      ) : visible.length === 0 ? (
        <View style={{ flex: 1 }} />
      ) : (
        <View style={[s.listCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {/* FlashList recycles row views: 114 surahs scroll at a
              locked 60fps with a fraction of FlatList's memory.
              drawDistance 300 (was 700): 700 mounted ~27 heavy
              SurahRows up front and on every thaw/tab return,
              which fed the Android tab-switch hang. 300 still
              pre-renders several rows past each edge — recycling
              keeps fast scrolls filled; only a hard fling on a
              slow phone might briefly show blank row space. */}
          <FlashList drawDistance={300} data={visible} keyExtractor={x => String(x.number)}
            contentContainerStyle={{ paddingBottom: 148 }}
            renderItem={renderSurah} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  // In-flow continue card (Quranly/Tarteel pattern): the one filled
  // surface on the screen, sitting in the reading flow with air
  // around it instead of floating over the list.
  continueCard: {
    flexDirection: 'row', alignItems: 'center', gap: space.lg,
    marginHorizontal: space.gutter, marginTop: space.xl,
    borderRadius: radius.xl, paddingHorizontal: space.xl, paddingVertical: space.lg,
    minHeight: 76,
    shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.22, shadowRadius: 16, elevation: 4,
  },
  continueIcon: {
    width: 44, height: 44, borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center', justifyContent: 'center',
  },
  continueKicker: { ...type.footnote, fontWeight: '600', opacity: 0.85 },
  continueTitle: { ...type.headline, fontSize: 18, lineHeight: 23, marginTop: 1, fontVariant: ['tabular-nums'] },
  headerBtn: {
    width: 44, height: 44, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  refCard: {
    flexDirection: 'row', alignItems: 'center', gap: space.lg,
    marginHorizontal: space.gutter, marginTop: space.lg, borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth, padding: space.xl, minHeight: 76,
  },
  recentWrap: { marginHorizontal: space.gutter, marginTop: space.xl },
  recentHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recentTitle: { ...type.caption, letterSpacing: 0.6, textTransform: 'uppercase' },
  recentChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md },
  recentChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%',
    borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg, minHeight: 44,
  },
  juzRow: { maxHeight: 64, marginTop: space.lg },
  juzChip: {
    minWidth: 48, height: 44, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg,
  },
  juzChipText: { fontSize: 15, lineHeight: 19, fontWeight: '600', fontVariant: ['tabular-nums'] },
  // Inset grouped list (Athan Pro / Muslim Pro): one calm surface
  // inside the gutter with air below it, hairlines between rows.
  listCard: {
    flex: 1, marginHorizontal: space.gutter, marginBottom: space.lg,
    borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  rowPlay: {
    width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center',
    justifyContent: 'center', flexShrink: 0,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.md, height: ROW_H,
  },
  // Width budget (390pt phone): card 350 − row padding 24 −
  // medallion 44 − play 44 − gaps 36 = 202 for the two text columns.
  // The Arabic column is capped at 27% of the row (~88) and shrinks;
  // the name column flexes into everything left (~114; the longest
  // names shrink-to-fit slightly instead of ellipsising).
  // Before, the Arabic column had minWidth 86 and no shrink, so its
  // intrinsic width (~120 for سورة البقرة + meta) starved the name.
  nameCol: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { ...type.headline, fontSize: 17, flexShrink: 1 },
  // Pill yields before the name does when both compete for the line.
  lastReadPill: { borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 3, flexShrink: 4 },
  lastReadText: { ...type.caption, fontWeight: '700', fontVariant: ['tabular-nums'] },
  meta: { ...type.footnote, marginTop: 3 },
  arabicCol: {
    alignItems: 'flex-end', width: '27%', maxWidth: 120,
    flexShrink: 1, minWidth: 0,
  },
  arabicName: { lineHeight: 40, textAlign: 'right', marginTop: -4, width: '100%' },
  metaRight: {
    ...type.caption, fontWeight: '400', letterSpacing: 0, marginTop: -2,
    fontVariant: ['tabular-nums'], textAlign: 'right', width: '100%',
  },
  indexRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    marginHorizontal: space.gutter, marginTop: space.lg, minHeight: 28,
  },
  indexCard: {
    flexDirection: 'row', alignItems: 'center', gap: space.lg,
    marginHorizontal: space.gutter, marginTop: space.lg, borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth, padding: space.xl, minHeight: 76,
  },
  degradedBanner: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.lg, minHeight: 60,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  loadMore: {
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: space.gutter, paddingVertical: space.lg, minHeight: 64,
  },
  allShown: {
    ...type.footnote, textAlign: 'center',
    paddingHorizontal: space.gutter, paddingVertical: space.lg,
  },
  match: { paddingHorizontal: space.lg, paddingVertical: space.xl },
  matchHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  versePill: { borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 5 },
  verseKey: { ...type.caption, fontWeight: '700', fontVariant: ['tabular-nums'] },
  matchRef: { ...type.footnote, fontWeight: '600', flex: 1 },
  matchText: { ...type.callout, lineHeight: 24, marginTop: space.md },
  // arabicText() supplies family/size/line-height/RTL; only spacing here.
  matchArabic: { marginTop: space.sm },
});

// v52: real Android freeze for blurred tabs (see src/FreezeTab.tsx).
export default androidFrozen(Quran);
