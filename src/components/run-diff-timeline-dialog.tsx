"use client";

import * as React from "react";
import {
    Columns2,
    GitCompareArrows,
    Image as ImageIcon,
    Timer,
    TriangleAlert,
    Variable,
} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Skeleton} from "@/components/ui/skeleton";
import {cn} from "@/lib/utils";
import {loadHistory, type HistoryEntry} from "@/components/run-history";
import {
    loadReplayTracePair,
    replayTraceStorageKey,
    type TimeTravelTrace,
} from "@/components/time-travel-debugger";

/**
 * RunDiffTimelineDialog — the AUTOMATIC side-by-side comparison of
 * the last N runs of the CURRENT file: stdout, figures and timing
 * lined up so a regression is visible the moment it appears (a
 * slower run, a first stderr line, a figure that changed shape, an
 * exit code that flipped). Opened from Tools ▸ Code Analysis ▸ Run
 * Diff Timeline… (or the Run menu's overflow later).
 *
 * Data: the run history store (localStorage, newest first) filtered
 * to the open file's name — the same entries the Run History drawer
 * shows. The comparison is fully local:
 *   • the TIMELINE strip — every run as a timing bar (proportional
 *     to duration) colored by outcome, click to pick the pair;
 *   • the PICKER — two run selectors (baseline left, latest right,
 *     defaulted to the two most recent);
 *   • STDOUT — a line-by-line unified diff (+ added / − removed) via
 *     lib/run-diff's LCS engine, plus the identical-output badge;
 *   • TIMING — the two durations with the delta and a verdict
 *     ("1.8× slower than the baseline");
 *   • FIGURES — the two runs' captured figures side by side (an
 *     img pair; a run with none says so);
 *   • ERRORS — first stderr lines when a run failed.
 */

/* ── The diff engine (a smallest-sound choice: LCS over lines) ──── */

/** One diff row. */
export interface DiffRow {
    kind: "same" | "add" | "del";
    text: string;
}

/** Diff two line arrays through longest-common-subsequence dynamic
 *  programming (bounded at 400 lines a side — history stdout is
 *  capped anyway). Pure. */
export function diffLines(a: string[], b: string[]): DiffRow[] {
    const A = a.slice(0, 400);
    const B = b.slice(0, 400);
    // The LCS table (offset by 1 for empty-row/col sentinels).
    const table: number[][] = Array.from({length: A.length + 1}, () => new Array<number>(B.length + 1).fill(0));
    for (let i = A.length - 1; i >= 0; i--) {
        for (let j = B.length - 1; j >= 0; j--) {
            table[i]![j] = A[i] === B[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
        }
    }
    // Walk the table: equal lines emit "same", otherwise the side that
    // advances emits its del/add row.
    const rows: DiffRow[] = [];
    let i = 0;
    let j = 0;
    while (i < A.length && j < B.length) {
        if (A[i] === B[j]) {
            rows.push({kind: "same", text: A[i]!});
            i++;
            j++;
        } else if (table[i + 1]![j]! >= table[i]![j + 1]!) {
            rows.push({kind: "del", text: A[i]!});
            i++;
        } else {
            rows.push({kind: "add", text: B[j]!});
            j++;
        }
    }
    while (i < A.length) {
        rows.push({kind: "del", text: A[i]!});
        i++;
    }
    while (j < B.length) {
        rows.push({kind: "add", text: B[j]!});
        j++;
    }
    return rows;
}

/** Count the changed rows of a diff. */
export function diffCounts(rows: DiffRow[]): {added: number; removed: number} {
    let added = 0;
    let removed = 0;
    for (const row of rows) {
        if (row.kind === "add") added++;
        else if (row.kind === "del") removed++;
    }
    return {added, removed};
}

/** The timing verdict of a pair ("2.1× slower" / "1.4× faster" /
 *  "identical" / "—"). */
export function timingVerdict(baselineMs: number, latestMs: number): string {
    if (!Number.isFinite(baselineMs) || baselineMs <= 0 || !Number.isFinite(latestMs) || latestMs <= 0) {
        return "—";
    }
    const ratio = latestMs / baselineMs;
    if (ratio > 1.05) return `${ratio.toFixed(1)}× slower than the baseline`;
    if (ratio < 0.95) return `${(1 / ratio).toFixed(1)}× faster than the baseline`;
    return "timing unchanged";
}

/** Compact run label ("14:02 · ok · 1.2s"). */
function runLabel(run: HistoryEntry): string {
    const clock = new Date(run.startedAt).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
    return `${clock} · ${run.ok ? "ok" : `exit ${run.exitCode}`} · ${(run.durationMs / 1000).toFixed(2)}s`;
}

/** Up to how many runs the timeline lists. */
const MAX_RUNS = 10;

/** Up to how many variable rows the comparison table renders. */
const MAX_VAR_ROWS = 100;

/** True for frame-machinery names (`__name__`…) — the debugger's own
 *  variable table filters them too, and they'd drown the diff. */
function isDunderName(name: string): boolean {
    return name.length > 4 && name.startsWith("__") && name.endsWith("__");
}

/** The Variables section's grid template (name / baseline / latest /
 *  changed marker) — one literal so the header and rows stay aligned. */
const VAR_ROW_GRID =
    "grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_minmax(0,1fr)_0.875rem] items-baseline gap-x-2";

/**
 * Diff the FINAL step locals of a persisted trace pair (older trace →
 * baseline column, newest → latest): the union of names, dunder-free,
 * sorted, with a `changed` marker for every added / removed / changed
 * variable. Pure — unit-testable.
 */
export function diffFinalLocals(
    pair: TimeTravelTrace[]
): Array<{name: string; a: string | null; b: string | null; changed: boolean}> | null {
    if (pair.length < 2) return null;
    const older = pair[pair.length - 1]!;
    const newer = pair[0]!;
    const a = older.events[older.events.length - 1]?.locals ?? {};
    const b = newer.events[newer.events.length - 1]?.locals ?? {};
    const rows: Array<{name: string; a: string | null; b: string | null; changed: boolean}> = [];
    for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (isDunderName(name)) continue;
        const va = name in a ? a[name]! : null;
        const vb = name in b ? b[name]! : null;
        rows.push({name, a: va, b: vb, changed: va !== vb});
    }
    rows.sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
    return rows;
}

export function RunDiffTimelineDialog({
    open,
    onOpenChange,
    fileName,
    folderSlug,
    fileSlug,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The file whose runs are compared (the open file's name). */
    fileName: string | null;
    /** The open file's slugs — the persisted Time-Travel trace pair is
     *  read for the Variables comparison (both optional; without them
     *  the section shows its "record a trace" note instead). */
    folderSlug?: string;
    fileSlug?: string;
}) {
    // The file's runs, newest first.
    const [runs, setRuns] = React.useState<HistoryEntry[] | null>(null);
    // The selected pair: [baseline, latest] by entry id.
    const [baseId, setBaseId] = React.useState<string | null>(null);
    const [latestId, setLatestId] = React.useState<string | null>(null);
    // The file's persisted Time-Travel trace pair (newest first) — the
    // Variables section diffs the two runs' FINAL-step locals from it.
    const [tracePair, setTracePair] = React.useState<TimeTravelTrace[]>([]);

    // Load the file's runs on open.
    React.useEffect(() => {
        if (!open) return;
        const all = loadHistory();
        const mine = (fileName ? all.filter((r) => r.file === fileName) : all).slice(0, MAX_RUNS);
        setRuns(mine);
        // Default pair: the two most recent.
        setBaseId(mine.length > 1 ? mine[1]!.id : null);
        setLatestId(mine.length > 0 ? mine[0]!.id : null);
        // The recorded-trace pair rides along (storage failures degrade
        // to "no traces" — the note below, never an error).
        try {
            setTracePair(
                folderSlug && fileSlug
                    ? loadReplayTracePair(
                        window.sessionStorage.getItem(replayTraceStorageKey(folderSlug, fileSlug))
                    )
                    : []
            );
        } catch {
            setTracePair([]);
        }
    }, [open, fileName, folderSlug, fileSlug]);

    const base = runs?.find((r) => r.id === baseId) ?? null;
    const latest = runs?.find((r) => r.id === latestId) ?? null;

    // The stdout diff of the picked pair.
    const rows = React.useMemo(() => {
        if (!base || !latest) return null;
        return diffLines(base.stdout.split("\n"), latest.stdout.split("\n"));
    }, [base, latest]);
    const counts = rows ? diffCounts(rows) : null;
    const identical = rows != null && counts != null && counts.added === 0 && counts.removed === 0;

    // The variables comparison — the two most recent recorded traces'
    // FINAL-step locals (null when fewer than two traces exist).
    const varRows = React.useMemo(() => diffFinalLocals(tracePair), [tracePair]);

    // The timeline's proportional timing scale.
    const maxDuration = runs?.reduce((m, r) => Math.max(m, r.durationMs), 0) ?? 0;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[88vh] w-[min(68rem,96vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(68rem,96vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <GitCompareArrows className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Run diff timeline
                        {fileName && <span className="font-mono text-[12px] font-normal text-muted-foreground">{fileName}</span>}
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        The last runs of this file side by side — stdout diffs, figures and timing — so a
                        regression is visible the moment it appears. Pick any two runs on the timeline.
                    </DialogDescription>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-y-auto">
                    {runs == null ? (
                        /* The loading skeletons. */
                        <div className="flex flex-col gap-2 p-5" aria-label="Loading the run history">
                            {Array.from({length: 5}, (_, i) => (
                                <Skeleton key={i} className="h-8 w-full"/>
                            ))}
                        </div>
                    ) : runs.length < 2 ? (
                        <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
                            <Timer className="size-6" aria-hidden="true"/>
                            <span className="text-[13px]">
                                {runs.length === 0
                                    ? "No recorded runs of this file yet — run it twice to compare."
                                    : "Only one recorded run — run it again to build the timeline."}
                            </span>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-4 p-5">
                            {/* ── The timeline strip: every run as a timing
                                bar colored by outcome; click to set the
                                LATEST side, shift-click (or the picker) for
                                the baseline. */}
                            <div className="flex flex-col gap-2" role="group" aria-label="The run timeline">
                                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                    The last {runs.length} runs (newest first)
                                </span>
                                {runs.map((run) => {
                                    const isBase = run.id === baseId;
                                    const isLatest = run.id === latestId;
                                    return (
                                        <button
                                            key={run.id}
                                            type="button"
                                            onClick={(e) => {
                                                if (e.shiftKey) setBaseId(run.id);
                                                else setLatestId(run.id);
                                            }}
                                            className={cn(
                                                "flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors",
                                                isLatest
                                                    ? "border-emerald-500/50 bg-emerald-500/10"
                                                    : isBase
                                                        ? "border-icon-info/50 bg-icon-info/10"
                                                        : "border-border/60 hover:bg-muted/40"
                                            )}
                                            title={
                                                e_placeholder(run)
                                            }
                                            aria-label={`Run ${runLabel(run)} — click to compare against the baseline, shift-click to make it the baseline`}
                                            aria-pressed={isLatest || isBase}
                                        >
                                            <span
                                                className={cn(
                                                    "size-2 shrink-0 rounded-full",
                                                    run.ok ? "bg-emerald-500" : "bg-rose-500"
                                                )}
                                                aria-hidden="true"
                                            />
                                            <span className="w-14 shrink-0 font-mono text-[10.5px] tabular-nums text-muted-foreground">
                                                {new Date(run.startedAt).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})}
                                            </span>
                                            {/* The proportional timing bar. */}
                                            <span className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                                                <span
                                                    className={cn(
                                                        "block h-full rounded-full",
                                                        run.ok ? "bg-emerald-500/70" : "bg-rose-500/70"
                                                    )}
                                                    style={{width: `${Math.max(6, (run.durationMs / Math.max(1, maxDuration)) * 100)}%`}}
                                                />
                                            </span>
                                            <span className="shrink-0 text-[10.5px] tabular-nums text-muted-foreground">
                                                {(run.durationMs / 1000).toFixed(2)}s
                                            </span>
                                            <span className="shrink-0 text-[10.5px] text-muted-foreground">
                                                {run.figures.length} fig
                                            </span>
                                            {(isLatest || isBase) && (
                                                <span
                                                    className={cn(
                                                        "shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold",
                                                        isLatest && "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400",
                                                        isBase && "bg-icon-info/20 text-icon-info dark:text-icon-info"
                                                    )}
                                                >
                                                    {isLatest ? "latest" : "baseline"}
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* ── The pair pickers (explicit control). ── */}
                            <div className="grid gap-2 sm:grid-cols-2">
                                {(
                                    [
                                        {label: "Baseline (older)", id: baseId, set: setBaseId, tone: "sky"},
                                        {label: "Latest (newer)", id: latestId, set: setLatestId, tone: "emerald"},
                                    ] as const
                                ).map((picker) => (
                                    <label key={picker.label} className="flex flex-col gap-1">
                                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            {picker.label}
                                        </span>
                                        <select
                                            value={picker.id ?? ""}
                                            onChange={(e) => picker.set(e.target.value || null)}
                                            className="rounded-lg border border-border bg-background px-2 py-1.5 text-[12px] outline-none"
                                            aria-label={`Pick the ${picker.label} run`}
                                        >
                                            {runs.map((run) => (
                                                <option key={run.id} value={run.id}>
                                                    {runLabel(run)}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                ))}
                            </div>

                            {base && latest && (
                                <>
                                    {/* ── The timing verdict. ── */}
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border/60 bg-muted/20 px-3.5 py-2.5 text-[12px]">
                                        <span className="flex items-center gap-1.5">
                                            <Timer className="size-3.5 text-muted-foreground" aria-hidden="true"/>
                                            <span className="tabular-nums text-muted-foreground">
                                                {(base.durationMs / 1000).toFixed(2)}s → {(latest.durationMs / 1000).toFixed(2)}s
                                            </span>
                                        </span>
                                        <span
                                            className={cn(
                                                "font-semibold",
                                                latest.durationMs > base.durationMs * 1.05
                                                    ? "text-rose-600 dark:text-rose-400"
                                                    : latest.durationMs < base.durationMs * 0.95
                                                        ? "text-emerald-600 dark:text-emerald-400"
                                                        : "text-muted-foreground"
                                            )}
                                        >
                                            {timingVerdict(base.durationMs, latest.durationMs)}
                                        </span>
                                        {base.ok !== latest.ok && (
                                            <span className="flex items-center gap-1.5 font-semibold text-rose-600 dark:text-rose-400">
                                                <TriangleAlert className="size-3.5" aria-hidden="true"/>
                                                outcome changed: {base.ok ? "ok" : `exit ${base.exitCode}`} → {latest.ok ? "ok" : `exit ${latest.exitCode}`}
                                            </span>
                                        )}
                                    </div>

                                    {/* ── The stdout diff. ── */}
                                    <div className="flex flex-col gap-2">
                                        <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            <Columns2 className="size-3" aria-hidden="true"/>
                                            Stdout diff
                                            {identical ? (
                                                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                                    identical output
                                                </span>
                                            ) : (
                                                counts && (
                                                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium">
                                                        +{counts.added} / −{counts.removed} lines
                                                    </span>
                                                )
                                            )}
                                        </span>
                                        <div className="overflow-hidden rounded-xl border border-border/60" role="log" aria-label="The stdout diff between the two runs">
                                            <pre className="max-h-64 overflow-auto p-0 font-mono text-[11px] leading-[1.6]">
                                                {(rows ?? []).slice(0, 300).map((row, i) => (
                                                    <span
                                                        key={i}
                                                        className={cn(
                                                            "block px-3",
                                                            row.kind === "add" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                                                            row.kind === "del" && "bg-rose-500/10 text-rose-700 dark:text-rose-400",
                                                            row.kind === "same" && "text-muted-foreground"
                                                        )}
                                                    >
                                                        {row.kind === "add" ? "+ " : row.kind === "del" ? "− " : "  "}
                                                        {row.text || " "}
                                                    </span>
                                                ))}
                                            </pre>
                                        </div>
                                    </div>

                                    {/* ── The variables comparison (recorded trace pair). ──
                                        The two runs' FINAL states from the
                                        persisted Time-Travel trace pair: name,
                                        baseline value, latest value and a changed
                                        marker. An inline note when the traces
                                        are missing — the stdout/figures diff
                                        never depends on them. */}
                                    <div className="flex flex-col gap-2">
                                        <span className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            <Variable className="size-3" aria-hidden="true"/>
                                            Variables (final state)
                                            {varRows && (
                                                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium normal-case tracking-normal">
                                                    {varRows.filter((r) => r.changed).length} changed
                                                </span>
                                            )}
                                        </span>
                                        {varRows ? (
                                            <div
                                                className="overflow-hidden rounded-xl border border-border/60"
                                                role="table"
                                                aria-label="The final-state variables of the two recorded runs"
                                            >
                                                <div className="max-h-56 overflow-y-auto font-mono text-[10.5px] leading-relaxed">
                                                    <div
                                                        role="row"
                                                        className={cn(
                                                            VAR_ROW_GRID,
                                                            "sticky top-0 border-b border-border/60 bg-muted/60 px-3 py-1 text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground"
                                                        )}
                                                    >
                                                        <span role="columnheader">name</span>
                                                        <span role="columnheader">baseline</span>
                                                        <span role="columnheader">latest</span>
                                                        <span role="columnheader" aria-label="changed"/>
                                                    </div>
                                                    {varRows.slice(0, MAX_VAR_ROWS).map((row) => (
                                                        <div
                                                            key={row.name}
                                                            role="row"
                                                            title={`${row.name}: ${row.a ?? "undefined"} → ${row.b ?? "undefined"}`}
                                                            className={cn(
                                                                VAR_ROW_GRID,
                                                                "border-b border-border/30 px-3 py-0.5 last:border-b-0",
                                                                row.changed && "bg-amber-500/[0.07]"
                                                            )}
                                                        >
                                                            <span role="cell" className="truncate text-foreground/80">{row.name}</span>
                                                            <span role="cell" className={cn("truncate", row.a === null ? "text-muted-foreground/60" : row.changed && "text-rose-700 dark:text-rose-400")} title={row.a ?? "undefined in the baseline trace"}>
                                                                {row.a ?? "—"}
                                                            </span>
                                                            <span role="cell" className={cn("truncate", row.b === null ? "text-muted-foreground/60" : row.changed && "text-emerald-700 dark:text-emerald-400")} title={row.b ?? "undefined in the latest trace"}>
                                                                {row.b ?? "—"}
                                                            </span>
                                                            <span role="cell" className="flex items-center">
                                                                {row.changed && (
                                                                    <span
                                                                        className="size-1.5 rounded-full bg-amber-500"
                                                                        aria-label="changed between the runs"
                                                                    />
                                                                )}
                                                            </span>
                                                        </div>
                                                    ))}
                                                    {varRows.length > MAX_VAR_ROWS && (
                                                        <p className="px-3 py-1 text-[10px] text-muted-foreground">
                                                            +{varRows.length - MAX_VAR_ROWS} more variables not shown
                                                        </p>
                                                    )}
                                                </div>
                                                <p className="border-t border-border/60 bg-muted/20 px-3 py-1 text-[10px] text-muted-foreground">
                                                    From the two most recent Time-Travel traces recorded for this file (their final recorded states).
                                                </p>
                                            </div>
                                        ) : (
                                            <p className="rounded-xl border border-dashed border-border/70 bg-muted/10 px-3.5 py-2.5 text-[12px] text-muted-foreground">
                                                Record a Time-Travel trace for both runs to compare variables.
                                            </p>
                                        )}
                                    </div>

                                    {/* ── The figures pair. ── */}
                                    {(base.figures.length > 0 || latest.figures.length > 0) && (
                                        <div className="flex flex-col gap-2">
                                            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                <ImageIcon className="size-3" aria-hidden="true"/>
                                                Figures
                                            </span>
                                            <div className="grid gap-2 sm:grid-cols-2">
                                                {(
                                                    [
                                                        {title: "Baseline", figs: base.figures},
                                                        {title: "Latest", figs: latest.figures},
                                                    ] as const
                                                ).map((side) => (
                                                    <div key={side.title} className="flex flex-col gap-1.5 rounded-xl border border-border/60 bg-muted/10 p-2">
                                                        <span className="text-[10.5px] font-semibold text-muted-foreground">
                                                            {side.title} — {side.figs.length} figure{side.figs.length === 1 ? "" : "s"}
                                                        </span>
                                                        {side.figs.length === 0 ? (
                                                            <span className="text-[11px] text-muted-foreground">none captured</span>
                                                        ) : (
                                                            side.figs.slice(0, 2).map((fig) => (
                                                                <img
                                                                    key={fig.url}
                                                                    src={fig.url}
                                                                    alt={`The ${side.title.toLowerCase()} run's captured figure ${fig.name}`}
                                                                    className="max-h-40 w-full rounded-lg border border-border/40 bg-background object-contain"
                                                                />
                                                            ))
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* ── The stderr tails (failure evidence). ── */}
                                    {(base.stderr.trim() || latest.stderr.trim()) && (
                                        <div className="grid gap-2 sm:grid-cols-2">
                                            {(
                                                [
                                                    {title: "Baseline stderr", text: base.stderr},
                                                    {title: "Latest stderr", text: latest.stderr},
                                                ] as const
                                            ).map((side) => (
                                                <div key={side.title} className="overflow-hidden rounded-xl border border-border/60">
                                                    <div className="border-b border-border/60 bg-muted/40 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                        {side.title}
                                                    </div>
                                                    <pre className="max-h-32 overflow-auto p-2 font-mono text-[10.5px] leading-relaxed text-rose-700 dark:text-rose-400">
                                                        {side.text.trim().split("\n").slice(-6).join("\n") || "—"}
                                                    </pre>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}

/** The timeline row's hover hint. */
function e_placeholder(run: HistoryEntry): string {
    return `${runLabel(run)} — click to set as latest, shift-click to set as baseline`;
}
