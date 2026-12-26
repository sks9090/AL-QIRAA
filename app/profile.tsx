/**
 * Profile — a local profile first, an account second.
 *
 * Works fully signed out: editable display name, reading stats and a
 * settings summary all come from on-device data. The account section
 * is honest about its state: unconfigured build -> "Accounts coming
 * soon"; configured + signed out -> optional sign-in; signed in ->
 * email, sync status, sign out, delete account.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Text, TextInput } from '../src/TText';
import { Alert } from '../src/alert';
import { Image as ExpoImage } from 'expo-image';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '../src/storage';
import { RECITERS, TRANSLATIONS, useStore, findReciter } from '../src/store';
import { useAuth } from '../src/auth';
import { wipeDeviceArtifacts } from '../src/notifications';
import {
  AnimatedProgress, Group, GroupFootnote, haptic, ScreenSub,
  Icon, PressScale, Row, SectionHeader,
} from '../src/ui';
import { space, type as typeScale } from '../src/theme';
import { initialsOf } from '../src/profileUtil';

const TOTAL_AYAHS = 6236;

function formatSyncTime(ts: number | null): string {
  if (!ts) return 'Not synced yet';
  const d = new Date(ts);
  const today = new Date();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `Synced today at ${time}`;
  return `Synced ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${time}`;
}

export default function ProfileScreen() {
  const store = useStore();
  const { colors, settings, bookmarks, lastRead, streak, readToday } = store;
  const auth = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [nameDraft, setNameDraft] = useState(auth.profileName);
  const [editingName, setEditingName] = useState(false);
  const [totalRead, setTotalRead] = useState<number | null>(null);
  const [busy, setBusy] = useState<'sync' | 'signout' | 'delete' | null>(null);
  const [brokenAvatarUri, setBrokenAvatarUri] = useState<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  // Keep the draft in step with the stored/synced name unless editing.
  useEffect(() => {
    if (!editingName) setNameDraft(auth.profileName);
  }, [auth.profileName, editingName]);

  // Fallback if AuthProvider isn't wired yet: read the local name
  // directly, once. (Running it whenever profileName emptied
  // resurrected a name the user had just cleared, racing the write.)
  const fallbackRanRef = useRef(false);
  useEffect(() => {
    if (fallbackRanRef.current || auth.profileName) return;
    fallbackRanRef.current = true;
    AsyncStorage.getItem('alqiraa:profileName')
      .then(v => { if (v) setNameDraft(prev => prev || v); })
      .catch(() => {});
  }, [auth.profileName]);

  // Lifetime ayahs read = sum of the per-day history.
  useEffect(() => {
    AsyncStorage.getItem('alqiraa:history')
      .then(raw => {
        if (!raw) { setTotalRead(readToday); return; }
        const h: unknown = JSON.parse(raw);
        const total = h && typeof h === 'object' && !Array.isArray(h)
          ? Object.values(h).reduce<number>(
            (a, b) => a + (typeof b === 'number' && Number.isFinite(b) && b > 0 ? b : 0), 0)
          : readToday;
        setTotalRead(Math.max(total, readToday));
      })
      .catch(() => setTotalRead(readToday));
  }, [readToday]);

  const displayName = nameDraft.trim();
  const globalAyah = lastRead && Number.isFinite(lastRead.globalAyah)
    ? Math.min(TOTAL_AYAHS, Math.max(0, lastRead.globalAyah)) : 0;
  const khatmahPct = lastRead ? Math.round((globalAyah / TOTAL_AYAHS) * 100) : 0;

  const saveName = () => {
    // onSubmitEditing and onBlur both fire: save once, and only on
    // an actual change (no success haptic for tapping away).
    if (!editingName) return;
    setEditingName(false);
    if (nameDraft.trim() === auth.profileName) return;
    auth.setProfileName(nameDraft);
    haptic('success');
  };

  const confirmSignOut = () => {
    Alert.alert(
      'Sign out?',
      'Your bookmarks, settings and reading progress stay on this device and ALQIRAA keeps working fully. They just stop syncing until you sign in again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          onPress: async () => {
            setBusy('signout');
            const res = await auth.signOut();
            if (!mountedRef.current) return;
            setBusy(null);
            if (res.ok) haptic('success');
            else Alert.alert('Could not sign out', res.error);
          },
        },
      ],
    );
  };

  const confirmDelete = () => {
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your account and synced data, and clears ALQIRAA data on this device (bookmarks, settings, reading progress). This cannot be undone. ALQIRAA itself stays free and fully usable without an account.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Account',
          style: 'destructive',
          onPress: () => {
            Alert.alert('Are you sure?', 'Your account and its data will be gone for good.', [
              { text: 'Keep My Account', style: 'cancel' },
              {
                text: 'Yes, Delete',
                style: 'destructive',
                onPress: async () => {
                  setBusy('delete');
                  const res = await auth.deleteAccount();
                  // deleteAccount wipes storage but not the scheduled
                  // prayer/reminder notifications (reminder titles and
                  // notes would keep firing), the exported backup,
                  // practice recordings, profile photo / playlist
                  // covers, or the image caches holding copies of them.
                  const wiped = res.ok
                    ? await wipeDeviceArtifacts().catch(() => false) : false;
                  if (!mountedRef.current) return;
                  setBusy(null);
                  if (res.ok && wiped) {
                    haptic('success');
                    setNameDraft('');
                    Alert.alert('Account deleted', 'Your account and synced data have been deleted. ALQIRAA remains free and fully usable without an account.');
                  } else if (res.ok) {
                    // Account is gone server-side but some on-device
                    // data could not be removed: do not claim the
                    // device was cleared. Clear all data in More
                    // retries the local wipe.
                    setNameDraft('');
                    Alert.alert('Account deleted',
                      "Something didn't work just now. Please try again.");
                  } else {
                    Alert.alert('Nothing was deleted', res.error);
                  }
                },
              },
            ]);
          },
        },
      ],
    );
  };

  const syncSubtitle =
    auth.sync.status === 'syncing' ? 'Syncing your library…'
    : auth.sync.status === 'error' ? 'Your library could not be updated just now. Your reading is safe — tap to try again.'
    : formatSyncTime(auth.sync.lastSyncedAt);

  const statsLine = [
    streak > 0 ? `${streak}-day streak` : 'No streak yet',
    `${khatmahPct}% khatmah`,
    `${bookmarks.length} ${bookmarks.length === 1 ? 'bookmark' : 'bookmarks'}`,
    `${readToday}/${settings.dailyGoal} ayahs today`,
  ].join('  ·  ');

  const translationLabel = TRANSLATIONS.find(t => t.id === settings.translation)?.label ?? settings.translation;
  const reciterLabel = findReciter(settings.reciter)?.label ?? settings.reciter;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: space.md, paddingBottom: insets.bottom + 148 }}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <ScreenSub text="Your reading, your settings, your account" />

      <View style={s.heroWrap}>
          <View style={s.heroTop}>
            <Pressable onPress={() => router.push('/edit-profile')}
              accessibilityRole="button" accessibilityLabel="Edit profile picture"
              style={({ pressed }) => pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }}>
              {auth.profile.avatarUri && brokenAvatarUri !== auth.profile.avatarUri ? (
                <ExpoImage source={{ uri: auth.profile.avatarUri }} cachePolicy="memory-disk" style={s.avatar}
                  onError={() => setBrokenAvatarUri(auth.profile.avatarUri)}
                  accessible={false} />
              ) : displayName ? (
                <View style={[s.avatar, { backgroundColor: auth.profile.avatarColor || colors.primary }]}>
                  <Text style={[s.avatarInitial, { color: '#FFFFFF' }]}>{initialsOf(displayName)}</Text>
                </View>
              ) : (
                <View style={[s.avatar, { backgroundColor: auth.profile.avatarColor || colors.primary }]}>
                  <Icon name="person.fill" size={36} color="#FFFFFF" weight="semibold" />
                </View>
              )}
            </Pressable>
            <View style={{ flex: 1 }}>
              {editingName ? (
                <TextInput
                  value={nameDraft}
                  onChangeText={setNameDraft}
                  placeholder="Your name"
                  placeholderTextColor={colors.muted}
                  accessibilityLabel="Display name"
                  autoFocus autoCapitalize="words" autoCorrect={false}
                  autoComplete="name" textContentType="name"
                  maxLength={40}
                  returnKeyType="done"
                  onSubmitEditing={saveName}
                  onBlur={saveName}
                  style={[s.nameInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface2 }]} />
              ) : (
                <Pressable
                  onPress={() => { haptic('selection'); setEditingName(true); }}
                  accessibilityRole="button"
                  accessibilityLabel={displayName ? `Edit name, ${displayName}` : 'Add your name'}
                  style={({ pressed }) => [s.nameRow, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                  <Text accessibilityRole="header" style={[s.name, { color: colors.text }]} numberOfLines={1}>
                    {displayName || 'Add your name'}
                  </Text>
                  <Icon name="pencil" size={14} color={colors.muted} weight="semibold" />
                </Pressable>
              )}
              <Text style={[s.heroSub, { color: colors.muted }]} numberOfLines={1}>
                {auth.user?.email ?? 'Local profile · stored on this device'}
              </Text>
              {!!auth.profile.bio && (
                <Text style={[s.heroSub, { color: colors.text }]} numberOfLines={2}>
                  {auth.profile.bio}
                </Text>
              )}
              {!!auth.profile.goal && (
                <Text style={[s.heroSub, { color: colors.primary }]} numberOfLines={1}>
                  Goal: {auth.profile.goal}
                </Text>
              )}
            </View>
          </View>
          <View style={s.heroProgress}>
            <View style={s.heroProgressLabels}>
              <Text style={[s.heroProgressLabel, { color: colors.muted }]}>
                {lastRead
                  ? `${lastRead.surahName} ${lastRead.surah}:${lastRead.ayah}`
                  : 'Begin your khatmah'}
              </Text>
              <Text style={[s.heroProgressPct, { color: colors.primary }]}>{khatmahPct}%</Text>
            </View>
            <AnimatedProgress pct={khatmahPct / 100} height={6} label="Khatmah progress" />
            <Text style={[s.heroProgressFoot, { color: colors.muted }]}>
              {lastRead
                ? `${globalAyah.toLocaleString()} of ${TOTAL_AYAHS.toLocaleString()} ayahs`
                : 'Open the Quran and your progress will appear here'}
            </Text>
          </View>
      </View>

      <Group style={{ marginTop: space.xl }}>
        <Row icon="square.and.pencil" title="Edit Profile" last
          subtitle="Name, photo, bio and reading goal"
          onPress={() => router.push('/edit-profile')} />
      </Group>

      <SectionHeader grouped title="Your Reading" />
      <Text style={[s.statsLine, { color: colors.muted }]}>
        {statsLine}
      </Text>
      <Group>
        <Row icon="text.book.closed.fill" title="Ayahs read in total"
          value={totalRead === null ? '—' : totalRead.toLocaleString()}
          subtitle={totalRead === 0 ? 'Your first ayah starts the count' : undefined} />
        {lastRead ? (
          <Row icon="play.circle.fill" title="Continue reading" last
            subtitle={`${lastRead.surahName} · ayah ${lastRead.ayah}`}
            onPress={() => router.push(`/surah/${lastRead.surah}?ayah=${lastRead.ayah}`)} />
        ) : (
          <Row icon="book.fill" title="Start reading" last
            subtitle="Open Al-Fatihah"
            onPress={() => router.push('/surah/1')} />
        )}
      </Group>

      <SectionHeader grouped title="Settings" action="Edit" onAction={() => router.navigate('/more')} />
      <Group>
        <Row icon="character.book.closed.fill" title="Translation" subtitle={translationLabel}
          onPress={() => router.navigate('/more?section=reading')} />
        <Row icon="waveform" title="Reciter" subtitle={reciterLabel}
          onPress={() => router.navigate('/more?section=audio')} />
        <Row icon="location.fill" title="Prayer location"
          subtitle={`${settings.city}${settings.country ? `, ${settings.country}` : ''}`}
          onPress={() => router.navigate('/more?section=prayer')} />
        <Row icon="bell.fill" title="Prayer notifications"
          value={settings.notifications ? 'On' : 'Off'}
          onPress={() => router.navigate('/more?section=prayer')} />
        <Row icon="circle.lefthalf.filled" title="Appearance" last
          value={settings.themePreference === 'system' ? 'System' : settings.themePreference === 'dark' ? 'Dark' : 'Light'}
          onPress={() => router.navigate('/more?section=appearance')} />
      </Group>
      <GroupFootnote>
        These mirror your settings in More — tap any row to change it there.
      </GroupFootnote>

      <SectionHeader grouped title="Account" />
      {!auth.configured ? (
        <Group>
          <Row icon="person.crop.circle.badge.clock" title="Sign in unavailable"
            subtitle="ALQIRAA works fully without an account; your data stays on this device." />
          <Row icon="arrow.triangle.2.circlepath" title="Sync across devices" last
            subtitle="Signing in is always optional — never a paywall, never a gate."
            onPress={() => router.push('/auth')} />
        </Group>
      ) : auth.loading ? (
        <Group>
          <View style={s.loadingRow} accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: colors.muted, fontSize: 15 }}>Checking your account…</Text>
          </View>
        </Group>
      ) : !auth.user ? (
        <Group>
          <Row icon="person.crop.circle.fill" title="Sign in"
            subtitle="Optional. Sync bookmarks and progress across devices — free forever."
            onPress={() => router.push('/auth')} />
          <Row icon="lock.shield.fill" title="No account needed" last
            subtitle="Everything in ALQIRAA works signed out. Your data stays on this device." />
        </Group>
      ) : (
        <>
          <Group>
            <Row icon="envelope.fill" title={auth.user.email ?? 'Signed in'}
              subtitle="Signed in · free forever, no ads" />
            <Row
              icon="arrow.triangle.2.circlepath"
              title="Sync"
              subtitle={syncSubtitle}
              right={auth.sync.status === 'syncing' || busy === 'sync'
                ? <ActivityIndicator color={colors.primary} />
                : undefined}
              onPress={busy ? undefined : async () => {
                setBusy('sync');
                await auth.syncNow();
                if (mountedRef.current) setBusy(null);
                // Result is reported in the sync subtitle; no
                // success haptic here — it could celebrate an error.
              }} />
            <Row icon="rectangle.portrait.and.arrow.right" title="Sign out" last
              subtitle={busy === 'signout' ? 'Signing out…' : 'Local data stays on this device'}
              onPress={busy ? undefined : confirmSignOut} />
          </Group>
          <View style={{ height: space.lg }} />
          <Group>
            <Row icon="trash.fill" iconBg={colors.danger} title="Delete account" danger last
              subtitle={busy === 'delete' ? 'Deleting…' : 'Permanently deletes your account and synced data'}
              onPress={busy ? undefined : confirmDelete} />
          </Group>
        </>
      )}

      <Text style={[s.footer, { color: colors.muted }]}>
        ALQIRAA is free forever — no ads, no paywall, no tracking.
        An account only syncs your own reading data between your devices.
      </Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  heroWrap: { paddingHorizontal: space.gutter, paddingTop: space.md },
  statsLine: { ...typeScale.footnote, paddingHorizontal: space.gutter + 2, marginBottom: 8, lineHeight: 20, fontVariant: ['tabular-nums'] },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  avatar: {
    width: 72, height: 72, borderRadius: 999,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarInitial: { fontSize: 32, fontWeight: '700', letterSpacing: -0.5 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  name: { ...typeScale.title, flexShrink: 1 },
  nameInput: {
    fontSize: 22, fontWeight: '600', letterSpacing: -0.3,
    borderBottomWidth: 1, paddingVertical: 6, minHeight: 44,
  },
  heroSub: { fontSize: 14, lineHeight: 20, marginTop: space.xs },
  heroProgress: { marginTop: space.xl },
  heroProgressLabels: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline',
    marginBottom: space.sm,
  },
  heroProgressLabel: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  heroProgressPct: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  heroProgressFoot: { fontSize: 13, lineHeight: 18, marginTop: space.sm, fontVariant: ['tabular-nums'] },
  loadingRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 56,
  },
  footer: {
    ...typeScale.footnote, textAlign: 'center',
    lineHeight: 19, paddingHorizontal: space.xxxl, marginTop: space.xxxl,
  },
});
