/**
 * Zakaria's auth router, exactly as specified:
 *   1. Splash with his logo
 *   2. Three options: Sign in / Sign up / Continue without signing
 *   3. Sign up: email + phone (+ password), or Google / Apple / Facebook
 *   4. Sign in: account + password (email-code alternative kept)
 *   5. Forgot password -> verification page -> verify -> into the app
 *
 * Honest states: phone is collected as profile info (SMS verification
 * needs a paid provider — never faked); Continue with Google / Apple /
 * Facebook buttons render ONLY when that provider is enabled on the
 * backend (checked live), so a disabled provider is never decor.
 * Enabling a provider in the dashboard makes its button appear
 * automatically — no app update. Continue without signing is the
 * full app, remembered, never a gate.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Text, TextInput } from './TText';
import {
  ActivityIndicator, AppState, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, StyleSheet, View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import { translate } from './i18n';
import { useColors, useSettings } from './store';
import { useAuth, type OAuthProvider } from './auth';
import { arabicText, Card, FadeIn, Group, haptic, HeroGradient, Icon, IconTile, PressScale, PrimaryButton, Row, SecondaryButton } from './ui';
import { BISMILLAH, radius, space, type as typeScale } from './theme';
import { suggestEmailFix } from './emailHint';
import AsyncStorage from './storage';

const LOGO = require('../assets/logo.png');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Step = 'splash' | 'signin' | 'signup' | 'forgot' | 'verify' | 'code';

/** Official multicolour Google "G" (brand guidelines artwork). */
export function GoogleLogo({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <Path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <Path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <Path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571.001-.001.002-.001.003-.002l6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </Svg>
  );
}

/** Official Facebook "f" roundel. */
export function FacebookLogo({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#1877F2" d="M24 4a20 20 0 1 0 0 40 20 20 0 0 0 0-40z" />
      <Path fill="#FFFFFF" d="M32.5 24h-5.2v16h-6.6V24h-3.2v-5.4h3.2v-3.9c0-4.4 2.4-6.7 6.7-6.7h4.4v5.2h-3.1c-1.6 0-1.4.6-1.4 1.6v3.8h4.8L32.5 24z" />
    </Svg>
  );
}

/** Labelled field with a focus ring and an inline, calm error line —
 *  validation lives under the field it belongs to, not in a banner. */
function AuthField({ label, icon, value, onChangeText, inputProps, trailing, fieldError }: {
  label: string; icon: string; value: string; onChangeText: (t: string) => void;
  inputProps: Partial<React.ComponentProps<typeof TextInput>>;
  trailing?: React.ReactNode; fieldError?: string;
}) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: space.lg }}>
      <Text style={[s.label, { color: colors.text }]}>{label}</Text>
      <View style={[s.inputWrap, {
        backgroundColor: colors.surface2,
        borderColor: fieldError ? colors.danger : focused ? colors.primary : colors.border,
        borderWidth: focused || fieldError ? 1.5 : 1,
      }]}>
        <IconTile icon={icon} size={34} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholderTextColor={colors.muted}
          accessibilityLabel={label}
          accessibilityHint={fieldError}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[s.input, { color: colors.text }]}
          {...inputProps}
          maxLength={label.startsWith('Email') ? 254
            : label.startsWith('Phone') ? 32 : inputProps.maxLength} />
        {trailing}
      </View>
      {!!fieldError && (
        <Text accessibilityLiveRegion="polite"
          style={[s.fieldError, { color: colors.danger }]}>{fieldError}</Text>
      )}
    </View>
  );
}

export function AuthRouter({ onDone, firstLaunch = false }: {
  /** Called on sign-in success or Continue without signing. */
  onDone: (choice: 'account' | 'guest') => void;
  firstLaunch?: boolean;
}) {
  const colors = useColors();
  const { settings } = useSettings();
  const auth = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const dark = settings.theme === 'dark';

  const [step, setStep] = useState<Step>('splash');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [verifyKind, setVerifyKind] = useState<'recovery' | 'signup' | 'email'>('recovery');
  const [busy, setBusyState] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);
  const setBusy = (v: string | null) => { busyRef.current = v; setBusyState(v); };
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string; phone?: string }>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const codeRef = useRef<{ focus: () => void } | null>(null);
  const doneRef = useRef(false);
  // onDone must fire exactly once: a session arriving via the auth
  // listener and the submit handler resolving can both try, and the
  // route's leave() would pop two screens.
  const finish = (choice: 'account' | 'guest') => {
    if (doneRef.current) return;
    doneRef.current = true;
    setPassword(''); setShowPassword(false);
    onDone(choice);
  };
  const passwordRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const verifyingRef = useRef(false);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn(s => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  // Provider probe only once an auth screen is shown, not on launch.
  const loadProviders = auth.loadProviders;
  useEffect(() => { loadProviders(); }, [loadProviders]);

  // Resend cooldown survives leaving/restarting: persisted deadline,
  // restored on mount so back-navigation cannot re-send immediately.
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem('alqiraa:otpResendUntil').then(raw => {
      if (!alive || !raw) return;
      const until = Number(raw);
      if (Number.isFinite(until)) {
        const left = Math.ceil((until - Date.now()) / 1000);
        if (left > 0) setResendIn(left);
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const startCooldown = () => {
    setResendIn(30);
    AsyncStorage.setItem('alqiraa:otpResendUntil', String(Date.now() + 30000)).catch(() => {});
  };

  // Never leave a revealed/retained password behind: hide on
  // backgrounding, clear on unmount.
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => {
      if (next !== 'active') setShowPassword(false);
    });
    return () => { sub.remove(); setPassword(''); setShowPassword(false); };
  }, []);

  // Signed in — on arrival, or via an emailed link tapped while a
  // form was open: straight through. Exceptions: a recovery link
  // still owes a new password (auth-callback collects it), and the
  // recovery-code verify creates its session before the password
  // update, so it must not leave early.
  useEffect(() => {
    if (!auth.user || auth.pendingRecovery) return;
    if (busy === 'verify' && verifyKind === 'recovery') return;
    finish('account');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.user, auth.pendingRecovery, busy, verifyKind]);

  const go = (next: Step) => { if (busyRef.current) return; haptic('selection'); setError(null); setFieldErrors({}); setNotice(null); setPassword(''); setShowPassword(false); setStep(next); };
  // Length first: never run the regex (or the typo suggester's
  // edit-distance) over an unbounded string.
  const validEmail = email.trim().length <= 254 && EMAIL_RE.test(email.trim());

  const social = async (p: OAuthProvider, label: string) => {
    if (busyRef.current) return;
    setError(null);
    if (!auth.providers?.[p]) {
      setNotice(`${label} sign-in is not available right now. Try email instead — ALQIRAA is fully usable without an account.`);
      return;
    }
    setBusy(p);
    const res = await auth.signInWithProvider(p);
    setBusy(null);
    if (res.ok) { haptic('success'); finish('account'); }
    else setNotice(res.error);
  };

  const checkEmail = () => {
    if (validEmail) return true;
    setFieldErrors(f => ({ ...f, email: 'Enter a valid email address, like you@example.com.' }));
    return false;
  };
  const checkPassword = (min: boolean) => {
    if (new TextEncoder().encode(password).length > 72) {
      // bcrypt silently truncates past 72 bytes; refuse instead of
      // storing a password that is not quite what was typed.
      setFieldErrors(f => ({ ...f, password: 'Choose a password of 72 characters or fewer.' }));
      return false;
    }
    if (min ? password.length >= 8 : password.length > 0) return true;
    setFieldErrors(f => ({ ...f, password: min
      ? 'Choose a password of at least 8 characters.'
      : 'Enter your password.' }));
    return false;
  };

  const doSignUp = async () => {
    if (busyRef.current) return;
    if (resendIn > 0) { setNotice(`Resend in ${resendIn}s`); return; }
    if (!checkEmail() || !checkPassword(true)) return;
    const phoneDigits = phone.replace(/\D/g, '').length;
    if (phone.trim() && (phone.length > 32 || phoneDigits < 7 || phoneDigits > 15)) {
      setFieldErrors(f => ({ ...f, phone: 'That number looks too short — check it, or leave it blank.' }));
      return;
    }
    setBusy('signup'); setError(null);
    const res = await auth.signUp(email, password, phone);
    setBusy(null);
    if (!res.ok) return setError(res.error);
    haptic('success');
    if (res.needsConfirmation) {
      setVerifyKind('signup'); setCode(''); setPassword(''); setShowPassword(false); startCooldown(); setStep('verify');
      setNotice(`We sent a confirmation to ${email.trim().toLowerCase()}. Tap the link in the email, or enter the code if one is shown.`);
    } else finish('account');
  };

  const doSignIn = async () => {
    if (busyRef.current) return;
    if (!checkEmail() || !checkPassword(false)) return;
    setBusy('signin'); setError(null);
    const res = await auth.signInWithPassword(email, password);
    setBusy(null);
    if (!res.ok) return setError(res.error);
    haptic('success'); finish('account');
  };

  const doEmailCode = async () => {
    if (busyRef.current) return;
    if (resendIn > 0) { setNotice(`Resend in ${resendIn}s`); return; }
    if (!validEmail) {
      setFieldErrors(f => ({ ...f, email: 'Enter your email first, then tap Email me a code instead.' }));
      return;
    }
    setBusy('code'); setError(null);
    const res = await auth.signInWithEmail(email);
    setBusy(null);
    if (!res.ok) return setError(res.error);
    haptic('success');
    setVerifyKind('email'); setCode(''); setPassword(''); setShowPassword(false); startCooldown(); setStep('verify');
    setNotice(`Sent to ${email.trim().toLowerCase()}. Tap the sign-in link in the email, or enter the 6-digit code if one is shown.`);
  };

  const doForgot = async () => {
    if (busyRef.current) return;
    if (resendIn > 0) { setNotice(`Resend in ${resendIn}s`); return; }
    if (!checkEmail()) return;
    setBusy('forgot'); setError(null);
    const res = await auth.resetPassword(email);
    setBusy(null);
    if (!res.ok) return setError(res.error);
    haptic('success');
    setVerifyKind('recovery'); setCode(''); setPassword(''); setShowPassword(false); startCooldown(); setStep('verify');
    setNotice(`We sent a password reset to ${email.trim().toLowerCase()}. Tap the link in the email, or enter the code below with a new password.`);
  };

  const doVerify = async (value: string) => {
    if (verifyingRef.current || value.length !== 6) return;
    if (verifyKind === 'recovery' && (password.length < 8 || new TextEncoder().encode(password).length > 72)) {
      setError('Choose a new password of 8 to 72 characters, then enter the code.');
      passwordRef.current?.focus();
      return;
    }
    verifyingRef.current = true;
    setBusy('verify'); setError(null);
    const res = verifyKind === 'recovery'
      ? await auth.verifyRecovery(email, value, password)
      : verifyKind === 'signup'
        ? await auth.verifySignup(email, value)
        : await auth.verifyEmailCode(email, value);
    verifyingRef.current = false;
    setBusy(null);
    if (!res.ok) { setError(res.error); setCode(''); return; }
    setPassword(''); setShowPassword(false);
    haptic('success'); finish('account');
  };

  const resend = async () => {
    if (busyRef.current || resendIn > 0) return;
    setBusy('resend'); setError(null);
    // Resending must match the flow: a sign-up confirmation code is
    // verified as type 'signup', so an OTP resend would produce a
    // code this screen then rejects.
    const res = verifyKind === 'recovery'
      ? await auth.resetPassword(email)
      : verifyKind === 'signup'
        ? await auth.resendSignup(email)
        : await auth.signInWithEmail(email);
    setBusy(null);
    if (res.ok) { startCooldown(); setNotice(`A fresh email was sent to ${email.trim().toLowerCase()}.`); }
    else setError(res.error);
  };

  const input = (
    label: string, value: string, onChange: (t: string) => void,
    props: Partial<React.ComponentProps<typeof TextInput>> = {},
    trailing?: React.ReactNode,
    fieldError?: string,
  ) => {
    // A mistyped domain is the top cause of "the code never
    // arrived" — offer the likely fix, never apply it silently.
    const fix = label.startsWith('Email') && value.length <= 254
      ? suggestEmailFix(value) : null;
    return (
      <View key={label}>
        <AuthField label={label} value={value} fieldError={fieldError}
          icon={label.startsWith('Email') ? 'envelope.fill' : label.startsWith('Phone') ? 'phone.fill' : 'lock.fill'}
          onChangeText={t => {
            onChange(t); setError(null);
            const key = label.startsWith('Email') ? 'email'
              : label.startsWith('Phone') ? 'phone' : 'password';
            setFieldErrors(f => ({ ...f, [key]: undefined }));
          }}
          inputProps={props} trailing={trailing} />
        {!!fix && (
          <Pressable onPress={() => { haptic('selection'); onChange(fix); }}
            accessibilityRole="button"
            accessibilityLabel={`Use ${fix} instead`}
            hitSlop={8}
            style={({ pressed }) => [s.emailFix, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
            <Icon name="envelope.badge.fill" size={15} color={colors.primary} weight="semibold" />
            <Text maxFontSizeMultiplier={1.5} style={{ color: colors.muted, fontSize: 14 }}>
              Did you mean{' '}
              <Text style={{ color: colors.primary, fontWeight: '700' }}>{fix}</Text>?
            </Text>
          </Pressable>
        )}
      </View>
    );
  };

  const passwordField = (label = 'Password') => input(label, password, setPassword, {
    ref: passwordRef,
    placeholder: 'At least 8 characters',
    secureTextEntry: !showPassword,
    autoCapitalize: 'none', autoCorrect: false,
    textContentType: step === 'signup' || verifyKind === 'recovery' ? 'newPassword' : 'password',
    returnKeyType: 'go',
    onSubmitEditing: step === 'signin' ? doSignIn : step === 'signup' ? doSignUp : undefined,
  }, (
    <Pressable onPress={() => setShowPassword(v => !v)} hitSlop={8}
      accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
      style={s.eye}>
      <Icon name={showPassword ? 'eye.slash.fill' : 'eye.fill'} size={19} color={colors.muted} weight="semibold" />
    </Pressable>
  ), fieldErrors.password);

  // App Store 4.8: on iOS, Google/Facebook may only be offered
  // alongside Sign in with Apple — enforced here, not by rollout order.
  const appleGate = Platform.OS !== 'ios' || !!auth.providers?.apple;
  const anySocial = !!((appleGate && auth.providers?.google) || auth.providers?.apple
    || (appleGate && auth.providers?.facebook));
  const socialButtons = !anySocial ? null : (
    <>
      {appleGate && !!auth.providers?.google && <PressScale onPress={() => social('google', 'Google')} disabled={busy !== null}
        accessibilityLabel="Continue with Google"
        style={[s.providerBtn, { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }]}>
        {busy === 'google' ? <ActivityIndicator color={colors.primary} /> : <GoogleLogo size={20} />}
        <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>Continue with Google</Text>
      </PressScale>}
      {!!auth.providers?.apple && <PressScale onPress={() => social('apple', 'Apple')} disabled={busy !== null}
        accessibilityLabel="Continue with Apple"
        style={[s.providerBtn, { backgroundColor: dark ? '#FFFFFF' : '#000000' }]}>
        {busy === 'apple'
          ? <ActivityIndicator color={dark ? '#000000' : '#FFFFFF'} />
          : <Icon name="apple.logo" size={19} color={dark ? '#000000' : '#FFFFFF'} weight="semibold" />}
        <Text style={{ color: dark ? '#000000' : '#FFFFFF', fontSize: 16, fontWeight: '600' }}>
          Continue with Apple
        </Text>
      </PressScale>}
      {appleGate && !!auth.providers?.facebook && <PressScale onPress={() => social('facebook', 'Facebook')} disabled={busy !== null}
        accessibilityLabel="Continue with Facebook"
        style={[s.providerBtn, { backgroundColor: '#1877F2' }]}>
        {busy === 'facebook' ? <ActivityIndicator color="#FFFFFF" /> : <FacebookLogo size={22} />}
        <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '600' }}>Continue with Facebook</Text>
      </PressScale>}
      <View style={s.divider}>
        <View style={[s.dividerLine, { backgroundColor: colors.separator }]} />
        <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '500' }}>or sign up with email</Text>
        <View style={[s.dividerLine, { backgroundColor: colors.separator }]} />
      </View>
    </>
  );

  const banners = (
    <>
      {!auth.configured && (
        <View accessibilityLiveRegion="polite" style={[s.banner, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}>
          <IconTile icon="person.crop.circle.badge.clock" size={34} />
          <Text style={[s.bannerText, { color: colors.text }]}>
            Sign-in is not available right now. ALQIRAA is complete
            without an account — continue without signing and everything works.
          </Text>
        </View>
      )}
      {!!notice && !error && (
        <View accessibilityLiveRegion="polite" style={[s.banner, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}>
          <IconTile icon="checkmark.circle.fill" size={34} />
          <Text style={[s.bannerText, { color: colors.text }]}>{notice}</Text>
        </View>
      )}
      {!!error && (
        <View accessibilityLiveRegion="polite" style={[s.banner, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
          <IconTile icon="exclamationmark.circle.fill" size={34} danger />
          <Text style={[s.bannerText, { color: colors.text }]}>{error}</Text>
        </View>
      )}
    </>
  );

  const header = (title: string, sub: string) => (
    <FadeIn delay={30}>
      {/* No custom back pill: pushed auth uses the native Stack
          header back. First-launch (modal, no stack) keeps a plain
          iOS-style text back to the splash options. */}
      {!!firstLaunch && (
        <Pressable onPress={() => go('splash')} hitSlop={8}
          accessibilityRole="button" accessibilityLabel="Back"
          style={({ pressed }) => [s.back, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
          <Icon name="chevron.left" size={17} color={colors.primary} weight="semibold" />
          <Text style={{ color: colors.primary, fontSize: 17 }}>Back</Text>
        </Pressable>
      )}
      <HeroGradient style={s.formHero}>
        <View style={s.formHeroRow}>
          <Image source={LOGO} style={s.logoSmall} resizeMode="contain" accessibilityLabel="ALQIRAA logo" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text accessibilityRole="header" style={[s.title, { color: colors.heroText }]}>{title}</Text>
            <Text style={[s.formSub, { color: colors.heroMuted }]}>{sub}</Text>
          </View>
        </View>
      </HeroGradient>
    </FadeIn>
  );

  const headerTitle = step === 'signup' ? 'Sign Up'
    : step === 'forgot' ? 'Forgot password'
    : step === 'verify' || step === 'code' ? 'Verification' : 'Sign In';
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {!firstLaunch && (
        <Stack.Screen options={{ title: translate(settings.uiLanguage, headerTitle) }} />
      )}
      <ScrollView contentContainerStyle={{
        paddingTop: firstLaunch ? Math.max(insets.top, Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 0) + space.lg : space.lg,
        paddingBottom: Math.max(insets.bottom, 16) + 64,
        paddingHorizontal: space.xl, flexGrow: 1,
      }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        {step === 'splash' && (
          <FadeIn delay={30}>
            <HeroGradient style={s.splashHero}>
              <View style={s.splash}>
                <Text accessibilityLanguage="ar" style={[arabicText(22), s.bismillah, { color: colors.heroGold }]}>{BISMILLAH}</Text>
                <Image source={LOGO} style={s.logo} resizeMode="contain" accessibilityLabel="ALQIRAA logo" />
                <Text style={[s.appName, { color: colors.heroText }]}>ALQIRAA</Text>
                <Text style={[s.sub, s.subCentred, { color: colors.heroMuted }]}>
                  The complete Quran, hadith, prayer times and adhkar — free
                  forever, no ads, no paywall. An account only syncs your
                  library across devices.
                </Text>
              </View>
            </HeroGradient>
            {banners}
            {auth.user && auth.pendingRecovery ? (
              <>
                <PrimaryButton label="Choose a new password" icon="lock.rotation"
                  onPress={() => router.replace('/auth-callback')} />
                <Text style={[s.hint, { color: colors.muted, textAlign: 'center' }]}>
                  Signed in as {auth.user.email ?? 'your account'}
                </Text>
              </>
            ) : auth.user ? (
              <>
                <PrimaryButton label="Continue" icon="checkmark" onPress={() => finish('account')} />
                <Text style={[s.hint, { color: colors.muted, textAlign: 'center' }]}>
                  Signed in as {auth.user.email ?? 'your account'}
                </Text>
              </>
            ) : (
              <>
                <PrimaryButton label="Sign in" icon="person.crop.circle.fill" onPress={() => go('signin')} />
                <View style={{ height: space.md }} />
                <SecondaryButton label="Sign up" icon="person.crop.circle.badge.plus" onPress={() => go('signup')} />
                <Group style={s.guestGroup}>
                  <Row icon="person.crop.circle.fill" title="Continue without signing"
                    subtitle="Everything in ALQIRAA works without an account. You can sign in later from your profile."
                    onPress={() => finish('guest')} last />
                </Group>
              </>
            )}
          </FadeIn>
        )}

        {step === 'signin' && (
          <>
            {header('Sign in', 'Welcome back. Your bookmarks and reading progress sync across your devices.')}
            {banners}
            {input('Email', email, setEmail, {
              placeholder: 'you@example.com', keyboardType: 'email-address',
              autoCapitalize: 'none', autoCorrect: false,
              autoComplete: 'email', textContentType: 'emailAddress',
              returnKeyType: 'next',
              onSubmitEditing: () => passwordRef.current?.focus(),
            }, undefined, fieldErrors.email)}
            {passwordField()}
            <PrimaryButton label={busy === 'signin' ? 'Signing in…' : 'Sign in'}
              icon="arrow.right.circle.fill" disabled={busy !== null} onPress={doSignIn} />
            <View style={s.rowBetween}>
              <Pressable onPress={() => go('forgot')} hitSlop={8}
                accessibilityRole="button" accessibilityLabel="Forgot password"
                style={({ pressed }) => [s.link, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                <Text style={{ color: colors.primary, fontSize: 15, fontWeight: '600' }}>Forgot password?</Text>
              </Pressable>
              <Pressable onPress={doEmailCode} hitSlop={8} disabled={busy !== null}
                accessibilityRole="button" accessibilityLabel="Email me a sign-in code instead"
                style={({ pressed }) => [s.link, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                <Text style={{ color: colors.primary, fontSize: 15, fontWeight: '600' }}>
                  {busy === 'code' ? 'Sending…' : 'Email me a code instead'}
                </Text>
              </Pressable>
            </View>
            <Pressable onPress={() => go('signup')} accessibilityRole="button"
              accessibilityLabel="Create an account"
              style={({ pressed }) => [s.textButton, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text style={{ color: colors.muted, fontSize: 15 }}>
                New to ALQIRAA? <Text style={{ color: colors.primary, fontWeight: '700' }}>Sign up</Text>
              </Text>
            </Pressable>
          </>
        )}

        {step === 'signup' && (
          <>
            {header('Create your account', 'Free forever. An account syncs your library — it never unlocks features, because nothing is locked.')}
            {banners}
            {socialButtons}
            {input('Email', email, setEmail, {
              placeholder: 'you@example.com', keyboardType: 'email-address',
              autoCapitalize: 'none', autoCorrect: false,
              autoComplete: 'email', textContentType: 'emailAddress',
              returnKeyType: 'next',
              onSubmitEditing: () => passwordRef.current?.focus(),
            }, undefined, fieldErrors.email)}
            {input('Phone number (optional)', phone, setPhone, {
              placeholder: '+353 …', keyboardType: 'phone-pad',
              autoComplete: 'tel', textContentType: 'telephoneNumber',
              returnKeyType: 'next',
              onSubmitEditing: () => passwordRef.current?.focus(),
            }, undefined, fieldErrors.phone)}
            {passwordField('Create a password')}
            <Text style={[s.hint, { color: colors.muted, marginTop: -space.sm }]}>
              Your email is your sign-in. Your phone number is optional and saved to your profile.
            </Text>
            <PrimaryButton label={busy === 'signup' ? 'Creating account…' : 'Sign up'}
              icon="person.crop.circle.badge.plus" disabled={busy !== null} onPress={doSignUp} />
            <Pressable onPress={() => go('signin')} accessibilityRole="button"
              accessibilityLabel="Sign in instead"
              style={({ pressed }) => [s.textButton, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text style={{ color: colors.muted, fontSize: 15 }}>
                Already have an account? <Text style={{ color: colors.primary, fontWeight: '700' }}>Sign in</Text>
              </Text>
            </Pressable>
          </>
        )}

        {step === 'forgot' && (
          <>
            {header('Forgot password', 'Enter your account email and we will send you a verification email to reset it.')}
            {banners}
            {input('Email', email, setEmail, {
              placeholder: 'you@example.com', keyboardType: 'email-address',
              autoCapitalize: 'none', autoCorrect: false,
              autoComplete: 'email', textContentType: 'emailAddress',
              returnKeyType: 'send', onSubmitEditing: doForgot,
            }, undefined, fieldErrors.email)}
            <PrimaryButton label={busy === 'forgot' ? 'Sending…' : 'Send verification email'}
              icon="envelope.fill" disabled={busy !== null} onPress={doForgot} />
          </>
        )}

        {step === 'verify' && (
          <>
            {header('Verification',
              verifyKind === 'recovery'
                ? 'Tap the link in the email to finish, or enter the 6-digit code with your new password.'
                : 'Tap the link in the email to finish, or enter the 6-digit code if one is shown.')}
            {banners}
            {verifyKind === 'recovery' && passwordField('New password')}
            <Text style={[s.label, { color: colors.text }]}>6-digit code</Text>
            <Pressable onPress={() => codeRef.current?.focus()}
              accessibilityRole="button" accessibilityLabel="6-digit verification code"
              style={s.codeBoxes}>
              {Array.from({ length: 6 }).map((_, i) => (
                <View key={i} style={[s.codeBox, {
                  backgroundColor: code[i] ? colors.primarySoft : colors.surface2,
                  borderColor: i === code.length ? colors.primary : colors.border,
                  borderWidth: i === code.length ? 2 : 1,
                }]}>
                  <Text style={[s.codeDigit, { color: colors.text }]}>{code[i] ?? ''}</Text>
                </View>
              ))}
              <TextInput
                ref={codeRef as never}
                value={code}
                onChangeText={t => {
                  const digits = t.replace(/\D/g, '').slice(0, 6);
                  setCode(digits); setError(null);
                  if (digits.length === 6) void doVerify(digits);
                }}
                accessibilityLabel="Enter the 6-digit code"
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                autoFocus caretHidden
                style={s.codeHiddenInput} />
            </Pressable>
            <PrimaryButton
              label={busy === 'verify' ? 'Verifying…' : verifyKind === 'recovery' ? 'Verify and set password' : 'Verify and sign in'}
              icon="checkmark.circle.fill"
              disabled={busy !== null || code.length !== 6}
              onPress={() => doVerify(code)} />
            <View style={s.rowBetween}>
              <Pressable disabled={resendIn > 0 || busy !== null} onPress={resend} hitSlop={8}
                accessibilityRole="button" accessibilityLabel="Resend email"
                style={({ pressed }) => [s.link, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                <Text style={{ color: resendIn > 0 ? colors.muted : colors.primary, fontSize: 15, fontWeight: '600' }}>
                  {busy === 'resend' ? 'Sending…' : resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend email'}
                </Text>
              </Pressable>
              <Pressable onPress={() => go('signin')} hitSlop={8}
                accessibilityRole="button" accessibilityLabel="Back to sign in"
                style={({ pressed }) => [s.link, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                <Text style={{ color: colors.primary, fontSize: 15, fontWeight: '600' }}>Back to sign in</Text>
              </Pressable>
            </View>
            <Text style={[s.hint, { color: colors.muted }]}>
              Check your spam folder if the email does not arrive within a minute.
            </Text>
          </>
        )}

        <FadeIn delay={140}>
          <Card style={s.privacy}>
            <View style={s.privacyRow}>
              <IconTile icon="lock.shield.fill" size={38} />
              <Text style={[s.privacyTitle, { color: colors.text }]}>Your data stays yours</Text>
            </View>
            <Text style={[s.privacyBody, { color: colors.muted }]}>
              Signing in only syncs your bookmarks, settings and reading
              progress between your devices. No ads, no tracking, nothing
              sold — ever. Precise location never leaves your device. You
              can delete your account at any time from your profile.
            </Text>
          </Card>
        </FadeIn>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  emailFix: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginTop: -space.sm, marginBottom: space.md, paddingVertical: 4,
  },
  splashHero: { marginTop: space.md, marginBottom: space.xxl },
  splash: { alignItems: 'center', paddingVertical: space.sm },
  bismillah: { textAlign: 'center', marginBottom: space.lg },
  guestGroup: { marginTop: space.lg, marginHorizontal: 0 },
  formHero: { marginBottom: space.xxl },
  formHeroRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  formSub: { ...typeScale.subhead, lineHeight: 21, marginTop: space.xs },
  logo: { width: 136, height: 142, borderRadius: 30, marginBottom: space.lg, borderWidth: 1, borderColor: 'rgba(227,200,120,0.55)' },
  logoSmall: { width: 62, height: 65, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(227,200,120,0.55)' },
  appName: { ...typeScale.largeTitle, letterSpacing: 1, textAlign: 'center' },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5 },
  sub: { ...typeScale.subhead, lineHeight: 22, marginTop: space.sm, marginBottom: space.xxl },
  subCentred: { textAlign: 'center', marginBottom: 0 },
  back: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    minHeight: 44, alignSelf: 'flex-start', marginBottom: space.sm,
  },
  label: { ...typeScale.subhead, fontWeight: '600', marginBottom: space.sm },
  fieldError: { ...typeScale.footnote, marginTop: space.sm },
  inputWrap: {
    flexDirection: 'row', alignItems: 'center',
    borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: space.md, minHeight: 60, gap: space.md,
  },
  input: { flex: 1, fontSize: 17, letterSpacing: -0.1, paddingVertical: space.md },
  eye: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  hint: { ...typeScale.footnote, marginBottom: space.lg, marginTop: space.md },
  banner: {
    flexDirection: 'row', gap: space.md, alignItems: 'center',
    borderWidth: 1, borderRadius: radius.lg, padding: space.lg, marginBottom: space.lg,
  },
  bannerText: { fontSize: 14, lineHeight: 20, flex: 1 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginVertical: space.xl },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth },
  providerBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
    borderRadius: radius.lg, minHeight: 54, marginBottom: space.md,
  },
  textButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: space.sm },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.sm },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.xs },
  codeBoxes: {
    flexDirection: 'row', gap: space.sm, justifyContent: 'space-between',
    marginBottom: space.lg, position: 'relative',
  },
  codeBox: {
    flex: 1, height: 64, borderRadius: radius.lg,
    alignItems: 'center', justifyContent: 'center',
  },
  codeDigit: { fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  codeHiddenInput: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0 },
  privacy: { marginTop: space.xxl },
  privacyRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md },
  privacyTitle: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  privacyBody: { fontSize: 14, lineHeight: 20 },
});
