import { AudioLines } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { servedLabel } from '@/engine/api/probe';
import { SOURCE_KEYS, type SourceChoice } from '@/engine/api/source-choice';
import { getPlayer } from '@/engine/playback/player';
import type { Track } from '@/engine/types';
import { useOfflineProbe, useOfflineStatus } from '@/stores/offline';
import { useSources } from '@/stores/sources';
import { MenuItem, MenuSeparator, MenuSubmenu } from '@/ui';

export function SourceMenu({ track }: { track: Track }) {
    const { t } = useTranslation();
    const { chosen, served } = useSources();
    const current = chosen(track.id);
    const saved = useOfflineStatus(track.id) === 'saved';
    const offlineProbe = useOfflineProbe(track.id);
    const choose = (source: SourceChoice | null) => getPlayer().chooseSource(track, source);
    return (
        <MenuSubmenu icon={<AudioLines />} label={t('shared.source.label')}>
            <MenuItem
                checked={!current || (current === 'offline' && !saved)}
                hint={served(track.id, 'auto')}
                onSelect={() => choose(null)}
            >
                {t('shared.source.automatic')}
            </MenuItem>
            <MenuSeparator />
            {SOURCE_KEYS.map((source) => (
                <MenuItem
                    key={source}
                    checked={current === source}
                    hint={served(track.id, source)}
                    onSelect={() => choose(source)}
                >
                    {t('shared.source.numbered', { number: SOURCE_KEYS.indexOf(source) + 1 })}
                </MenuItem>
            ))}
            {saved && (
                <>
                    <MenuSeparator />
                    <MenuItem
                        checked={current === 'offline'}
                        hint={offlineProbe ? servedLabel(offlineProbe) : null}
                        onSelect={() => choose('offline')}
                    >
                        {t('shared.offline.downloaded')}
                    </MenuItem>
                </>
            )}
        </MenuSubmenu>
    );
}
