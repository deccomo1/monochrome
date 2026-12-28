import {
    clearPlaybackSession,
    ensurePlaybackSession,
    playbackSessionProblem,
    type SessionProblem,
} from '@/engine/api/session';
import { reportPlay } from '@/engine/api/listen-source';
import type { PlayerCore } from './core';
import {
    decideMidPlayRecovery,
    failureKey,
    FAILURE_DEDUPE_MS,
    nextListenAttempt,
    nextRecoveryAttempt,
    recoveryProgressed,
    shouldRenewSession,
    type RecoveryBudget,
} from './failover';

export class Recovery {
    private lastRenewAt = 0;
    private checkingSession = false;
    private lastFailure: { key: string; at: number } | null = null;
    private budget: RecoveryBudget | null = null;

    constructor(private readonly core: PlayerCore) {
        core.events.on('time', () => {
            if (!this.budget) return;
            const at = core.active.currentTime || 0;
            if (recoveryProgressed(this.budget, core.track?.id ?? null, at)) this.budget = null;
        });
    }

    recoverMidPlay(): boolean {
        const core = this.core;
        const track = core.track;
        if (!track) return false;
        const decision = decideMidPlayRecovery(
            core.midPlayRecovery,
            track.id,
            core.active.currentTime || 0,
            Date.now()
        );
        core.midPlayRecovery = decision.state;
        if (!decision.retry) return false;
        const rec = decision.state;
        core.setBuffering(true);
        core.events.emit('log', `mid-play retry ${rec.count} at ${rec.pos.toFixed(1)}`);
        setTimeout(() => {
            if (core.track?.id === track.id && core.midPlayRecovery === rec) void core.playFromQueue(rec.pos);
        }, decision.delayMs);
        return true;
    }

    // Called from PlayerCore.reportUnavailable when a recovery load itself fails.
    recoverLoadFailure(): boolean {
        return this.tryRecover();
    }

    private tryRecover(): boolean {
        const core = this.core;
        const track = core.track;
        if (!track) return false;
        const budget = nextRecoveryAttempt(
            this.budget,
            track.id,
            core.active.currentTime || 0,
            Date.now()
        );
        if (!budget) return false;
        this.budget = budget;
        if (this.recoverMidPlay() || this.failover()) return true;
        this.budget = null;
        return false;
    }

    failover(): boolean {
        const core = this.core;
        const track = core.track;
        const stream = core.stream;
        if (!track || !stream?.listenId) return false;
        const attempt = nextListenAttempt(stream.attempt);
        if (attempt === null) return false;
        core.listenRetry = { id: track.id, attempt, failed: stream.rid };
        core.preloader.discard(track.id);
        core.setBuffering(true);
        core.events.emit('log', `source failover ${attempt} from ${stream.rid ?? 'unknown'}`);
        void core.playFromQueue(core.active.currentTime || 0, { gesture: true });
        return true;
    }

    async retryStream(): Promise<void> {
        const core = this.core;
        const src = core.active.currentSrc || core.active.src;
        const { sequence } = core;
        let problem: SessionProblem | null = null;
        if (src && !this.checkingSession) {
            this.checkingSession = true;
            try {
                problem = await playbackSessionProblem(src);
                if (problem === 'rejected' && shouldRenewSession(this.lastRenewAt, Date.now())) {
                    clearPlaybackSession();
                    this.lastRenewAt = Date.now();
                    await ensurePlaybackSession(true);
                    await core.playFromQueue(core.active.currentTime || 0);
                    return;
                }
            } finally {
                this.checkingSession = false;
            }
        }
        if (core.sequence !== sequence) return;
        this.failStream(problem);
    }

    private failStream(problem: SessionProblem | null = null): void {
        const core = this.core;
        const key = failureKey(core.stream?.listenId ?? null, core.active.src, core.track?.id ?? null);
        const now = Date.now();
        if (key && this.lastFailure?.key === key && now - this.lastFailure.at < FAILURE_DEDUPE_MS) {
            if (!problem) core.skipUnavailable(core.track);
            return;
        }
        if (!problem && this.tryRecover()) return;
        this.budget = null;
        this.lastFailure = key ? { key, at: now } : null;
        core.listenRetry = null;
        core.midPlayRecovery = null;
        reportPlay(core.stream?.rid, { ok: false });
        core.events.emit('log', `playback failed at ${(core.active.currentTime || 0).toFixed(1)}`);
        core.active.pause();
        core.setLoading(false);
        const media = core.active.error;
        core.reportUnavailable(
            core.track,
            media ? { code: media.code, message: media.message, session: problem } : undefined,
            problem
        );
        if (!problem) core.skipUnavailable(core.track);
    }
}
