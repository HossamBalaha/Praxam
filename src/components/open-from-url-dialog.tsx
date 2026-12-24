"use client";

import * as React from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Skeleton} from "@/components/ui/skeleton";
import {useToast} from "@/hooks/use-toast";
import {STORAGE_PREFIX} from "@/lib/config";
import {AlertCircle, CheckCircle2, Eye, EyeOff, FolderInput, Github, History, KeyRound, Loader2, WifiOff,} from "lucide-react";

/**
 * OpenFromUrlDialog — "Import from GitHub…": paste a repository or gist
 * URL and import it into a new workspace folder via POST /api/github-import.
 *
 * ▸ live URL validation with a detection hint (repo / tree-ref / subpath /
 *   gist);
 * ▸ the destination folder name is ASKED, not guessed: an "Import into"
 *   field pre-seeded from the repository (or gist) name — the server
 *   sanitizes + uniquifies on clash, so the row is a wish, not a lock;
 * ▸ an optional GitHub token row (private repositories / secret gists):
 *   pasted into a password field, used for this ONE request only — it is
 *   never written to localStorage and never logged; a 404 while a token
 *   is present surfaces the "token cannot read this repository" hint;
 * ▸ staged progress while the import runs (fetching → unpacking →
 *   importing) plus skeletons for the recent-imports list;
 * ▸ success state: folder name + file count + the "reload from source
 *   later" note (the import persists .praxam/source.json in the folder)
 *   and a Done button that hands the folder to the IDE AND closes the
 *   dialog (the primary action reads as done, not as a dead click);
 * ▸ the Import / Done / Import-another actions sit RIGHT-aligned — the
 *   convention every other dialog in the app follows;
 * ▸ error card with a dedicated, clean OFFLINE state when the server
 *   reports the network is unreachable;
 * ▸ recent imports (localStorage, 5 max) refill the input on click.
 */

const RECENTS_KEY = `${STORAGE_PREFIX}.github.imports`;
const RECENTS_MAX = 5;

/* ── local types ─────────────────────────────────────────────────── */

interface RecentImport {
    url: string;
    folder: string;
    time: number;
}

interface ImportResult {
    folder: string;
    name: string;
    files: number;
    url: string;
    ref?: string;
}

interface ImportError {
    message: string;
    offline: boolean;
}

type Phase = "idle" | "running" | "done" | "error";
type Stage = "fetching" | "unpacking" | "importing";

const STAGES: Stage[] = ["fetching", "unpacking", "importing"];
const STAGE_LABEL: Record<Stage, string> = {
    fetching: "Fetching…",
    unpacking: "Unpacking…",
    importing: "Importing…",
};
const STAGE_STEP_MS = 2200;

/* ── client-side URL parsing (mirror of the route's parser) ───────── */

interface ParsedUrl {
    kind: "repo" | "gist";
    owner?: string;
    repo?: string;
    gistId?: string;
    ref?: string;
    subpath?: string;
}

function decodeSegment(seg: string): string {
    try {
        return decodeURIComponent(seg);
    } catch {
        return seg;
    }
}

function parseGithubUrlClient(raw: string): ParsedUrl | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    let u: URL;
    try {
        u = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    } catch {
        return null;
    }
    const host = u.hostname.toLowerCase();
    if (host === "gist.github.com" || host === "www.gist.github.com") {
        const id = u.pathname.split("/").filter(Boolean)[0] ?? "";
        if (/^[\w-]+$/.test(id)) return {kind: "gist", gistId: id};
        return null;
    }
    if (host !== "github.com" && host !== "www.github.com") return null;
    const segs = u.pathname.split("/").filter(Boolean);
    if (segs.length < 2) return null;
    const owner = decodeSegment(segs[0]);
    const repo = decodeSegment(segs[1]).replace(/\.git$/i, "");
    if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
    let ref: string | undefined;
    let subpath: string | undefined;
    if (segs.length >= 4 && segs[2] === "tree") {
        ref = decodeSegment(segs[3]) || undefined;
        const rest = segs.slice(4).map(decodeSegment);
        if (rest.length) subpath = rest.join("/");
    }
    return {kind: "repo", owner, repo, ref, subpath};
}

/** The default folder name for a parsed URL — the repository name for
 *  repos, the gist id for gists (the server applies the same default). */
function defaultFolderName(parsed: ParsedUrl | null): string {
    if (!parsed) return "";
    if (parsed.kind === "gist") return `gist-${parsed.gistId ?? ""}`;
    return parsed.repo ?? "";
}

/** Decode a folder slug (base64url of the name) — the client-side twin
 *  of scripts.ts deslugify, for showing recent import folder names. */
function deslugName(slug: string): string {
    try {
        const binary = window.atob(slug.replace(/-/g, "+").replace(/_/g, "/"));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return new TextDecoder().decode(bytes);
    } catch {
        return slug;
    }
}

/** "2 min ago"-style age for the recent list. */
function relativeTime(at: number): string {
    if (!Number.isFinite(at) || at <= 0) return "";
    const diff = Date.now() - at;
    if (diff < 60_000) return "just now";
    if (diff < 3_600_000) return `${Math.round(diff / 60_000)} min ago`;
    if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} h ago`;
    if (diff < 30 * 86_400_000) return `${Math.round(diff / 86_400_000)} d ago`;
    return new Date(at).toLocaleDateString();
}

/* ── the dialog ──────────────────────────────────────────────────── */

export function OpenFromUrlDialog({
                                      open,
                                      onOpenChange,
                                      onImported,
                                  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onImported?: (folderSlug: string, fileCount: number) => void;
}) {
    const {toast} = useToast();
    const [url, setUrl] = React.useState("");
    const [into, setInto] = React.useState("");
    const [token, setToken] = React.useState("");
    const [tokenVisible, setTokenVisible] = React.useState(false);
    const [phase, setPhase] = React.useState<Phase>("idle");
    const [stage, setStage] = React.useState<Stage>("fetching");
    const [runId, setRunId] = React.useState(0);
    const [result, setResult] = React.useState<ImportResult | null>(null);
    const [error, setError] = React.useState<ImportError | null>(null);
    const [recents, setRecents] = React.useState<RecentImport[] | null>(null);
    // Track whether the destination row was touched by the user — the
    // seed follows the URL until the first manual edit, then freezes.
    const intoTouchedRef = React.useRef(false);

    // Reset + hydrate the recent list whenever the dialog opens.
    React.useEffect(() => {
        if (!open) return;
        setUrl("");
        setInto("");
        intoTouchedRef.current = false;
        setToken("");
        setTokenVisible(false);
        setPhase("idle");
        setResult(null);
        setError(null);
        setRecents(null); // skeleton while localStorage hydrates (SSR-safe)
        const t = window.setTimeout(() => {
            try {
                const raw = window.localStorage.getItem(RECENTS_KEY);
                const parsed: unknown = raw ? JSON.parse(raw) : [];
                if (Array.isArray(parsed)) {
                    const list = parsed
                        .filter(
                            (r): r is RecentImport =>
                                typeof r === "object" &&
                                r !== null &&
                                typeof (r as RecentImport).url === "string" &&
                                typeof (r as RecentImport).folder === "string"
                        )
                        .map((r) => ({
                            url: r.url,
                            folder: r.folder,
                            time: typeof r.time === "number" ? r.time : 0,
                        }))
                        .slice(0, RECENTS_MAX);
                    setRecents(list);
                    return;
                }
                setRecents([]);
            } catch {
                setRecents([]); // corrupt — start fresh
            }
        }, 0);
        return () => window.clearTimeout(t);
    }, [open]);

    // Stage progression while the import POST is in flight (the server does
    // the real work in one request; the labels advance on a timer).
    React.useEffect(() => {
        if (phase !== "running") return;
        setStage("fetching");
        let i = 0;
        const timer = window.setInterval(() => {
            i = Math.min(i + 1, STAGES.length - 1);
            setStage(STAGES[i]);
        }, STAGE_STEP_MS);
        return () => window.clearInterval(timer);
    }, [phase, runId]);

    const parsed = React.useMemo(() => parseGithubUrlClient(url), [url]);

    // Seed the destination with the repository name until the user edits it.
    React.useEffect(() => {
        if (intoTouchedRef.current) return;
        setInto(defaultFolderName(parsed));
    }, [parsed]);

    const hint = parsed
        ? parsed.kind === "gist"
            ? `Gist ${parsed.gistId} — its files will be written into a new folder.`
            : `Repository ${parsed.owner}/${parsed.repo}${
                parsed.ref ? ` — ref ${parsed.ref}` : " — default branch"
            }${parsed.subpath ? ` — subpath ${parsed.subpath}` : ""}.`
        : url.trim()
            ? "Not a GitHub repository or gist URL yet."
            : "";

    const pushRecent = (entry: RecentImport) => {
        setRecents((prev) => {
            const next = [entry, ...(prev ?? [])]
                // Newest occurrence of a URL wins; order stays recency-first.
                .filter((r, i, arr) => arr.findIndex((x) => x.url === r.url) === i)
                .slice(0, RECENTS_MAX);
            try {
                window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
            } catch {
                /* quota — keep them for this session only */
            }
            return next;
        });
    };

    const doImport = async () => {
        if (!parsed || phase === "running") return;
        setRunId((n) => n + 1);
        setPhase("running");
        setError(null);
        setResult(null);
        try {
            const res = await fetch("/api/github-import", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    url: url.trim(),
                    mode: parsed.kind,
                    ref: parsed.kind === "repo" ? parsed.ref : undefined,
                    subpath: parsed.subpath,
                    into: into.trim() || undefined,
                    // The token rides this ONE request only — it is never
                    // stored (no localStorage, no recents, no source.json).
                    token: token.trim() || undefined,
                }),
            });
            const data = (await res.json()) as {
                ok?: boolean;
                folder?: string;
                name?: string;
                files?: number;
                url?: string;
                ref?: string;
                error?: string;
                offline?: boolean;
            };
            if (!res.ok || !data.ok || !data.folder) {
                throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), {
                    offline: data.offline === true,
                });
            }
            const done: ImportResult = {
                folder: data.folder,
                name: typeof data.name === "string" && data.name ? data.name : data.folder,
                files: typeof data.files === "number" ? data.files : 0,
                url: typeof data.url === "string" ? data.url : url.trim(),
                ref: typeof data.ref === "string" ? data.ref : undefined,
            };
            setResult(done);
            setPhase("done");
            // The token row clears with the success — it already served its
            // single request and must not sit in the DOM for round two.
            setToken("");
            pushRecent({url: url.trim(), folder: done.folder, time: Date.now()});
            toast({
                title: `Imported into ${done.name}`,
                description: `${done.files} file${done.files === 1 ? "" : "s"} from GitHub.`,
            });
        } catch (err) {
            const e = err as Error & { offline?: boolean };
            setError({message: e.message, offline: e.offline === true});
            setPhase("error");
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Github className="size-4"/>
                        Import from GitHub
                    </DialogTitle>
                    <DialogDescription>
                        Fetch a repository archive (or a gist) into a new folder in
                        the workspace — public repos as-is, private ones with a token.
                    </DialogDescription>
                </DialogHeader>

                {phase !== "done" && (
                    <>
                        {/* URL input + live detection hint */}
                        <div className="flex flex-col gap-1.5">
                            <Input
                                value={url}
                                onChange={(e) => setUrl(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" && parsed && phase !== "running") {
                                        e.preventDefault();
                                        void doImport();
                                    }
                                }}
                                placeholder="https://github.com/owner/repo"
                                aria-label="GitHub repository or gist URL"
                                className="h-9 text-xs"
                                spellCheck={false}
                                disabled={phase === "running"}
                            />
                            {hint && (
                                <p className="px-1 text-[11px] text-muted-foreground" aria-live="polite">
                                    {hint}
                                </p>
                            )}
                            {parsed?.subpath && (
                                <p className="px-1 text-[11px] text-muted-foreground">
                                    Import only the subpath{" "}
                                    <span className="font-mono">{parsed.subpath}</span> — the rest of
                                    the repository is skipped.
                                </p>
                            )}
                        </div>

                        {/* Destination folder — asked, not guessed */}
                        <div className="flex flex-col gap-1.5">
                            <label
                                htmlFor="gh-import-into"
                                className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-muted-foreground"
                            >
                                <FolderInput className="size-3"/>
                                Import into folder
                            </label>
                            <Input
                                id="gh-import-into"
                                value={into}
                                onChange={(e) => {
                                    intoTouchedRef.current = true;
                                    setInto(e.target.value);
                                }}
                                placeholder={defaultFolderName(parsed) || "repository name"}
                                aria-label="Destination folder name in the workspace"
                                className="h-9 text-xs"
                                spellCheck={false}
                                disabled={phase === "running"}
                            />
                            <p className="px-1 text-[11px] text-muted-foreground">
                                A new folder with this name is created in the active project{parsed?.kind === "repo" && parsed.repo ? ` (default: ${parsed.repo})` : ""} — name clashes are auto-suffixed.
                            </p>
                        </div>

                        {/* Optional token — private repositories / secret gists */}
                        <div className="flex flex-col gap-1.5">
                            <label
                                htmlFor="gh-import-token"
                                className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-muted-foreground"
                            >
                                <KeyRound className="size-3"/>
                                Access token (private repos — optional)
                            </label>
                            <div className="relative">
                                <Input
                                    id="gh-import-token"
                                    type={tokenVisible ? "text" : "password"}
                                    value={token}
                                    onChange={(e) => setToken(e.target.value)}
                                    placeholder="ghp_… or github_pat_… — leave empty for public repos"
                                    aria-label="Optional GitHub personal access token"
                                    className="h-9 pr-9 text-xs"
                                    spellCheck={false}
                                    autoComplete="off"
                                    disabled={phase === "running"}
                                />
                                <button
                                    type="button"
                                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                                    onClick={() => setTokenVisible((v) => !v)}
                                    aria-label={tokenVisible ? "Hide the token" : "Show the token"}
                                    title={tokenVisible ? "Hide the token" : "Show the token"}
                                    tabIndex={-1}
                                >
                                    {tokenVisible ? <EyeOff className="size-3.5"/> : <Eye className="size-3.5"/>}
                                </button>
                            </div>
                            <p className="px-1 text-[11px] text-muted-foreground">
                                Used for this import only — never saved, never logged. Create one at
                                GitHub ▸ Settings ▸ Developer settings ▸ Personal access tokens with
                                read access to the repository.
                            </p>
                        </div>

                        {/* Import action — RIGHT-aligned like every other
                            dialog's primary action in the app */}
                        <div className="flex flex-wrap items-center justify-end gap-2">
                            {phase === "running" && (
                                <span className="mr-auto text-[11px] text-muted-foreground">
                                    Large archives can take a moment…
                                </span>
                            )}
                            <Button
                                className="h-9 gap-1.5 text-xs"
                                disabled={!parsed || phase === "running"}
                                onClick={() => void doImport()}
                            >
                                {phase === "running" ? (
                                    <>
                                        <Loader2 className="size-3.5 animate-spin"/>
                                        {STAGE_LABEL[stage]}
                                    </>
                                ) : (
                                    <>
                                        <Github className="size-3.5"/>
                                        Import
                                    </>
                                )}
                            </Button>
                        </div>

                        {/* error card — offline gets its own clean state */}
                        {phase === "error" && error && (
                            <div className="text-xs" role="alert">
                                {error.offline ? (
                                    <div
                                        className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-50 px-4 py-3 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                                        <WifiOff className="size-4 shrink-0 translate-y-0.5"/>
                                        <div className="flex flex-col gap-0.5">
                                            <p className="font-medium">
                                                GitHub unreachable — check your network.
                                            </p>
                                            <p className="break-words text-amber-800/80 dark:text-amber-300/80">
                                                {error.message}
                                            </p>
                                        </div>
                                    </div>
                                ) : (
                                    <div
                                        className="flex items-start gap-2 rounded-lg border border-red-300/70 bg-red-50 px-4 py-3 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
                                        <AlertCircle className="size-4 shrink-0 translate-y-0.5"/>
                                        <p className="break-words">{error.message}</p>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* recent imports */}
                        <div className="flex flex-col gap-1.5">
                            <p className="text-[11px] font-medium text-muted-foreground">
                                Recent imports
                            </p>
                            {recents === null ? (
                                <div className="flex flex-col gap-1.5" aria-label="Loading recent imports">
                                    {[0, 1].map((i) => (
                                        <Skeleton key={i} className="h-8 w-full"/>
                                    ))}
                                </div>
                            ) : recents.length === 0 ? (
                                <p className="px-1 text-[11px] text-muted-foreground">
                                    Imports you make appear here for quick re-use.
                                </p>
                            ) : (
                                <ul className="flex flex-col gap-1">
                                    {recents.map((r) => (
                                        <li key={r.url}>
                                            <button
                                                type="button"
                                                className="flex w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-[11px] transition-colors hover:bg-accent"
                                                onClick={() => {
                                                    setUrl(r.url);
                                                    setPhase("idle");
                                                    setError(null);
                                                }}
                                                title={`Use ${r.url} again`}
                                                aria-label={`Fill the URL field with ${r.url}`}
                                            >
                                                <History className="size-3 shrink-0 text-muted-foreground"/>
                                                <span
                                                    className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
                          {r.url}
                        </span>
                                                <span className="shrink-0 text-muted-foreground">
                          {relativeTime(r.time)}
                        </span>
                                                <span className="max-w-24 shrink-0 truncate">
                          {deslugName(r.folder)}
                        </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </>
                )}

                {/* success state */}
                {phase === "done" && result && (
                    <div
                        className="flex flex-col gap-3 rounded-lg border border-emerald-500/40 bg-emerald-50 px-4 py-4 text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
                        role="status"
                    >
                        <div className="flex items-start gap-2">
                            <CheckCircle2 className="size-4 shrink-0 translate-y-0.5"/>
                            <div className="flex flex-col gap-1">
                                <p className="font-medium">
                                    Imported into <span className="font-mono">{result.name}</span>
                                </p>
                                <p className="break-all text-emerald-800/80 dark:text-emerald-300/80">
                                    {result.files} file{result.files === 1 ? "" : "s"}
                                    {result.ref ? ` from ${result.ref}` : ""} — {result.url}
                                </p>
                            </div>
                        </div>
                        <p className="text-[11px] text-emerald-800/70 dark:text-emerald-300/70">
                            Reload from source later: the folder keeps a{" "}
                            <span className="font-mono">.praxam/source.json</span> note of
                            where it came from.
                        </p>
                        <div className="flex items-center justify-end gap-2">
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 text-xs"
                                onClick={() => {
                                    setPhase("idle");
                                    setResult(null);
                                }}
                            >
                                Import another…
                            </Button>
                            <Button
                                size="sm"
                                className="h-8 gap-1.5 text-xs"
                                onClick={() => {
                                    // Done = hand the folder to the IDE (the
                                    // parent selects + refreshes the tree)
                                    // AND close the dialog — the action must
                                    // read as finished, not as a dead click.
                                    onImported?.(result.folder, result.files);
                                    onOpenChange(false);
                                }}
                            >
                                <CheckCircle2 className="size-3.5"/>
                                Done
                            </Button>
                        </div>
                    </div>
                )}

                <p className="text-[10px] text-muted-foreground">
                    Shallow import — file contents only, no git history. Archives are
                    capped at 100 MB / 5000 files. The token, when given, is used for
                    this import only.
                </p>
            </DialogContent>
        </Dialog>
    );
}
