import { describe, expect, test, vi } from 'vitest';
import {
    getLocalTrackPath,
    getLocalTrackStorageFields,
    hydrateLocalPlaylistTracks,
    isLocalTrack,
    isSamePlaylistTrack,
} from '../local-playlist-core.js';
import { MusicDatabase } from '../db.js';
import { findLocalTrackMatch, parseDynamicCSV } from '../playlist-importer.js';

function makeStoredLocalTrack(overrides = {}) {
    return {
        id: 'local-0-song.flac',
        title: 'Song',
        duration: 200,
        isLocal: true,
        localPath: 'Album/01 - Song.flac',
        folder: 'Album',
        addedAt: 111,
        artist: { name: 'Artist' },
        artists: [{ name: 'Artist' }],
        album: { title: 'Album', cover: null, artist: { name: 'Artist' } },
        ...overrides,
    };
}

function makeLiveLocalTrack(overrides = {}) {
    const file = new File(['audio'], '01 - Song.flac', { type: 'audio/flac' });
    return {
        id: 'local-9-01 - Song.flac',
        title: 'Song',
        duration: 201,
        isLocal: true,
        localPath: 'Album/01 - Song.flac',
        folder: 'Album',
        file,
        artist: { name: 'Artist' },
        artists: [{ name: 'Artist' }],
        album: { title: 'Album', cover: 'blob:live-cover', artist: { name: 'Artist' } },
        ...overrides,
    };
}

describe('local-playlist-core', () => {
    test('treats local albums as albums, not local tracks', () => {
        expect(isLocalTrack(makeStoredLocalTrack())).toBe(true);
        expect(isLocalTrack({ id: 'local-1-a.mp3', isLocal: true })).toBe(true);
        expect(isLocalTrack({ id: 'local-0-a.mp3' })).toBe(true);
        expect(isLocalTrack({ id: 'local-album-abc', isLocal: true, isLocalAlbum: true })).toBe(false);
        expect(isLocalTrack({ id: 12345, title: 'Streaming' })).toBe(false);
        expect(isLocalTrack(null)).toBe(false);
    });

    test('derives the local path from localPath or folder + file name', () => {
        expect(getLocalTrackPath({ localPath: 'A\\B\\track.mp3' })).toBe('A/B/track.mp3');
        const file = new File(['x'], 'track.flac');
        expect(getLocalTrackPath({ folder: 'Artist/Album', file })).toBe('Artist/Album/track.flac');
        expect(getLocalTrackPath({})).toBe('');
    });

    test('storage fields keep the locator but never the File blob', () => {
        const live = makeLiveLocalTrack({ albumArtist: 'Album Artist', trackNumber: 3 });
        const fields = getLocalTrackStorageFields(live);
        expect(fields.isLocal).toBe(true);
        expect(fields.localPath).toBe('Album/01 - Song.flac');
        expect(fields.folder).toBe('Album');
        expect(fields.albumArtist).toBe('Album Artist');
        expect(fields.volumeNumber).toBe(1);
        expect('file' in fields).toBe(false);
        expect(JSON.stringify(fields)).not.toContain('audio');
    });

    test('deduplicates local tracks by file path when cache ids differ', () => {
        const stored = makeStoredLocalTrack();
        const live = makeLiveLocalTrack();
        expect(isSamePlaylistTrack(stored, live)).toBe(true);
        expect(isSamePlaylistTrack(stored, makeLiveLocalTrack({ localPath: 'Other/01.flac', id: 'local-1-x' }))).toBe(
            false
        );
        expect(isSamePlaylistTrack({ id: 42 }, { id: '42' })).toBe(true);
        expect(isSamePlaylistTrack({ id: 42 }, { id: 43 })).toBe(false);
    });

    test('hydrates stored local tracks with live files, keeping playlist id and addedAt', () => {
        const stored = makeStoredLocalTrack();
        const live = makeLiveLocalTrack({ title: 'Fresh Title' });
        const other = { id: 7, title: 'Streaming track' };

        const [hydrated, untouched] = hydrateLocalPlaylistTracks([stored, other], [live]);
        expect(untouched).toBe(other);
        expect(hydrated.id).toBe(stored.id);
        expect(hydrated.addedAt).toBe(111);
        expect(hydrated.title).toBe('Fresh Title');
        expect(hydrated.file).toBe(live.file);
        expect(hydrated.album.cover).toBe('blob:live-cover');
        expect(hydrated.isUnavailable).toBeUndefined();
    });

    test('matches by cache id only when the stored track has no path', () => {
        const stored = makeStoredLocalTrack({ localPath: null, folder: '' });
        const live = makeLiveLocalTrack({ id: stored.id });
        expect(hydrateLocalPlaylistTracks([stored], [live])[0].file).toBe(live.file);
    });

    test('marks local tracks whose file is missing as unavailable', () => {
        const stored = makeStoredLocalTrack({
            album: { title: 'Album', cover: 'blob:dead-cover' },
        });
        const [hydrated] = hydrateLocalPlaylistTracks([stored], [makeLiveLocalTrack({ localPath: 'Other/x.flac' })]);
        expect(hydrated.isUnavailable).toBe(true);
        expect(hydrated.title).toBe('Song');
        expect(hydrated.album.cover).toBeNull();
        expect(hydrated.file).toBeUndefined();
    });

    test('returns the original list when it has no local tracks', () => {
        const tracks = [{ id: 1, title: 'A' }];
        expect(hydrateLocalPlaylistTracks(tracks, [])).toBe(tracks);
    });
});

describe('db local track persistence', () => {
    test('_minifyItem keeps local fields and strips blob covers / File handles', () => {
        const db = new MusicDatabase();
        const live = makeLiveLocalTrack({ trackNumber: 3, albumArtist: 'Album Artist' });
        const stored = db._minifyItem('track', live);
        expect(stored.isLocal).toBe(true);
        expect(stored.localPath).toBe('Album/01 - Song.flac');
        expect(stored.folder).toBe('Album');
        expect(stored.trackNumber).toBe(3);
        expect(stored.albumArtist).toBe('Album Artist');
        expect(stored.album.cover).toBeNull();
        expect(stored.file).toBeUndefined();
        expect(stored.duration).toBe(201);
        expect(() => JSON.stringify(stored)).not.toThrow();
    });

    test('_minifyItem leaves streaming tracks unchanged', () => {
        const db = new MusicDatabase();
        const stored = db._minifyItem('track', {
            id: 123,
            title: 'Streaming',
            album: { id: 5, title: 'Album', cover: 'cover-id' },
        });
        expect(stored.isLocal).toBeUndefined();
        expect(stored.localPath).toBeUndefined();
        expect(stored.album.cover).toBe('cover-id');
    });
});

describe('local file search for CSV imports', () => {
    const localTracks = [
        {
            id: 'local-0-flashing.flac',
            title: 'Flashing Lights',
            isLocal: true,
            explicit: true,
            artist: { name: 'Kanye West' },
            artists: [{ name: 'Kanye West' }],
            album: { title: 'Graduation' },
        },
        {
            id: 'local-1-untagged.mp3',
            title: 'Untagged Song',
            isLocal: true,
            explicit: false,
            artist: { name: 'Unknown Artist' },
            artists: [],
            album: { title: 'Unknown Album' },
        },
    ];

    test('findLocalTrackMatch matches title, artist and album', () => {
        const match = findLocalTrackMatch(
            localTracks,
            'Kanye West',
            'Graduation',
            { strictArtistMatch: true },
            'Flashing Lights',
            '',
            null
        );
        expect(match?.id).toBe('local-0-flashing.flac');
    });

    test('findLocalTrackMatch falls back to title-only for untagged files', () => {
        const match = findLocalTrackMatch(
            localTracks,
            'Some Artist',
            'Some Album',
            { strictArtistMatch: true },
            'Untagged Song',
            '',
            null
        );
        expect(match?.id).toBe('local-1-untagged.mp3');
        expect(
            findLocalTrackMatch(localTracks, 'Some Artist', '', { strictArtistMatch: true }, 'Other Song', '', null)
        ).toBeNull();
    });

    test('parseDynamicCSV resolves rows against local files before the API', async () => {
        const csv = [
            'Track Name,Artist Name(s),Album,Playlist Name',
            '"Flashing Lights","Kanye West","Graduation","Local Mix"',
            '"Streaming Song","API Artist","API Album","Local Mix"',
        ].join('\n');

        const apiTrack = {
            id: 555,
            title: 'Streaming Song',
            artist: { name: 'API Artist' },
            artists: [{ name: 'API Artist' }],
            album: { title: 'API Album' },
        };
        const api = {
            searchTracks: vi.fn(async () => ({ items: [apiTrack] })),
            searchTracksByIsrc: vi.fn(async () => ({ items: [] })),
            searchAlbums: vi.fn(async () => ({ items: [] })),
            searchArtists: vi.fn(async () => ({ items: [] })),
        };

        const result = await parseDynamicCSV(
            csv,
            api,
            null,
            { strictArtistMatch: true, rowDelayMs: 0, localTracks }
        );

        expect(api.searchTracks).toHaveBeenCalledTimes(1);
        expect(api.searchTracks.mock.calls[0][0]).toContain('Streaming Song');
        expect(result.tracks.map((track) => track.id)).toEqual(['local-0-flashing.flac', 555]);
        expect(result.playlists['Local Mix'].map((track) => track.id)).toEqual(['local-0-flashing.flac', 555]);
        expect(result.missingItems).toHaveLength(0);
        expect(result.stats.localMatchedCount).toBe(1);
    });

    test('parseDynamicCSV still resolves local rows when the API is unavailable', async () => {
        const csv = [
            'Track Name,Artist Name(s),Album',
            '"Flashing Lights","Kanye West","Graduation"',
            '"Missing Song","Nobody","Nowhere"',
        ].join('\n');
        const api = {
            searchTracks: vi.fn(async () => {
                throw new Error('offline');
            }),
            searchTracksByIsrc: vi.fn(async () => ({ items: [] })),
            searchAlbums: vi.fn(async () => ({ items: [] })),
            searchArtists: vi.fn(async () => ({ items: [] })),
        };

        const result = await parseDynamicCSV(csv, api, null, { rowDelayMs: 0, localTracks });
        expect(result.tracks.map((track) => track.id)).toEqual(['local-0-flashing.flac']);
        expect(result.missingItems).toHaveLength(1);
        expect(result.missingItems[0].title).toBe('Missing Song');
    });
});
