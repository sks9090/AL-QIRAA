/**
 * Landing screen for the emailed sign-in link. AuthProvider listens
 * for the deep link and exchanges the PKCE code; this screen just
 * shows calm progress and moves on once the session arrives (or
 * explains, in human words, if the link expired).
 *
 * A password-reset link also lands here, already signed in: instead
 * of declaring victory, it collects the new password first.
 */
import React, { useEffect, useState } from 'react';
import { Text, TextInput } from '../src/TText';
import {
  ActivityIndicator, AppState, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useColors } from '../src/store';
import { useAuth } from '../src/auth';
import { haptic, Icon, PrimaryButton } from '../src/ui';
import { radius, space } from '../src/theme';

export default function AuthCallbackScreen() {
  const colors = useColors();
  const auth = useAuth();
  const router = useRouter();
  const [timedOut, setTimedOut] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const recovery = !!auth.user && auth.pendingRecovery && !done;

  // Never retain a revealed password: hide on backgrounding,
  // clear on unmount.
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next !== 'active') setShowPassword(false);
    });
    return () => { sub.remove(); setPassword(''); setShowPassword(false); };
  }, []);

  useEffect(() => {
    if (auth.user && !recovery) {
      const t = setTimeout(() => router.replace('/profile'), 600);
      return () => clearTimeout(t);
    }
    if (recovery) return;
    const t = setTimeout(() => setTimedOut(true), 12000);
    return () => clearTimeout(t);
  }, [auth.user, recovery, router]);

  const submitPassword = async () => {
    if (busy) return;
    // 72 BYTES, not characters: bcrypt truncates past 72 bytes.
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) {
      setError('Choose a password of 8 to 72 characters.');
      return;
    }
    setBusy(true); setError(null);
    const res = await auth.updatePassword(password);
    setBusy(false);
    if (!res.ok) { setError(res.error); return; }
    setPassword(''); setShowPassword(false);
    haptic('success');
    setDone(true); // effect above moves on to the profile
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[s.wrap, { backgroundColor: colors.bg }]}>
        {recovery ? (
          <>
            <Icon name="lock.rotation" size={52} color={colors.primary} weight="semibold" />
            <Text style={[s.title, { color: colors.text }]}>Choose a new password</Text>
            <Text style={[s.sub, { color: colors.muted }]}>
              You are signed in from your reset link. Set the new
              password for {auth.user?.email ?? 'your account'} to finish.
            </Text>
            <View style={[s.inputWrap, {
              backgroundColor: colors.surface,
              borderColor: error ? colors.danger : colors.border,
            }]}>
              <TextInput
                value={password}
                onChangeText={t => { setPassword(t); setError(null); }}
                placeholder="New password (at least 8 characters)"
                placeholderTextColor={colors.muted}
                accessibilityLabel="New password"
                secureTextEntry={!showPassword}
                autoCapitalize="none" autoCorrect={false}
                textContentType="newPassword" autoComplete="new-password"
                returnKeyType="go" onSubmitEditing={submitPassword}
                style={[s.input, { color: colors.text }]} />
              <Pressable onPress={() => setShowPassword(v => !v)} hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                style={s.eye}>
                <Icon name={showPassword ? 'eye.slash.fill' : 'eye.fill'}
                  size={19} color={colors.muted} weight="semibold" />
              </Pressable>
            </View>
            {!!error && (
              <Text accessibilityLiveRegion="polite"
                style={[s.error, { color: colors.danger }]}>{error}</Text>
            )}
            <View style={s.cta}>
              <PrimaryButton
                label={busy ? 'Saving…' : 'Set new password'}
                icon="checkmark.circle.fill"
                disabled={busy}
                onPress={submitPassword} />
            </View>
          </>
        ) : auth.user ? (
          <>
            <Icon name="checkmark.circle.fill" size={52} color={colors.primary} weight="semibold" />
            <Text style={[s.title, { color: colors.text }]}>
              {done ? 'Password updated' : 'You are signed in'}
            </Text>
            <Text style={[s.sub, { color: colors.muted }]}>
              Assalamu alaikum{auth.profileName ? `, ${auth.profileName}` : ''}. Your library will sync across your devices.
            </Text>
          </>
        ) : timedOut ? (
          <>
            <Icon name="envelope.badge.fill" size={52} color={colors.primary} weight="semibold" />
            <Text style={[s.title, { color: colors.text }]}>That link has expired</Text>
            <Text style={[s.sub, { color: colors.muted }]}>
              Sign-in links can only be used once and expire after a while.
              Request a fresh one — it takes a few seconds. ALQIRAA works
              fully without an account either way.
            </Text>
            <View style={s.cta}>
              <PrimaryButton label="Back to sign in" icon="envelope.fill"
                onPress={() => router.replace('/auth')} />
            </View>
            <Pressable onPress={() => router.replace('/')}
              accessibilityRole="button" accessibilityLabel="Continue without signing"
              style={({ pressed }) => [s.textButton, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>
                Continue without signing
              </Text>
            </Pressable>
          </>
        ) : (
          <>
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={[s.title, { color: colors.text }]}>Signing you in…</Text>
            <Text style={[s.sub, { color: colors.muted }]}>One moment.</Text>
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  wrap: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: space.xxxl, gap: space.md,
  },
  title: { fontSize: 24, fontWeight: '700', letterSpacing: -0.4, textAlign: 'center' },
  sub: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  cta: { alignSelf: 'stretch', marginTop: space.lg },
  inputWrap: {
    alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center',
    borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: space.lg,
    minHeight: 54, marginTop: space.lg,
  },
  input: { flex: 1, fontSize: 17, paddingVertical: space.md },
  eye: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  error: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  textButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
