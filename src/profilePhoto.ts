/**
 * User-picked images (profile avatar + playlist covers) — the one place
 * that decides which local files may be rendered, copied or deleted.
 *
 * Security rules enforced here:
 *  - Only `file://` URIs canonically inside `<Documents>/alqiraa/` with a
 *    `profile-avatar-<digits>.<ext>` / `playlist-cover-<digits>.<ext>`
 *    basename are ever rendered or deleted. Remote/data/other-scheme URIs
 *    and `..` traversal are rejected, so a tampered stored value can never
 *    become a tracking pixel or delete a file outside the image set.
 *    Deletion reconstructs the File from the validated basename inside
 *    the known directory; the stored URI itself is never handed to delete.
 *  - Picked images are validated (mime allowlist, magic bytes, size cap
 *    and dimension caps parsed from the file header, not picker
 *    metadata) and their metadata is stripped (JPEG APP1/COM,
 *    PNG text/eXIf chunks, WebP EXIF/XMP/ICCP chunks) before persisting,
 *    so EXIF/GPS from the original photo is not copied into Documents.
 *    There is no image-manipulator dependency in the app, so oversize
 *    picks are rejected rather than resized/re-encoded; the picker is
 *    asked for a square crop at quality 0.85, keeping legitimate picks
 *    well under the caps.
 *    There is no raw-URI fallback: a pick that fails validation is
 *    rejected (null) instead of storing the picker cache URI.
 *  - Removing an image also purges the expo-image caches, and covers
 *    render with cachePolicy="memory" (see PlaylistCover), so deleted
 *    photos do not linger in the image disk cache.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { Image as ExpoImage } from 'expo-image';

export type UserImageKind = 'avatar' | 'cover';

const PREFIX: Record<UserImageKind, string> = {
  avatar: 'profile-avatar-',
  cover: 'playlist-cover-',
};

/** Persisted basename shape, e.g. playlist-cover-1735689600000-42.jpg.
 *  heic/heif are legacy-only (older builds copied picker files verbatim):
 *  they stay renderable/deletable/sweepable, but new picks are never
 *  persisted in those formats because their metadata cannot be stripped
 *  here (see persistPickedImage). */
const BASENAME_RE: Record<UserImageKind, RegExp> = {
  avatar: /^profile-avatar-\d+(?:-\d+)?\.(?:jpg|jpeg|png|webp|heic|heif)$/i,
  cover: /^playlist-cover-\d+(?:-\d+)?\.(?:jpg|jpeg|png|webp|heic|heif)$/i,
};

const MAX_URI_LENGTH = 2000;
/** Hard caps for a picked image before it is persisted. The picker is
 *  already asked for a square crop at quality 0.85, so legitimate picks
 *  are far below these; the caps stop decompression bombs / GBs of
 *  covers accumulating across playlists. */
export const MAX_PICKED_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_PICKED_IMAGE_DIMENSION = 4096;
export const MAX_PICKED_IMAGE_PIXELS = 16 * 1024 * 1024;

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

function imageDir(): Directory {
  return new Directory(Paths.document, 'alqiraa');
}

function dirUriPrefix(): string {
  const uri = imageDir().uri;
  return uri.endsWith('/') ? uri : `${uri}/`;
}

/**
 * Canonical containment check: returns the validated basename when `uri`
 * is exactly a persisted user image of `kind`, otherwise null. The URI
 * must start with the real Documents/alqiraa prefix (not merely contain
 * it) and the remainder must be a bare basename matching the pattern —
 * no slashes, no `..`, no percent-encoded separators.
 */
export function userImageBasename(uri: unknown, kind: UserImageKind): string | null {
  if (typeof uri !== 'string' || uri.length === 0 || uri.length > MAX_URI_LENGTH) return null;
  if (/[\s\\?#]/.test(uri) || /%(?:2f|5c|00)/i.test(uri)) return null;
  let prefix: string;
  try {
    prefix = dirUriPrefix();
  } catch {
    return null; // no Documents directory on this platform (e.g. web)
  }
  if (!prefix.startsWith('file://') || !uri.startsWith(prefix)) return null;
  const basename = uri.slice(prefix.length);
  return BASENAME_RE[kind].test(basename) ? basename : null;
}

export function isSafeAvatarUri(uri: unknown): uri is string {
  return userImageBasename(uri, 'avatar') !== null;
}

export function isSafeCoverUri(uri: unknown): uri is string {
  return userImageBasename(uri, 'cover') !== null;
}

/** For stored-value sanitizers: keep only allowlisted URIs. */
export function sanitizeAvatarUri(uri: unknown): string {
  return isSafeAvatarUri(uri) ? uri : '';
}

export function sanitizeCoverUri(uri: unknown): string | undefined {
  return isSafeCoverUri(uri) ? uri : undefined;
}

/** Purge expo-image memory + disk caches (best effort). */
export async function purgeImageCaches(): Promise<void> {
  try { await ExpoImage.clearMemoryCache(); } catch { /* best effort */ }
  try { await ExpoImage.clearDiskCache(); } catch { /* best effort */ }
}

/**
 * Delete a persisted user image. Only files passing the canonical
 * containment check are touched, reconstructed from the basename inside
 * the known directory. Also purges the image caches so no cached copy
 * of the removed photo survives.
 */
export function deleteUserImage(uri: string | undefined | null, kind: UserImageKind): void {
  const basename = userImageBasename(uri, kind);
  if (!basename) return;
  try {
    const file = new File(imageDir(), basename);
    if (file.exists) file.delete();
  } catch { /* already gone */ }
  void purgeImageCaches();
}

export function deletePersistedAvatar(uri: string | undefined | null): void {
  deleteUserImage(uri, 'avatar');
}

export function deleteCover(uri: string | undefined | null): void {
  deleteUserImage(uri, 'cover');
}

/**
 * Delete an unsaved pick when the user leaves without saving (or picks
 * a replacement): if `pickedUri` is a persisted image that is not the
 * currently saved one, it is an orphan and is removed.
 */
export function cleanupUnsavedPick(
  pickedUri: string | undefined | null,
  savedUri: string | undefined | null,
  kind: UserImageKind = 'avatar',
): void {
  if (pickedUri && pickedUri !== savedUri) deleteUserImage(pickedUri, kind);
}

/**
 * Sweep persisted avatar/cover files that nothing references any more
 * (e.g. after clear-all / account deletion, or abandoned picks).
 * `keepUris` are the avatar/cover URIs still in use.
 */
export function sweepOrphanedUserImages(keepUris: Iterable<string | undefined | null>): void {
  const keep = new Set<string>();
  for (const uri of keepUris) {
    const a = userImageBasename(uri, 'avatar');
    const c = userImageBasename(uri, 'cover');
    if (a) keep.add(a);
    if (c) keep.add(c);
  }
  try {
    const dir = imageDir();
    if (!dir.exists) return;
    for (const entry of dir.list()) {
      if (!(entry instanceof File)) continue;
      const isUserImage = BASENAME_RE.avatar.test(entry.name) || BASENAME_RE.cover.test(entry.name);
      if (isUserImage && !keep.has(entry.name)) {
        try { entry.delete(); } catch { /* already gone */ }
      }
    }
  } catch { /* best effort */ }
  void purgeImageCaches();
}

/**
 * Duplicate a playlist cover: the copy gets its own file so deleting or
 * replacing one playlist's cover never breaks the other's. Returns the
 * new URI, or undefined when there is no valid cover to copy.
 */
export async function duplicateCoverFile(uri: string | undefined | null): Promise<string | undefined> {
  const basename = userImageBasename(uri, 'cover');
  if (!basename) return undefined;
  try {
    const source = new File(imageDir(), basename);
    if (!source.exists || source.size === 0 || source.size > MAX_PICKED_IMAGE_BYTES) return undefined;
    const dir = imageDir();
    if (!dir.exists) dir.create({ intermediates: true });
    const ext = basename.slice(basename.lastIndexOf('.')).toLowerCase();
    const dest = new File(dir, `${PREFIX.cover}${Date.now()}-${Math.floor(Math.random() * 1e6)}${ext}`);
    await source.copy(dest);
    return dest.uri;
  } catch {
    return undefined;
  }
}

/* ------------------------------------------------------------------ */
/* Picked-image validation + metadata stripping                        */
/* ------------------------------------------------------------------ */

export interface PickedImageAsset {
  uri: string;
  width?: number;
  height?: number;
  fileSize?: number;
  mimeType?: string;
}

type ImageFormat = 'jpeg' | 'png' | 'webp';

function sniffFormat(bytes: Uint8Array): ImageFormat | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8
    && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png';
  if (bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 // RIFF
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp'; // WEBP
  return null;
}

/** JPEG: drop APP1 (EXIF/XMP), other APPn except APP0/JFIF+APP14/Adobe
 *  colour transform, and COM segments. Entropy-coded scan data is copied
 *  verbatim, honouring 0xFF00 byte stuffing and RSTn markers, and segment
 *  parsing resumes after each scan so metadata between the scans of a
 *  progressive JPEG is stripped too. Anything after EOI is dropped. */
function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  const out: number[] = [0xff, 0xd8];
  let i = 2;
  let sawScan = false;
  while (i + 1 < bytes.length) {
    if (bytes[i] !== 0xff) return new Uint8Array(0); // malformed segment stream
    let marker = bytes[i + 1];
    while (marker === 0xff && i + 2 < bytes.length) { i += 1; marker = bytes[i + 1]; }
    if (marker === 0xd9) { // EOI
      if (!sawScan) return new Uint8Array(0);
      out.push(0xff, 0xd9);
      return new Uint8Array(out);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; } // standalone
    if (i + 3 >= bytes.length) break;
    const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
    if (segLen < 2 || i + 2 + segLen > bytes.length) break;
    const segEnd = i + 2 + segLen;
    if (marker === 0xda) { // SOS header, then entropy-coded data
      sawScan = true;
      for (let j = i; j < segEnd; j += 1) out.push(bytes[j]);
      let j = segEnd;
      while (j < bytes.length) {
        if (bytes[j] !== 0xff) { out.push(bytes[j]); j += 1; continue; }
        const next = j + 1 < bytes.length ? bytes[j + 1] : 0;
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
          out.push(bytes[j], next); j += 2; continue; // stuffed byte / restart marker
        }
        if (next === 0xff) { j += 1; continue; } // fill byte before a marker
        break; // a real marker ends the scan; parse it as a segment
      }
      i = j;
      continue;
    }
    const keep = marker === 0xe0 || marker === 0xee // APP0 JFIF, APP14 Adobe
      || marker === 0xdb || marker === 0xdc || marker === 0xdd // DQT, DNL, DRI
      || marker === 0xc4 || marker === 0xcc // DHT, DAC
      || (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8); // SOFn (not JPG)
    if (keep) for (let j = i; j < segEnd; j += 1) out.push(bytes[j]);
    i = segEnd;
  }
  // No complete scan + EOI: not a decodable JPEG we can vouch for.
  return new Uint8Array(0);
}

/** PNG: keep only structural/colour chunks; drop eXIf, tEXt/iTXt/zTXt,
 *  tIME and every other ancillary chunk that can carry metadata. */
function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  // iCCP/sPLT/hIST are dropped too: profiles/palettes can embed names
  // and arbitrary compressed payloads, and sRGB/gAMA/cHRM keep colour sane.
  const keep = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'sBIT', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT']);
  const parts: Uint8Array[] = [bytes.slice(0, 8)];
  let i = 8;
  let sawIend = false;
  while (i + 12 <= bytes.length) {
    const len = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
    const type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    const end = i + 12 + len;
    if (end > bytes.length) return new Uint8Array(0);
    if (keep.has(type)) parts.push(bytes.slice(i, end));
    i = end;
    if (type === 'IEND') { sawIend = true; break; }
  }
  if (!sawIend) return new Uint8Array(0);
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

/** WebP: drop EXIF, XMP and ICCP chunks and clear their VP8X flags. */
function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let i = 12;
  while (i + 8 <= bytes.length) {
    const type = String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
    const len = (bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24)) >>> 0;
    const end = i + 8 + len + (len % 2);
    if (end > bytes.length) return new Uint8Array(0);
    if (type !== 'EXIF' && type !== 'XMP ' && type !== 'ICCP') {
      const chunk = bytes.slice(i, end);
      if (type === 'VP8X' && chunk.length >= 9) chunk[8] &= ~0x2c; // clear ICC+EXIF+XMP flags
      parts.push(chunk);
    }
    i = end;
  }
  // Trailing non-padding bytes after the last chunk are not vouched for.
  for (let j = i; j < bytes.length; j += 1) if (bytes[j] !== 0) return new Uint8Array(0);
  if (parts.length === 0) return new Uint8Array(0);
  const body = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(12 + body);
  out.set(bytes.slice(0, 12), 0);
  const riffSize = 4 + body;
  out[4] = riffSize & 0xff; out[5] = (riffSize >> 8) & 0xff;
  out[6] = (riffSize >> 16) & 0xff; out[7] = (riffSize >> 24) & 0xff;
  let off = 12;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

/**
 * Real pixel dimensions parsed from the file header — the dimension cap
 * must not rely on picker-reported width/height, which a caller could
 * omit or a crafted asset could lie about. Null when unparseable.
 */
function imageDimensions(bytes: Uint8Array, format: ImageFormat): { width: number; height: number } | null {
  if (format === 'png') {
    // IHDR is the first chunk: width/height are BE uint32 at 16/20.
    if (bytes.length < 24 || String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== 'IHDR') return null;
    const u32 = (o: number) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
    return { width: u32(16), height: u32(20) };
  }
  if (format === 'jpeg') {
    let i = 2;
    while (i + 3 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      let marker = bytes[i + 1];
      while (marker === 0xff && i + 2 < bytes.length) { i += 1; marker = bytes[i + 1]; }
      if (marker === 0xda || marker === 0xd9) return null; // scan/EOI before any SOF
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; }
      const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
      if (segLen < 2 || i + 2 + segLen > bytes.length) return null;
      const isSof = marker >= 0xc0 && marker <= 0xcf
        && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        if (segLen < 7) return null;
        return {
          height: (bytes[i + 5] << 8) | bytes[i + 6],
          width: (bytes[i + 7] << 8) | bytes[i + 8],
        };
      }
      i += 2 + segLen;
    }
    return null;
  }
  // WebP: first chunk decides where the canvas/frame size lives.
  if (bytes.length < 21) return null;
  const type = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  const u24le = (o: number) => bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16);
  if (type === 'VP8X') {
    if (bytes.length < 30) return null;
    return { width: u24le(24) + 1, height: u24le(27) + 1 };
  }
  if (type === 'VP8L') {
    if (bytes[20] !== 0x2f || bytes.length < 25) return null;
    const bits = (bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)) >>> 0;
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (type === 'VP8 ') {
    // Lossy frame header: 3-byte tag, 9d 01 2a magic, then 14-bit sizes.
    if (bytes.length < 30 || bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return {
      width: (bytes[26] | (bytes[27] << 8)) & 0x3fff,
      height: (bytes[28] | (bytes[29] << 8)) & 0x3fff,
    };
  }
  return null;
}

function stripMetadata(bytes: Uint8Array, format: ImageFormat): Uint8Array {
  if (format === 'jpeg') return stripJpegMetadata(bytes);
  if (format === 'png') return stripPngMetadata(bytes);
  return stripWebpMetadata(bytes);
}

/**
 * Validate a picked image and persist a metadata-stripped copy into
 * Documents/alqiraa. Returns the persisted URI, or null when the pick
 * is not an allowlisted local image within the size/dimension caps —
 * callers keep the previous picture in that case (no raw cache-URI
 * fallback, which would bypass every check above).
 */
export async function persistPickedImage(
  asset: PickedImageAsset,
  kind: UserImageKind,
): Promise<string | null> {
  try {
    // Picker output only: a plain local file URI — no remote/data scheme,
    // no traversal segments, query/fragment or encoded separators. The
    // source itself is never stored or rendered; only the validated,
    // stripped copy under Documents/alqiraa is.
    if (!asset?.uri || !asset.uri.startsWith('file:///')) return null;
    if (/[\s\\?#]/.test(asset.uri) || /%(?:2f|5c|00)/i.test(asset.uri)
      || asset.uri.split('/').includes('..')) return null;
    const { width, height, fileSize, mimeType } = asset;
    if (mimeType && !(mimeType.toLowerCase() in MIME_TO_EXT)) return null;
    if (typeof fileSize === 'number' && fileSize > MAX_PICKED_IMAGE_BYTES) return null;
    if (typeof width === 'number' && typeof height === 'number') {
      if (width <= 0 || height <= 0
        || width > MAX_PICKED_IMAGE_DIMENSION || height > MAX_PICKED_IMAGE_DIMENSION
        || width * height > MAX_PICKED_IMAGE_PIXELS) return null;
    }
    const source = new File(asset.uri);
    if (!source.exists || source.size === 0 || source.size > MAX_PICKED_IMAGE_BYTES) return null;
    const raw = await source.bytes();
    if (raw.length === 0 || raw.length > MAX_PICKED_IMAGE_BYTES) return null;
    const format = sniffFormat(raw);
    if (!format) return null;
    const dims = imageDimensions(raw, format);
    if (!dims || dims.width <= 0 || dims.height <= 0
      || dims.width > MAX_PICKED_IMAGE_DIMENSION || dims.height > MAX_PICKED_IMAGE_DIMENSION
      || dims.width * dims.height > MAX_PICKED_IMAGE_PIXELS) return null;
    // Extension comes from the sniffed format, never the URI suffix.
    const ext = format === 'jpeg' ? '.jpg' : `.${format}`;
    if (mimeType && MIME_TO_EXT[mimeType.toLowerCase()] !== ext) return null;
    const stripped = stripMetadata(raw, format);
    if (stripped.length === 0 || stripped.length > MAX_PICKED_IMAGE_BYTES) return null;
    const dir = imageDir();
    if (!dir.exists) dir.create({ intermediates: true });
    const dest = new File(dir, `${PREFIX[kind]}${Date.now()}-${Math.floor(Math.random() * 1e6)}${ext}`);
    await dest.write(stripped);
    return dest.uri;
  } catch {
    return null;
  }
}

export function persistAvatar(asset: PickedImageAsset): Promise<string | null> {
  return persistPickedImage(asset, 'avatar');
}

export function persistCover(asset: PickedImageAsset): Promise<string | null> {
  return persistPickedImage(asset, 'cover');
}
