import type { QueueSnapshot } from '@/engine/playback/queue-model';
import type { Track } from '@/engine/types';

export const isLocalTrack = (track: Track | null | undefined): boolean =>
    !!track && track.source.type === 'local';

const normalizePath = (value: string): string =>
    value
        .replace(/\\/g, '/')
        .replace(/^\.?\/+/, '')
        .trim();

/** Folder-relative path for a local track, falling back to the id (`local-<path>`). */
export const localPathOf = (track: Track): string => {
    if (track.source.type !== 'local') return '';
    const explicit = track.source.localPath;
    if (explicit && explicit.trim()) return normalizePath(explicit);
    return normalizePath(track.id.startsWith('local-') ? track.id.slice('local-'.length) : '');
};

const isBlobUrl = (value: string | null | undefined): boolean =>
    typeof value === 'string' && value.startsWith('blob:');

/**
 * Swap stored local-file entries for the live tracks from the current folder
 * scan (which carry fresh blob audio/cover URLs and the audio probe). Entries
 * whose file is gone are kept but marked unavailable.
 */
export const hydrateLocalTracks = (tracks: readonly Track[], localTracks: readonly Track[]): Track[] => {
    if (!tracks.some(isLocalTrack)) return [...tracks];

    const byPath = new Map<string, Track>();
    const byId = new Map<string, Track>();
    for (const live of localTracks) {
        if (!isLocalTrack(live)) continue;
        const path = localPathOf(live).toLowerCase();
        if (path && !byPath.has(path)) byPath.set(path, live);
        if (!byId.has(live.id)) byId.set(live.id, live);
    }

    return tracks.map((track) => {
        if (track.source.type !== 'local') return track;
        const path = localPathOf(track).toLowerCase();
        const live = (path && byPath.get(path)) || byId.get(track.id);
        if (live) return live;

        const cover = track.album?.cover;
        return {
            ...track,
            unavailable: true,
            source: { ...track.source, audioUrl: '' },
            album: track.album && isBlobUrl(cover) ? { ...track.album, cover: null } : track.album,
        };
    });
};

/**
 * Replace local entries in a persisted queue snapshot with live tracks while
 * keeping queue order, shuffle order and entry uids intact. Returns null when
 * nothing changed.
 */
export const hydrateLocalQueue = (snapshot: QueueSnapshot, localTracks: readonly Track[]): QueueSnapshot | null => {
    const entries = [...snapshot.queue, ...snapshot.shuffled];
    if (!entries.some((entry) => isLocalTrack(entry.track))) return null;

    const hydrated = hydrateLocalTracks(
        entries.map((entry) => entry.track),
        localTracks
    );
    let changed = false;
    const replace = (entry: QueueSnapshot['queue'][number], track: Track | undefined) => {
        if (!track || track === entry.track) return entry;
        changed = true;
        return { ...entry, track };
    };
    const queue = snapshot.queue.map((entry, index) => replace(entry, hydrated[index]));
    const offset = snapshot.queue.length;
    const shuffled = snapshot.shuffled.map((entry, index) => replace(entry, hydrated[offset + index]));
    return changed ? { ...snapshot, queue, shuffled } : null;
};
