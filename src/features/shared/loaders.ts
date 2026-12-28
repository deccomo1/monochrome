import { getAlbum } from '@/engine/api/catalog';
import { resolveLocalTracks } from '@/engine/local/playlists';
import { refreshSmartPlaylist } from '@/engine/smartplaylists/refresh';
import { getPlaylist } from '@/engine/storage/playlists';
import type { Album, Track, UserPlaylist } from '@/engine/types';

export const loadAlbumTracks = async (album: Pick<Album, 'id'>): Promise<Track[]> => (await getAlbum(album.id)).tracks;

export const loadUserPlaylistTracks = async (playlist: Pick<UserPlaylist, 'id'>): Promise<Track[]> => {
    const stored = await getPlaylist(playlist.id);
    if (!stored) return [];
    const resolved = await refreshSmartPlaylist(stored);
    return resolveLocalTracks(resolved.tracks);
};
