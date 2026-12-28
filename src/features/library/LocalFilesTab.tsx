import { FolderOpen, LayoutGrid, ListMusic } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { groupLocalAlbums } from '@/engine/local/albums';
import { chooseLocalFolder, initLocalFiles, loadSavedFolder } from '@/engine/local/library';
import { localFilesSupport } from '@/engine/local/support';
import { LocalAlbumCard } from '@/features/local-album/LocalAlbumCard';
import { CollectionActions, NoMatches, usePlayCollection } from '@/features/shared';
import { i18n } from '@/i18n';
import { errorMessage } from '@/lib/error';
import { getTrackArtists } from '@/lib/track';
import { useLocalFiles } from '@/stores/localFiles';
import { Button, EmptyState, MediaGrid, Spinner, TextLink, ToggleGroup, toast } from '@/ui';
import { DesktopSyncPanel } from './DesktopSyncPanel';
import styles from './Library.module.css';
import { LocalTrackList } from './LocalTrackList';
import { useLocalView } from './localView';
import { matchQuery } from './matchQuery';

const SOURCE = { key: 'local-files' };

const report = (work: Promise<void>) =>
    void work.catch((error: unknown) => toast.error(i18n.t('library.local.accessFailed'), { description: errorMessage(error) }));

const choose = () => report(chooseLocalFolder());

function UnsupportedReason({ reason }: { reason: 'brave' | 'engine' | 'generic' }) {
    const { t } = useTranslation();
    if (reason === 'brave') return t('library.local.unsupported.brave', { flag: 'brave://flags/#file-system-access-api' });
    return (
        <Trans
            i18nKey={reason === 'engine' ? 'library.local.unsupported.engine' : 'library.local.unsupported.generic'}
            components={{ link: <TextLink href="https://helium.computer/" external children={null} /> }}
        />
    );
}

function Unsupported({ reason }: { reason: 'brave' | 'engine' | 'generic' }) {
    const { t } = useTranslation();
    return (
        <EmptyState
            icon={<FolderOpen />}
            title={t('library.local.unsupported.title')}
            description={<UnsupportedReason reason={reason} />}
        />
    );
}

function LocalFiles({ query }: { query: string }) {
    const { t } = useTranslation();
    const { status, folder, tracks: all } = useLocalFiles();
    const tracks = all.filter((track) => matchQuery(query, track.title, getTrackArtists(track), track.album?.title));
    const albums = useMemo(() => groupLocalAlbums(all), [all]);
    const shownAlbums = albums.filter((album) =>
        matchQuery(query, album.title, album.artist.name, ...album.tracks.map((track) => track.title))
    );
    const playback = usePlayCollection(SOURCE, () => tracks);
    const [view, setView] = useLocalView();

    useEffect(() => {
        report(initLocalFiles());
    }, []);

    if (status === 'idle') return <DesktopSyncPanel />;
    if (status === 'empty' || status === 'locked' || (status === 'ready' && !all.length))
        return (
            <>
                <DesktopSyncPanel />
                <EmptyState
                    icon={<FolderOpen />}
                    title={
                        status === 'ready'
                            ? t('library.local.noAudioFiles', { folder })
                            : t('library.local.playFromDevice')
                    }
                    description={t('library.local.selectDescription')}
                    action={
                        status === 'locked' ? (
                            <Button variant="primary" onClick={() => report(loadSavedFolder())}>
                                {t('library.local.loadFolder', { folder })}
                            </Button>
                        ) : (
                            <Button variant="primary" onClick={choose}>
                                {status === 'ready' ? t('library.local.changeFolder') : t('library.local.selectFolder')}
                            </Button>
                        )
                    }
                />
            </>
        );

    return (
        <>
            <DesktopSyncPanel />
            <div className={styles.listActions}>
                <CollectionActions playback={playback} playLabel={t('common.actions.play')}>
                    <Button onClick={choose} disabled={status === 'scanning'}>
                        {t('library.local.changeFolder')}
                    </Button>
                </CollectionActions>
                <span className={styles.localCount}>
                    {status === 'scanning' && <Spinner size="sm" />}
                    {t('library.local.summary', { folder, count: all.length })}
                </span>
                <ToggleGroup
                    label={t('library.local.view')}
                    size="sm"
                    value={view}
                    onChange={setView}
                    className={styles.viewToggle}
                    items={[
                        { value: 'albums', label: t('library.local.albumsView'), icon: <LayoutGrid /> },
                        { value: 'songs', label: t('library.local.songsView'), icon: <ListMusic /> },
                    ]}
                />
            </div>
            {view === 'albums' ? (
                shownAlbums.length ? (
                    <MediaGrid>
                        {shownAlbums.map((album) => (
                            <LocalAlbumCard key={album.id} album={album} />
                        ))}
                    </MediaGrid>
                ) : (
                    <NoMatches />
                )
            ) : tracks.length ? (
                <LocalTrackList tracks={tracks} source={SOURCE} />
            ) : (
                status === 'ready' && <NoMatches />
            )}
        </>
    );
}

export function LocalFilesTab({ query }: { query: string }) {
    const support = localFilesSupport();
    return support.supported ? <LocalFiles query={query} /> : <Unsupported reason={support.reason} />;
}
