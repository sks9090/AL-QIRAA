/**
 * Every reciter's OWN artwork (Zakaria, 2026-12-26: "every reciter
 * have to have their own artwork").
 *
 * Audit that prompted this: the old medallion was seeded by a hash
 * into only 16 gradients x 4 patterns, and Android rendered a flat
 * colour + initial — so 20 of the 63 artwork reciters shared an
 * identical-looking medallion on Android, and the 34 with real
 * portraits all shared the same plain gold ring.
 *
 * Now each of the 97 reciters gets a deterministic, one-of-one
 * artwork identity derived from his place in the roster:
 *  - his own jewel palette (golden-angle hue walk, so no two
 *    palettes repeat and neighbours never clash alike),
 *  - one of twelve Islamic geometric pattern families,
 *  - his own pattern rotation, motif count and perimeter-dot count.
 * The spec is rendered identically on Android and iPhone: full
 * medallion artwork where no licence-safe portrait exists, and as
 * the artwork ring around the real face where one does. No two
 * reciters share artwork — scripts/check-reciters.mjs compiles this
 * module and proves all 97 signatures (and palettes) are distinct.
 */
import { RECITERS } from './reciters';

export type ReciterArtwork = {
  /** Roster index — the stable identity seed. */
  index: number;
  /** 0..11 geometric pattern family. */
  pattern: number;
  /** Pattern rotation in degrees. */
  rotation: number;
  /** Gradient angle in degrees. */
  angle: number;
  /** Perimeter dots drawn around the medallion. */
  dots: number;
  /** Pattern motif count (arches / rings / rays / tiles...). */
  motifs: number;
  deep: string;
  mid: string;
  bright: string;
  accent: string;
  /** Full visual signature — must be unique per reciter. */
  signature: string;
};

function hsl(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = s / 100;
  const lig = l / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  const [r, g, b] =
    hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x]
    : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  const hex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase();
}

export function artworkForIndex(index: number): ReciterArtwork {
  const i = Math.max(0, Math.floor(index));
  // Golden-angle hue walk from ALQIRAA emerald: 97 steps never land
  // on the same hue, and adjacent reciters always contrast.
  const hue = 152 + i * 137.508;
  const hueMod = ((hue % 360) + 360) % 360;
  // Yellow-green hues go neon at jewel saturation — pull them back
  // toward olive/brass so every palette stays rich, never garish.
  const sat = (54 + ((i * 7) % 17)) - (hueMod > 55 && hueMod < 125 ? 20 : 0);
  const deep = hsl(hue, sat, 15 + ((i * 3) % 7));
  const mid = hsl(hue + 14, sat, 27 + ((i * 5) % 8));
  const bright = hsl(hue + 30, Math.min(78, sat + 8), 40 + ((i * 11) % 9));
  // Accent walks the warm metals (brass -> copper -> ivory gold).
  const accent = hsl(38 + ((i * 13) % 22), 62, 58 + ((i * 7) % 14));
  const pattern = i % 12;
  const rotation = (i * 29) % 360;
  const angle = (i * 47) % 360;
  const dots = 8 + (i % 13);
  const motifs = 3 + (i % 5);
  return {
    index: i, pattern, rotation, angle, dots, motifs,
    deep, mid, bright, accent,
    signature: [i, deep, mid, bright, accent, pattern, rotation, angle, dots, motifs].join('|'),
  };
}

/** Roster index for any reciter/style id, or by label/arabic when a
 *  call site (mini-player) only carries the name. -1 when unknown. */
export function reciterArtworkIndex(id?: string, label?: string, arabic?: string): number {
  if (id) {
    const byId = RECITERS.findIndex(r => r.id === id || r.styles?.some(st => st.id === id));
    if (byId >= 0) return byId;
  }
  if (label) {
    const byLabel = RECITERS.findIndex(r => r.label === label);
    if (byLabel >= 0) return byLabel;
  }
  if (arabic) {
    const byArabic = RECITERS.findIndex(r => r.arabic === arabic);
    if (byArabic >= 0) return byArabic;
  }
  return -1;
}

export function reciterArtwork(id?: string, label?: string, arabic?: string): ReciterArtwork {
  const index = reciterArtworkIndex(id, label, arabic);
  if (index >= 0) return artworkForIndex(index);
  // Unknown name (should not happen for roster reciters): hash-seed
  // past the roster so it still gets its own artwork, never a shared
  // default.
  const seedStr = id ?? `${label ?? ''}|${arabic ?? ''}`;
  let hash = 2166136261;
  for (const ch of seedStr) { hash ^= ch.charCodeAt(0); hash = Math.imul(hash, 16777619) >>> 0; }
  return artworkForIndex(RECITERS.length + (hash % 4096));
}
