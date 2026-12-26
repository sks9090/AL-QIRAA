import React, { memo, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { MosqueArtwork } from './MosqueArtwork';
import { Icon } from './ui';
import { PLAYLIST_PALETTES, type Playlist } from './playlists';
import { isSafeCoverUri } from './profilePhoto';

/**
 * A playlist's cover: the user's own picture when they chose one,
 * otherwise drawn artwork in the palette + icon they picked.
 * Never a broken image — a lost photo falls back to the artwork.
 */
export const PlaylistCover = memo(function PlaylistCover({ playlist, height, radius = 16 }: {
  playlist: Playlist; height: number; radius?: number;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [playlist.coverUri]);
  const palette = PLAYLIST_PALETTES[playlist.palette] ?? PLAYLIST_PALETTES[0];
  // Only an allowlisted local cover file is ever loaded: a tampered
  // stored URI (remote/data/traversal) falls back to drawn artwork
  // instead of being fetched. Memory-only cache so a removed cover
  // does not linger in the image disk cache.
  if (isSafeCoverUri(playlist.coverUri) && !broken) {
    return (
      <ExpoImage source={{ uri: playlist.coverUri }} cachePolicy="memory"
        recyclingKey={playlist.coverUri ?? playlist.id} onError={() => setBroken(true)}
        contentFit="cover" accessible={false}
        style={{ height, borderRadius: radius, backgroundColor: palette[1] }} />
    );
  }
  return (
    <View style={{ height, borderRadius: radius, overflow: 'hidden' }}>
      <LinearGradient colors={[palette[0], palette[1]]}
        start={{ x: 0, y: 0 }} end={{ x: 0.3, y: 1 }} style={{ flex: 1 }}>
        <MosqueArtwork palette={palette} seed={playlist.id} height={height} />
        <View style={{
          position: 'absolute', left: 0, right: 0, top: 0, bottom: 0,
          alignItems: 'center', justifyContent: 'center',
        }}>
          <Icon name={playlist.icon} size={Math.round(height * 0.3)}
            color={palette[2]} weight="semibold" solid />
        </View>
      </LinearGradient>
    </View>
  );
});
