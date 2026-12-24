"use client";

import * as React from "react";
import {
    ArrowUp,
    ChevronRight,
    FolderOpen,
    Loader2,
    RefreshCw,
    Search,
    TriangleAlert,
} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Skeleton} from "@/components/ui/skeleton";
import {cn} from "@/lib/utils";

/* ------------------------------------------------------------------ */
/*  VenvLocateDialog — Settings → Python → "Locate venv…"              */

/* ------------------------------------------------------------------ */

/** One entry of the /api/folder-list `dirs` array (only the fields this
 *  dialog reads — the route returns more). */
interface LocateDirInfo {
    name: string;
    path: string;
}

/** One breadcrumb of the /api/folder-list `crumbs` array. */
interface LocateCrumb {
    name: string;
    path: string;
}

/** The subset of the /api/folder-list response this dialog consumes. */
interface LocateListResponse {
    path: string;
    parent: string | null;
    crumbs: LocateCrumb[];
    dirs: LocateDirInfo[];
}

/** localStorage key for the hidden-folders preference (default ON). */
const SHOW_HIDDEN_KEY = "praxam.venv-locate-show-hidden";

/** The validated environment returned by POST /api/envs/locate — the
 *  same shape as /api/envs entries. */
export interface LocatedVenv {
    path: string;
    label: string;
    source: string;
    version?: string;
    hasScientificStack: boolean;
}

interface VenvLocateDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Receives the validated env — the caller pins it as the
     *  pythonInterpreter and refreshes the discovered list. */
    onLocated: (env: LocatedVenv) => void;
}

/** Client-side absolute-path detector for the manual path field. */
function looksAbsolute(p: string): boolean {
    return (
        p.startsWith("/") ||
        p.startsWith("\\\\") ||
        /^[a-zA-Z]:[\\/]/.test(p)
    );
}

/**
 * A server-folder browser dedicated to LOCATING A VENV anywhere on the
 * machine (the discovered list only covers the well-known spots —
 * Ubuntu keeps venvs in arbitrary places). The chosen folder is
 * validated server-side (POST /api/envs/locate resolves
 * bin/python / Scripts/python.exe inside it and probes the binary);
 * only a real Python environment is accepted.
 */
export function VenvLocateDialog({open, onOpenChange, onLocated}: VenvLocateDialogProps) {
    const [listing, setListing] = React.useState<LocateListResponse | null>(null);
    const [loading, setLoading] = React.useState(false);
    const [validating, setValidating] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const [manualPath, setManualPath] = React.useState("");
    // "Show hidden folders" — dot-directories (.venv, .virtualenvs…)
    // are THE common venv locations on Ubuntu, so the toggle defaults
    // ON and the choice is persisted.
    const [showHidden, setShowHidden] = React.useState<boolean>(() => {
        try {
            return window.localStorage.getItem(SHOW_HIDDEN_KEY) !== "false";
        } catch {
            return true; // SSR / blocked storage — the default stands.
        }
    });
    // Generation counter — drops listing responses that arrive after a
    // newer navigation started (fast clicks / quick re-opens).
    const genRef = React.useRef(0);
    // The folder the listing currently shows — lets the
    // hidden-folders toggle re-list IN PLACE instead of jumping back
    // to the projects root mid-navigation.
    const currentPathRef = React.useRef("");

    // Persist the hidden-folders preference whenever it flips.
    React.useEffect(() => {
        try {
            window.localStorage.setItem(SHOW_HIDDEN_KEY, String(showHidden));
        } catch { /* quota / blocked storage — the default stands. */
        }
    }, [showHidden]);

    /** Fetch the subdirectory listing for a folder (omitted = start at
     *  the projects root, the natural browsing start). */
    const loadListing = React.useCallback((target?: string) => {
        const gen = ++genRef.current;
        setLoading(true);
        setError(null);
        // showHidden=1 — the server hides dot-directories from the
        // project picker by default; the locate browser needs them.
        const params = new URLSearchParams();
        if (target) params.set("path", target);
        if (showHidden) params.set("showHidden", "1");
        const qs = params.toString();
        const url = qs ? `/api/folder-list?${qs}` : "/api/folder-list";
        fetch(url, {cache: "no-store"})
            .then(async (res) => {
                const data = await res.json().catch(() => ({}));
                if (gen !== genRef.current) return;
                // A 404/500 body is {error} — NOT a listing. The old
                // code set it as the listing (a paste of a bad path
                // rendered the 404 as an empty folder browser with no
                // error row). Route failures into the error state.
                if (!res.ok) {
                    setError((data as {error?: string}).error ?? `HTTP ${res.status}`);
                    return;
                }
                return data as LocateListResponse;
            })
            .then((data) => {
                if (gen !== genRef.current || !data) return;
                setListing(data);
                setManualPath(data.path ?? "");
                currentPathRef.current = data.path ?? "";
            })
            .catch((err: Error) => {
                if (gen !== genRef.current) return;
                setError(err.message);
            })
            .finally(() => {
                if (gen === genRef.current) setLoading(false);
            });
    }, [showHidden]);

    // Load the start listing whenever the dialog opens, and re-list
    // the CURRENT folder when the hidden-folders preference flips
    // (the listing depends on the showHidden parameter).
    React.useEffect(() => {
        if (open) {
            loadListing(currentPathRef.current || undefined);
        }
    }, [open, loadListing]);

    // Each fresh open starts at the projects root again — the browse
    // position is not carried across opens.
    React.useEffect(() => {
        if (!open) currentPathRef.current = "";
    }, [open]);

    /** Validate the chosen folder (or a typed path) and hand the env
     *  back to the caller on success. */
    const confirmLocation = async (target: string) => {
        setValidating(true);
        setError(null);
        try {
            const res = await fetch("/api/envs/locate", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({path: target}),
            });
            const json = (await res.json()) as { env?: LocatedVenv; error?: string };
            if (!res.ok || !json.env) {
                setError(json.error ?? `HTTP ${res.status}`);
                return;
            }
            onLocated(json.env);
            onOpenChange(false);
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setValidating(false);
        }
    };

    const currentPath = listing?.path ?? "";

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="gap-3 p-4 sm:max-w-lg max-w-[calc(100vw-2rem)]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <FolderOpen className="size-4 text-emerald-500"/>
                        Locate a virtualenv
                    </DialogTitle>
                    <DialogDescription>
                        Browse to the venv folder (the one containing{" "}
                        <code className="font-mono text-[11px]">bin/python</code> or{" "}
                        <code className="font-mono text-[11px]">Scripts/python.exe</code>) —
                        it is validated before it becomes the interpreter.
                    </DialogDescription>
                </DialogHeader>

                {/* Manual path entry — paste a known venv location. */}
                <div className="flex items-center gap-1.5">
                    <Input
                        value={manualPath}
                        onChange={(e) => setManualPath(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && manualPath.trim()) {
                                e.preventDefault();
                                if (looksAbsolute(manualPath.trim())) {
                                    void confirmLocation(manualPath.trim());
                                } else {
                                    loadListing(manualPath.trim());
                                }
                            }
                        }}
                        placeholder="/home/you/my-project/.venv"
                        className="h-8 font-mono text-xs"
                        aria-label="Venv folder path"
                    />
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1 text-xs shrink-0"
                        onClick={() => {
                            if (manualPath.trim()) {
                                loadListing(manualPath.trim());
                            }
                        }}
                        title="List this folder"
                    >
                        <Search className="size-3.5"/> Browse
                    </Button>
                </div>

                {/* Breadcrumbs — server-supplied, so separators never break. */}
                {listing && (
                    <div className="flex flex-wrap items-center gap-0.5 text-xs text-muted-foreground min-h-6">
                        {(listing.crumbs ?? []).map((crumb, i) => (
                            <React.Fragment key={crumb.path}>
                                {i > 0 && <ChevronRight className="size-3 opacity-50"/>}
                                <button
                                    type="button"
                                    className="rounded px-1 hover:bg-muted hover:text-foreground truncate max-w-40"
                                    onClick={() => loadListing(crumb.path)}
                                    title={crumb.path}
                                >
                                    {crumb.name || "/"}
                                </button>
                            </React.Fragment>
                        ))}
                    </div>
                )}

                {/* Directory list — single click enters, always scrollable. */}
                <div
                    className="rounded-md border min-h-40 max-h-56 overflow-y-auto overflow-x-hidden"
                    role="listbox"
                    aria-label="Folders"
                >
                    {loading && (
                        <div aria-busy="true" aria-label="Reading folders…">
                            {/* Pending listing: each row mirrors a folder row — icon square + name bar. */}
                            {Array.from({length: 6}).map((_, i) => (
                                <div key={i} className="flex items-center gap-2 px-3 py-1.5">
                                    <Skeleton className="size-4 shrink-0 rounded-md"/>
                                    <Skeleton className="h-4 flex-1 rounded-md"/>
                                </div>
                            ))}
                        </div>
                    )}
                    {!loading && listing && (
                        <>
                            {listing.parent !== null && (
                                <button
                                    type="button"
                                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted/60"
                                    onClick={() => loadListing(listing.parent ?? undefined)}
                                    title={listing.parent}
                                >
                                    <ArrowUp className="size-3.5 shrink-0 text-muted-foreground"/>
                                    <span className="truncate">.. (up one level)</span>
                                </button>
                            )}
                            {(listing.dirs ?? []).map((dir) => (
                                <button
                                    key={dir.path}
                                    type="button"
                                    role="option"
                                    aria-selected={false}
                                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted/60"
                                    onClick={() => loadListing(dir.path)}
                                    title={dir.path}
                                >
                                    <FolderOpen className="size-3.5 shrink-0 text-emerald-500"/>
                                    <span className="truncate">{dir.name}</span>
                                </button>
                            ))}
                            {(listing.dirs ?? []).length === 0 && (
                                <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                                    No subfolders here.
                                </p>
                            )}
                        </>
                    )}
                </div>

                {/* Validation error — inline, with the hint kept visible. */}
                {error && (
                    <div
                        className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-400"
                        role="alert"
                    >
                        <TriangleAlert className="size-3.5 shrink-0 mt-0.5"/>
                        <span>{error}</span>
                    </div>
                )}

                <DialogFooter className="gap-2 sm:gap-0">
                    {/* Hidden-folder toggle — .venv/.virtualenvs live in
                        dot-directories, so browsing without them is the
                        Ubuntu pain this dialog exists to fix. */}
                    <label
                        className="flex cursor-pointer select-none items-center gap-1.5 text-xs text-muted-foreground"
                        title="Dot-directories like .venv and .virtualenvs — the usual venv locations on Linux"
                    >
                        <input
                            type="checkbox"
                            className="size-3.5 accent-emerald-500"
                            checked={showHidden}
                            onChange={(e) => setShowHidden(e.target.checked)}
                        />
                        Show hidden folders
                    </label>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => loadListing(currentPath || undefined)}
                        disabled={loading}
                        title="Refresh the current folder"
                    >
                        <RefreshCw className={cn("size-3.5", loading && "animate-spin")}/> Refresh
                    </Button>
                    <div className="flex-1"/>
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => onOpenChange(false)}
                    >
                        Cancel
                    </Button>
                    <Button
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        onClick={() => void confirmLocation(currentPath || manualPath.trim())}
                        disabled={!currentPath && !manualPath.trim()}
                        title="Validate this folder as a virtualenv and use it"
                    >
                        {validating ? (
                            <>
                                <Loader2 className="size-3.5 animate-spin"/> Validating…
                            </>
                        ) : (
                            <>
                                <FolderOpen className="size-3.5"/> Use this folder
                            </>
                        )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
