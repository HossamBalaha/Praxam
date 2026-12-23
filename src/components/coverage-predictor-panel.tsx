"use client";

/**
 * CoveragePredictorPanel — the "Predict untested branches" surface the
 * code viewer mounts beside its coverage gutter (the same family as
 * the emerald hit stripes / red misses / amber partial-branch dashes).
 *
 * One button → POST /api/ai-coverage-predict (the LIVE buffer + the
 * folder's pytest files) → a collapsible amber list of the STATICALLY
 * predicted-untested branches per function. Every row is labeled
 * "predicted (static), not measured" — measured truth stays with the
 * Run-with-coverage tracer (lib/branch-coverage.ts); this panel only
 * says what is LIKELY before anything runs.
 *
 * The prediction is computed by the pure engine server-side
 * (lib/coverage-predictor.ts) and is fully offline: the optional AI
 * reason-enrichment rides the active chat provider (Settings → AI)
 * only when one is configured, and its failure degrades to the static
 * reasons (the route guarantees that ordering).
 */
import * as React from "react";
import {ChevronDown, CircleHelp, Loader2, Sparkles, X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {useToast} from "@/hooks/use-toast";
import {getActiveChatProvider, loadSettings} from "@/lib/settings";
import {readPersistedSampling} from "@/lib/ai-shared";
import type {CoveragePredictionResult} from "@/lib/coverage-predictor";

/** One function row of the response (the route echoes the lib's shape). */
interface PredictResponse {
    ok?: boolean;
    error?: string;
    prediction?: CoveragePredictionResult;
    testFiles?: string[];
    enriched?: boolean;
    enrichmentError?: string;
}

export function CoveragePredictorPanel({
                                           folderSlug,
                                           fileSlug,
                                           fileName,
                                           source,
                                       }: {
    /** The active folder slug (the route walks it for pytest files). */
    folderSlug: string;
    /** The active file slug (the route resolves + reads it when needed). */
    fileSlug: string;
    /** The active file's display name (labels only). */
    fileName: string;
    /** The LIVE editor buffer — the prediction targets what is on screen. */
    source: string;
}) {
    const {toast} = useToast();
    const [open, setOpen] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [result, setResult] = React.useState<CoveragePredictionResult | null>(null);
    const [testFiles, setTestFiles] = React.useState<string[]>([]);
    const [enriched, setEnriched] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);

    /** Jump the editor to a 1-based line — the app-wide goto event. */
    const jumpToLine = (line: number) => {
        try {
            window.dispatchEvent(new CustomEvent("praxam:goto-line", {detail: {line}}));
        } catch {
            /* older browsers — the jump is best-effort */
        }
    };

    /** Run the static prediction (the AI enrichment rides the provider
     *  only when one is configured — see the route's ordering). */
    const runPrediction = async () => {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
            // The active chat provider at CLICK time (Settings → AI) —
            // the same resolution every /api/ai-chat caller uses.
            const chatProvider = getActiveChatProvider(loadSettings());
            const sampling = readPersistedSampling();
            const res = await fetch("/api/ai-coverage-predict", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    folder: folderSlug,
                    file: fileSlug,
                    content: source,
                    ...(chatProvider
                        ? {
                            provider: {
                                kind: chatProvider.kind,
                                baseUrl: chatProvider.baseUrl,
                                apiKey: chatProvider.apiKey,
                                model: chatProvider.model,
                                ...(sampling ? {sampling} : {}),
                            },
                        }
                        : {}),
                }),
            });
            const data = (await res.json().catch(() => ({}))) as PredictResponse;
            if (!res.ok || data.ok !== true || !data.prediction) {
                setError(data.error ?? `HTTP ${res.status}`);
                setResult(null);
                return;
            }
            setResult(data.prediction);
            setTestFiles(data.testFiles ?? []);
            setEnriched(data.enriched === true);
            if (data.enrichmentError) {
                toast({
                    title: "AI reason enrichment unavailable",
                    description: "The static prediction below stands without it.",
                    variant: "warning",
                });
            }
        } catch (err) {
            setError((err as Error).message);
            setResult(null);
        } finally {
            setBusy(false);
        }
    };

    const totalBranches = result?.functions.reduce((n, f) => n + f.untestedBranches.length, 0) ?? 0;
    /* The ZERO-TEST-FILES state, promoted from the footer to its own
     * notice: when the project carries no pytest files at all, every
     * function with branches predicts at the top confidence — the
     * per-function rows are correct but the cause ("there are no test
     * files to reference anything") deserves the reader's first look,
     * not a one-line footer they may never scroll to. */
    const noTestFiles = result !== null && testFiles.length === 0;

    return (
        <div className="absolute bottom-3 left-3 z-30 flex flex-col items-start gap-1.5">
            {/* The chip — the surface's entry point (view mode, Python files). */}
            {!open && (
                <Button
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1.5 bg-popover/95 px-2 text-[10px] font-medium shadow-sm"
                    onClick={() => {
                        setOpen(true);
                        if (!result && !error) void runPrediction();
                    }}
                    title="Statically predict which branches are likely untested (pure analysis — nothing runs; measured coverage stays with Run with coverage)"
                >
                    <CircleHelp className="size-3.5 text-amber-500"/>
                    Predict untested branches
                </Button>
            )}
            {/* The collapsible panel — amber, clearly labeled predicted-not-measured. */}
            {open && (
                <div
                    className="max-h-72 w-80 overflow-y-auto rounded-md border border-amber-500/40 bg-popover/95 text-popover-foreground shadow-lg backdrop-blur"
                    role="region"
                    aria-label="Predicted untested branches (static analysis, not measured)"
                >
                    <div className="sticky top-0 z-10 flex items-center gap-1.5 border-b border-amber-500/30 bg-popover/95 px-2 py-1.5">
                        <CircleHelp className="size-3.5 shrink-0 text-amber-500"/>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                            Predicted untested branches
                        </span>
                        {busy && <Loader2 className="size-3 animate-spin text-amber-500"/>}
                        <span className="flex-1"/>
                        <button
                            type="button"
                            onClick={() => void runPrediction()}
                            disabled={busy}
                            className="text-[10px] text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50"
                            title="Re-run the static prediction on the current buffer"
                        >
                            re-run
                        </button>
                        <button
                            type="button"
                            onClick={() => setOpen(false)}
                            aria-label="Close the predicted-branches panel"
                            className="text-muted-foreground hover:text-foreground"
                        >
                            <X className="size-3.5"/>
                        </button>
                    </div>
                    {/* The honesty label — every reading of this panel starts here. */}
                    <p className="border-b border-amber-500/20 bg-amber-500/10 px-2 py-1 text-[10px] leading-snug text-amber-700 dark:text-amber-300">
                        predicted (static), not measured — pure structure + test-reference analysis of{" "}
                        <span className="font-mono">{fileName}</span>; run with coverage for the truth.
                        {enriched && (
                            <span className="ms-1 inline-flex items-center gap-0.5 whitespace-nowrap">
                                <Sparkles className="size-2.5 text-purple-500"/> reasons AI-polished
                            </span>
                        )}
                    </p>
                    {/* The zero-test-files notice — why EVERY function shows the top
                        confidence: the project carries no pytest files, so the predictor
                        has no references to compare against. */}
                    {noTestFiles && result !== null && (
                        <p className="border-b border-amber-500/20 bg-amber-500/5 px-2 py-1.5 text-[10px] leading-snug text-amber-700 dark:text-amber-300" role="note">
                            No test files were found in this project — the predictor has nothing to reference,
                            so every function with branches is predicted untested at high confidence. Add
                            pytest files (test_*.py or *_test.py next to the code) and re-run to sharpen the
                            prediction.
                        </p>
                    )}
                    <div className="divide-y divide-border/60">
                        {error !== null ? (
                            <p className="px-2 py-3 text-xs text-red-600 dark:text-red-400">{error}</p>
                        ) : result === null ? (
                            <p className="px-2 py-3 text-xs text-muted-foreground">
                                {busy ? "Analyzing the buffer and the project's test files…" : "No prediction yet."}
                            </p>
                        ) : result.functions.length === 0 ? (
                            <p className="px-2 py-3 text-xs text-emerald-600 dark:text-emerald-400">
                                No likely-untested branches predicted — every function with branches is called by the
                                project's tests ({result.testFilesSeen} test file{result.testFilesSeen === 1 ? "" : "s"} seen).
                            </p>
                        ) : (
                            result.functions.map((fn) => (
                                <div key={`${fn.function}-${fn.line}`} className="px-2 py-1.5">
                                    <div className="flex items-baseline gap-1.5">
                                        <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={fn.function}>
                                            {fn.function}
                                        </span>
                                        <span className="shrink-0 font-mono text-[9px] text-muted-foreground">L{fn.line}</span>
                                        <span
                                            className={cn(
                                                "shrink-0 rounded px-1 py-px text-[9px] font-semibold tabular-nums",
                                                "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                            )}
                                            title={`Prediction confidence ${Math.round(fn.confidence * 100)}% (static heuristic)`}
                                        >
                                            {Math.round(fn.confidence * 100)}%
                                        </span>
                                    </div>
                                    <ul className="mt-1 space-y-0.5">
                                        {fn.untestedBranches.map((b) => (
                                            <li key={b.line} className="flex items-start gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => jumpToLine(b.line)}
                                                    className="shrink-0 rounded bg-amber-500/15 px-1 py-px font-mono text-[9px] text-amber-600 transition-colors hover:bg-amber-500/30 dark:text-amber-300"
                                                    title={`Jump to line ${b.line} — ${b.kind} branch, predicted untested`}
                                                >
                                                    L{b.line}
                                                </button>
                                                <span className="shrink-0 rounded bg-muted px-1 py-px font-mono text-[9px] text-muted-foreground">
                                                    {b.kind}
                                                </span>
                                                <span className="min-w-0 flex-1 text-[10px] leading-snug text-muted-foreground">
                                                    {b.reason}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ))
                        )}
                    </div>
                    {/* The footer — which test files fed the analysis. */}
                    {result !== null && (
                        <p className="border-t border-border/60 px-2 py-1 text-[9px] text-muted-foreground">
                            {testFiles.length > 0
                                ? `matched against ${testFiles.length} test file${testFiles.length === 1 ? "" : "s"}: ${testFiles.map((t) => t.split("/").pop()).join(", ").slice(0, 120)}`
                                : "no test files found in the project — every function reads as unreferenced"}
                        </p>
                    )}
                </div>
            )}
            {/* Collapsed hint — the count badge after the first run. */}
            {!open && result !== null && (
                <span className="rounded bg-amber-500/15 px-1.5 py-px text-[9px] text-amber-600 dark:text-amber-300">
                    {totalBranches} predicted · <ChevronDown className="inline size-2.5"/>
                </span>
            )}
        </div>
    );
}
