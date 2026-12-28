import { describe, expect, test } from 'vitest';
import {
    LOCAL_ALBUM_DEFAULT_COVER,
    compareLocalAlbumTracks,
    groupLocalTracksIntoAlbums,
    resolveLocalAlbumInfo,
} from '../local-albums-core.js';

function makeTrack(overrides = {}) {
    const { album: albumOverrides = {}, ...rest } = overrides;
    return {
        id: 'local-0-track.flac',
        title: 'Track',
        isLocal: true,
        hasAlbumTag: true,
        albumArtist: null,
        folder: '',
        trackNumber: null,
        discNumber: null,
        volumeNumber: 1,
        artist: { name: 'Artist' },
        artists: [{ name: 'Artist' }],
        album: {
            title: 'Album',
            cover: 'assets/appicon.png',
            releaseDate: null,
            artist: { name: 'Artist' },
            ...albumOverrides,
        },
        ...rest,
    };
}

describe('local-albums-core', () => {
    test('groups tracks by album artist and album title', () => {
        const tracks = [
            makeTrack({
                id: 'a',
                title: 'Second',
                trackNumber: 2,
                album: { title: 'Record', cover: 'blob:cover-a', releaseDate: '2024-05-01' },
                albumArtist: 'The Band',
            }),
            makeTrack({
                id: 'b',
                title: 'First',
                trackNumber: 1,
                album: { title: 'Record', cover: 'blob:cover-b', releaseDate: '2024-05-01' },
                albumArtist: 'The Band',
            }),
            makeTrack({
                id: 'c',
                title: 'Other Song',
                trackNumber: 1,
                album: { title: 'Different Record', artist: { name: 'Another Artist' } },
                artist: { name: 'Another Artist' },
                artists: [{ name: 'Another Artist' }],
                albumArtist: 'Another Artist',
            }),
        ];

        const albums = groupLocalTracksIntoAlbums(tracks);
        expect(albums).toHaveLength(2);

        const record = albums.find((album) => album.title === 'Record');
        expect(record).toBeTruthy();
        expect(record.artist.name).toBe('The Band');
        expect(record.tracks.map((track) => track.title)).toEqual(['First', 'Second']);
        expect(record.cover).toBe('blob:cover-b');
        expect(record.releaseDate).toBe('2024-05-01');
        expect(record.trackCount).toBe(2);
        expect(record._href).toBe(`/local-album/${record.id}`);
    });

    test('album ids are stable and case-insensitive', () => {
        const a = resolveLocalAlbumInfo(makeTrack({ album: { title: 'Record' }, albumArtist: 'The Band' }));
        const b = resolveLocalAlbumInfo(
            makeTrack({ album: { title: '  record  ' }, albumArtist: 'the band', id: 'different' })
        );
        expect(a.id).toBe(b.id);
        expect(a.id.startsWith('local-album-')).toBe(true);
    });

    test('groups various-artists tracks under ALBUMARTIST', () => {
        const tracks = [
            makeTrack({
                id: 'a',
                album: { title: 'Compilation' },
                artist: { name: 'Singer One' },
                artists: [{ name: 'Singer One' }],
                albumArtist: 'Various Artists',
            }),
            makeTrack({
                id: 'b',
                album: { title: 'Compilation' },
                artist: { name: 'Singer Two' },
                artists: [{ name: 'Singer Two' }],
                albumArtist: 'Various Artists',
            }),
        ];

        const albums = groupLocalTracksIntoAlbums(tracks);
        expect(albums).toHaveLength(1);
        expect(albums[0].title).toBe('Compilation');
        expect(albums[0].artist.name).toBe('Various Artists');
        expect(albums[0].tracks).toHaveLength(2);
    });

    test('falls back to folder name when album tag is missing', () => {
        const info = resolveLocalAlbumInfo(
            makeTrack({
                id: 'a',
                folder: 'Artist/My Folder Album',
                album: { title: 'Unknown Album', artist: { name: 'Artist' } },
                hasAlbumTag: false,
            })
        );
        expect(info.title).toBe('My Folder Album');
        expect(info.artist).toBe('Artist');
    });

    test('uses the default cover when no track has artwork', () => {
        const albums = groupLocalTracksIntoAlbums([
            makeTrack({ album: { title: 'No Art', cover: 'assets/appicon.png' } }),
        ]);
        expect(albums[0].cover).toBe(LOCAL_ALBUM_DEFAULT_COVER);
    });

    test('sorts multi-disc albums by disc then track number', () => {
        const tracks = [
            makeTrack({ id: 'd2t1', discNumber: 2, volumeNumber: 2, trackNumber: 1, album: { title: 'Double' } }),
            makeTrack({ id: 'd1t2', discNumber: 1, volumeNumber: 1, trackNumber: 2, album: { title: 'Double' } }),
            makeTrack({ id: 'd1t1', discNumber: 1, volumeNumber: 1, trackNumber: 1, album: { title: 'Double' } }),
        ];
        const sorted = [...tracks].sort(compareLocalAlbumTracks);
        expect(sorted.map((track) => track.id)).toEqual(['d1t1', 'd1t2', 'd2t1']);

        const albums = groupLocalTracksIntoAlbums(tracks);
        expect(albums).toHaveLength(1);
        expect(albums[0].tracks.map((track) => track.id)).toEqual(['d1t1', 'd1t2', 'd2t1']);
    });
});
