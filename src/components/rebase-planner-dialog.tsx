"use client";

import * as React from "react";
import {
    ArrowDown,
    ArrowUp,
    Check,
    Copy,
    ListOrdered,
    Loader2,
    Play,
    Sparkles,
    SquareX,
    TriangleAlert,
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
import {messageOfHttpError} from "@/lib/http-error";
import {toast} from "@/hooks/use-toast";
import {buildRebaseTodo, type RebaseAction} from "@/lib/rebase-planner";
import {
    buildConflictResolutionPrompt,
    ExtractConflictRegions,
    FormatConflictSuggestion,
} from "@/lib/rebase-conflicts";
import {extractCodeBlock} from "@/lib/inline-ai";
import {readPersistedSampling} from "@/lib/ai-shared";
import {getActiveChatProvider, loadSettings} from "@/lib/settings";

/**
 * RebasePlannerDialog — the INTERACTIVE-REBASE TODO EDITOR opened from
 * the branch picker's "Plan interactive rebase…" item.
 *
 * The dialog lists the commits an interactive rebase onto the chosen
 * branch would rewrite (the route's rebaseCandidates action —
 * `git log <onto>..HEAD`, oldest first, the exact todo order), one row
 * per commit with an action dropdown (pick / reword / edit / squash /
 * fixup / drop — reword enables the subject input), a LIVE PREVIEW of
 * the todo file the rebase will run (buildRebaseTodo — the same pure
 * builder the route feeds to GIT_SEQUENCE_EDITOR), and a "Start
 * rebase" that posts the plan to /api/git-command's rebase-plan.
 *
 * Failure guidance matches the branch picker's rebase flow: any stop
 * (conflict or an `edit` row) leaves the repo mid-rebase, surfaced
 * with the exact next steps — resolve in the working tree then
 * `git rebase --continue` from the terminal, or the Abort button here
 * (git rebase --abort, the same route action the picker uses).
 *
 * CONFLICT RESOLUTION ASSISTANT: while stopped, a "Suggest
 * resolutions" action reads the UNMERGED worktree files (the
 * git-status route the diff panel uses + /api/file's slugs), parses
 * the standard conflict markers with the pure ExtractConflictRegions
 * (lib/rebase-conflicts.ts), asks the integrated /api/ai-chat route
 * for a merged resolution per hunk, and renders per-file suggestions
 * as COPYABLE blocks (manual application BY DESIGN — the user edits
 * the file, then continues the rebase). A failed pass shows an honest
 * error + Retry; a stop with no unresolved conflicts shows the honest
 * empty state.
 */

/** One planned row (the dialog's working state). */
interface PlanRow {
    /** The full hash (what the route validates). */
    hash: string;
    shortSha: string;
    author: string;
    /** The ORIGINAL subject (the label git would show). */
    subject: string;
    /** The planned action. */
    action: RebaseAction;
    /** The reword subject (edited inline; only reword uses it). */
    newSubject: string;
}

/** The candidate row shape from the rebaseCandidates action. */
interface CandidateRow {
    sha: string;
    shortSha: string;
    author: string;
    timestamp: number;
    subject: string;
}

/* ── The conflict-resolution assistant's constants + helpers ────── */

/** The porcelain UNMERGED pairs (git's conflict codes): UU both
 *  modified, AA both added, DD both deleted, AU/UA/UD/DU added vs
 *  deleted. A status entry whose XY pair is one of these is a
 *  conflict the worktree still carries. */
const UNMERGED_PAIRS: ReadonlySet<string> = new Set([
    "UU", "AA", "DD", "AU", "UA", "UD", "DU",
]);

/** How many conflicted files one suggestion pass reads (the honest
 *  cap — beyond it the pass says so instead of hammering the AI). */
const MAX_CONFLICT_FILES = 8;
/** How many hunks per file get an AI resolution in one pass. */
const MAX_HUNKS_PER_FILE = 6;

/** Base64url-encode a string the way lib/scripts.ts `slugify` does
 *  server-side, so /api/file's folder/file slugs accept it. */
function pathSlug(s: string): string {
    const bytes = new TextEncoder().encode(s);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Stream one /api/ai-chat request to completion and return the full
 *  answer text — the same wire protocol the chat sidebar + the inline
 *  AI widget use (SSE `data:` events carrying choices[0].delta.content,
 *  a `data: [DONE]` terminator, `{"error"}` events surfaced as
 *  exceptions so the caller can offer a Retry). */
async function requestAiText(prompt: string, signal: AbortSignal): Promise<string> {
    const chatProvider = getActiveChatProvider(loadSettings());
    const sampling = readPersistedSampling();
    const res = await fetch("/api/ai-chat", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            messages: [{role: "user" as const, content: prompt}],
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
     *  error events so the caller surfaces them honestly. */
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

/** The todo actions in the dropdown (git's own verbs, todo order). */
const ACTIONS: Array<{value: RebaseAction; label: string; hint: string}> = [
    {value: "pick", label: "pick", hint: "apply the commit as-is"},
    {value: "reword", label: "reword", hint: "apply it with a new subject (edit the line below)"},
    {value: "edit", label: "edit", hint: "stop at the commit for amendments"},
    {value: "squash", label: "squash", hint: "fold into the previous commit, keep both messages"},
    {value: "fixup", label: "fixup", hint: "fold into the previous commit, discard this message"},
    {value: "drop", label: "drop", hint: "remove the commit from the branch"},
];

export function RebasePlannerDialog({
    open,
    onOpenChange,
    branches,
    current,
    onWorktreeChanged,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Every local branch name (the onto candidates). */
    branches: string[];
    /** The currently checked-out branch (excluded from the onto picker). */
    current: string | null;
    /** Refresh callback after a finished/aborted rebase (git refresh + tree). */
    onWorktreeChanged?: () => void;
}) {
    // The chosen base branch (onto).
    const [onto, setOnto] = React.useState<string>("");
    // The plan rows, oldest first (the todo order).
    const [rows, setRows] = React.useState<PlanRow[]>([]);
    // The candidates load state.
    const [loading, setLoading] = React.useState(false);
    // The load error (an honest fallback hint when the range is empty).
    const [loadError, setLoadError] = React.useState<string | null>(null);
    // Whether the rebase itself is running.
    const [running, setRunning] = React.useState(false);
    // A conflict/stop state (the abort guidance panel).
    const [stopped, setStopped] = React.useState<string | null>(null);
    // The conflict-resolution assistant (manual application by design):
    // the in-flight flag, the honest error (Retry re-runs the pass),
    // the per-file suggestion cards and the copied feedback chip.
    const [suggestLoading, setSuggestLoading] = React.useState(false);
    const [suggestError, setSuggestError] = React.useState<string | null>(null);
    const [suggestions, setSuggestions] = React.useState<Array<{file: string; text: string}> | null>(null);
    const [copiedFile, setCopiedFile] = React.useState<string | null>(null);
    const suggestAbortRef = React.useRef<AbortController | null>(null);
    const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    // Pick a sensible default onto: main → master → develop → first
    // non-current branch.
    React.useEffect(() => {
        if (!open) return;
        const candidates = branches.filter((b) => b !== current);
        const preferred = ["main", "master", "develop"].find((b) => candidates.includes(b));
        setOnto(preferred ?? candidates[0] ?? "");
        setStopped(null);
        setSuggestions(null);
        setSuggestError(null);
    }, [open, branches, current]);

    // Abort any in-flight suggestion pass + clear the copy timer when the
    // dialog goes away — nothing may fire after unmount.
    React.useEffect(() => {
        return () => {
            suggestAbortRef.current?.abort();
            suggestAbortRef.current = null;
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
            copyTimerRef.current = null;
        };
    }, []);

    // Load the candidates whenever the dialog opens / the onto changes.
    const loadCandidates = React.useCallback(async (ref: string) => {
        if (!ref) {
            setRows([]);
            return;
        }
        setLoading(true);
        setLoadError(null);
        try {
            const res = await fetch("/api/git-command", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "rebaseCandidates", ref}),
            });
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                commits?: CandidateRow[];
                error?: string;
            };
            if (!res.ok || !data.ok || !Array.isArray(data.commits)) {
                setRows([]);
                setLoadError(data.error ?? "Could not list the commits to rebase.");
                return;
            }
            setRows(
                data.commits.map((c) => ({
                    hash: c.sha,
                    shortSha: c.shortSha,
                    author: c.author,
                    subject: c.subject,
                    action: "pick",
                    newSubject: c.subject,
                }))
            );
        } catch {
            setRows([]);
            setLoadError("Could not list the commits to rebase.");
        } finally {
            setLoading(false);
        }
    }, []);

    React.useEffect(() => {
        if (open && onto) void loadCandidates(onto);
    }, [open, onto, loadCandidates]);

    // Row mutations (immutable state updates).
    const setAction = (index: number, action: RebaseAction) => {
        setRows((current2) =>
            current2.map((row, i) => (i === index ? {...row, action} : row))
        );
    };
    const setSubject = (index: number, subject: string) => {
        setRows((current2) =>
            current2.map((row, i) => (i === index ? {...row, newSubject: subject} : row))
        );
    };
    const move = (index: number, delta: -1 | 1) => {
        setRows((current2) => {
            const next = [...current2];
            const target = index + delta;
            if (target < 0 || target >= next.length) return current2;
            const [row] = next.splice(index, 1);
            next.splice(target, 0, row!);
            return next;
        });
    };

    // The LIVE PREVIEW — the same pure builder the route uses, so the
    // preview IS the todo file the rebase will run.
    const todoPreview = React.useMemo(
        () =>
            buildRebaseTodo(
                rows.map((row) => ({
                    hash: row.shortSha || row.hash,
                    action: row.action,
                    // reword rows apply the edited subject; every other
                    // row's subject is the display label.
                    subject: row.action === "reword" ? row.newSubject.trim() || row.subject : row.subject,
                }))
            ),
        [rows]
    );

    // Start the planned rebase.
    const startRebase = async () => {
        if (!onto || running) return;
        setRunning(true);
        setStopped(null);
        setSuggestions(null);
        setSuggestError(null);
        try {
            const res = await fetch("/api/git-command", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    action: "rebase-plan",
                    onto,
                    commits: rows.map((row) => ({
                        hash: row.hash,
                        action: row.action,
                        subject: row.action === "reword" ? row.newSubject.trim() : row.subject,
                    })),
                }),
            });
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                output?: string;
                conflict?: boolean;
                error?: string;
            };
            if (!res.ok || !data.ok) {
                if (data.conflict) {
                    // The honest stop state — the repo is mid-rebase.
                    setStopped(data.error ?? "The rebase stopped.");
                    toast({
                        title: "Rebase stopped",
                        description: (data.error ?? "").slice(0, 300),
                        variant: "destructive",
                    });
                } else {
                    toast({
                        title: "Rebase plan",
                        description: data.error ?? `HTTP ${res.status}`,
                        variant: "destructive",
                    });
                }
                return;
            }
            toast({
                title: "Rebase complete",
                description: (data.output ?? "The planned rebase finished.").slice(0, 400),
            });
            onOpenChange(false);
            onWorktreeChanged?.();
            window.dispatchEvent(new Event("praxam:git-refresh"));
        } catch (err) {
            toast({
                title: "Rebase plan",
                description: (err as Error).message || "Network error.",
                variant: "destructive",
            });
        } finally {
            setRunning(false);
        }
    };

    // Abort a stopped rebase (the same abort action the picker flow
    // uses — git rebase --abort restores the pre-rebase branch).
    const abortRebase = async () => {
        setRunning(true);
        try {
            const res = await fetch("/api/git-command", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "abort", kind: "rebase"}),
            });
            const data = (await res.json().catch(() => ({}))) as {ok?: boolean; error?: string};
            if (!res.ok || !data.ok) {
                toast({title: "Abort rebase", description: data.error ?? "Failed.", variant: "destructive"});
                return;
            }
            toast({title: "Rebase aborted", description: "The branch is back to its pre-rebase state."});
            setStopped(null);
            setSuggestions(null);
            setSuggestError(null);
            onWorktreeChanged?.();
            window.dispatchEvent(new Event("praxam:git-refresh"));
        } finally {
            setRunning(false);
        }
    };

    /* ── The conflict-resolution assistant ──────────────────────────
     * "Suggest resolutions" (shown while the rebase is stopped on
     * conflicts): reads the UNMERGED files' worktree text through the
     * same git + file APIs the diff panel uses, parses the conflict
     * hunks with the pure ExtractConflictRegions, asks the integrated
     * AI route for a merged resolution per hunk, and renders per-file
     * suggestions as COPYABLE blocks — application is MANUAL BY
     * DESIGN (the user edits the file, then git rebase --continue). */
    const readConflictedFile = async (repoPath: string, signal: AbortSignal): Promise<string | null> => {
        // /api/file speaks folder+file slugs; the git-status path is
        // repo-root-relative, so two interpretations are tried, each
        // honest for its repo shape: the whole path against the active
        // project root, then the path minus its first segment (a repo
        // whose root sits ABOVE the active project reports
        // "Project/src/x.py").
        const attempts = [repoPath];
        const parts = repoPath.split("/");
        if (parts.length > 1) attempts.push(parts.slice(1).join("/"));
        for (const rel of attempts) {
            try {
                const res = await fetch(
                    `/api/file?folder=${encodeURIComponent(pathSlug("."))}&file=${encodeURIComponent(pathSlug(rel))}`,
                    {signal}
                );
                if (!res.ok) continue;
                const text = await res.text();
                // A NUL byte means the "conflict" is really binary — no
                // text hunks to suggest on.
                if (text.includes("\u0000")) return null;
                return text;
            } catch (err) {
                if ((err as Error).name === "AbortError") throw err;
                /* try the next interpretation */
            }
        }
        return null;
    };

    /** One full suggestion pass: gather the conflicts, resolve each
     *  hunk with the AI route, compose the per-file copy blocks. */
    const suggestResolutions = async () => {
        if (suggestLoading) return;
        const controller = new AbortController();
        suggestAbortRef.current?.abort();
        suggestAbortRef.current = controller;
        setSuggestLoading(true);
        setSuggestError(null);
        setSuggestions(null);
        try {
            // The unmerged set comes from the git-status route the diff
            // panel reads (porcelain XY pairs — see UNMERGED_PAIRS).
            const statusRes = await fetch("/api/git-status", {signal: controller.signal});
            const status = (await statusRes.json().catch(() => ({}))) as {
                ok?: boolean;
                entries?: Array<{path: string; indexStatus: string; wtStatus: string}>;
            };
            if (!statusRes.ok || !status.ok || !Array.isArray(status.entries)) {
                throw new Error("Could not read the git status — is the project still a git repo?");
            }
            const unmerged = status.entries.filter((e) => UNMERGED_PAIRS.has(`${e.indexStatus}${e.wtStatus}`));
            if (unmerged.length === 0) {
                // The honest empty state: the stop was an `edit` row or
                // the conflicts were already resolved in the worktree.
                setSuggestions([]);
                return;
            }
            const worktreeTexts: Record<string, string> = {};
            for (const entry of unmerged.slice(0, MAX_CONFLICT_FILES)) {
                const text = await readConflictedFile(entry.path, controller.signal);
                if (text != null) worktreeTexts[entry.path] = text;
            }
            const regions = ExtractConflictRegions(worktreeTexts);
            if (regions.length === 0) {
                setSuggestions([]);
                return;
            }
            const out: Array<{file: string; text: string}> = [];
            for (const region of regions) {
                const capped = Math.min(region.hunks.length, MAX_HUNKS_PER_FILE);
                const resolutions: Array<string | null> = [];
                for (let h = 0; h < capped; h++) {
                    const hunk = region.hunks[h];
                    const prompt = buildConflictResolutionPrompt({
                        file: region.file,
                        hunkIndex: h + 1,
                        hunkCount: capped,
                        ours: hunk.ours,
                        theirs: hunk.theirs,
                        base: hunk.base,
                    });
                    try {
                        const raw = await requestAiText(prompt, controller.signal);
                        resolutions.push(extractCodeBlock(raw) ?? (raw.trim() ? raw.trim() : null));
                    } catch (err) {
                        if ((err as Error).name === "AbortError" || controller.signal.aborted) throw err;
                        // One hunk's failure never kills the whole file —
                        // the block composes with the hunks that answered.
                        resolutions.push(null);
                    }
                }
                const text = FormatConflictSuggestion(region.file, resolutions);
                if (text) out.push({file: region.file, text});
            }
            if (controller.signal.aborted) return;
            setSuggestions(out);
        } catch (err) {
            if ((err as Error).name === "AbortError" || controller.signal.aborted) return;
            setSuggestError((err as Error).message || "The resolution suggestions failed.");
        } finally {
            if (suggestAbortRef.current === controller) {
                suggestAbortRef.current = null;
                setSuggestLoading(false);
            }
        }
    };

    /** Copy one file's suggestion to the clipboard (manual application:
     *  the user pastes it into the file in their editor). */
    const copySuggestion = async (card: {file: string; text: string}) => {
        try {
            await navigator.clipboard.writeText(card.text);
            setCopiedFile(card.file);
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
            copyTimerRef.current = setTimeout(() => setCopiedFile(null), 1500);
            toast({
                title: "Resolution copied",
                description: `Paste it into ${card.file} in the editor, then run git rebase --continue.`,
                variant: "success",
            });
        } catch {
            toast({title: "Copy failed", description: "The clipboard refused the write.", variant: "destructive"});
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] w-[min(46rem,95vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(46rem,95vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <ListOrdered className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Plan interactive rebase
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        Arrange the todo git would open — reorder rows, pick an action per commit, reword
                        subjects — then run the whole plan as one headless rebase.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
                    {/* The onto picker. */}
                    <div className="flex items-center gap-2">
                        <label className="text-[12.5px] font-medium" htmlFor="rebase-onto">Rebase onto</label>
                        <select
                            id="rebase-onto"
                            value={onto}
                            onChange={(e) => setOnto(e.target.value)}
                            className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[12.5px] outline-none focus:border-emerald-500/60"
                        >
                            {branches.filter((b) => b !== current).map((b) => (
                                <option key={b} value={b}>{b}</option>
                            ))}
                        </select>
                    </div>

                    {/* The commit rows (the todo). */}
                    {loading ? (
                        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                            <Loader2 className="size-3.5 animate-spin"/>
                            Loading the commits to rebase…
                        </p>
                    ) : loadError ? (
                        <p className="flex items-start gap-1.5 text-[12px] text-muted-foreground">
                            <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-500" aria-hidden="true"/>
                            {loadError} — nothing to rebase onto {onto || "the branch"} (the range
                            &lt;onto&gt;..HEAD is empty), or the branch does not exist yet.
                        </p>
                    ) : rows.length === 0 ? (
                        <p className="text-[12.5px] text-muted-foreground">
                            No commits to rebase — the current branch has nothing ahead of the chosen base.
                        </p>
                    ) : (
                        <div className="flex flex-col gap-1.5" role="list" aria-label="Planned commits">
                            {rows.map((row, index) => (
                                <div
                                    key={row.hash}
                                    role="listitem"
                                    className={cn(
                                        "flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-card px-3 py-2",
                                        row.action === "drop" && "opacity-50"
                                    )}
                                >
                                    {/* Reorder arrows (top row applies first). */}
                                    <div className="flex shrink-0 flex-col">
                                        <button
                                            type="button"
                                            onClick={() => move(index, -1)}
                                            disabled={index === 0}
                                            aria-label={`Move ${row.shortSha} up`}
                                            className="text-muted-foreground/60 transition-colors hover:text-foreground disabled:opacity-30"
                                        >
                                            <ArrowUp className="size-3"/>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => move(index, 1)}
                                            disabled={index === rows.length - 1}
                                            aria-label={`Move ${row.shortSha} down`}
                                            className="text-muted-foreground/60 transition-colors hover:text-foreground disabled:opacity-30"
                                        >
                                            <ArrowDown className="size-3"/>
                                        </button>
                                    </div>
                                    {/* The action dropdown. */}
                                    <select
                                        value={row.action}
                                        onChange={(e) => setAction(index, e.target.value as RebaseAction)}
                                        aria-label={`Action for ${row.shortSha}`}
                                        title={ACTIONS.find((a) => a.value === row.action)?.hint}
                                        className="shrink-0 rounded-lg border border-border bg-background px-1.5 py-1 font-mono text-[11.5px] outline-none focus:border-emerald-500/60"
                                    >
                                        {ACTIONS.map((a) => (
                                            <option key={a.value} value={a.value}>{a.label}</option>
                                        ))}
                                    </select>
                                    <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
                                        {row.shortSha}
                                    </span>
                                    {/* The subject — editable ONLY for reword. */}
                                    {row.action === "reword" ? (
                                        <input
                                            value={row.newSubject}
                                            onChange={(e) => setSubject(index, e.target.value)}
                                            aria-label={`New subject for ${row.shortSha}`}
                                            placeholder="the new subject (one line, no quotes)"
                                            className="min-w-0 flex-1 rounded-lg border border-emerald-500/40 bg-background px-2 py-1 text-[12px] outline-none focus:border-emerald-500/60"
                                        />
                                    ) : (
                                        <span className="min-w-0 flex-1 truncate text-[12px]" title={`${row.author} — ${row.subject}`}>
                                            {row.subject}
                                        </span>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}

                    {/* The live todo preview. */}
                    {rows.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Todo preview (exactly what the rebase runs)
                            </span>
                            <pre className="max-h-40 overflow-auto rounded-xl border border-border/60 bg-muted/40 p-3 font-mono text-[11px] leading-relaxed">
{todoPreview || "(every commit dropped — nothing to run)"}
                            </pre>
                        </div>
                    )}

                    {/* The honest stop/abort guidance (the branch picker's
                        rebase flow, worded the same way). */}
                    {stopped && (
                        <div className="flex flex-col gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                            <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-amber-700 dark:text-amber-400">
                                <TriangleAlert className="size-3.5" aria-hidden="true"/>
                                The rebase stopped mid-way
                            </span>
                            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                                Resolve the conflicts (or finish your edits) in the working tree, then run
                                <code className="mx-1 rounded bg-muted px-1 py-0.5 font-mono text-[10.5px]">git rebase --continue</code>
                                from the terminal — or abort below to put the branch back exactly as it was.
                                An <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10.5px]">edit</code> row also
                                stops here on purpose.
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="w-fit gap-1.5 px-2.5 text-[12px]"
                                    onClick={() => void suggestResolutions()}
                                    disabled={suggestLoading || running}
                                    title="Read the conflicted files from the working tree and ask the integrated AI for a merged resolution per conflict hunk — suggestions render below as copyable blocks; you apply them manually by editing the file"
                                >
                                    {suggestLoading ? (
                                        <Loader2 className="size-3.5 animate-spin"/>
                                    ) : (
                                        <Sparkles className="size-3.5 text-purple-500"/>
                                    )}
                                    Suggest resolutions
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="w-fit gap-1.5 px-2.5 text-[12px]"
                                    onClick={() => void abortRebase()}
                                    disabled={running}
                                >
                                    <SquareX className="size-3.5 text-red-500"/>
                                    Abort the rebase
                                </Button>
                            </div>
                            {/* The honest failure state — a Retry that re-runs
                                the whole pass (never an infinite skeleton:
                                the spinner stops with this message). */}
                            {suggestError && (
                                <p className="flex items-start gap-1.5 text-[11.5px] text-destructive" role="alert">
                                    <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true"/>
                                    <span className="min-w-0 flex-1">{suggestError}</span>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                                        onClick={() => void suggestResolutions()}
                                        disabled={suggestLoading}
                                        title="Retry the resolution suggestions pass"
                                    >
                                        Retry
                                    </Button>
                                </p>
                            )}
                            {/* The honest empty state — the rebase stopped but
                                no unresolved conflicts were found (an edit
                                row, or the files were already fixed). */}
                            {suggestions !== null && suggestions.length === 0 && !suggestError && (
                                <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                                    No unresolved conflicts found in the working tree — the stop was an
                                    <code className="mx-1 rounded bg-muted px-1 py-0.5 font-mono text-[10.5px]">edit</code> row,
                                    or the conflicts were already resolved. Nothing to suggest on.
                                </p>
                            )}
                            {/* The per-file suggestion cards — each renders as a
                                copyable block with its own Copy button.
                                Application is MANUAL BY DESIGN: the user
                                edits the file, then continues the rebase. */}
                            {suggestions?.map((card) => (
                                <div
                                    key={card.file}
                                    className="flex flex-col gap-1.5 rounded-xl border border-border/60 bg-background p-3"
                                >
                                    <div className="flex items-center gap-2">
                                        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]" title={card.file}>
                                            {card.file}
                                        </span>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                                            onClick={() => void copySuggestion(card)}
                                            title={`Copy the suggested resolution for ${card.file} to the clipboard — paste it into the file in your editor, review it, then run git rebase --continue`}
                                            aria-label={`Copy the suggested resolution for ${card.file}`}
                                        >
                                            {copiedFile === card.file ? (
                                                <Check className="size-3 text-emerald-500"/>
                                            ) : (
                                                <Copy className="size-3"/>
                                            )}
                                            {copiedFile === card.file ? "Copied" : "Copy resolution"}
                                        </Button>
                                    </div>
                                    <pre
                                        className="max-h-64 overflow-auto rounded-xl border border-border/60 bg-muted/40 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all"
                                        aria-label={`Suggested resolution for ${card.file} — informational; apply manually`}
                                    >
{card.text}
                                    </pre>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* The action row. */}
                <div className="flex items-center justify-end gap-2 border-t border-border/60 px-5 py-3">
                    <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} className="px-3 text-[12.5px]">
                        Close
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        className="gap-1.5 px-3 text-[12.5px]"
                        disabled={!onto || rows.length === 0 || running || !todoPreview.trim()}
                        onClick={() => void startRebase()}
                        title="Run git rebase -i with the planned todo (headless — the plan replaces the editor)"
                    >
                        {running ? <Loader2 className="size-3.5 animate-spin"/> : <Play className="size-3.5"/>}
                        Start rebase
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
