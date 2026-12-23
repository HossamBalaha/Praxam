"use client";

/**
 *  — the Run Queue dialog.
 *
 * Live view of every run currently executing on the server (the same
 * registry /api/stop uses — served by GET /api/run/queue). Polls
 * every 2 s while open. Each row: what is running, for how long
 * (ticking), whether its stdin is open (interactive), and a Stop
 * button.
 *
 * RUN-ALL PROGRESS DEEP LINKING: every IN-FLIGHT Run-All batch file row
 * carries a clickable progress bar — clicking dispatches the
 * "praxam:focus-batch-output" window event ({batchId, fileName} — see
 * {@link FOCUS_BATCH_OUTPUT_EVENT}) so the page-level listener can
 * focus that file's output, and visually marks the focused row. The
 * batch id comes from the registry's composite child keys
 * (`<batchId>#<runId>`, how /api/run-all registers every batch child
 * for the stop sweep) correlated against the per-file rows; the file
 * name is the batch-relative path after the label's folder segment
 * (batch children register the label "Folder/sub/file.py").
 */
import * as React from "react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Crosshair, Layers, Square} from "lucide-react";

/** The window event a clickable in-flight batch row dispatches — the
 *  deep-link contract the page-level listener (ide/page.tsx) consumes:
 *
 *      window.addEventListener("praxam:focus-batch-output", (e) => {
 *          const {batchId, fileName} = (e as CustomEvent).detail;
 *          // focus that batch file's output (open the file + the
 *          // output panel / batch dialog row)
 *      });
 *
 *  detail: {batchId: string, fileName: string} — batchId is the batch's
 *  SSE start-event id; fileName is the batch-relative file path (the
 *  BatchResult.file shape, e.g. "sub/tool.py"). */
export const FOCUS_BATCH_OUTPUT_EVENT = "praxam:focus-batch-output";

/** The deep-link event's detail payload. */
export interface FocusBatchOutputDetail {
    batchId: string;
    fileName: string;
}

interface QueueRun {
    runId: string;
    label: string;
    kind: string;
    startedAt: number;
    durationMs: number;
    pid?: number;
    interpreter?: string;
    interactive: boolean;
    alive: boolean;
    /** Future-proof passthrough: /api/run/queue may enrich rows with the
     *  batch identity directly (batchId + batch-relative file path); the
     *  dialog uses these when present and derives them otherwise. */
    batchId?: string;
    fileName?: string;
}

function fmtDuration(ms: number): string {
    const s = Math.floor(ms / 1000);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    return `${m}m ${String(s % 60).padStart(2, "0")}s`;
}

/** The batch-relative file path a Run-All child row's label carries.
 *  Batch children register the label "Folder/sub/file.py" (runOne's
 *  folderName/fileName pair) — everything after the FIRST slash is the
 *  batch-relative path, the exact BatchResult.file identity. */
function fileNameFromLabel(label: string): string | null {
    const slash = label.indexOf("/");
    if (slash < 0) return null;
    const rest = label.slice(slash + 1);
    return rest.length > 0 ? rest : null;
}

export function RunQueueDialog({
                                   open,
                                   onOpenChange,
                                   onStop,
                               }: {
    open: boolean;
    onOpenChange: (v: boolean) => void;
    /** Stop by runId (reuses the existing /api/stop flow). */
    onStop: (runId: string) => void;
}) {
    const [runs, setRuns] = React.useState<QueueRun[]>([]);
    const [, forceTick] = React.useState(0);
    /** The row the user deep-linked last ({batchId}#{fileName}) — stays
     *  visually marked while its file is still in flight. */
    const [focusedKey, setFocusedKey] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (!open) return;
        let cancelled = false;
        const poll = async () => {
            try {
                const res = await fetch("/api/run/queue");
                if (!res.ok) return;
                const data = (await res.json()) as { runs?: QueueRun[] };
                if (!cancelled) setRuns(data.runs ?? []);
            } catch {
                /* server unreachable — keep the last snapshot */
            }
        };
        void poll();
        const t = setInterval(poll, 2000);
        const ticker = setInterval(() => forceTick((n) => n + 1), 1000);
        return () => {
            cancelled = true;
            clearInterval(t);
            clearInterval(ticker);
        };
    }, [open]);

    /* Batch identity resolution — one pass over the polled rows: the
     * registry's composite keys (`batchId#runId`) hand the batch id for
     * every Run-All child, which correlates to the well-labeled per-file
     * row carrying the same runId. Rows whose payload already carries
     * batchId/fileName (a future queue enrichment) win over derivation. */
    const batchOfRun = new Map<string, string>();
    for (const r of runs) {
        const hash = r.runId.indexOf("#");
        if (hash > 0) batchOfRun.set(r.runId.slice(hash + 1), r.runId.slice(0, hash));
    }
    const deepLink = (r: QueueRun): FocusBatchOutputDetail | null => {
        if (!r.alive || r.kind !== "run-all") return null;
        const batchId = r.batchId ?? batchOfRun.get(r.runId);
        const fileName = r.fileName ?? fileNameFromLabel(r.label);
        if (!batchId || !fileName) return null;
        return {batchId, fileName};
    };

    /** The deep-link click — dispatch the focus event and mark the row. */
    const focusBatchOutput = (detail: FocusBatchOutputDetail) => {
        window.dispatchEvent(new CustomEvent(FOCUS_BATCH_OUTPUT_EVENT, {detail}));
        setFocusedKey(`${detail.batchId}#${detail.fileName}`);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {/* 50% bigger (max-w-[48rem] ≈ 768px; was max-w-lg)
          and paths WRAP instead of clipping — same treatment as the
          Scheduled Runs dialog. */}
            <DialogContent className="sm:max-w-[48rem]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Layers className="size-4"/>
                        Run Queue
                    </DialogTitle>
                    <DialogDescription>
                        Every script currently executing on the server — foreground
                        and background runs alike. Polls every 2 seconds. Click an
                        in-flight Run-All row&rsquo;s progress bar to focus its batch output.
                    </DialogDescription>
                </DialogHeader>

                {runs.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                        Nothing is running right now.
                    </p>
                ) : (
                    <ul className="space-y-1.5 max-h-[30rem] overflow-auto">
                        {runs.map((r) => {
                            const link = deepLink(r);
                            const focused = link !== null && focusedKey === `${link.batchId}#${link.fileName}`;
                            return (
                            <li
                                key={r.runId}
                                className={
                                    "flex items-center gap-2 rounded-md border border-border px-2.5 py-2 " +
                                    (focused ? "ring-2 ring-emerald-500/50 bg-emerald-500/5 border-emerald-500/40" : "")
                                }
                            >
                <span
                    className={`size-2 rounded-full shrink-0 ${
                        r.alive ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
                    }`}
                    title={r.alive ? "Executing" : "Finishing / cleaning up"}
                />
                                <div className="flex-1 min-w-0">
                                    {/* break-all — long paths stay fully
                          readable, no ellipsis, no horizontal scrollbar. */}
                                    <p className="text-xs font-medium break-all">{r.label}</p>
                                    <p className="text-[10px] text-muted-foreground break-all">
                                        {fmtDuration(r.durationMs)}
                                        {r.interpreter ? ` · ${r.interpreter}` : ""}
                                        {r.interactive ? " · interactive stdin" : ""}
                                        {r.pid ? ` · pid ${r.pid}` : ""}
                                        {!r.alive && " · finishing"}
                                        {focused && " · focused"}
                                    </p>
                                </div>
                                {link && (
                                    /* The in-flight Run-All file's CLICKABLE progress bar —
                                    * the deep-link affordance. The elapsed-seconds fill is
                                    * honest (a queue row knows the run's age, not its
                                    * completion share); the click is the point. */
                                    <button
                                        type="button"
                                        onClick={() => focusBatchOutput(link)}
                                        className="group flex w-28 shrink-0 flex-col items-end gap-1 rounded-md px-1 py-0.5 text-[9px] text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        title={`Focus this file's batch output (${link.fileName})`}
                                        aria-label={`Focus the batch output of ${link.fileName}`}
                                        aria-pressed={focused}
                                    >
                                        <span className="flex items-center gap-1">
                                            <Crosshair className="size-2.5 opacity-70 group-hover:opacity-100"/>
                                            focus output
                                        </span>
                                        <span
                                            className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                                            role="progressbar"
                                            aria-hidden
                                        >
                                            <span
                                                className="block h-full rounded-full bg-emerald-500/70 animate-pulse"
                                                style={{width: `${Math.min(100, Math.round((Math.max(r.durationMs, 0) / 60_000) * 100))}%`}}
                                            />
                                        </span>
                                    </button>
                                )}
                                {r.alive && (
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-7 gap-1 text-xs shrink-0 hover:border-red-400 hover:text-red-400"
                                        onClick={() => onStop(r.runId)}
                                        title="Stop this run (SIGTERM, then SIGKILL)"
                                    >
                                        <Square className="size-3"/>
                                        Stop
                                    </Button>
                                )}
                            </li>
                            );
                        })}
                    </ul>
                )}
            </DialogContent>
        </Dialog>
    );
}
