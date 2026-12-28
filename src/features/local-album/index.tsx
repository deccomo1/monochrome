import { Disc3 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'wouter';
import type { LocalAlbum } from '@/engine/local/albums';
import { groupLocalAlbums } from '@/engine/local/albums';
import { initLocalFiles } from '@/engine/local/library';
import { CollectionActions, usePageAccent, usePlayCollection } from '@/features/shared';
import { formatDuration, totalDuration, yearOf } from '@/lib/format';
import { useLocalFiles } from '@/stores/localFiles';
import { ButtonLink, EmptyState, MediaGrid, PageHeader, PageSkeleton } from '@/ui';
import { LocalAlbumCard } from './LocalAlbumCard';
import styles from './LocalAlbum.module.css';
import { LocalAlbumTracks } from './LocalAlbumTracks';

function LocalAlbumView({ album, albums }: { album: LocalAlbum; albums: LocalAlbum[] }) {
    const { t } = useTranslation();
    const playback = usePlayCollection({ key: `local-album:${album.id}` }, () => album.tracks);
    usePageAccent(album.cover);

    const year = yearOf(album.releaseDate);
    const artistKey = album.artist.name.trim().toLowerCase();
    const related = albums.filter(
        (item) => item.id !== album.id && item.artist.name.trim().toLowerCase() === artistKey
    );

    return (
        <>
            <title>{t('catalog.track.documentTitle', { title: album.title, artist: album.artist.name })}</title>
            <PageHeader
                title={album.title}
                type={t('library.localAlbum.type')}
                cover={album.cover}
                meta={[
                    album.artist.name,
                    year ? String(year) : null,
                    t('common.entities.track', { count: album.tracks.length }),
                    formatDuration(totalDuration(album.tracks)),
                ]}
                actions={
                    <CollectionActions
                        playback={playback}
                        playLabel={t('catalog.album.play')}
                        disabled={!album.tracks.length}
                    />
                }
            />
            <LocalAlbumTracks album={album} />
            {related.length > 0 && (
                <section className={styles.shelves}>
                    <h2 className={styles.sectionTitle}>
                        {t('library.localAlbum.moreFrom', { artist: album.artist.name })}
                    </h2>
                    <MediaGrid>
                        {related.map((item) => (
                            <LocalAlbumCard key={item.id} album={item} />
                        ))}
                    </MediaGrid>
                </section>
            )}
        </>
    );
}

export default function LocalAlbumPage() {
    const { t } = useTranslation();
    const { id = '' } = useParams<{ id: string }>();
    const { status, tracks } = useLocalFiles();
    const [loadFailed, setLoadFailed] = useState(false);

    useEffect(() => {
        void initLocalFiles().catch(() => setLoadFailed(true));
    }, []);

    const albums = useMemo(() => groupLocalAlbums(tracks), [tracks]);
    const album = albums.find((item) => item.id === id);

    if (album) return <LocalAlbumView key={album.id} album={album} albums={albums} />;

    if (status === 'idle' || (status === 'scanning' && !loadFailed && !tracks.length)) return <PageSkeleton />;

    return (
        <EmptyState
            icon={<Disc3 />}
            title={t('library.localAlbum.notFound.title')}
            description={t('library.localAlbum.notFound.description')}
            action={
                <ButtonLink href="/library" variant="primary">
                    {t('library.localAlbum.openLibrary')}
                </ButtonLink>
            }
        />
    );
}
