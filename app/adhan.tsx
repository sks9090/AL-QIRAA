import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text } from '../src/TText';
import {
  Pressable, ScrollView, StyleSheet, Switch, View,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Slider from '@react-native-community/slider';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { useColors, useSettings } from '../src/store';
import {
  ADHAN_VOICES, adhanVoice, clampAdhanVolume, isAdhanVoiceId,
  type AdhanVoice, type AdhanVoiceId,
} from '../src/adhan';
import {
  adhanSoundAvailable, placeFromSettings, syncPrayerNotifications,
} from '../src/notifications';
import {
  activateLockScreen, claimAudio, deactivateLockScreen, ensurePlaybackAudioMode,
  forgetAudioClaims, killPlayer, nextAudioOwner, RECITATION_PLAYER_OPTIONS, tunePlayer,
} from '../src/playback';
import type { ObligatoryPrayer } from '../src/prayerCalc';
import {
  Group, GroupFootnote, Icon, IconTile, Row, ScreenSub, SectionHeader,
} from '../src/ui';
import { radius, space, type as typeScale } from '../src/theme';
import { consumeAutoplayIntent } from '../src/autoplayIntent';

/**
 * Adhan settings: voice, separate Fajr voice, per-prayer on/off,
 * volume, full-length preview. The alert sound itself is the
 * opening of the chosen recording (phones cap notification sounds
 * at 30 seconds, and Expo Go cannot bundle custom sounds — there
 * the system tone plays and tapping the alert lands here playing
 * the full adhan). Location/timezone changes reschedule alerts
 * with the same voices via syncPrayerNotifications.
 */

const PRAYERS: { name: ObligatoryPrayer; icon: string }[] = [
  { name: 'Fajr', icon: 'sunrise.fill' },
  { name: 'Dhuhr', icon: 'sun.max.fill' },
  { name: 'Asr', icon: 'sun.min.fill' },
  { name: 'Maghrib', icon: 'sunset.fill' },
  { name: 'Isha', icon: 'moon.stars.fill' },
];

const fmtTime = (sec: number) => {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
};

export default function Adhan() {
  const colors = useColors();
  const { settings, update } = useSettings();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ voice?: string; prayer?: string; autoplay?: string }>();
  const [playingId, setPlayingId] = useState<AdhanVoiceId | null>(null);
  const [elapsed, setElapsed] = useState(0);
  // Lazy: NO player exists until the user actually previews (or an
  // alert autoplay lands here). Previously every voice was created
  // on mount, decoding multi-MB files and janking screen entry for
  // a preview most visits never play. One player at a time; it is
  // kept after stop so replaying the same voice is instant, and
  // replaced (old one killed) when a different voice is previewed.
  const playerRef = useRef<AudioPlayer | null>(null);
  const playerVoiceRef = useRef<AdhanVoiceId | null>(null);
  const ownerRef = useRef(nextAudioOwner('adhan'));
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // Slider value lives locally while dragging: onValueChange used
  // to write settings (persist + re-render every subscriber) on
  // every step. Now dragging only moves local state + the live
  // player's volume; settings commit once on sliding-complete.
  const [volume, setVolume] = useState(() => clampAdhanVolume(settings.adhanVolume));
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const slidingRef = useRef(false);
  useEffect(() => {
    // Follow external changes (e.g. restored settings), never fight
    // the user's thumb mid-drag.
    if (!slidingRef.current) setVolume(clampAdhanVolume(settings.adhanVolume));
  }, [settings.adhanVolume]);

  const stop = useCallback(() => {
    // Pause and rewind, keep the created player for instant replay.
    deactivateLockScreen(playerRef.current);
    try { playerRef.current?.pause(); playerRef.current?.seekTo(0).catch(() => {}); } catch { /* noop */ }
    forgetAudioClaims({ owner: ownerRef.current });
    setPlayingId(null);
    setElapsed(0);
  }, []);
  useEffect(() => () => {
    stop();
    killPlayer(playerRef.current);
    playerRef.current = null;
    playerVoiceRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const play = useCallback((voice: AdhanVoice) => {
    stop();
    try {
      ensurePlaybackAudioMode(true).catch(() => {});
      let player = playerRef.current;
      if (!player || playerVoiceRef.current !== voice.id) {
        // First preview of this voice: create its player now.
        killPlayer(player);
        player = tunePlayer(createAudioPlayer(voice.full, RECITATION_PLAYER_OPTIONS));
        playerRef.current = player;
        playerVoiceRef.current = voice.id;
        const created = player;
        created.addListener('playbackStatusUpdate', (status: any) => {
          if (playerRef.current !== created) return;
          if (typeof status.currentTime === 'number') setElapsed(prev => (Math.floor(prev) === Math.floor(status.currentTime!) ? prev : status.currentTime!));
          if (status.didJustFinish || status.error) stop();
        });
      } else {
        player.seekTo(0).catch(() => {});
      }
      player.volume = clampAdhanVolume(volumeRef.current);
      setPlayingId(voice.id);
      claimAudio(() => {
        deactivateLockScreen(player); killPlayer(player);
        if (playerRef.current === player) {
          playerRef.current = null;
          playerVoiceRef.current = null;
          setPlayingId(null);
          setElapsed(0);
        }
      }, { owner: ownerRef.current, player });
      player.play();
      activateLockScreen(player, {
        title: `Adhan · ${voice.label}`, artist: 'ALQIRAA', albumTitle: 'ALQIRAA',
      });
    } catch { setPlayingId(null); }
  }, [stop]);

  // Tapping a prayer alert lands here with autoplay=1: play the full
  // adhan for that prayer straight away. The param alone is not
  // enough — any app/page can fire that deep link — so it is only
  // honoured with the in-memory intent the notification handler
  // recorded; otherwise this screen lands paused.
  const autoplayDone = useRef(false);
  useEffect(() => {
    if (autoplayDone.current || params.autoplay !== '1') return;
    autoplayDone.current = true;
    if (!consumeAutoplayIntent('adhan')) return;
    const voice = isAdhanVoiceId(params.voice)
      ? adhanVoice(params.voice)
      : adhanVoice(settingsRef.current.adhanVoice);
    play(voice);
  }, [params.autoplay, params.voice, play]);

  const apply = useCallback((patch: Partial<typeof settings>) => {
    const next = { ...settingsRef.current, ...patch };
    update(patch);
    syncPrayerNotifications(next, placeFromSettings(next), true).catch(() => {});
  }, [update]);

  const switchTrack = { false: colors.surface2, true: colors.primary };
  const realBuild = adhanSoundAvailable();

  const voiceRow = (voice: AdhanVoice, selected: boolean, onSelect: () => void, last: boolean) => {
    const playing = playingId === voice.id;
    return (
      <View key={voice.id} style={s.voiceRow}>
        <Pressable
          onPress={onSelect}
          accessibilityRole="radio"
          accessibilityState={{ selected }}
          accessibilityLabel={`${voice.label}. ${voice.subtitle}`}
          style={({ pressed }) => [s.voiceMain, pressed && { backgroundColor: colors.pressed }]}>
          <IconTile icon="speaker.wave.2.fill" size={38} />
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text }]}>
              {voice.label}
            </Text>
            <Text maxFontSizeMultiplier={1.6} style={[s.rowSub, { color: colors.muted }]}>
              {playing ? `Playing · ${fmtTime(elapsed)} / ${voice.durationLabel}` : voice.subtitle}
            </Text>
          </View>
          {selected && <Icon name="checkmark" size={17} color={colors.primary} weight="bold" />}
        </Pressable>
        <Pressable
          onPress={() => (playing ? stop() : play(voice))}
          accessibilityRole="button"
          accessibilityLabel={playing ? `Stop ${voice.label} adhan` : `Play full ${voice.label} adhan`}
          style={[s.playBtn, { backgroundColor: playing ? colors.primary : colors.primarySoft }]}>
          <Icon name={playing ? 'stop.fill' : 'play.fill'} size={16}
            color={playing ? colors.onPrimary : colors.primary} weight="bold" />
        </Pressable>
        {!last && (
          <View pointerEvents="none" style={[s.separator, { backgroundColor: colors.separator }]} />
        )}
      </View>
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: space.md, paddingBottom: insets.bottom + 148 }}>
      <ScreenSub text="The call to prayer, in the voice you love" />

      <SectionHeader grouped title="Adhan" />
      <Group>
        <Row icon="speaker.wave.2.fill" title="Play the adhan at prayer time"
          subtitle={settings.adhanEnabled
            ? 'Your chosen voice sounds for each prayer below'
            : 'Off — prayer alerts use your phone’s tone'}
          right={
            <Switch value={settings.adhanEnabled}
              onValueChange={on => apply({ adhanEnabled: on })}
              trackColor={switchTrack}
              accessibilityLabel="Play the adhan at prayer time" />
          } />
        <View style={s.volumeBlock}>
          <View style={s.volumeHead}>
            <IconTile icon="speaker.wave.2.fill" size={38} />
            <Text maxFontSizeMultiplier={1.6} style={[s.rowTitle, { color: colors.text, flex: 1 }]}>
              Adhan volume
            </Text>
            <Text maxFontSizeMultiplier={1.6} style={[s.rowSub, { color: colors.muted }]}>
              {Math.round(volume * 100)}%
            </Text>
          </View>
          <Slider
            value={volume}
            minimumValue={0} maximumValue={1} step={0.05}
            minimumTrackTintColor={colors.primary}
            maximumTrackTintColor={colors.surface2}
            thumbTintColor={colors.primary}
            accessibilityLabel="Adhan volume"
            onSlidingStart={() => { slidingRef.current = true; }}
            onValueChange={v => {
              const next = clampAdhanVolume(v);
              volumeRef.current = next;
              setVolume(next);
              if (playerRef.current) playerRef.current.volume = next;
            }}
            onSlidingComplete={v => {
              slidingRef.current = false;
              const next = clampAdhanVolume(v);
              volumeRef.current = next;
              setVolume(next);
              if (playerRef.current) playerRef.current.volume = next;
              update({ adhanVolume: next });
            }} />
        </View>
      </Group>
      <GroupFootnote>
        Volume applies to the adhan playing in the app. The alert sound itself
        follows your phone’s notification volume, like every app.
      </GroupFootnote>

      <SectionHeader grouped title="Voice" />
      <Group>
        {ADHAN_VOICES.map((voice, i) => voiceRow(
          voice,
          settings.adhanVoice === voice.id,
          () => apply({ adhanVoice: voice.id, adhanEnabled: true }),
          i === ADHAN_VOICES.length - 1,
        ))}
      </Group>
      <GroupFootnote>
        Tap a voice to choose it, tap play to hear the full adhan. Every
        recording is shared freely by its maker — credits are in
        More → Credits &amp; Licences.
      </GroupFootnote>

      <SectionHeader grouped title="Fajr voice" />
      <Group>
        <Row icon="sunrise.fill" title="Same as other prayers"
          subtitle="One voice all day"
          right={settings.adhanFajrVoice === 'same'
            ? <Icon name="checkmark" size={17} color={colors.primary} weight="bold" /> : undefined}
          onPress={() => apply({ adhanFajrVoice: 'same' })} />
        {ADHAN_VOICES.map((voice, i) => voiceRow(
          voice,
          settings.adhanFajrVoice === voice.id,
          () => apply({ adhanFajrVoice: voice.id, adhanEnabled: true }),
          i === ADHAN_VOICES.length - 1,
        ))}
      </Group>
      <GroupFootnote>
        Fajr can have its own dawn voice — the Malmö recording includes
        “as-salatu khayrun min an-nawm” (prayer is better than sleep).
      </GroupFootnote>

      <SectionHeader grouped title="Each prayer" />
      <Group>
        {PRAYERS.map(({ name, icon }, i) => (
          <Row key={name} icon={icon} title={name}
            subtitle={!settings.adhanEnabled
              ? 'Adhan is off above'
              : settings.prayerSounds[name] === 'adhan'
                ? `Adhan · ${name === 'Fajr' && settings.adhanFajrVoice !== 'same'
                  ? adhanVoice(settings.adhanFajrVoice).label
                  : adhanVoice(settings.adhanVoice).label}`
                : 'Phone tone instead of the adhan'}
            last={i === PRAYERS.length - 1}
            right={
              <Switch
                value={settings.adhanEnabled && settings.prayerSounds[name] === 'adhan'}
                disabled={!settings.adhanEnabled}
                onValueChange={on => apply({
                  prayerSounds: { ...settings.prayerSounds, [name]: on ? 'adhan' : 'default' },
                })}
                trackColor={switchTrack}
                accessibilityLabel={`${name} adhan`} />
            } />
        ))}
      </Group>
      <GroupFootnote>
        {realBuild
          ? 'At prayer time your phone plays the opening of the adhan (phones limit alert sounds to 30 seconds). Tap the alert to hear the full adhan here.'
          : 'At prayer time the alert plays your phone’s tone. Tap the alert and the full adhan plays here.'}
        {' '}Alerts follow your saved place in its local time, and update
        when you travel or change voice.
      </GroupFootnote>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  voiceRow: { flexDirection: 'row', alignItems: 'center', paddingRight: space.lg },
  voiceMain: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md,
    paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 62,
  },
  playBtn: {
    width: 40, height: 40, borderRadius: radius.pill,
    alignItems: 'center', justifyContent: 'center',
  },
  separator: {
    position: 'absolute', left: 66, right: 0, bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  rowTitle: { ...typeScale.body, fontWeight: '600' },
  rowSub: { ...typeScale.caption, marginTop: 1 },
  volumeBlock: { paddingHorizontal: space.lg, paddingVertical: space.md },
  volumeHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
