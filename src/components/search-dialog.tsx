"use client";

import * as React from "react";
import {
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandSeparator,
} from "@/components/ui/command";
import {BookOpen, Clock, CornerDownLeft, FileCode2, FileSearch, Loader2, Play, X,} from "lucide-react";
import {cn} from "@/lib/utils";
import {STORAGE_PREFIX} from "@/lib/config";
import {subscribeWorkspaceRoots, type SessionRoot} from "@/lib/workspace-sessions";
import {
    clearSearchHistory,
    loadSearchHistory,
    pushSearchHistoryQuery,
    removeSearchHistoryQuery,
} from "@/lib/search-history";

interface SearchFolder {
    name: string;
    slug: string;
    files: { name: string; slug: string }[];
}

interface SearchDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    folders: SearchFolder[];
    /** Called when the user picks a script (run action = false). */
    onSelect: (folderSlug: string, fileSlug: string) => void;
    /** Called when the user picks "Run" via Enter on a script row. */
    onRun?: (folderSlug: string, fileSlug: string) => void;
    /** Default to full-text search mode (from settings). */
    fullTextByDefault?: boolean;
    /** The currently selected folder slug — used by the "Run current
     * script" action so it runs the ACTUAL current script, not
     * flatScripts[0]. */
    currentFolderSlug?: string;
    /** The currently selected file slug — same as above. */
    currentFileSlug?: string;
}

interface FtsHit {
    folder: string;
    folderSlug: string;
    file: string;
    fileSlug: string;
    line: number;
    snippet: string;
    /** The MULTI-ROOT tag — the root's display name (present only on
     *  multi-root search responses). */
    root?: string;
    /** The MULTI-ROOT tag — the root's absolute path. */
    rootPath?: string;
}

/**
 * A cmdk-powered fuzzy search dialog over all folders and scripts.
 * Opens with Ctrl/Cmd+K. Type to filter by folder name, file name,
 * or both — select a row to navigate, or press Enter on a script row
 * to navigate + run.
 *
 * Includes a toggle (top-right of the input) to switch between
 * "name search" (default) and "full-text search" (searches inside
 * file contents via /api/full-text-search).
 *
 * MULTI-ROOT — when the active workspace session carries MORE THAN
 * ONE project root (broadcast on praxam:workspace-roots and read
 * through subscribeWorkspaceRoots), the full-text mode grows a ROOT
 * FILTER chip row: an "All roots" chip plus one chip per root with
 * its file count, each root toggleable — the query stays the same, only
 * the roots the request carries change (repeated roots= params). With
 * one root (or none — the pre-multi-root default) no chips render and
 * the search covers the ACTIVE root exactly as before. Every hit of a
 * multi-root search carries its root's tag so the rows stay
 * distinguishable when roots share file or folder names.
 */
export function SearchDialog({
                                 open,
                                 onOpenChange,
                                 folders,
                                 onSelect,
                                 onRun,
                                 fullTextByDefault,
                                 currentFolderSlug,
                                 currentFileSlug,
                             }: SearchDialogProps) {
    // Always start with false to avoid SSR/client hydration mismatch.
    // The actual default is applied in the useEffect below after mount.
    const [fullTextMode, setFullTextMode] = React.useState(false);
    const [query, setQuery] = React.useState("");
    const [ftsHits, setFtsHits] = React.useState<FtsHit[]>([]);
    const [ftsLoading, setFtsLoading] = React.useState(false);

    // The MULTI-ROOT workspace state — the active session's project
    // roots (the praxam:workspace-roots broadcast; [] until a multi-root
    // session is restored, which keeps the single-root default).
    const [roots, setRoots] = React.useState<SessionRoot[]>([]);
    React.useEffect(() => {
        const unsubscribe = subscribeWorkspaceRoots((next) => setRoots(Array.isArray(next) ? next : []));
        return unsubscribe;
    }, []);

    // The per-root FILE COUNTS for the chips — the same /api/folder-list
    // scan the project picker shows (scriptCount per root). Fetched
    // once per root per dialog open, best-effort (a failed fetch keeps
    // the chip count blank).
    const [rootCounts, setRootCounts] = React.useState<Record<string, number>>({});
    React.useEffect(() => {
        if (!open) return;
        const wanted = roots.filter((r) => !(r.path in rootCounts));
        if (wanted.length === 0) return;
        let cancelled = false;
        for (const root of wanted) {
            void fetch(`/api/folder-list?path=${encodeURIComponent(root.path)}`)
                .then(async (res) => {
                    const data = (await res.json().catch(() => ({}))) as {scriptCount?: number};
                    // Capture the narrowed count OUTSIDE the setState
                    // callback — property narrowing does not cross a
                    // function boundary.
                    const count = typeof data.scriptCount === "number" ? data.scriptCount : null;
                    if (!cancelled && count !== null && count >= 0) {
                        setRootCounts((prev) => ({...prev, [root.path]: count}));
                    }
                })
                .catch(() => undefined);
        }
        return () => {
            cancelled = true;
        };
    }, [open, roots, rootCounts]);

    // The root filter selection — null = "All roots" (every session
    // root rides with the request); an explicit subset lists the chosen
    // root paths. An all-off selection falls back to null (a filter
    // that excludes everything is meaningless, not empty-results).
    const [selectedRootPaths, setSelectedRootPaths] = React.useState<string[] | null>(null);

    /** Toggle one root chip (off from the all-roots default, or back on). */
    const toggleRootChip = (rootPath: string) => {
        setSelectedRootPaths((current) => {
            const all = roots.map((r) => r.path);
            const base = current === null ? all : current.filter((p) => roots.some((r) => r.path === p));
            const next = base.includes(rootPath) ? base.filter((p) => p !== rootPath) : [...base, rootPath];
            return next.length === 0 ? null : next;
        });
    };

    // The roots the current full-text search actually carries — every
    // root until a subset is chosen (single-root workspaces pass NONE,
    // which leaves the request on the server's active-root default).
    const activeRootPaths = React.useMemo(() => {
        if (roots.length <= 1) return [];
        const chosen = selectedRootPaths === null ? roots.map((r) => r.path) : selectedRootPaths.filter((p) => roots.some((r) => r.path === p));
        return chosen.length > 0 ? chosen : roots.map((r) => r.path);
    }, [roots, selectedRootPaths]);

    // Whether the "All roots" chip is the active state.
    const allRootsActive = selectedRootPaths === null || selectedRootPaths.filter((p) => roots.some((r) => r.path === p)).length === roots.length;

    // Recent queries — the persisted recent-QUERIES list (the mirror of
    // the recent-FILES list below). Loaded every time the dialog opens so
    // the chips reflect searches recorded since the last open.
    const [history, setHistory] = React.useState<string[]>([]);
    React.useEffect(() => {
        if (open) setHistory(loadSearchHistory());
    }, [open]);

    // The last query the user typed — the close-time recorder below reads
    // it after the dialog went away, so it lives in a ref, not the state
    // (the reset effect clears the state when the dialog reopens, but the
    // ref still holds what was typed during the closed session).
    const lastQueryRef = React.useRef("");
    React.useEffect(() => {
        lastQueryRef.current = query;
    }, [query]);
    // Record the final query when the dialog closes with one typed — a
    // search that found nothing (or the user just navigated away) still
    // earns its chip so the exact query is one click back.
    React.useEffect(() => {
        if (!open) {
            const q = lastQueryRef.current.trim();
            if (q) setHistory(pushSearchHistoryQuery(q));
        }
    }, [open]);

    /** Record a query into the persisted history (dedupe + cap inside). */
    const recordQuery = (q: string) => {
        const trimmed = q.trim();
        if (!trimmed) return;
        setHistory(pushSearchHistoryQuery(trimmed));
    };

    // Sync from settings after mount + when dialog opens.
    React.useEffect(() => {
        if (open) {
            setFullTextMode(!!fullTextByDefault);
            setQuery("");
            setFtsHits([]);
        }
    }, [open, fullTextByDefault]);

    // Debounced full-text search.
    // the debounce cleanup used to only set a
    // `cancelled` flag — the in-flight /api/full-text-search requests
    // themselves kept running and piled up on every keystroke (each one
    // re-reads the whole corpus server-side). They are now aborted with a
    // real AbortController.
    const ftsAbortRef = React.useRef<AbortController | null>(null);
    React.useEffect(() => {
        if (!open || !fullTextMode || !query.trim()) {
            ftsAbortRef.current?.abort();
            ftsAbortRef.current = null;
            setFtsHits([]);
            return;
        }
        let cancelled = false;
        setFtsLoading(true);
        const t = setTimeout(async () => {
            ftsAbortRef.current?.abort();
            const controller = new AbortController();
            ftsAbortRef.current = controller;
            try {
                // MULTI-ROOT — the chosen roots ride along as repeated
                // roots= params (empty = the server's active-root
                // default); the query itself stays untouched.
                const params = new URLSearchParams({q: query.trim(), limit: "50"});
                for (const rootPath of activeRootPaths) {
                    params.append("roots", rootPath);
                }
                const res = await fetch(
                    `/api/full-text-search?${params.toString()}`,
                    {signal: controller.signal}
                );
                const data = await res.json();
                if (!cancelled) {
                    setFtsHits(data.hits ?? []);
                }
            } catch (err) {
                if (
                    !cancelled &&
                    !(err instanceof DOMException && err.name === "AbortError")
                ) {
                    setFtsHits([]);
                }
            } finally {
                if (!cancelled) setFtsLoading(false);
            }
        }, 300);
        return () => {
            cancelled = true;
            clearTimeout(t);
            ftsAbortRef.current?.abort();
            ftsAbortRef.current = null;
        };
    }, [query, fullTextMode, open, activeRootPaths]);

    const flatScripts = React.useMemo(() => {
        const list: {
            folderName: string;
            folderSlug: string;
            fileName: string;
            fileSlug: string;
        }[] = [];
        for (const c of folders) {
            for (const f of c.files) {
                list.push({
                    folderName: c.name,
                    folderSlug: c.slug,
                    fileName: f.name,
                    fileSlug: f.slug,
                });
            }
        }
        return list;
    }, [folders]);

    return (
        <CommandDialog
            open={open}
            onOpenChange={onOpenChange}
            title="Search scripts"
            description={
                fullTextMode
                    ? "Searching inside file contents. Toggle off for name-only search."
                    : "Find a folder or script by name. Toggle on for full-text search."
            }
            className="sm:max-w-xl"
            // Disable cmdk's built-in filter when in FTS mode — the server
            // already filtered the results, and cmdk's filter would hide
            // hits whose text doesn't contain the query (e.g. a hit on a
            // line that doesn't include the search term verbatim). In name
            // mode we keep cmdk's filter for snappy client-side fuzzy match.
            shouldFilter={!fullTextMode}
            // no X close button — editor-conventional quick input. The
            // dialog used to show TWO icons stacked at the top-right (the X
            // from DialogContent + the FileSearch mode toggle inside the
            // input row), which read as a duplicated close affordance.
            // Esc and clicking outside still close it.
            showCloseButton={false}
        >
            <div className="relative">
                <CommandInput
                    placeholder={
                        fullTextMode
                            ? "Search inside file contents…"
                            : "Search folders and scripts…"
                    }
                    onValueChange={setQuery}
                />
                <button
                    onClick={() => setFullTextMode((v) => !v)}
                    aria-pressed={fullTextMode}
                    className={cn(
                        "absolute right-2 top-1/2 -translate-y-1/2 size-7 rounded-md flex items-center justify-center text-xs",
                        fullTextMode
                            ? "bg-emerald-500/15 text-emerald-500"
                            : "bg-muted/60 text-muted-foreground hover:bg-muted"
                    )}
                    title={
                        fullTextMode
                            ? "Full-text search ON — click for name-only"
                            : "Name search — click for full-text search"
                    }
                >
                    <FileSearch className="size-3.5"/>
                </button>
            </div>

            {/* Multi-root ROOT FILTER — renders only when the workspace
                session carries more than one project root. "All roots"
                searches every root; each root chip toggles ITS root out
                of (or back into) the request — the query stays the same.
                Plain buttons (not CommandItems) so they never join the
                keyboard navigation ring of the results list, exactly
                like the Recent chips row. */}
            {open && fullTextMode && roots.length > 1 && (
                <div className="flex flex-wrap items-center gap-1 border-b px-3 py-1.5">
                    <span
                        className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
                        title="Filter which workspace project roots this search covers"
                    >
                        Roots
                    </span>
                    <button
                        type="button"
                        aria-pressed={allRootsActive}
                        onClick={() => setSelectedRootPaths(null)}
                        className={cn(
                            "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] transition-colors",
                            allRootsActive
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                : "bg-muted/70 text-muted-foreground hover:text-foreground"
                        )}
                        title="Search every root in this workspace"
                    >
                        All roots
                    </button>
                    {roots.map((root) => {
                        const active = selectedRootPaths === null || selectedRootPaths.includes(root.path);
                        return (
                            <button
                                key={root.path}
                                type="button"
                                aria-pressed={active}
                                onClick={() => toggleRootChip(root.path)}
                                title={`User-supplied workspace root "${root.name}" — click to ${active ? "exclude it from" : "include it in"} this search`}
                                className={cn(
                                    "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[11px] transition-colors",
                                    active
                                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                        : "bg-muted/40 text-muted-foreground/70 hover:text-foreground"
                                )}
                            >
                                <span className="max-w-40 truncate text-left">{root.name}</span>
                                <span className="shrink-0 font-mono text-[10px] opacity-70">
                                    {rootCounts[root.path] ?? "…"}
                                </span>
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Recent queries — the persisted recent-QUERIES chips (the
                mirror of the "Recently opened" FILES group below): the
                last 8 searches, newest first; click = re-run, X = forget
                one, Clear history = forget them all. Plain buttons (not
                CommandItems) so they never join the keyboard navigation
                ring of the results list. */}
            {open && history.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 border-b px-3 py-1.5">
                    <span
                        className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
                        title="Your last 8 searches, newest first">
                        Recent
                    </span>
                    {history.map((q) => (
                        <span
                            key={q}
                            className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-muted/70 py-0.5 pl-2 pr-1 text-[11px]"
                        >
                            <button
                                type="button"
                                className="max-w-44 truncate text-left hover:text-foreground"
                                onClick={() => {
                                    // Re-run: the query goes back into the input
                                    // (the FTS effect / name filter does the rest)
                                    // and the chip rides back to the top.
                                    setQuery(q);
                                    recordQuery(q);
                                }}
                                title={`Search again: ${q}`}
                                aria-label={`Search again for ${q}`}
                            >
                                {q}
                            </button>
                            <button
                                type="button"
                                className="shrink-0 rounded p-0.5 text-muted-foreground/70 transition-colors hover:bg-foreground/10 hover:text-foreground"
                                onClick={() => setHistory(removeSearchHistoryQuery(q))}
                                title={`Remove ${q} from search history`}
                                aria-label={`Remove ${q} from search history`}
                            >
                                <X className="size-3"/>
                            </button>
                        </span>
                    ))}
                    <button
                        type="button"
                        className="ml-auto shrink-0 text-[10px] text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
                        onClick={() => {
                            // Destructive (though cheaply re-earned) — confirm,
                            // the same lightweight pattern the folder tree's
                            // destructive actions use.
                            if (!window.confirm("Clear the recent search history?")) return;
                            clearSearchHistory();
                            setHistory([]);
                        }}
                        title="Remove every recent query from the history"
                        aria-label="Clear the recent search history"
                    >
                        Clear history
                    </button>
                </div>
            )}

            <CommandList className="max-h-[60vh]">
                <CommandEmpty>
                    {fullTextMode && ftsLoading ? "Searching…" : "No matches."}
                </CommandEmpty>

                {fullTextMode ? (
                    // Full-text search results — rendered as real CommandItems so
                    // cmdk's keyboard navigation (↑/↓/Enter) works. The Command's
                    // shouldFilter is false in FTS mode (set on CommandDialog
                    // above) so cmdk won't hide the server-filtered hits.
                    <div className="p-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1 px-2">
                            Content matches {ftsHits.length > 0 && `(${ftsHits.length})`}
                            {/* MATCH-CAP DISCLOSURE — the search stops at 50 hits;
                                seeing the cap number means MORE may exist
                                ("find-in-files streams results with no disclosed
                                match cap"). */}
                            {ftsHits.length === 50 && (
                                <span className="ml-1 normal-case font-normal opacity-80">
                                    — first 50; refine the query to see more
                                </span>
                            )}
                        </p>
                        {ftsLoading && (
                            <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
                                <Loader2 className="size-3 animate-spin"/>
                                Searching…
                            </div>
                        )}
                        {!ftsLoading && ftsHits.length === 0 && query.trim() && (
                            <div
                                className="px-3 py-2 text-xs text-muted-foreground"
                                role="status"
                                aria-live="polite"
                            >
                                No content matches for &ldquo;{query}&rdquo;.
                            </div>
                        )}
                        {!ftsLoading && !query.trim() && (
                            <div className="px-3 py-2 text-xs text-muted-foreground">
                                Type to search inside file contents…
                            </div>
                        )}
                        {ftsHits.map((hit, i) => (
                            <CommandItem
                                key={`${hit.folderSlug}/${hit.fileSlug}/${hit.line}/${i}`}
                                value={`${hit.file} ${hit.folder} L${hit.line} ${hit.snippet}`}
                                onSelect={() => {
                                    onSelect(hit.folderSlug, hit.fileSlug);
                                    // The query that found this hit earned its chip.
                                    recordQuery(query);
                                    onOpenChange(false);
                                }}
                                className="flex items-start gap-2 cursor-pointer"
                            >
                                <FileSearch className="size-4 text-emerald-500 shrink-0 mt-0.5"/>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium">
                      {hit.file}
                    </span>
                                        <span className="text-[10px] text-muted-foreground shrink-0 font-mono">
                      L{hit.line}
                    </span>
                                    </div>
                                    <pre className="text-[10px] text-muted-foreground truncate font-mono mt-0.5">
                    {hit.snippet.split("\n").filter(Boolean).slice(0, 2).join(" · ")}
                  </pre>
                                    <span className="text-[10px] text-muted-foreground truncate">
                    {/* The MULTI-ROOT tag — the hit's root, so rows stay
                        distinguishable when several roots carry the same
                        folder or file names. */}
                    {hit.root && (
                        <span className="mr-1 rounded bg-emerald-500/10 px-1 py-0.5 font-medium text-emerald-600 dark:text-emerald-400">
                            {hit.root}
                        </span>
                    )}
                    {hit.folder}
                  </span>
                                </div>
                            </CommandItem>
                        ))}
                    </div>
                ) : (
                    <>
                        {/* Recently opened scripts */}
                        <RecentScripts
                            folders={folders}
                            open={open}
                            onSelect={(c, f) => {
                                onSelect(c, f);
                                recordQuery(query);
                                onOpenChange(false);
                            }}
                        />
                        {/* Folders group */}
                        <CommandGroup heading="Folders">
                            {folders.map((c) => (
                                <CommandItem
                                    key={c.slug}
                                    value={`${c.name} folder`}
                                    onSelect={() => {
                                        onSelect(c.slug, c.files[0]?.slug ?? "");
                                        recordQuery(query);
                                        onOpenChange(false);
                                    }}
                                >
                                    <BookOpen className="size-4 text-muted-foreground"/>
                                    <span className="flex-1 truncate">{c.name}</span>
                                    <span className="text-xs text-muted-foreground">
                    {c.files.length} script{c.files.length === 1 ? "" : "s"}
                  </span>
                                </CommandItem>
                            ))}
                        </CommandGroup>

                        <CommandSeparator/>

                        {/* Scripts group */}
                        <CommandGroup heading="Scripts">
                            {flatScripts.map((s) => (
                                <CommandItem
                                    key={`${s.folderSlug}/${s.fileSlug}`}
                                    value={`${s.fileName} ${s.folderName}`}
                                    onSelect={() => {
                                        onSelect(s.folderSlug, s.fileSlug);
                                        recordQuery(query);
                                        onOpenChange(false);
                                    }}
                                >
                                    <FileCode2 className="size-4 text-muted-foreground"/>
                                    <span className="flex-1 truncate">{s.fileName}</span>
                                    <span className="text-xs text-muted-foreground truncate ml-2">
                    {s.folderName}
                  </span>
                                    {onRun && (
                                        <span
                                            className="ml-2 hidden sm:flex items-center gap-1 text-[10px] text-muted-foreground">
                      <CornerDownLeft className="size-3"/> open
                    </span>
                                    )}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </>
                )}

                {onRun && !fullTextMode && currentFolderSlug && currentFileSlug && (
                    <>
                        <CommandSeparator/>
                        <CommandGroup heading="Actions">
                            <CommandItem
                                value="run current script"
                                onSelect={() => {
                                    // Run the ACTUAL currently-selected script, not
                                    // flatScripts[0] (which is just the alphabetically-
                                    // first script in the folder list).
                                    onRun(currentFolderSlug, currentFileSlug);
                                    recordQuery(query);
                                    onOpenChange(false);
                                }}
                            >
                                <Play className="size-4 text-emerald-500"/>
                                <span className="flex-1">Run Current Script</span>
                                <kbd className="text-[10px] text-muted-foreground">
                                    Ctrl+Enter
                                </kbd>
                            </CommandItem>
                        </CommandGroup>
                    </>
                )}
            </CommandList>
        </CommandDialog>
    );
}

/* ------------------------------------------------------------------ */
/*  Recent scripts — last 5 opened scripts, stored in localStorage    */
/* ------------------------------------------------------------------ */
const RECENT_KEY = `${STORAGE_PREFIX}.recent-scripts`;
const MAX_RECENT = 5;

interface RecentEntry {
    folderSlug: string;
    fileSlug: string;
    folderName: string;
    fileName: string;
    openedAt: number;
}

function loadRecent(): RecentEntry[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(RECENT_KEY);
        if (!raw) return [];
        return JSON.parse(raw) as RecentEntry[];
    } catch {
        return [];
    }
}

function saveRecent(entries: RecentEntry[]) {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(
            RECENT_KEY,
            JSON.stringify(entries.slice(0, MAX_RECENT))
        );
    } catch { /* ignore */
    }
}

/** Track a script as recently opened. Call when a script is selected. */
export function trackRecentScript(
    folderSlug: string,
    fileSlug: string,
    folderName: string,
    fileName: string
) {
    const recent = loadRecent().filter(
        (e) => !(e.folderSlug === folderSlug && e.fileSlug === fileSlug)
    );
    recent.unshift({folderSlug, fileSlug, folderName, fileName, openedAt: Date.now()});
    saveRecent(recent);
}

/** Rewrite history entries after a rename/move ("renaming/moving a file
 *  doesn't update recent-files history entries pointing at the old
 *  path"). In-place update — the recency order is kept. */
export function renameRecentScript(
    oldFolderSlug: string,
    oldFileSlug: string,
    newFolderSlug: string,
    newFileSlug: string,
    newFolderName: string,
    newFileName: string
) {
    const recent = loadRecent();
    let changed = false;
    for (const e of recent) {
        if (e.folderSlug === oldFolderSlug && e.fileSlug === oldFileSlug) {
            e.folderSlug = newFolderSlug;
            e.fileSlug = newFileSlug;
            e.folderName = newFolderName;
            e.fileName = newFileName;
            changed = true;
        }
    }
    if (changed) saveRecent(recent);
}

function RecentScripts({
                           folders,
                           onSelect,
                           open,
                       }: {
    folders: SearchFolder[];
    onSelect: (folderSlug: string, fileSlug: string) => void;
    /** Re-load recents every time the dialog opens so the list reflects
     * scripts the user just opened (a load-once mount effect would stay
     * stale for the lifetime of the dialog). */
    open: boolean;
}) {
    const [recent, setRecent] = React.useState<RecentEntry[]>([]);

    React.useEffect(() => {
        setRecent(loadRecent());
    }, [open]);

    if (recent.length === 0) return null;

    // Filter to only show entries that still exist in the current folder tree.
    const valid = recent.filter((r) =>
        folders.some(
            (c) => c.slug === r.folderSlug && c.files.some((f) => f.slug === r.fileSlug)
        )
    );

    if (valid.length === 0) return null;

    return (
        <CommandGroup heading="Recently opened">
            {valid.map((r, i) => (
                <CommandItem
                    key={`${r.folderSlug}/${r.fileSlug}/${i}`}
                    value={`${r.fileName} ${r.folderName} recent`}
                    onSelect={() => onSelect(r.folderSlug, r.fileSlug)}
                >
                    <Clock className="size-4 text-muted-foreground"/>
                    <span className="flex-1 truncate">{r.fileName}</span>
                    <span className="text-xs text-muted-foreground truncate ml-2">
            {r.folderName}
          </span>
                </CommandItem>
            ))}
        </CommandGroup>
    );
}
