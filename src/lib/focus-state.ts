/**
 * focus-state — a TINY shared store for the Focus timer's live state
 * (round 3, "everything here is dynamic").
 *
 * The FocusSessions widget owns the timer, but the navbar's Focus menu
 * also needs to KNOW the state so its session-control items can show
 * what is actually happening (a running countdown with the live
 * mm:ss + a pulsing indicator, "Resume" while held, a disabled Stop
 * while idle) instead of the old static "Start Countdown / Start ·
 * Pause · Resume / Stop Session" labels that never changed.
 *
 * The widget publishes (setFocusTimerState) on every mode/phase/clock
 * change; menu-bar subscribes through useFocusTimerState()
 * (useSyncExternalStore — no React context needed, works across the
 * navbar/page component boundary).
 */
import * as React from "react";

/** The timer's mode machine, mirrored from focus-timer.tsx. */
export type FocusTimerMode = "idle" | "armed" | "running" | "paused";

/** The phase kind currently counting down. */
export type FocusTimerPhase = "focus" | "short" | "long";

/** The published snapshot. */
export interface FocusTimerSnapshot {
    mode: FocusTimerMode;
    phase: FocusTimerPhase;
    /** Remaining ms in the CURRENT phase (frozen while paused). */
    remainingMs: number;
    /** Monotonic stamp of the last publish (ms). */
    updatedAt: number;
}

/** The idle snapshot (nothing armed, nothing counting). */
export const IDLE_FOCUS_SNAPSHOT: FocusTimerSnapshot = {
    mode: "idle",
    phase: "focus",
    remainingMs: 0,
    updatedAt: 0,
};

let snapshot: FocusTimerSnapshot = IDLE_FOCUS_SNAPSHOT;
const listeners = new Set<() => void>();

/** Publish a new snapshot (called by the FocusSessions widget). */
export function setFocusTimerState(next: Omit<FocusTimerSnapshot, "updatedAt">): void {
    const stamped: FocusTimerSnapshot = {...next, updatedAt: Date.now()};
    if (
        snapshot.mode === stamped.mode
        && snapshot.phase === stamped.phase
        && snapshot.remainingMs === stamped.remainingMs
    ) {
        return;
    }
    snapshot = stamped;
    for (const listener of listeners) {
        try {
            listener();
        } catch {
            /* a dead listener never blocks the rest */
        }
    }
}

/** Reset to idle (called when the session stops). */
export function resetFocusTimerState(): void {
    setFocusTimerState({mode: "idle", phase: "focus", remainingMs: 0});
}

/** Subscribe helper for useSyncExternalStore. */
function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Read the CURRENT snapshot (useSyncExternalStore's getSnapshot). */
export function getFocusTimerState(): FocusTimerSnapshot {
    return snapshot;
}

/** The React hook — re-renders the caller on every timer publish. */
export function useFocusTimerState(): FocusTimerSnapshot {
    return React.useSyncExternalStore(subscribe, getFocusTimerState, getFocusTimerState);
}

/** mm:ss for the remaining time (paused values included). */
export function formatFocusRemaining(remainingMs: number): string {
    const total = Math.max(0, Math.ceil(remainingMs / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
