/**
 * focus-state — a TINY shared store for the Focus timer's live state
 * ("everything here is dynamic").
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
// The preset ids the floating timer's arm command accepts — the SAME
// union the widget itself types its presets with.
import type {PresetId} from "@/lib/focus-settings";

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

/* ── Command dispatch helpers ──────────────────────────────────────
 * The FocusSessions widget is the ONLY owner of timer logic; every
 * other surface (the navbar's Focus menu, the status bar's focus
 * chip, the command palette) drives it through the same
 * praxam:focus-command window events. These helpers keep the dispatch
 * in one place so no caller re-implements the protocol. */

/** The command detail the floating timer's listener understands. */
export interface FocusCommandDetail {
    command: "start" | "arm" | "begin" | "pause-resume" | "stop" | "skip" | "show" | "hide" | "settings" | "stats";
    /** The preset to arm ("start"/"arm" only). */
    preset?: PresetId;
}

/** Dispatch one focus command — never duplicates timer logic, the
 *  widget's own listener executes it. */
export function dispatchFocusCommand(detail: FocusCommandDetail): void {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent("praxam:focus-command", {detail}));
}

/** Arm AND immediately begin the default 25-minute pomodoro session
 *  (the classic one-click entry). The begin dispatch is deferred one
 *  tick because the widget's listener re-binds its fresh closures only
 *  after the arm state settles — firing both commands synchronously
 *  would hand "begin" the pre-arm (idle) closure and no-op it. */
export function startDefaultFocusSession(): void {
    dispatchFocusCommand({command: "start", preset: "pomodoro"});
    window.setTimeout(() => dispatchFocusCommand({command: "begin"}), 80);
}

/** The one-click toggle the status-bar chip (and the command palette
 *  entry) share: idle → start the default 25-minute session; armed →
 *  begin the countdown; running/paused → pause or resume it. */
export function toggleFocusSession(): void {
    const mode = getFocusTimerState().mode;
    if (mode === "idle") {
        startDefaultFocusSession();
        return;
    }
    if (mode === "armed") {
        dispatchFocusCommand({command: "begin"});
        return;
    }
    dispatchFocusCommand({command: "pause-resume"});
}
