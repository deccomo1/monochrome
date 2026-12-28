export const MAX_LISTEN_ATTEMPT = 3;
export const MID_PLAY_RETRIES = 3;
export const MID_PLAY_WINDOW_MS = 60_000;
export const SESSION_RENEW_INTERVAL_MS = 60_000;
export const UNAVAILABLE_DEDUPE_MS = 30_000;
export const STALL_TIMEOUT_MS = 12_000;
export const MAX_SKIPS_IN_A_ROW = 5;
export const STALL_RECOVERY_MS = 3_000;
export const STALL_PREEMPT_GRACE_MS = 6_000;
export const STALL_PREEMPT_BUFFER_S = 8;
export const MAX_RECOVERY_ATTEMPTS = 5;
export const RECOVERY_BUDGET_MS = 20_000;
export const RECOVERY_STABLE_S = 5;
export const FAILURE_DEDUPE_MS = 2_000;

export interface MidPlayRecovery {
    id: string;
    count: number;
    pos: number;
    at: number;
}

type RecoveryDecision =
    { retry: false; state: MidPlayRecovery | null } | { retry: true; state: MidPlayRecovery; delayMs: number };

export const decideMidPlayRecovery = (
    state: MidPlayRecovery | null,
    trackId: string,
    position: number,
    now: number
): RecoveryDecision => {
    let rec = state;
    if (!rec || rec.id !== trackId || now - rec.at > MID_PLAY_WINDOW_MS) {
        if (position < 1) return { retry: false, state };
        rec = { id: trackId, count: 0, pos: position, at: now };
    }
    if (rec.count >= MID_PLAY_RETRIES) return { retry: false, state: null };
    const count = rec.count + 1;
    const next = { id: trackId, count, pos: position >= 1 ? position : rec.pos, at: now };
    return { retry: true, state: next, delayMs: 750 * 2 ** (count - 1) };
};

export interface StallState {
    starved: boolean;
    loading: boolean;
    bufferedAhead: number;
    stalledMs: number;
    played: boolean;
}

// Decide when a silent media element should be reloaded. Before the current load has
// actually produced audio, allow a longer first-byte grace; once audio was flowing, a
// short buffer stall is enough to retry, and a download that stalls with a healthy
// buffer is only pre-empted when the remaining audio runs low.
export const shouldRecoverStall = (state: StallState): boolean => {
    if (!state.played) return state.starved && state.stalledMs >= STALL_TIMEOUT_MS;
    if (state.starved) return state.stalledMs >= STALL_RECOVERY_MS;
    if (!state.loading) return false;
    return state.stalledMs >= STALL_PREEMPT_GRACE_MS && state.bufferedAhead <= STALL_PREEMPT_BUFFER_S;
};

export interface RecoveryBudget {
    trackId: string;
    since: number;
    attempts: number;
    pos: number;
}

export const nextRecoveryAttempt = (
    current: RecoveryBudget | null,
    trackId: string,
    pos: number,
    now: number
): RecoveryBudget | null => {
    if (!current || current.trackId !== trackId) return { trackId, since: now, attempts: 1, pos };
    if (current.attempts >= MAX_RECOVERY_ATTEMPTS || now - current.since > RECOVERY_BUDGET_MS) return null;
    return { ...current, attempts: current.attempts + 1 };
};

export const recoveryProgressed = (
    budget: RecoveryBudget | null,
    trackId: string | null,
    position: number
): boolean => !!budget && budget.trackId === trackId && position >= budget.pos + RECOVERY_STABLE_S;

export const nextListenAttempt = (failedAttempt: number | null): number | null => {
    if (failedAttempt === null) return null;
    const attempt = failedAttempt + 1;
    return attempt > MAX_LISTEN_ATTEMPT ? null : attempt;
};

export const failureKey = (listenId: string | null, src: string, trackId: string | null): string | null =>
    listenId || src || trackId;

export const isRetryableMediaError = (code: number | undefined): boolean => code === 2 || code === 4;

export const shouldRenewSession = (lastRenewAt: number, now: number): boolean =>
    now - lastRenewAt > SESSION_RENEW_INTERVAL_MS;

export const isDuplicateUnavailable = (
    last: { id: string; at: number } | null,
    trackId: string,
    now: number
): boolean => !!last && last.id === trackId && now - last.at < UNAVAILABLE_DEDUPE_MS;
