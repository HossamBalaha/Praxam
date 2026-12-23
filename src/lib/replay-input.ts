/**
 * replay-input.ts — the pure core of the "Interactive Input (SSE)
 * Replay" feature (src/components/run-history.tsx).
 *
 * An interactive run's journal entry may carry `stdinLines` — every line
 * the client answered during the run, in order (recorded by
 * lib/run-journal.ts's accumulator). This module turns that recording
 * back into a NEW run:
 *
 *   ▸ BuildReplayPlan(lines, recordedAtMs?) — the PURE builder: the
 *     lines plus the delays to wait between them (a base gap per line,
 *     with jitter collapse when the recording carries send timestamps —
 *     sub-jitter deltas collapse to the base gap so a replay never
 *     machine-guns a prompt with 3 ms typing artifacts).
 *   ▸ FeedReplayPlan(runId, plan, opts) — posts each line to
 *     /api/run-input for the NEW run id, spaced by the plan's delays,
 *     abortable through an AbortSignal (the component's stop
 *     affordance).
 *   ▸ StartReplayInputRun(entry) — starts the file as a new run and
 *     feeds the plan: first a cancelable host event (the app's own
 *     event-bus pattern — a listener in ide/page.tsx can preventDefault
 *     and run the file through the app's own machinery), falling back
 *     to a direct POST /api/run whose SSE start event hands back the
 *     NEW run id.
 *
 * No React, no DOM beyond fetch/window-event guards — the unit tests
 * exercise the builder and the feed loop against a stubbed fetch.
 */

import type {HistoryEntry} from "@/components/run-history";

/** The base delay between replayed lines — enough for an input()-driven
 *  script to print its next prompt between answers, fast enough that a
 *  ten-question session still replays in ~3 s. */
export const REPLAY_STEP_GAP_MS = 250;

/** Delays SHORTER than this between two recorded lines are "jitter" —
 *  typing artifacts, terminal echo races, burst answers. They collapse
 *  to the base gap instead of replaying their true sub-second deltas. */
export const REPLAY_JITTER_COLLAPSE_MS = 1_000;

/** The longest pause a recorded session can replay — a coffee break
 *  between two answers is a human pause, not a script protocol. */
export const REPLAY_MAX_GAP_MS = 30_000;

/** One timed replay step. */
export interface ReplayPlanStep {
    /** The answer text (no trailing newline — /api/run-input adds one). */
    line: string;
    /** Milliseconds to wait BEFORE sending this step (after the previous). */
    delayMs: number;
}

/** The full timed plan BuildReplayPlan produces. */
export interface ReplayPlan {
    steps: ReplayPlanStep[];
}

/** The plan builder's tunables (tests shrink the gaps). */
export interface ReplayPlanOptions {
    gapMs?: number;
    jitterCollapseMs?: number;
    maxGapMs?: number;
}

/** Build the timed replay plan from recorded stdin lines.
 *
 *  Without send timestamps every step waits the base gap. WITH
 *  timestamps (`recordedAtMs`, parallel to `lines`) each inter-line
 *  delay reproduces the original pacing — except that deltas within the
 *  jitter window collapse to the base gap (typing artifacts) and deltas
 *  beyond the max clamp down (human pauses). The FIRST step always
 *  waits the base gap: the new run needs a beat to reach its first
 *  input() call before the first answer lands. Pure. */
export function BuildReplayPlan(
    lines: string[],
    recordedAtMs?: number[],
    opts: ReplayPlanOptions = {}
): ReplayPlan {
    const gap = typeof opts.gapMs === "number" && opts.gapMs >= 0 ? opts.gapMs : REPLAY_STEP_GAP_MS;
    const jitter = typeof opts.jitterCollapseMs === "number" && opts.jitterCollapseMs >= 0 ? opts.jitterCollapseMs : REPLAY_JITTER_COLLAPSE_MS;
    const max = typeof opts.maxGapMs === "number" && opts.maxGapMs > 0 ? opts.maxGapMs : REPLAY_MAX_GAP_MS;
    const steps: ReplayPlanStep[] = [];
    for (let i = 0; i < lines.length; i++) {
        let delayMs = gap;
        if (
            i > 0 &&
            Array.isArray(recordedAtMs) &&
            typeof recordedAtMs[i] === "number" &&
            typeof recordedAtMs[i - 1] === "number" &&
            recordedAtMs[i]! >= recordedAtMs[i - 1]!
        ) {
            const delta = recordedAtMs[i]! - recordedAtMs[i - 1]!;
            // Jitter collapse: short deltas are typing noise → the base
            // gap; long deltas are real pauses clamped to the max.
            delayMs = delta <= jitter ? gap : Math.min(max, Math.max(gap, delta));
        }
        steps.push({line: lines[i]!, delayMs});
    }
    return {steps};
}

/** The window event a replay dispatches before starting anything — the
 *  same event-bus pattern APP_RERUN_RUN / praxam:run-config-now use. A
 *  listener in the host page can e.preventDefault() to run the file
 *  through the app's OWN machinery (output panel, history, the works)
 *  and feed the plan itself; without a taker, StartReplayInputRun falls
 *  back to the direct POST /api/run path below. */
export const REPLAY_INPUT_EVENT = "praxam:replay-input";

/** The event's detail payload. */
export interface ReplayInputEventDetail {
    /** The full history entry (folder/file slugs, args, interpreter). */
    entry: HistoryEntry;
    /** The recorded lines, in order. */
    stdinLines: string[];
    /** The timed plan the fallback (or the host) feeds. */
    plan: ReplayPlan;
}

/** One SSE event frame from POST /api/run (the passthrough shape the
 *  app's own SSE consumers use). */
interface RunStreamEvent {
    type: string;
    runId?: string;
    text?: string;
    message?: string;
    [key: string]: unknown;
}

/** Outcome of one replay attempt. */
export interface ReplayRunResult {
    /** True when a host listener took the replay over. */
    hostHandled?: boolean;
    /** True when the whole plan was fed (a stop or an error cuts it short). */
    ok: boolean;
    /** How many lines were actually sent before the feed ended. */
    sent: number;
    /** The NEW run's id (null when the run never started). */
    runId: string | null;
    /** Why the replay ended early, when it did. */
    error?: string;
}

/** Abortable sleep — resolves after `ms` unless the signal aborts first
 *  (then the returned promise rejects with the abort reason, exactly
 *  like a fetch on the same controller would). */
function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException("Aborted", "AbortError"));
            return;
        }
        const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        signal?.addEventListener("abort", onAbort, {once: true});
    });
}

/** Feed a finished plan to a live run: each line POSTs to
 *  /api/run-input for `runId`, spaced by the step delays, until the
 *  plan ends, the signal aborts (the stop affordance) or a write fails
 *  (the run exited early — a partial replay is an honest result, not an
 *  error: the answers past the script's death were never going to be
 *  read). Never throws; the outcome reports what happened. */
export async function FeedReplayPlan(
    runId: string,
    plan: ReplayPlan,
    opts: {signal?: AbortSignal; onStep?: (sent: number, total: number) => void} = {}
): Promise<{ok: boolean; sent: number; aborted: boolean; error?: string}> {
    for (let i = 0; i < plan.steps.length; i++) {
        const step = plan.steps[i]!;
        try {
            await sleepAbortable(step.delayMs, opts.signal);
        } catch {
            return {ok: false, sent: i, aborted: true};
        }
        try {
            const res = await fetch("/api/run-input", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                ...(opts.signal ? {signal: opts.signal} : {}),
                body: JSON.stringify({runId, text: step.line}),
            });
            if (!res.ok) {
                // The run finished / never accepted input — stop feeding
                // the remaining lines; the run's own output explains why.
                return {ok: false, sent: i, aborted: false, error: `run-input rejected line ${i + 1} (HTTP ${res.status})`};
            }
        } catch (err) {
            if ((err as Error)?.name === "AbortError") {
                return {ok: false, sent: i, aborted: true};
            }
            return {ok: false, sent: i, aborted: false, error: (err as Error)?.message ?? "input write failed"};
        }
        opts.onStep?.(i + 1, plan.steps.length);
    }
    return {ok: true, sent: plan.steps.length, aborted: false};
}

/** Start the recorded session as a NEW run and feed the plan.
 *
 *  1) HOST TAKEOVER — dispatches the cancelable {@link REPLAY_INPUT_EVENT}
 *     with the entry + the plan. A preventDefault() listener (the host
 *     page) runs the file through the app's own run path; this helper
 *     then reports hostHandled and runs nothing itself.
 *  2) DIRECT FALLBACK — POSTs /api/run with the entry's recorded context
 *     (folder/file slugs, args, interpreter) and `interactive: true`,
 *     reads the SSE stream for the NEW run id (the start event), feeds
 *     the plan through {@link FeedReplayPlan}, and drains the stream so
 *     the child is never orphaned mid-run.
 */
export async function StartReplayInputRun(
    entry: HistoryEntry,
    opts: {signal?: AbortSignal; onProgress?: (info: {phase: "starting" | "feeding" | "done"; sent?: number; total?: number}) => void} = {}
): Promise<ReplayRunResult> {
    const stdinLines = (entry.stdinLines ?? []).filter((l) => typeof l === "string");
    const plan = BuildReplayPlan(stdinLines);
    const failed = (error: string, runId: string | null = null): ReplayRunResult => ({ok: false, sent: 0, runId, error});

    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        const evt = new CustomEvent<ReplayInputEventDetail>(REPLAY_INPUT_EVENT, {
            detail: {entry, stdinLines, plan},
            cancelable: true,
            bubbles: true,
        });
        window.dispatchEvent(evt);
        if (evt.defaultPrevented) {
            return {hostHandled: true, ok: true, sent: plan.steps.length, runId: null};
        }
    }

    if (!entry.folderSlug || !entry.fileSlug) {
        return failed("the entry has no recorded folder/file slugs — re-run it first so the replay can address the same file");
    }
    opts.onProgress?.({phase: "starting"});
    try {
        const res = await fetch("/api/run", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            ...(opts.signal ? {signal: opts.signal} : {}),
            body: JSON.stringify({
                folder: entry.folderSlug,
                file: entry.fileSlug,
                interactive: true,
                ...(Array.isArray(entry.args) && entry.args.length > 0 ? {args: entry.args} : {}),
                ...(entry.interpreter ? {interpreter: entry.interpreter} : {}),
            }),
        });
        if (!res.ok || !res.body) {
            const data = (await res.json().catch(() => ({}))) as {error?: string};
            return failed(data.error ?? `HTTP ${res.status}`);
        }

        // Read the SSE stream: capture the NEW run id from the start
        // event, begin feeding once it lands, and keep draining until
        // the run ends so the child is reaped by the route's own
        // finalize (a dropped reader mid-run would orphan the process).
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let runId: string | null = null;
        let streamDone = false;
        let feed: Promise<{ok: boolean; sent: number; aborted: boolean; error?: string}> | null = null;

        const applyEvent = (evt: RunStreamEvent): void => {
            if (evt.type === "start" && typeof evt.runId === "string") {
                runId = evt.runId;
                opts.onProgress?.({phase: "feeding"});
                feed = FeedReplayPlan(runId, plan, {signal: opts.signal, onStep: (sent, total) => opts.onProgress?.({phase: "feeding", sent, total})});
            } else if (evt.type === "end" || evt.type === "error") {
                streamDone = true;
            }
        };

        while (!streamDone) {
            const {done, value} = await reader.read();
            if (value) buffer += decoder.decode(value, {stream: true});
            const frames = buffer.split("\n\n");
            buffer = frames.pop() ?? "";
            for (const frame of frames) {
                for (const line of frame.split("\n")) {
                    if (!line.startsWith("data: ")) continue;
                    try {
                        applyEvent(JSON.parse(line.slice(6)) as RunStreamEvent);
                    } catch {
                        /* ignore malformed frames */
                    }
                }
            }
            if (done) break;
        }

        // TS cannot see the closure assignment inside applyEvent — read
        // the feed promise through a typed intermediate.
        const feedPromise = feed as Promise<{ok: boolean; sent: number; aborted: boolean; error?: string}> | null;
        if (!feedPromise) {
            // The stream ended before any start event (an immediate
            // error, or the abort fired pre-run) — nothing was fed.
            return {ok: false, sent: 0, runId, error: "the run ended before its start event — no input was fed"};
        }
        const feedOutcome = await feedPromise;
        opts.onProgress?.({phase: "done", sent: feedOutcome.sent, total: plan.steps.length});
        if (!feedOutcome.ok && !feedOutcome.aborted && feedOutcome.error) {
            return {ok: false, sent: feedOutcome.sent, runId, error: feedOutcome.error};
        }
        // An aborted feed is the user's own stop — the aborted flag IS
        // the explanation, no error string needed.
        return {ok: feedOutcome.ok, sent: feedOutcome.sent, runId};
    } catch (err) {
        if ((err as Error)?.name === "AbortError") {
            return {ok: false, sent: 0, runId: null, error: "aborted"};
        }
        return failed((err as Error)?.message ?? "the replay run failed to start");
    }
}
