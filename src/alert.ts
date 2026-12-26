import { Alert as RNAlert, type AlertButton, type AlertOptions } from 'react-native';
import { tr } from './i18n';

/* v37: alerts speak the app language too. Drop-in replacement for
 * react-native's Alert (codemodded imports); titles, messages and
 * button labels translate, user-entered text passes through.
 * Sensitive-copy guard: a raw service/network error must never reach
 * the user even if a caller passes one through — anything that looks
 * internal (URL, provider, status code, token) becomes calm copy. */
const INTERNAL = /https?:\/\/|supabase|expo go|status \d{3}|\btoken\b|\bbackend\b/i;
const FALLBACK = "Something didn't work just now. Please try again.";

function safe(text: string): string {
  return INTERNAL.test(text) ? tr(FALLBACK) : tr(text);
}

export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
    RNAlert.alert(
      safe(title),
      message === undefined ? undefined : safe(message),
      buttons?.map(b => ({ ...b, text: b.text ? tr(b.text) : b.text })),
      options,
    );
  },
};
