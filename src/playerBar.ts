/**
 * One player bar, everywhere — the single decision for whether the
 * global mini-player may render on a route.
 *
 * The surah reader and Now Playing each render their own player bar
 * (the reader's pill also controls a live session started elsewhere,
 * e.g. minimised from Now Playing). The global mini-player must
 * therefore NEVER render on those routes, whatever engine owns the
 * playback. The previous check only hid it when the mini came from
 * that same surah's reader engine, so a Now Playing session
 * minimised into the reader stacked two bars (Al-Kahf screenshot).
 */
export function normalizePathname(pathname: string | null | undefined): string {
  if (!pathname) return '/';
  const clean = pathname.split(/[?#]/)[0].replace(/\/+$/, '');
  return clean === '' ? '/' : clean;
}

/** Routes that render their own player bar. */
export function routeHasOwnPlayerBar(pathname: string | null | undefined): boolean {
  const path = normalizePathname(pathname);
  return path === '/now-playing' || /^\/surah\/[^/]+$/.test(path);
}

export function shouldShowMiniPlayer(
  pathname: string | null | undefined,
  mini: unknown,
): boolean {
  return !!mini && !routeHasOwnPlayerBar(pathname);
}
