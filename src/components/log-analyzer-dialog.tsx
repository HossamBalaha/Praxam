"use client";

import * as React from "react";
import {
    FileText,
    Loader2,
    RotateCw,
    ScrollText,
    Sparkles,
    TriangleAlert,
} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Skeleton} from "@/components/ui/skeleton";
import {cn} from "@/lib/utils";
import {messageOfHttpError} from "@/lib/http-error";
import {getActiveChatProvider, loadSettings} from "@/lib/settings";
import {readPersistedSampling} from "@/lib/ai-shared";
import {
    analyzeLogProgressive,
    formatDuration,
    markdownLogReport,
    type LogSummary,
} from "@/lib/log-analyze";
import type {LogAnalyzeWorkerResponse} from "@/lib/log-analyze-worker";
import {toast} from "@/hooks/use-toast";

/**
 * log-analyzer-dialog.tsx — the "Log Analyzer" modal.
 *
 * The SUMMARY half is pure: lib/log-analyze.ts scans the file's text
 * CHUNKED — line-aligned 200 KB slices, up to a 10 MB budget, with
 * per-signature counts aggregated across chunk boundaries and an
 * honest "analyzed X of Y characters (Z% of the file)" progress line
 * while scanning / coverage notice when the cap bites — for level
 * counts, the top-5 normalized error signatures, a plain-vs-JSON-lines
 * format hint and the first/last-line ISO time span, with no AI and no
 * network, so the dialog works completely offline.
 *
 * The optional "Explain top error" half calls POST /api/ai-chat (the
 * same SSE proxy the chat sidebar / the AI code review use) with the
 * top error signature + its context lines and renders the streamed
 * explanation. Gated exactly like the other AI surfaces: no provider
 * configured (Settings → AI) → the button renders disabled with an
 * explanatory tooltip and the summary above keeps working.
 *
 * The dialog never modifies or runs anything — it is a viewer.
 */

/** Window event that opens the (page-mounted) dialog from ANY component
 *  — `window.dispatchEvent(new CustomEvent(ANALYZE_LOG_EVENT,
 *  {detail: {fileName, content?, folderSlug?, fileSlug?}}))`. When the
 *  detail carries no content, the page's listener fetches the current
 *  file's text through /api/file before opening. */
export const ANALYZE_LOG_EVENT = "praxam:analyze-log";

/** The event's detail payload. */
export interface AnalyzeLogEventDetail {
    fileName?: string;
    content?: string;
    folderSlug?: string;
    fileSlug?: string;
}

/** Explain-prompt context: the signature plus a few raw lines around
 *  its first occurrence, so the model sees the real formatting. */
function contextLinesFor(content: string, firstLine: number, take = 6): string {
    const lines = content.split("\n");
    const from = Math.max(0, firstLine - 1);
    const slice = lines.slice(from, from + take).filter((l) => l.trim().length > 0);
    return slice.slice(0, take).join("\n");
}

// ─── /api/ai-chat request helper ────────────────────────────────────

/** POST /api/ai-chat and return the full assistant text. Mirrors the
 *  SSE parse loop of ai-review-dialog.tsx (buffer + "\n\n" split + CRLF
 *  normalize + `data:` line extraction; {"error"} events throw;
 *  choices[0].delta.content accumulates; [DONE] terminates). */
async function requestAiChatText(
    fileName: string,
    userContent: string,
    signal: AbortSignal
): Promise<string> {
    // Resolve the active chat provider at SEND time (Settings → AI →
    // Chat model providers) + the sidebar's persisted tuning knobs.
    const chatProvider = getActiveChatProvider(loadSettings());
    const sampling = readPersistedSampling();

    const res = await fetch("/api/ai-chat", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            messages: [{role: "user" as const, content: userContent}],
            context: {
                fileName,
                systemPromptOverride:
                    "You are a senior engineer triaging application logs. Explain what the given error signature most likely means, its probable causes, and one or two concrete next steps to fix or gather more evidence. Be concise — plain prose, a few sentences, no markdown fences.",
            },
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
        signal,
    });

    if (!res.ok) {
        const errText = await res.text().catch(() => "");
        // The readable extraction (JSON .error first, HTTP {status}
        // fallback) — the raw body used to show as {"error":...} or
        // an HTML fragment in the toast.
        throw new Error(messageOfHttpError(res.status, errText));
    }
    if (!res.body) {
        throw new Error("The AI service returned no response stream.");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = "";
    let text = "";

    const applyEvent = (data: string): boolean => {
        if (data === "[DONE]") return true; // stream done
        let parsed: unknown;
        try {
            parsed = JSON.parse(data);
        } catch {
            return false; // ignore non-JSON chunk
        }
        if (parsed && typeof parsed === "object" && "error" in parsed) {
            const errMsg = (parsed as { error?: unknown }).error;
            throw new Error(
                typeof errMsg === "string"
                    ? errMsg
                    : "The AI service returned an error."
            );
        }
        const delta: string =
            (parsed as { choices?: Array<{ delta?: { content?: string } }> })
                ?.choices?.[0]?.delta?.content ?? "";
        if (delta) text += delta;
        return false;
    };

    while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, {stream: true});
        let sepIdx: number;
        while ((sepIdx = sseBuffer.indexOf("\n\n")) >= 0) {
            const rawEvent = sseBuffer.slice(0, sepIdx);
            sseBuffer = sseBuffer.slice(sepIdx + 2);
            if (!rawEvent) continue;
            // Normalize CRLF → LF and extract `data:` lines.
            const lines = rawEvent.replace(/\r\n/g, "\n").split("\n");
            const dataLines = lines
                .filter((l) => l.startsWith("data:"))
                .map((l) => l.slice(5).replace(/^ /, ""));
            if (dataLines.length === 0) continue;
            if (applyEvent(dataLines.join("\n"))) return text;
        }
    }

    // Flush a final partial event some SDKs/proxies leave without a
    // trailing blank line.
    const tail = sseBuffer.trim();
    if (tail) {
        const lines = tail.replace(/\r\n/g, "\n").split("\n");
        const dataLines = lines
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).replace(/^ /, ""));
        if (dataLines.length > 0) applyEvent(dataLines.join("\n"));
    }
    return text;
}

// ─── component ───────────────────────────────────────────────────────

export interface LogAnalyzerDialogProps {
    open: boolean;
    onOpenChange: (v: boolean) => void;
    /** The analyzed file's name (header + prompts + report title). */
    fileName: string | null;
    /** The analyzed file's full text — the chunked analyzer covers up
     *  to 10 MB of it (lib/log-analyze.ts). */
    content: string;
    /** True while the host is still fetching the file's text — renders
     *  the summary skeletons instead of the (still empty) numbers. */
    loading?: boolean;
}

export function LogAnalyzerDialog({
                                       open,
                                       onOpenChange,
                                       fileName,
                                       content,
                                       loading = false,
                                   }: LogAnalyzerDialogProps) {
    type Status = "idle" | "streaming" | "done" | "error";
    const [status, setStatus] = React.useState<Status>("idle");
    const [explanation, setExplanation] = React.useState<string | null>(null);
    const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
    const explainAbortRef = React.useRef<AbortController | null>(null);

    /* CHUNKED SUMMARY — the pure heuristics scan up to 10 MB of the
     * file's text in line-aligned 200 KB chunks. The chunk loop runs
     * inside a WEB WORKER (lib/log-analyze-worker.ts) so multi-megabyte
     * logs never compete with the renderer for the main thread; the
     * worker streams live {progress, tally} messages that drive the
     * same honest analyzed-bytes progress line the dialog always had.
     * Fallbacks: no Worker global (SSR / unsupported embedder) or a
     * spawn/analysis failure → the previous main-thread macrotask path
     * (analyzeLogProgressive). The worker is TERMINATED on dialog close
     * and on every re-run (the effect cleanup) — no leaked threads. */
    const [summary, setSummary] = React.useState<LogSummary | null>(null);
    const [progress, setProgress] = React.useState<{analyzedChars: number; originalChars: number} | null>(null);

    // NO KEY → the disabled "Explain top error" state (the tooltip
    // explains the Settings → AI path). The pure summary above it works
    // regardless — graceful degradation by design.
    const aiProviderReady = getActiveChatProvider(loadSettings()) !== null;

    // The chunked summary — re-run whenever the dialog opens on a new
    // file (the content prop). A cancelled run (a newer content landed
    // or the dialog closed) discards its result and its worker.
    React.useEffect(() => {
        if (!open) return;
        let cancelled = false;
        let worker: Worker | null = null;
        setSummary(null);
        setProgress(null);
        const onFallbackProgress = ({analyzedChars, originalChars}: {analyzedChars: number; originalChars: number}) => {
            if (!cancelled) setProgress({analyzedChars, originalChars});
        };
        // The main-thread fallback — the SAME progressive pipeline, one
        // setTimeout macrotask per chunk. Used when Worker is undefined
        // or the spawn / in-worker analysis failed.
        const runMainThread = () => {
            void analyzeLogProgressive(content, onFallbackProgress).then((result) => {
                if (!cancelled) setSummary(result);
            });
        };
        try {
            if (typeof Worker === "undefined") {
                runMainThread();
            } else {
                worker = new Worker(new URL("@/lib/log-analyze-worker.ts", import.meta.url));
                worker.onmessage = (evt: MessageEvent<LogAnalyzeWorkerResponse>) => {
                    const msg = evt.data;
                    if (cancelled || !msg || typeof msg !== "object") return;
                    if (msg.type === "progress") {
                        setProgress({analyzedChars: msg.analyzedChars, originalChars: msg.originalChars});
                    } else if (msg.type === "done") {
                        setSummary(msg.summary);
                    } else if (msg.type === "error") {
                        // The worker died mid-analysis — terminate it and
                        // finish on the main thread instead of leaving the
                        // dialog spinning on a dead thread.
                        try {
                            worker?.terminate();
                        } catch { /* already gone */ }
                        worker = null;
                        runMainThread();
                    }
                };
                worker.onerror = () => {
                    // Spawn/load failure (an embedder without worker
                    // bundles, a revoked URL) — degrade, don't hang. The
                    // failed worker is terminated (a worker that errored
                    // never recovers) before the fallback starts.
                    if (cancelled) return;
                    try {
                        worker?.terminate();
                    } catch { /* already gone */ }
                    worker = null;
                    runMainThread();
                };
                worker.postMessage({type: "analyze", text: content});
            }
        } catch {
            // Worker construction threw synchronously — the browser-level
            // guarantee is only "typeof Worker !== "undefined""; CSP or a
            // failed script URL can still refuse the spawn.
            if (worker) {
                try {
                    worker.terminate();
                } catch { /* already gone */ }
                worker = null;
            }
            runMainThread();
        }
        return () => {
            cancelled = true;
            if (worker) {
                try {
                    worker.terminate();
                } catch { /* already gone */ }
                worker = null;
            }
        };
    }, [content, open]);

    const displayName = fileName ?? "(no file)";

    const topError = summary?.topErrors[0] ?? null;

    // The honest coverage line — “analyzed X of Y characters (Z% of the
    // file)” — both while scanning (live progress) and after a capped
    // scan (the DialogDescription below repeats it).
    const progressPct = (() => {
        const original = progress?.originalChars ?? content.length;
        if (original <= 0) return 0;
        const analyzed = progress?.analyzedChars ?? 0;
        return Math.min(100, Math.round((analyzed / original) * 100));
    })();

    const runExplain = React.useCallback(async (): Promise<void> => {
        if (!topError) return;
        explainAbortRef.current?.abort();
        const controller = new AbortController();
        explainAbortRef.current = controller;
        setStatus("streaming");
        setExplanation(null);
        setErrorMsg(null);
        try {
            const context = contextLinesFor(content, topError.firstLine);
            const userContent =
                `Explain this recurring error from the log file ${displayName}.\n\n` +
                `Error signature (top of ${(summary?.errorCount ?? 0).toLocaleString("en")} error lines, seen ${topError.count.toLocaleString("en")} times):\n` +
                `${topError.signature}\n\n` +
                `Raw lines around its first occurrence (line ${topError.firstLine}):\n` +
                `${context || topError.signature}`;
            const text = await requestAiChatText(displayName, userContent, controller.signal);
            if (!text.trim()) throw new Error("The AI returned an empty explanation.");
            setExplanation(text.trim());
            setStatus("done");
        } catch (err) {
            // Superseded by a re-run, or the dialog closed — no surface.
            if (err instanceof DOMException && err.name === "AbortError") return;
            setErrorMsg(
                err instanceof Error ? err.message : "The explanation request failed."
            );
            setStatus("error");
        } finally {
            if (explainAbortRef.current === controller) explainAbortRef.current = null;
        }
    }, [topError, content, displayName, summary]);

    // Reset the AI half whenever a NEW file's content lands; abort any
    // in-flight stream on close so nothing keeps burning tokens.
    React.useEffect(() => {
        setStatus("idle");
        setExplanation(null);
        setErrorMsg(null);
        return () => {
            explainAbortRef.current?.abort();
            explainAbortRef.current = null;
        };
    }, [content]);

    const copySummary = async () => {
        if (!summary) return;
        try {
            await navigator.clipboard.writeText(markdownLogReport(displayName, summary));
            toast({
                title: "Summary copied",
                description: "The Markdown report is on your clipboard.",
            });
        } catch {
            toast({
                title: "Copy failed",
                description: "The clipboard is unavailable in this context.",
                variant: "destructive",
            });
        }
    };

    // ── stacked severity bar (pure CSS divs) ──
    const levelTotal = (summary?.errorCount ?? 0) + (summary?.warningCount ?? 0) + (summary?.infoCount ?? 0);
    const pct = (n: number) =>
        levelTotal > 0 ? `${((n / levelTotal) * 100).toFixed(1)}%` : "0%";
    const bar =
        levelTotal === 0 || !summary ? null : (
            <div
                className="flex h-3 w-full overflow-hidden rounded-full border bg-muted/40"
                role="img"
                aria-label={`Level proportions: ${summary.errorCount.toLocaleString("en")} errors, ${summary.warningCount.toLocaleString("en")} warnings, ${summary.infoCount.toLocaleString("en")} info lines`}
            >
                <div
                    className="h-full bg-red-500/80"
                    style={{width: pct(summary.errorCount)}}
                    title={`Errors: ${summary.errorCount.toLocaleString("en")} (${pct(summary.errorCount)})`}
                />
                <div
                    className="h-full bg-amber-500/80"
                    style={{width: pct(summary.warningCount)}}
                    title={`Warnings: ${summary.warningCount.toLocaleString("en")} (${pct(summary.warningCount)})`}
                />
                <div
                    className="h-full bg-icon-info/80"
                    style={{width: pct(summary.infoCount)}}
                    title={`Info: ${summary.infoCount.toLocaleString("en")} (${pct(summary.infoCount)})`}
                />
            </div>
        );

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="flex flex-wrap items-center gap-2 pr-8">
                        <ScrollText className="size-4 shrink-0 text-icon-info" aria-hidden/>
                        <span className="truncate">Log Analyzer</span>
                        <span className="truncate text-xs font-normal text-muted-foreground">
              {displayName}
            </span>
                        <Badge variant="outline" className="shrink-0 text-[10px]">
                            {loading ? "reading…" : !summary ? "analyzing…" : summary.format === "json-lines" ? "JSON lines" : "plain"}
                        </Badge>
                    </DialogTitle>
                    <DialogDescription>
                        {loading
                            ? "Reading the file's text…"
                            : !summary
                                ? "Scanning the log in 200 KB chunks (up to 10 MB)…"
                                : summary.truncated
                                    ? `Analyzed ${summary.analyzedChars.toLocaleString("en")} of ${summary.originalChars.toLocaleString("en")} characters (${summary.originalChars > 0 ? Math.round((summary.analyzedChars / summary.originalChars) * 100) : 0}% of the file) — the summary covers that head.`
                                    : "Pure heuristics — level counts, the most frequent error signatures, the format hint and the time span. Nothing was executed."}
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 min-h-0 space-y-4 overflow-y-auto px-1 pb-1 [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30 hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/50 [&::-webkit-scrollbar-track]:bg-transparent">
                    {loading ? (
                        // The fetch-in-flight skeleton — the summary table's
                        // shape with skeleton rows.
                        <div className="space-y-2" aria-busy="true" aria-label="Reading the file…">
                            <div className="flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
                                <Loader2 className="size-3.5 animate-spin"/>
                                Reading the file…
                            </div>
                            {[0, 1, 2, 3, 4].map((i) => (
                                <Skeleton key={i} className="h-4 w-full"/>
                            ))}
                        </div>
                    ) : !summary ? (
                        /* The chunked scan in flight — the honest progress
                     * line the analyzeLogProgressive callback drives. */
                        <div className="space-y-2" role="status" aria-live="polite" aria-label="Analyzing the log…">
                            <div className="flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
                                <Loader2 className="size-3.5 animate-spin"/>
                                analyzed {(progress?.analyzedChars ?? 0).toLocaleString("en")} of {(progress?.originalChars ?? content.length).toLocaleString("en")} characters ({progressPct}% of the file)
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                                <div className="h-full bg-icon-info/70 transition-[width] duration-150" style={{width: `${progressPct}%`}}/>
                            </div>
                        </div>
                    ) : (
                    <>
                    {/* ── the summary table + severity bar */}
                    <table
                        className="w-full text-xs"
                        aria-label="Log summary"
                    >
                        <tbody>
                        {[
                            ["Total lines", summary.totalLines.toLocaleString("en")],
                            ["Errors", summary.errorCount.toLocaleString("en")],
                            ["Warnings", summary.warningCount.toLocaleString("en")],
                            ["Info", summary.infoCount.toLocaleString("en")],
                            [
                                "Time span",
                                summary.timeSpan
                                    ? `${summary.timeSpan.startIso.replace("T", " ").replace(/\.\d{3}Z$/, "Z")} → ${summary.timeSpan.endIso.replace("T", " ").replace(/\.\d{3}Z$/, "Z")} (${formatDuration(summary.timeSpan.durationMs)})`
                                    : "—",
                            ],
                        ].map(([label, value]) => (
                            <tr key={label} className="[&>td]:border-b [&>td]:py-1.5">
                                <td className="w-32 text-muted-foreground">{label}</td>
                                <td className="font-mono">{value}</td>
                            </tr>
                        ))}
                        </tbody>
                    </table>

                    {bar ?? (
                        <p className="text-xs text-muted-foreground">
                            No ERROR / WARN / INFO level lines — nothing to chart.
                        </p>
                    )}
                    {bar && (
                        <div className="flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground">
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-sm bg-red-500/80" aria-hidden/>
                {pct(summary.errorCount)} errors
              </span>
                            <span className="flex items-center gap-1">
                <span className="size-2 rounded-sm bg-amber-500/80" aria-hidden/>
                {pct(summary.warningCount)} warnings
              </span>
                            <span className="flex items-center gap-1">
                <span className="size-2 rounded-sm bg-icon-info/80" aria-hidden/>
                {pct(summary.infoCount)} info
              </span>
                        </div>
                    )}

                    {/* ── top error signatures */}
                    <div className="space-y-1.5">
                        <p className="text-xs font-medium">Top error signatures</p>
                        {summary.topErrors.length === 0 ? (
                            <p className="text-xs text-muted-foreground">
                                No error-level lines were found.
                            </p>
                        ) : (
                            <table
                                className="w-full text-xs"
                                aria-label="Top error signatures"
                            >
                                <thead>
                                <tr className="[&>th]:border-b [&>th]:pb-1 text-left text-[10px] text-muted-foreground">
                                    <th className="w-8 font-normal">#</th>
                                    <th className="w-16 font-normal">Count</th>
                                    <th className="w-20 font-normal">First line</th>
                                    <th className="font-normal">Signature</th>
                                </tr>
                                </thead>
                                <tbody>
                                {summary.topErrors.map((sig, i) => (
                                    <tr
                                        key={`${sig.firstLine}-${i}`}
                                        className={cn(
                                            "[&>td]:border-b [&>td]:py-1.5 align-top",
                                            topError === sig && "bg-red-500/5"
                                        )}
                                    >
                                        <td className="text-muted-foreground">{i + 1}</td>
                                        <td className="font-mono tabular-nums">{sig.count.toLocaleString("en")}</td>
                                        <td className="font-mono tabular-nums">{sig.firstLine.toLocaleString("en")}</td>
                                        <td className="break-all font-mono text-[11px]">{sig.signature}</td>
                                    </tr>
                                ))}
                                </tbody>
                            </table>
                        )}
                    </div>

                    {/* ── the AI explanation of the top error */}
                    <div className="space-y-2 rounded-lg border p-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs font-medium">Explain the top error (AI)</p>
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-7 gap-1.5 text-xs"
                                onClick={() => void runExplain()}
                                disabled={!topError || status === "streaming" || !aiProviderReady}
                                aria-label="Explain the most frequent error signature with the configured AI provider"
                                title={
                                    !aiProviderReady
                                        ? "No AI provider configured — open Settings → AI, add an OpenAI-compatible provider and select it, then explain again"
                                        : "Ask the configured AI provider what the top error signature means and how to fix it"
                                }
                            >
                                {status === "streaming" ? (
                                    <Loader2 className="size-3 animate-spin"/>
                                ) : (
                                    <Sparkles className="size-3 text-amber-500"/>
                                )}
                                Explain top error
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                className="ml-auto h-7 gap-1.5 text-xs"
                                onClick={() => void copySummary()}
                                aria-label="Copy the Markdown summary report to the clipboard"
                                title="Copy the whole summary as a Markdown report"
                            >
                                <FileText className="size-3"/>
                                Copy summary
                            </Button>
                        </div>
                        {!topError && (
                            <p className="text-xs text-muted-foreground">
                                No error signature to explain.
                            </p>
                        )}
                        {topError && !aiProviderReady && (
                            <p className="text-xs text-muted-foreground">
                                No AI provider configured — the summary above still works. Open
                                Settings → AI, add an OpenAI-compatible provider (a local
                                inference server or a hosted API) and select it to enable
                                AI explanations.
                            </p>
                        )}
                        {status === "streaming" && (
                            <div className="space-y-1.5" aria-busy="true" aria-label="Streaming the AI explanation">
                                <Skeleton className="h-3 w-full"/>
                                <Skeleton className="h-3 w-5/6"/>
                                <Skeleton className="h-3 w-2/3"/>
                            </div>
                        )}
                        {status === "error" && (
                            <div
                                className="flex flex-col items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-center">
                                <TriangleAlert className="size-5 text-red-500"/>
                                <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>
                                <Button size="sm" variant="outline" onClick={() => void runExplain()}>
                                    <RotateCw className="size-3.5"/>
                                    Retry
                                </Button>
                            </div>
                        )}
                        {explanation && status === "done" && (
                            <p className="break-words whitespace-pre-wrap rounded-md bg-muted/40 p-2 text-xs leading-relaxed text-foreground/90">
                                {explanation}
                            </p>
                        )}
                    </div>
                    </>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
