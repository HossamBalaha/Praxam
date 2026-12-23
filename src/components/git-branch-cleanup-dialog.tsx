"use client";

import * as React from "react";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {ScrollArea} from "@/components/ui/scroll-area";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {CircleAlert, GitBranch, Loader2, ShieldCheck, Trash2} from "lucide-react";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";

/**
 * The merged-branch cleanup wizard — the branch picker's "Clean up
 * merged branches" action.
 *
 *   ▸ LIST — `git branch --merged <base>` through /api/git-command's
 *     mergedBranches action (base = main/master/trunk when one exists,
 *     else the current branch), each row with its last-commit date;
 *   ▸ CHECK — every branch EXCEPT the current one and the protected
 *     trunks (main/master/trunk) starts pre-checked; the protected rows
 *     render disabled with a shield hint so the wizard can never offer
 *     to delete the line of development itself;
 *   ▸ DELETE — one `git branch -d <name>` per checked row through
 *     /api/git-branch's delete action (the SAFE -d, never -D: git
 *     itself refuses a branch with unmerged commits, and that refusal
 *     is streamed per-branch as "skipped — not merged" instead of
 *     failing the whole run); the confirm step asks before anything is
 *     deleted;
 *   ▸ REFRESH — after the run the branch list (the picker's) reloads
 *     and praxam:git-refresh is broadcast so every git surface follows.
 */

/** One merged-branch row (the mergedBranches action's shape). */
interface MergedBranch {
    name: string;
    /** Unix seconds of the branch tip's commit (0 = unknown). */
    lastCommit: number;
}

/** The trunk names the wizard never offers to delete. */
const PROTECTED_TRUNKS: ReadonlySet<string> = new Set(["main", "master", "trunk"]);

/** Compact relative-date label (the stash dialog's buckets). */
function cleanupRelTime(unixSec: number): string {
    if (!unixSec) return "unknown date";
    const diff = Date.now() / 1000 - unixSec;
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
    if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} d ago`;
    if (diff < 86400 * 365) return `${Math.floor(diff / (86400 * 30))} mo ago`;
    return `${Math.floor(diff / (86400 * 365))} y ago`;
}

export function GitBranchCleanupDialog({
                                           open,
                                           onOpenChange,
                                           branches,
                                           current,
                                           onBranchesChanged,
                                       }: {
    open: boolean;
    onOpenChange: (v: boolean) => void;
    /** The picker's branch-name list — decides the merge base. */
    branches: string[];
    /** The checked-out branch (never deletable). */
    current: string | null;
    /** Fired after the deletion run so the picker reloads its list. */
    onBranchesChanged?: () => void;
}) {
    const {toast} = useToast();

    /* ── list state ────────────────────────────────────────── */
    /** The merge base the wizard merged into (main/master/trunk, else current). */
    const [baseRef, setBaseRef] = React.useState("");
    const [entries, setEntries] = React.useState<MergedBranch[] | null>(null);
    const [listError, setListError] = React.useState<string | null>(null);
    /** Checked branch names (the pre-checked minus protected set). */
    const [checked, setChecked] = React.useState<Set<string>>(new Set());

    /* ── run state ──────────────────────────────────────────── */
    /** The in-flight branch name while its delete runs. */
    const [deleting, setDeleting] = React.useState<string | null>(null);
    /** Per-branch results streamed as they land. */
    const [results, setResults] = React.useState<Array<{ name: string; status: "deleted" | "skipped" | "failed"; message?: string }>>([]);
    /** The "Delete N branches" confirmation. */
    const [confirmOpen, setConfirmOpen] = React.useState(false);

    /** A branch the wizard refuses to select: the current one + the trunks.
     *  (A useCallback — the list loader below lists it as a dependency,
     *  so the loadMerged identity stays stable across renders.) */
    const isProtected = React.useCallback((name: string): boolean =>
        name === current || PROTECTED_TRUNKS.has(name), [current]);

    /* ── list loader — mergedBranches through /api/git-command ── */
    const loadMerged = React.useCallback(async (base: string) => {
        setListError(null);
        setEntries(null);
        setResults([]);
        try {
            const res = await fetch("/api/git-command", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "mergedBranches", ref: base}),
            });
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                error?: string;
                branches?: MergedBranch[];
            };
            if (!res.ok || data.ok !== true || !Array.isArray(data.branches)) {
                setListError(data.error ?? "Could not list the merged branches.");
                setEntries([]);
                return;
            }
            setEntries(data.branches);
            // Pre-check everything except the current branch + the trunks.
            setChecked(new Set(data.branches.map((b) => b.name).filter((n) => !isProtected(n))));
        } catch (err) {
            setListError((err as Error).message || "Could not list the merged branches.");
            setEntries([]);
        }
    }, [isProtected]);

    // Load on open — the base is main/master/trunk when one exists, else
    // the current branch (a branch merged into its own tip is every
    // ancestor, which is still the useful "cleanup" set for a lone branch).
    React.useEffect(() => {
        if (!open) return;
        const base =
            branches.find((n) => PROTECTED_TRUNKS.has(n)) ?? current ?? branches[0] ?? "";
        setBaseRef(base);
        if (base) void loadMerged(base);
        else {
            setEntries([]);
            setListError("No branches to compare against yet.");
        }
    }, [open, branches, current, loadMerged]);

    const toggle = (name: string) => {
        setChecked((prev) => {
            const next = new Set(prev);
            if (next.has(name)) next.delete(name);
            else next.add(name);
            return next;
        });
    };

    const checkedCount = checked.size;

    /* ── the deletion run — one `git branch -d` per checked branch,
     *  streamed per-branch (each POST answers on its own; git's own
     *  "not fully merged" refusal becomes a skipped row, anything else
     *  a failed one — the run never aborts midway). */
    const runDeletes = async () => {
        const targets = [...checked];
        if (targets.length === 0) return;
        setResults([]);
        for (const name of targets) {
            setDeleting(name);
            try {
                const res = await fetch("/api/git-branch", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({action: "delete", name}),
                });
                const data = (await res.json().catch(() => ({}))) as {
                    ok?: boolean;
                    error?: string;
                    message?: string;
                };
                if (data.ok === true) {
                    setResults((r) => [...r, {name, status: "deleted"}]);
                } else {
                    const message = data.error ?? `HTTP ${res.status}`;
                    const notMerged = /not fully merged/i.test(message);
                    setResults((r) => [...r, {
                        name,
                        status: "skipped",
                        message: notMerged ? "not merged everywhere — kept" : message,
                    }]);
                }
            } catch (err) {
                setResults((r) => [...r, {name, status: "failed", message: (err as Error).message}]);
            } finally {
                setDeleting(null);
            }
        }
        setDeleting(null);
        toast({
            title: "Branch cleanup finished",
            description: `git branch -d ran over the ${targets.length} selected branch${targets.length === 1 ? "" : "es"} — per-branch results are in the dialog.`,
            variant: "success",
        });
        // The picker's list + every other git surface reload.
        onBranchesChanged?.();
        window.dispatchEvent(new Event("praxam:git-refresh"));
        // Re-list so the wizard itself reflects the deletions.
        if (baseRef) void loadMerged(baseRef);
    };

    return (
        <>
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent className="sm:max-w-lg max-h-[80vh] flex flex-col">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <GitBranch className="size-5"/>
                            Clean up merged branches
                        </DialogTitle>
                        <DialogDescription>
                            Branches merged into <code className="font-mono text-[11px]">{baseRef || "…"}</code>{" "}
                            (git branch --merged). Safe deletes only — git branch -d refuses branches with
                            unmerged commits, and those show as skipped instead of failing the run.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="flex flex-col gap-2 min-h-0 flex-1">
                        {listError && (
                            <p className="flex items-start gap-1.5 rounded-md bg-red-500/10 p-2 text-xs text-red-600 dark:text-red-400">
                                <CircleAlert className="size-3.5 shrink-0 mt-0.5"/>
                                {listError}
                            </p>
                        )}

                        <ScrollArea className="min-h-0 flex-1 rounded-md border">
                            {entries === null ? (
                                <div className="flex items-center gap-2 p-3 text-xs text-muted-foreground" aria-busy="true">
                                    <Loader2 className="size-3.5 animate-spin"/>
                                    Reading the merged branches…
                                </div>
                            ) : entries.length === 0 ? (
                                <p className="p-3 text-xs text-muted-foreground">
                                    No branches are merged into {baseRef || "the base"} — nothing to clean up.
                                </p>
                            ) : (
                                entries.map((b) => {
                                    const protectedRow = isProtected(b.name);
                                    const row = results.find((r) => r.name === b.name);
                                    return (
                                        <label
                                            key={b.name}
                                            className={cn(
                                                "flex items-center gap-2 px-2 py-1.5 border-b last:border-b-0 text-xs",
                                                protectedRow ? "opacity-60" : "cursor-pointer hover:bg-accent/50",
                                                row?.status === "deleted" && "line-through opacity-50",
                                                row?.status === "failed" && "bg-red-500/5"
                                            )}
                                        >
                                            <Checkbox
                                                checked={checked.has(b.name)}
                                                onCheckedChange={() => {
                                                    if (!protectedRow) toggle(b.name);
                                                }}
                                                disabled={protectedRow || deleting != null}
                                                aria-label={`Select ${b.name} for deletion`}
                                            />
                                            <span className="font-mono truncate flex-1 min-w-0" title={b.name}>
                        {b.name}
                                                {protectedRow && (
                                                    <ShieldCheck
                                                        className="ml-1 inline size-3 text-muted-foreground"
                                                        aria-label="Protected branch"
                                                    />
                                                )}
                                                {b.name === current && <span className="text-[10px] font-sans text-muted-foreground"> — current</span>}
                      </span>
                                            <span
                                                className="text-[10px] text-muted-foreground shrink-0"
                                                title={b.lastCommit ? new Date(b.lastCommit * 1000).toLocaleString() : "last commit date unknown"}
                                            >
                        {cleanupRelTime(b.lastCommit)}
                      </span>
                                            {row && (
                                                <span
                                                    className={cn(
                                                        "text-[9px] px-1 rounded shrink-0",
                                                        row.status === "deleted" && "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
                                                        row.status === "skipped" && "bg-amber-500/15 text-amber-600 dark:text-amber-400",
                                                        row.status === "failed" && "bg-red-500/15 text-red-600 dark:text-red-400"
                                                    )}
                                                    title={row.message}
                                                >
                          {row.status === "deleted" ? "deleted" : row.status === "skipped" ? "skipped" : "failed"}
                        </span>
                                            )}
                                            {deleting === b.name && <Loader2 className="size-3 animate-spin shrink-0"/>}
                                        </label>
                                    );
                                })
                            )}
                        </ScrollArea>

                        {/* The per-branch result stream — appended live as each
                 * delete answers, so a long run never looks frozen. */}
                        {results.length > 0 && (
                            <div className="shrink-0 rounded-md border bg-muted/20 p-2 max-h-24 overflow-y-auto">
                                {results.map((r) => (
                                    <p
                                        key={r.name}
                                        className={cn(
                                            "text-[11px] font-mono truncate",
                                            r.status === "deleted" && "text-muted-foreground",
                                            r.status === "skipped" && "text-amber-600 dark:text-amber-400",
                                            r.status === "failed" && "text-red-600 dark:text-red-400"
                                        )}
                                        title={r.message}
                                    >
                                        {r.name}: {r.status}{r.message ? ` — ${r.message}` : ""}
                                    </p>
                                ))}
                            </div>
                        )}

                        <DialogFooter className="sm:justify-between">
                            <span className="text-[10px] text-muted-foreground">
                                {entries == null
                                    ? "Reading…"
                                    : `${entries.length} merged branch${entries.length === 1 ? "" : "es"} · ${checkedCount} selected`}
                            </span>
                            <Button
                                size="sm"
                                variant="destructive"
                                className="h-7 gap-1 text-xs"
                                disabled={checkedCount === 0 || deleting != null}
                                onClick={() => setConfirmOpen(true)}
                                title="git branch -d per selected branch — asks first, and git refuses any branch with unmerged commits"
                            >
                                {deleting != null ? <Loader2 className="size-3 animate-spin"/> : <Trash2 className="size-3"/>}
                                Delete {checkedCount} branch{checkedCount === 1 ? "" : "es"}
                            </Button>
                        </DialogFooter>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Delete confirmation — destructive, so it asks (the diff
         * panel's discard / the picker's single-delete pattern). */}
            <AlertDialog
                open={confirmOpen}
                onOpenChange={(v) => {
                    if (!v) setConfirmOpen(false);
                }}
            >
                <AlertDialogContent className="max-w-sm">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2">
                            <Trash2 className="size-4 text-red-500"/>
                            Delete {checkedCount} branch{checkedCount === 1 ? "" : "es"}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Each selected branch is deleted with <code className="font-mono text-[11px]">git branch -d</code>{" "}
                            — the safe delete. Branches git considers not-fully-merged are skipped (never force-deleted),
                            and the current branch / {baseRef ? <code className="font-mono text-[11px]">{baseRef}</code> : "the trunk"}{" "}
                            were never selectable in the first place.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive text-white hover:bg-destructive/90"
                            onClick={() => {
                                setConfirmOpen(false);
                                void runDeletes();
                            }}
                        >
                            Delete branches
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
