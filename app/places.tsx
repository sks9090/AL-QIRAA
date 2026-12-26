import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, TextInput } from '../src/TText';
import { Alert } from '../src/alert';
import {
  ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { useColors, useSettings } from '../src/store';
import { detectPlace, geocodeCity, placeSettingsPatch } from '../src/location';
import { isValidCoords } from '../src/prayerCalc';
import { friendlyMessage, withTimeout } from '../src/net';
import {
  fetchNearbyPlaces, formatDistance, mapsUrl,
  type NearbyPlace, type PlaceKind,
} from '../src/places';
import {
  Chip, EmptyState, ErrorBox, FadeIn, Group, haptic, Icon, PressScale,
  ScreenSub, Segmented, SkeletonRows,
} from '../src/ui';
import { radius, space, type as typeScale } from '../src/theme';

/**
 * Mosques & halal food nearby. Free community map data (see
 * src/places.ts) — the copy here is honest about what that means:
 * listings can be missing or out of date, and a halal tag is a
 * community report, not a certification. Nothing is searched
 * until the user asks, the centre is rounded before it leaves
 * the phone, and results are cached for a day.
 */

type Centre = { latitude: number; longitude: number; label: string };

/**
 * Community map data is untrusted: a phone tag must reduce to one
 * plain dialable number (+ then 7–15 digits) before it can reach
 * tel:. Extensions, second numbers, letters and premium-format
 * tricks are rejected, not dialled.
 */
function callablePhone(raw: string | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(';')[0].trim();
  const stripped = first.replace(/[\s().-]/g, '').replace(/^00/, '+');
  return /^\+?\d{7,15}$/.test(stripped) ? stripped : null;
}

const RADII = [
  { m: 2000, label: '2 km' },
  { m: 5000, label: '5 km' },
  { m: 10000, label: '10 km' },
];

export default function Places() {
  const colors = useColors();
  const { settings, update } = useSettings();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<PlaceKind>('mosque');
  const [radiusM, setRadiusM] = useState(5000);
  const [centre, setCentre] = useState<Centre | null>(() => {
    const c = { latitude: settings.latitude ?? NaN, longitude: settings.longitude ?? NaN };
    // GPS or manual city: stored coords are the saved place either way.
    return isValidCoords(c)
      ? { ...c, label: settings.city || 'Your location' }
      : null;
  });
  const [places, setPlaces] = useState<NearbyPlace[] | null>(null);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cityQuery, setCityQuery] = useState('');
  const [searchingCity, setSearchingCity] = useState(false);
  const loadGen = useRef(0);

  const load = useCallback(async (c: Centre, k: PlaceKind, r: number) => {
    const gen = ++loadGen.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchNearbyPlaces(c, k, r);
      if (loadGen.current !== gen) return;
      setPlaces(result.places);
      setStale(result.stale);
    } catch (e) {
      if (loadGen.current !== gen) return;
      setPlaces(null);
      setStale(false);
      setError(friendlyMessage(e,
        'Nearby places could not load just now. Check your connection and try again in a moment.'));
    } finally {
      if (loadGen.current === gen) setLoading(false);
    }
  }, []);

  // Settings hydrate after first render; pick up a synced location
  // then too, unless the user has already chosen a centre.
  useEffect(() => {
    if (centre) return;
    const c = { latitude: settings.latitude ?? NaN, longitude: settings.longitude ?? NaN };
    if (isValidCoords(c)) {
      setCentre({ ...c, label: settings.city || 'Your location' });
    }
  }, [centre, settings.useLocation, settings.latitude, settings.longitude, settings.city]);

  // Search as soon as we have a centre, and whenever the user
  // changes what/where/how far. Cached areas return instantly.
  useEffect(() => {
    if (centre) load(centre, kind, radiusM);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centre, kind, radiusM]);

  const useMyLocation = useCallback(async () => {
    if (locating) return;
    setLocating(true);
    setNotice(null);
    try {
      const place = await detectPlace(true);
      if (!place) {
        setNotice('Location is off or unavailable. You can allow it in your phone settings, or search a city below instead — both work.');
        return;
      }
      // Same contract as More: a synced location also drives
      // prayer times, so store it the same way.
      update(placeSettingsPatch(place, settings, true));
      haptic('success');
      setCentre({
        latitude: place.latitude, longitude: place.longitude,
        label: place.city || 'Your location',
      });
    } finally {
      setLocating(false);
    }
  }, [locating, update]);

  const searchCity = useCallback(async () => {
    const q = cityQuery.trim();
    if (!q || searchingCity) return;
    setSearchingCity(true);
    setNotice(null);
    try {
      // The phone's own geocoder — free, no key, worldwide.
      const hit = await geocodeCity(q, '');
      if (!hit) {
        setNotice(`We could not find “${q}”. Try adding the country, like “${q}, Ireland”.`);
        return;
      }
      haptic('success');
      // A searched city is for this look-up only; it does not
      // overwrite the saved prayer location.
      setCentre({ latitude: hit.latitude, longitude: hit.longitude, label: [hit.city, hit.country].filter(Boolean).join(', ') || q });
    } catch {
      setNotice('City search could not run just now — you may be offline. Try again in a moment.');
    } finally {
      setSearchingCity(false);
    }
  }, [cityQuery, searchingCity]);

  const openMaps = useCallback((place: NearbyPlace) => {
    Linking.openURL(mapsUrl(place)).catch(() => {
      setNotice('Maps could not open on this phone. The address above still works in any maps app.');
    });
  }, []);

  // Confirm before dialling, showing the exact sanitized number:
  // the tag came from community data, not from the user.
  const confirmCall = useCallback((place: NearbyPlace) => {
    const number = callablePhone(place.phone);
    if (!number) return;
    Alert.alert('Call', number, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Call',
        onPress: () => { Linking.openURL(`tel:${number}`).catch(() => {}); },
      },
    ]);
  }, []);

  const kindLabel = kind === 'mosque' ? 'mosques' : 'halal places';
  const summary = useMemo(() => {
    if (!centre || places === null) return null;
    if (places.length === 0) return null;
    return `${places.length} ${kindLabel} near ${centre.label}, nearest first`;
  }, [centre, places, kindLabel]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: 4, paddingBottom: insets.bottom + 148 }}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets>
      <ScreenSub text="Find a masjid for prayer, or somewhere halal to eat, wherever you are." />

      <FadeIn style={{ marginTop: space.md }}>
        <Segmented
          options={[
            { key: 'mosque' as const, label: 'Mosques' },
            { key: 'halal' as const, label: 'Halal food' },
          ]}
          value={kind}
          onChange={setKind} />
        <View style={s.radiusRow}>
          <Text maxFontSizeMultiplier={1.6} style={[s.radiusLabel, { color: colors.muted }]}>
            Within
          </Text>
          {RADII.map(r => (
            <Chip key={r.m} label={r.label} active={radiusM === r.m}
              accessibilityLabel={`Search within ${r.label}`}
              onPress={() => setRadiusM(r.m)} />
          ))}
          {!!centre && (
            <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
              style={[s.centreLabel, { color: colors.muted }]}>
              of {centre.label}
            </Text>
          )}
        </View>
      </FadeIn>

      {/* Where to search from */}
      <FadeIn>
        <Group style={{ marginTop: space.xl }}>
          <Pressable onPress={useMyLocation} disabled={locating}
            accessibilityRole="button" accessibilityLabel="Use my location"
            accessibilityState={{ disabled: locating, busy: locating }}
            style={({ pressed }) => [s.actionRow, pressed && { backgroundColor: colors.pressed },
              { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator }]}>
            <View style={[s.actionIcon, { backgroundColor: '#0B6B4F' }]}>
              <Icon name="location.fill" size={21} color="#FFFFFF" weight="medium" />
            </View>
            <View style={{ flex: 1 }}>
              <Text maxFontSizeMultiplier={1.6} style={[s.actionTitle, { color: colors.text }]}>
                Use my location
              </Text>
              <Text maxFontSizeMultiplier={1.6} style={[s.actionSub, { color: colors.muted }]}>
                Rounded to about 100 m before searching — never tracked
              </Text>
            </View>
            {locating
              ? <ActivityIndicator color={colors.primary} />
              : <Icon name="chevron.right" size={12} color={colors.muted} weight="semibold" />}
          </Pressable>
          <View style={s.cityRow}>
            <View style={[s.actionIcon, { backgroundColor: '#9A7B2D' }]}>
              <Icon name="magnifyingglass" size={21} color="#FFFFFF" weight="medium" />
            </View>
            <TextInput value={cityQuery} onChangeText={setCityQuery}
              placeholder="Or search a city…" placeholderTextColor={colors.muted}
              accessibilityLabel="City to search near"
              autoCapitalize="words" autoCorrect={false} returnKeyType="search"
              onSubmitEditing={searchCity}
              style={[s.cityInput, { color: colors.text }]} />
            <PressScale onPress={searchCity} disabled={!cityQuery.trim() || searchingCity}
              accessibilityLabel="Search this city"
              style={[s.cityButton, { backgroundColor: colors.primary }]}>
              {searchingCity
                ? <ActivityIndicator color={colors.onPrimary} size="small" />
                : <Text style={[s.cityButtonLabel, { color: colors.onPrimary }]}>Search</Text>}
            </PressScale>
          </View>
        </Group>
        {!!notice && (
          <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.6}
            style={[s.caption, { color: colors.muted }]}>{notice}</Text>
        )}
      </FadeIn>

      {/* Results */}
      <FadeIn style={{ marginTop: space.xxl }}>
        {!centre && !loading ? (
          <EmptyState icon="mappin.and.ellipse"
            title="Where shall we look?"
            message="Use your location, or search any city — handy when travelling. Listings come from community map data, so they are free for everyone, forever." />
        ) : loading && places === null ? (
          <>
            <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.6}
              style={[s.caption, { color: colors.muted, marginTop: 0 }]}>
              Searching near {centre?.label} — the first search in an area can take
              a little while; after that, results are saved on your phone for a day.
            </Text>
            <View style={{ marginTop: space.md }}>
              <SkeletonRows count={5} />
            </View>
          </>
        ) : error ? (
          <ErrorBox title="Couldn’t load nearby places" message={error}
            onRetry={centre ? () => load(centre, kind, radiusM) : undefined} />
        ) : places !== null && places.length === 0 ? (
          <EmptyState icon={kind === 'mosque' ? 'building.columns.fill' : 'fork.knife'}
            title={`No ${kindLabel} listed nearby`}
            message={kind === 'mosque'
              ? 'That does not mean there is no masjid — community map data is patchy in smaller towns. Try a wider radius, or search the nearest bigger city.'
              : 'Halal listings depend on places being tagged as halal in community map data, and many are not yet. Try a wider radius — and always confirm halal status with the restaurant itself.'}
            actionLabel={radiusM < 10000 ? 'Search wider (10 km)' : undefined}
            onAction={radiusM < 10000 ? () => setRadiusM(10000) : undefined} />
        ) : places !== null ? (
          <>
            {!!summary && (
              <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.6}
                style={[s.caption, { color: colors.muted, marginTop: 0 }]}>
                {summary}{stale ? ' · showing saved results — you appear to be offline' : ''}
                {loading ? ' · updating…' : ''}
              </Text>
            )}
            <Group style={{ marginTop: space.lg }}>
              {places.map((place, i) => (
                <View key={place.id} style={[s.placeRow,
                  i < places.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: colors.separator,
                  }]}>
                  <View style={[s.placeIcon,
                    { backgroundColor: kind === 'mosque' ? '#0B6B4F' : '#9A3412' }]}>
                    <Icon name={kind === 'mosque' ? 'building.columns.fill' : 'fork.knife'}
                      size={22} color="#FFFFFF" weight="medium" />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text maxFontSizeMultiplier={1.6} numberOfLines={2}
                      style={[s.placeName, { color: colors.text }]}>{place.name}</Text>
                    <Text maxFontSizeMultiplier={1.6} numberOfLines={2}
                      style={[s.placeSub, { color: colors.muted }]}>
                      {[formatDistance(place.distanceKm), place.category,
                        place.cuisine, place.address].filter(Boolean).join(' · ')}
                    </Text>
                    {!!place.openingHours && (
                      <Text maxFontSizeMultiplier={1.4} numberOfLines={1}
                        style={[s.placeSub, { color: colors.muted }]}>
                        Hours: {place.openingHours}
                      </Text>
                    )}
                    <View style={s.placeActions}>
                      <PressScale onPress={() => openMaps(place)}
                        accessibilityLabel={`Directions to ${place.name}`}
                        style={[s.smallButton, { backgroundColor: colors.primary }]}>
                        <Icon name="location.north.fill" size={13} color={colors.onPrimary} weight="semibold" />
                        <Text style={[s.smallButtonLabel, { color: colors.onPrimary }]}>Directions</Text>
                      </PressScale>
                      {!!callablePhone(place.phone) && (
                        <PressScale
                          onPress={() => confirmCall(place)}
                          accessibilityLabel={`Call ${place.name}`}
                          style={[s.smallButton, { backgroundColor: colors.primarySoft }]}>
                          <Text style={[s.smallButtonLabel, { color: colors.primary }]}>Call</Text>
                        </PressScale>
                      )}
                    </View>
                  </View>
                </View>
              ))}
            </Group>
            <Text maxFontSizeMultiplier={1.6} style={[s.caption, { color: colors.muted }]}>
              {kind === 'halal'
                ? 'Halal listings are community-reported, not a certification — please confirm with the restaurant before ordering. Distances are straight-line; directions open in your maps app.'
                : 'Listings come from community map data and can be missing or out of date. Distances are straight-line; directions open in your maps app.'}
            </Text>
          </>
        ) : null}
      </FadeIn>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  caption: {
    paddingHorizontal: space.gutter, marginTop: 12,
    ...typeScale.footnote, lineHeight: 19,
  },
  radiusRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: space.gutter, marginTop: space.lg,
  },
  radiusLabel: { ...typeScale.subhead, fontWeight: '600' },
  centreLabel: { flex: 1, textAlign: 'right', ...typeScale.footnote },
  actionRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingHorizontal: 18, paddingVertical: 16, minHeight: 76,
  },
  actionIcon: {
    width: 44, height: 44, borderRadius: 13,
    alignItems: 'center', justifyContent: 'center',
  },
  actionTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.2 },
  actionSub: { fontSize: 14, lineHeight: 19, marginTop: 2 },
  cityRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingHorizontal: 18, paddingVertical: 14, minHeight: 76,
  },
  cityInput: { flex: 1, fontSize: 16, paddingVertical: 10, minHeight: 44 },
  cityButton: {
    minHeight: 48, minWidth: 84, borderRadius: radius.md,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16,
  },
  cityButtonLabel: { fontSize: 15, fontWeight: '600' },
  placeRow: {
    flexDirection: 'row', gap: 14, paddingHorizontal: 18, paddingVertical: 18,
  },
  placeIcon: {
    width: 46, height: 46, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
  },
  placeName: { fontSize: 17, fontWeight: '600', letterSpacing: -0.2, lineHeight: 22 },
  placeSub: { fontSize: 14, lineHeight: 19, marginTop: 3 },
  placeActions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  smallButton: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    minHeight: 44, borderRadius: radius.pill, paddingHorizontal: 18,
  },
  smallButtonLabel: { fontSize: 14, fontWeight: '600' },
});
