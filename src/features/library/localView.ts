import { useState } from 'react';

export type LocalView = 'albums' | 'songs';

const KEY = 'libraryLocalFilesView';

const read = (): LocalView => (localStorage.getItem(KEY) === 'songs' ? 'songs' : 'albums');

export function useLocalView(): [LocalView, (view: LocalView) => void] {
    const [view, setView] = useState(read);
    const update = (next: LocalView) => {
        localStorage.setItem(KEY, next);
        setView(next);
    };
    return [view, update];
}
