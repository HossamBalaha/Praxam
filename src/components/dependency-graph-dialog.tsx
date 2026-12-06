"use client";

import * as React from "react";
import {
    AlertTriangle,
    Crosshair,
    ExternalLink,
    GitFork,
    Loader2,
    Maximize2,
    Minus,
    Network,
    Plus,
    RotateCcw,
    Search,
    X,
} from "lucide-react";
import {
    Dialog,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {ResizableDialogContent} from "@/components/ui/resizable-dialog";
import {cn} from "@/lib/utils";
import {
    buildDependencyGraph,
    findCycleEdges,
    graphStats,
    layoutGraph,
    GRAPH_CARD,
    GRAPH_SUPPORTED_EXTS,
    type DependencyGraph,
    type GraphEdge,
    type GraphFile,
} from "@/lib/dep-graph";

/**
 * DependencyGraphDialog — the VISUAL DEPENDENCY GRAPH of the IDE: an
 * interactive, zoomable, node-based map of file imports and module
 * dependencies rendered from the project's Python / JavaScript /
 * TypeScript / CSS files, opened from the Tools menu (Tools ▸ Code
 * Analysis ▸ Dependency Graph…) and the Explorer submenu.
 *
 * The map loads each supported file's text through /api/file (only the
 * importable kinds — images and data never join the graph), computes
 * the graph with lib/dep-graph (a pure, deterministic, layer-centered
 * layout — entry points left, dependencies rightward, relative
 * imports resolved) and draws it as an SVG canvas:
 *   • every project file is a node card (language dot, name, folder,
 *     in/out degree chips);
 *   • every internal import is a curved, arrowed edge; edges that
 *     participate in import CYCLES are dashed and flagged;
 *   • the canvas PANS (drag the background) and ZOOMS (wheel, pinch
 *     trackpad, or the +/− buttons) around the cursor, with a Fit
 *     button that frames the whole map;
 *   • nodes are DRAGGABLE (pointer events, positions kept in a local
 *     map so dragging never re-triggers layout — and the drag math
 *     goes through the zoom transform, so nodes land under the
 *     cursor at every zoom level);
 *   • CLICKING a node opens that file in the editor (the card maps to
 *     its importable file — the old build mapped node indexes onto
 *     the FULL file list, so clicking opened the WRONG file whenever
 *     the project carried non-importable files; fixed);
 *   • hovering a node highlights its neighbors + edges and dims the
 *     rest; double-click isolates a node's neighborhood (Focus mode);
 *   • the search box filters to matching nodes plus one hop of
 *     neighbors;
 *   • the status strip counts files, imports, externals, cycles,
 *     orphans, the hub file and the import-chain depth;
 *   • external packages (stdlib, pip, npm) are listed with counts —
 *     the honest answer to "what else does this project need";
 *   • the dialog is RESIZABLE — drag the right edge, the bottom edge
 *     or the corner grip (ResizableDialogContent, persisted at
 *     praxam.modalSize.dependency-graph); the canvas ResizeObserver
 *     re-measures the wrapper live, so a wider dialog immediately
 *     fits more of the map, and a fresh graph auto-fits the NEW size.
 */

/** One project file descriptor, as the IDE passes them in. */
export interface ProjectFileRef {
    /** The folder slug. */
    folder: string;
    /** The file slug. */
    file: string;
    /** The display name ("utils.py"). */
    name: string;
    /** The folder's display name. */
    folderName: string;
}

/** The view transform: where the canvas is panned and how zoomed. */
interface ViewTransform {
    zoom: number;
    panX: number;
    panY: number;
}

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 2.5;

function clampNum(v: number, lo: number, hi: number): number {
    return Math.min(Math.max(v, lo), hi);
}

/** The language dot color class of one file extension. */
function languageDotClass(ext: string): string {
    if (ext === "py" || ext === "pyw") return "bg-sky-500";
    if (["js", "jsx", "mjs", "cjs", "ts", "tsx"].includes(ext)) return "bg-amber-500";
    if (ext === "css" || ext === "scss") return "bg-violet-500";
    return "bg-muted-foreground/50";
}

/** The language label of one extension (for a11y + legend). */
function languageLabel(ext: string): string {
    if (ext === "py" || ext === "pyw") return "Python";
    if (["js", "jsx", "mjs", "cjs", "ts", "tsx"].includes(ext)) return "JS/TS";
    if (ext === "css" || ext === "scss") return "CSS";
    return "Other";
}

export function DependencyGraphDialog({
    open,
    onOpenChange,
    files,
    onOpenFile,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The project's files (the graph filters to importable kinds). */
    files: ProjectFileRef[];
    /** Open one file in the editor (folder + file slugs). */
    onOpenFile?: (folder: string, file: string) => void;
}) {
    // The loaded file texts (path → text), fetched once per open.
    const [texts, setTexts] = React.useState<Map<string, string>>(new Map());
    // The loading state (fetching the importable files' contents).
    const [loading, setLoading] = React.useState(false);
    // The computed graph (recomputed when texts change).
    const [graph, setGraph] = React.useState<DependencyGraph | null>(null);
    // User-dragged node positions (index → {x, y}) — kept across
    // renders, cleared only when the graph is recomputed or reset.
    const [drags, setDrags] = React.useState<Map<number, {x: number; y: number}>>(new Map());
    // Hovered node index (for edge/neighbor highlight).
    const [hover, setHover] = React.useState<number | null>(null);
    // The search filter.
    const [query, setQuery] = React.useState("");
    // The focus node (double-click isolates its neighborhood; null = off).
    const [focusNode, setFocusNode] = React.useState<number | null>(null);
    // The view transform (pan + zoom), fit on every fresh graph.
    const [view, setView] = React.useState<ViewTransform>({zoom: 1, panX: 0, panY: 0});
    // A fetch generation guard (stale closes must not write state).
    const genRef = React.useRef(0);
    // The svg element (for screen→canvas math + native wheel).
    const svgRef = React.useRef<SVGSVGElement | null>(null);
    // The canvas wrapper (measured for the 1:1 viewBox).
    const wrapRef = React.useRef<HTMLDivElement | null>(null);
    // The measured canvas size (container pixels).
    const [canvasSize, setCanvasSize] = React.useState<{w: number; h: number}>({w: 800, h: 480});
    // The drag state: either a node drag or a background pan.
    const dragRef = React.useRef<
        | {kind: "node"; index: number; startCanvas: {x: number; y: number}; origin: {x: number; y: number}; moved: number}
        | {kind: "pan"; startClient: {x: number; y: number}; origin: {x: number; y: number}}
        | null
    >(null);

    // The importable files in display order.
    const importable = React.useMemo(
        () => files.filter((f) => {
            const ext = f.name.includes(".") ? f.name.split(".").pop()!.toLowerCase() : "";
            return GRAPH_SUPPORTED_EXTS.has(ext);
        }),
        [files]
    );

    // Fetch every importable file's text once per open (bounded: the
    // graph is for code navigation, not for mining gigabytes).
    React.useEffect(() => {
        if (!open) return;
        const gen = ++genRef.current;
        setLoading(true);
        setGraph(null);
        setDrags(new Map());
        setFocusNode(null);
        setQuery("");
        (async () => {
            const loaded = new Map<string, string>();
            // Fetch with a small concurrency (4) so a 200-file project
            // does not open 200 sockets at once.
            const queue = [...importable];
            const workers = Array.from({length: Math.min(4, queue.length)}, async () => {
                while (queue.length > 0) {
                    const f = queue.shift();
                    if (!f) break;
                    const path = `${f.folderName}/${f.name}`;
                    try {
                        const res = await fetch(
                            `/api/file?folder=${encodeURIComponent(f.folder)}&file=${encodeURIComponent(f.file)}`
                        );
                        if (!res.ok) continue;
                        const text = await res.text();
                        // Cap each file at 256 KB of import scanning.
                        loaded.set(path, text.slice(0, 262_144));
                    } catch {
                        /* unreadable file — it just imports nothing */
                    }
                }
            });
            await Promise.all(workers);
            if (gen !== genRef.current) return;
            setTexts(loaded);
            setLoading(false);
        })();
    }, [open, importable]);

    // Compute the graph (layer-centered layout + cycle flags + stats)
    // whenever the texts settle.
    const layout = React.useMemo(() => (graph ? layoutGraph(graph) : null), [graph]);
    const cycleEdges = React.useMemo(() => (graph ? findCycleEdges(graph) : new Set<number>()), [graph]);
    const stats = React.useMemo(() => (graph ? graphStats(graph) : null), [graph]);

    React.useEffect(() => {
        if (loading) return;
        const graphFiles: GraphFile[] = importable.map((f) => {
            const path = `${f.folderName}/${f.name}`;
            const ext = f.name.includes(".") ? f.name.split(".").pop()!.toLowerCase() : "";
            return {path, ext, text: texts.get(path) ?? ""};
        });
        setGraph(buildDependencyGraph(graphFiles));
    }, [loading, importable, texts]);

    // Measure the canvas wrapper (the svg's viewBox tracks it 1:1, so
    // canvas coordinates are exactly container pixels).
    React.useEffect(() => {
        if (!open) return;
        const el = wrapRef.current;
        if (!el || typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(() => {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) setCanvasSize({w: r.width, h: r.height});
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, [open]);

    /** Fit the whole map into the canvas with breathing room. */
    const fitToView = React.useCallback(() => {
        if (!layout) return;
        const pad = 48;
        const w = Math.max(1, layout.extent.width);
        const h = Math.max(1, layout.extent.height);
        // The readability floor is 0.55: card text stays legible, and when
        // the map is bigger than that allows, the user PANS (which is what
        // pan is for) — the island layout keeps most maps inside ~0.6 on
        // its own (the old one-column degenerate layout forced 28% zoom,
        // where every card was an unreadable dot).
        const zoom = clampNum(Math.min((canvasSize.w - pad) / w, (canvasSize.h - pad) / h), 0.55, 1.4);
        setView({
            zoom,
            panX: (canvasSize.w - w * zoom) / 2,
            panY: (canvasSize.h - h * zoom) / 2,
        });
    }, [layout, canvasSize]);

    // Auto-fit whenever a fresh graph lands (or the canvas resizes
    // while no user pan happened yet — the map stays framed).
    const userPannedRef = React.useRef(false);
    React.useEffect(() => {
        if (!graph || !layout) return;
        if (!userPannedRef.current) fitToView();
    }, [graph, layout, fitToView]);
    React.useEffect(() => {
        userPannedRef.current = false;
    }, [open]);

    /** Screen (client) coordinates → canvas coordinates. */
    const toCanvas = React.useCallback(
        (clientX: number, clientY: number): {x: number; y: number} => {
            const rect = svgRef.current?.getBoundingClientRect();
            if (!rect) return {x: 0, y: 0};
            return {
                x: (clientX - rect.left - view.panX) / view.zoom,
                y: (clientY - rect.top - view.panY) / view.zoom,
            };
        },
        [view]
    );

    /** Zoom by a factor around a canvas anchor point. */
    const zoomAt = React.useCallback(
        (anchor: {x: number; y: number}, factor: number) => {
            setView((v) => {
                const zoom = clampNum(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
                const scale = zoom / v.zoom;
                return {zoom, panX: anchor.x - (anchor.x - v.panX) * scale, panY: anchor.y - (anchor.y - v.panY) * scale};
            });
            userPannedRef.current = true;
        },
        []
    );

    // Native, NON-passive wheel handler — React's synthetic wheel
    // events are passive, so preventDefault (zoom instead of scroll)
    // must ride a real listener.
    React.useEffect(() => {
        if (!open) return;
        const el = svgRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const rect = el.getBoundingClientRect();
            // ctrlKey pinches (trackpad) and plain wheels both zoom.
            const anchor = {x: e.clientX - rect.left, y: e.clientY - rect.top};
            const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
            zoomAt(anchor, factor);
        };
        el.addEventListener("wheel", onWheel, {passive: false});
        return () => el.removeEventListener("wheel", onWheel);
    }, [open, zoomAt]);

    /** Resolve one node's position (layout base + drag offset). */
    const positionOf = React.useCallback(
        (index: number): {x: number; y: number} => {
            if (!layout) return {x: 0, y: 0};
            const base = layout.positions.get(index) ?? {x: 0, y: 0};
            const offset = drags.get(index);
            return offset ? {x: offset.x, y: offset.y} : base;
        },
        [layout, drags]
    );

    // The neighbor set of one node (both directions, one hop).
    const neighborsOf = React.useCallback(
        (index: number): Set<number> => {
            const set = new Set<number>([index]);
            if (!graph) return set;
            for (const e of graph.edges) {
                if (!e.internal) continue;
                if (e.from === index) set.add(e.to);
                if (e.to === index) set.add(e.from);
            }
            return set;
        },
        [graph]
    );

    // The visible nodes + edges under the search filter and focus mode.
    const visible = React.useMemo(() => {
        if (!graph) return {nodeIdx: new Set<number>(), edges: [] as GraphEdge[]};
        const q = query.trim().toLowerCase();
        let keep = new Set<number>(graph.nodes.map((n) => n.index));
        if (focusNode != null) {
            keep = neighborsOf(focusNode);
        }
        if (q) {
            // Keep every node whose path matches, plus one hop both ways.
            const matches = new Set<number>();
            graph.nodes.forEach((n) => {
                if (n.file.path.toLowerCase().includes(q)) matches.add(n.index);
            });
            const expanded = new Set<number>(matches);
            for (const e of graph.edges) {
                if (matches.has(e.from)) expanded.add(e.to);
                if (matches.has(e.to)) expanded.add(e.from);
            }
            keep = focusNode != null
                ? new Set<number>([...keep].filter((i) => expanded.has(i)))
                : expanded;
        }
        const filteredEdges = graph.edges.filter((e) => e.internal && keep.has(e.from) && keep.has(e.to));
        return {nodeIdx: keep, edges: filteredEdges};
    }, [graph, query, focusNode, neighborsOf]);

    // The highlight set while hovering (node + neighbors).
    const highlightSet = React.useMemo(
        () => (hover != null ? neighborsOf(hover) : null),
        [hover, neighborsOf]
    );

    /** Pointer handling: node drag, background pan, click-to-open. */
    const onNodePointerDown = (e: React.PointerEvent<SVGGElement>, index: number) => {
        e.preventDefault();
        e.stopPropagation();
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        const pos = positionOf(index);
        dragRef.current = {
            kind: "node",
            index,
            startCanvas: toCanvas(e.clientX, e.clientY),
            origin: pos,
            moved: 0,
        };
    };

    const onBackgroundPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
        // Only the bare canvas (the backdrop rect or the svg itself)
        // starts a pan — node cards stop propagation on their own.
        const target = e.target as SVGElement;
        const isBackdrop = target === e.currentTarget || target.getAttribute("data-canvas-bg") === "1";
        if (!isBackdrop) return;
        e.preventDefault();
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        dragRef.current = {
            kind: "pan",
            startClient: {x: e.clientX, y: e.clientY},
            origin: {x: view.panX, y: view.panY},
        };
    };

    const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
        const drag = dragRef.current;
        if (!drag) return;
        if (drag.kind === "pan") {
            const dx = e.clientX - drag.startClient.x;
            const dy = e.clientY - drag.startClient.y;
            if (Math.abs(dx) + Math.abs(dy) > 2) userPannedRef.current = true;
            setView((v) => ({...v, panX: drag.origin.x + dx, panY: drag.origin.y + dy}));
            return;
        }
        // Node drag: convert the cursor into canvas space through the
        // CURRENT view transform so the card tracks the pointer at any
        // zoom level (the old build applied raw client deltas, which
        // drifted at any non-1 zoom).
        const now = toCanvas(e.clientX, e.clientY);
        const dx = now.x - drag.startCanvas.x;
        const dy = now.y - drag.startCanvas.y;
        drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
        setDrags((prev) => {
            const next = new Map(prev);
            next.set(drag.index, {x: drag.origin.x + dx, y: drag.origin.y + dy});
            return next;
        });
    };

    const onPointerUp = () => {
        const drag = dragRef.current;
        dragRef.current = null;
        if (!drag || drag.kind !== "node") return;
        // A click (not a drag) opens the file — through the IMPORTABLE
        // list the node indexes actually refer to.
        if (drag.moved < 5) {
            const ref = importable[drag.index];
            if (ref && onOpenFile) {
                onOpenFile(ref.folder, ref.file);
                onOpenChange(false);
            }
        }
    };

    // Keyboard on the focused canvas: +/− zoom, 0 fit, Escape clears.
    const onCanvasKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
        if (e.key === "+" || e.key === "=") zoomAt({x: canvasSize.w / 2, y: canvasSize.h / 2}, 1.25);
        else if (e.key === "-" || e.key === "_") zoomAt({x: canvasSize.w / 2, y: canvasSize.h / 2}, 0.8);
        else if (e.key === "0") fitToView();
        else if (e.key === "Escape" && focusNode != null) setFocusNode(null);
    };

    const internalEdges = visible.edges;
    const hasContent = !!graph && graph.nodes.length > 0;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <ResizableDialogContent
                id="dependency-graph"
                defaultW={1088}
                defaultH={660}
                minW={640}
                minH={420}
                className="flex flex-col gap-0 overflow-hidden p-0"
            >
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <Network className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Dependency graph
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        The interactive map of this project&apos;s imports — drag nodes, pan the canvas, scroll to
                        zoom, hover to trace neighbors, click a file to open it, double-click to isolate a
                        neighborhood. Entry points sit left; the modules they import sit right.
                    </DialogDescription>
                </DialogHeader>

                {/* The toolbar: search + zoom controls + counts. */}
                <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-5 py-2.5">
                    <div className="flex min-w-44 flex-1 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5">
                        <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>
                        <input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Filter files…"
                            aria-label="Filter the dependency graph by file name"
                            className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-muted-foreground"
                        />
                        {query && (
                            <button
                                type="button"
                                onClick={() => setQuery("")}
                                aria-label="Clear the filter"
                                className="text-muted-foreground hover:text-foreground"
                            >
                                <X className="size-3.5"/>
                            </button>
                        )}
                    </div>
                    {/* The zoom / fit / reset cluster. */}
                    <div className="flex items-center gap-1" role="group" aria-label="Canvas zoom controls">
                        <button
                            type="button"
                            onClick={() => zoomAt({x: canvasSize.w / 2, y: canvasSize.h / 2}, 0.8)}
                            className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                            aria-label="Zoom out"
                            title="Zoom out (−)"
                        >
                            <Minus className="size-3.5"/>
                        </button>
                        <span className="min-w-10 text-center text-[11px] tabular-nums text-muted-foreground">
                            {Math.round(view.zoom * 100)}%
                        </span>
                        <button
                            type="button"
                            onClick={() => zoomAt({x: canvasSize.w / 2, y: canvasSize.h / 2}, 1.25)}
                            className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                            aria-label="Zoom in"
                            title="Zoom in (+)"
                        >
                            <Plus className="size-3.5"/>
                        </button>
                        <button
                            type="button"
                            onClick={fitToView}
                            className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                            aria-label="Fit the whole map into the view"
                            title="Fit to view (0)"
                        >
                            <Maximize2 className="size-3.5"/>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setDrags(new Map());
                                userPannedRef.current = false;
                                fitToView();
                            }}
                            className="flex size-7 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                            aria-label="Reset the layout to the deterministic arrangement"
                            title="Reset layout"
                        >
                            <RotateCcw className="size-3.5"/>
                        </button>
                    </div>
                    {graph && (
                        <div className="flex items-center gap-3 text-[11.5px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                                <GitFork className="size-3.5" aria-hidden="true"/>
                                {graph.nodes.length} files
                            </span>
                            <span>{internalEdges.length} imports</span>
                            <span className="inline-flex items-center gap-1">
                                <ExternalLink className="size-3.5" aria-hidden="true"/>
                                {graph.externalNames.length} external
                            </span>
                            {cycleEdges.size > 0 && (
                                <span
                                    className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 font-medium text-amber-600 dark:text-amber-400"
                                    title="Import cycles — these modules import each other (directly or through a loop)"
                                >
                                    <AlertTriangle className="size-3" aria-hidden="true"/>
                                    {cycleEdges.size} cycle {cycleEdges.size === 1 ? "edge" : "edges"}
                                </span>
                            )}
                        </div>
                    )}
                    <span
                        className={cn(
                            "inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground",
                            loading && "text-emerald-600 dark:text-emerald-400"
                        )}
                    >
                        {loading && <Loader2 className="size-3.5 animate-spin" aria-hidden="true"/>}
                        {loading ? "Reading imports…" : "live"}
                    </span>
                </div>

                {/* The focus chip (double-click isolates a neighborhood). */}
                {focusNode != null && graph && (
                    <div className="flex items-center gap-2 border-b border-border/60 bg-muted/30 px-5 py-1.5 text-[11.5px]">
                        <Crosshair className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        <span className="font-mono text-foreground">{graph.nodes[focusNode]?.file.path}</span>
                        <span className="text-muted-foreground">and its one-hop neighbors</span>
                        <button
                            type="button"
                            onClick={() => setFocusNode(null)}
                            className="ml-auto inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                            aria-label="Leave focus mode"
                        >
                            <X className="size-3"/> clear
                        </button>
                    </div>
                )}

                {/* The no-imports explainer — a project where nothing imports
                    anything is NOT a broken build: say so plainly, tell the
                    user what the wall of cards is, and how arrows appear. */}
                {graph && layout && layout.islands === 0 && layout.orphans > 0 && (
                    <div className="flex items-start gap-2 border-b border-border/60 bg-sky-500/[0.06] px-5 py-2 text-[11.5px] leading-relaxed text-muted-foreground">
                        <GitFork className="mt-0.5 size-3.5 shrink-0 text-sky-500" aria-hidden="true"/>
                        <span>
                            No internal imports found — every file in this project stands alone, so the map is a
                            browsable wall of file cards (grouped by folder order) instead of a dependency DAG.
                            Arrows appear the moment one file imports another (<span className="font-mono">from utils import helper</span> in
                            Python, <span className="font-mono">import … from "./utils"</span> in JS/TS); external packages each file pulls
                            in are listed in the strip below.
                        </span>
                    </div>
                )}

                {/* The map canvas: one svg sized 1:1 to the wrapper,
                    content transformed by pan+zoom. The wrapper carries
                    a MINIMUM height so the absolutely-positioned svg
                    (out of flow) can never collapse it to zero — the
                    flex-1 alone sized to content, and content was none. */}
                <div ref={wrapRef} className="relative min-h-[380px] flex-1 overflow-hidden bg-muted/10">
                    {hasContent ? (
                        <svg
                            ref={svgRef}
                            viewBox={`0 0 ${canvasSize.w} ${canvasSize.h}`}
                            width={canvasSize.w}
                            height={canvasSize.h}
                            className="absolute inset-0 h-full w-full touch-none select-none"
                            role="application"
                            aria-label="The dependency map of the project's files"
                            tabIndex={0}
                            onKeyDown={onCanvasKeyDown}
                            onPointerDown={onBackgroundPointerDown}
                            onPointerMove={onPointerMove}
                            onPointerUp={onPointerUp}
                            onPointerLeave={onPointerUp}
                        >
                            <defs>
                                {/* The standard arrow. */}
                                <marker id="prx-dep-arrow" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
                                    <path d="M0,0 L9,4.5 L0,9 Z" fill="currentColor" fillOpacity="0.55"/>
                                </marker>
                                {/* The highlighted arrow. */}
                                <marker id="prx-dep-arrow-active" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
                                    <path d="M0,0 L9,4.5 L0,9 Z" fill="#10b981"/>
                                </marker>
                                {/* The cycle arrow (warning). */}
                                <marker id="prx-dep-arrow-cycle" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto">
                                    <path d="M0,0 L9,4.5 L0,9 Z" fill="#f59e0b"/>
                                </marker>
                                {/* The dotted grid background. */}
                                <pattern id="prx-dep-grid" width="26" height="26" patternUnits="userSpaceOnUse">
                                    <circle cx="1" cy="1" r="1" fill="currentColor" fillOpacity="0.10"/>
                                </pattern>
                            </defs>
                            {/* The background grid + pan surface (data-canvasBg
                                marks the pan-catchable backdrop). */}
                            <rect
                                data-canvas-bg="1"
                                x="0"
                                y="0"
                                width={canvasSize.w}
                                height={canvasSize.h}
                                fill="url(#prx-dep-grid)"
                                className="text-foreground cursor-grab active:cursor-grabbing"
                                aria-hidden="true"
                            />
                            <g transform={`translate(${view.panX} ${view.panY}) scale(${view.zoom})`}>
                                {/* The edges (curved, arrowed; cycles dashed). */}
                                <g className="text-muted-foreground/60">
                                    {internalEdges.map((e, i) => {
                                        const from = positionOf(e.from);
                                        const to = positionOf(e.to);
                                        const active =
                                            hover != null && (e.from === hover || e.to === hover);
                                        const cyclic = cycleEdges.has(graph!.edges.indexOf(e));
                                        const dim = hover != null && !active;
                                        const x1 = from.x + GRAPH_CARD.width;
                                        const y1 = from.y + GRAPH_CARD.height / 2;
                                        const x2 = to.x;
                                        const y2 = to.y + GRAPH_CARD.height / 2;
                                        const mx = (x1 + x2) / 2;
                                        return (
                                            <path
                                                key={`${e.from}-${e.to}-${i}`}
                                                d={`M ${x1} ${y1} C ${mx + 40} ${y1}, ${mx - 40} ${y2}, ${x2 - 4} ${y2}`}
                                                fill="none"
                                                stroke={cyclic ? "#f59e0b" : active ? "#10b981" : "currentColor"}
                                                strokeWidth={active ? 2.25 : cyclic ? 1.75 : 1.25}
                                                strokeDasharray={cyclic ? "6 4" : undefined}
                                                markerEnd={
                                                    cyclic
                                                        ? "url(#prx-dep-arrow-cycle)"
                                                        : active
                                                            ? "url(#prx-dep-arrow-active)"
                                                            : "url(#prx-dep-arrow)"
                                                }
                                                className={cn("transition-opacity", dim && "opacity-25")}
                                            />
                                        );
                                    })}
                                </g>
                                {/* The nodes. */}
                                {graph!.nodes
                                    .filter((n) => visible.nodeIdx.has(n.index))
                                    .map((n) => {
                                        const p = positionOf(n.index);
                                        const active = hover === n.index;
                                        const inHighlight = highlightSet?.has(n.index) ?? true;
                                        const dir = p.x + GRAPH_CARD.width / 2 > (layout?.extent.width ?? 0) / 2;
                                        return (
                                            <g
                                                key={n.index}
                                                transform={`translate(${p.x}, ${p.y})`}
                                                className={cn(
                                                    "cursor-pointer",
                                                    !inHighlight && "opacity-30"
                                                )}
                                                onPointerDown={(e) => onNodePointerDown(e, n.index)}
                                                onPointerEnter={() => setHover(n.index)}
                                                onPointerLeave={() => setHover(null)}
                                                onDoubleClick={() => setFocusNode(n.index)}
                                                role="button"
                                                aria-label={`${n.file.path} — ${languageLabel(n.file.ext)}, ${n.importers} importers, ${n.imports} imports. Press Enter to open, double-click to isolate.`}
                                                onKeyDown={(e) => {
                                                    if (e.key === "Enter") {
                                                        const ref = importable[n.index];
                                                        if (ref && onOpenFile) {
                                                            onOpenFile(ref.folder, ref.file);
                                                            onOpenChange(false);
                                                        }
                                                    }
                                                }}
                                                tabIndex={0}
                                            >
                                                {/* The card. */}
                                                <rect
                                                    width={GRAPH_CARD.width}
                                                    height={GRAPH_CARD.height}
                                                    rx="10"
                                                    className={cn(
                                                        "transition-colors",
                                                        active
                                                            ? "fill-emerald-500/15 stroke-emerald-500"
                                                            : "fill-card stroke-border",
                                                        focusNode === n.index && "stroke-emerald-500/70"
                                                    )}
                                                    strokeWidth={active || focusNode === n.index ? 2 : 1}
                                                />
                                                {/* The language dot + name row. */}
                                                <circle cx="14" cy="18" r="4" className={languageDotClass(n.file.ext)}/>
                                                <text
                                                    x="26"
                                                    y="21.5"
                                                    className="fill-foreground text-[12px] font-semibold"
                                                    style={{fontFamily: "var(--font-mono, monospace)"}}
                                                >
                                                    {n.file.path.split("/").pop()}
                                                </text>
                                                {/* The folder path (dimmed, one line). */}
                                                <text x="26" y="37" className="fill-muted-foreground text-[9.5px]">
                                                    {n.file.path.includes("/")
                                                        ? n.file.path.slice(0, n.file.path.lastIndexOf("/"))
                                                        : "project root"}
                                                </text>
                                                {/* The degree chips: importers on the LEFT
                                                    (what flows in), imports on the RIGHT. */}
                                                <g>
                                                    <rect x={dir ? GRAPH_CARD.width - 78 : 10} y="41" width="30" height="10" rx="5"
                                                          className="fill-muted/60"/>
                                                    <text
                                                        x={dir ? GRAPH_CARD.width - 63 : 25}
                                                        y="48.5"
                                                        textAnchor="middle"
                                                        className="fill-muted-foreground text-[8px]"
                                                    >
                                                        {n.importers} in
                                                    </text>
                                                    <rect x={dir ? GRAPH_CARD.width - 44 : 44} y="41" width="30" height="10" rx="5"
                                                          className="fill-muted/60"/>
                                                    <text
                                                        x={dir ? GRAPH_CARD.width - 29 : 59}
                                                        y="48.5"
                                                        textAnchor="middle"
                                                        className="fill-muted-foreground text-[8px]"
                                                    >
                                                        {n.imports} out
                                                    </text>
                                                    {n.externals.length > 0 && (
                                                        <>
                                                            <rect x={dir ? 10 : GRAPH_CARD.width - 46} y="41" width="36" height="10" rx="5"
                                                                  className="fill-muted/60"/>
                                                            <text
                                                                x={dir ? 28 : GRAPH_CARD.width - 28}
                                                                y="48.5"
                                                                textAnchor="middle"
                                                                className="fill-muted-foreground text-[8px]"
                                                            >
                                                                {n.externals.length} ext
                                                            </text>
                                                        </>
                                                    )}
                                                </g>
                                            </g>
                                        );
                                    })}
                            </g>
                        </svg>
                    ) : (
                        /* The empty state — nothing importable in the project. */
                        <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 text-muted-foreground">
                            {loading ? (
                                <>
                                    <Loader2 className="size-6 animate-spin" aria-hidden="true"/>
                                    <span className="text-[13px]">Reading the project&apos;s imports…</span>
                                </>
                            ) : (
                                <>
                                    <Network className="size-6" aria-hidden="true"/>
                                    <span className="text-[13px]">
                                        No importable files found — the graph maps Python, JavaScript,
                                        TypeScript and CSS imports.
                                    </span>
                                </>
                            )}
                        </div>
                    )}
                </div>

                {/* The legend + stats strip (one glance: what means what). */}
                {hasContent && stats && (
                    <div
                        className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border/60 px-5 py-2 text-[11px] text-muted-foreground"
                        aria-label="Graph legend and structure summary"
                    >
                        <span className="inline-flex items-center gap-1.5">
                            <span className="size-2 rounded-full bg-sky-500" aria-hidden="true"/>Python
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="size-2 rounded-full bg-amber-500" aria-hidden="true"/>JS/TS
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="size-2 rounded-full bg-violet-500" aria-hidden="true"/>CSS
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="inline-block h-0 w-5 border-t border-dashed border-amber-500" aria-hidden="true"/>import cycle
                        </span>
                        <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
                            {layout && layout.islands > 0 && (
                                <span title="Connected import clusters — each is laid out as its own little map, shelf-packed side by side">
                                    {layout.islands} island{layout.islands === 1 ? "" : "s"}
                                </span>
                            )}
                            {stats.depth > 1 && <span>depth {stats.depth} layers</span>}
                            <span
                                title={layout && layout.orphans === graph.nodes.length
                                    ? "No file imports another in this project — every file stands alone, so the map is a browsable wall of cards instead of a dependency DAG"
                                    : "Files with no internal imports — they flow in the wrapped grid"}
                            >
                                {stats.orphans} standalone file{stats.orphans === 1 ? "" : "s"}
                            </span>
                            {stats.hub && (
                                <span className="inline-flex max-w-64 items-center gap-1 truncate">
                                    hub: <span className="font-mono">{stats.hub.path}</span> ({stats.hub.importers} importers)
                                </span>
                            )}
                        </span>
                    </div>
                )}

                {/* The externals strip (the pip/npm/stdlib packages). */}
                {graph && graph.externalNames.length > 0 && (
                    <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto border-t border-border/60 px-5 py-2.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                            <ExternalLink className="size-3" aria-hidden="true"/>
                            External packages
                        </span>
                        {graph.externalNames.slice(0, 24).map((name) => (
                            <span key={name} className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                                {name}
                            </span>
                        ))}
                        {graph.externalNames.length > 24 && (
                            <span className="text-[10.5px] text-muted-foreground">+{graph.externalNames.length - 24} more</span>
                        )}
                    </div>
                )}
            </ResizableDialogContent>
        </Dialog>
    );
}
