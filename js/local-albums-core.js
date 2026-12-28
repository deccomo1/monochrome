// Pure helpers for grouping local files into albums. Kept free of DOM/app
// imports so the grouping rules can be unit-tested in isolation.

export const LOCAL_ALBUM_ID_PREFIX = 'local-album-';
export const LOCAL_ALBUM_DEFAULT_COVER = '/assets/appicon.png';
export const LOCAL_ALBUM_UNKNOWN_TITLE = 'Unknown Album';
export const LOCAL_ALBUM_UNKNOWN_ARTIST = 'Unknown Artist';

const textCollator =
    typeof Intl !== 'undefined' ? new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }) : null;

function compareText(a, b) {
    const left = String(a ?? '');
    const right = String(b ?? '');
    return textCollator ? textCollator.compare(left, right) : left.localeCompare(right);
}

function normalizeKeyPart(value) {
    return String(value ?? '')
        .normalize('NFKC')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
}

function encodeAlbumKey(key) {
    const bytes = new TextEncoder().encode(key);
    let binary = '';
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function getLocalAlbumFolderName(folder) {
    const parts = String(folder || '')
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean);
    return parts.length ? parts[parts.length - 1] : '';
}

export function isUsableLocalCover(cover) {
    if (typeof cover !== 'string') return false;
    const value = cover.trim();
    if (!value) return false;
    if (value.endsWith('cover-placeholder.svg')) return false;
    return !/(^|\/)appicon\.png$/i.test(value);
}

/**
 * Resolve the album bucket for a local track.
 * Uses embedded album/album-artist tags when present, falling back to the
 * track's parent folder for untagged files so folder-per-album libraries still
 * show up as albums.
 */
export function resolveLocalAlbumInfo(track = {}) {
    const folderName = getLocalAlbumFolderName(track?.folder);
    const tagTitle = String(track?.album?.title || '').trim();
    const hasTagTitle = track?.hasAlbumTag !== false && Boolean(tagTitle) && tagTitle !== LOCAL_ALBUM_UNKNOWN_TITLE;
    const title = hasTagTitle ? tagTitle : folderName || LOCAL_ALBUM_UNKNOWN_TITLE;

    const tagAlbumArtist = String(track?.albumArtist || track?.album?.artist?.name || '').trim();
    const primaryArtist = String(track?.artist?.name || track?.artists?.[0]?.name || '').trim();
    const artist =
        tagAlbumArtist && tagAlbumArtist !== LOCAL_ALBUM_UNKNOWN_ARTIST
            ? tagAlbumArtist
            : primaryArtist || LOCAL_ALBUM_UNKNOWN_ARTIST;

    const key = `${normalizeKeyPart(artist)}\u0000${normalizeKeyPart(title)}`;
    return {
        key,
        id: `${LOCAL_ALBUM_ID_PREFIX}${encodeAlbumKey(key)}`,
        title,
        artist,
    };
}

function getDiscNumber(track) {
    const value = Number(track?.volumeNumber ?? track?.discNumber);
    return Number.isFinite(value) && value > 0 ? value : 1;
}

function getTrackNumber(track) {
    const value = Number(track?.trackNumber);
    return Number.isFinite(value) && value > 0 ? value : Number.MAX_SAFE_INTEGER;
}

export function compareLocalAlbumTracks(a, b) {
    const discDiff = getDiscNumber(a) - getDiscNumber(b);
    if (discDiff) return discDiff;

    const trackDiff = getTrackNumber(a) - getTrackNumber(b);
    if (trackDiff) return trackDiff;

    const titleDiff = compareText(a?.title, b?.title);
    if (titleDiff) return titleDiff;

    return compareText(a?.id, b?.id);
}

export function compareLocalAlbums(a, b) {
    const artistDiff = compareText(a?.artist?.name, b?.artist?.name);
    if (artistDiff) return artistDiff;
    return compareText(a?.title, b?.title);
}

function isExplicit(track) {
    return track?.explicit === true || track?.explicitLyrics === true;
}

/**
 * Group local tracks by album (album artist + album title).
 *
 * @param {Array<object>} tracks Tracks from `window.localFilesCache`
 * @returns {Array<object>} Album-like objects compatible with the album UI
 */
export function groupLocalTracksIntoAlbums(tracks = []) {
    const groups = new Map();

    for (const track of Array.isArray(tracks) ? tracks : []) {
        if (!track) continue;
        const info = resolveLocalAlbumInfo(track);
        let album = groups.get(info.key);
        if (!album) {
            album = {
                id: info.id,
                title: info.title,
                artist: { name: info.artist },
                artists: [{ name: info.artist }],
                cover: null,
                releaseDate: null,
                explicit: false,
                isLocal: true,
                isLocalAlbum: true,
                tracks: [],
                _albumKey: info.key,
            };
            groups.set(info.key, album);
        }
        album.tracks.push(track);
        if (isExplicit(track)) album.explicit = true;
    }

    const albums = [...groups.values()];
    for (const album of albums) {
        album.tracks.sort(compareLocalAlbumTracks);
        for (const track of album.tracks) {
            if (!album.cover && isUsableLocalCover(track?.album?.cover)) {
                album.cover = track.album.cover;
            }
            if (!album.releaseDate && track?.album?.releaseDate) {
                album.releaseDate = track.album.releaseDate;
            }
        }
        if (!album.cover) album.cover = LOCAL_ALBUM_DEFAULT_COVER;
        album.trackCount = album.tracks.length;
        album.numberOfTracks = album.tracks.length;
        album._href = `/local-album/${album.id}`;
    }

    albums.sort(compareLocalAlbums);
    return albums;
}
