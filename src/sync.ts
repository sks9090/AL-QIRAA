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
  resetLocalLibraryForAccountSwitch,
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
  /** Apply a merged payload to local storage + in-memory store.
   *  `authoritative` (foreign-account apply): replace local
   *  bookmarks/playlists/history with the payload instead of
   *  union-merging, so nothing of the previous account survives
   *  even if the pre-wipe missed in-memory state. */
  applyMerged: (
    payload: UserDataPayload,
    opts?: { authoritative?: boolean },
  ) => Promise<void>;
};

const LEGACY_LAST_SYNCED_KEY = 'alqiraa:lastSyncedAt';
/** Per-account: one account's sync time is never shown to another. */
const lastSyncedKey = (uid: string) => `alqiraa:lastSyncedAt:${uid.slice(0, 128)}`;
/** Uid that owns the local library. Guest data (no owner) may be
 *  claimed by the first account that signs in; data owned by a
 *  different account is wiped, never merged or uploaded. */
const OWNER_KEY = 'alqiraa:syncOwnerUid';
const DEBOUNCE_MS = 2500;
/** The DB caps the row at pg_column_size(data) <= 262144 (256 KiB;
 *  see SUPABASE_SETUP.md). The client budget is UTF-8 bytes of the
 *  JSON, held 32 KiB under that: pg_column_size measures the binary
 *  jsonb form, which runs slightly larger than the JSON text for
 *  many-small-entry payloads. (This used to allow 1.5M UTF-16 code
 *  units, so a 300 KiB–1.5 MB library passed the client, hit the DB
 *  check (23514, classified permanent) and never synced again.) */
export const SYNC_PAYLOAD_BUDGET_BYTES = 229_376; // 224 KiB

/** UTF-8 byte length — `.length` counts UTF-16 units and undercounts
 *  Arabic/emoji against the DB's byte cap. */
export function payloadByteLength(p: UserDataPayload): number {
  return new TextEncoder().encode(JSON.stringify(p)).byteLength;
}

/**
 * Fit a payload into the sync budget by trimming the *uploaded copy
 * only* — the local library is never touched, so nothing is lost on
 * this device, and the merge fills derivable fields back in from
 * the local copy on the next pull. Ladder, least-lossy first:
 * derivable bookmark text, playlist annotations, oldest history,
 * then (only for libraries far beyond the budget) the oldest
 * bookmarks / playlist items in the cloud copy. Deterministic, so
 * an unchanged library trims to exactly what is already on the
 * server and does not re-push every sync.
 */
export function trimPayloadForSync(p: UserDataPayload): UserDataPayload {
  if (payloadByteLength(p) <= SYNC_PAYLOAD_BUDGET_BYTES) return p;
  let out: UserDataPayload = {
    ...p,
    // Arabic snippet + surah name are derivable from surah:ayah.
    // (`Surah N` is what the sanitisers refill an empty name with,
    // so the trimmed copy hashes identically after a round-trip.)
    bookmarks: p.bookmarks.map(b => ({ ...b, arabic: '', surahName: `Surah ${b.surah}` })),
  };
  if (payloadByteLength(out) <= SYNC_PAYLOAD_BUDGET_BYTES) return out;
  out = {
    ...out,
    playlists: (out.playlists ?? []).map(pl => ({
      ...pl,
      description: '',
      items: pl.items.map(({ name: _n, note: _t, ...item }) => item),
    })),
  };
  if (payloadByteLength(out) <= SYNC_PAYLOAD_BUDGET_BYTES) return out;
  // History: keep the most recent days (streak/totals care most).
  for (const keepDays of [730, 365, 180]) {
    const days = Object.keys(out.history).sort();
    if (days.length <= keepDays) continue;
    const history: Record<string, number> = {};
    for (const d of days.slice(-keepDays)) history[d] = out.history[d];
    out = { ...out, history };
    if (payloadByteLength(out) <= SYNC_PAYLOAD_BUDGET_BYTES) return out;
  }
  // Last resort: shrink the cloud copy's bookmarks (newest first —
  // sanitizeBookmarks sorts by `at` desc) and playlist items
  // (oldest playlists first) until it fits. Halving keeps this to a
  // handful of serialisations even for a maximal library.
  let bytes = payloadByteLength(out);
  while (bytes > SYNC_PAYLOAD_BUDGET_BYTES
    && (out.bookmarks.length > 0 || (out.playlists ?? []).some(pl => pl.items.length > 0))) {
    // Cut roughly in proportion to the overshoot (with headroom
    // for the fixed-size settings/profile part) so a maximal
    // library converges in 2-3 serialisations, not ~10 halvings.
    const keepRatio = Math.max(0.05, (SYNC_PAYLOAD_BUDGET_BYTES / bytes) * 0.9);
    const playlists = (out.playlists ?? []).map(pl => ({ ...pl, items: [...pl.items] }));
    const totalItems = playlists.reduce((n, pl) => n + pl.items.length, 0);
    let dropItems = totalItems - Math.floor(totalItems * keepRatio);
    for (let i = playlists.length - 1; i >= 0 && dropItems > 0; i--) {
      const cut = Math.min(dropItems, playlists[i].items.length);
      playlists[i].items = playlists[i].items.slice(0, playlists[i].items.length - cut);
      dropItems -= cut;
    }
    out = {
      ...out,
      bookmarks: out.bookmarks.slice(0, Math.floor(out.bookmarks.length * keepRatio)),
      playlists,
    };
    bytes = payloadByteLength(out);
  }
  return out;
}

let client: SupabaseClient | null = null;
let userId: string | null = null;
let adapter: SyncAdapter | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;
let queuedAgain = false;
/** Bumped on every configure/clear: an in-flight sync from a previous
 *  account (or a previous arming of the same account) aborts instead
 *  of applying/pushing into the new session. */
let generation = 0;
let consecutiveFailures = 0;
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
  const now = Date.now();
  local = { ...local, updatedAt: Math.min(Math.max(0, local.updatedAt || 0), now) };
  remote = { ...remote, updatedAt: Math.min(Math.max(0, remote.updatedAt || 0), now) };
  const localNewer = local.updatedAt >= remote.updatedAt;
  const winner = localNewer ? local : remote;
  const loser = localNewer ? remote : local;

  // Sanitise each side before merging: counts/string lengths are
  // capped (slice-before-map inside the sanitisers) and every
  // per-item timestamp is clamped to now BEFORE it can win a
  // comparison, not merely clamped in the output.
  const byKey = new Map<string, Bookmark>();
  for (const b of [...sanitizeBookmarks(loser.bookmarks),
    ...sanitizeBookmarks(winner.bookmarks)]) {
    const key = `${b.surah}:${b.ayah}`;
    const existing = byKey.get(key);
    if (!existing || b.at >= existing.at) {
      // A size-trimmed cloud copy carries no arabic/surahName (see
      // trimPayloadForSync); never let it blank the local snippet.
      byKey.set(key, existing ? {
        ...b,
        arabic: b.arabic || existing.arabic,
        surahName: b.surahName && b.surahName !== `Surah ${b.surah}`
          ? b.surahName : existing.surahName,
      } : b);
    } else if (!existing.arabic && b.arabic) {
      byKey.set(key, { ...existing, arabic: b.arabic });
    }
  }
  const bookmarks = sanitizeBookmarks([...byKey.values()]);

  const history: Record<string, number> = { ...sanitizeHistory(remote.history) };
  for (const [day, count] of Object.entries(sanitizeHistory(local.history))) {
    history[day] = Math.max(history[day] ?? 0, count);
  }
  const str = (v: unknown, max: number) => typeof v === 'string' ? v.slice(0, max) : '';

  return {
    version: 1,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
    // An empty name on the winning side shouldn't erase a set name.
    profileName: str(winner.profileName, 40) || str(loser.profileName, 40),
    // Same per-field for the profile extras: a fresh device always
    // carries an all-empty profile object, and taking it wholesale
    // erased the other device's bio/goal/colour on first sign-in.
    profile: {
      bio: str(winner.profile?.bio, 160) || str(loser.profile?.bio, 160),
      avatarColor: str(winner.profile?.avatarColor, 32) || str(loser.profile?.avatarColor, 32),
      goal: str(winner.profile?.goal, 80) || str(loser.profile?.goal, 80),
    },
    settings: (winner.settings ?? loser.settings)
      ? toSyncedSettings(sanitizeSettings(winner.settings ?? loser.settings)) : null,
    bookmarks,
    // Never let a device that hasn't read yet clear the reading position.
    lastRead: sanitizeLastRead(winner.lastRead ?? loser.lastRead),
    history: sanitizeHistory(history),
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
      ? Math.min(Math.max(0, r.updatedAt), Date.now())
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
  generation++;
  const gen = generation;
  client = c;
  userId = uid;
  adapter = a;
  lastSyncedHash = null;
  consecutiveFailures = 0;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
  setState({ status: 'idle', error: null, lastSyncedAt: null });
  AsyncStorage.getItem(lastSyncedKey(uid))
    .then(v => {
      if (gen !== generation || userId !== uid) return;
      const t = v ? Number(v) : NaN;
      if (Number.isFinite(t) && t > 0) setState({ lastSyncedAt: Math.min(t, Date.now()) });
    })
    .catch(() => {});
  void syncNow();
}

/** Disarm on sign-out / account deletion. Local data is untouched. */
export function clearSync(): void {
  // Abort any in-flight sync; OWNER_KEY deliberately survives so the
  // local library stays bound to its account across sign-out.
  generation++;
  client = null;
  userId = null;
  adapter = null;
  lastSyncedHash = null;
  consecutiveFailures = 0;
  if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  queuedAgain = false;
  setState({ status: 'disabled', error: null, lastSyncedAt: null });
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
  const gen = generation;
  const stale = () => gen !== generation || userId !== uid;
  setState({ status: 'syncing', error: null });
  try {
    // Owner gate, before anything is merged or uploaded: data bound
    // to a different account (or synced before owner tracking
    // existed, so its owner is unknown) is wiped and replaced by
    // this account's remote data. Only guest data with no prior
    // owner is claimed and merged on first sign-in.
    const [owner, legacySynced] = await Promise.all([
      AsyncStorage.getItem(OWNER_KEY).catch(() => null),
      AsyncStorage.getItem(LEGACY_LAST_SYNCED_KEY).catch(() => null),
    ]);
    if (stale()) return;
    const foreign = (owner !== null && owner !== uid)
      || (owner === null && legacySynced !== null);
    if (!foreign && owner === null) {
      await AsyncStorage.setItem(OWNER_KEY, uid).catch(() => {});
      if (stale()) return;
    }
    if (legacySynced !== null) {
      AsyncStorage.removeItem(LEGACY_LAST_SYNCED_KEY).catch(() => {});
    }
    if (foreign) {
      // Wipe before pulling: the previous account's library must not
      // stay visible to this account while the pull is in flight or
      // if it fails (it remains safe in that account's cloud row).
      // Applying an empty payload also clears profile name/bio/goal,
      // which live outside the store.
      await resetLocalLibraryForAccountSwitch();
      if (stale()) return;
      await a.applyMerged({
        ...emptyPayload(), profile: { bio: '', avatarColor: '', goal: '' },
      }, { authoritative: true });
      if (stale()) return;
      // The local library is now empty and this account's: bind it
      // now, before the pull. Otherwise a failed pull leaves the
      // old owner recorded and the retry would wipe edits this
      // account makes in the meantime as if they were foreign.
      await AsyncStorage.setItem(OWNER_KEY, uid).catch(() => {});
      if (stale()) return;
    }

    // Pull -> merge -> compare-and-swap push. The push is guarded
    // by the pulled row's updated_at: if another device wrote
    // between our pull and push, the update matches 0 rows instead
    // of silently overwriting that device's merge (the old blind
    // upsert lost exactly the bookmarks/playlists union-merge
    // exists to protect). On conflict we re-pull, re-merge and
    // retry once; a second conflict falls through to backoff.
    let mergedHash = '';
    for (let attempt = 0; ; attempt++) {
      const { data: row, error: pullError } = await withTimeout(c
        .from('user_data')
        .select('data, updated_at')
        .eq('user_id', uid)
        .maybeSingle(), 20000);
      if (pullError) throw pullError;

      // Signed out / switched account mid-flight: applying the old
      // account's merge now would leak its data into the new session.
      if (stale()) return;
      const remote = coercePayload(row?.data);
      let local: UserDataPayload;
      if (foreign) {
        local = emptyPayload();
      } else {
        local = await a.getLocal();
        if (stale()) return;
        // Local side is untrusted too (corrupt storage, future clocks).
        local = coercePayload(local);
      }
      const merged = mergePayloads(local, remote);
      if (foreign) {
        // Always carry a profile object so applying it clears the
        // previous account's bio/goal instead of leaving them behind.
        merged.profile = merged.profile ?? { bio: '', avatarColor: '', goal: '' };
      }
      mergedHash = payloadHash(merged);

      // Apply only on a real content change. This is what stops the
      // apply -> store-change -> scheduleSync -> sync loop: the follow-up
      // pass finds local already equal to the merge and does nothing.
      if (foreign || mergedHash !== payloadHash(local)) {
        await a.applyMerged(merged, { authoritative: foreign });
        if (stale()) return;
        if (foreign) {
          // Local library is now this account's; bind it before push
          // so a push failure retries as this account, not a re-wipe.
          await AsyncStorage.setItem(OWNER_KEY, uid).catch(() => {});
          if (stale()) return;
        }
      }

      // Trim only the uploaded copy to the DB budget (local stays
      // whole); compare the trimmed copy against the server so an
      // over-budget library doesn't re-push on every sync.
      const forPush = trimPayloadForSync(merged);
      if (row && payloadHash(forPush) === payloadHash(remote)) break;
      if (payloadByteLength(forPush) > SYNC_PAYLOAD_BUDGET_BYTES) {
        throw Object.assign(new Error('payload too large'), {
          status: 413, code: 'SYNC_TOO_LARGE',
        });
      }
      const stamp = new Date().toISOString();
      let conflict = false;
      if (!row) {
        const { error: pushError } = await withTimeout(c.from('user_data')
          .insert({ user_id: uid, data: forPush, updated_at: stamp }), 20000);
        // 23505: another device created the row after our pull.
        if (pushError?.code === '23505') conflict = true;
        else if (pushError) throw pushError;
      } else if (typeof row.updated_at === 'string' && row.updated_at) {
        const { data: updated, error: pushError } = await withTimeout(c
          .from('user_data')
          .update({ data: forPush, updated_at: stamp })
          .eq('user_id', uid)
          .eq('updated_at', row.updated_at)
          .select('updated_at'), 20000);
        if (pushError) throw pushError;
        conflict = !updated || updated.length === 0;
      } else {
        // Schema says updated_at is NOT NULL; if a row somehow has
        // none there is nothing to compare against — plain update.
        const { error: pushError } = await withTimeout(c.from('user_data')
          .update({ data: forPush, updated_at: stamp })
          .eq('user_id', uid), 20000);
        if (pushError) throw pushError;
      }
      if (stale()) return;
      if (!conflict) break;
      if (attempt >= 1) {
        throw Object.assign(new Error('sync conflict'), {
          status: 409, code: 'SYNC_CONFLICT',
        });
      }
      // Conflict: loop re-pulls and re-merges against the newer row.
    }

    // If the user signed out mid-flight, don't resurrect sync state.
    if (stale()) return;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    consecutiveFailures = 0;
    lastSyncedHash = mergedHash;
    const now = Date.now();
    AsyncStorage.setItem(lastSyncedKey(uid), String(now)).catch(() => {});
    setState({ status: 'synced', lastSyncedAt: now, error: null });
  } catch (e) {
    if (stale()) return;
    const errCode = String((e as { code?: unknown })?.code ?? '');
    // Never surface raw server/network strings in the profile UI.
    // Oversize / repeated-conflict get their own honest copy instead
    // of the generic retry promise.
    setState({
      status: 'error',
      error: errCode === 'SYNC_TOO_LARGE' || errCode === '23514'
        ? 'Your library is too large to sync. Everything is still safe on this device.'
        : errCode === 'SYNC_CONFLICT'
          ? 'Another device synced at the same time. Sync will retry automatically — nothing is lost.'
          : friendlyMessage(e, 'Sync will retry automatically. Your data is safe on this device.'),
    });
    // Actually retry, as the message promises — exponential backoff
    // with jitter, capped, one attempt at a time, only while this
    // account is still signed in. Permanent client errors (RLS /
    // schema / oversize) don't auto-retry; the next local change or
    // sign-in will try again.
    const status = (e as { status?: unknown })?.status;
    const code = String((e as { code?: unknown })?.code ?? '');
    const permanent = (typeof status === 'number' && status >= 400 && status < 500
      && status !== 408 && status !== 409 && status !== 429)
      || code.startsWith('42') || code === 'PGRST204' || code === '23514';
    if (permanent) return;
    consecutiveFailures++;
    const base = Math.min(15 * 60_000, 60_000 * 2 ** (consecutiveFailures - 1));
    const delay = Math.min(15 * 60_000, base + Math.random() * base * 0.25);
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!stale()) void syncNow();
    }, delay);
  }
}
