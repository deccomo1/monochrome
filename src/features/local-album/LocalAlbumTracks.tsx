import { Disc3 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LocalAlbum } from '@/engine/local/albums';
import type { Track } from '@/engine/types';
import { playTracksFrom, TrackMenu, trackTitle, type PlaySource } from '@/features/shared';
import { formatTime } from '@/lib/format';
import { getTrackArtists } from '@/lib/track';
import { usePlayer } from '@/stores/player';
import { TrackList, TrackRow } from '@/ui';
import styles from './LocalAlbum.module.css';

const groupByDisc = (tracks: readonly Track[]): [number, Track[]][] => {
    const discs = new Map<number, Track[]>();
    for (const track of tracks) {
        const disc = track.discNumber > 0 ? track.discNumber : 1;
        discs.set(disc, [...(discs.get(disc) ?? []), track]);
    }
    return [...discs];
};

export function LocalAlbumTracks({ album }: { album: LocalAlbum }) {
    const { t } = useTranslation();
    const currentId = usePlayer((state) => state.track?.id ?? null);
    const playing = usePlayer((state) => state.status === 'playing' || state.status === 'loading');
    const source: PlaySource = { key: `local-album:${album.id}` };

    const play = (track: Track) => {
        if (track.id === currentId) {
            void usePlayer.getState().togglePlay();
            return;
        }
        const index = album.tracks.findIndex((item) => item.id === track.id);
        void playTracksFrom(album.tracks, Math.max(0, index), source);
    };

    const renderTrack = (track: Track, index: number) => (
        <TrackRow
            key={track.id}
            title={trackTitle(track)}
            index={track.trackNumber > 0 ? track.trackNumber : index + 1}
            artists={getTrackArtists(track)}
            duration={track.duration ? formatTime(track.duration) : ''}
            active={track.id === currentId}
            playing={track.id === currentId && playing}
            onPlay={() => play(track)}
            renderMenu={() => <TrackMenu track={track} />}
        />
    );

    const discs = groupByDisc(album.tracks);
    if (discs.length < 2) {
        return (
            <TrackList label={album.title}>
                {album.tracks.map((track, index) => renderTrack(track, index))}
            </TrackList>
        );
    }

    return (
        <>
            {discs.map(([disc, tracks]) => (
                <section key={disc} className={styles.disc} aria-label={t('catalog.album.disc', { number: disc })}>
                    <h3 className={styles.discTitle}>
                        <Disc3 aria-hidden="true" />
                        {t('catalog.album.disc', { number: disc })}
                    </h3>
                    <TrackList label={t('catalog.album.discLabel', { title: album.title, number: disc })}>
                        {tracks.map((track, index) => renderTrack(track, index))}
                    </TrackList>
                </section>
            ))}
        </>
    );
}
