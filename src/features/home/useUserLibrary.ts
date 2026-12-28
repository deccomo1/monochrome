import { getPlaylists } from '@/engine/storage/playlists';
import type { Track } from '@/engine/types';
import { useLibrary } from '@/stores/library';
import type { UserLibrary } from './personalize';

export const loadUserLibrary = async (): Promise<UserLibrary> => {
    const { favorites, favoriteIds, history } = useLibrary.getState();
    const playlists = await getPlaylists({ includeTracks: true });
    // Local files have no catalog ids, so keep them out of catalog recommendations.
    const catalogOnly = (tracks: readonly Track[]) => tracks.filter((track) => track.source.type !== 'local');
    return {
        playlistTracks: catalogOnly(playlists.flatMap((playlist) => playlist.tracks)),
        favoriteTracks: catalogOnly(favorites.track),
        history: catalogOnly(history.map((entry) => entry.track)),
        favoriteAlbumIds: favoriteIds.album,
        favoriteArtistIds: favoriteIds.artist,
    };
};

export const useHasActivity = (): boolean | null =>
    useLibrary((state) =>
        state.loaded ? state.history.length > 0 || state.favorites.track.length > 0 || state.playlists.length > 0 : null
    );
