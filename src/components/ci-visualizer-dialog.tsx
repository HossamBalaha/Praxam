"use client";

import * as React from "react";
import {
    CheckCircle2,
    ChevronDown,
    ChevronRight,
    CircleAlert,
    FileText,
    Loader2,
    TriangleAlert,
    Workflow,
} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {
    ClusterLogErrors,
    formatDuration,
    parseGithubActionsLog,
    runSummary,
    type ClusteredLogError,
    type CiRun,
    type CiStep,
} from "@/lib/ci-log-parser";

/**
 * CiVisualizerDialog — the CI PIPELINE VISUALIZER (Tools ▸ Code
 * Analysis ▸ CI Log Visualizer…). The user pastes a GitHub Actions
 * run's plain-text log (or drops the .txt export — NO network calls
 * anywhere, the feature is fully offline); the pure parser in
 * lib/ci-log-parser.ts turns it into jobs → steps with statuses,
 * durations and failure excerpts, rendered here as a vertical
 * pipeline with expandable failed-step excerpts.
 */

/** The status glyph + color of one step/job row. */
function StatusIcon({status}: {status: "success" | "failed" | "warning"}) {
    if (status === "failed") {
        return <CircleAlert className="size-3.5 shrink-0 text-red-500" aria-label="failed"/>;
    }
    if (status === "warning") {
        return <TriangleAlert className="size-3.5 shrink-0 text-amber-500" aria-label="warning"/>;
    }
    return <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" aria-label="success"/>;
}

/** One step row — expandable when it carries a failure excerpt. */
function StepRow({step}: {step: CiStep}) {
    const [open, setOpen] = React.useState(false);
    const expandable = step.status === "failed" && (step.errors.length > 0 || step.excerpt.length > 0);
    return (
        <div className="flex flex-col gap-1">
            <button
                type="button"
                onClick={() => (expandable ? setOpen((v) => !v) : undefined)}
                className={cn(
                    "flex w-full items-center gap-2 rounded-lg border border-border/50 bg-card px-2.5 py-1.5 text-left",
                    expandable && "cursor-pointer hover:bg-accent/50"
                )}
                aria-expanded={expandable ? open : undefined}
            >
                {expandable ? (
                    open ? <ChevronDown className="size-3 shrink-0 text-muted-foreground"/> :
                        <ChevronRight className="size-3 shrink-0 text-muted-foreground"/>
                ) : (
                    <span className="w-3 shrink-0"/>
                )}
                <StatusIcon status={step.status}/>
                <span className="min-w-0 flex-1 truncate text-[12px]" title={step.name}>{step.name}</span>
                {step.warnings.length > 0 && (
                    <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-600 dark:text-amber-400">
                        {step.warnings.length} warn
                    </span>
                )}
                <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
                    {formatDuration(step.durationMs)}
                </span>
            </button>
            {/* The failed-step excerpt — the first error lines. */}
            {open && expandable && (
                <pre className="ml-6 overflow-x-auto rounded-lg border border-red-500/30 bg-red-500/5 p-2.5 font-mono text-[10.5px] leading-relaxed text-red-700 dark:text-red-300">
{[...step.errors, ...step.excerpt].join("\n")}
                </pre>
            )}
        </div>
    );
}

/** One ranked failure GROUP — the count chip, the first sample as the
 *  headline, and the cluster's normalized token set one click away
 *  (the fingerprint's building blocks, so a group can be read at a
 *  glance instead of scrolled for). */
function ClusterRow({rank, cluster}: {rank: number; cluster: ClusteredLogError}) {
    const [open, setOpen] = React.useState(false);
    return (
        <div className="flex flex-col gap-1">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-border/50 bg-card px-2.5 py-1.5 text-left hover:bg-accent/50"
                aria-expanded={open}
            >
                {open ? <ChevronDown className="size-3 shrink-0 text-muted-foreground"/> :
                    <ChevronRight className="size-3 shrink-0 text-muted-foreground"/>}
                <CircleAlert className="size-3.5 shrink-0 text-red-500" aria-hidden="true"/>
                <span className="shrink-0 rounded-full bg-red-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-red-600 dark:text-red-400" title={`This exact failure (same fingerprint) fired ${cluster.count} time${cluster.count === 1 ? "" : "s"} in the log.`}>
                    ×{cluster.count}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-red-700 dark:text-red-300" title={cluster.sample}>
                    {rank}. {cluster.sample}
                </span>
            </button>
            {/* The expandable token list — the fingerprint's normalized
                tokens (paths trimmed to their file, ids and numbers
                folded to placeholders). */}
            {open && (
                <div className="ml-6 flex flex-wrap gap-1 rounded-lg border border-red-500/30 bg-red-500/5 p-2">
                    {cluster.tokenSet.map((token) => (
                        <code key={token} className="rounded bg-background px-1.5 py-0.5 font-mono text-[10px] text-red-700 dark:text-red-300">
                            {token}
                        </code>
                    ))}
                </div>
            )}
        </div>
    );
}

export function CiVisualizerDialog({
    open,
    onOpenChange,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    // The pasted/dropped raw log text.
    const [text, setText] = React.useState("");
    // The parsed run (null = not parsed yet).
    const [run, setRun] = React.useState<CiRun | null>(null);
    // Whether a drop is being read.
    const [reading, setReading] = React.useState(false);

    // Parse the current text (the button + the drop share it).
    const parseNow = React.useCallback(() => {
        setRun(parseGithubActionsLog(text));
    }, [text]);

    // Reset on open (a stale parse from the last visit helps nobody).
    React.useEffect(() => {
        if (open) setRun(null);
    }, [open]);

    // The drop handler — .txt (or any text) files only, read locally.
    const onDrop = React.useCallback(async (event: React.DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        const file = event.dataTransfer.files?.[0];
        if (!file) return;
        setReading(true);
        try {
            const content = await file.text();
            setText(content.slice(0, 2_000_000));
            setRun(parseGithubActionsLog(content.slice(0, 2_000_000)));
        } finally {
            setReading(false);
        }
    }, []);

    const summary = run ? runSummary(run) : null;

    // The ranked failure groups — the raw text clustered by error type
    // + top-2 stack frames, recomputed with every parse. Pure input,
    // pure output: only the raw text feeds it.
    const clusters = React.useMemo(
        () => (run ? ClusterLogErrors(text.split(/\r?\n/)) : []),
        [run, text]
    );

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] w-[min(52rem,95vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(52rem,95vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <Workflow className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        CI log visualizer
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        Paste a GitHub Actions run&apos;s plain-text log (or drop the .txt export) — jobs,
                        steps, statuses, durations and failure excerpts, parsed locally. Nothing is
                        uploaded anywhere.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
                    {/* The paste/drop surface. */}
                    <div
                        onDrop={(e) => void onDrop(e)}
                        onDragOver={(e) => e.preventDefault()}
                        className="flex flex-col gap-2"
                    >
                        <textarea
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            placeholder={"Paste the log here — e.g.\n2024-01-15T10:00:00.0000000Z ##[group]Run npm test\n2024-01-15T10:00:01.0000000Z all tests passed\n2024-01-15T10:00:02.0000000Z ##[endgroup]"}
                            aria-label="Paste the GitHub Actions plain-text log"
                            className="h-32 w-full resize-y rounded-xl border border-border bg-background p-3 font-mono text-[11px] leading-relaxed outline-none focus:border-emerald-500/60"
                            spellCheck={false}
                        />
                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                size="sm"
                                className="h-8 gap-1.5 px-3 text-[12px]"
                                disabled={!text.trim() || reading}
                                onClick={parseNow}
                            >
                                {reading ? <Loader2 className="size-3.5 animate-spin"/> : <FileText className="size-3.5"/>}
                                Visualize log
                            </Button>
                            <span className="text-[11px] text-muted-foreground">
                                …or drop the run&apos;s .txt export onto this card.
                            </span>
                        </div>
                    </div>

                    {/* The honest not-an-Actions-log note. */}
                    {run && !run.looksLikeActionsLog && (
                        <p className="flex items-start gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11.5px] text-amber-700 dark:text-amber-400">
                            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true"/>
                            No step groups (##[group]) were found — this does not look like a GitHub
                            Actions plain-text export. The raw text stays above for reading.
                        </p>
                    )}

                    {/* The pipeline. */}
                    {run && run.jobs.length > 0 && summary && (
                        <div className="flex flex-col gap-3">
                            {/* The run summary line. */}
                            <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
                                <StatusIcon status={run.jobs.some((j) => j.status === "failed") ? "failed" : run.jobs.some((j) => j.status === "warning") ? "warning" : "success"}/>
                                <span>
                                    {summary.jobs} job{summary.jobs === 1 ? "" : "s"} · {summary.steps} step{summary.steps === 1 ? "" : "s"} ·
                                    {" "}{summary.failed} failed · {summary.warnings} warning{summary.warnings === 1 ? "" : "s"}
                                </span>
                                {run.undatedLines > 0 && (
                                    <span className="text-[10.5px]">({run.undatedLines} undated lines)</span>
                                )}
                            </div>
                            {/* The TOP FAILURE GROUPS — near-identical errors
                                collapsed behind one fingerprint, ranked by
                                how often they fired. */}
                            {clusters.length > 0 && (
                                <div className="flex flex-col gap-1.5 rounded-xl border border-border/60 bg-muted/20 p-3">
                                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        <CircleAlert className="size-3" aria-hidden="true"/>
                                        Top failure groups — {clusters.length} distinct
                                    </span>
                                    {clusters.slice(0, 10).map((cluster, index) => (
                                        <ClusterRow key={cluster.fingerprint} rank={index + 1} cluster={cluster}/>
                                    ))}
                                    <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                                        Near-identical errors share one group (paths trimmed to their file, line
                                        numbers and ids folded to placeholders); the count chip says how often the
                                        group fired. Expand a row for the fingerprint&apos;s tokens.
                                    </p>
                                </div>
                            )}
                            {/* Job → steps, top to bottom (the pipeline). */}
                            {run.jobs.map((job) => (
                                <div key={job.name} className="flex flex-col gap-2 rounded-xl border border-border/60 bg-muted/20 p-3">
                                    <div className="flex items-center gap-2">
                                        <StatusIcon status={job.status}/>
                                        <span className="text-[13px] font-semibold">{job.name}</span>
                                        <span className="ml-auto font-mono text-[10.5px] text-muted-foreground">
                                            {formatDuration(job.durationMs)}
                                        </span>
                                    </div>
                                    <div className="ml-2 flex flex-col gap-1.5 border-l border-border/60 pl-3">
                                        {job.steps.map((step, index) => (
                                            <StepRow key={`${job.name}-${index}-${step.name}`} step={step}/>
                                        ))}
                                    </div>
                                </div>
                            ))}
                            {/* Orphan annotations (outside any step). */}
                            {(run.orphanErrors.length > 0 || run.orphanWarnings.length > 0) && (
                                <div className="flex flex-col gap-1 rounded-xl border border-border/60 p-3">
                                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        Outside any step
                                    </span>
                                    {run.orphanErrors.map((error, index) => (
                                        <span key={`e${index}`} className="flex items-start gap-1.5 font-mono text-[11px] text-red-600 dark:text-red-400">
                                            <CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true"/>
                                            {error}
                                        </span>
                                    ))}
                                    {run.orphanWarnings.map((warning, index) => (
                                        <span key={`w${index}`} className="flex items-start gap-1.5 font-mono text-[11px] text-amber-600 dark:text-amber-400">
                                            <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true"/>
                                            {warning}
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
