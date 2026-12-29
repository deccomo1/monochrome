import { create } from 'zustand';
import { chosenChoice, servedBySource, subscribeSources } from '@/engine/api/source-choice';

interface Sources {
    chosen: typeof chosenChoice;
    served: typeof servedBySource;
}

const lookups = (): Sources => ({
    chosen: (id) => chosenChoice(id),
    served: (id, source) => servedBySource(id, source),
});

export const useSources = create<Sources>(lookups);

subscribeSources(() => useSources.setState(lookups()));
