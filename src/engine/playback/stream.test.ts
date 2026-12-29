import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ListenDescriptor, Track } from '@/engine/types';
import { setChosenSource } from '@/engine/api/source-choice';

const { offlineStream, prepareListen } = vi.hoisted(() => ({
    offlineStream: vi.fn(),
    prepareListen: vi.fn(),
}));

vi.mock('@/engine/offline/library', () => ({ offlineStream }));
vi.mock('@/engine/api/listen', () => ({ prepareListen }));
vi.mock('@/engine/api/direct-audio', () => ({ openAudioUrl: vi.fn(async (url: string) => url) }));

import { resolveStream } from './stream';

const streamed = (name: string): ListenDescriptor =>
    ({
        url: `https://stream.test/a/${name}`,
        sourceUrl: `https://stream.test/a/${name}`,
        listenId: name,
        only: null,
        rid: name,
        attempt: 0,
        quality: 'LOW',
    }) as ListenDescriptor;

let track: Track;

beforeEach(() => {
    vi.clearAllMocks();
    track = {
        kind: 'track',
        id: '16188145708088931',
        title: 'Song',
        version: null,
        duration: 180,
        explicit: false,
        isrc: null,
        artist: { id: '1', name: 'Artist' },
        artists: [{ id: '1', name: 'Artist' }],
        album: null,
        trackNumber: 1,
        discNumber: 1,
        unavailable: false,
        audioQuality: 'LOSSLESS',
        recordingId: null,
        copyrights: [],
        source: { type: 'catalog' },
    } as unknown as Track;
    offlineStream.mockResolvedValue({
        url: 'blob:offline-copy',
        quality: 'LOSSLESS',
        probe: null,
        source: 'fallback',
    });
    prepareListen.mockResolvedValue(streamed('auto'));
});

afterEach(() => {
    setChosenSource(track.id, null);
});

describe('resolveStream with offline downloads', () => {
    test('plays the downloaded copy when selected even while online and another source is available', async () => {
        setChosenSource(track.id, 'offline');
        const info = await resolveStream(track, 'LOSSLESS');
        expect(info.url).toBe('blob:offline-copy');
        expect(info.quality).toBe('LOSSLESS');
        expect(prepareListen).not.toHaveBeenCalled();
    });

    test('an explicit stream source still streams instead of the downloaded copy', async () => {
        setChosenSource(track.id, 'newapi');
        prepareListen.mockResolvedValue({ ...streamed('newapi'), only: 'newapi' });
        const info = await resolveStream(track, 'LOSSLESS');
        expect(info.url).toBe('https://stream.test/a/newapi');
        expect(prepareListen).toHaveBeenCalledWith(track, 'LOSSLESS', expect.anything());
    });

    test('falls back to streaming if the downloaded copy no longer exists', async () => {
        offlineStream.mockResolvedValue(null);
        setChosenSource(track.id, 'offline');
        const info = await resolveStream(track, 'LOSSLESS');
        expect(info.url).toBe('https://stream.test/a/auto');
        expect(prepareListen).toHaveBeenCalledWith(track, 'LOSSLESS', expect.objectContaining({ attempt: 0 }));
    });
});
