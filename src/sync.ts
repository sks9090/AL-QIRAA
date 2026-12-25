/**
 * ALQIRAA cloud sync (optional account feature).
 *
 * The app is fully usable signed out and every byte of user data lives
 * on-device first (AsyncStorage via src/store.tsx). Sync is a mirror,
 * never a gate: when — and only when — the user signs in to a configured
 * Supabase project, we keep one row per user in `public.user_data`
 * (user_id, data jsonb, updated_at) in step with the local copy.
 *
 * Merge rules (chosen so two devices can never lose reading data):
 *  - bookmarks: union by `surah:ayah` (the newer `at` wins for a note).
 *    Trade-off: deleting a bookmark on one device while another device
 *    still holds it will resurrect it on the next sync. Losing a bookmark
 *    silently is worse than seeing one come back, so union wins.
 *  - reading history: per-day maximum (ayahs read only ever accumulate).
 *  - settings / lastRead / profileName: last-write-wins by `updatedAt`.
 *  - settings are stripped of latitude/longitude before leaving the
 *    device — precise location is never uploaded. City/country (which
 *    the user typed or approved for prayer times) do sync so a second
 *    device shows the right prayer times.
 *
 * Everything here is a no-op when unconfigured or signed out:
 * `configureSync` is only called by AuthProvider once a session exists.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import AsyncStorage from './storage';
import { friendlyMessage, withTimeout } from './net';
import {
  sanitizeBookmarks, sanitizeHistory, sanitizeLastRead, sanitizeSettings,
  type Bookmark, type LastRead, type Settings,
} from './store';
import {
  mergePlaylists, playlistsForSync, sanitizePlaylists, type Playlist,
} from './playlists';

/** Settings as they travel: everything except precise coordinates
 *  and the resolved theme (themePreference travels; the resolved
 *  light/dark value flips with the device's sunset schedule and must
 *  not look like a settings edit that wins last-write-wins). */
export type SyncedSettings = Omit<Settings, 'latitude' | 'longitude' | 'theme'>;

export type UserDataPayload = {
  version: 1;
  /** Epoch ms of the last local edit; drives last-write-wins. */
  updatedAt: number;
  profileName: string;
  /** Editable profile extras (photo itself stays on-device). */
  profile?: { bio: string; avatarColor: string; goal: string };
  settings: SyncedSettings | null;
  bookmarks: Bookmark[];
  lastRead: LastRead;
  /** `YYYY-MM-DD` -> ayahs read that day (drives streak + totals). */
  history: Record<string, number>;
  /** User playlists (cover photos stay on-device; deletes are
   *  tombstones so they sync instead of resurrecting). */
  playlists?: Playlist[];
};

export type SyncStatus = 'disabled' | 'idle' | 'syncing' | 'synced' | 'error';

export type SyncState = {
  status: SyncStatus;
  /** Epoch ms of the last successful sync, persisted across launches. */
  lastSyncedAt: number | null;
  error: string | null;
};

/**
 * Bridge back into the app, supplied by AuthProvider (which owns the
 * store). sync.ts itself never imports React or the store runtime.
 */
export type SyncAdapter = {
  /** Snapshot of current local data. */
  getLocal: () => Promise<UserDataPayload>;
  /** Apply a merged payload to local storage + in-memory store. */
  applyMerged: (payload: UserDataPayload) => Promise<void>;
};

const LAST_SYNCED_KEY = 'alqiraa:lastSyncedAt';
const DEBOUNCE_MS = 2500;

let client: SupabaseClient | null = null;
let userId: string | null = null;
let adapter: SyncAdapter | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;
let queuedAgain = false;
/** Hash of the payload as of the last successful sync (sans updatedAt). */
let lastSyncedHash: string | null = null;

let state: SyncState = { status: 'disabled', lastSyncedAt: null, error: null };
const listeners = new Set<(s: SyncState) => void>();

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach(fn => fn(state));
}

export function getSyncState(): SyncState {
  return state;
}

export function subscribeSync(fn: (s: SyncState) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Content hash ignoring `updatedAt`, so timestamp bumps alone don't loop. */
export function payloadHash(p: UserDataPayload): string {
  const { updatedAt: _ignored, ...rest } = p;
  // Key-order-insensitive: the same content built by the store, by a
  // merge, and by a jsonb round-trip must hash identically, or every
  // sync "changes" something and re-applies/re-pushes forever.
  const stable = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(stable);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([, val]) => val !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, val]) => [k, stable(val)]));
    }
    return v;
  };
  return JSON.stringify(stable(rest));
}

export function getLastSyncedHash(): string | null {
  return lastSyncedHash;
}

/** Strip precise coordinates before settings leave the device. */
export function toSyncedSettings(s: Settings): SyncedSettings {
  const { latitude: _lat, longitude: _lng, theme: _theme, ...rest } = s;
  return rest;
}

/**
 * Merge two payloads. Pure and total: either side may be an empty/fresh
 * payload. `updatedAt` of the result is the newer of the two.
 */
export function mergePayloads(local: UserDataPayload, remote: UserDataPayload): UserDataPayload {
  const localNewer = local.updatedAt >= remote.updatedAt;
  const winner = localNewer ? local : remote;
  const loser = localNewer ? remote : local;

  const byKey = new Map<string, Bookmark>();
  for (const b of [...loser.bookmarks, ...winner.bookmarks]) {
    const key = `${b.surah}:${b.ayah}`;
    const existing = byKey.get(key);
    if (!existing || b.at >= existing.at) byKey.set(key, b);
  }
  const bookmarks = [...byKey.values()].sort((a, b) => b.at - a.at);

  const history: Record<string, number> = { ...remote.history };
  for (const [day, count] of Object.entries(local.history)) {
    history[day] = Math.max(history[day] ?? 0, count);
  }

  return {
    version: 1,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
    // An empty name on the winning side shouldn't erase a set name.
    profileName: winner.profileName || loser.profileName,
    // Same per-field for the profile extras: a fresh device always
    // carries an all-empty profile object, and taking it wholesale
    // erased the other device's bio/goal/colour on first sign-in.
    profile: {
      bio: winner.profile?.bio || loser.profile?.bio || '',
      avatarColor: winner.profile?.avatarColor || loser.profile?.avatarColor || '',
      goal: winner.profile?.goal || loser.profile?.goal || '',
    },
    settings: winner.settings ?? loser.settings,
    bookmarks,
    // Never let a device that hasn't read yet clear the reading position.
    lastRead: winner.lastRead ?? loser.lastRead,
    history,
    playlists: playlistsForSync(
      mergePlaylists(local.playlists ?? [], remote.playlists ?? [])),
  };
}

function emptyPayload(): UserDataPayload {
  return {
    version: 1, updatedAt: 0, profileName: '',
    settings: null, bookmarks: [], lastRead: null, history: {},
  };
}

/** Defensive parse of the jsonb column — never trust the wire shape.
 *  A payload written by another app version (or corrupted) must not be
 *  able to put a string where a number belongs and crash every screen
 *  that reads settings/bookmarks afterwards. */
function coercePayload(raw: unknown): UserDataPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyPayload();
  const r = raw as Partial<UserDataPayload>;
  const profile = r.profile && typeof r.profile === 'object' && !Array.isArray(r.profile)
    ? {
        bio: typeof r.profile.bio === 'string' ? r.profile.bio.slice(0, 160) : '',
        avatarColor: typeof r.profile.avatarColor === 'string' ? r.profile.avatarColor.slice(0, 32) : '',
        goal: typeof r.profile.goal === 'string' ? r.profile.goal.slice(0, 80) : '',
      }
    : undefined;
  let settings: SyncedSettings | null = null;
  if (r.settings && typeof r.settings === 'object' && !Array.isArray(r.settings)) {
    // Sanitise over defaults, then re-strip coordinates (a payload
    // should never carry them; if one somehow does, drop them here).
    settings = toSyncedSettings(sanitizeSettings(r.settings));
  }
  return {
    version: 1,
    // Clamp a skewed device clock: a far-future updatedAt would win
    // last-write-wins forever and freeze this device's edits out.
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt)
      ? Math.min(Math.max(0, r.updatedAt), Date.now() + 5 * 60 * 1000)
      : 0,
    profileName: typeof r.profileName === 'string' ? r.profileName.slice(0, 40) : '',
    profile,
    settings,
    bookmarks: sanitizeBookmarks(r.bookmarks),
    playlists: playlistsForSync(sanitizePlaylists(r.playlists)),
    lastRead: sanitizeLastRead(r.lastRead),
    history: sanitizeHistory(r.history),
  };
}

/**
 * Arm sync for a signed-in user. Called by AuthProvider on sign-in;
 * triggers an immediate sync so a fresh device pulls existing data and
 * a first sign-in pushes the local library up.
 */
export function configureSync(c: SupabaseClient, uid: string, a: SyncAdapter): void {
  client = c;
  userId = uid;
  adapter = a;
  lastSyncedHash = null;
  setState({ status: 'idle', error: null, lastSyncedAt: null });
  AsyncStorage.getItem(LAST_SYNCED_KEY)
    .then(v => { if (v) setState({ lastSyncedAt: Number(v) || null }); })
    .catch(() => {});
  void syncNow();
}

/** Disarm on sign-out / account deletion. Local data is untouched. */
export function clearSync(): void {
  client = null;
  userId = null;
  adapter = null;
  lastSyncedHash = null;
  if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  queuedAgain = false;
  setState({ status: 'disabled', error: null });
}

export function isSyncArmed(): boolean {
  return client !== null && userId !== null && adapter !== null;
}

/** Debounced sync after a local change. No-op when signed out. */
export function scheduleSync(): void {
  if (!isSyncArmed()) return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => { void syncNow(); }, DEBOUNCE_MS);
}

/**
 * Pull -> merge -> apply locally (only if changed) -> push (only if the
 * merge differs from what's on the server). Concurrent calls collapse:
 * a call during a running sync queues exactly one follow-up pass.
 * Never throws; failures land in SyncState for the profile screen.
 */
export function syncNow(): Promise<void> {
  if (!isSyncArmed()) return Promise.resolve();
  if (inFlight) {
    queuedAgain = true;
    return inFlight;
  }
  inFlight = runSync().finally(() => {
    inFlight = null;
    if (queuedAgain) {
      queuedAgain = false;
      void syncNow();
    }
  });
  return inFlight;
}

async function runSync(): Promise<void> {
  if (!client || !userId || !adapter) return;
  const c = client;
  const uid = userId;
  const a = adapter;
  setState({ status: 'syncing', error: null });
  try {
    const { data: row, error: pullError } = await withTimeout(c
      .from('user_data')
      .select('data, updated_at')
      .eq('user_id', uid)
      .maybeSingle(), 20000);
    if (pullError) throw pullError;

    // Signed out / switched account mid-flight: applying the old
    // account's merge now would leak its data into the new session.
    if (userId !== uid) return;
    const remote = coercePayload(row?.data);
    const local = await a.getLocal();
    if (userId !== uid) return;
    const merged = mergePayloads(local, remote);
    const mergedHash = payloadHash(merged);

    // Apply only on a real content change. This is what stops the
    // apply -> store-change -> scheduleSync -> sync loop: the follow-up
    // pass finds local already equal to the merge and does nothing.
    if (mergedHash !== payloadHash(local)) {
      await a.applyMerged(merged);
    }

    if (userId !== uid) return;
    if (!row || mergedHash !== payloadHash(remote)) {
      const { error: pushError } = await withTimeout(c.from('user_data').upsert(
        { user_id: uid, data: merged, updated_at: new Date().toISOString() },
        { onConflict: 'user_id' },
      ), 20000);
      if (pushError) throw pushError;
    }

    // If the user signed out mid-flight, don't resurrect sync state.
    if (userId !== uid) return;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    lastSyncedHash = mergedHash;
    const now = Date.now();
    AsyncStorage.setItem(LAST_SYNCED_KEY, String(now)).catch(() => {});
    setState({ status: 'synced', lastSyncedAt: now, error: null });
  } catch (e) {
    if (userId !== uid) return;
    // Never surface raw server/network strings in the profile UI.
    setState({
      status: 'error',
      error: friendlyMessage(e, 'Sync will retry automatically. Your data is safe on this device.'),
    });
    // Actually retry, as the message promises — one backed-off attempt
    // at a time, only while this account is still signed in.
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (userId === uid) void syncNow();
    }, 60_000);
  }
}
