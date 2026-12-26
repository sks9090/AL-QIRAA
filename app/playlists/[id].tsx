import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput } from '../../src/TText';
import { Alert } from '../../src/alert';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share,
  StyleSheet, View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useStore } from '../../src/store';
import { deleteUserImage, persistCover } from '../../src/profilePhoto';
import {
  itemTitle, moveItem, newId, PLAYLIST_ICONS, PLAYLIST_PALETTES,
  playlistAyahCount, playlistDisplayTitle, surahArabic, surahName, visiblePlaylists,
  type Playlist, type PlaylistItem,
} from '../../src/playlists';
import { AYAH_COUNTS, itemMeta } from '../../src/queue';
import { BUNDLED_SURAHS } from '../../src/surahMeta';
import { fuzzyRank } from '../../src/fuzzy';
import { findReciter, RECITERS } from '../../src/reciters';
import { PlaylistCover } from '../../src/PlaylistCover';
import {
  arabicText, EmptyState, Group, haptic, Icon, IconTile, Medallion,
  PressScale, PrimaryButton, ReciterAvatar, RiseIn, Row, SearchField,
  SecondaryButton, SectionHeader,
} from '../../src/ui';
import { radius, space, type } from '../../src/theme';
import Reanimated, {
  Easing as REasing, Keyframe, LinearTransition, ReduceMotion,
  useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';

/** Queue rows glide to their new position on add/remove/reorder
 *  (Apple Music feel) instead of teleporting. */
const rowLayout = LinearTransition.springify()
  .damping(26).stiffness(320).mass(0.9).reduceMotion(ReduceMotion.System);
const rowEnter = new Keyframe({
  0: { transform: [{ translateY: 18 }] },
  100: { transform: [{ translateY: 0 }], easing: REasing.out(REasing.cubic) },
}).duration(320).reduceMotion(ReduceMotion.System);

/** Plus morphs into a checkmark when a surah is added — fixed
 *  32pt slot, icon-only motion, nothing else shifts. */
function AddBadge({ count, primary }: { count: number; primary: string }) {
  const pop = useSharedValue(1);
  const prev = useRef(count);
  useEffect(() => {
    if (count > prev.current) {
      pop.value = 0.6;
      pop.value = withSpring(1, { damping: 12, stiffness: 320, mass: 0.7 });
    }
    prev.current = count;
  }, [count, pop]);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  return (
    <Reanimated.View style={[{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }, anim]}>
      {count > 0
        ? <Icon name="checkmark.circle.fill" size={28} color={primary} solid />
        : <IconTile icon="plus" size={32} />}
    </Reanimated.View>
  );
}

/**
 * One user playlist, Apple Music style: big cover, native header,
 * Play / Shuffle, then the queue. Edit gives full free will —
 * title, description, picture, colour, icon, reciter, add/remove/
 * reorder surahs and ayah ranges. Every change saves instantly.
 */
export default function PlaylistDetail() {
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, settings, playlists, savePlaylist } = useStore();
  const [editing, setEditing] = useState(edit === '1');
  const [addOpen, setAddOpen] = useState(false);
  const [reciterOpen, setReciterOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [reciterQuery, setReciterQuery] = useState('');
  const [picking, setPicking] = useState(false);
  // Header title is a constant. Typed playlist text must NEVER reach
  // the native header: any title change makes iOS cross-fade old/new
  // titles (ghosting), even a one-time freeze/unfreeze swap.

  const playlist = visiblePlaylists(playlists).find(p => p.id === id);
  // Local draft is authoritative while typing. The inputs render
  // the draft, never the store value, so no save/sync/hydration
  // round-trip can overwrite a keystroke (the old controlled
  // value + sanitize fallback reset the name to "My Playlist"
  // the instant it was deleted). Draft re-syncs from the store
  // only when switching playlist or when not focused.
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [descDraft, setDescDraft] = useState<string | null>(null);
  const titleFocused = useRef(false);
  const descFocused = useRef(false);
  useEffect(() => { setTitleDraft(null); setDescDraft(null); }, [id]);
  useEffect(() => {
    if (!titleFocused.current) setTitleDraft(null);
    if (!descFocused.current) setDescDraft(null);
  }, [playlist?.id, editing]);
  const reciter = playlist?.reciterId
    ? findReciter(playlist.reciterId) : findReciter(settings.reciter);

  // Modal lists (114 surahs / every reciter) are only computed and
  // rendered while their modal is open — a closed Modal still
  // evaluates its children, so ungated lists taxed every render of
  // this screen, including each keystroke in the title field.
  const shownSurahs = useMemo(() => (!addOpen ? []
    : query.trim()
      ? fuzzyRank(query, BUNDLED_SURAHS,
        s => [s.englishName, s.englishNameTranslation, s.name, String(s.number)])
        .map(h => h.item)
      : BUNDLED_SURAHS), [addOpen, query]);
  const shownReciters = useMemo(() => (!reciterOpen ? []
    : reciterQuery.trim()
      ? fuzzyRank(reciterQuery, RECITERS, r => [r.label, r.arabic, r.style ?? ''])
        .map(h => h.item)
      : RECITERS), [reciterOpen, reciterQuery]);

  if (!playlist) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: space.xxl }}>
        <Stack.Screen options={{ title: 'Edit Playlist' }} />
        <EmptyState icon="music.note.list" title="Playlist not found"
          message="This playlist could not be found. Head back and choose another."
          actionLabel="Go Back"
          onAction={() => (router.canGoBack() ? router.back() : router.replace('/playlists'))} />
      </View>
    );
  }

  const save = (patch: Partial<Playlist>) =>
    savePlaylist({ ...playlist, ...patch, updatedAt: Date.now() });
  const saveItems = (items: PlaylistItem[]) => save({ items });

  const play = (start = 0, shuffle = false) => {
    if (!playlist.items.length) { setAddOpen(true); return; }
    router.push(`/now-playing?playlist=${playlist.id}&start=${start}${shuffle ? '&shuffle=1' : ''}`);
  };

  const pickCover = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Photo access is off',
          'Allow photo access in Settings to choose a playlist picture. The drawn cover works without it.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        // Validated + metadata-stripped copy (src/profilePhoto.ts);
        // a pick that fails validation keeps the previous cover.
        const uri = await persistCover(result.assets[0]);
        if (!uri) {
          Alert.alert('Could not open your photos', 'Your playlist is unchanged. Try again.');
          return;
        }
        deleteUserImage(playlist.coverUri, 'cover');
        save({ coverUri: uri });
        haptic('success');
      }
    } catch {
      Alert.alert('Could not open your photos', 'Your playlist is unchanged. Try again.');
    } finally { setPicking(false); }
  };

  const menu = () => {
    Alert.alert(playlistDisplayTitle(playlist), undefined, [
      { text: 'Edit Playlist', onPress: () => setEditing(true) },
      {
        text: 'Duplicate Playlist',
        onPress: () => {
          const copy: Playlist = {
            ...playlist, id: newId('playlist'),
            title: `${playlistDisplayTitle(playlist)} Copy`.slice(0, 80),
            items: playlist.items.map(it => ({ ...it, id: newId('item') })),
            createdAt: Date.now(), updatedAt: Date.now(),
          };
          savePlaylist(copy);
          router.replace(`/playlists/${copy.id}`);
        },
      },
      {
        text: 'Share Playlist',
        onPress: () => {
          const lines = playlist.items.map((it, i) =>
            `${i + 1}. ${itemTitle(it)} (${it.surah}:${it.from}${it.to !== it.from ? `-${it.to}` : ''})`);
          void Share.share({
            message: `${playlistDisplayTitle(playlist)} — ALQIRAA playlist\n${lines.join('\n')}`,
          }).catch(() => {});
        },
      },
      {
        text: 'Delete Playlist', style: 'destructive',
        onPress: () => Alert.alert('Delete this playlist?',
          'The playlist will be removed from your library. The surahs themselves stay in the app.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete', style: 'destructive',
              onPress: () => {
                deleteUserImage(playlist.coverUri, 'cover');
                savePlaylist({
                  ...playlist, items: [], coverUri: undefined,
                  deletedAt: Date.now(), updatedAt: Date.now(),
                });
                if (router.canGoBack()) router.back();
                else router.replace('/playlists');
              },
            },
          ]),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const addSurah = (surah: number) => {
    saveItems([...playlist.items, {
      id: newId('item'), surah, from: 1, to: AYAH_COUNTS[surah - 1],
    }]);
    haptic('success');
  };

  const rangeStep = (item: PlaylistItem, field: 'from' | 'to', delta: number) => {
    const max = AYAH_COUNTS[item.surah - 1];
    const next = { ...item };
    if (field === 'from') next.from = Math.min(item.to, Math.max(1, item.from + delta));
    else next.to = Math.max(item.from, Math.min(max, item.to + delta));
    saveItems(playlist.items.map(it => (it.id === item.id ? next : it)));
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{
        title: 'Edit Playlist',
        headerRight: () => (
          <View style={s.headerRow}>
            <Pressable onPress={() => {
setEditing(!editing);
              }} hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={editing ? 'Done editing' : 'Edit playlist'}
              style={({ pressed }) => [s.headerBtn,
                pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text maxFontSizeMultiplier={1.3} style={[s.headerBtnText, { color: colors.primary }]}>
                {editing ? 'Done' : 'Edit'}
              </Text>
            </Pressable>
            <Pressable onPress={menu} hitSlop={8} accessibilityRole="button"
              accessibilityLabel="Playlist options"
              style={({ pressed }) => [s.headerBtn,
                pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Icon name="ellipsis.circle.fill" size={22} color={colors.primary} solid />
            </Pressable>
          </View>
        ),
      }} />
      <ScrollView contentContainerStyle={{
        paddingBottom: insets.bottom + 148, paddingHorizontal: space.gutter,
      }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <RiseIn style={s.coverWrap}>
          <PlaylistCover playlist={playlist} height={280} radius={radius.xl} />
          {editing && (
            <PressScale onPress={pickCover} accessibilityLabel="Change playlist picture"
              style={[s.coverEdit, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <IconTile icon="photo.fill" size={34} />
              <Text maxFontSizeMultiplier={1.3} style={[s.coverEditText, { color: colors.text }]}>
                {playlist.coverUri ? 'Change Picture' : 'Add Picture'}
              </Text>
            </PressScale>
          )}
        </RiseIn>

        {editing ? (
          <View>
            <TextInput value={titleDraft ?? playlist.title} maxLength={80}
              onFocus={() => { titleFocused.current = true; setTitleDraft(playlist.title); }}
              onBlur={() => { titleFocused.current = false; }}
              onChangeText={t => { setTitleDraft(t); save({ title: t }); }}
              placeholder="Playlist title" placeholderTextColor={colors.muted}
              accessibilityLabel="Playlist title" returnKeyType="done"
              style={[s.titleInput, {
                backgroundColor: colors.surface, borderColor: colors.border, color: colors.text,
              }]} />
            <TextInput value={descDraft ?? playlist.description} maxLength={300} multiline
              onFocus={() => { descFocused.current = true; setDescDraft(playlist.description); }}
              onBlur={() => { descFocused.current = false; }}
              onChangeText={t => { setDescDraft(t); save({ description: t }); }}
              placeholder="Description (optional)" placeholderTextColor={colors.muted}
              accessibilityLabel="Playlist description"
              style={[s.descInput, {
                backgroundColor: colors.surface, borderColor: colors.border, color: colors.text,
              }]} />
            {!!playlist.coverUri && (
              <SecondaryButton label="Remove Picture" icon="trash.fill"
                onPress={() => { deleteUserImage(playlist.coverUri, 'cover'); save({ coverUri: undefined }); }}
                style={{ marginTop: space.md }} />
            )}
            <SectionHeader title="Cover colour" grouped />
            <View style={s.swatchRow}>
              {PLAYLIST_PALETTES.map((palette, i) => (
                <PressScale key={palette[0]} onPress={() => save({ palette: i })}
                  role="radio" selected={playlist.palette === i}
                  accessibilityLabel={`Cover colour ${i + 1}${playlist.palette === i ? ', selected' : ''}`}
                  style={[s.swatch, { backgroundColor: palette[0] },
                    playlist.palette === i && { borderColor: colors.primary, borderWidth: 3 }]}>
                  {playlist.palette === i && (
                    <Icon name="checkmark" size={20} color="#FFFFFF" weight="bold" solid />
                  )}
                </PressScale>
              ))}
            </View>
            <SectionHeader title="Cover icon" grouped />
            <View style={s.swatchRow}>
              {PLAYLIST_ICONS.map(icon => (
                <PressScale key={icon} onPress={() => save({ icon })}
                  role="radio" selected={playlist.icon === icon}
                  accessibilityLabel={`Cover icon ${icon}${playlist.icon === icon ? ', selected' : ''}`}
                  style={[s.iconPick, { backgroundColor: colors.surface2 },
                    playlist.icon === icon && { borderColor: colors.primary, borderWidth: 2 }]}>
                  <IconTile icon={icon} size={40} />
                </PressScale>
              ))}
            </View>
          </View>
        ) : (
          <View>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.35}
              style={[s.title, { color: colors.text }]}>{playlistDisplayTitle(playlist)}</Text>
            {!!playlist.description && (
              <Text maxFontSizeMultiplier={1.5} style={[s.description, { color: colors.text }]}>
                {playlist.description}
              </Text>
            )}
            <Text maxFontSizeMultiplier={1.5} style={[s.meta, { color: colors.muted }]}>
              {playlist.items.length} {playlist.items.length === 1 ? 'surah' : 'surahs'} ·{' '}
              {playlistAyahCount(playlist).toLocaleString()} ayahs
              {reciter ? ` · ${reciter.label}` : ''}
            </Text>
          </View>
        )}

        <RiseIn delay={120} style={s.playRow}>
          <PrimaryButton label="Play" icon="play.fill" onPress={() => play(0)}
            style={{ flex: 1 }} />
          <SecondaryButton label="Shuffle" icon="shuffle" onPress={() => play(0, true)}
            style={{ flex: 1 }} />
        </RiseIn>

        <Group style={{ marginTop: space.xl }}
          footnote="The playlist plays in its own reciter. Choose “Follow app” to always use your selected voice.">
          <Row leading={reciter
              ? <ReciterAvatar id={reciter.id} label={reciter.label}
                  arabic={reciter.arabic} photo={reciter.photo} focus={reciter.photoFocus} size={44} />
              : <IconTile icon="person.fill" size={44} />}
            title="Reciter"
            subtitle={playlist.reciterId ? reciter?.label : `Follow app · ${reciter?.label ?? ''}`}
            onPress={() => setReciterOpen(true)} last />
        </Group>

        <SectionHeader title={editing ? 'Surahs — reorder freely' : 'In this playlist'}
          action="Add surahs" onAction={() => setAddOpen(true)} />
        {playlist.items.length === 0 ? (
          <EmptyState icon="music.note.list" title="No surahs yet"
            message="Add the surahs you love. You can reorder them and choose ayah ranges."
            actionLabel="Add Surahs" onAction={() => setAddOpen(true)} />
        ) : (
          <View style={[s.queueCard, {
            backgroundColor: colors.surface, borderColor: colors.border,
            shadowColor: colors.shadow,
          }]}>
            {playlist.items.map((item, i) => (
              <Reanimated.View key={item.id} layout={rowLayout} entering={rowEnter} style={[s.row,
                i < playlist.items.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: colors.separator,
                }]}>
                <Pressable onPress={() => play(i)} accessibilityRole="button"
                  accessibilityLabel={`Play ${playlistDisplayTitle(playlist)} from ${itemTitle(item)}`}
                  style={({ pressed }) => [s.rowMain,
                    pressed && { backgroundColor: 'rgba(127,127,127,0.12)' }]}>
                  <Medallion n={item.surah} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text maxFontSizeMultiplier={1.45} numberOfLines={1}
                      style={[s.rowName, { color: colors.text }]}>{itemTitle(item)}</Text>
                    <Text maxFontSizeMultiplier={1.45} numberOfLines={2}
                      style={[s.rowMeta, { color: colors.muted }]}>
                      {itemMeta({ surah: item.surah, name: itemTitle(item), arabic: surahArabic(item.surah), from: item.from, to: item.to })}
                      {item.note ? ` · ${item.note}` : ''}
                    </Text>
                  </View>
                  <Text accessibilityLanguage="ar" maxFontSizeMultiplier={1.2}
                    style={[arabicText(21), { color: colors.text }]}>
                    {surahArabic(item.surah)}
                  </Text>
                  {!editing && (
                    <View style={[s.rowPlay, { backgroundColor: colors.primary }]}>
                      <Icon name="play.fill" size={12} color="#FFFFFF" weight="bold" solid />
                      <Text maxFontSizeMultiplier={1.2} style={s.rowPlayText}>Play</Text>
                    </View>
                  )}
                </Pressable>
                {editing && (
                  <View>
                    <View style={s.editRow}>
                      <PressScale onPress={() => saveItems(moveItem(playlist.items, i, -1))}
                        disabled={i === 0} accessibilityLabel={`Move ${itemTitle(item)} up`}
                        style={[s.smallBtn, { backgroundColor: colors.surface2 }]}>
                        <Icon name="arrow.up" size={16} color={colors.primary} weight="bold" solid />
                      </PressScale>
                      <PressScale onPress={() => saveItems(moveItem(playlist.items, i, 1))}
                        disabled={i === playlist.items.length - 1}
                        accessibilityLabel={`Move ${itemTitle(item)} down`}
                        style={[s.smallBtn, { backgroundColor: colors.surface2 }]}>
                        <Icon name="arrow.down" size={16} color={colors.primary} weight="bold" solid />
                      </PressScale>
                      <View style={{ flex: 1 }} />
                      <PressScale
                        onPress={() => saveItems(playlist.items.filter(it => it.id !== item.id))}
                        accessibilityLabel={`Remove ${itemTitle(item)} from playlist`}
                        style={[s.smallBtn, { backgroundColor: colors.surface2 }]}>
                        <Icon name="trash.fill" size={16} color={colors.danger} weight="bold" solid />
                      </PressScale>
                    </View>
                    <View style={s.rangeRow}>
                      <Text maxFontSizeMultiplier={1.3} style={[s.rangeLabel, { color: colors.muted }]}>
                        Ayahs
                      </Text>
                      {(['from', 'to'] as const).map(field => (
                        <View key={field} style={s.stepper}>
                          <PressScale onPress={() => rangeStep(item, field, -1)}
                            accessibilityLabel={`Decrease ${field} ayah`}
                            style={[s.stepBtn, { backgroundColor: colors.surface2 }]}>
                            <Icon name="minus" size={14} color={colors.primary} weight="bold" solid />
                          </PressScale>
                          <Text maxFontSizeMultiplier={1.2} style={[s.stepValue, { color: colors.text }]}>
                            {item[field]}
                          </Text>
                          <PressScale onPress={() => rangeStep(item, field, 1)}
                            accessibilityLabel={`Increase ${field} ayah`}
                            style={[s.stepBtn, { backgroundColor: colors.surface2 }]}>
                            <Icon name="plus" size={14} color={colors.primary} weight="bold" solid />
                          </PressScale>
                        </View>
                      ))}
                      <Text maxFontSizeMultiplier={1.3} style={[s.rangeLabel, { color: colors.muted }]}>
                        of {AYAH_COUNTS[item.surah - 1]}
                      </Text>
                    </View>
                  </View>
                )}
              </Reanimated.View>
            ))}
          </View>
        )}
        <Text maxFontSizeMultiplier={1.5} style={[s.footnote, { color: colors.muted }]}>
          Saved on this device and synced with your account when signed
          in. Your cover picture stays on this device.
        </Text>
      </ScrollView>

      <Modal visible={addOpen} animationType="slide" presentationStyle="pageSheet"
        onRequestClose={() => setAddOpen(false)}>
        {addOpen && (
        <View style={[s.modal, { backgroundColor: colors.bg, paddingTop: insets.top + space.md }]}>
          <View style={s.modalHead}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.35}
              style={[s.modalTitle, { color: colors.text }]}>Add Surahs</Text>
            <Pressable onPress={() => setAddOpen(false)} hitSlop={8}
              accessibilityRole="button" accessibilityLabel="Done adding surahs"
              style={({ pressed }) => [s.headerBtn,
                pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text maxFontSizeMultiplier={1.3} style={[s.headerBtnText, { color: colors.primary }]}>
                Done
              </Text>
            </Pressable>
          </View>
          <View style={{ paddingHorizontal: space.gutter }}>
            <SearchField value={query} onChangeText={setQuery}
              placeholder="Search surahs — spelling can be rough…" />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: insets.bottom + 148 }}>
            <Group>
              {shownSurahs.map((surah, i, arr) => {
                const count = playlist.items.filter(it => it.surah === surah.number).length;
                return (
                  <Row key={surah.number} icon="book.fill" title={surah.englishName}
                    subtitle={`${surah.number} · ${surah.numberOfAyahs} ayahs${count ? ` · added ${count}` : ''}`}
                    arabic={surahArabic(surah.number)}
                    last={i === arr.length - 1}
                    onPress={() => addSurah(surah.number)}
                    right={<AddBadge count={count} primary={colors.primary} />} />
                );
              })}
            </Group>
            {shownSurahs.length === 0 && (
              <EmptyState icon="magnifyingglass" title="No matches"
                message="Try another spelling — search is forgiving, but that one found nothing." />
            )}
          </ScrollView>
        </View>
        )}
      </Modal>

      <Modal visible={reciterOpen} animationType="slide" presentationStyle="pageSheet"
        onRequestClose={() => setReciterOpen(false)}>
        {reciterOpen && (
        <View style={[s.modal, { backgroundColor: colors.bg, paddingTop: insets.top + space.md }]}>
          <View style={s.modalHead}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.35}
              style={[s.modalTitle, { color: colors.text }]}>Playlist Reciter</Text>
            <Pressable onPress={() => setReciterOpen(false)} hitSlop={8}
              accessibilityRole="button" accessibilityLabel="Done choosing reciter"
              style={({ pressed }) => [s.headerBtn,
                pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text maxFontSizeMultiplier={1.3} style={[s.headerBtnText, { color: colors.primary }]}>
                Done
              </Text>
            </Pressable>
          </View>
          <View style={{ paddingHorizontal: space.gutter }}>
            <SearchField value={reciterQuery} onChangeText={setReciterQuery}
              placeholder="Search reciters…" />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: insets.bottom + 148 }}>
            <Group>
              <Row icon="arrow.triangle.2.circlepath" title="Follow app"
                subtitle={`Always your selected voice · ${findReciter(settings.reciter)?.label ?? ''}`}
                onPress={() => { save({ reciterId: null }); setReciterOpen(false); }}
                right={!playlist.reciterId
                  ? <Icon name="checkmark.circle.fill" size={22} color={colors.primary} solid />
                  : undefined} />
              {shownReciters.map((r, i, arr) => (
                <Pressable key={r.id}
                  onPress={() => { save({ reciterId: r.id }); setReciterOpen(false); }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: playlist.reciterId === r.id }}
                  accessibilityLabel={`${r.label}${r.style ? `, ${r.style}` : ''}`}
                  style={({ pressed }) => [s.reciterRow,
                    i < arr.length - 1 && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: colors.separator,
                    },
                    pressed && { backgroundColor: 'rgba(127,127,127,0.12)' }]}>
                  <ReciterAvatar id={r.id} label={r.label} arabic={r.arabic} photo={r.photo} focus={r.photoFocus} size={44} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
                      style={[s.rowName, { color: colors.text }]}>{r.label}</Text>
                    {!!r.style && (
                      <Text maxFontSizeMultiplier={1.4} style={[s.rowMeta, { color: colors.muted }]}>
                        {r.style}
                      </Text>
                    )}
                  </View>
                  {playlist.reciterId === r.id && (
                    <Icon name="checkmark.circle.fill" size={22} color={colors.primary} solid />
                  )}
                </Pressable>
              ))}
            </Group>
          </ScrollView>
        </View>
        )}
      </Modal>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  headerBtn: {
    minWidth: 44, height: 38, borderRadius: 19, paddingHorizontal: space.sm,
    alignItems: 'center', justifyContent: 'center',
  },
  headerBtnText: { fontSize: 16, fontWeight: '700' },
  coverWrap: { marginTop: space.lg },
  coverEdit: {
    position: 'absolute', right: space.md, bottom: space.md,
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md, paddingVertical: space.sm, minHeight: 50,
  },
  coverEditText: { fontSize: 15, fontWeight: '700' },
  title: { fontSize: 32, lineHeight: 38, fontWeight: '700', marginTop: space.xl },
  description: { ...type.callout, lineHeight: 25, marginTop: space.sm },
  meta: { ...type.subhead, marginTop: space.sm, fontVariant: ['tabular-nums'] },
  titleInput: {
    fontSize: 22, fontWeight: '700', borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.lg,
    minHeight: 58, marginTop: space.xl,
  },
  descInput: {
    ...type.callout, lineHeight: 24, borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.lg,
    paddingVertical: space.md, minHeight: 76, marginTop: space.md,
    textAlignVertical: 'top',
  },
  swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.sm },
  swatch: { width: 48, height: 48, borderRadius: 24, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  iconPick: {
    width: 56, height: 56, borderRadius: radius.card, borderColor: 'transparent',
    alignItems: 'center', justifyContent: 'center',
  },
  playRow: { flexDirection: 'row', gap: space.md, marginTop: space.xl },
  queueCard: {
    borderRadius: radius.card, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  row: { paddingHorizontal: space.lg, paddingVertical: space.sm },
  rowMain: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    minHeight: 62, borderRadius: radius.card, paddingHorizontal: space.xs,
  },
  rowName: { fontSize: 16, fontWeight: '600' },
  rowMeta: { ...type.footnote, lineHeight: 19, marginTop: 2, fontVariant: ['tabular-nums'] },
  rowPlay: {
    minWidth: 64, height: 38, borderRadius: 19, paddingHorizontal: space.md,
    flexDirection: 'row', gap: 5,
    alignItems: 'center', justifyContent: 'center',
  },
  rowPlayText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  editRow: { flexDirection: 'row', gap: space.sm, paddingVertical: space.sm },
  smallBtn: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
  },
  rangeRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingBottom: space.md, flexWrap: 'wrap',
  },
  rangeLabel: { ...type.subhead, fontWeight: '600' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  stepBtn: {
    width: 38, height: 38, borderRadius: 19,
    alignItems: 'center', justifyContent: 'center',
  },
  stepValue: {
    fontSize: 17, fontWeight: '700', minWidth: 36, textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  footnote: { ...type.footnote, lineHeight: 20, marginTop: space.lg },
  modal: { flex: 1 },
  modalHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: space.gutter, marginBottom: space.md,
  },
  modalTitle: { fontSize: 24, fontWeight: '700' },
  reciterRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 68,
  },
});
