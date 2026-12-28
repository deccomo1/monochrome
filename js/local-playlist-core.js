// Pure helpers for using local-file tracks in playlists and CSV imports.
// Kept free of DOM/app imports so the storage + hydration rules can be
// unit-tested in isolation.

/**
 * @param {any} track
 * @returns {boolean} True when the track belongs to the scanned local folder.
 */
export function isLocalTrack(track) {
    if (!track || track.isLocalAlbum === true) return false;
    return track.isLocal === true || /^local-/.test(String(track.id || ''));
}

function normalizeLocalPath(value) {
    return String(value || '')
        .replace(/\\/g, '/')
        .replace(/^\.?\/+/, '')
        .trim();
}

/**
 * Stable, human-readable locator for a local file inside the selected folder
 * (for example `Album/01 - Song.flac`). It is stored in playlists so the file
 * can be found again after the folder is re-scanned even if cache ids change.
 */
export function getLocalTrackPath(track) {
    if (!track) return '';
    if (typeof track.localPath === 'string' && track.localPath.trim()) {
        return normalizeLocalPath(track.localPath);
    }
    const folder = normalizeLocalPath(track.folder || '');
    const fileName = track.file?.name || track.fileName || '';
    if (fileName) return normalizeLocalPath(folder ? `${folder}/${fileName}` : fileName);
    return '';
}

export function isBlobUrl(value) {
    return typeof value === 'string' && value.startsWith('blob:');
}

/**
 * Extra fields persisted in IndexedDB for local-file playlist entries. The
 * live `File` handle stays in `window.localFilesCache` and is re-attached when
 * the playlist is loaded, so audio data is never duplicated into IndexedDB.
 */
export function getLocalTrackStorageFields(track) {
    return {
        isLocal: true,
        localPath: getLocalTrackPath(track) || null,
        folder: track?.folder || '',
        albumArtist: track?.albumArtist || null,
        hasAlbumTag: track?.hasAlbumTag === true,
        discNumber: track?.discNumber ?? null,
        volumeNumber: track?.volumeNumber ?? 1,
        totalTracks: track?.totalTracks ?? null,
        totalDiscs: track?.totalDiscs ?? null,
    };
}

/**
 * Whether `incoming` is already represented by `existing` in a playlist.
 * Local tracks also match by file path so re-adding a file after a rescan
 * does not create duplicates when the runtime cache id changed.
 */
export function isSamePlaylistTrack(existing, incoming) {
    if (!existing || !incoming) return false;
    if (existing.id != null && incoming.id != null && String(existing.id) === String(incoming.id)) {
        return true;
    }
    if (isLocalTrack(existing) && isLocalTrack(incoming)) {
        const a = getLocalTrackPath(existing).toLowerCase();
        const b = getLocalTrackPath(incoming).toLowerCase();
        return Boolean(a && b && a === b);
    }
    return false;
}

/**
 * Replace stored local playlist entries with the matching live tracks from the
 * current local folder scan (which carry the `File` handle and cover blob).
 * Entries whose file is gone are kept and marked unavailable.
 *
 * @param {Array<object>} tracks Tracks stored on a playlist
 * @param {Array<object>} localTracks Tracks from `window.localFilesCache`
 * @returns {Array<object>}
 */
export function hydrateLocalPlaylistTracks(tracks, localTracks) {
    const list = Array.isArray(tracks) ? tracks : [];
    if (!list.some(isLocalTrack)) return list;

    const byPath = new Map();
    const byId = new Map();
    for (const live of Array.isArray(localTracks) ? localTracks : []) {
        if (!live) continue;
        const path = getLocalTrackPath(live).toLowerCase();
        if (path && !byPath.has(path)) byPath.set(path, live);
        if (live.id != null && !byId.has(String(live.id))) byId.set(String(live.id), live);
    }

    return list.map((track) => {
        if (!isLocalTrack(track)) return track;

        const storedPath = getLocalTrackPath(track).toLowerCase();
        const live = storedPath ? byPath.get(storedPath) : byId.get(String(track.id));
        if (live) {
            return {
                ...live,
                // Keep the playlist's own id and addedAt so removing/sorting
                // still works even if the scan produced a different cache id.
                id: track.id,
                addedAt: track.addedAt ?? live.addedAt,
                localPath: getLocalTrackPath(live) || track.localPath || null,
                file: live.file,
            };
        }

        const cover = track.album?.cover;
        return {
            ...track,
            isLocal: true,
            isUnavailable: true,
            album: track.album
                ? { ...track.album, cover: isBlobUrl(cover) ? null : cover }
                : track.album,
        };
    });
}
