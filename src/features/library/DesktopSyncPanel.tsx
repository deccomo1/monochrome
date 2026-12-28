import { Check, Copy, RefreshCw, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    localSyncChooseFolder,
    localSyncClear,
    localSyncRescan,
    localSyncStatus,
    localSyncSupported,
    type LocalSyncStatus,
} from '@/engine/desktop/localSync';
import { Button, Spinner, toast } from '@/ui';
import styles from './Library.module.css';

export function DesktopSyncPanel() {
    const { t } = useTranslation();
    const supported = localSyncSupported();
    const [status, setStatus] = useState<LocalSyncStatus | null>(null);
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState<string | null>(null);
    const mounted = useRef(true);

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    useEffect(() => {
        if (!supported) return;
        let cancelled = false;
        const refresh = async () => {
            const next = await localSyncStatus();
            if (!cancelled && next) setStatus(next);
        };
        void refresh();
        const timer = setInterval(() => void refresh(), 2000);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [supported]);

    if (!supported) return null;

    const run = async (work: () => Promise<LocalSyncStatus | null>) => {
        if (busy) return;
        setBusy(true);
        try {
            const next = await work();
            if (mounted.current && next) setStatus(next);
        } finally {
            if (mounted.current) setBusy(false);
        }
    };

    const copy = async (key: string, value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(key);
            toast.success(t('library.local.sync.copied'));
            setTimeout(() => mounted.current && setCopied((current) => (current === key ? null : current)), 1500);
        } catch {
            // Clipboard access can be blocked; the value stays selectable in the UI.
        }
    };

    const ready = Boolean(status?.folder && status.url && !status.error);
    const scanning = Boolean(status?.scanning);

    return (
        <div className={styles.syncPanel}>
            <div className={styles.syncInfo}>
                <span className={styles.syncIcon} aria-hidden="true">
                    <Smartphone />
                </span>
                <div className={styles.syncText}>
                    <span className={styles.syncTitle}>{t('library.local.sync.title')}</span>
                    <span className={styles.syncDesc}>
                        {!status?.folder
                            ? t('library.local.sync.description')
                            : scanning
                              ? t('library.local.sync.scanning', { folder: status.folder })
                              : status.error
                                ? status.error
                                : t('library.local.sync.ready', {
                                      folder: status.folder,
                                      count: status.albumCount,
                                      tracks: status.trackCount,
                                  })}
                    </span>
                    {ready && <span className={styles.syncDesc}>{t('library.local.sync.instructions')}</span>}
                </div>
            </div>

            {ready && status?.url ? (
                <>
                    <div className={styles.syncCredentials}>
                        <span className={styles.syncField}>
                            <span className={styles.syncFieldLabel}>{t('library.local.sync.address')}</span>
                            <button
                                type="button"
                                className={styles.syncValue}
                                title={t('library.local.sync.copy')}
                                onClick={() => void copy('url', status?.url ?? '')}
                            >
                                {status.url}
                                {copied === 'url' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                            </button>
                        </span>
                        <span className={styles.syncField}>
                            <span className={styles.syncFieldLabel}>{t('library.local.sync.pairingCode')}</span>
                            <button
                                type="button"
                                className={styles.syncValue}
                                title={t('library.local.sync.copy')}
                                onClick={() => void copy('token', status.token)}
                            >
                                {status.token}
                                {copied === 'token' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                            </button>
                        </span>
                    </div>
                    <div className={styles.syncActions}>
                        <Button
                            size="sm"
                            variant="ghost"
                            icon={<RefreshCw />}
                            disabled={busy || scanning}
                            onClick={() => void run(localSyncRescan)}
                        >
                            {t('library.local.sync.rescan')}
                        </Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void run(localSyncClear)}
                        >
                            {t('library.local.sync.stop')}
                        </Button>
                    </div>
                </>
            ) : (
                <div className={styles.syncActions}>
                    {!status?.folder ? (
                        <Button
                            size="sm"
                            variant="primary"
                            disabled={busy}
                            icon={<Smartphone />}
                            onClick={() => void run(localSyncChooseFolder)}
                        >
                            {t('library.local.sync.chooseFolder')}
                        </Button>
                    ) : (
                        <>
                            <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => void run(localSyncChooseFolder)}
                            >
                                {t('library.local.sync.chooseDifferent')}
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => void run(localSyncClear)}
                            >
                                {t('library.local.sync.stop')}
                            </Button>
                        </>
                    )}
                    {scanning && <Spinner size="sm" />}
                </div>
            )}
        </div>
    );
}
