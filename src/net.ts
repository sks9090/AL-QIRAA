/**
 * Network resilience for ALQIRAA.
 *
 * Zakaria's rule: users must never see ugly network errors. So:
 *  - every request has a timeout (no infinite spinners on a hung
 *    connection — the fetch is aborted and the UI moves on),
 *  - raw error strings / status codes / stack traces never reach the
 *    screen; `friendlyMessage` maps anything to warm, human copy,
 *  - connectivity is observed (NetInfo) so the app can show one
 *    subtle offline banner instead of a pile of per-screen errors,
 *    while cached/downloaded content keeps working.
 */
import { useEffect, useState } from 'react';
import NetInfo from '@react-native-community/netinfo';

export class TimeoutError extends Error {
  constructor() {
    super('timeout');
    this.name = 'TimeoutError';
  }
}

export const isTimeout = (e: unknown): boolean =>
  e instanceof TimeoutError || (e instanceof Error && e.name === 'TimeoutError');

/** Hosts the app is allowed to talk to. Anything else — including a
 *  redirect landing off-list — is refused, so a compromised or
 *  misconfigured endpoint cannot bounce requests (and any custom
 *  headers/body they carry) to a third party. The configured
 *  Supabase host is read from the same public env the auth client
 *  uses; no other *.supabase.co project is trusted. */
const ALLOWED_HOSTS = new Set([
  'api.alquran.cloud', 'api.aladhan.com', 'api.quran.com',
  'cdn.jsdelivr.net', 'overpass-api.de', 'overpass.kumi.systems',
]);
function isAllowedHost(hostname: string): boolean {
  if (ALLOWED_HOSTS.has(hostname)) return true;
  try {
    const configured = process.env.EXPO_PUBLIC_SUPABASE_URL;
    return !!configured && new URL(configured).hostname === hostname;
  } catch { return false; }
}
function assertAllowedUrl(raw: string): void {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('Request blocked'); }
  const loopback = __DEV__ && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  if ((u.protocol === 'https:' && isAllowedHost(u.hostname))
    || (loopback && (u.protocol === 'http:' || u.protocol === 'https:'))) return;
  throw new Error('Request blocked');
}

/** Retry-After as milliseconds (delta-seconds or HTTP-date), or null. */
function retryAfterMs(res: Response): number | null {
  const raw = res.headers?.get?.('retry-after');
  if (!raw) return null;
  const secs = Number(raw);
  if (Number.isFinite(secs) && secs >= 0) return secs * 1000;
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

const abortError = (): Error => {
  const e = new Error('Aborted'); e.name = 'AbortError'; return e;
};

/** Sleep that a caller cancel (or the deadline) interrupts at once. */
function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    const onAbort = () => { clearTimeout(timer); reject(abortError()); };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort); resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

/** Read the whole body under the attempt's abort controller, with a
 *  hard byte cap. Streaming where the runtime supports it; otherwise
 *  text() (still abortable via the controller) plus a length check.
 *  Reading here — not in callers — is what keeps the timeout and the
 *  caller's cancel signal alive through the download, not just until
 *  the headers arrive. */
async function readBodyCapped(
  res: Response, controller: AbortController, maxBytes: number,
): Promise<string> {
  const declared = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    controller.abort();
    throw new Error('Response too large');
  }
  const body: any = (res as any).body;
  if (body?.getReader && typeof TextDecoder !== 'undefined') {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let total = 0; let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value?.byteLength ?? 0;
      if (total > maxBytes) {
        controller.abort();
        try { await reader.cancel(); } catch { /* already aborted */ }
        throw new Error('Response too large');
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  }
  const text = await res.text();
  // UTF-8 bytes are >= UTF-16 units, so this never under-counts by
  // enough to matter for a safety cap; TextEncoder tightens it where
  // available without a second unbounded allocation on huge input
  // (the length check runs first).
  if (text.length > maxBytes
    || (typeof TextEncoder !== 'undefined'
      && new TextEncoder().encode(text).byteLength > maxBytes)) {
    throw new Error('Response too large');
  }
  return text;
}

/** A Response-shaped view over the already-read body. Own copies of
 *  the metadata fields (native Response getters reject a foreign
 *  `this` on web), with json()/text() serving the capped bytes. */
function wrapResponse(res: Response, text: string): Response {
  const wrapped: any = Object.create(null);
  wrapped.ok = res.ok; wrapped.status = res.status;
  wrapped.statusText = res.statusText; wrapped.url = res.url;
  wrapped.redirected = res.redirected; wrapped.headers = res.headers;
  wrapped.type = res.type; wrapped.bodyUsed = true;
  wrapped.text = async () => text;
  wrapped.json = async () => JSON.parse(text);
  wrapped.arrayBuffer = async () => new TextEncoder().encode(text).buffer;
  wrapped.clone = () => wrapResponse(res, text);
  return wrapped as Response;
}

/**
 * fetch with an abort timeout covering headers AND body download,
 * a response-size cap, host allowlisting (initial URL and the final
 * URL after redirects), and one quiet retry for idempotent GETs on
 * 429/5xx that honours Retry-After (skipping the retry rather than
 * waiting absurdly) or backs off with jitter. The retry gets its
 * own fresh timeout; the first body is fully drained first.
 * Caller signal (cancel buttons) wins at every stage.
 */
export async function fetchWithTimeout(
  url: string,
  opts: { timeoutMs?: number; signal?: AbortSignal; init?: RequestInit; maxBytes?: number } = {},
): Promise<Response> {
  const { timeoutMs = 12000, init, maxBytes = DEFAULT_MAX_BYTES } = opts;
  const signal = opts.signal ?? init?.signal ?? undefined;
  assertAllowedUrl(url);
  if (signal?.aborted) throw abortError();
  const method = (init?.method ?? 'GET').toUpperCase();

  const attempt = async (): Promise<Response> => {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const onCallerAbort = () => controller.abort();
    signal?.addEventListener('abort', onCallerAbort, { once: true });
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      // Redirects are followed by fetch; refuse a final URL that left
      // the allowlist or downgraded scheme. (Some RN stacks report an
      // empty res.url — then the initial-URL check is all we have.)
      if (res.url) assertAllowedUrl(res.url);
      const text = await readBodyCapped(res, controller, maxBytes);
      return wrapResponse(res, text);
    } catch (e) {
      if (timedOut) throw new TimeoutError();
      if (signal?.aborted) throw abortError();
      throw e;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onCallerAbort);
    }
  };

  const res = await attempt();
  if (method !== 'GET' || signal?.aborted
    || !(res.status === 429 || res.status >= 500)) return res;
  const retryAfter = retryAfterMs(res);
  // Honour Retry-After; if the server asks for a long wait, surface
  // the response now instead of holding the screen hostage.
  if (retryAfter !== null && retryAfter > 10000) return res;
  const delay = retryAfter ?? (600 + Math.random() * 900);
  await abortableSleep(delay, signal);
  return attempt();
}

/** Race any promise (Supabase calls, GPS fixes) against a timeout. */
export function withTimeout<T>(p: PromiseLike<T>, timeoutMs = 20000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.resolve(p),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new TimeoutError()), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}

/* ------------------------------------------------------------------ */
/* Connectivity                                                        */
/* ------------------------------------------------------------------ */

let onlineSnapshot = true;
const listeners = new Set<(online: boolean) => void>();
let subscribed = false;

function ensureSubscribed() {
  if (subscribed) return;
  subscribed = true;
  const apply = (isConnected: boolean | null, isInternetReachable: boolean | null) => {
    // `null` means "unknown" (common on iOS at launch) — treat as
    // online so we never flash an offline banner at a connected user.
    const online = isConnected !== false && isInternetReachable !== false;
    if (online !== onlineSnapshot) {
      onlineSnapshot = online;
      listeners.forEach(fn => fn(online));
    }
  };
  try {
    NetInfo.addEventListener(state => apply(state.isConnected, state.isInternetReachable));
    NetInfo.fetch()
      .then(state => apply(state.isConnected, state.isInternetReachable))
      .catch(() => {});
  } catch {
    // NetInfo unavailable (web/tests): stay "online" and allow a
    // later call to retry subscribing instead of latching off.
    subscribed = false;
  }
}

export function isOnline(): boolean {
  ensureSubscribed();
  return onlineSnapshot;
}

/** True when the device has a connection (or we don't know yet). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => { ensureSubscribed(); return onlineSnapshot; });
  useEffect(() => {
    ensureSubscribed();
    setOnline(onlineSnapshot);
    const fn = (o: boolean) => setOnline(o);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);
  return online;
}

/* ------------------------------------------------------------------ */
/* Human copy — the only error text a user ever sees                   */
/* ------------------------------------------------------------------ */

/**
 * Map any thrown value to calm, on-brand copy. Known situations get
 * specific wording; anything unrecognised (including raw server
 * strings) falls back — the raw message is never shown.
 */
export function friendlyMessage(e: unknown, fallback: string): string {
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  if (isTimeout(e) || /timed? ?out/i.test(msg)) {
    return 'That took too long — your connection may be slow. Try again in a moment.';
  }
  if (/rate limit|too many/i.test(msg)) {
    return 'Too many attempts. Wait a minute and try again.';
  }
  if (/provider is not enabled|unsupported provider/i.test(msg)) {
    return 'That way to sign in is not available right now. Try email instead — ALQIRAA is fully usable without an account.';
  }
  if (/validation failed|invalid.*(otp|token|code)|token.*(expired|invalid)|expired/i.test(msg)) {
    return 'That code is wrong or has expired. Check the email, or request a new code.';
  }
  if (/invalid login|invalid credentials/i.test(msg)) {
    return 'Those details did not match. Check them and try again.';
  }
  if (/already (been )?registered|already exists/i.test(msg)) {
    return 'That email already has an account. Sign in instead.';
  }
  if (/invalid.*email|email.*invalid|unable to validate email/i.test(msg)) {
    return 'Enter a valid email address.';
  }
  if (/signups? (are )?disabled|not allowed/i.test(msg)) {
    return 'Sign-in is not available right now. ALQIRAA works fully without an account.';
  }
  if (!isOnline() || /network request failed|fetch failed|network error|failed to fetch|offline/i.test(msg)) {
    return 'You appear to be offline. Downloaded and previously opened content still works.';
  }
  if (/password should be|password.*at least|weak password/i.test(msg)) {
    return 'Choose a stronger password — at least 8 characters.';
  }
  if (/same password|different from the old/i.test(msg)) {
    return 'That is already your password. Choose a different one.';
  }
  // Never pass a raw message through: unrecognised errors always use
  // our own calm fallback copy.
  return fallback;
}
