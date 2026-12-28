import type { Player } from '@/engine/playback/player';
import type { Track, Unsubscribe } from '@/engine/types';
import { hydrateLocalQueue, hydrateLocalTracks, isLocalTrack } from './hydrate';
import { initLocalFiles, localFilesSnapshot, readyLocalTracks, subscribeLocalFiles } from './library';

/**
 * Hydrate stored local tracks (playlists, recent history, etc.) against the
 * live local folder scan, waiting for the scan when needed.
 */
export const resolveLocalTracks = async (tracks: readonly Track[]): Promise<Track[]> => {
    if (!tracks.some(isLocalTrack)) return [...tracks];
    return hydrateLocalTracks(tracks, await readyLocalTracks());
};

/**
 * Update persisted local tracks in the player queue once the local folder is
 * ready. Keeps queue order/shuffle/index and the current track in sync.
 */
export const hydratePlayerQueue = (player: Player): boolean => {
    if (localFilesSnapshot().status !== 'ready') return false;
    const core = player.core;
    const next = hydrateLocalQueue(core.queue.snapshot(), localFilesSnapshot().tracks);
    if (!next) return false;

    const previousTrack = core.track;
    core.queue.restore(next);
    const current = core.queue.current?.track ?? null;
    if (current && previousTrack?.id === current.id && previousTrack !== current) core.restoreTrack();
    core.notify();
    return true;
};

/**
 * Start the local folder scan when the app boots and keep local queue entries
 * hydrated whenever the scan finishes (also after the user loads a folder).
 */
export const attachLocalFilesToQueue = (player: Player): Unsubscribe => {
    const sync = () => {
        hydratePlayerQueue(player);
    };
    const off = subscribeLocalFiles(sync);
    void initLocalFiles().then(sync, () => undefined);
    return off;
};
