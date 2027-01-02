import type { ListenDescriptor, Quality } from '../types';
import { openAudioUrl } from './direct-audio';
import { NoSourceError } from './errors';

const SPECTRIMA_ORIGIN = 'https://api.spectrima.org';
const SPECTRIMA_API_ROOT = `${SPECTRIMA_ORIGIN}/api`;

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

const tauri = (): Invoke | null =>
    typeof window !== 'undefined'
        ? ((window as { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__?.invoke ?? null)
        : null;

interface SpectrimaReply {
    url?: unknown;
    quality?: unknown;
    lossless?: unknown;
}

const qualityParam = (quality: Quality): 'low' | 'high' | 'lossless' => {
    const q = String(quality || '').toUpperCase();
    if (q === 'LOW') return 'low';
    if (q === 'HIGH') return 'high';
    return 'lossless';
};

const servedQuality = (reply: SpectrimaReply, requested: Quality): Quality => {
    if (reply.lossless === true || reply.quality === 'lossless') return 'LOSSLESS';
    if (reply.quality === 'low') return 'LOW';
    if (reply.quality === 'high' || reply.lossless === false) return 'HIGH';
    return requested;
};

const playError = (error: unknown): NoSourceError => {
    const message = error instanceof Error ? error.message : String(error ?? '');
    const status = /Play failed:\s*(\d+)/.exec(message)?.[1];
    return new NoSourceError(status ? `Play failed: ${status}` : undefined);
};

export const requestSpectrimaPlay = async (
    id: string,
    quality: Quality,
    { attempt = 0, signal, automatic = false }: { attempt?: number; signal?: AbortSignal; automatic?: boolean } = {}
): Promise<ListenDescriptor> => {
    signal?.throwIfAborted();
    const q = qualityParam(quality);
    let reply: SpectrimaReply;
    const invoke = tauri();
    if (invoke) {
        try {
            reply = (await invoke('spectrima_play', { id, quality: q })) as SpectrimaReply;
        } catch (error) {
            signal?.throwIfAborted();
            throw playError(error);
        }
    } else {
        const url = `${SPECTRIMA_API_ROOT}/v2/play/${encodeURIComponent(id)}?q=${q}`;
        let response: Response;
        try {
            response = await fetch(url, { cache: 'no-store', ...(signal ? { signal } : {}) });
        } catch (error) {
            if (signal?.aborted) throw error;
            throw playError(error);
        }
        if (response.status === 404) throw new NoSourceError();
        if (!response.ok) throw new NoSourceError(`Play failed: ${response.status}`);
        reply = (await response.json()) as SpectrimaReply;
    }
    signal?.throwIfAborted();
    const raw = typeof reply.url === 'string' ? reply.url : '';
    if (!raw) throw new NoSourceError();
    const media = new URL(raw, `${SPECTRIMA_API_ROOT}/`).href;
    const url = await openAudioUrl(media);
    return {
        url,
        sourceUrl: media,
        listenId: id,
        attempt,
        rid: null,
        source: 'Spectrima',
        only: automatic ? null : 'spectrima',
        qualityRequested: quality,
        quality: servedQuality(reply, quality),
        playbackType: 'direct',
    };
};
