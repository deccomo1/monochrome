import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { downloadTrackBlob } from '@/engine/downloads/track';
import type { PlayerCore } from '@/engine/playback/core';
import { Preloader } from '@/engine/playback/preload';
import type { StreamInfo } from '@/engine/playback/stream';
import type { Track } from '@/engine/types';
import { prepareListen } from './listen';
import { fetchListen, playUrl } from './listen-source';
import {
    activeChoice,
    activeSource,
    chosenChoice,
    chosenSource,
    isCurrentSource,
    noteServed,
    onSourceFallback,
    servedBySource,
    setChosenSource,
} from './source-choice';

let serial = 0;
let track: Track;

const serve = (reply: (only: string | null, url: URL) => Response) => {
    const asked: URL[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(String(input), 'https://app.test');
        if (url.pathname === '/session') return Response.json({ session: 's', expires: 4_000_000_000 });
        if (url.pathname === '/v2/media') return new Response(new Uint8Array(64));
        if (url.pathname.startsWith('/a/')) return new Response(new Uint8Array(64));
        if (!url.pathname.startsWith('/v2/play/')) return new Response(null, { status: 404 });
        asked.push(url);
        return reply(url.searchParams.get('only'), url);
    });
    return asked;
};

const play = (name: string) =>
    Response.json({
        url: `https://node.test/a/${name}`,
        rid: name,
        exp: 0,
        quality: 'low',
        lossless: false,
        source: name,
    });
const missing = () => new Response(null, { status: 404 });

beforeEach(() => {
    serial += 1;
    track = {
        kind: 'track',
        id: `1618814570808893${10 + serial}`,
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
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

const mockTauri = (invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) => {
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };
};

describe('source choice', () => {
    test('is remembered per song and cleared by Automatic', () => {
        setChosenSource(track.id, 'fallback');
        expect(chosenSource(track.id)).toBe('fallback');
        expect(chosenSource('another')).toBeNull();
        expect(JSON.parse(localStorage.getItem('song-sources') ?? '{}')).toMatchObject({ [track.id]: 'fallback' });
        setChosenSource(track.id, null);
        expect(chosenSource(track.id)).toBeNull();
        expect(localStorage.getItem('song-sources')).not.toContain(track.id);
    });

    test('remembers the downloaded copy as a per-song choice without sending it as a stream source', () => {
        setChosenSource(track.id, 'offline');
        expect(chosenChoice(track.id)).toBe('offline');
        expect(chosenSource(track.id)).toBeNull();
        expect(activeChoice(track.id)).toBe('offline');
        expect(activeSource(track.id)).toBeNull();
        expect(JSON.parse(localStorage.getItem('song-sources') ?? '{}')).toMatchObject({ [track.id]: 'offline' });
        expect(isCurrentSource(track.id, 'auto')).toBe(false);
        expect(isCurrentSource(track.id, 'newapi')).toBe(false);
        expect(isCurrentSource(track.id, null)).toBe(true);
        setChosenSource(track.id, null);
        expect(chosenChoice(track.id)).toBeNull();
    });

    test('goes into the play request together with the failed id', () => {
        const url = new URL(playUrl('1', 'LOSSLESS', 'r1', 'fallback2'));
        expect(url.searchParams.get('only')).toBe('fallback2');
        expect(url.searchParams.get('failed')).toBe('r1');
        expect(new URL(playUrl('1', 'LOSSLESS')).searchParams.has('only')).toBe(false);
    });

    test('plays from the chosen source', async () => {
        const asked = serve((only) => play(only ?? 'auto'));
        setChosenSource(track.id, 'fallback');
        const listen = await prepareListen(track, 'LOW');
        expect(listen).toMatchObject({ only: 'fallback', url: 'https://node.test/a/fallback' });
        expect(asked).toHaveLength(1);
    });

    test('accepts the fourth (index/Cesium) source choice', async () => {
        const asked = serve((only) => play(only ?? 'auto'));
        setChosenSource(track.id, 'index');
        const listen = await prepareListen(track, 'LOW');
        expect(listen).toMatchObject({ only: 'index', url: 'https://node.test/a/index' });
        expect(asked.map((url) => url.searchParams.get('only'))).toEqual(['index']);
    });

    test('keeps the Spectrima key out of jukebox play URLs', () => {
        const url = new URL(playUrl('1', 'LOSSLESS', null, 'spectrima'));
        expect(url.searchParams.has('only')).toBe(false);
    });

    test('plays from Spectrima through the desktop bridge and shields its media', async () => {
        const invoke = vi.fn(async () => ({
            url: '/api/media/audio/tok',
            rid: 'r1',
            quality: 'lossless',
            source: 'Neon',
        }));
        mockTauri(invoke);
        const asked = serve(() => missing());
        setChosenSource(track.id, 'spectrima');
        const listen = await prepareListen(track, 'LOSSLESS');
        expect(invoke).toHaveBeenCalledWith('spectrima_play', { id: track.id, quality: 'lossless' });
        expect(asked).toHaveLength(0);
        expect(listen).toMatchObject({ only: 'spectrima', source: 'Spectrima', quality: 'LOSSLESS', rid: null });
        const url = new URL(listen.url);
        expect(`${url.origin}${url.pathname}`).toBe('https://api.jukebox.work/v2/media');
        expect(url.searchParams.get('u')).toBe('https://api.spectrima.org/api/media/audio/tok');
        expect(url.searchParams.get('s')).toBe('s');
    });

    test('fetches Spectrima streams through the proxied media URL', async () => {
        mockTauri(async () => ({ url: '/api/media/audio/tok', quality: 'lossless', source: 'Neon' }));
        serve(() => missing());
        const fetched = await fetchListen(track.id, 'LOSSLESS', { only: 'spectrima' });
        expect(fetched.descriptor).toMatchObject({ only: 'spectrima', quality: 'LOSSLESS' });
        expect(fetched.response.ok).toBe(true);
    });

    test('falls back to Automatic when Spectrima is missing', async () => {
        mockTauri(async () => {
            throw 'Play failed: 404';
        });
        const asked = serve((only) => play(only ?? 'auto'));
        setChosenSource(track.id, 'spectrima');
        const listen = await prepareListen(track, 'LOW');
        expect(listen).toMatchObject({ only: null, url: 'https://node.test/a/auto' });
        expect(asked.map((url) => url.searchParams.get('only'))).toEqual([null]);
        expect(activeSource(track.id)).toBeNull();
    });

    test('Automatic checks Spectrima when the jukebox has no source', async () => {
        const invoke = vi.fn(async () => ({
            url: '/api/media/audio/tok',
            quality: 'lossless',
            source: 'Neon',
        }));
        mockTauri(invoke);
        const asked = serve(() => missing());
        const listen = await prepareListen(track, 'LOSSLESS');
        expect(asked).toHaveLength(1);
        expect(listen).toMatchObject({ only: null, source: 'Spectrima', quality: 'LOSSLESS' });
        expect(chosenSource(track.id)).toBeNull();
    });

    test('Automatic downloads also check Spectrima when the jukebox has no source', async () => {
        mockTauri(async () => ({ url: '/api/media/audio/tok', quality: 'lossless', source: 'Neon' }));
        serve(() => missing());
        const fetched = await fetchListen(track.id, 'LOSSLESS', {});
        expect(fetched.descriptor).toMatchObject({ only: null, source: 'Spectrima', quality: 'LOSSLESS' });
        expect(fetched.response.ok).toBe(true);
    });

    test('falls back to Automatic once, says so, and keeps the choice', async () => {
        const asked = serve((only) => (only ? missing() : play('auto')));
        const told = vi.fn();
        const stop = onSourceFallback(told);
        setChosenSource(track.id, 'fallback2');
        expect(await prepareListen(track, 'LOW')).toMatchObject({ only: null, url: 'https://node.test/a/auto' });
        expect(await prepareListen(track, 'LOW')).toMatchObject({ only: null });
        stop();
        expect(told).toHaveBeenCalledTimes(1);
        expect(told).toHaveBeenCalledWith(track, 'fallback2');
        expect(asked.map((url) => url.searchParams.get('only'))).toEqual(['fallback2', null, null]);
        expect(chosenSource(track.id)).toBe('fallback2');
        expect(activeSource(track.id)).toBeNull();
        setChosenSource(track.id, 'fallback2');
        expect(activeSource(track.id)).toBe('fallback2');
    });

    test('a rate limit is not treated as a missing source', async () => {
        serve(() => new Response(null, { status: 429 }));
        setChosenSource(track.id, 'newapi');
        vi.useFakeTimers();
        const rejected = expect(prepareListen(track, 'LOW', { attempt: 9 })).rejects.toThrow();
        await vi.runAllTimersAsync();
        await rejected;
        expect(activeSource(track.id)).toBe('newapi');
    });

    test('streams from another source stop being current when the choice changes', () => {
        expect(isCurrentSource(track.id, 'auto')).toBe(true);
        setChosenSource(track.id, 'newapi');
        expect(isCurrentSource(track.id, 'auto')).toBe(false);
        expect(isCurrentSource(track.id, 'fallback')).toBe(false);
        expect(isCurrentSource(track.id, 'newapi')).toBe(true);
        expect(isCurrentSource(track.id, null)).toBe(true);
    });

    test('a preloaded stream from another source is dropped', () => {
        vi.useFakeTimers();
        const preloader = new Preloader({ active: null } as unknown as PlayerCore);
        preloader.store(track.id, { url: 'auto', source: 'auto', preloader: null } as unknown as StreamInfo);
        expect(preloader.get(track.id)).not.toBeNull();
        setChosenSource(track.id, 'fallback');
        expect(preloader.get(track.id)).toBeNull();
        setChosenSource(track.id, null);
        expect(preloader.get(track.id)).toBeNull();
    });

    test('remembers what each source delivered', () => {
        noteServed(track.id, 'fallback', 'FLAC 16/44.1');
        expect(servedBySource(track.id, 'fallback')).toBe('FLAC 16/44.1');
        expect(servedBySource(track.id, 'newapi')).toBeNull();
    });

    test('downloads use the chosen source and fall back when it is missing', async () => {
        const asked = serve((only) => (only === 'fallback2' ? missing() : play(only ?? 'auto')));
        setChosenSource(track.id, 'fallback');
        const chosen = await downloadTrackBlob(track, 'LOW', {});
        expect(chosen.source).toBe('fallback');
        setChosenSource(track.id, 'fallback2');
        const fallen = await downloadTrackBlob(track, 'LOW', {});
        expect(fallen.source).toBeNull();
        expect(asked.at(-1)?.searchParams.has('only')).toBe(false);
        expect(activeSource(track.id)).toBeNull();
    });
});
