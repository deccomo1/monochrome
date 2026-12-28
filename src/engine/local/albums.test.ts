import { describe, expect, test } from 'vitest';
import type { Track } from '@/engine/types';
import {
    LOCAL_ALBUM_ID_PREFIX,
    compareLocalAlbumTracks,
    groupLocalAlbums,
    localAlbumPath,
} from './albums';

interface TrackOverrides {
    id?: string;
    title?: string;
    artist?: string;
    album?: string;
    albumArtist?: string | null;
    folder?: string;
    albumTagged?: boolean;
    trackNumber?: number;
    discNumber?: number;
    cover?: string | null;
    releaseDate?: string | null;
}

const makeTrack = ({
    id = 'local-0-track.flac',
    title = 'Track',
    artist = 'Artist',
    album = 'Album',
    albumArtist = null,
    folder = '',
    albumTagged = true,
    trackNumber = 0,
    discNumber = 0,
    cover = null,
    releaseDate = null,
}: TrackOverrides = {}): Track => ({
    kind: 'track',
    id,
    title,
    version: null,
    duration: 180,
    explicit: false,
    isrc: null,
    artist: { id: '', name: artist },
    artists: [{ id: '', name: artist }],
    album: {
        id: '',
        title: album,
        cover,
        releaseDate,
        label: null,
        copyright: null,
    },
    trackNumber,
    discNumber,
    unavailable: false,
    audioQuality: 'LOSSLESS',
    recordingId: null,
    copyrights: [],
    source: {
        type: 'local',
        audioUrl: `blob:${id}`,
        albumArtist,
        folder,
        albumTagged,
    },
});

describe('local albums', () => {
    test('groups by album artist and album title', () => {
        const albums = groupLocalAlbums([
            makeTrack({
                id: 'a',
                title: 'Second',
                album: 'Record',
                albumArtist: 'The Band',
                trackNumber: 2,
                cover: 'blob:cover-a',
                releaseDate: '2024-05-01',
            }),
            makeTrack({
                id: 'b',
                title: 'First',
                album: 'Record',
                albumArtist: 'The Band',
                trackNumber: 1,
                cover: 'blob:cover-b',
                releaseDate: '2024-05-01',
            }),
            makeTrack({
                id: 'c',
                title: 'Other Song',
                artist: 'Another Artist',
                album: 'Different Record',
                albumArtist: 'Another Artist',
                trackNumber: 1,
            }),
        ]);

        expect(albums).toHaveLength(2);
        const record = albums.find((album) => album.title === 'Record');
        expect(record).toBeTruthy();
        expect(record?.artist.name).toBe('The Band');
        expect(record?.tracks.map((track) => track.title)).toEqual(['First', 'Second']);
        expect(record?.cover).toBe('blob:cover-b');
        expect(record?.releaseDate).toBe('2024-05-01');
        expect(record?.id.startsWith(LOCAL_ALBUM_ID_PREFIX)).toBe(true);
        expect(localAlbumPath(record?.id ?? '')).toBe(`/local-album/${record?.id}`);
    });

    test('album ids are stable and case-insensitive', () => {
        const first = groupLocalAlbums([
            makeTrack({ album: 'Record', albumArtist: 'The Band' }),
        ])[0];
        const second = groupLocalAlbums([
            makeTrack({ id: 'other', album: '  record  ', albumArtist: 'the band' }),
        ])[0];
        expect(first?.id).toBe(second?.id);
    });

    test('groups various-artists tracks under ALBUMARTIST', () => {
        const albums = groupLocalAlbums([
            makeTrack({ id: 'a', artist: 'Singer One', album: 'Compilation', albumArtist: 'Various Artists' }),
            makeTrack({ id: 'b', artist: 'Singer Two', album: 'Compilation', albumArtist: 'Various Artists' }),
        ]);
        expect(albums).toHaveLength(1);
        expect(albums[0]?.artist.name).toBe('Various Artists');
        expect(albums[0]?.tracks).toHaveLength(2);
    });

    test('falls back to folder name when album tag is missing', () => {
        const albums = groupLocalAlbums([
            makeTrack({
                id: 'a',
                album: 'Unknown Album',
                albumTagged: false,
                folder: 'Artist/My Folder Album',
            }),
            makeTrack({
                id: 'b',
                album: 'Unknown Album',
                albumTagged: false,
                folder: 'Artist/My Folder Album',
                trackNumber: 2,
            }),
        ]);
        expect(albums).toHaveLength(1);
        expect(albums[0]?.title).toBe('My Folder Album');
        expect(albums[0]?.tracks).toHaveLength(2);
    });

    test('sorts multi-disc albums by disc then track number', () => {
        const tracks = [
            makeTrack({ id: 'd2t1', discNumber: 2, trackNumber: 1, album: 'Double' }),
            makeTrack({ id: 'd1t2', discNumber: 1, trackNumber: 2, album: 'Double' }),
            makeTrack({ id: 'd1t1', discNumber: 1, trackNumber: 1, album: 'Double' }),
        ];
        expect([...tracks].sort(compareLocalAlbumTracks).map((track) => track.id)).toEqual([
            'd1t1',
            'd1t2',
            'd2t1',
        ]);
        const albums = groupLocalAlbums(tracks);
        expect(albums[0]?.tracks.map((track) => track.id)).toEqual(['d1t1', 'd1t2', 'd2t1']);
    });
});
