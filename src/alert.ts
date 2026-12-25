import { Alert as RNAlert, type AlertButton, type AlertOptions } from 'react-native';
import { tr } from './i18n';

/* v37: alerts speak the app language too. Drop-in replacement for
 * react-native's Alert (codemodded imports); titles, messages and
 * button labels translate, user-entered text passes through. */
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
    RNAlert.alert(
      tr(title),
      message === undefined ? undefined : tr(message),
      buttons?.map(b => ({ ...b, text: b.text ? tr(b.text) : b.text })),
      options,
    );
  },
};
