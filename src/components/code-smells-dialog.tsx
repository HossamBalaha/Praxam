"use client";

/**
 * CodeSmellsDialog — the Code Smell Detector surface (Tools ▸ Workbenches
 * ▸ Code Smell Detector… and the command palette's "Detect code smells").
 *
 * Runs the PURE heuristic detector (src/lib/code-smells.ts — no parser:
 * indent/brace heuristics with a best-effort comment/string masker) over
 * the ACTIVE file's buffer and renders one row per finding, ordered by
 * severity (god-file > long-function > deep-nesting > long-param-list >
 * magic-number). Clicking a row jumps the editor to the smell's line
 * through the same jump-to-line ref the palette symbols use.
 *
 * Each row carries TWO AI affordances:
 *
 *  · "Suggest refactor" — builds a prompt from the smell (kind +
 *    location + evidence + the offending snippet) and routes it to the
 *    integrated AI chat through the app-wide `praxam:ai-prompt` event
 *    (askIntegratedAi — the AiChatSidebar opens itself and sends).
 *
 *  · "Preview & apply" — the one-click refactor execution: a DIRECT
 *    call to the same /api/ai-chat route the sidebar talks to (the
 *    completions-style client shape: {messages, context, provider} +
 *    SSE parse), carrying the smell REGION's source + the refactor
 *    prompt (buildSmellRegionRefactorPrompt — pure, lib/code-smells).
 *    The answer's fenced code block is diffed against the region in a
 *    BEFORE/AFTER side-by-side preview (lineDiff + wordDiffSegments —
 *    the same pure primitives the DiffView editor tab uses), and
 *    Apply splices the refactored region back through the optional
 *    onApplyRefactor callback (the whole-buffer replacement is the
 *    parent's undoable buffer edit — the same contract the chat's
 *    "Apply to file" uses). Decline discards. Skeletons while the call
 *    is in flight; an honest error state with Retry (never an infinite
 *    skeleton); tooltips + aria-labels throughout.
 *
 * Both buttons are disabled with an honest tooltip while no chat
 * provider is configured (Settings → AI — getActiveChatProvider null).
 *
 * Detection is synchronous, but it still runs through a busy state —
 * a huge buffer's pass lands a beat after the dialog opens, and the
 * "Analyzing…" row keeps that honest instead of a blank table. Failures
 * (a pathological buffer) surface as a toast, never a crash.
 */
import * as React from "react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Skeleton} from "@/components/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table";
import {Check, Copy, FileCheck2, Loader2, SearchCheck, Sparkles, TriangleAlert, Wand2} from "lucide-react";
import {cn} from "@/lib/utils";
import {messageOfHttpError} from "@/lib/http-error";
import {useToast} from "@/hooks/use-toast";
import {
    applyRegionRefactor,
    buildSmellRegionRefactorPrompt,
    CompareCodeSmells,
    DetectCodeSmells,
    extractSmellRegion,
    type CodeSmell,
    smellFenceLanguage,
    smellRegionRange,
    SMELL_REGION_RADIUS_LINES,
} from "@/lib/code-smells";
import {lineDiff, wordDiffSegments} from "@/lib/word-diff";
import {extractCodeBlock} from "@/lib/inline-ai";
import {readPersistedSampling} from "@/lib/ai-shared";
import {askIntegratedAi} from "@/components/ask-ai-button";
import {getActiveChatProvider, loadSettings} from "@/lib/settings";

/** The per-kind badge look (severity-ordered — see CompareCodeSmells). */
const KIND_BADGE: Record<CodeSmell["kind"], string> = {
    "god-file": "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30",
    "long-function": "bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30",
    "deep-nesting": "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
    "long-param-list": "bg-icon-info/15 text-icon-info dark:text-icon-info border-icon-info/30",
    "magic-number": "bg-zinc-500/15 text-zinc-600 dark:text-zinc-400 border-zinc-500/30",
};

/** The per-kind display label. */
const KIND_LABEL: Record<CodeSmell["kind"], string> = {
    "god-file": "god file",
    "long-function": "long function",
    "deep-nesting": "deep nesting",
    "long-param-list": "long param list",
    "magic-number": "magic number",
};

/** Excerpt the offending snippet around `line` (1-based) with
 *  line-numbered rows, so the model sees exactly where the smell
 *  lives. Pure — clipped to the buffer's bounds. The radius defaults
 *  to the lib's SMELL_REGION_RADIUS_LINES so the chat prompt and the
 *  Preview & apply region cover the same lines. */
export function excerptSnippet(source: string, line: number, radius = SMELL_REGION_RADIUS_LINES): string {
    const lines = source.split("\n");
    const first = Math.max(1, line - radius);
    const last = Math.min(lines.length, line + radius);
    const rows: string[] = [];
    for (let i = first; i <= last; i++) {
        rows.push(`${String(i).padStart(5, " ")} | ${lines[i - 1] ?? ""}`);
    }
    return rows.join("\n");
}

/** The fence language for the prompt's code block, derived from the
 *  detector's language id (JS-like ids fence as javascript). */
export function fenceLanguage(language?: string): string {
    return smellFenceLanguage(language);
}

/** Stream one /api/ai-chat request to completion and return the full
 *  answer text — the SAME completions-style client shape the chat
 *  sidebar and the inline AI widget use (POST {messages, context,
 *  provider} + the SSE parse loop: `data:` events carrying
 *  choices[0].delta.content, a `data: [DONE]` terminator, and
 *  `{"error"}` events surfaced as exceptions so the caller can show
 *  the retryable error state). */
async function streamAiAnswer(
    prompt: string,
    context: {fileName?: string},
    signal: AbortSignal
): Promise<string> {
    const chatProvider = getActiveChatProvider(loadSettings());
    const sampling = readPersistedSampling();
    const res = await fetch("/api/ai-chat", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            messages: [{role: "user" as const, content: prompt}],
            ...(context.fileName ? {context: {fileName: context.fileName}} : {}),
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
    let answer = "";
    /** Apply one complete SSE event payload; throws on server-sent
     *  error events so the catch below surfaces them honestly. */
    const applyEvent = (data: string): boolean => {
        if (data === "[DONE]") return true;
        let parsed: unknown;
        try {
            parsed = JSON.parse(data);
        } catch {
            return false;
        }
        if (parsed && typeof parsed === "object" && "error" in parsed) {
            const errMsg = (parsed as { error?: unknown }).error;
            throw new Error(typeof errMsg === "string" ? errMsg : "The AI service returned an error.");
        }
        answer +=
            (parsed as { choices?: Array<{ delta?: { content?: string } }> })
                ?.choices?.[0]?.delta?.content ?? "";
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
            const lines = rawEvent.replace(/\r\n/g, "\n").split("\n");
            const dataLines = lines
                .filter((l) => l.startsWith("data:"))
                .map((l) => l.slice(5).replace(/^ /, ""));
            if (dataLines.length === 0) continue;
            if (applyEvent(dataLines.join("\n"))) break;
        }
    }
    return answer;
}

/** Build the per-smell refactor prompt (kind + location + evidence +
 *  detail + the excerpted snippet). Pure — the button sends it through
 *  askIntegratedAi (the shared praxam:ai-prompt event). */
export function buildSmellRefactorPrompt(
    smell: CodeSmell,
    fileName: string | undefined,
    source: string,
    language?: string
): string {
    const label = KIND_LABEL[smell.kind];
    return [
        `A static code-smell detector flagged a ${label} in ${fileName ?? "the current file"} at line ${smell.line} (evidence: ${smell.evidence}).`,
        smell.detail,
        "",
        "Suggest a concrete refactor for this smell: show the refactored code for the offending region and explain the change in a few sentences. Keep the behavior identical.",
        "",
        "```" + fenceLanguage(language),
        excerptSnippet(source, smell.line),
        "```",
    ].join("\n");
}

export function CodeSmellsDialog({
                                     open,
                                     onOpenChange,
                                     fileName,
                                     source,
                                     language,
                                     onJumpToLine,
                                     onApplyRefactor,
                                 }: {
    open: boolean;
    onOpenChange: (v: boolean) => void;
    /** The analyzed file's display name (header only). */
    fileName?: string;
    /** The ACTIVE file's buffer — the live editor text, not the disk copy. */
    source: string;
    /** The file's language id (python default — JS-like ids use braces). */
    language?: string;
    /** Jump the editor to a 1-based line (the palette-symbols mechanism). */
    onJumpToLine: (line: number) => void;
    /** The Preview & apply flow's write-back: receives the FULL new
     *  source (the smell's region spliced with the AI's refactor) so
     *  the parent can swap the editor buffer through its own undoable
     *  replaceBuffer path — the same contract the chat's "Apply to
     *  file" (onApplyCode) uses. Absent = Apply stays disabled with
     *  an honest tooltip (Copy still works). */
    onApplyRefactor?: (newSource: string) => void;
}) {
    const {toast} = useToast();
    const [scanning, setScanning] = React.useState(false);
    const [smells, setSmells] = React.useState<CodeSmell[]>([]);
    // The AI-endpoint gate — resolved at OPEN time exactly like the
    // other AI affordances (getActiveChatProvider null = the button
    // stays disabled with the honest setup tooltip).
    const [aiConfigured, setAiConfigured] = React.useState(false);
    React.useEffect(() => {
        if (!open) return;
        setAiConfigured(getActiveChatProvider(loadSettings()) !== null);
    }, [open, source, language]);

    /* ── The Preview & apply flow's state ─────────────────────────────
     * previewRefactor holds the AI's answer for one smell (the region
     * bounds + both sides of the diff); previewLoading drives the
     * skeleton; previewError drives the Retry state. A new click aborts
     * the in-flight request first (one preview at a time). */
    const [preview, setPreview] = React.useState<{
        smell: CodeSmell;
        first: number;
        last: number;
        before: string;
        after: string;
    } | null>(null);
    const [previewLoading, setPreviewLoading] = React.useState(false);
    const [previewError, setPreviewError] = React.useState<string | null>(null);
    const previewAbortRef = React.useRef<AbortController | null>(null);
    // The smell the Retry button re-runs (the last attempted one).
    const lastPreviewSmellRef = React.useRef<CodeSmell | null>(null);
    // Copy feedback for the refactored region's Copy button.
    const [copiedRegion, setCopiedRegion] = React.useState(false);
    const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    // Abort the in-flight preview call + clear the copy timer when the
    // dialog goes away — nothing may fire after unmount.
    React.useEffect(() => {
        return () => {
            previewAbortRef.current?.abort();
            previewAbortRef.current = null;
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
            copyTimerRef.current = null;
        };
    }, []);

    // (Re)run detection whenever the dialog opens (or the buffer changes
    // while it is open) — through the busy state, off the paint path, with
    // the failure path toasted instead of thrown.
    React.useEffect(() => {
        if (!open) return;
        setScanning(true);
        const t = window.setTimeout(() => {
            try {
                setSmells(DetectCodeSmells(source, {language}));
            } catch (err) {
                setSmells([]);
                toast({
                    title: "Code smell detection failed",
                    description: (err as Error).message,
                    variant: "destructive",
                });
            } finally {
                setScanning(false);
            }
        }, 30);
        return () => window.clearTimeout(t);
    }, [open, source, language, toast]);

    // Severity-ordered rows (god-file first), line-ascending within a kind.
    const ordered = React.useMemo(() => [...smells].sort(CompareCodeSmells), [smells]);

    /** Jump to a smell's line and dismiss — the user wants to SEE it. */
    const jumpTo = (smell: CodeSmell) => {
        onOpenChange(false);
        onJumpToLine(smell.line);
    };

    /** Send the smell's refactor prompt to the integrated AI chat — the
     *  shared askIntegratedAi route (the AiChatSidebar opens + sends).
     *  The dialog closes so the chat is the next thing the user sees. */
    const suggestRefactor = (smell: CodeSmell) => {
        askIntegratedAi(buildSmellRefactorPrompt(smell, fileName, source, language));
        onOpenChange(false);
    };

    /** Fetch the smell's REFACTORED REGION from the AI (the direct
     *  /api/ai-chat call) and stage it for the before/after preview —
     *  nothing is written until Apply. A second click supersedes the
     *  in-flight call. */
    const previewRefactor = async (smell: CodeSmell) => {
        const controller = new AbortController();
        previewAbortRef.current?.abort();
        previewAbortRef.current = controller;
        lastPreviewSmellRef.current = smell;
        setPreviewLoading(true);
        setPreviewError(null);
        setPreview(null);
        try {
            const prompt = buildSmellRegionRefactorPrompt(smell, fileName, source, language);
            const answer = await streamAiAnswer(prompt, {fileName}, controller.signal);
            const after = extractCodeBlock(answer);
            if (!after || !after.trim()) {
                throw new Error("The model returned no refactored code block — retry, or use \"Suggest refactor\" to discuss it in the chat instead.");
            }
            const {first, last} = smellRegionRange(source, smell.line);
            setPreview({
                smell,
                first,
                last,
                before: extractSmellRegion(source, first, last),
                after,
            });
        } catch (err) {
            if ((err as Error).name === "AbortError" || controller.signal.aborted) return;
            setPreviewError((err as Error).message || "The AI refactor request failed.");
        } finally {
            if (previewAbortRef.current === controller) {
                previewAbortRef.current = null;
                setPreviewLoading(false);
            }
        }
    };

    /** Apply the staged refactor: splice the region (pure
     *  applyRegionRefactor) and hand the FULL new source to the
     *  parent's buffer edit — then discard the preview. */
    const acceptPreview = () => {
        if (!preview) return;
        const newSource = applyRegionRefactor(source, preview.first, preview.last, preview.after);
        setPreview(null);
        onApplyRefactor?.(newSource);
    };

    /** Decline — discard the staged refactor, touch nothing. */
    const declinePreview = () => {
        previewAbortRef.current?.abort();
        previewAbortRef.current = null;
        setPreview(null);
        setPreviewError(null);
        setPreviewLoading(false);
    };

    /** Copy the staged refactored region (the always-available manual
     *  path — works even when the host has not wired onApplyRefactor). */
    const copyPreviewRegion = async () => {
        if (!preview) return;
        try {
            await navigator.clipboard.writeText(preview.after);
            setCopiedRegion(true);
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
            copyTimerRef.current = setTimeout(() => setCopiedRegion(false), 1500);
            toast({
                title: "Refactored region copied",
                description: `Paste it over lines ${preview.first}–${preview.last} in the editor.`,
                variant: "success",
            });
        } catch {
            toast({title: "Copy failed", description: "The clipboard refused the write.", variant: "destructive"});
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <SearchCheck className="size-4 text-emerald-500"/>
                        Code Smell Detector{fileName ? ` — ${fileName}` : ""}
                    </DialogTitle>
                    <DialogDescription>
                        Heuristic scan of the active file: god files, long functions, deep
                        nesting, long parameter lists and magic numbers. Click a row to jump
                        to the line.
                    </DialogDescription>
                </DialogHeader>

                {scanning ? (
                    <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-4 text-xs text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin" aria-hidden="true"/>
                        Analyzing the active file…
                    </div>
                ) : ordered.length === 0 ? (
                    <div className="rounded-md border bg-muted/30 px-3 py-6 text-center text-xs text-muted-foreground">
                        No smells detected
                    </div>
                ) : (
                    <div className="max-h-[60vh] overflow-y-auto rounded-md border">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="h-8 w-32 text-xs">Kind</TableHead>
                                    <TableHead className="h-8 w-16 text-xs">Line</TableHead>
                                    <TableHead className="h-8 w-32 text-xs">Evidence</TableHead>
                                    <TableHead className="h-8 text-xs">Detail</TableHead>
                                    <TableHead className="h-8 w-36 text-xs">Refactor</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {ordered.map((smell, i) => (
                                    <TableRow
                                        key={`${smell.kind}-${smell.line}-${i}`}
                                        className="cursor-pointer"
                                        tabIndex={0}
                                        aria-label={`Jump to line ${smell.line} — ${KIND_LABEL[smell.kind]}`}
                                        onClick={() => jumpTo(smell)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" || e.key === " ") {
                                                e.preventDefault();
                                                jumpTo(smell);
                                            }
                                        }}
                                    >
                                        <TableCell className="py-1.5">
                                            <Badge variant="outline"
                                                   className={cn("h-5 px-1.5 text-[10px] font-normal", KIND_BADGE[smell.kind])}>
                                                {KIND_LABEL[smell.kind]}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="py-1.5 font-mono text-xs">{smell.line}</TableCell>
                                        <TableCell className="py-1.5 font-mono text-xs text-muted-foreground"
                                                   title={smell.evidence}>
                                            {smell.evidence}
                                        </TableCell>
                                        <TableCell className="py-1.5 text-xs text-muted-foreground">
                                            {smell.detail}
                                        </TableCell>
                                        <TableCell className="py-1.5">
                                            {/* The TWO AI affordances, stacked: "Suggest
                                  refactor" (the integrated chat route) and
                                  "Preview & apply" (the direct call + the
                                  before/after diff below). Both keep
                                  stopPropagation so the row's jump does not
                                  ALSO fire; disabled + tooltip when no chat
                                  provider is configured. */}
                                            <div className="flex flex-col items-start gap-1">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-6 gap-1 px-1.5 text-[10px]"
                                                    disabled={!aiConfigured}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        suggestRefactor(smell);
                                                    }}
                                                    title={
                                                        aiConfigured
                                                            ? `Send this ${KIND_LABEL[smell.kind]} (line ${smell.line}) plus the offending snippet to the integrated AI chat for a concrete refactor`
                                                            : "No AI chat provider is configured — add an OpenAI-compatible endpoint in Settings → AI to enable AI refactor suggestions"
                                                    }
                                                    aria-label={`Suggest a refactor for the ${KIND_LABEL[smell.kind]} on line ${smell.line} with AI`}
                                                >
                                                    <Sparkles className="size-3 text-purple-500"/>
                                                    Suggest refactor
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-6 gap-1 px-1.5 text-[10px]"
                                                    disabled={!aiConfigured}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        void previewRefactor(smell);
                                                    }}
                                                    title={
                                                        aiConfigured
                                                            ? `Ask the AI for the refactored code of this ${KIND_LABEL[smell.kind]}'s region (±${SMELL_REGION_RADIUS_LINES} lines around line ${smell.line}), review it in a before/after diff, then apply it to the buffer`
                                                            : "No AI chat provider is configured — add an OpenAI-compatible endpoint in Settings → AI to enable the one-click refactor preview"
                                                    }
                                                    aria-label={`Preview and apply an AI refactor for the ${KIND_LABEL[smell.kind]} on line ${smell.line}`}
                                                >
                                                    {previewLoading && lastPreviewSmellRef.current?.line === smell.line ? (
                                                        <Loader2 className="size-3 animate-spin"/>
                                                    ) : (
                                                        <Wand2 className="size-3 text-emerald-500"/>
                                                    )}
                                                    Preview & apply
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                )}
            </DialogContent>
            {/* ── The Preview & apply review: a BEFORE/AFTER side-by-side
                line diff of the smell's region vs the AI's refactored
                code. Accept splices the region through onApplyRefactor
                (the parent's undoable buffer swap); Decline discards.
                Skeletons while the call is in flight; the error state
                carries Retry (the skeleton never spins forever). */}
            <Dialog
                open={previewLoading || preview != null || previewError != null}
                onOpenChange={(o) => {
                    if (!o) declinePreview();
                }}
            >
                <DialogContent className="flex max-h-[80vh] w-[min(52rem,96vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(52rem,96vw)]">
                    <DialogHeader className="border-b border-border/60 px-5 py-4">
                        <DialogTitle className="flex items-center gap-2 text-base">
                            <Wand2 className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            Preview & apply the AI refactor
                            {preview && (
                                <>
                                    <Badge variant="outline"
                                           className={cn("h-5 px-1.5 text-[10px] font-normal", KIND_BADGE[preview.smell.kind])}
                                           title={`The refactor targets the ${KIND_LABEL[preview.smell.kind]} detected on line ${preview.smell.line}`}>
                                        {KIND_LABEL[preview.smell.kind]}
                                    </Badge>
                                    <span className="truncate font-mono text-[12px] font-normal text-muted-foreground">
                                        {fileName ? `${fileName} · ` : ""}lines {preview.first}–{preview.last}
                                    </span>
                                </>
                            )}
                        </DialogTitle>
                        <DialogDescription className="text-[12.5px]">
                            Review the region's diff before anything changes — Apply replaces lines
                            {" "}{preview?.first ?? "…"}–{preview?.last ?? "…"} in the editor buffer (the file is not
                            written to disk until you save; ⌘Z still undoes). Decline discards everything.
                        </DialogDescription>
                    </DialogHeader>
                    {previewLoading ? (
                        /* The in-flight skeleton — the row's spinner AND
                           this skeleton stop the moment the call settles. */
                        <div className="flex flex-col gap-2 px-5 py-4">
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <Loader2 className="size-3.5 animate-spin" aria-hidden="true"/>
                                Asking the AI for the refactored region…
                            </div>
                            {Array.from({length: 6}, (_, i) => (
                                <Skeleton key={i} className={`h-5 ${i % 2 === 0 ? "w-full" : "w-4/5"}`}/>
                            ))}
                        </div>
                    ) : previewError ? (
                        /* The honest error state with a Retry — never an
                           infinite skeleton. */
                        <div className="flex flex-col items-start gap-2 px-5 py-4" role="alert">
                            <p className="flex items-start gap-1.5 text-[12.5px] text-destructive">
                                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true"/>
                                {previewError}
                            </p>
                            <div className="flex items-center gap-2">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 gap-1.5 px-3 text-[12px]"
                                    onClick={() => {
                                        const smell = lastPreviewSmellRef.current;
                                        if (smell) void previewRefactor(smell);
                                    }}
                                    disabled={previewLoading}
                                    title="Ask the AI again for the refactored region"
                                    aria-label="Retry the AI refactor preview"
                                >
                                    <Loader2 className={cn("size-3.5", previewLoading && "animate-spin")}/>
                                    Retry
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-3 text-[12px] text-muted-foreground"
                                    onClick={declinePreview}
                                    title="Discard the failed preview and close"
                                >
                                    Dismiss
                                </Button>
                            </div>
                        </div>
                    ) : preview ? (
                        <>
                            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                                <RegionDiffPreview before={preview.before} after={preview.after}/>
                            </div>
                            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/60 px-5 py-3">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 gap-1.5 px-3 text-[12px]"
                                    onClick={() => void copyPreviewRegion()}
                                    title="Copy the refactored region to the clipboard — paste it over the region in the editor for manual application"
                                    aria-label="Copy the refactored region to the clipboard"
                                >
                                    {copiedRegion ? (
                                        <Check className="size-3.5 text-emerald-500"/>
                                    ) : (
                                        <Copy className="size-3.5"/>
                                    )}
                                    {copiedRegion ? "Copied" : "Copy region"}
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-3 text-[12px]"
                                    onClick={declinePreview}
                                    title="Discard the refactored region — nothing is written"
                                    aria-label="Decline the AI refactor"
                                >
                                    Decline
                                </Button>
                                <Button
                                    size="sm"
                                    className="h-7 gap-1.5 bg-emerald-600 px-3 text-[12px] text-white hover:bg-emerald-700"
                                    onClick={acceptPreview}
                                    disabled={!onApplyRefactor}
                                    title={
                                        onApplyRefactor
                                            ? "Apply the refactored region to the editor buffer (lines are spliced 1:1 — review, save when happy, ⌘Z undoes)"
                                            : "The host has not wired the apply callback — copy the region and paste it manually instead"
                                    }
                                    aria-label="Apply the AI refactor to the editor buffer"
                                >
                                    <FileCheck2 className="size-3.5"/>
                                    Apply to editor
                                </Button>
                            </div>
                        </>
                    ) : null}
                </DialogContent>
            </Dialog>
        </Dialog>
    );
}

/* ── The before/after side-by-side line diff ─────────────────────── */

/** One rendered row of the side-by-side diff: an equal pair, or a
 *  changed pair where either side may be missing (null = the row only
 *  exists on the other side). */
type RegionDiffRow =
    | {kind: "same"; left: string; right: string}
    | {kind: "change"; left: string | null; right: string | null};

/** Pair a line-diff op run into side-by-side rows — the same pairing
 *  rule word-diff documents (within a non-equal run, removes precede
 *  adds, so the k-th remove pairs with the k-th add). */
function buildRegionDiffRows(before: string, after: string): RegionDiffRow[] {
    const a = before.split("\n");
    const b = after.split("\n");
    const ops = lineDiff(a, b);
    const rows: RegionDiffRow[] = [];
    let i = 0;
    while (i < ops.length) {
        const op = ops[i];
        if (op.type === "equal") {
            rows.push({kind: "same", left: a[op.aIndex], right: b[op.bIndex]});
            i++;
            continue;
        }
        // Collect the non-equal run, then pair removes with adds.
        const removes: string[] = [];
        const adds: string[] = [];
        while (i < ops.length && ops[i].type !== "equal") {
            const run = ops[i];
            if (run.type === "remove") removes.push(a[run.aIndex]);
            else adds.push(b[run.bIndex]);
            i++;
        }
        const pairs = Math.max(removes.length, adds.length);
        for (let k = 0; k < pairs; k++) {
            rows.push({kind: "change", left: removes[k] ?? null, right: adds[k] ?? null});
        }
    }
    return rows;
}

/** One side's cell with the intra-line word highlight (the pure
 *  wordDiffSegments — the same primitive the DiffView editor tab
 *  uses; each side diffs against the other so both show their own
 *  changed spans). A null partner means the line only exists on the
 *  other side — the cell renders empty (the tint shows the gap). */
function RegionDiffSide({text, other}: {text: string | null; other: string | null}) {
    if (text === null) return <span aria-hidden="true"/>;
    const segments = wordDiffSegments(text, other ?? "");
    return (
        <span className="whitespace-pre-wrap break-all min-w-0 flex-1">
            {segments.map((seg, i) => (
                <span
                    key={i}
                    className={seg.changed ? "rounded-sm bg-amber-500/25" : undefined}
                >
                    {seg.text}
                </span>
            ))}
        </span>
    );
}

/** The before/after preview: a two-column line diff (left = the current
 *  region, right = the AI's refactor), changed lines tinted red/green
 *  with word-level highlights inside. Pure render — all diffing happens
 *  in the pure helpers from lib/word-diff. */
function RegionDiffPreview({before, after}: {before: string; after: string}) {
    const rows = React.useMemo(() => buildRegionDiffRows(before, after), [before, after]);
    const changed = rows.filter((r) => r.kind === "change").length;
    return (
        <div className="flex flex-col gap-2">
            <p className="flex items-center gap-3 text-[11px]">
                <span className="text-red-600 dark:text-red-400 tabular-nums">before (current region)</span>
                <span className="text-emerald-600 dark:text-emerald-400 tabular-nums">after (AI refactor)</span>
                <span className="ml-auto text-muted-foreground tabular-nums" title={`${changed} changed line pair(s)`}>
                    {changed} changed line{changed === 1 ? "" : "s"}
                </span>
            </p>
            <div className="overflow-hidden rounded-md border font-mono text-[11px]">
                {rows.map((row, i) => (
                    <div
                        key={i}
                        className={cn(
                            "grid grid-cols-2 gap-px",
                            row.kind === "change"
                                ? "border-l-2 border-l-amber-500/60"
                                : "text-muted-foreground"
                        )}
                    >
                        <div
                            className={cn(
                                "flex items-start gap-2 px-2 py-px",
                                row.kind === "change" && (row.left !== null ? "bg-red-500/10 text-red-700 dark:text-red-300" : "bg-red-500/5")
                            )}
                        >
                            {row.kind === "change" && (
                                <span className="w-2 shrink-0 select-none text-muted-foreground/70" aria-hidden="true">−</span>
                            )}
                            <RegionDiffSide text={row.left} other={row.right}/>
                        </div>
                        <div
                            className={cn(
                                "flex items-start gap-2 px-2 py-px",
                                row.kind === "change" && (row.right !== null ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-emerald-500/5")
                            )}
                        >
                            {row.kind === "change" && (
                                <span className="w-2 shrink-0 select-none text-muted-foreground/70" aria-hidden="true">+</span>
                            )}
                            <RegionDiffSide text={row.right} other={row.left}/>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
