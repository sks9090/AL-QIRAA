import React, { forwardRef } from 'react';
import {
  StyleSheet, Text as RNText, TextInput as RNTextInput,
  type TextInputProps, type TextProps,
} from 'react-native';
import { isRTL, translate } from './i18n';
import { useSettings } from './store';

/* v37 full app language: every screen renders text through these
 * wrappers (codemodded imports), so choosing Arabic/Urdu/French/…
 * translates the whole UI — labels, subtitles, placeholders,
 * accessibility text — with no per-screen wiring. String children
 * are translated; numbers, names and Quran text pass through.
 * Arabic/Urdu also get RTL writing direction immediately (the
 * native layout flip applies on next launch via I18nManager). */

function translateChildren(lang: ReturnType<typeof useSettings>['settings']['uiLanguage'], children: React.ReactNode): React.ReactNode {
  if (typeof children === 'string') return translate(lang, children);
  if (Array.isArray(children)) {
    // Interpolated JSX text ({count} ayahs read) arrives as fragments;
    // join string/number runs so phrase substitution sees the whole
    // sentence, keep elements untouched.
    const out: React.ReactNode[] = [];
    let run = '';
    const flush = () => { if (run) { out.push(translate(lang, run)); run = ''; } };
    children.forEach((child, i) => {
      if (typeof child === 'string' || typeof child === 'number') run += String(child);
      else { flush(); out.push(React.isValidElement(child) ? React.cloneElement(child, { key: child.key ?? i }) : child); }
    });
    flush();
    return out;
  }
  return children;
}

export const Text = forwardRef<React.ElementRef<typeof RNText>, TextProps & { raw?: boolean }>(function Text(props, ref) {
  const { settings } = useSettings();
  const lang = settings.uiLanguage;
  const { children, style, accessibilityLabel, accessibilityHint, raw, ...rest } = props;
  const rtl = isRTL(lang);
  const flat = StyleSheet.flatten(style) ?? {};
  const rtlStyle = rtl && flat.writingDirection === undefined
    ? {
        // Letter-spacing disconnects Arabic/Urdu joining letters.
        letterSpacing: 0,
        writingDirection: 'rtl' as const,
        ...(flat.textAlign === 'left' ? { textAlign: 'right' as const } : {}),
      }
    : undefined;
  return (
    <RNText
      ref={ref}
      maxFontSizeMultiplier={1.6}
      {...rest}
      style={rtlStyle ? [style, rtlStyle] : style}
      accessibilityLabel={accessibilityLabel && !raw ? translate(lang, accessibilityLabel) : accessibilityLabel}
      accessibilityHint={accessibilityHint && !raw ? translate(lang, accessibilityHint) : accessibilityHint}>
      {raw ? children : translateChildren(lang, children)}
    </RNText>
  );
});

export const TextInput = forwardRef<React.ElementRef<typeof RNTextInput>, TextInputProps>(function TextInput(props, ref) {
  const { settings } = useSettings();
  const lang = settings.uiLanguage;
  const { placeholder, accessibilityLabel, accessibilityHint, style, ...rest } = props;
  const rtl = isRTL(lang);
  const flat = StyleSheet.flatten(style) ?? {};
  return (
    <RNTextInput
      ref={ref}
      maxFontSizeMultiplier={1.3}
      {...rest}
      style={rtl && flat.writingDirection === undefined
        ? [style, { writingDirection: 'rtl' as const, textAlign: flat.textAlign ?? 'right' as const }]
        : style}
      placeholder={placeholder ? translate(lang, placeholder) : placeholder}
      accessibilityLabel={accessibilityLabel ? translate(lang, accessibilityLabel) : accessibilityLabel}
      accessibilityHint={accessibilityHint ? translate(lang, accessibilityHint) : accessibilityHint}
    />
  );
});
