import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  downloadArabicSearchIndex, fetchJuzSurahs, fetchPageStart, fetchSurahs,
  isArabicQuery, isArabicSearchReady, parseReference, searchQuran,
  SearchMatch, SearchPhase, SurahMeta,
} from '../../src/api';
import { useStore } from '../../src/store';
import { arabicText, EmptyState, ErrorBox, FadeIn, haptic, Header, Icon, Medallion, PressScale, SearchField, Segmented, SkeletonRows } from '../../src/ui';
import { radius, space, type } from '../../src/theme';

const revelationLabel = (t: string) => (t === 'Meccan' ? 'Makki' : t === 'Medinan' ? 'Madani' : t);
/** "Al-Kahf" / "al kahf" / "alkahf" are the same search. */
const normalise = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
const ROW_H = 72;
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
  const { colors } = useStore();
  const isLastRead = lastReadAyah !== null;
  const row = (
    <Pressable onPress={() => onPress(item.number)} accessibilityRole="button"
      accessibilityLabel={`Surah ${item.englishName}${isLastRead ? `, last read ayah ${lastReadAyah}` : ''}`}
      style={({ pressed }) => [
        s.row,
        pressed && { backgroundColor: isLastRead ? colors.primarySoft : colors.pressed },
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
      ]}>
      <Medallion n={item.number} active={isLastRead} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={s.nameLine}>
          <Text style={[s.name, { color: colors.text }]} numberOfLines={1}
            maxFontSizeMultiplier={1.3}>{item.englishName}</Text>
          {isLastRead && (
            <Text style={[s.lastReadText, { color: colors.primary }]} numberOfLines={1}
              maxFontSizeMultiplier={1.3}>
              Last read · {lastReadAyah}
            </Text>
          )}
        </View>
        <Text style={[s.meta, { color: colors.muted }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {item.englishNameTranslation}
        </Text>
      </View>
      <View style={s.arabicCol}>
        <Text style={[arabicText(23), s.arabicName, { color: colors.text }]} numberOfLines={1}
          maxFontSizeMultiplier={1.2}>
          {item.name}
        </Text>
        <Text style={[s.metaRight, { color: colors.muted }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {revelationLabel(item.revelationType)} · {item.numberOfAyahs} ayahs
        </Text>
      </View>
      <Pressable onPress={() => onPlay(item.number)} hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`Play whole surah ${item.englishName}`}
        style={({ pressed }) => [s.rowPlay,
          { backgroundColor: colors.primarySoft }, pressed && { opacity: 0.55 }]}>
        <Icon name="play.fill" size={16} color={colors.primary} weight="semibold" />
      </Pressable>
    </Pressable>
  );
  return animate ? <FadeIn delay={delay}>{row}</FadeIn> : row;
});

const SearchRow = memo(function SearchRow({ item, last, query, onPress }: {
  item: SearchMatch; last: boolean; query: string; onPress: (m: SearchMatch) => void;
}) {
  const { colors } = useStore();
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

export default function Quran() {
  const { colors, settings, lastRead } = useStore();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [surahs, setSurahs] = useState<SurahMeta[]>([]);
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
  const [loading, setLoading] = useState(true);
  // Entrance stagger only for the first screenful, once — never on scroll/filter.
  const entranceUntil = useRef(0);

  const loadSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true); setError(null);
    try {
      const list = await fetchSurahs();
      if (seq !== loadSeqRef.current) return; // a newer retry won
      setSurahs(list);
      if (!entranceUntil.current) entranceUntil.current = Date.now() + 900;
    } catch {
      if (seq === loadSeqRef.current) {
        setError('The surah list could not load just now. Surahs you have opened or downloaded still work offline.');
      }
    } finally { if (seq === loadSeqRef.current) setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    AsyncStorage.getItem('alqiraa:recentSearches')
      .then(raw => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        // Never trust storage shape: a corrupt/non-array value used
        // to crash the recent-searches row on .map.
        if (Array.isArray(parsed)) {
          setRecentSearches(parsed.filter((x): x is string => typeof x === 'string').slice(0, 8));
        }
      })
      .catch(() => {});
  }, []);

  const rememberSearch = useCallback((q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 3) return;
    setRecentSearches(prev => {
      const next = [trimmed, ...prev.filter(x => x.toLowerCase() !== trimmed.toLowerCase())].slice(0, 8);
      AsyncStorage.setItem('alqiraa:recentSearches', JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const removeRecent = useCallback((q: string) => {
    haptic('selection');
    setRecentSearches(prev => {
      const next = prev.filter(x => x !== q);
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
        setMatches([]); setMatchTotal(0); setResultQuery(trimmed);
        setSearchDegraded(false); setSearchError(true);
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

  const visible = useMemo(() => {
    const q = query.trim();
    const nq = normalise(q);
    return surahs.filter(s =>
      (juz === null || juzSurahs.length === 0 || juzSurahs.includes(s.number)) &&
      (mode === 'search' || q === '' ||
        (nq.length > 0 && (normalise(s.englishName).includes(nq) ||
          normalise(s.englishNameTranslation).includes(nq))) ||
        s.name.includes(q) ||
        String(s.number) === q));
  }, [surahs, query, juz, juzSurahs, mode]);

  const juzSeqRef = useRef(0);
  const pickJuz = useCallback(async (j: number | null) => {
    const seq = ++juzSeqRef.current;
    setJuz(j); setJuzError(false); setJuzSurahs([]);
    if (!j) { setJuzSurahs([]); setJuzLoading(false); return; }
    setJuzLoading(true);
    try {
      const list = await fetchJuzSurahs(j);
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
  // audio in both). One navigation per 900ms window.
  const navAtRef = useRef(0);
  const navOnce = useCallback((route: string) => {
    const now = Date.now();
    if (now - navAtRef.current < 900) return;
    navAtRef.current = now;
    router.push(route as any);
  }, [router]);
  const openSurah = useCallback((n: number) => {
    haptic();
    navOnce(`/surah/${n}`);
  }, [navOnce]);
  const playSurah = useCallback((n: number) => {
    haptic();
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
      ? `Juz ${juz} · ${visible.length} surahs`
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
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 8 }}>
      <Header title="Quran" sub={sub} right={(
        <PressScale onPress={() => navOnce('/downloads')} haptic="selection"
          accessibilityLabel="Downloads and library" style={s.headerBtn}>
          <Icon name="arrow.down.circle" size={23} color={colors.primary} weight="regular" />
        </PressScale>
      )} />
      <Segmented
        options={[
          { key: 'surah', label: 'Surah' },
          { key: 'juz', label: 'Juz' },
          { key: 'search', label: 'Search' },
        ]}
        value={mode}
        onChange={m => { setMode(m); if (m !== 'juz') pickJuz(null); }}
      />
      <View style={{ height: space.md }} />
      <SearchField value={query} onChangeText={q => { setQuery(q); setPageError(false); }}
        placeholder={mode === 'search' ? 'Search, or jump: 2:255 · page 293' : 'Search surah, or jump: 2:255 · page 293'} />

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
          contentContainerStyle={{ paddingHorizontal: space.gutter, gap: space.sm, paddingVertical: space.xs }}>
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
            pressed && { opacity: 0.75 },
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
            pressed && { opacity: 0.75 },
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
                setRecentSearches([]);
                AsyncStorage.removeItem('alqiraa:recentSearches').catch(() => {});
              }}
              accessibilityRole="button" accessibilityLabel="Clear recent searches" hitSlop={8}
              style={({ pressed }) => pressed && { opacity: 0.5 }}>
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

      <View style={{ height: space.lg }} />
      {error && surahs.length === 0 && <ErrorBox message={error} onRetry={load} />}

      {mode === 'search' ? (
        reference || pageJump ? <View /> :
        searching ? (
          <View>
            <Text accessibilityLiveRegion="polite"
              style={{ color: colors.muted, ...type.footnote, paddingHorizontal: space.gutter, marginBottom: space.md }}>
              {searchPhase === 'downloading-arabic'
                ? 'Downloading the Arabic text (one time), then searching…'
                : 'Searching…'}
            </Text>
            <SkeletonRows count={6} />
          </View>
        ) : searchError ? (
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
          <View style={[s.listCard, { backgroundColor: colors.surface }]}>
            {searchDegraded && (
              <Pressable onPress={() => enableOfflineArabic(true)} accessibilityRole="button"
                accessibilityLabel="These are online exact matches and may be incomplete. Download the Arabic text and search again"
                style={({ pressed }) => [
                  s.degradedBanner,
                  { backgroundColor: colors.primarySoft, borderBottomColor: colors.separator },
                  pressed && { opacity: 0.75 },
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
              initialNumToRender={10} maxToRenderPerBatch={10} windowSize={7}
              removeClippedSubviews updateCellsBatchingPeriod={50}
              contentContainerStyle={{ paddingBottom: space.xxl }} />
          </View>
        )
      ) : loading ? (
        <SkeletonRows count={8} />
      ) : error && surahs.length === 0 ? (
        <View style={{ flex: 1 }} />
      ) : visible.length === 0 && !reference && !pageJump ? (
        <EmptyState icon="book.closed.fill" title="No surahs found"
          message="No surah matches that search. Try a name, an Arabic name, or a number from 1 to 114."
          actionLabel="Clear search" onAction={() => setQuery('')} />
      ) : visible.length === 0 ? (
        <View style={{ flex: 1 }} />
      ) : (
        <View style={[s.listCard, { backgroundColor: colors.surface, opacity: juzLoading ? 0.45 : 1 }]}>
          <FlatList data={visible} keyExtractor={x => String(x.number)}
            contentContainerStyle={{ paddingBottom: lastRead ? insets.bottom + 168 : space.xxl }}
            renderItem={renderSurah}
            getItemLayout={(_, index) => ({ length: ROW_H, offset: ROW_H * index, index })}
            initialNumToRender={12} maxToRenderPerBatch={10} windowSize={9}
            removeClippedSubviews updateCellsBatchingPeriod={50} />
        </View>
      )}
      {!!lastRead && mode !== 'search' && (
        <PressScale
          onPress={() => navOnce(`/surah/${lastRead.surah}?ayah=${lastRead.ayah}`)}
          haptic="light"
          accessibilityLabel={`Continue reading ${lastRead.surahName}, ayah ${lastRead.ayah}`}
          style={[s.continuePill, {
            backgroundColor: colors.surface, borderColor: colors.separator,
            shadowColor: colors.shadow, bottom: insets.bottom + 84,
          }]}>
          <Icon name="book.fill" size={14} color={colors.primary} weight="semibold" />
          <Text style={[s.continuePillText, { color: colors.text }]} numberOfLines={1}>
            Continue · {lastRead.surahName} {lastRead.surah}:{lastRead.ayah}
          </Text>
        </PressScale>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  continuePill: {
    position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center',
    gap: space.sm, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg, paddingVertical: space.md, maxWidth: '88%', minHeight: 48,
    shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 16, elevation: 6,
  },
  continuePillText: { fontSize: 14, lineHeight: 19, fontWeight: '600', fontVariant: ['tabular-nums'], flexShrink: 1 },
  headerBtn: { alignItems: 'center', gap: space.xs, minWidth: 52, minHeight: 52, justifyContent: 'center' },
  refCard: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    marginHorizontal: space.gutter, marginTop: space.md, borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth, padding: space.lg, minHeight: 68,
  },
  recentWrap: { marginHorizontal: space.gutter, marginTop: space.lg },
  recentHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recentTitle: { ...type.caption, letterSpacing: 0.6, textTransform: 'uppercase' },
  recentChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  recentChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%',
    borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md, minHeight: 40,
  },
  juzRow: { maxHeight: 56, marginTop: space.md },
  juzChip: {
    minWidth: 44, height: 36, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg,
  },
  juzChipText: { fontSize: 14, lineHeight: 19, fontWeight: '600', fontVariant: ['tabular-nums'] },
  // Full-bleed hairline list (Quran.com): the surface fills to the
  // screen edges, rows inset to the 20pt gutter.
  listCard: { flex: 1 },
  rowPlay: {
    width: 40, height: 40, borderRadius: radius.pill, alignItems: 'center',
    justifyContent: 'center', marginLeft: space.xs,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.lg,
    paddingHorizontal: space.gutter, height: ROW_H,
  },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { ...type.callout, fontWeight: '600', flexShrink: 1 },
  lastReadText: { ...type.caption, fontWeight: '600', fontVariant: ['tabular-nums'], flexShrink: 1 },
  meta: { ...type.footnote, marginTop: 2 },
  arabicCol: { alignItems: 'flex-end', minWidth: 86 },
  arabicName: { lineHeight: 36, textAlign: 'right', marginTop: -4 },
  metaRight: { ...type.caption, fontWeight: '400', letterSpacing: 0, marginTop: -2, fontVariant: ['tabular-nums'] },
  indexRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    marginHorizontal: space.gutter, marginTop: space.md, minHeight: 24,
  },
  indexCard: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    marginHorizontal: space.gutter, marginTop: space.md, borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth, padding: space.lg, minHeight: 68,
  },
  degradedBanner: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.gutter, paddingVertical: space.md, minHeight: 52,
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
  match: { paddingHorizontal: space.gutter, paddingVertical: space.lg },
  matchHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  versePill: { borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: space.xs },
  verseKey: { ...type.caption, fontWeight: '700', fontVariant: ['tabular-nums'] },
  matchRef: { ...type.footnote, fontWeight: '600', flex: 1 },
  matchText: { ...type.subhead, lineHeight: 22, marginTop: space.sm },
  // arabicText() supplies family/size/line-height/RTL; only spacing here.
  matchArabic: { marginTop: space.xs },
});
