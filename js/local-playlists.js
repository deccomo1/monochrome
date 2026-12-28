// Runtime glue between the local-folder scan (`window.localFilesCache`) and
// playlists / imports.
import { hydrateLocalPlaylistTracks, isLocalTrack } from './local-playlist-core.js';

/**
 * Wait for the startup/background local-folder scan to finish, triggering one
 * if the folder handle is saved but nothing has been scanned yet.
 */
export async function ensureLocalTracksLoaded({ rescan = false } = {}) {
    if (window.localFilesScanInProgress) {
        try {
            await window.localFilesScanPromise;
        } catch {
            // Ignore scan failures; fall through to the cache check below.
        }
        if (!rescan && Array.isArray(window.localFilesCache)) return window.localFilesCache;
    }

    if (rescan || !Array.isArray(window.localFilesCache)) {
        try {
            await window.refreshLocalMediaFolder?.();
        } catch {
            // Permission denied / no folder selected; treat as an empty library.
        }
    }

    return Array.isArray(window.localFilesCache) ? window.localFilesCache : [];
}

export function hasLocalPlaylistTracks(tracks) {
    return Array.isArray(tracks) && tracks.some((track) => isLocalTrack(track));
}

/**
 * Hydrate any local-file entries in a track list with the live files from the
 * current local folder scan.
 */
export async function resolveLocalPlaylistTracks(tracks) {
    const list = Array.isArray(tracks) ? tracks : [];
    if (!hasLocalPlaylistTracks(list)) return list;
    const localTracks = await ensureLocalTracksLoaded();
    return hydrateLocalPlaylistTracks(list, localTracks);
}

/**
 * Same as {@link resolveLocalPlaylistTracks} but for a playlist object.
 * Returns a shallow copy with hydrated `tracks`; the original is untouched.
 */
export async function resolveLocalPlaylist(playlist) {
    if (!playlist || !hasLocalPlaylistTracks(playlist.tracks)) return playlist;
    const tracks = await resolveLocalPlaylistTracks(playlist.tracks);
    return { ...playlist, tracks };
}

/**
 * Local tracks to search during CSV import. Waits for the initial scan so the
 * import can match files that are still being indexed.
 */
export async function getLocalTracksForSearch() {
    return ensureLocalTracksLoaded();
}
