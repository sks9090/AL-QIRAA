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

/** fetch with an abort timeout. Caller signal (cancel buttons) still wins. */
export async function fetchWithTimeout(
  url: string,
  opts: { timeoutMs?: number; signal?: AbortSignal; init?: RequestInit } = {},
): Promise<Response> {
  const { timeoutMs = 12000, signal, init } = opts;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const onCallerAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onCallerAbort, { once: true });
  }
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    // One quiet retry for idempotent GETs on server errors.
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method === 'GET' && res.status >= 500 && !signal?.aborted) {
      await new Promise(r => setTimeout(r, 600));
      return await fetch(url, { ...init, signal: controller.signal });
    }
    return res;
  } catch (e) {
    if (timedOut) throw new TimeoutError();
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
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
