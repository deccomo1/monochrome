import { readJson, writeJson } from '@/engine/storage/local';
import type { Id } from '@/engine/types';
import { NoSourceError } from './errors';

export const BACKEND_SOURCE_KEYS = ['newapi', 'fallback', 'fallback2', 'index'] as const;
export const SOURCE_KEYS = [...BACKEND_SOURCE_KEYS, 'spectrima'] as const;

export type BackendSourceKey = (typeof BACKEND_SOURCE_KEYS)[number];
export type SourceKey = (typeof SOURCE_KEYS)[number];
export const isBackendSource = (source: SourceKey): source is BackendSourceKey =>
    (BACKEND_SOURCE_KEYS as readonly SourceKey[]).includes(source);
export type SourceChoice = SourceKey | 'offline';
export type StreamSource = SourceKey | 'auto';

type SongRef = { id: Id; title: string };
type FallbackListener = (song: SongRef, source: SourceKey) => void;

const KEY = 'song-sources';
const LIMIT = 2000;
const SUSPEND_MS = 10 * 60_000;

const listeners = new Set<() => void>();
const fallbackListeners = new Set<FallbackListener>();
const suspended = new Map<Id, number>();
const served = new Map<string, string>();

const isSource = (value: unknown): value is SourceKey => SOURCE_KEYS.some((key) => key === value);
const isChoice = (value: unknown): value is SourceChoice => value === 'offline' || isSource(value);

const load = (): Map<Id, SourceChoice> => {
    const stored = readJson<unknown>(KEY, null);
    if (!stored || typeof stored !== 'object') return new Map();
    return new Map(Object.entries(stored).filter((entry): entry is [Id, SourceChoice] => isChoice(entry[1])));
};

let choices: Map<Id, SourceChoice> | null = null;

const all = (): Map<Id, SourceChoice> => (choices ??= load());

const emit = (): void => listeners.forEach((listener) => listener());

export const subscribeSources = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

export const onSourceFallback = (listener: FallbackListener): (() => void) => {
    fallbackListeners.add(listener);
    return () => fallbackListeners.delete(listener);
};

export const chosenChoice = (id: Id): SourceChoice | null => all().get(id) ?? null;

export const chosenSource = (id: Id): SourceKey | null => {
    const choice = chosenChoice(id);
    return choice && choice !== 'offline' ? choice : null;
};

export const activeChoice = (id: Id): SourceChoice | null => {
    const until = suspended.get(id);
    if (until !== undefined) {
        if (Date.now() < until) return null;
        suspended.delete(id);
    }
    return chosenChoice(id);
};

export const activeSource = (id: Id): SourceKey | null => {
    const choice = activeChoice(id);
    return choice && choice !== 'offline' ? choice : null;
};

export const setChosenSource = (id: Id, source: SourceChoice | null): void => {
    const map = all();
    suspended.delete(id);
    map.delete(id);
    if (source) map.set(id, source);
    for (const key of map.keys()) {
        if (map.size <= LIMIT) break;
        map.delete(key);
    }
    try {
        writeJson(KEY, Object.fromEntries(map));
    } catch {
        emit();
        return;
    }
    emit();
};

export const suspendSource = (song: SongRef, source: SourceKey): void => {
    if (activeChoice(song.id) !== source) return;
    suspended.set(song.id, Date.now() + SUSPEND_MS);
    fallbackListeners.forEach((listener) => listener(song, source));
    emit();
};

export const isRateLimit = (error: unknown): boolean =>
    error instanceof NoSourceError && error.message === 'Play failed: 429';

export const isCurrentSource = (id: Id, source: StreamSource | null): boolean => {
    if (source === null) return true;
    const choice = activeChoice(id);
    if (choice === 'offline') return false;
    return source === (choice ?? 'auto');
};

export const sourceScopedId = (id: Id, source: SourceChoice | null): string => (source ? `${id}@${source}` : id);

export const noteServed = (id: Id, source: StreamSource, label: string): void => {
    const key = `${id}@${source}`;
    if (!label || served.get(key) === label) return;
    served.set(key, label);
    emit();
};

export const servedBySource = (id: Id, source: StreamSource): string | null => served.get(`${id}@${source}`) ?? null;
