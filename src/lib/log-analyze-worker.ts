/**
 * log-analyze-worker.ts — the WEB WORKER half of the Log Analyzer's
 * "Expanded Log Analyzer Capacity" (src/components/log-analyzer-dialog.tsx).
 *
 * The dialog used to run the chunked scan on the MAIN THREAD (one
 * setTimeout macrotask per 200 KB chunk) — the UI stayed painted between
 * chunks, but the scan itself still competed with the renderer for the
 * same thread on 10 MB inputs. This worker moves the whole chunk loop
 * OFF the main thread: the dialog posts {type:"analyze", text} in, the
 * worker streams live {type:"progress", …, tally} messages out (the
 * dialog keeps its exact progressive UI — the analyzed-bytes line and
 * bar), and finishes with {type:"done", summary}.
 *
 * Self-contained by design: the analysis core below imports ONLY the
 * pure per-chunk functions (planLogChunks / newLogTallyState /
 * accumulateLogTallyChunk / finishLogTally) from lib/log-analyze.ts —
 * the same state machine the synchronous and main-thread drivers use,
 * so the worker's summary can never drift from analyzeLogChunked's.
 * The core takes the `post` function as a parameter, which makes it
 * unit-testable in Node (no Worker global there) and SSR-safe (the
 * module's bottom listener registration is guarded on typeof self —
 * "use client" modules still get evaluated during server prerender,
 * where `self` does not exist).
 *
 * Spawned from the dialog with:
 *   new Worker(new URL("@/lib/log-analyze-worker.ts", import.meta.url))
 * (Next 16 resolves the "@/…" alias inside the worker entry) and
 * TERMINATED on dialog close / re-run (see the dialog's effect cleanup).
 */

import {
    accumulateLogTallyChunk,
    finishLogTally,
    newLogTallyState,
    planLogChunks,
    type LogSummary,
} from "@/lib/log-analyze";

/** The request the dialog posts in (one analyze job per worker). */
export interface LogAnalyzeWorkerRequest {
    type: "analyze";
    text: string;
}

/** The live per-chunk tally riding every progress message — the three
 *  level counts a consumer could render mid-scan without waiting for
 *  the finished summary. */
export interface LogAnalyzeWorkerTally {
    errorCount: number;
    warningCount: number;
    infoCount: number;
}

/** Every message the worker posts out. */
export type LogAnalyzeWorkerResponse =
    | {
        type: "progress";
        /** 0..1 fraction of the planned characters scanned so far. */
        fraction: number;
        /** Honest analyzed/original character counts (the dialog's
         *  "analyzed X of Y (Z% of the file)" line). */
        analyzedChars: number;
        originalChars: number;
        tally: LogAnalyzeWorkerTally;
    }
    | {type: "done"; summary: LogSummary}
    | {type: "error"; message: string};

/** The worker scope shape this file talks to — cast through unknown
 *  because the module is ALSO compiled into the DOM-lib program (the
 *  dialog imports its TYPES; SSR evaluates the module), while at worker
 *  runtime `self` is a DedicatedWorkerGlobalScope whose postMessage
 *  takes a single message argument. */
interface WorkerPort {
    postMessage: (message: LogAnalyzeWorkerResponse) => void;
    addEventListener: (type: "message", listener: (event: MessageEvent<LogAnalyzeWorkerRequest>) => void) => void;
}

/** Run one analyze job: plan the line-aligned chunks, scan each and
 *  post a progress message after every chunk (the same honest numbers
 *  the main-thread progressive driver reports), then post the finished
 *  summary. Any throw degrades to an error message — the dialog falls
 *  back to the main-thread path instead of hanging. Takes `post` as a
 *  parameter so unit tests can drive it with a capturing callback. */
export function AnalyzeLogChunks(
    text: string,
    post: (message: LogAnalyzeWorkerResponse) => void
): void {
    try {
        const plan = planLogChunks(text ?? "");
        if (plan.chunks.length === 0) {
            // Mirror the progressive driver: an empty plan still yields
            // the empty-input summary ("".split("\n") is [""]).
            post({type: "done", summary: finishLogTally(newLogTallyState(plan))});
            return;
        }
        const state = newLogTallyState(plan);
        const totalChars = Math.max(1, plan.chunks.reduce((sum, ch) => sum + ch.text.length, 0));
        for (let k = 0; k < plan.chunks.length; k++) {
            const chunk = plan.chunks[k]!;
            accumulateLogTallyChunk(state, chunk);
            const last = k === plan.chunks.length - 1;
            post({
                type: "progress",
                // chunk texts lose the inter-chunk newlines on join, so
                // the final tick reports the EXACT plan numbers instead
                // of the slightly-under running sum (same rule as the
                // main-thread driver).
                fraction: last ? 1 : Math.min(1, state.doneChars / totalChars),
                analyzedChars: last ? plan.analyzedChars : Math.min(plan.originalChars, state.doneChars),
                originalChars: plan.originalChars,
                tally: {
                    errorCount: state.errorCount,
                    warningCount: state.warningCount,
                    infoCount: state.infoCount,
                },
            });
        }
        post({type: "done", summary: finishLogTally(state)});
    } catch (err) {
        post({
            type: "error",
            message: err instanceof Error ? err.message : "The worker log analysis failed.",
        });
    }
}

// The single entry point — the worker scope, guarded so a Node / SSR
// evaluation of this module (no worker `self` there) registers nothing
// and throws nothing. One analyze request per worker lifetime: the
// dialog terminates and re-spawns a fresh worker per file.
const rawScope: unknown = typeof self !== "undefined" ? self : undefined;
const workerPort: WorkerPort | undefined =
    rawScope &&
    typeof (rawScope as WorkerPort).postMessage === "function" &&
    typeof (rawScope as WorkerPort).addEventListener === "function"
        ? (rawScope as WorkerPort)
        : undefined;

if (workerPort) {
    workerPort.addEventListener("message", (event) => {
        const data = event.data;
        if (!data || typeof data !== "object" || data.type !== "analyze" || typeof data.text !== "string") return;
        AnalyzeLogChunks(data.text, (message) => workerPort.postMessage(message));
    });
}
