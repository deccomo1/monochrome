import { useTranslation } from 'react-i18next';
import type { LocalAlbum } from '@/engine/local/albums';
import { localAlbumPath } from '@/engine/local/albums';
import { usePlayCollection } from '@/features/shared';
import { yearOf } from '@/lib/format';
import { useSetting } from '@/stores/settings';
import { MediaCard } from '@/ui';

const SEPARATOR = ' • ';

export function LocalAlbumCard({ album }: { album: LocalAlbum }) {
    const { t } = useTranslation();
    const compact = useSetting('compactAlbumCards');
    const playback = usePlayCollection({ key: `local-album:${album.id}` }, () => album.tracks);
    const year = yearOf(album.releaseDate);
    const subtitle = [
        album.artist.name,
        year ? String(year) : null,
        t('common.entities.track', { count: album.tracks.length }),
    ]
        .filter(Boolean)
        .join(SEPARATOR);

    return (
        <MediaCard
            title={album.title}
            subtitle={subtitle}
            cover={album.cover}
            href={localAlbumPath(album.id)}
            compact={compact}
            onPlay={playback.toggle}
            isPlaying={playback.playing}
        />
    );
}
