export interface LocalSyncStatus {
    folder: string | null;
    url: string | null;
    token: string;
    scanning: boolean;
    trackCount: number;
    albumCount: number;
    error: string | null;
}

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

const tauri = (): Invoke | null =>
    (window as { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__?.invoke ?? null;

export const localSyncSupported = (): boolean => tauri() !== null;

const call = async (cmd: string): Promise<LocalSyncStatus | null> => {
    const invoke = tauri();
    if (!invoke) return null;
    try {
        return (await invoke(cmd)) as LocalSyncStatus;
    } catch {
        return null;
    }
};

export const localSyncStatus = (): Promise<LocalSyncStatus | null> => call('local_sync_status');
export const localSyncChooseFolder = (): Promise<LocalSyncStatus | null> => call('local_sync_choose_folder');
export const localSyncRescan = (): Promise<LocalSyncStatus | null> => call('local_sync_rescan');
export const localSyncClear = (): Promise<LocalSyncStatus | null> => call('local_sync_clear');
