import type { ArtistRef, Track } from '@/engine/types';

export const LOCAL_ALBUM_ID_PREFIX = 'local-album-';
export const LOCAL_ALBUM_UNKNOWN_TITLE = 'Unknown Album';
export const LOCAL_ALBUM_UNKNOWN_ARTIST = 'Unknown Artist';

export interface LocalAlbum {
    id: string;
    title: string;
    artist: ArtistRef;
    cover: string | null;
    releaseDate: string | null;
    tracks: Track[];
}

const textCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

const compareText = (a: string | null | undefined, b: string | null | undefined): number =>
    textCollator.compare(a ?? '', b ?? '');

const normalizeKeyPart = (value: string | null | undefined): string =>
    String(value ?? '')
        .normalize('NFKC')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();

const encodeAlbumKey = (key: string): string => {
    const bytes = new TextEncoder().encode(key);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const folderName = (folder: string | null | undefined): string =>
    String(folder ?? '')
        .replace(/\\/g, '/')
        .split('/')
        .filter(Boolean)
        .at(-1) ?? '';

const isUsableCover = (cover: string | null | undefined): cover is string => {
    if (!cover) return false;
    const value = cover.trim();
    if (!value) return false;
    if (value.endsWith('cover-placeholder.svg')) return false;
    return !/(^|\/)appicon\.png$/i.test(value);
};

interface LocalAlbumInfo {
    key: string;
    id: string;
    title: string;
    artist: ArtistRef;
}

const resolveLocalAlbumInfo = (track: Track): LocalAlbumInfo | null => {
    const { source } = track;
    if (source.type !== 'local') return null;

    const tagTitle = (track.album?.title ?? '').trim();
    const hasTagTitle =
        source.albumTagged !== false && Boolean(tagTitle) && tagTitle !== LOCAL_ALBUM_UNKNOWN_TITLE;
    const title = hasTagTitle ? tagTitle : folderName(source.folder) || LOCAL_ALBUM_UNKNOWN_TITLE;

    const tagAlbumArtist = (source.albumArtist ?? '').trim();
    const primaryArtist = (track.artist?.name ?? track.artists[0]?.name ?? '').trim();
    const artistName =
        tagAlbumArtist && tagAlbumArtist !== LOCAL_ALBUM_UNKNOWN_ARTIST
            ? tagAlbumArtist
            : primaryArtist || LOCAL_ALBUM_UNKNOWN_ARTIST;

    const key = `${normalizeKeyPart(artistName)}\u0000${normalizeKeyPart(title)}`;
    return {
        key,
        id: `${LOCAL_ALBUM_ID_PREFIX}${encodeAlbumKey(key)}`,
        title,
        artist: { id: '', name: artistName },
    };
};

const discNumber = (track: Track): number => (track.discNumber > 0 ? track.discNumber : 1);
const trackNumber = (track: Track): number =>
    track.trackNumber > 0 ? track.trackNumber : Number.MAX_SAFE_INTEGER;

export const compareLocalAlbumTracks = (a: Track, b: Track): number => {
    const discDiff = discNumber(a) - discNumber(b);
    if (discDiff) return discDiff;

    const trackDiff = trackNumber(a) - trackNumber(b);
    if (trackDiff) return trackDiff;

    const titleDiff = compareText(a.title, b.title);
    if (titleDiff) return titleDiff;

    return compareText(a.id, b.id);
};

const compareLocalAlbums = (a: LocalAlbum, b: LocalAlbum): number => {
    const artistDiff = compareText(a.artist.name, b.artist.name);
    if (artistDiff) return artistDiff;
    return compareText(a.title, b.title);
};

/**
 * Group local tracks into albums by ALBUMARTIST + ALBUM tags, falling back to
 * the parent folder name for untagged files.
 */
export function groupLocalAlbums(tracks: readonly Track[]): LocalAlbum[] {
    const groups = new Map<string, LocalAlbum>();

    for (const track of tracks) {
        const info = resolveLocalAlbumInfo(track);
        if (!info) continue;

        let album = groups.get(info.key);
        if (!album) {
            album = {
                id: info.id,
                title: info.title,
                artist: info.artist,
                cover: null,
                releaseDate: null,
                tracks: [],
            };
            groups.set(info.key, album);
        }
        album.tracks.push(track);
    }

    const albums = [...groups.values()];
    for (const album of albums) {
        album.tracks.sort(compareLocalAlbumTracks);
        album.cover = album.tracks.find((track) => isUsableCover(track.album?.cover))?.album?.cover ?? null;
        album.releaseDate =
            album.tracks.find((track) => Boolean(track.album?.releaseDate))?.album?.releaseDate ?? null;
    }

    albums.sort(compareLocalAlbums);
    return albums;
}

export const localAlbumPath = (id: string): string => `/local-album/${encodeURIComponent(id)}`;
