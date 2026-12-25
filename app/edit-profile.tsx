/**
 * Edit Profile — make the profile yours: name, photo (library,
 * square crop), initials colour, bio and reading goal. Works fully
 * signed out (stored on-device); bio/colour/goal/name sync when
 * signed in. The photo itself stays on this device.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { openAppSettings } from '../src/firstrun';
import { useStore } from '../src/store';
import { useAuth } from '../src/auth';
import { FadeIn, haptic, Icon, PressScale, PrimaryButton, SectionHeader } from '../src/ui';
import { radius, space, type as typeScale } from '../src/theme';

export const AVATAR_COLORS = [
  '#087A4B', '#0A5C3F', '#9A7B2D', '#1D4ED8', '#7C3AED',
  '#B91C1C', '#0F766E', '#334155', '#B45309', '#BE185D',
];
const AVATAR_COLOR_NAMES: Record<string, string> = {
  '#087A4B': 'Emerald', '#0A5C3F': 'Forest green', '#9A7B2D': 'Brass',
  '#1D4ED8': 'Blue', '#7C3AED': 'Purple', '#B91C1C': 'Red',
  '#0F766E': 'Teal', '#334155': 'Slate', '#B45309': 'Amber', '#BE185D': 'Rose',
};

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  // Code points, not UTF-16 units: an emoji or astral-plane letter
  // first in the name used to render as a broken surrogate pair.
  const first = Array.from(parts[0])[0] ?? '';
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] ?? '' : '';
  return (first + last).toUpperCase();
}

/**
 * The image picker hands back a cache URI that the OS may purge at
 * any time — storing it directly meant the profile photo silently
 * vanished days later. Copy it into the app's document directory.
 */
async function persistAvatar(uri: string): Promise<string> {
  try {
    const dir = new Directory(Paths.document, 'alqiraa');
    if (!dir.exists) dir.create({ intermediates: true });
    const ext = /\.(png|heic|heif|webp)$/i.test(uri) ? uri.slice(uri.lastIndexOf('.')) : '.jpg';
    const dest = new File(dir, `profile-avatar-${Date.now()}${ext.toLowerCase()}`);
    await new File(uri).copy(dest);
    return dest.uri;
  } catch {
    return uri; // better a cache photo than none; fallback UI covers loss
  }
}

function deletePersistedAvatar(uri: string) {
  try {
    if (uri.includes('/alqiraa/profile-avatar-')) new File(uri).delete();
  } catch { /* already gone */ }
}

export default function EditProfileScreen() {
  const { colors } = useStore();
  const auth = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [name, setName] = useState(auth.profileName);
  const [bio, setBio] = useState(auth.profile.bio);
  const [goal, setGoal] = useState(auth.profile.goal);
  const [avatarColor, setAvatarColor] = useState(auth.profile.avatarColor || AVATAR_COLORS[0]);
  const [avatarUri, setAvatarUri] = useState(auth.profile.avatarUri);
  const [picking, setPicking] = useState(false);
  const [brokenAvatarUri, setBrokenAvatarUri] = useState<string | null>(null);
  const savedRef = useRef(false);
  const touched = useRef(false);
  const bioRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const goalRef = useRef<React.ElementRef<typeof TextInput>>(null);

  // The stored profile loads asynchronously; adopt it until the user
  // actually edits something, so a slow load never shows blank fields
  // (and saving those blanks never wipes the real profile).
  useEffect(() => {
    if (touched.current) return;
    setName(auth.profileName);
    setBio(auth.profile.bio);
    setGoal(auth.profile.goal);
    setAvatarColor(auth.profile.avatarColor || AVATAR_COLORS[0]);
    setAvatarUri(auth.profile.avatarUri);
  }, [auth.profileName, auth.profile]);

  const initials = initialsOf(name);
  const dirty = name.trim() !== auth.profileName || bio.trim() !== auth.profile.bio
    || goal.trim() !== auth.profile.goal || avatarUri !== auth.profile.avatarUri
    || avatarColor !== (auth.profile.avatarColor || AVATAR_COLORS[0]);

  const pickPhoto = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Photo access is off',
          'Allow photo access in Settings to choose a profile picture. Your initials avatar works without it.',
          perm.canAskAgain
            ? [{ text: 'OK' }]
            : [
              { text: 'Not now', style: 'cancel' },
              { text: 'Open Settings', onPress: () => { void openAppSettings(); } },
            ]);
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        const persisted = await persistAvatar(result.assets[0].uri);
        touched.current = true;
        // Replacing an unsaved pick: don't orphan the previous copy.
        if (avatarUri && avatarUri !== auth.profile.avatarUri) {
          deletePersistedAvatar(avatarUri);
        }
        setBrokenAvatarUri(null);
        setAvatarUri(persisted);
        haptic('success');
      }
    } catch {
      Alert.alert('Could not open your photos',
        'Your profile is unchanged. You can keep using your initials avatar, or try again.');
    } finally {
      setPicking(false);
    }
  };

  const save = () => {
    if (savedRef.current) return;
    savedRef.current = true;
    const previousUri = auth.profile.avatarUri;
    auth.setProfileName(name);
    auth.setProfile({ bio: bio.trim(), goal: goal.trim(), avatarColor, avatarUri });
    if (previousUri && previousUri !== avatarUri) deletePersistedAvatar(previousUri);
    haptic('success');
    if (router.canGoBack()) router.back();
    else router.replace('/profile');
  };

  const field = (
    label: string, value: string, onChange: (t: string) => void,
    props: Partial<React.ComponentProps<typeof TextInput>> = {},
  ) => {
    const max = typeof props.maxLength === 'number' ? props.maxLength : null;
    const showCount = max !== null && value.length >= max - 20;
    return (
      <View style={{ marginBottom: space.lg }}>
        <View style={s.labelRow}>
          <Text style={[s.label, { color: colors.text }]}>{label}</Text>
          {showCount && (
            <Text style={[s.count, { color: colors.muted }]}>{value.length}/{max}</Text>
          )}
        </View>
        <TextInput
          value={value}
          onChangeText={t => { touched.current = true; onChange(t); }}
          placeholderTextColor={colors.muted}
          accessibilityLabel={label}
          style={[s.input, {
            backgroundColor: colors.surface, borderColor: colors.border, color: colors.text,
          }]}
          {...props} />
      </View>
    );
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{
        paddingTop: space.lg, paddingBottom: insets.bottom + 40, paddingHorizontal: space.xl,
      }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <FadeIn delay={30}>
          <View style={s.avatarWrap}>
            <Pressable onPress={pickPhoto} accessibilityRole="button"
              accessibilityLabel="Change profile picture"
              style={({ pressed }) => [pressed && { opacity: 0.85 }]}>
              {avatarUri && brokenAvatarUri !== avatarUri ? (
                <Image source={{ uri: avatarUri }} style={s.avatar}
                  onError={() => setBrokenAvatarUri(avatarUri)}
                  accessible={false} />
              ) : (
                <View style={[s.avatar, s.avatarFallback, { backgroundColor: avatarColor }]}>
                  {initials
                    ? <Text style={s.avatarInitials}>{initials}</Text>
                    : <Icon name="person.fill" size={44} color="#FFFFFF" weight="semibold" />}
                </View>
              )}
              <View style={[s.cameraBadge, { backgroundColor: colors.primary, borderColor: colors.bg }]}>
                <Icon name="camera.fill" size={15} color={colors.onPrimary} weight="semibold" />
              </View>
            </Pressable>
            <Text accessibilityLiveRegion="polite" style={[s.avatarHint, { color: colors.muted }]}>
              {picking ? 'Opening your photos…' : 'Tap to choose a photo'}
            </Text>
            {!!avatarUri && (
              <Pressable onPress={() => { haptic('selection'); touched.current = true; setAvatarUri(''); }} hitSlop={8}
                accessibilityRole="button" accessibilityLabel="Remove profile picture"
                style={({ pressed }) => [s.remove, pressed && { opacity: 0.5 }]}>
                <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '600' }}>
                  Remove photo
                </Text>
              </Pressable>
            )}
          </View>
        </FadeIn>

        <FadeIn delay={80}>
          {field('Name', name, setName, {
            placeholder: 'Your name', autoCapitalize: 'words', autoCorrect: false,
            autoComplete: 'name', textContentType: 'name',
            maxLength: 40, returnKeyType: 'next',
            onSubmitEditing: () => bioRef.current?.focus(),
          })}
          {field('Bio', bio, setBio, {
            ref: bioRef,
            placeholder: 'A line about you and your reading…',
            maxLength: 160, multiline: true, returnKeyType: 'next',
            blurOnSubmit: false,
            onSubmitEditing: () => goalRef.current?.focus(),
            style: [s.input, s.bioInput, {
              backgroundColor: colors.surface, borderColor: colors.border, color: colors.text,
            }],
          })}
          {field('Reading goal', goal, setGoal, {
            ref: goalRef,
            placeholder: 'e.g. Finish Al-Kahf every Friday',
            maxLength: 80, returnKeyType: 'done',
            onSubmitEditing: save,
          })}
        </FadeIn>

        <FadeIn delay={130}>
          <View style={{ marginHorizontal: -space.gutter }}><SectionHeader title="Initials Colour" /></View>
          <View style={s.swatches}>
            {AVATAR_COLORS.map(c => (
              <PressScale key={c} role="radio" selected={avatarColor === c && !avatarUri}
                onPress={() => { touched.current = true; setAvatarColor(c); if (avatarUri) setAvatarUri(''); }}
                accessibilityLabel={`${AVATAR_COLOR_NAMES[c] ?? 'Colour'} avatar`}
                style={[s.swatch, { backgroundColor: c },
                  avatarColor === c && !avatarUri && { borderWidth: 3, borderColor: colors.text }]}>
                {avatarColor === c && !avatarUri && (
                  <Icon name="checkmark" size={16} color="#FFFFFF" weight="bold" />
                )}
              </PressScale>
            ))}
          </View>
          <Text style={[s.hint, { color: colors.muted }]}>
            Shown when you have no photo — your initials, your colour.
          </Text>
        </FadeIn>

        <FadeIn delay={180}>
          <PrimaryButton label={dirty ? 'Save Profile' : 'Profile saved'} icon="checkmark" disabled={!dirty} onPress={save} />
          <Text style={[s.hint, { color: colors.muted, textAlign: 'center' }]}>
            {auth.user
              ? 'Name, bio, goal and colour sync across your devices. Your photo stays on this device.'
              : 'Saved on this device. Sign in anytime to sync your profile across devices.'}
          </Text>
        </FadeIn>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  avatarWrap: { alignItems: 'center', marginBottom: space.xxl },
  avatar: { width: 112, height: 112, borderRadius: 999 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { color: '#FFFFFF', fontSize: 42, fontWeight: '700', letterSpacing: 0.5 },
  cameraBadge: {
    position: 'absolute', right: 0, bottom: 0, width: 34, height: 34,
    borderRadius: 999, borderWidth: 3, alignItems: 'center', justifyContent: 'center',
  },
  avatarHint: { ...typeScale.footnote, marginTop: space.md },
  remove: { minHeight: 44, justifyContent: 'center' },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: space.sm },
  label: { ...typeScale.subhead, fontWeight: '600' },
  count: { ...typeScale.footnote, fontVariant: ['tabular-nums'] },
  input: {
    borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: space.lg,
    minHeight: 54, fontSize: 17, letterSpacing: -0.1, paddingVertical: space.md,
  },
  bioInput: { minHeight: 84, textAlignVertical: 'top' },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginBottom: space.sm },
  swatch: {
    width: 48, height: 48, borderRadius: 999,
    alignItems: 'center', justifyContent: 'center',
  },
  hint: { ...typeScale.footnote, marginTop: space.md },
});
