import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text, TextInput } from '../src/TText';
import { Alert } from '../src/alert';
import {
  Platform, Pressable, ScrollView, StyleSheet, Switch, View,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors, useSettings } from '../src/store';
import {
  loadReminders, placeFromSettings, requestNotificationPermission,
  saveReminders, syncPrayerNotifications,
} from '../src/notifications';
import {
  newReminder, reminderSummary, MAX_REMINDERS,
  type Reminder, type ReminderPrayer, type ReminderRepeat,
} from '../src/reminders';
import {
  Chip, EmptyState, FadeIn, Group, GroupFootnote, haptic, Icon, IconTile,
  PrimaryButton, ScreenSub, SectionHeader, Segmented,
} from '../src/ui';
import { radius, space, type as typeScale } from '../src/theme';

/**
 * My reminders — the user's own, by clock or by prayer.
 * Prayer-relative reminders ("10 min before Fajr") move with the sun,
 * season, method and location because scheduling re-derives them
 * from prayer times on every reschedule. Clock reminders use the
 * saved place's timezone. Everything is a real local notification;
 * prayer alerts + reminders share iOS's pending limit (soonest 60
 * scheduled, topped up on app open) — the footnote says so honestly.
 */

const PRAYERS: ReminderPrayer[] = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const OFFSETS = [-30, -15, -10, -5, 0, 5, 10, 15, 30, 60];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const PRESETS: { label: string; icon: string; make: () => Partial<Reminder> }[] = [
  {
    label: 'Morning adhkar', icon: 'sunrise.fill',
    make: () => ({ title: 'Morning adhkar', kind: 'prayer', prayer: 'Fajr', offsetMinutes: 10, repeat: 'daily' }),
  },
  {
    label: 'Evening adhkar', icon: 'sunset.fill',
    make: () => ({ title: 'Evening adhkar', kind: 'prayer', prayer: 'Asr', offsetMinutes: 10, repeat: 'daily' }),
  },
  {
    label: 'Quran goal', icon: 'book.fill',
    make: () => ({ title: 'Read Quran', kind: 'clock', hour: 20, minute: 0, repeat: 'daily' }),
  },
  {
    label: 'Surah Al-Kahf', icon: 'calendar',
    make: () => ({ title: 'Surah Al-Kahf', kind: 'clock', hour: 9, minute: 0, repeat: 'weekly', days: [5] }),
  },
  {
    label: 'Before Fajr', icon: 'moon.stars.fill',
    make: () => ({ title: 'Wake for Fajr', kind: 'prayer', prayer: 'Fajr', offsetMinutes: -15, repeat: 'daily' }),
  },
];

export default function Reminders() {
  const colors = useColors();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<Reminder | null>(null);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Latest list, synchronously: rapid toggles/deletes compute from
  // this, not a render closure that may not have caught up.
  const remindersRef = useRef<Reminder[]>([]);
  const persistSeqRef = useRef(0);

  useEffect(() => {
    loadReminders().then(r => {
      remindersRef.current = r;
      setReminders(r);
      setLoaded(true);
    }).catch(() => setLoaded(true));
  }, []);

  // Optimistic: paint `next` NOW (switch flips, row appears/vanishes
  // in the same frame as the tap), then persist + reschedule in the
  // background. Previously the UI waited on saveReminders — and
  // saveDraft on the full notification reschedule — before moving.
  const persist = useCallback(async (next: Reminder[], askPermission = false) => {
    const seq = ++persistSeqRef.current;
    remindersRef.current = next;
    setReminders(next);
    const clean = await saveReminders(next);
    // Reconcile with the sanitised list only if nothing newer has
    // painted since — a stale save resolving late must not revert
    // a toggle/delete the user already sees.
    if (seq === persistSeqRef.current) {
      remindersRef.current = clean;
      setReminders(clean);
    }
    if (askPermission && clean.some(r => r.enabled)) {
      const granted = await requestNotificationPermission();
      if (!granted) {
        if (seq === persistSeqRef.current) {
          setNotice('Reminders are saved, but notifications are off for ALQIRAA — allow them in your phone settings to hear them.');
        }
        return clean;
      }
    }
    if (seq === persistSeqRef.current) setNotice(null);
    await syncPrayerNotifications(settings, placeFromSettings(settings), true).catch(() => {});
    return clean;
  }, [settings]);

  const openDraft = (r: Reminder) => {
    setDraft(r);
    setShowTimePicker(false);
    haptic('selection');
  };

  const saveDraft = () => {
    if (!draft) return;
    const title = draft.title.trim();
    if (!title) {
      Alert.alert('Give it a name', 'A short title like “Morning adhkar” is what the notification will say.');
      return;
    }
    const hour = draft.hour;
    const minute = draft.minute;
    if (draft.repeat === 'weekly' && draft.days.length === 0) {
      Alert.alert('Pick a day', 'Choose at least one day of the week.');
      return;
    }
    const saved = { ...draft, title, hour, minute };
    const current = remindersRef.current;
    const exists = current.some(r => r.id === saved.id);
    if (!exists && current.length >= MAX_REMINDERS) {
      Alert.alert('Reminder limit', `You can keep up to ${MAX_REMINDERS} reminders. Delete one to add another.`);
      return;
    }
    // Close the editor and show the saved row immediately; storage
    // + rescheduling finish behind it (persist paints first).
    setDraft(null);
    haptic('success');
    void persist(
      exists ? current.map(r => (r.id === saved.id ? saved : r)) : [...current, saved],
      saved.enabled,
    );
  };

  const toggle = (r: Reminder, on: boolean) => {
    haptic('selection');
    void persist(remindersRef.current.map(x => (x.id === r.id ? { ...x, enabled: on } : x)), on);
  };

  const remove = (r: Reminder) => {
    Alert.alert('Delete reminder?', `“${r.title}” will stop reminding you.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: () => { void persist(remindersRef.current.filter(x => x.id !== r.id)); },
      },
    ]);
  };


  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 4, paddingBottom: insets.bottom + 148 }}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets>
      <ScreenSub text="Your own reminders — by the clock, or tied to a prayer so they move with the sun and your location." />

      {!!notice && (
        <FadeIn style={{ marginTop: space.md }}>
          <Group>
            <View style={s.noticeRow}>
              <IconTile icon="bell.slash.fill" size={36} />
              <Text maxFontSizeMultiplier={1.6} style={[s.noticeText, { color: colors.text }]}>
                {notice}
              </Text>
            </View>
          </Group>
        </FadeIn>
      )}

      {!draft && (
        <>
          <FadeIn style={{ marginTop: space.md }}>
            <SectionHeader grouped title="Quick add" />
            <View style={s.presetWrap}>
              {PRESETS.map(p => (
                <Chip key={p.label} label={p.label}
                  onPress={() => openDraft(newReminder(p.make()))} />
              ))}
              <Chip label="＋ Custom" onPress={() => openDraft(newReminder())} />
            </View>
          </FadeIn>

          <FadeIn delay={60} style={{ marginTop: space.xl }}>
            <SectionHeader grouped title="Your reminders" />
            {loaded && reminders.length === 0 ? (
              <EmptyState icon="bell.badge.fill" title="No reminders yet"
                message="Tap a quick add above — morning adhkar after Fajr, a nightly Quran goal, Al-Kahf on Fridays — or make your own."
                actionLabel="Create a reminder"
                onAction={() => openDraft(newReminder())} />
            ) : (
              <Group>
                {reminders.map((r, i) => (
                  <View key={r.id} style={[s.row, i < reminders.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                  }]}>
                    <Pressable style={s.rowMain} onPress={() => openDraft(r)}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit reminder ${r.title}, ${reminderSummary(r)}`}>
                      <IconTile icon={r.kind === 'prayer' ? 'moon.stars.fill' : 'clock.fill'} size={38} />
                      <View style={{ flex: 1 }}>
                        <Text maxFontSizeMultiplier={1.6} numberOfLines={1}
                          style={[s.rowTitle, { color: colors.text, opacity: r.enabled ? 1 : 0.45 }]}>
                          {r.title}
                        </Text>
                        <Text maxFontSizeMultiplier={1.6} numberOfLines={1}
                          style={[s.rowSub, { color: colors.muted }]}>
                          {reminderSummary(r)}
                        </Text>
                      </View>
                    </Pressable>
                    <Switch value={r.enabled} onValueChange={on => toggle(r, on)}
                      trackColor={{ true: colors.primary, false: colors.surface2 }}
                      ios_backgroundColor={colors.surface2}
                      accessibilityLabel={`${r.title} reminder`} />
                    <Pressable onPress={() => remove(r)} hitSlop={8}
                      accessibilityRole="button" accessibilityLabel={`Delete ${r.title}`}
                      style={({ pressed }) => [s.deleteBtn, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                      <Icon name="trash" size={17} color={colors.danger} />
                    </Pressable>
                  </View>
                ))}
              </Group>
            )}
            <GroupFootnote>
              {`Clock reminders use your local time (${settings.city}${settings.country ? `, ${settings.country}` : ''}). Prayer reminders follow its prayer times wherever you go. iOS keeps a limited number of pending notifications, so ALQIRAA schedules the soonest ones across prayer alerts and your reminders together, and tops them up whenever you open the app.`}
            </GroupFootnote>
          </FadeIn>
        </>
      )}

      {draft && (
        <FadeIn style={{ marginTop: space.md }}>
          <SectionHeader grouped title={reminders.some(r => r.id === draft.id) ? 'Edit reminder' : 'New reminder'} />
          <Group>
            <View style={[s.fieldRow, {
              borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
            }]}>
              <IconTile icon="bell.badge.fill" size={36} />
              <TextInput value={draft.title} maxLength={80}
                onChangeText={t => setDraft({ ...draft, title: t })}
                placeholder="Reminder title" placeholderTextColor={colors.muted}
                accessibilityLabel="Reminder title" returnKeyType="done"
                style={[s.input, { color: colors.text }]} />
            </View>
            <View style={[s.fieldRow, {
              borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
            }]}>
              <IconTile icon="note.text" size={36} />
              <TextInput value={draft.note ?? ''} maxLength={160}
                onChangeText={t => setDraft({ ...draft, note: t })}
                placeholder="Note (optional)" placeholderTextColor={colors.muted}
                accessibilityLabel="Reminder note" returnKeyType="done"
                style={[s.input, { color: colors.text }]} />
            </View>
            <View style={s.segmentWrap}>
              <Segmented
                options={[
                  { key: 'prayer' as const, label: 'By prayer' },
                  { key: 'clock' as const, label: 'By clock' },
                ]}
                value={draft.kind}
                onChange={kind => setDraft({ ...draft, kind })} />
            </View>
          </Group>

          {draft.kind === 'prayer' ? (
            <>
              <SectionHeader grouped title="Prayer" />
              <View style={s.presetWrap}>
                {PRAYERS.map(p => (
                  <Chip key={p} label={p} active={draft.prayer === p}
                    onPress={() => setDraft({ ...draft, prayer: p })} />
                ))}
              </View>
              <SectionHeader grouped title="When" />
              <View style={s.presetWrap}>
                {OFFSETS.map(o => (
                  <Chip key={o}
                    label={o === 0 ? 'At prayer' : o < 0 ? `${-o} min before` : `${o} min after`}
                    active={draft.offsetMinutes === o}
                    onPress={() => setDraft({ ...draft, offsetMinutes: o })} />
                ))}
              </View>
            </>
          ) : (
            <>
              <SectionHeader grouped title="Time (local time)" />
              <Group>
                <Pressable onPress={() => setShowTimePicker(true)}
                  accessibilityRole="button" accessibilityLabel="Choose reminder time"
                  style={({ pressed }) => [s.fieldRow, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
                  <IconTile icon="clock.fill" size={36} />
                  <Text maxFontSizeMultiplier={1.6} style={[s.timeValue, { color: colors.text }]}>
                    {`${String(draft.hour).padStart(2, '0')}:${String(draft.minute).padStart(2, '0')}`}
                  </Text>
                  <Text maxFontSizeMultiplier={1.6} style={[s.timeHint, { color: colors.muted }]}>
                    Tap to choose any minute
                  </Text>
                </Pressable>
                {(showTimePicker || Platform.OS === 'ios') && (
                  <DateTimePicker
                    value={(() => { const d = new Date(); d.setHours(draft.hour, draft.minute, 0, 0); return d; })()}
                    mode="time"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    minuteInterval={1}
                    onChange={(event, date) => {
                      if (Platform.OS !== 'ios') setShowTimePicker(false);
                      if (event.type === 'set' && date) {
                        setDraft({ ...draft, hour: date.getHours(), minute: date.getMinutes() });
                      }
                    }}
                  />
                )}
              </Group>
            </>
          )}

          <SectionHeader grouped title="Repeat" />
          <View style={s.presetWrap}>
            {([
              ['daily', 'Every day'], ['weekdays', 'Weekdays'], ['weekly', 'Weekly'],
            ] as [ReminderRepeat, string][]).map(([key, label]) => (
              <Chip key={key} label={label} active={draft.repeat === key}
                onPress={() => setDraft({ ...draft, repeat: key })} />
            ))}
          </View>
          {draft.repeat === 'weekly' && (
            <View style={[s.presetWrap, { marginTop: space.md }]}>
              {DAY_SHORT.map((label, day) => (
                <Chip key={label} label={label} active={draft.days.includes(day)}
                  onPress={() => setDraft({
                    ...draft,
                    days: draft.days.includes(day)
                      ? draft.days.filter(d => d !== day)
                      : [...draft.days, day].sort(),
                  })} />
              ))}
            </View>
          )}

          <View style={{ marginHorizontal: space.gutter, marginTop: space.xl, gap: space.md }}>
            <PrimaryButton label="Save reminder" icon="checkmark" onPress={saveDraft} />
            <Pressable onPress={() => setDraft(null)} accessibilityRole="button"
              style={({ pressed }) => [s.cancelBtn, pressed && { backgroundColor: 'rgba(127,127,127,0.16)' }]}>
              <Text style={[s.cancelText, { color: colors.primary }]}>Cancel</Text>
            </Pressable>
          </View>
          <GroupFootnote>
            {reminderSummary({ ...draft, title: draft.title || 'Reminder' })}
            {' — scheduled on this phone, no account needed.'}
          </GroupFootnote>
        </FadeIn>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  presetWrap: {
    flexDirection: 'row', flexWrap: 'wrap', gap: space.md,
    paddingHorizontal: space.gutter,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 64,
  },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowTitle: { fontSize: 16, fontWeight: '600', letterSpacing: -0.2 },
  rowSub: { ...typeScale.footnote, marginTop: 2 },
  deleteBtn: { padding: space.sm },
  noticeRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.md,
  },
  noticeText: { flex: 1, fontSize: 14, lineHeight: 20 },
  fieldRow: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 60,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: space.sm },
  segmentWrap: { paddingHorizontal: space.lg, paddingVertical: space.md },
  timeValue: { fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  timeHint: { flex: 1, fontSize: 14, textAlign: 'right' },
  cancelBtn: { alignItems: 'center', paddingVertical: space.md, borderRadius: radius.lg },
  cancelText: { fontSize: 16, fontWeight: '600' },
});
