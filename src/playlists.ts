/**
 * User playlists — Your Playlists, truly yours (v41).
 * Only playlists the user creates exist — nothing premade.
 * Every part (title, description, cover picture, colour, reciter,
 * surahs, order) is the user's to change. Persisted on-device and synced
 * with the optional account; the cover photo file itself stays on
 * the device that picked it (a local path means nothing elsewhere).
 */
import { AYAH_COUNTS, itemAyahCount, type QueueItem } from './queue';
import { BUNDLED_SURAHS } from './surahMeta';

export type PlaylistItem = {
  id: string;
  surah: number;
  from: number;
  to: number;
  /** Optional name snapshot for passages (e.g. Ayat al-Kursi). */
  name?: string;
  note?: string;
};

export type Playlist = {
  id: string;
  title: string;
  description: string;
  /** Device-local cover photo uri; never synced. */
  coverUri?: string;
  /** Index into PLAYLIST_PALETTES for the drawn cover. */
  palette: number;
  icon: string;
  /** Playlist's own reciter, or null = follow the app selection. */
  reciterId: string | null;
  items: PlaylistItem[];
  createdAt: number;
  updatedAt: number;
  /** Tombstone so a delete syncs instead of resurrecting. */
  deletedAt?: number;
};

export const PLAYLIST_PALETTES: [string, string, string][] = [
  ['#0A5C3F', '#052E20', '#E3C878'],
  ['#0B3D2C', '#04180F', '#35D48C'],
  ['#124A36', '#06231A', '#E0BE6E'],
  ['#0B3D5C', '#041A29', '#7BD3E3'],
  ['#4A2C6D', '#1D0F33', '#C9A7EB'],
  ['#6D2C2C', '#2B0F0F', '#F0B27A'],
  ['#0F4C4C', '#04201F', '#5EEAD4'],
  ['#5C3A0B', '#241703', '#FCD34D'],
];

export const PLAYLIST_ICONS = [
  'music.note.list', 'moon.zzz.fill', 'sunrise.fill', 'heart.fill',
  'book.pages.fill', 'sparkles', 'moon.stars.fill', 'sun.max.fill',
];

let seq = 0;
export const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${(++seq).toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};
const cleanStr = (v: unknown, max: number) =>
  typeof v === 'string' ? v.slice(0, max) : '';
/** Timestamps never in the future: a skewed/hostile clock must not
 *  win last-write-wins (or keep a tombstone alive) forever. */
const clampTs = (v: unknown) => clampInt(v, 0, Date.now(), 0);
export const MAX_PLAYLISTS = 200;
export const MAX_PLAYLIST_ITEMS = 500;
/** Aggregate cap across all playlists, so 200x500 cannot bloat
 *  storage / the sync payload without bound. */
export const MAX_TOTAL_PLAYLIST_ITEMS = 10000;

export function sanitizePlaylistItem(raw: unknown): PlaylistItem | null {
  if (!isRecord(raw)) return null;
  const surah = clampInt(raw.surah, 0, 114, 0);
  if (!surah) return null;
  const max = AYAH_COUNTS[surah - 1];
  const from = clampInt(raw.from, 1, max, 1);
  const to = Math.max(from, clampInt(raw.to, 1, max, max));
  return {
    id: cleanStr(raw.id, 80) || newId('item'),
    surah, from, to,
    ...(cleanStr(raw.name, 80) ? { name: cleanStr(raw.name, 80) } : {}),
    ...(cleanStr(raw.note, 160) ? { note: cleanStr(raw.note, 160) } : {}),
  };
}

export function sanitizePlaylists(raw: unknown): Playlist[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Playlist[] = [];
  for (const r of raw.slice(0, MAX_PLAYLISTS * 5)) {
    if (!isRecord(r)) continue;
    const id = cleanStr(r.id, 80);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const items = Array.isArray(r.items)
      ? r.items.slice(0, MAX_PLAYLIST_ITEMS).map(sanitizePlaylistItem)
        .filter((x): x is PlaylistItem => !!x)
      : [];
    const itemSeen = new Set<string>();
    for (const it of items) {
      if (itemSeen.has(it.id)) it.id = newId('item');
      itemSeen.add(it.id);
    }
    out.push({
      id,
      // Empty title is a real state: the user deleted the name to
      // type their own. Never refill it here — sanitize runs on
      // every keystroke save, so a fallback here snapped the
      // field back to "My Playlist" a fraction of a second after
      // deleting, making renaming impossible. Display code uses
      // playlistDisplayTitle() for the fallback instead.
      title: cleanStr(r.title, 80),
      description: cleanStr(r.description, 300),
      ...(typeof r.coverUri === 'string' && r.coverUri ? { coverUri: r.coverUri.slice(0, 2000) } : {}),
      palette: clampInt(r.palette, 0, PLAYLIST_PALETTES.length - 1, 0),
      icon: PLAYLIST_ICONS.includes(String(r.icon)) ? String(r.icon) : PLAYLIST_ICONS[0],
      reciterId: typeof r.reciterId === 'string' && r.reciterId ? r.reciterId.slice(0, 80) : null,
      items,
      createdAt: clampTs(r.createdAt),
      updatedAt: clampTs(r.updatedAt),
      ...(clampTs(r.deletedAt) ? { deletedAt: clampTs(r.deletedAt) } : {}),
    });
    if (out.length >= MAX_PLAYLISTS) break;
  }
  out.sort((a, b) => b.updatedAt - a.updatedAt);
  // Aggregate item cap: trim items from the oldest playlists first,
  // so the most recently edited playlists keep theirs.
  let total = out.reduce((n, pl) => n + pl.items.length, 0);
  for (let i = out.length - 1; i >= 0 && total > MAX_TOTAL_PLAYLIST_ITEMS; i--) {
    const excess = total - MAX_TOTAL_PLAYLIST_ITEMS;
    const cut = Math.min(excess, out[i].items.length);
    if (cut > 0) { out[i] = { ...out[i], items: out[i].items.slice(0, out[i].items.length - cut) }; total -= cut; }
  }
  return out;
}

/** Visible playlists (tombstones hidden), newest first. */
export const visiblePlaylists = (list: Playlist[]) =>
  list.filter(p => !p.deletedAt);

/** Name shown in lists/headers; the stored title may be '' while
 *  the user is mid-rename, and that must never be overwritten. */
export const playlistDisplayTitle = (p: Pick<Playlist, 'title'>) =>
  p.title.trim() || 'My Playlist';

export function createPlaylist(title = 'My Playlist'): Playlist {
  const now = Date.now();
  return {
    id: newId('playlist'), title, description: '', palette: 0,
    icon: PLAYLIST_ICONS[0], reciterId: null, items: [],
    createdAt: now, updatedAt: now,
  };
}

export const surahName = (n: number) =>
  BUNDLED_SURAHS[n - 1]?.englishName ?? `Surah ${n}`;
export const surahArabic = (n: number) =>
  (BUNDLED_SURAHS[n - 1]?.name ?? '').replace(/^سُورَةُ\s*/, '');

export const itemTitle = (it: PlaylistItem) => it.name || surahName(it.surah);
export const playlistAyahCount = (p: Playlist) =>
  p.items.reduce((sum, it) => sum + Math.max(0, it.to - it.from + 1), 0);

/** Queue items for the player, in playlist order (or shuffled). */
export function playlistQueue(p: Playlist, shuffle = false): QueueItem[] {
  const items = p.items.map(it => ({
    surah: it.surah, name: itemTitle(it), arabic: surahArabic(it.surah),
    from: it.from, to: it.to, ...(it.note ? { note: it.note } : {}),
  }));
  if (!shuffle) return items;
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const queueAyahCount = (q: QueueItem[]) =>
  q.reduce((sum, it) => sum + itemAyahCount(it), 0);

/** Move one item; returns a new array (no-op at the edges). */
export function moveItem<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const target = index + dir;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return list;
  const out = [...list];
  [out[index], out[target]] = [out[target], out[index]];
  return out;
}

/**
 * Sync merge: per playlist id, the newer updatedAt wins — including
 * tombstones, so deletes stick. Cover photos are device-local: the
 * local cover survives a merge even when the remote copy wins.
 */
export function mergePlaylists(localIn: Playlist[], remoteIn: Playlist[]): Playlist[] {
  // Sanitise BEFORE choosing winners: caps/string lengths apply to
  // the inputs (not just the output), and a future updatedAt is
  // clamped to now first so it cannot beat a legitimate newer edit
  // (or keep a tombstone winning) forever.
  const local = sanitizePlaylists(localIn);
  const remote = sanitizePlaylists(remoteIn);
  const byId = new Map<string, Playlist>();
  for (const p of [...remote, ...local]) {
    const existing = byId.get(p.id);
    if (!existing || p.updatedAt >= existing.updatedAt) byId.set(p.id, p);
  }
  const localCovers = new Map(local.filter(p => p.coverUri).map(p => [p.id, p.coverUri]));
  const out = [...byId.values()].map(p => {
    const cover = localCovers.get(p.id);
    return cover && !p.deletedAt ? { ...p, coverUri: cover } : p;
  });
  // Keep tombstones for a year so a long-offline device cannot
  // resurrect a deleted playlist; then they can finally go.
  const cutoff = Date.now() - 365 * 24 * 3600 * 1000;
  const now = Date.now();
  // Re-sanitise the merge result: caps, string lengths and
  // not-in-the-future timestamps hold even if a caller handed us
  // objects that never went through sanitizePlaylists.
  return sanitizePlaylists(out
    .filter(p => !p.deletedAt || Math.min(p.deletedAt, now) > cutoff));
}

/** What travels in sync: everything except the local cover path. */
export const playlistsForSync = (list: Playlist[]): Playlist[] =>
  sanitizePlaylists(list).map(({ coverUri: _cover, ...rest }) => rest);
