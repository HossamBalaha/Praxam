"use client";

import * as React from "react";
import {
    Archive,
    GitCommitHorizontal,
    GitMerge,
    Loader2,
    Network,
    RefreshCw,
} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Skeleton} from "@/components/ui/skeleton";
import {cn} from "@/lib/utils";

/**
 * GitGraphView — the VISUAL DAG of the repository: branches, merges
 * and stashes drawn as a lane graph instead of a textual log, making
 * history navigable. Opened from the Git menu (Git ▸ Graph View…).
 *
 * Data: /api/git-log's list mode (sha, parents, refs — the header
 * comment there says "the Git Graph view computes branch lanes from
 * these client-side") plus /api/git-command's stashList for the stash
 * strip. Everything renders client-side:
 *   • LANE LAYOUT — the classic lane algorithm: the first parent
 *     continues the child's lane, extra parents (merge forks) claim a
 *     free lane, roots release theirs. Deterministic, no animation
 *     dependencies.
 *   • The DAG — one row per commit (newest first), one SVG column of
 *     curved lane edges, nodes colored per lane, merge commits marked
 *     with the merge glyph + a second ring, refs (HEAD -> main,
 *     branches, tags) parsed from the decoration string into badges.
 *   • Clicking a node loads the commit's detail (/api/git-log?sha=):
 *     full message, changed files and the patch — rendered with
 *     +/- line coloring (the diff lives right in the graph, the same
 *     story the diff panel tells).
 *   • The stash strip — the stack under the graph with a one-click
 *     hop into the stash dialog.
 *   • praxam:git-refresh reloads everything (commits mutate elsewhere).
 */

/** One commit row as /api/git-log's list mode returns it. */
interface CommitSummary {
    sha: string;
    shortSha: string;
    author: string;
    authorEmail: string;
    timestamp: number;
    subject: string;
    parents: string[];
    refs: string;
}

/** One structured stash row (the stashList action). */
interface StashEntry {
    ref: string;
    index: number;
    message: string;
    timestamp: number;
    shortSha: string;
}

/** One commit's detail (the ?sha= mode). */
interface CommitDetail {
    sha: string;
    shortSha: string;
    author: string;
    committer: string;
    timestamp: number;
    message: string;
    parents: string[];
    files: Array<{path: string; status: string}>;
    patch: string;
}

/** A commit plus its computed lane + edge targets. */
interface LaidOutCommit extends CommitSummary {
    lane: number;
    /** Lane indexes the parent edges point at (rendered later, when
     *  the parent's own lane is known). */
    mergeParentCount: number;
}

/** The lane layout — first parent continues the lane, extra parents
 *  fork into free lanes, roots release theirs. Returns the laid-out
 *  list (same order) plus maxLane for sizing. */
export function layoutLanes(commits: CommitSummary[]): {laid: LaidOutCommit[]; maxLane: number} {
    // Track which sha each lane currently expects.
    const lanes: Array<string | null> = [];
    const laid: LaidOutCommit[] = [];
    const laneOf = new Map<string, number>();
    for (const c of commits) {
        // Find the lane expecting this commit.
        let lane = lanes.indexOf(c.sha);
        if (lane === -1) {
            // Claim a free lane (or append one).
            lane = lanes.indexOf(null);
            if (lane === -1) {
                lane = lanes.length;
                lanes.push(null);
            }
        }
        laneOf.set(c.sha, lane);
        laid.push({...c, lane, mergeParentCount: c.parents.length});
        // The first parent continues this lane.
        lanes[lane] = c.parents[0] ?? null;
        // Merge forks: each extra parent claims a free lane.
        for (let p = 1; p < c.parents.length; p++) {
            let fork = lanes.indexOf(null);
            if (fork === -1) {
                fork = lanes.length;
                lanes.push(null);
            }
            // Only fork if the parent isn't already expected somewhere.
            if (!lanes.includes(c.parents[p]!)) lanes[fork] = c.parents[p]!;
        }
    }
    return {laid, maxLane: Math.max(0, lanes.length - 1)};
}

/** The lane color palette (Tailwind-friendly hex — 10 lanes cycle). */
const LANE_COLORS: readonly string[] = [
    "#10b981", "#0ea5e9", "#f43f5e", "#f59e0b", "#8b5cf6",
    "#14b8a6", "#ec4899", "#84cc16", "#f97316", "#6366f1",
];

function laneColor(lane: number): string {
    return LANE_COLORS[lane % LANE_COLORS.length]!;
}

/** Compact relative date. */
function relTime(unixSec: number): string {
    const diff = Date.now() / 1000 - unixSec;
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
    if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} d ago`;
    if (diff < 86400 * 365) return `${Math.floor(diff / (86400 * 30))} mo ago`;
    return `${Math.floor(diff / (86400 * 365))} y ago`;
}

/** Parse a refs decoration ("HEAD -> main, origin/main, tag: v1") into
 *  badge labels — HEAD first, then branches, then tags. */
function parseRefs(refs: string): Array<{label: string; kind: "head" | "branch" | "tag"}> {
    if (!refs.trim()) return [];
    const out: Array<{label: string; kind: "head" | "branch" | "tag"}> = [];
    for (const raw of refs.split(",").map((r) => r.trim()).filter(Boolean)) {
        if (raw === "HEAD") {
            out.push({label: "HEAD", kind: "head"});
            continue;
        }
        const headArrow = raw.match(/^HEAD\s*->\s*(\S+)/);
        if (headArrow) {
            out.push({label: `HEAD → ${headArrow[1]}`, kind: "head"});
            continue;
        }
        const tag = raw.match(/^tag:\s*(\S+)/);
        if (tag) {
            out.push({label: tag[1]!, kind: "tag"});
            continue;
        }
        // Strip remotes for brevity (origin/main → main).
        out.push({label: raw.replace(/^[^/]+\//, ""), kind: "branch"});
    }
    return out.slice(0, 3);
}

const ROW_H = 40;
const LANE_W = 22;
const NODE_X = 18;
const GRAPH_X = 0;

export function GitGraphView({
    open,
    onOpenChange,
    onOpenStashDialog,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Open the stash stack dialog (the existing surface). */
    onOpenStashDialog?: () => void;
}) {
    const [commits, setCommits] = React.useState<CommitSummary[] | null>(null);
    const [notRepo, setNotRepo] = React.useState<string | null>(null);
    const [loading, setLoading] = React.useState(false);
    const [stashes, setStashes] = React.useState<StashEntry[]>([]);
    // The selected commit + its detail.
    const [selectedSha, setSelectedSha] = React.useState<string | null>(null);
    const [detail, setDetail] = React.useState<CommitDetail | null>(null);
    const [detailLoading, setDetailLoading] = React.useState(false);
    const [detailError, setDetailError] = React.useState<string | null>(null);

    // Overlapping loads (a Refresh click racing a praxam:git-refresh
    // event) used to have no abort/ordering guard, so a stale response
    // could resolve LAST and overwrite the newer list. The in-flight
    // controller is aborted on re-entry; AbortError is swallowed (the
    // replacement run owns the UI) and the finally never un-busies it.
    const loadAbortRef = React.useRef<AbortController | null>(null);
    const loadAll = React.useCallback(async () => {
        loadAbortRef.current?.abort();
        const controller = new AbortController();
        loadAbortRef.current = controller;
        setLoading(true);
        setNotRepo(null);
        try {
            const [logRes, stashRes] = await Promise.all([
                fetch("/api/git-log", {signal: controller.signal}),
                fetch("/api/git-command", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({action: "stashList"}),
                    signal: controller.signal,
                }).catch(() => null),
            ]);
            const logJson = (await logRes.json().catch(() => ({}))) as {
                ok?: boolean;
                isRepo?: boolean;
                commits?: CommitSummary[];
                hint?: string;
            };
            // Superseded mid-flight (response already arrived when the
            // newer load aborted us): let the newer run own the state.
            if (controller.signal.aborted) return;
            if (logJson.ok && Array.isArray(logJson.commits)) {
                setCommits(logJson.commits);
            } else {
                setCommits([]);
                setNotRepo(logJson.hint ?? "Could not read the repository history.");
            }
            if (stashRes && stashRes.ok) {
                const stashJson = (await stashRes.json().catch(() => ({}))) as {
                    ok?: boolean;
                    entries?: StashEntry[];
                };
                setStashes(stashJson.ok && Array.isArray(stashJson.entries) ? stashJson.entries : []);
            } else {
                setStashes([]);
            }
        } catch (err) {
            // Superseded by a newer load — its own run owns the UI.
            if ((err as Error).name === "AbortError") return;
            setCommits([]);
            setNotRepo((err as Error).message || "Could not read the repository history.");
        } finally {
            // An aborted load must not un-busy its own replacement.
            if (!controller.signal.aborted) setLoading(false);
        }
    }, []);

    React.useEffect(() => {
        if (open) void loadAll();
    }, [open, loadAll]);

    // Reload when other git surfaces mutate (commit, branch, stash…).
    React.useEffect(() => {
        if (!open) return;
        const onRefresh = () => void loadAll();
        window.addEventListener("praxam:git-refresh", onRefresh);
        return () => window.removeEventListener("praxam:git-refresh", onRefresh);
    }, [open, loadAll]);

    // Commit detail loader (fires on node click).
    React.useEffect(() => {
        if (!selectedSha) {
            setDetail(null);
            setDetailError(null);
            return;
        }
        let cancelled = false;
        setDetailLoading(true);
        setDetailError(null);
        (async () => {
            try {
                const res = await fetch(`/api/git-log?sha=${encodeURIComponent(selectedSha)}`);
                const json = (await res.json().catch(() => ({}))) as {
                    ok?: boolean;
                    detail?: CommitDetail;
                    error?: string;
                };
                if (cancelled) return;
                if (!res.ok || !json.ok || !json.detail) {
                    setDetail(null);
                    setDetailError(json.error ?? "Commit not found.");
                } else {
                    setDetail(json.detail);
                }
            } catch (err) {
                if (!cancelled) setDetailError((err as Error).message);
            } finally {
                if (!cancelled) setDetailLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [selectedSha]);

    const {laid, maxLane} = React.useMemo(
        () => (commits ? layoutLanes(commits) : {laid: [], maxLane: 0}),
        [commits]
    );
    // The lane each commit's PARENT edges land on (from the laid-out map).
    const laneOfSha = React.useMemo(() => {
        const map = new Map<string, number>();
        for (const c of laid) map.set(c.sha, c.lane);
        return map;
    }, [laid]);

    const graphWidth = NODE_X + (maxLane + 1) * LANE_W + 10;
    const graphHeight = Math.max(ROW_H, laid.length * ROW_H);

    // Auto-select the newest commit on first load (detail panel content).
    React.useEffect(() => {
        if (open && laid.length > 0 && !selectedSha) setSelectedSha(laid[0]!.sha);
    }, [open, laid, selectedSha]);

    const selected = laid.find((c) => c.sha === selectedSha) ?? null;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[88vh] w-[min(72rem,96vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(72rem,96vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <Network className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Git graph
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        The repository as a directed acyclic graph — branch lanes, merge forks and the stash
                        stack. Click a commit to read its message, files and patch; merges are marked, refs
                        are badged. History navigable, not textual.
                    </DialogDescription>
                </DialogHeader>

                {/* The toolbar: refresh + counts. */}
                <div className="flex items-center gap-3 border-b border-border/60 px-5 py-2.5 text-[11.5px] text-muted-foreground">
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1.5"
                        onClick={() => void loadAll()}
                        disabled={loading}
                        aria-label="Refresh the graph"
                        title="Refresh the graph"
                    >
                        <RefreshCw className={cn("size-3.5", loading && "animate-spin")}/>
                        Refresh
                    </Button>
                    {laid.length > 0 && (
                        <>
                            <span>{laid.length} commits</span>
                            <span>{laid.filter((c) => c.parents.length > 1).length} merges</span>
                            <span>{maxLane + 1} lane{maxLane === 0 ? "" : "s"}</span>
                            <span>{stashes.length} stash{stashes.length === 1 ? "" : "es"}</span>
                        </>
                    )}
                    {loading && (
                        <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                            <Loader2 className="size-3.5 animate-spin" aria-hidden="true"/>
                            Reading history…
                        </span>
                    )}
                </div>

                {/* The main split: the DAG on the left, the commit detail
                    (the diff story) on the right. */}
                <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                    {/* ── The DAG column. ── */}
                    <div className="relative min-h-64 overflow-y-auto border-b border-border/60 bg-muted/10 lg:border-b-0 lg:border-r">
                        {loading && commits === null ? (
                            <div className="flex flex-col gap-2 p-4" aria-label="Loading the commit graph">
                                {Array.from({length: 8}, (_, i) => (
                                    <Skeleton key={i} className="h-8 w-full"/>
                                ))}
                            </div>
                        ) : notRepo ? (
                            <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground">
                                <Network className="size-6" aria-hidden="true"/>
                                <span className="text-[13px]">{notRepo}</span>
                            </div>
                        ) : laid.length === 0 ? (
                            <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground">
                                <GitCommitHorizontal className="size-6" aria-hidden="true"/>
                                <span className="text-[13px]">No commits yet.</span>
                            </div>
                        ) : (
                            <svg
                                width={Math.max(graphWidth, 260)}
                                height={graphHeight}
                                viewBox={`0 0 ${Math.max(graphWidth, 260)} ${graphHeight}`}
                                className="block"
                                role="application"
                                aria-label="The commit graph: one node per commit, lanes per branch"
                            >
                                {/* The lane edges: child (y) → parent (y'). */}
                                {laid.map((c, ci) => {
                                    const y = ci * ROW_H + ROW_H / 2;
                                    return c.parents.map((p, pi) => {
                                        const parentIdx = laid.findIndex((x) => x.sha === p);
                                        if (parentIdx < 0) return null; // parent outside the window
                                        const py = parentIdx * ROW_H + ROW_H / 2;
                                        const pLane = laneOfSha.get(p) ?? c.lane;
                                        const x1 = GRAPH_X + NODE_X + c.lane * LANE_W;
                                        const x2 = GRAPH_X + NODE_X + pLane * LANE_W;
                                        const midY = (y + py) / 2;
                                        const color = laneColor(pi === 0 ? c.lane : pLane);
                                        return (
                                            <path
                                                key={`${c.sha}-${pi}`}
                                                d={`M ${x1} ${y} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${py}`}
                                                fill="none"
                                                stroke={color}
                                                strokeOpacity={0.75}
                                                strokeWidth={1.75}
                                                strokeDasharray={pi > 0 ? "5 3" : undefined}
                                            />
                                        );
                                    });
                                })}
                                {/* The nodes + rows. */}
                                {laid.map((c, ci) => {
                                    const y = ci * ROW_H + ROW_H / 2;
                                    const x = GRAPH_X + NODE_X + c.lane * LANE_W;
                                    const color = laneColor(c.lane);
                                    const isMerge = c.parents.length > 1;
                                    const isSel = c.sha === selectedSha;
                                    return (
                                        <g
                                            key={c.sha}
                                            className="cursor-pointer"
                                            onClick={() => setSelectedSha(c.sha)}
                                            tabIndex={0}
                                            role="button"
                                            aria-label={`${c.shortSha} — ${c.subject}, ${c.author}, ${relTime(c.timestamp)}${isMerge ? ", merge commit" : ""}`}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") setSelectedSha(c.sha);
                                            }}
                                        >
                                            {/* The row hit area. */}
                                            <rect
                                                x={0}
                                                y={ci * ROW_H}
                                                width={Math.max(graphWidth, 260)}
                                                height={ROW_H}
                                                className={cn(
                                                    "transition-colors",
                                                    isSel ? "fill-emerald-500/10" : "fill-transparent hover:fill-muted/60"
                                                )}
                                            />
                                            {/* The node: a ring, doubled for merges. */}
                                            <circle cx={x} cy={y} r={7} fill={color} stroke="var(--background)" strokeWidth={2}/>
                                            {isMerge && (
                                                <circle cx={x} cy={y} r={10} fill="none" stroke={color} strokeWidth={1.5} strokeDasharray="3 2"/>
                                            )}
                                            {/* The subject (truncated) + sha + relative time. */}
                                            <text x={GRAPH_X + NODE_X + (maxLane + 1) * LANE_W + 12} y={y - 2}
                                                  className="fill-foreground text-[11px] font-medium">
                                                {c.subject.length > 44 ? `${c.subject.slice(0, 43)}…` : c.subject}
                                            </text>
                                            <text x={GRAPH_X + NODE_X + (maxLane + 1) * LANE_W + 12} y={y + 10}
                                                  className="fill-muted-foreground text-[9px]">
                                                {c.shortSha} · {c.author} · {relTime(c.timestamp)}
                                            </text>
                                            {/* Refs badges. */}
                                            {parseRefs(c.refs).map((badge, bi) => (
                                                <g key={badge.label} transform={`translate(${GRAPH_X + NODE_X + (maxLane + 1) * LANE_W + 14 + bi * 84}, ${y + 16})`}>
                                                    <rect
                                                        width={Math.min(82, badge.label.length * 5.4 + 10)}
                                                        height={11}
                                                        rx={5.5}
                                                        className={cn(
                                                            badge.kind === "head" && "fill-emerald-500/20",
                                                            badge.kind === "branch" && "fill-sky-500/20",
                                                            badge.kind === "tag" && "fill-amber-500/20"
                                                        )}
                                                    />
                                                    <text x={5} y={8} className="text-[8px] font-semibold">
                                                        {badge.label.length > 13 ? `${badge.label.slice(0, 12)}…` : badge.label}
                                                    </text>
                                                </g>
                                            ))}
                                        </g>
                                    );
                                })}
                            </svg>
                        )}

                        {/* ── The stash strip — under the DAG. ── */}
                        {(stashes.length > 0 || onOpenStashDialog) && (
                            <div className="border-t border-border/60 bg-muted/20 px-3 py-2">
                                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                    <Archive className="size-3" aria-hidden="true"/>
                                    Stashes
                                    {onOpenStashDialog && (
                                        <Button
                                            variant="link"
                                            size="sm"
                                            className="ml-auto h-auto p-0 text-[11px] font-medium"
                                            onClick={onOpenStashDialog}
                                            title="Open the stash stack dialog — push, pop, apply or drop"
                                        >
                                            Manage the stack…
                                        </Button>
                                    )}
                                </div>
                                <div className="mt-1.5 flex flex-col gap-1">
                                    {stashes.length === 0 ? (
                                        <span className="text-[11px] text-muted-foreground">No stashes pushed.</span>
                                    ) : (
                                        stashes.slice(0, 5).map((st) => (
                                            <span key={st.ref} className="flex min-w-0 items-center gap-1.5 text-[11px]">
                                                <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-600 dark:text-amber-400">
                                                    {st.ref}
                                                </span>
                                                <span className="truncate text-muted-foreground" title={st.message}>
                                                    {st.message}
                                                </span>
                                                <span className="ml-auto shrink-0 text-muted-foreground">{relTime(st.timestamp)}</span>
                                            </span>
                                        ))
                                    )}
                                    {stashes.length > 5 && (
                                        <span className="text-[10px] text-muted-foreground">+{stashes.length - 5} more</span>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* ── The commit detail column (the diff story). ── */}
                    <div className="min-h-64 overflow-y-auto bg-background">
                        {selected && (
                            <div className="flex flex-col gap-3 p-4">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-[12px] font-semibold">{selected.shortSha}</span>
                                    {parseRefs(selected.refs).map((badge) => (
                                        <span
                                            key={badge.label}
                                            className={cn(
                                                "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                                badge.kind === "head" && "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
                                                badge.kind === "branch" && "bg-sky-500/15 text-sky-600 dark:text-sky-400",
                                                badge.kind === "tag" && "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                            )}
                                        >
                                            {badge.label}
                                        </span>
                                    ))}
                                    {selected.parents.length > 1 && (
                                        <span
                                            className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-400"
                                            title={`Merge of ${selected.parents.length} parents`}
                                        >
                                            <GitMerge className="size-3" aria-hidden="true"/>
                                            merge
                                        </span>
                                    )}
                                    <span className="ml-auto text-[11px] text-muted-foreground">
                                        {relTime(selected.timestamp)}
                                    </span>
                                </div>
                                {detailLoading ? (
                                    <div className="flex flex-col gap-2">
                                        <Skeleton className="h-4 w-2/3"/>
                                        <Skeleton className="h-4 w-1/2"/>
                                        <Skeleton className="h-40 w-full"/>
                                    </div>
                                ) : detailError ? (
                                    <p className="text-[12px] text-destructive">{detailError}</p>
                                ) : detail ? (
                                    <>
                                        <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed">{detail.message}</p>
                                        <p className="text-[11px] text-muted-foreground">
                                            {detail.author} · committed by {detail.committer}
                                        </p>
                                        {/* The changed files. */}
                                        <div className="flex flex-col gap-1">
                                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                {detail.files.length} changed file{detail.files.length === 1 ? "" : "s"}
                                            </span>
                                            {detail.files.slice(0, 12).map((f) => (
                                                <span key={f.path} className="flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
                                                    <span
                                                        className={cn(
                                                            "shrink-0 rounded px-1 text-[9px] font-semibold",
                                                            f.status === "A" && "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
                                                            f.status === "D" && "bg-rose-500/15 text-rose-600 dark:text-rose-400",
                                                            f.status === "M" && "bg-amber-500/15 text-amber-600 dark:text-amber-400",
                                                            !["A", "D", "M"].includes(f.status) && "bg-muted text-muted-foreground"
                                                        )}
                                                        title={f.status === "A" ? "added" : f.status === "D" ? "deleted" : f.status === "M" ? "modified" : f.status}
                                                    >
                                                        {f.status}
                                                    </span>
                                                    <span className="truncate" title={f.path}>{f.path}</span>
                                                </span>
                                            ))}
                                            {detail.files.length > 12 && (
                                                <span className="text-[10.5px] text-muted-foreground">+{detail.files.length - 12} more</span>
                                            )}
                                        </div>
                                        {/* The patch — colored like a diff. */}
                                        {detail.patch && (
                                            <div className="overflow-hidden rounded-xl border border-border/60">
                                                <div className="border-b border-border/60 bg-muted/40 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                    Patch
                                                </div>
                                                <pre className="max-h-72 overflow-auto p-0 font-mono text-[10.5px] leading-[1.6]">
                                                    {detail.patch.split("\n").slice(0, 400).map((line, i) => (
                                                        <span
                                                            key={i}
                                                            className={cn(
                                                                "block px-3",
                                                                line.startsWith("+") && !line.startsWith("+++") && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                                                                line.startsWith("-") && !line.startsWith("---") && "bg-rose-500/10 text-rose-700 dark:text-rose-400",
                                                                line.startsWith("@@") && "bg-sky-500/10 text-sky-700 dark:text-sky-400",
                                                                !line.startsWith("+") && !line.startsWith("-") && !line.startsWith("@@") && "text-muted-foreground"
                                                            )}
                                                        >
                                                            {line || " "}
                                                        </span>
                                                    ))}
                                                </pre>
                                            </div>
                                        )}
                                    </>
                                ) : null}
                            </div>
                        )}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
