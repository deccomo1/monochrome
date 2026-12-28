import { getFolderHandle, saveFolderHandle, subscribeFolderHandles } from '@/engine/downloads/settings';
import type { Track } from '@/engine/types';
import { isAbortError } from '@/lib/async';
import { fileToTrack, releaseTrack, walkAudioFiles } from './scan';

type LocalFilesStatus = 'idle' | 'empty' | 'locked' | 'scanning' | 'ready';

export interface LocalFilesSnapshot {
    status: LocalFilesStatus;
    folder: string | null;
    tracks: readonly Track[];
}

const KEY = 'local_folder_handle';
const BATCH = 25;

let snapshot: LocalFilesSnapshot = { status: 'idle', folder: null, tracks: [] };
let handle: FileSystemDirectoryHandle | null = null;
let generation = 0;
const listeners = new Set<() => void>();

const update = (patch: Partial<LocalFilesSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((listener) => listener());
};

export const localFilesSnapshot = (): LocalFilesSnapshot => snapshot;

export const subscribeLocalFiles = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

const byArtist = (a: Track, b: Track) => a.artist.name.localeCompare(b.artist.name);

const scan = async (directory: FileSystemDirectoryHandle) => {
    const run = ++generation;
    snapshot.tracks.forEach(releaseTrack);
    const tracks: Track[] = [];
    update({ status: 'scanning', folder: directory.name, tracks: [] });
    try {
        for await (const { file, path } of walkAudioFiles(directory)) {
            let track: Track;
            try {
                track = await fileToTrack(file, path);
            } catch (error) {
                console.warn(`[local] Skipping unreadable file "${path}"`, error);
                continue;
            }
            if (run !== generation) return [...tracks, track].forEach(releaseTrack);
            tracks.push(track);
            if (tracks.length % BATCH === 0) update({ tracks: [...tracks] });
        }
        if (run === generation) update({ status: 'ready', tracks: tracks.sort(byArtist) });
    } catch (error) {
        if (run === generation) {
            tracks.forEach(releaseTrack);
            update({ status: 'empty', folder: null, tracks: [] });
        }
        throw error;
    }
};

const permitted = async (directory: FileSystemDirectoryHandle, prompt: boolean) => {
    const state = prompt
        ? await directory.requestPermission({ mode: 'read' })
        : await directory.queryPermission({ mode: 'read' });
    return state === 'granted';
};

let initializing: Promise<void> | null = null;

const restore = async (): Promise<void> => {
    handle = await getFolderHandle(KEY);
    if (!handle) return update({ status: 'empty' });
    if (await permitted(handle, false).catch(() => false)) return scan(handle);
    update({ status: 'locked', folder: handle.name });
};

export const initLocalFiles = (): Promise<void> => (initializing ??= restore());

/**
 * Start the local-folder scan if needed and wait until it settles. Returns the
 * live local tracks (with fresh blob audio/cover URLs), or an empty list when
 * no folder is available or access is still locked.
 */
export const readyLocalTracks = async (): Promise<readonly Track[]> => {
    try {
        await initLocalFiles();
    } catch {
        // A failed restore leaves the snapshot empty; callers treat that as no local files.
    }
    while (snapshot.status === 'scanning') {
        await new Promise<void>((resolve) => {
            const off = subscribeLocalFiles(() => {
                if (snapshot.status === 'scanning') return;
                off();
                resolve();
            });
        });
    }
    return snapshot.tracks;
};

export const loadSavedFolder = async (): Promise<void> => {
    if (handle && (await permitted(handle, true))) await scan(handle);
};

export const chooseLocalFolder = async (): Promise<void> => {
    let picked: FileSystemDirectoryHandle;
    try {
        picked = await window.showDirectoryPicker({ id: 'music-folder', mode: 'read' });
    } catch (error) {
        if (isAbortError(error)) return;
        throw error;
    }
    handle = picked;
    initializing ??= Promise.resolve();
    await saveFolderHandle(KEY, picked);
    await scan(picked);
};

subscribeFolderHandles((key, saved) => {
    if (key !== KEY || !initializing || saved === handle) return;
    initializing = restore();
});
