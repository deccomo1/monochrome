import { describe, expect, test } from 'vitest';
import { createEntry, type QueueSnapshot } from '@/engine/playback/queue-model';
import { decodeTrack, encodeTrack } from '@/engine/storage/wire';
import type { Track } from '@/engine/types';
import { hydrateLocalQueue, hydrateLocalTracks, localPathOf } from './hydrate';

const catalogTrack = (id = 'cat-1'): Track => ({
    kind: 'track',
    id,
    title: 'Catalog Song',
    version: null,
    duration: 180,
    explicit: false,
    isrc: null,
    artist: { id: 'a1', name: 'Artist' },
    artists: [{ id: 'a1', name: 'Artist' }],
    album: { id: 'al1', title: 'Album', cover: 'cover-id', releaseDate: null, label: null, copyright: null },
    trackNumber: 1,
    discNumber: 1,
    unavailable: false,
    audioQuality: 'LOSSLESS',
    recordingId: null,
    copyrights: [],
    source: { type: 'catalog' },
});

const localTrack = (overrides: Partial<Track> = {}, source: Partial<Extract<Track['source'], { type: 'local' }>> = {}): Track => ({
    kind: 'track',
    id: 'local-Album/01 - Song.flac',
    title: 'Song',
    version: null,
    duration: 201,
    explicit: false,
    isrc: null,
    artist: { id: '', name: 'Artist' },
    artists: [{ id: '', name: 'Artist' }],
    album: { id: '', title: 'Album', cover: 'blob:cover', releaseDate: null, label: null, copyright: null },
    trackNumber: 1,
    discNumber: 1,
    unavailable: false,
    audioQuality: 'LOSSLESS',
    recordingId: null,
    copyrights: [],
    source: {
        type: 'local',
        audioUrl: 'blob:audio',
        localPath: 'Album/01 - Song.flac',
        folder: 'Album',
        albumArtist: 'Artist',
        albumTagged: true,
        ...source,
    },
    ...overrides,
});

const storedLocal = () =>
    localTrack(
        { album: { id: '', title: 'Album', cover: null, releaseDate: null, label: null, copyright: null } },
        { audioUrl: '' }
    );

describe('local track hydration', () => {
    test('localPathOf prefers the stored path and falls back to the id', () => {
        expect(localPathOf(localTrack())).toBe('Album/01 - Song.flac');
        const legacy = localTrack({}, { localPath: undefined });
        expect(localPathOf(legacy)).toBe('Album/01 - Song.flac');
        expect(localPathOf(catalogTrack())).toBe('');
    });

    test('replaces stored local tracks with live tracks (fresh audio URL, cover and probe)', () => {
        const stored = storedLocal();
        const probe = {
            codec: 'flac' as const,
            lossless: true,
            sampleRateHz: 44100,
            bitDepth: 16,
            channels: 2,
            bitrateKbps: null,
            source: null,
        };
        const live = localTrack({}, { audioUrl: 'blob:fresh', probe });
        const catalog = catalogTrack();

        const [hydrated, untouched] = hydrateLocalTracks([stored, catalog], [live]);
        expect(hydrated).toBe(live);
        expect(hydrated?.source).toMatchObject({ type: 'local', audioUrl: 'blob:fresh' });
        expect(hydrated?.album?.cover).toBe('blob:cover');
        expect(untouched).toBe(catalog);
    });

    test('matches by id when the stored local track has no localPath', () => {
        const stored = storedLocal();
        stored.source = { type: 'local', audioUrl: '' };
        const live = localTrack({}, { audioUrl: 'blob:fresh' });
        expect(hydrateLocalTracks([stored], [live])[0]).toBe(live);
    });

    test('marks local tracks whose file is missing as unavailable and drops dead blob covers', () => {
        const stored = storedLocal();
        const other = localTrack({ id: 'local-Other/x.flac' }, { localPath: 'Other/x.flac' });
        const [hydrated] = hydrateLocalTracks([stored], [other]);
        expect(hydrated?.unavailable).toBe(true);
        expect(hydrated?.source).toMatchObject({ type: 'local', audioUrl: '' });
        expect(hydrated?.album?.cover).toBeNull();
    });

    test('returns the original tracks when there are no local entries', () => {
        const tracks = [catalogTrack()];
        expect(hydrateLocalTracks(tracks, [])).toEqual(tracks);
    });
});

describe('local playback persistence (wire format)', () => {
    test('stores the local locator but never blob audio/cover URLs', () => {
        const live = localTrack();
        const encoded = encodeTrack(live);
        expect(encoded).toMatchObject({
            id: live.id,
            isLocal: true,
            localPath: 'Album/01 - Song.flac',
            folder: 'Album',
            albumArtist: 'Artist',
            albumTagged: true,
            album: { cover: null },
        });
        expect(encoded.audioUrl).toBeUndefined();
        expect(JSON.stringify(encoded)).not.toContain('blob:');

        const decoded = decodeTrack(encoded);
        expect(decoded.source).toMatchObject({
            type: 'local',
            audioUrl: '',
            localPath: 'Album/01 - Song.flac',
            folder: 'Album',
            albumArtist: 'Artist',
            albumTagged: true,
        });
        expect(decoded.id).toBe(live.id);
    });

    test('derives the local path from the id for legacy local entries', () => {
        const decoded = decodeTrack({
            id: 'local-Old Album/02 - Track.mp3',
            title: 'Track',
            album: { id: '', title: 'Old Album', cover: null },
        });
        expect(decoded.source).toMatchObject({
            type: 'local',
            audioUrl: '',
            localPath: 'Old Album/02 - Track.mp3',
            folder: 'Old Album',
        });
    });

    test('leaves catalog tracks untouched', () => {
        const encoded = encodeTrack(catalogTrack());
        expect(encoded.isLocal).toBeUndefined();
        expect(encoded.album?.cover).toBe('cover-id');
        expect(decodeTrack(encoded).source).toEqual({ type: 'catalog' });
    });
});

describe('local queue hydration', () => {
    test('replaces local queue entries with live tracks, keeping entry uids, order and shuffle', () => {
        const catalog = catalogTrack();
        const stored = storedLocal();
        const live = localTrack({}, { audioUrl: 'blob:fresh' });
        const snapshot: QueueSnapshot = {
            queue: [createEntry(catalog), createEntry(stored)],
            shuffled: [createEntry(stored), createEntry(catalog)],
            index: 1,
            shuffle: true,
            repeat: 2,
        };

        const next = hydrateLocalQueue(snapshot, [live]);
        expect(next).not.toBeNull();
        expect(next?.index).toBe(1);
        expect(next?.shuffle).toBe(true);
        expect(next?.repeat).toBe(2);
        expect(next?.queue[0]).toBe(snapshot.queue[0]);
        expect(next?.queue[1]?.uid).toBe(snapshot.queue[1]?.uid);
        expect(next?.queue[1]?.track).toBe(live);
        expect(next?.shuffled[0]?.uid).toBe(snapshot.shuffled[0]?.uid);
        expect(next?.shuffled[0]?.track).toBe(live);
    });

    test('marks missing local queue entries unavailable and returns null when nothing changes', () => {
        const stored = storedLocal();
        const snapshot: QueueSnapshot = {
            queue: [createEntry(stored)],
            shuffled: [],
            index: 0,
            shuffle: false,
            repeat: 0,
        };
        const missing = hydrateLocalQueue(snapshot, []);
        expect(missing?.queue[0]?.track.unavailable).toBe(true);

        const live = localTrack();
        const hydratedSnapshot: QueueSnapshot = { ...snapshot, queue: [createEntry(live)] };
        expect(hydrateLocalQueue(hydratedSnapshot, [live])).toBeNull();
        expect(hydrateLocalQueue({ ...snapshot, queue: [createEntry(catalogTrack())] }, [])).toBeNull();
    });
});
