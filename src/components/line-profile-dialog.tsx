"use client";

/**
 * line-profile-dialog.tsx — the OUTPUT SURFACE of Run ▸ Line & Memory
 * Profile .
 *
 * Why this exists: the profiler used to run as a SILENT fetch — the
 * click gave zero feedback for the whole run (seconds on real
 * scripts), then two toasts flashed by and the only persistent output
 * was a heat gutter. The user literally asked "where do I find its
 * output?". The dialog now opens the INSTANT the command fires (with
 * a skeleton + live "profiling <file>" state) and becomes the
 * persistent output: summary chips, the slowest-lines table (rows
 * jump to the line in the editor), the tracemalloc memory table, and
 * a pointer to the heat gutter.
 */
import * as React from "react";
import {Gauge, MemoryStick, Timer, TriangleAlert} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Badge} from "@/components/ui/badge";
import {Skeleton} from "@/components/ui/skeleton";
import {cn} from "@/lib/utils";

/** The /api/line-profile response the page passes down. */
export interface LineProfileResult {
    ok: boolean;
    error?: string;
    lines?: Record<string, number>;
    slowest?: Array<{ line: number; us: number; text: string }>;
    totalUs?: number;
    memory?: Array<{ func: string; bytes: number; count: number }>;
}

export function LineProfileDialog({
                                      open,
                                      onOpenChange,
                                      fileName,
                                      mode,
                                      phase,
                                      result,
                                      onGoToLine,
                                  }: {
    open: boolean;
    onOpenChange: (v: boolean) => void;
    /** The profiled file (display only). */
    fileName: string;
    /** "line" | "memory" | "both" — what was recorded. */
    mode: "line" | "memory" | "both";
    /** "running" while the fetch is in flight, "done" once it lands. */
    phase: "running" | "done";
    /** The latest result (ok=false carries the error). */
    result: LineProfileResult | null;
    /** Jump the editor to a line (slowest-lines rows). */
    onGoToLine?: (line: number) => void;
}) {
    const hasLine = mode === "line" || mode === "both";
    const hasMemory = mode === "memory" || mode === "both";
    const slowest = result?.slowest ?? [];
    const memory = (result?.memory ?? []).filter((m) => m.bytes > 0);
    const totalUs = result?.totalUs ?? 0;

    const fmtUs = (us: number): string =>
        us >= 1_000_000 ? `${(us / 1_000_000).toFixed(2)} s`
            : us >= 1_000 ? `${(us / 1_000).toFixed(2)} ms`
                : `${us.toFixed(0)} µs`;
    const fmtBytes = (b: number): string =>
        b >= 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB`
            : b >= 1024 ? `${(b / 1024).toFixed(1)} KB`
                : `${b} B`;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col overflow-hidden gap-3">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 flex-wrap">
                        <Gauge className="size-4 text-amber-500"/>
                        Line &amp; Memory Profile
                        <Badge variant="secondary" className="max-w-[240px] truncate text-[10px] font-normal"
                               title={fileName}>
                            {fileName || "—"}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                            {mode === "both" ? "timing + memory" : mode === "memory" ? "memory only" : "timing only"}
                        </Badge>
                    </DialogTitle>
                    <DialogDescription>
                        Per-line timing (heat gutter in the editor) and tracemalloc memory deltas — the full
                        breakdown lives here.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-3" role="main"
                     aria-label="Line profile output">
                    {/* ── running state — opens the instant the command fires */}
                    {phase === "running" && (
                        <div className="space-y-3" role="status" aria-label={`Profiling ${fileName}`}>
                            <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2.5">
                                <Timer className="size-4 animate-pulse text-amber-500 shrink-0"/>
                                <p className="text-xs">
                                    Profiling <span className="font-medium">{fileName}</span> — the script is
                                    executing under the tracer; results appear the moment it finishes.
                                </p>
                            </div>
                            <div className="space-y-2">
                                <Skeleton className="h-8 w-full"/>
                                <Skeleton className="h-8 w-11/12"/>
                                <Skeleton className="h-8 w-10/12"/>
                                <Skeleton className="h-8 w-9/12"/>
                            </div>
                        </div>
                    )}

                    {/* ── error state */}
                    {phase === "done" && result && !result.ok && (
                        <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 space-y-1.5"
                             role="alert">
                            <div className="flex items-center gap-2">
                                <TriangleAlert className="size-4 text-red-500 shrink-0"/>
                                <p className="text-xs font-medium">Profile failed</p>
                            </div>
                            <p className="text-xs text-red-600 dark:text-red-400 break-words font-mono">
                                {result.error ?? "Unknown error."}
                            </p>
                        </div>
                    )}

                    {/* ── success state */}
                    {phase === "done" && result?.ok && (
                        <>
                            {/* summary chips */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                {hasLine && (
                                    <Badge variant="outline" className="text-[10px] gap-1" title="Total recorded execution time">
                                        <Timer className="size-3"/>
                                        {fmtUs(totalUs)}
                                    </Badge>
                                )}
                                {hasLine && slowest.length > 0 && (
                                    <Badge variant="outline" className="text-[10px] gap-1"
                                           title="The single slowest line">
                                        Slowest L{slowest[0].line} · {fmtUs(slowest[0].us)}
                                    </Badge>
                                )}
                                {hasMemory && memory.length > 0 && (
                                    <Badge variant="outline" className="text-[10px] gap-1"
                                           title="The function that retained the most memory">
                                        <MemoryStick className="size-3"/>
                                        Top: {memory[0].func} +{fmtBytes(memory[0].bytes)}
                                    </Badge>
                                )}
                                <span className="flex-1"/>
                                <span className="text-[10px] text-muted-foreground">
                                    the editor gutter heats by per-line time
                                </span>
                            </div>

                            {/* slowest-lines table */}
                            {hasLine && (
                                <div className="space-y-1.5">
                                    <p className="text-xs font-semibold flex items-center gap-1.5">
                                        <Timer className="size-3.5 text-amber-500"/>
                                        Slowest lines
                                    </p>
                                    {slowest.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">
                                            No per-line timings were recorded (the script may have finished before
                                            the tracer caught a line event).
                                        </p>
                                    ) : (
                                        <div className="rounded-md border overflow-hidden">
                                            <table className="w-full text-xs" role="grid"
                                                   aria-label="Slowest lines">
                                                <thead className="bg-muted">
                                                <tr className="[&>th]:border-b [&>th]:px-2 [&>th]:py-1.5 [&>th]:text-left [&>th]:font-medium">
                                                    <th className="w-12">Line</th>
                                                    <th className="w-24">Time</th>
                                                    <th className="w-14 text-right">%</th>
                                                    <th>Source</th>
                                                </tr>
                                                </thead>
                                                <tbody>
                                                {slowest.map((row, i) => {
                                                    const pct = totalUs > 0 ? (row.us / totalUs) * 100 : 0;
                                                    return (
                                                        <tr key={`${row.line}-${i}`}
                                                            className={cn(
                                                                "cursor-pointer hover:bg-accent/50 focus-visible:bg-accent/50 transition-colors",
                                                                i % 2 === 1 && "bg-muted/30"
                                                            )}
                                                            tabIndex={0}
                                                            onClick={() => onGoToLine?.(row.line)}
                                                            onKeyDown={(e) => {
                                                                if (e.key === "Enter" || e.key === " ") {
                                                                    e.preventDefault();
                                                                    onGoToLine?.(row.line);
                                                                }
                                                            }}
                                                            title={`Jump to line ${row.line} in the editor`}
                                                        >
                                                            <td className="px-2 py-1 border-b border-border/40 font-mono tabular-nums">
                                                                {row.line}
                                                            </td>
                                                            <td className="px-2 py-1 border-b border-border/40 font-mono tabular-nums">
                                                                {fmtUs(row.us)}
                                                            </td>
                                                            <td className="px-2 py-1 border-b border-border/40 font-mono tabular-nums text-right text-muted-foreground">
                                                                {pct.toFixed(1)}
                                                            </td>
                                                            <td className="px-2 py-1 border-b border-border/40 font-mono break-all">
                                                                {row.text || "—"}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* memory table */}
                            {hasMemory && (
                                <div className="space-y-1.5">
                                    <p className="text-xs font-semibold flex items-center gap-1.5">
                                        <MemoryStick className="size-3.5 text-icon-info"/>
                                        Memory deltas (tracemalloc, per function)
                                    </p>
                                    {memory.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">
                                            No positive memory deltas were recorded for this run.
                                        </p>
                                    ) : (
                                        <div className="rounded-md border overflow-hidden">
                                            <table className="w-full text-xs" role="grid"
                                                   aria-label="Memory deltas per function">
                                                <thead className="bg-muted">
                                                <tr className="[&>th]:border-b [&>th]:px-2 [&>th]:py-1.5 [&>th]:text-left [&>th]:font-medium">
                                                    <th>Function</th>
                                                    <th className="w-24 text-right">Retained</th>
                                                    <th className="w-20 text-right">Blocks</th>
                                                </tr>
                                                </thead>
                                                <tbody>
                                                {memory.map((m, i) => (
                                                    <tr key={`${m.func}-${i}`}
                                                        className={cn(i % 2 === 1 && "bg-muted/30")}>
                                                        <td className="px-2 py-1 border-b border-border/40 font-mono break-all">
                                                            {m.func}
                                                        </td>
                                                        <td className="px-2 py-1 border-b border-border/40 font-mono tabular-nums text-right">
                                                            +{fmtBytes(m.bytes)}
                                                        </td>
                                                        <td className="px-2 py-1 border-b border-border/40 font-mono tabular-nums text-right text-muted-foreground">
                                                            {m.count}
                                                        </td>
                                                    </tr>
                                                ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* gutter hint */}
                            <p className="text-[11px] text-muted-foreground flex items-start gap-1.5">
                                <Gauge className="size-3.5 shrink-0 mt-0.5 text-amber-500"/>
                                <span>
                                    The editor&apos;s gutter now shows a heat strip per line (amber = slower) —
                                    click a row above to jump straight to it. Re-run after edits to refresh.
                                </span>
                            </p>
                        </>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
