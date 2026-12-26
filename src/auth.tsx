/**
 * ALQIRAA optional account (Supabase Auth).
 *
 * Zakaria's rule: "we're not gathering data from the user but it's kind
 * of more legit if the user can sign in and have his information."
 * So an account is OPTIONAL, never a gate: the app is complete and free
 * signed out, and everything works with no backend configured at all.
 *
 * Honest states, no fake auth:
 *  - No EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY in the
 *    build  ->  `configured: false`, every action returns an error, and
 *    the UI says "Accounts coming soon". Nothing pretends to sign in.
 *  - Configured -> real Supabase Auth: passwordless email code (OTP),
 *    Sign in with Apple and Google via Supabase OAuth in an
 *    expo-web-browser auth session, session persisted in AsyncStorage,
 *    and src/sync.ts mirroring bookmarks/settings/reading progress.
 *
 * Wiring (coordinator, app/_layout.tsx): AuthProvider must sit INSIDE
 * StoreProvider — it reads the store to build sync snapshots:
 *
 *   <StoreProvider>
 *     <AuthProvider>
 *       <Tabs />
 *     </AuthProvider>
 *   </StoreProvider>
 *
 * If the provider is missing, useAuth() returns an inert signed-out
 * value instead of throwing, so profile/auth screens degrade to the
 * honest "coming soon" state rather than crashing the app.
 *
 * Setup instructions for Zakaria: SUPABASE_SETUP.md (free tier).
 */
import 'react-native-url-polyfill/auto';
import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from './storage';
import { secureStorage } from './secureStorage';
import { sanitizeAvatarUri } from './profilePhoto';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';
import { sanitizeHistory, useStore } from './store';
import { fetchWithTimeout, friendlyMessage, isTimeout, withTimeout } from './net';
import {
  clearSync, configureSync, getSyncState, scheduleSync, subscribeSync,
  syncNow as runSyncNow, toSyncedSettings,
  type SyncAdapter, type SyncState, type UserDataPayload,
} from './sync';

export type AuthResult = { ok: true } | { ok: false; error: string };
export type OAuthProvider = 'apple' | 'google' | 'facebook';

export type AuthCtx = {
  /** True only when Supabase URL + anon key are baked into this build. */
  configured: boolean;
  /** Which sign-in methods the live backend actually has enabled
   *  (null = not checked yet / unreachable). Buttons for disabled
   *  providers are never shown as if they work. */
  providers: { email: boolean; apple: boolean; google: boolean; facebook: boolean } | null;
  /** Probe the backend for enabled providers. Called by the auth
   *  screen only — never on launch for users who never sign in. */
  loadProviders: () => void;
  /** True while the persisted session is being restored. */
  loading: boolean;
  user: User | null;
  session: Session | null;
  /** Local display name; works signed out, syncs when signed in. */
  profileName: string;
  setProfileName: (name: string) => void;
  /** Editable profile: bio, avatar colour, reading goal (sync when
   *  signed in) and avatar photo URI (on-device only). */
  profile: { bio: string; avatarColor: string; goal: string; avatarUri: string };
  setProfile: (patch: Partial<{ bio: string; avatarColor: string; goal: string; avatarUri: string }>) => void;
  sync: SyncState;
  syncNow: () => Promise<void>;
  /** Email a 6-digit sign-in code (creates the account if new). */
  signInWithEmail: (email: string) => Promise<AuthResult>;
  verifyEmailCode: (email: string, code: string) => Promise<AuthResult>;
  signInWithProvider: (provider: OAuthProvider) => Promise<AuthResult>;
  /** Create account with email + password (phone kept as profile info;
   *  SMS verification needs a paid provider — never faked). */
  signUp: (email: string, password: string, phone?: string) => Promise<AuthResult & { needsConfirmation?: boolean }>;
  signInWithPassword: (email: string, password: string) => Promise<AuthResult>;
  /** Email a password-reset code/link. */
  resetPassword: (email: string) => Promise<AuthResult>;
  /** Verify the reset code and set a new password. */
  verifyRecovery: (email: string, code: string, newPassword: string) => Promise<AuthResult>;
  /** Verify the sign-up confirmation code. */
  verifySignup: (email: string, code: string) => Promise<AuthResult>;
  /** Re-send the sign-up confirmation email (not an OTP code). */
  resendSignup: (email: string) => Promise<AuthResult>;
  /** True after a password-reset link signed the user in: they still
   *  owe a new password (auth-callback shows the form). */
  pendingRecovery: boolean;
  /** Set a new password for the current session; clears pendingRecovery. */
  updatePassword: (newPassword: string) => Promise<AuthResult>;
  /** Forget the local profile + sync timestamps (Clear all data /
   *  account deletion) without the reset looking like a fresh edit
   *  that would win last-write-wins on the next sign-in. */
  resetLocalProfile: () => Promise<void>;
  /** Signs out; local data stays on this device. */
  signOut: () => Promise<AuthResult>;
  /**
   * Deletes the account server-side (delete_user RPC, see
   * SUPABASE_SETUP.md), then wipes local ALQIRAA data. If the server
   * call fails, nothing is wiped and the error is returned.
   */
  deleteAccount: () => Promise<AuthResult>;
};

const PROFILE_NAME_KEY = 'alqiraa:profileName';
const PROFILE_KEY = 'alqiraa:profile';
const DATA_UPDATED_KEY = 'alqiraa:dataUpdatedAt';
const DATA_HASH_KEY = 'alqiraa:dataHash';

/**
 * OAuth redirect. In a dev/production build this is
 * `alqiraa://auth-callback`; in Expo Go it is an `exp://…` URL.
 * Both patterns must be allow-listed in Supabase (SUPABASE_SETUP.md).
 * openAuthSessionAsync intercepts the redirect, so no route file is
 * needed for the normal flow.
 */
export const AUTH_REDIRECT_URL = Linking.createURL('auth-callback');

// Web only: lets the OAuth popup hand the result back and close itself.
if (Platform.OS === 'web') {
  try { WebBrowser.maybeCompleteAuthSession(); } catch { /* not in a popup */ }
}

function readEnv(): { url: string; anonKey: string } {
  // Static process.env access so Expo inlines EXPO_PUBLIC_* at build time.
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL
    ?? (typeof extra.supabaseUrl === 'string' ? extra.supabaseUrl : '');
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY
    ?? (typeof extra.supabaseAnonKey === 'string' ? extra.supabaseAnonKey : '');
  return { url: url.trim(), anonKey: anonKey.trim() };
}

const ENV = readEnv();

/** Fail closed if a privileged key was pasted into the public anon
 *  slot: EXPO_PUBLIC_* is inlined into the shipped bundle, so a
 *  service_role/secret key there would bypass RLS for everyone. */
function anonKeyOk(key: string, hostRef: string): boolean {
  if (key.startsWith('sb_secret_')) return false;
  if (key.startsWith('sb_publishable_')) return key.length > 20;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as
      { role?: unknown; ref?: unknown };
    if (payload.role !== 'anon') return false;
    // A key minted for a different project must not pair with this host.
    return typeof payload.ref !== 'string' || payload.ref === hostRef;
  } catch {
    return false;
  }
}

export const SUPABASE_CONFIGURED = (() => {
  if (ENV.anonKey.length <= 20 || /your-|placeholder/i.test(ENV.anonKey)) return false;
  try {
    const u = new URL(ENV.url);
    // Pin the backend host: only a real Supabase project host may
    // receive the anon key and all auth/session traffic.
    const m = /^([a-z0-9-]+)\.supabase\.co$/.exec(u.hostname);
    if (u.protocol !== 'https:' || u.port !== '' || !m || /abcdefghijkl|your-/i.test(u.hostname)) return false;
    return anonKeyOk(ENV.anonKey, m[1]);
  } catch {
    return false;
  }
})();

/** bcrypt truncates past 72 BYTES (not characters): a longer new
 *  password would silently differ from what was typed. */
const passwordBytesOk = (pw: string): boolean =>
  pw.length >= 8 && new TextEncoder().encode(pw).length <= 72;
const PENDING_RECOVERY_KEY = 'alqiraa:pendingRecovery';

let clientSingleton: SupabaseClient | null = null;

/** Shared Supabase client, or null when accounts aren't configured. */
export function getSupabase(): SupabaseClient | null {
  if (!SUPABASE_CONFIGURED) return null;
  if (!clientSingleton) {
    clientSingleton = createClient(ENV.url, ENV.anonKey, {
      auth: {
        storage: secureStorage,
        // Managed manually below: with autoRefreshToken:true the
        // 30s ticker starts at client creation and reads secure
        // storage every tick forever, even signed out. We start it
        // only while a session exists and the app is foregrounded.
        autoRefreshToken: false,
        persistSession: true,
        // No URL bar on native; OAuth returns via the auth session below.
        detectSessionInUrl: false,
        flowType: 'pkce',
      },
    });
  }
  return clientSingleton;
}

const NOT_CONFIGURED: AuthResult = {
  ok: false,
  error: 'Accounts are not available right now. ALQIRAA works fully without an account.',
};

/** Inert fallback so screens never crash if the provider isn't wired. */
const FALLBACK: AuthCtx = {
  configured: SUPABASE_CONFIGURED,
  providers: null,
  loadProviders: () => {},
  loading: false,
  user: null,
  session: null,
  profileName: '',
  profile: { bio: '', avatarColor: '', goal: '', avatarUri: '' },
  setProfile: () => {},
  setProfileName: name => {
    AsyncStorage.setItem(PROFILE_NAME_KEY, name.trim()).catch(() => {});
  },
  sync: { status: 'disabled', lastSyncedAt: null, error: null },
  syncNow: async () => {},
  signInWithEmail: async () => NOT_CONFIGURED,
  verifyEmailCode: async () => NOT_CONFIGURED,
  signInWithProvider: async () => NOT_CONFIGURED,
  signUp: async () => NOT_CONFIGURED,
  signInWithPassword: async () => NOT_CONFIGURED,
  resetPassword: async () => NOT_CONFIGURED,
  verifyRecovery: async () => NOT_CONFIGURED,
  verifySignup: async () => NOT_CONFIGURED,
  resendSignup: async () => NOT_CONFIGURED,
  pendingRecovery: false,
  updatePassword: async () => NOT_CONFIGURED,
  resetLocalProfile: async () => {
    await AsyncStorage.multiRemove([PROFILE_NAME_KEY, PROFILE_KEY]).catch(() => {});
  },
  signOut: async () => ({ ok: true }),
  deleteAccount: async () => NOT_CONFIGURED,
};

const AuthContext = createContext<AuthCtx | null>(null);

export function useAuth(): AuthCtx {
  return useContext(AuthContext) ?? FALLBACK;
}

function friendlyError(e: unknown, fallback: string): string {
  // Raw Supabase/network strings never reach the screen.
  return friendlyMessage(e, fallback);
}

/** Local calendar day (the store's history keys are local, not UTC). */
function localDayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const cleanAvatarColor = (v: unknown): string =>
  typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : '';

type ProfileState = { bio: string; avatarColor: string; goal: string; avatarUri: string };
function sanitizeProfile(raw: unknown): ProfileState {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown> : {};
  return {
    bio: typeof r.bio === 'string' ? r.bio.slice(0, 160) : '',
    avatarColor: cleanAvatarColor(r.avatarColor),
    goal: typeof r.goal === 'string' ? r.goal.slice(0, 80) : '',
    avatarUri: sanitizeAvatarUri(r.avatarUri),
  };
}

/** Remove Supabase's persisted session token(s) from AsyncStorage.
 *  Needed when sign-out/deletion could not complete server-side:
 *  otherwise the next launch silently resurrects the session. */
async function clearPersistedSession(): Promise<void> {
  try {
    const ref = new URL(ENV.url).hostname.split('.')[0];
    for (const k of [`sb-${ref}-auth-token`, `sb-${ref}-auth-token-code-verifier`])
      await secureStorage.removeItem(k).catch(() => {});
    const keys = await AsyncStorage.getAllKeys();
    const sessionKeys = keys.filter(k => k.startsWith('sb-') && k.includes('auth-token'));
    if (sessionKeys.length) await AsyncStorage.multiRemove(sessionKeys);
  } catch { /* best effort */ }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const store = useStore();
  const supabase = getSupabase();

  const [loading, setLoading] = useState(!!supabase);
  const [session, setSession] = useState<Session | null>(null);
  const [profileName, setProfileNameState] = useState('');
  const [profile, setProfileState] = useState({ bio: '', avatarColor: '', goal: '', avatarUri: '' });
  const profileRef = useRef(profile);
  const [sync, setSync] = useState<SyncState>(getSyncState);
  const [providers, setProviders] = useState<AuthCtx['providers']>(null);
  const providersRef = useRef<AuthCtx['providers']>(null);

  /* Ask the live backend which providers are really enabled, so the
   * sign-in screen never offers a button that only errors. Only
   * when an auth screen is actually shown (loadProviders): probing
   * on every launch beaconed IP + launch timing for users who
   * never sign in. */
  const providersProbeRef = useRef(false);
  const loadProviders = useCallback(() => {
    if (!SUPABASE_CONFIGURED || providersProbeRef.current) return;
    providersProbeRef.current = true;
    (async () => {
      try {
        const res = await fetchWithTimeout(`${ENV.url}/auth/v1/settings`, {
          timeoutMs: 8000,
          init: { headers: { apikey: ENV.anonKey } },
        });
        if (!res.ok) { providersProbeRef.current = false; return; }
        const j = await res.json() as { external?: Record<string, boolean> };
        if (j.external) {
          providersRef.current = {
            email: !!j.external.email,
            apple: !!j.external.apple,
            google: !!j.external.google,
            facebook: !!j.external.facebook,
          };
          setProviders({
            email: !!j.external.email,
            apple: !!j.external.apple,
            google: !!j.external.google,
            facebook: !!j.external.facebook,
          });
        } else providersProbeRef.current = false;
      } catch {
        providersProbeRef.current = false; // retry next auth screen
      }
    })();
  }, []);

  // Latest-value refs so the sync adapter (created once per sign-in)
  // never reads stale store state.
  const storeRef = useRef(store);
  storeRef.current = store;
  const profileNameRef = useRef('');
  const dataUpdatedAtRef = useRef(0);
  const hashesRef = useRef<{ lww: string; other: string } | null>(null);
  const persistedHashesRef = useRef<{ lww: string; other: string } | null>(null);
  const [metaReady, setMetaReady] = useState(false);
  const suppressUntilRef = useRef(0);
  const configuredForRef = useRef<string | null>(null);
  const sessionGenRef = useRef(0);
  const hasSessionRef = useRef(false);
  const autoRefreshOnRef = useRef(false);
  const deletingRef = useRef(false);
  const profileDirtyRef = useRef(false);
  const [pendingRecovery, setPendingRecoveryState] = useState(false);
  const pendingRecoveryRef = useRef(false);
  /** Persisted (secure storage, keyed to the user id) so killing the
   *  app mid-recovery cannot turn the recovery session into a full
   *  sign-in with the old password still valid. */
  const setPendingRecovery = useCallback((pending: boolean, userId?: string) => {
    pendingRecoveryRef.current = pending;
    setPendingRecoveryState(pending);
    if (pending) {
      secureStorage.setItem(PENDING_RECOVERY_KEY, userId ?? '').catch(() => {});
      configuredForRef.current = null;
      clearSync(); // no sync until the password is rotated
    } else {
      secureStorage.removeItem(PENDING_RECOVERY_KEY).catch(() => {});
    }
  }, []);

  /* Local profile name + sync metadata (works with no backend). */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [name, profileRaw, updated, hash] = await Promise.all([
          AsyncStorage.getItem(PROFILE_NAME_KEY),
          AsyncStorage.getItem(PROFILE_KEY),
          AsyncStorage.getItem(DATA_UPDATED_KEY),
          AsyncStorage.getItem(DATA_HASH_KEY),
        ]);
        // An edit made before this load landed wins over the stored
        // copy — otherwise a fast profile edit was silently reverted.
        if (!profileDirtyRef.current) {
          if (name) {
            const clean = name.trim().slice(0, 40);
            profileNameRef.current = clean; setProfileNameState(clean);
          }
          if (profileRaw) {
            try {
              const parsed = sanitizeProfile(JSON.parse(profileRaw));
              profileRef.current = parsed; setProfileState(parsed);
            } catch { /* keep defaults */ }
          }
        }
        const updatedAt = Number(updated) || 0;
        // A clock-skewed far-future timestamp would win LWW forever.
        dataUpdatedAtRef.current = Math.min(updatedAt, Date.now() + 5 * 60 * 1000);
        try {
          const parsedHash = hash ? JSON.parse(hash) : null;
          if (parsedHash && typeof parsedHash.lww === 'string'
            && typeof parsedHash.other === 'string') {
            persistedHashesRef.current = parsedHash;
          }
        } catch { /* older hash format: baseline afresh, no bump */ }
      } catch { /* fresh install */ }
      if (alive) setMetaReady(true);
    })();
    return () => { alive = false; };
  }, []);

  const setProfileName = useCallback((name: string) => {
    profileDirtyRef.current = true;
    const trimmed = name.trim().slice(0, 40);
    profileNameRef.current = trimmed;
    setProfileNameState(trimmed);
    if (trimmed) AsyncStorage.setItem(PROFILE_NAME_KEY, trimmed).catch(() => {});
    else AsyncStorage.removeItem(PROFILE_NAME_KEY).catch(() => {});
    // The store-change effect below bumps updatedAt + schedules sync.
  }, []);

  const setProfile = useCallback((patch: Partial<ProfileState>) => {
    profileDirtyRef.current = true;
    const next = sanitizeProfile({ ...profileRef.current, ...patch });
    profileRef.current = next;
    setProfileState(next);
    AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const resetLocalProfile = useCallback(async () => {
    // The wipe itself must not look like a fresh edit (it would win
    // LWW at the next sign-in and push defaults over the account).
    suppressUntilRef.current = Date.now() + 5000;
    profileDirtyRef.current = true;
    profileNameRef.current = '';
    setProfileNameState('');
    profileRef.current = { bio: '', avatarColor: '', goal: '', avatarUri: '' };
    setProfileState(profileRef.current);
    dataUpdatedAtRef.current = 0;
    hashesRef.current = null;
    persistedHashesRef.current = null;
    await AsyncStorage.multiRemove([
      PROFILE_NAME_KEY, PROFILE_KEY, DATA_UPDATED_KEY, DATA_HASH_KEY,
      'alqiraa:lastSyncedAt',
    ]).catch(() => {});
  }, []);

  /* Sync state -> React state. */
  useEffect(() => subscribeSync(setSync), []);

  /**
   * Watch local data and decide what a change means for sync:
   *  - settings / profile / lastRead are last-write-wins, so editing
   *    them bumps `dataUpdatedAt`;
   *  - bookmarks (union-merged) and reading counts (per-day max)
   *    only schedule a sync. Bumping the LWW clock for them meant
   *    merely reading on a stale device reverted the other device's
   *    newer settings/profile at the next sync.
   * The avatar photo is device-only, so it is in neither hash.
   * Nothing is judged until the store AND the sync metadata have
   * hydrated: before that, defaults-vs-stored looked like an edit on
   * every launch and this device always won LWW.
   */
  const lwwHash = JSON.stringify({
    s: toSyncedSettings(store.settings),
    l: store.lastRead,
    n: profileName,
    p: { bio: profile.bio, avatarColor: profile.avatarColor, goal: profile.goal },
  });
  const otherHash = JSON.stringify({ b: store.bookmarks, t: store.readToday, pl: store.playlists });
  const storeHydrated = store.hydrated;
  useEffect(() => {
    if (!metaReady || !storeHydrated) return;
    const current = { lww: lwwHash, other: otherHash };
    const previous = hashesRef.current;
    if (previous && previous.lww === current.lww && previous.other === current.other) return;
    hashesRef.current = current;
    AsyncStorage.setItem(DATA_HASH_KEY, JSON.stringify(current)).catch(() => {});
    if (Date.now() < suppressUntilRef.current) return; // remote apply / wipe
    if (!previous) {
      // First observation this launch. Only a difference from the
      // persisted hashes (same format) counts as an edit — that is
      // an edit made before hydration finished. A format change or
      // a fresh install just baselines.
      const persisted = persistedHashesRef.current;
      if (!persisted || persisted.lww === current.lww) {
        if (persisted && persisted.other !== current.other) scheduleSync();
        return;
      }
    } else if (previous.lww === current.lww) {
      scheduleSync(); // bookmarks / reading only: no LWW bump
      return;
    }
    dataUpdatedAtRef.current = Date.now();
    AsyncStorage.setItem(DATA_UPDATED_KEY, String(dataUpdatedAtRef.current)).catch(() => {});
    scheduleSync(); // no-op signed out; the timestamp still counts later
  }, [lwwHash, otherHash, metaReady, storeHydrated]);

  /* Adapter bridging sync.ts <-> store. Stable via refs. */
  const adapter = useMemo<SyncAdapter>(() => ({
    getLocal: async (): Promise<UserDataPayload> => {
      const s = storeRef.current;
      let history: Record<string, number> = {};
      try {
        const raw = await AsyncStorage.getItem('alqiraa:history');
        if (raw) history = sanitizeHistory(JSON.parse(raw));
      } catch { /* history is best-effort */ }
      return {
        version: 1,
        updatedAt: dataUpdatedAtRef.current,
        profileName: profileNameRef.current,
        profile: {
          bio: profileRef.current.bio,
          avatarColor: profileRef.current.avatarColor,
          goal: profileRef.current.goal,
        },
        settings: toSyncedSettings(s.settings),
        bookmarks: s.bookmarks,
        lastRead: s.lastRead,
        history,
        playlists: s.playlists,
      };
    },
    applyMerged: async (
      merged: UserDataPayload,
      opts?: { authoritative?: boolean },
    ) => {
      const authoritative = opts?.authoritative === true;
      const s = storeRef.current;
      // Store writes below must not look like fresh local edits.
      suppressUntilRef.current = Date.now() + 1200;

      if (merged.profileName !== profileNameRef.current) {
        profileDirtyRef.current = true; // meta load must not clobber the merge
        profileNameRef.current = merged.profileName;
        setProfileNameState(merged.profileName);
        AsyncStorage.setItem(PROFILE_NAME_KEY, merged.profileName).catch(() => {});
      }
      if (merged.profile) {
        profileDirtyRef.current = true;
        // Authoritative: nothing of the previous account's profile
        // (including its device-only avatar reference) carries over.
        const next = sanitizeProfile(authoritative
          ? { ...merged.profile }
          : { ...profileRef.current, ...merged.profile });
        profileRef.current = next;
        setProfileState(next);
        AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(next)).catch(() => {});
      }
      if (merged.settings) {
        s.update({
          ...merged.settings,
          // Coordinates never sync; keep this device's own.
          latitude: s.settings.latitude,
          longitude: s.settings.longitude,
          // Timezone/country belong to this device's saved place too.
          timezone: s.settings.latitude !== null ? s.settings.timezone : merged.settings.timezone,
          countryCode: s.settings.latitude !== null ? s.settings.countryCode : merged.settings.countryCode,
          useLocation: merged.settings.useLocation && s.settings.latitude !== null
            ? true
            : s.settings.useLocation,
        });
      }
      if (authoritative) {
        // Foreign account: replace, never union — the previous
        // account's bookmarks/playlists must not survive or upload.
        s.replaceBookmarks(merged.bookmarks);
        s.replacePlaylists(merged.playlists ?? []);
      } else {
        // Bookmarks merge by union, so applying = adding what's missing.
        for (const b of merged.bookmarks) s.upsertBookmark(b);
        if (merged.playlists) {
          const { mergePlaylists } = await import('./playlists');
          s.replacePlaylists(mergePlaylists(s.playlists, merged.playlists));
        }
      }
      if (merged.lastRead || authoritative) s.setLastRead(merged.lastRead);

      // History: persist merged days, then let markRead lift today's
      // in-memory count/streak to the merged value without double-adding.
      // Authoritative persists the payload's history exactly.
      const today = localDayKey();
      const mergedToday = merged.history[today] ?? 0;
      const delta = mergedToday - s.readToday;
      const toPersist = authoritative
        ? { ...merged.history }
        : { ...merged.history, [today]: s.readToday };
      try {
        await AsyncStorage.setItem('alqiraa:history', JSON.stringify(toPersist));
      } catch { /* next sync retries */ }
      if (delta > 0) s.markRead(delta);

      dataUpdatedAtRef.current = authoritative
        ? merged.updatedAt
        : Math.max(dataUpdatedAtRef.current, merged.updatedAt);
      AsyncStorage.setItem(DATA_UPDATED_KEY, String(dataUpdatedAtRef.current)).catch(() => {});
    },
  }), []);

  /* Session restore + listener + sync arming. */
  useEffect(() => {
    if (!supabase) { setLoading(false); return; }

    const gen = sessionGenRef.current;
    // Auto-refresh ticker: only with a live session in the
    // foreground. startAutoRefresh() restarts the interval, so
    // only call it on transitions (arm fires on every token event).
    const syncAutoRefresh = () => {
      const want = hasSessionRef.current
        && (AppState.currentState === 'active' || AppState.currentState == null);
      if (want === autoRefreshOnRef.current) return;
      autoRefreshOnRef.current = want;
      try {
        if (want) void supabase.auth.startAutoRefresh();
        else void supabase.auth.stopAutoRefresh();
      } catch { /* best effort */ }
    };
    const arm = (sess: Session | null, fromRestore = false) => {
      // Generation guard scopes ONLY the initial restore: a stale
      // restore must not resurrect a signed-out session, but live
      // auth events after sign-out/delete must always arm, or
      // sign-in again in the same launch is silently ignored.
      if (fromRestore && gen !== sessionGenRef.current) return;
      hasSessionRef.current = !!sess?.user;
      syncAutoRefresh();
      setSession(sess);
      setLoading(false);
      if (sess?.user && pendingRecoveryRef.current) {
        configuredForRef.current = null;
        clearSync(); // recovery session: no sync until password rotates
        return;
      }
      if (sess?.user) {
        if (configuredForRef.current && configuredForRef.current !== sess.user.id) {
          configuredForRef.current = null;
          clearSync(); // account switched: old sync must not stay armed
        }
        // Don't sync from pre-hydration defaults: the local payload
        // would be empty settings/profile with a zero timestamp.
        // This effect re-runs when hydration completes and arms then.
        if (!metaReady || !storeHydrated) return;
        if (configuredForRef.current !== sess.user.id) {
          configuredForRef.current = sess.user.id;
          configureSync(supabase, sess.user.id, adapter);
        }
      } else {
        configuredForRef.current = null;
        clearSync();
      }
    };

    // Stop *waiting* after 8s so the UI never hangs, but still arm
    // if the restore lands later — discarding it left a signed-in
    // user looking signed out until some later auth event.
    const restore = (async () => {
      const { data } = await supabase.auth.getSession();
      // A recovery flag persisted before an app kill re-arms the
      // forced password change for that same user; a flag for a
      // different (or no) user is stale and cleared.
      const flag = await secureStorage.getItem(PENDING_RECOVERY_KEY).catch(() => null);
      if (flag != null) {
        if (data.session?.user && (flag === '' || flag === data.session.user.id)) {
          pendingRecoveryRef.current = true;
          setPendingRecoveryState(true);
        } else if (!data.session?.user || flag !== data.session.user.id) {
          secureStorage.removeItem(PENDING_RECOVERY_KEY).catch(() => {});
        }
      }
      arm(data.session, true);
    })().catch(() => setLoading(false));
    withTimeout(restore, 8000).catch(() => setLoading(false));
    const { data: sub } = supabase.auth.onAuthStateChange((event, sess) => {
      if (event === 'PASSWORD_RECOVERY' && sess?.user) {
        setPendingRecovery(true, sess.user.id);
      }
      arm(sess);
    });

    // Supabase RN guidance: only auto-refresh while foregrounded —
    // and only while signed in (signed-out foregrounding must not
    // restart a ticker that probes secure storage every 30s).
    const appStateSub = AppState.addEventListener('change', next => {
      syncAutoRefresh();
      if (next === 'active') scheduleSync(); // catch up after background
    });

    return () => {
      sub.subscription.unsubscribe();
      appStateSub.remove();
    };
  }, [supabase, adapter, metaReady, storeHydrated, setPendingRecovery]);

  /* Magic-link return: the emailed link redirects to
   * alqiraa://auth-callback (or exp://…/--/auth-callback in Expo Go)
   * with a PKCE code. Only that code is exchanged (bound to the
   * on-device verifier); implicit tokens are rejected outright.
   * A password-reset link also lands here: it signs the user in, but
   * they still owe a new password, so flag pendingRecovery and let
   * auth-callback show the set-password form instead of pretending
   * the reset finished. */
  const handledLinksRef = useRef(new Set<string>());
  useEffect(() => {
    if (!supabase) return;
    const handle = async (url: string | null) => {
      if (!url) return;
      let parsed: URL;
      try { parsed = new URL(url); } catch { return; }
      // Exact scheme + path match, never a substring: any app or
      // page can invoke the custom scheme.
      const native = parsed.protocol === 'alqiraa:'
        && parsed.hostname === 'auth-callback'
        && (parsed.pathname === '' || parsed.pathname === '/');
      const expoGo = __DEV__ && parsed.protocol === 'exp:'
        && parsed.pathname.endsWith('/--/auth-callback');
      if (!native && !expoGo) return;
      // PKCE code only. Implicit access/refresh tokens in a deep
      // link are never accepted: they are not bound to a flow this
      // device initiated (login CSRF / session fixation), and
      // flowType is 'pkce' so legitimate links carry a code whose
      // verifier lives in secure storage on this device.
      const code = parsed.searchParams.get('code');
      if (!code) return;
      // Dedupe by hash only — never retain a token/code URL in memory.
      let h = 5381;
      for (let i = 0; i < url.length; i++) h = ((h << 5) + h + url.charCodeAt(i)) >>> 0;
      const dedupeKey = `${h.toString(36)}:${url.length}`;
      if (handledLinksRef.current.has(dedupeKey)) return;
      handledLinksRef.current.add(dedupeKey);
      const unhandle = () => handledLinksRef.current.delete(dedupeKey);
      try {
        const linkType = parsed.searchParams.get('type');
        // Bound to an initiated flow: without the on-device PKCE
        // verifier there is nothing legitimate to exchange.
        const ref = new URL(ENV.url).hostname.split('.')[0];
        const verifier = await secureStorage
          .getItem(`sb-${ref}-auth-token-code-verifier`).catch(() => null);
        if (!verifier) { unhandle(); return; }
        const { data, error } = await withTimeout(
          supabase.auth.exchangeCodeForSession(code), 20000);
        if (error) { unhandle(); return; }
        if (linkType === 'recovery') {
          setPendingRecovery(true, data.session?.user.id);
        }
      } catch { unhandle(); /* expired link: auth screen explains */ }
    };
    Linking.getInitialURL().then(handle).catch(() => {});
    const sub = Linking.addEventListener('url', e => { void handle(e.url); });
    return () => sub.remove();
  }, [supabase, setPendingRecovery]);

  const signInWithEmail = useCallback(async (email: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    try {
      const { error } = await withTimeout(supabase.auth.signInWithOtp({
        email: email.trim().toLowerCase(),
        options: { shouldCreateUser: true, emailRedirectTo: AUTH_REDIRECT_URL },
      }), 20000);
      // Enumeration-safe: unknown-email and known-email outcomes
      // are indistinguishable to the caller.
      if (error && !/not found|no user|does not exist/i.test(error.message)) {
        return { ok: false, error: friendlyError(error, 'Could not send the code.') };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: friendlyError(e, 'Could not send the code.') };
    }
  }, [supabase]);

  const verifyEmailCode = useCallback(async (email: string, code: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    try {
      const { error } = await withTimeout(supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: code.trim(),
        type: 'email',
      }), 20000);
      if (error) {
        return {
          ok: false,
          error: /expired|invalid/i.test(error.message)
            ? 'That code is wrong or has expired. Check the email, or request a new code.'
            : friendlyError(error, 'Could not verify the code.'),
        };
      }
      return { ok: true }; // session listener arms sync
    } catch (e) {
      return { ok: false, error: friendlyError(e, 'Could not verify the code.') };
    }
  }, [supabase]);

  /**
   * Apple / Google via Supabase OAuth in a system auth session
   * (ASWebAuthenticationSession on iOS). Both buttons are always shown
   * together: App Store guideline 4.8 requires Sign in with Apple
   * wherever another third-party sign-in is offered on iOS.
   *
   * Note: this is the WEB OAuth flow for Apple (Services ID + secret in
   * Supabase). The native Apple sheet needs expo-apple-authentication
   * and a dev build — see SUPABASE_SETUP.md for the upgrade path.
   */
  const signInWithProvider = useCallback(async (provider: OAuthProvider): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    // App Store 4.8, enforced here as well as in the UI: on iOS a
    // third-party provider is only offered alongside Apple.
    if (Platform.OS === 'ios' && provider !== 'apple' && !providersRef.current?.apple) {
      return { ok: false, error: friendlyError(null, 'Could not start sign-in.') };
    }
    try {
      const { data, error } = await withTimeout(supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: AUTH_REDIRECT_URL, skipBrowserRedirect: true },
      }), 20000);
      if (error || !data?.url) {
        return { ok: false, error: friendlyError(error, 'Could not start sign-in.') };
      }
      // Only ever open an OAuth URL on the pinned Supabase host.
      try {
        if (new URL(data.url).hostname !== new URL(ENV.url).hostname) {
          return { ok: false, error: friendlyError(null, 'Could not start sign-in.') };
        }
      } catch {
        return { ok: false, error: friendlyError(null, 'Could not start sign-in.') };
      }
      const result = await WebBrowser.openAuthSessionAsync(data.url, AUTH_REDIRECT_URL);
      if (result.type !== 'success' || !result.url) {
        // User dismissed the sheet — not an error worth shouting about.
        return { ok: false, error: 'Sign-in was cancelled. You can keep using ALQIRAA without an account.' };
      }
      const url = new URL(result.url);
      const oauthError = url.searchParams.get('error_description') ?? url.searchParams.get('error');
      if (oauthError) return { ok: false, error: friendlyError(new Error(oauthError), 'Sign-in failed.') };

      const code = url.searchParams.get('code');
      if (code) {
        const { error: exchangeError } = await withTimeout(supabase.auth.exchangeCodeForSession(code), 20000);
        if (exchangeError) return { ok: false, error: friendlyError(exchangeError, 'Sign-in failed.') };
        return { ok: true };
      }
      // No implicit-token fallback: fragment tokens are not bound
      // to this device's PKCE verifier and are never accepted.
      return { ok: false, error: 'Sign-in did not complete. Please try email sign-in instead.' };
    } catch (e) {
      return { ok: false, error: friendlyError(e, 'Sign-in failed.') };
    }
  }, [supabase]);


  const signUp = useCallback(async (email: string, password: string, phone?: string) => {
    if (!supabase) return NOT_CONFIGURED;
    if (!passwordBytesOk(password)) {
      return { ok: false as const, error: 'Choose a password of 8 to 72 characters.' };
    }
    try {
      const { data, error } = await withTimeout(supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          emailRedirectTo: AUTH_REDIRECT_URL,
          data: phone?.trim() ? { phone: phone.trim() } : undefined,
        },
      }), 20000);
      if (error) {
        // Enumeration-safe: an already-registered email gets the
        // exact same outcome as a fresh sign-up, never a disclosure
        // that the account exists.
        if (/already (been )?registered|already exists/i.test(error.message)) {
          return { ok: true as const, needsConfirmation: true };
        }
        return { ok: false as const, error: friendlyError(error, 'Could not create your account.') };
      }
      // Supabase obfuscates an existing email (user with no
      // identities, no email sent). Do not unmask it: report the
      // same needs-confirmation outcome as a new sign-up.
      return { ok: true as const, needsConfirmation: !data.session };
    } catch (e) {
      return { ok: false as const, error: friendlyError(e, 'Could not create your account.') };
    }
  }, [supabase]);

  const signInWithPassword = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    if (new TextEncoder().encode(password).length > 72) {
      return { ok: false, error: 'Choose a password of 72 characters or fewer.' };
    }
    try {
      const { error } = await withTimeout(supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(), password,
      }), 20000);
      if (error) {
        return {
          ok: false,
          error: /invalid login|invalid credentials/i.test(error.message)
            ? 'That email and password do not match. Check them, or use Forgot password.'
            : friendlyError(error, 'Could not sign in.'),
        };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: friendlyError(e, 'Could not sign in.') };
    }
  }, [supabase]);

  const resetPassword = useCallback(async (email: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    try {
      const { error } = await withTimeout(
        supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
          redirectTo: AUTH_REDIRECT_URL,
        }), 20000);
      if (error && !/not found|no user|does not exist/i.test(error.message)) {
        return { ok: false, error: friendlyError(error, 'Could not send the reset email.') };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: friendlyError(e, 'Could not send the reset email.') };
    }
  }, [supabase]);

  const verifyRecovery = useCallback(async (email: string, code: string, newPassword: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    if (!passwordBytesOk(newPassword)) {
      return { ok: false, error: 'Choose a password of 8 to 72 characters.' };
    }
    try {
      const { data: otpData, error } = await withTimeout(supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(), token: code.trim(), type: 'recovery',
      }), 20000);
      if (error) return { ok: false, error: 'That code is wrong or has expired. Check the email, or request a new one.' };
      // The code is consumed and a session now exists, so a failed
      // password update cannot be retried with the same code: retry
      // the update itself once, and treat "same as the old password"
      // as success (the user can sign in with it either way).
      for (let attempt = 0; attempt < 2; attempt++) {
        const { error: updateError } = await withTimeout(
          supabase.auth.updateUser({ password: newPassword }), 20000);
        if (!updateError || /same password|different from the old/i.test(updateError.message)) {
          setPendingRecovery(false);
          // A reset may follow a compromise: revoke every other
          // session, keep only this device signed in.
          await withTimeout(supabase.auth.signOut({ scope: 'others' }), 10000).catch(() => {});
          return { ok: true };
        }
        if (attempt === 1) {
          setPendingRecovery(true, otpData.user?.id);
          return {
            ok: false,
            error: 'You are signed in, but the new password could not be set. '
              + 'Use Forgot password again to choose a new one.',
          };
        }
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: friendlyError(e, 'Could not reset your password.') };
    }
  }, [supabase, setPendingRecovery]);

  const verifySignup = useCallback(async (email: string, code: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    try {
      const { error } = await withTimeout(supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(), token: code.trim(), type: 'signup',
      }), 20000);
      if (error) return { ok: false, error: 'That code is wrong or has expired. Check the email, or sign in to get a fresh link.' };
      return { ok: true };
    } catch (e) {
      return { ok: false, error: friendlyError(e, 'Could not verify your account.') };
    }
  }, [supabase]);

  const resendSignup = useCallback(async (email: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    try {
      const { error } = await withTimeout(supabase.auth.resend({
        type: 'signup',
        email: email.trim().toLowerCase(),
        options: { emailRedirectTo: AUTH_REDIRECT_URL },
      }), 20000);
      if (error && !/not found|no user|does not exist/i.test(error.message)) {
        return { ok: false, error: friendlyError(error, 'Could not resend the confirmation email.') };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: friendlyError(e, 'Could not resend the confirmation email.') };
    }
  }, [supabase]);

  const updatePassword = useCallback(async (newPassword: string): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    if (!passwordBytesOk(newPassword)) {
      return { ok: false, error: 'Choose a password of 8 to 72 characters.' };
    }
    try {
      const { error } = await withTimeout(
        supabase.auth.updateUser({ password: newPassword }), 20000);
      if (error && !/same password|different from the old/i.test(error.message)) {
        return { ok: false, error: friendlyError(error, 'Could not set the new password.') };
      }
      setPendingRecovery(false);
      await withTimeout(supabase.auth.signOut({ scope: 'others' }), 10000).catch(() => {});
      // Sync was held while recovery was pending; arm it now.
      if (session?.user && configuredForRef.current !== session.user.id) {
        configuredForRef.current = session.user.id;
        configureSync(supabase, session.user.id, adapter);
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: friendlyError(e, 'Could not set the new password.') };
    }
  }, [supabase, session, adapter, setPendingRecovery]);

  const signOut = useCallback(async (): Promise<AuthResult> => {
    sessionGenRef.current++;
    clearSync();
    configuredForRef.current = null;
    setPendingRecovery(false);
    // Optimistic UI: signed out on screen immediately, before any
    // network round-trip. The server revocation + local token
    // cleanup below still run to completion either way — only the
    // waiting moves after the UI update, nothing is skipped.
    hasSessionRef.current = false;
    autoRefreshOnRef.current = false;
    setSession(null);
    if (!supabase) return { ok: true };
    try { supabase.auth.stopAutoRefresh(); } catch { /* best effort */ }
    const localCleanup = async () => {
      // Global sign-out can fail/timing-out without removing the
      // local session, and an in-flight refresh could then commit
      // it back. Local-scope sign-out removes it and bumps the
      // removal epoch; scrub persisted keys as a backstop.
      hasSessionRef.current = false;
      autoRefreshOnRef.current = false;
      try { supabase.auth.stopAutoRefresh(); } catch { /* best effort */ }
      await withTimeout(supabase.auth.signOut({ scope: 'local' }), 10000).catch(() => {});
      await clearPersistedSession();
    };
    try {
      const { error } = await withTimeout(supabase.auth.signOut(), 15000);
      if (error) {
        await localCleanup();
        return { ok: false, error: friendlyError(error, 'Could not sign out.') };
      }
      return { ok: true };
    } catch (e) {
      await localCleanup();
      return { ok: false, error: friendlyError(e, 'Could not sign out.') };
    }
  }, [supabase, setPendingRecovery]);

  const deleteAccount = useCallback(async (): Promise<AuthResult> => {
    if (!supabase) return NOT_CONFIGURED;
    if (!session?.user) return { ok: false, error: 'You are not signed in.' };
    if (deletingRef.current) return { ok: false, error: 'Deletion is already in progress.' };
    deletingRef.current = true;
    try {
      // Fresh-session check: the locally held token must still be
      // valid server-side, for this same user, before the
      // irreversible RPC. (True step-up re-authentication needs a
      // password/OTP prompt in the profile UI, which does not
      // exist yet.)
      try {
        const { data, error } = await withTimeout(supabase.auth.getUser(), 8000);
        if (error || !data.user || data.user.id !== session.user.id) {
          return { ok: false, error: 'You are not signed in.' };
        }
      } catch (e) {
        return {
          ok: false,
          error: friendlyError(e, 'Account deletion is not available right now, so nothing was deleted. '
            + 'Please try again later — your data is unchanged.'),
        };
      }
      let deleted = false;
      try {
        // Server-side deletion (user_data row + auth user) via the
        // security-definer RPC documented in SUPABASE_SETUP.md. The anon
        // key alone cannot delete an auth user — this function can,
        // scoped to auth.uid() so nobody can delete anyone else.
        const { error } = await withTimeout(supabase.rpc('delete_user'), 20000);
        if (error) {
          return {
            ok: false,
            error: 'Account deletion is not available right now, so nothing was deleted. '
              + 'Please try again later — your data is unchanged.',
          };
        }
        deleted = true;
      } catch (e) {
        if (!isTimeout(e)) {
          return {
            ok: false,
            error: 'Account deletion is not available right now, so nothing was deleted. '
              + 'Please try again later — your data is unchanged.',
          };
        }
        // A timeout does not prove nothing happened: the RPC may
        // have committed server-side. Reconcile before reporting —
        // never claim "nothing was deleted" on a timeout.
        try {
          const { data, error } = await withTimeout(supabase.auth.getUser(), 8000);
          if (!data.user && error && (error.status === 401 || error.status === 403)) {
            deleted = true;
          }
        } catch { /* still indeterminate */ }
        if (!deleted) {
          return {
            ok: false,
            error: 'That took too long — your connection may be slow. Try again in a moment.',
          };
        }
      }
      // Account is gone server-side: end the session and wipe local data.
      sessionGenRef.current++;
      clearSync();
      configuredForRef.current = null;
      setPendingRecovery(false);
      // Timed: a hung sign-out must not block the local wipe.
      await withTimeout(supabase.auth.signOut({ scope: 'local' }), 10000).catch(() => {});
      // Even if that sign-out failed, the token must not survive: the
      // next launch would restore a deleted user's session and sync
      // would recreate their data row.
      await clearPersistedSession();
      setSession(null);
      await storeRef.current.clearAll().catch(() => {});
      await resetLocalProfile();
      return { ok: true };
    } finally {
      deletingRef.current = false; // retry (or a later account) must stay possible
    }
  }, [supabase, session, resetLocalProfile, setPendingRecovery]);

  const value = useMemo<AuthCtx>(() => ({
    configured: SUPABASE_CONFIGURED,
    providers,
    loadProviders,
    loading,
    user: session?.user ?? null,
    session,
    profileName,
    setProfileName,
    profile,
    setProfile,
    sync,
    syncNow: runSyncNow,
    signInWithEmail,
    verifyEmailCode,
    signInWithProvider,
    signUp, signInWithPassword, resetPassword, verifyRecovery, verifySignup,
    resendSignup, pendingRecovery, updatePassword, resetLocalProfile,
    signOut,
    deleteAccount,
  }), [providers, loadProviders, loading, session, profileName, setProfileName, profile, setProfile, sync,
    signInWithEmail, verifyEmailCode, signInWithProvider, signUp, signInWithPassword, resetPassword, verifyRecovery, verifySignup, resendSignup, pendingRecovery, updatePassword, resetLocalProfile, signOut, deleteAccount]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Platform check kept here so screens share one definition. */
export const IS_IOS = Platform.OS === 'ios';
