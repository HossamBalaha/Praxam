"use client";

import * as React from "react";
import {
    Database,
    Download,
    Eye,
    GripHorizontal,
    KeyRound,
    Lightbulb,
    Link2,
    Loader2,
    Maximize2,
    Network,
    Palette,
    PenLine,
    Play,
    Plus,
    RotateCcw,
    Save,
    Search,
    Table2,
    Trash2,
    X,
    ZoomIn,
    ZoomOut,
} from "lucide-react";
import {Dialog, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {ResizableDialogContent} from "@/components/ui/resizable-dialog";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Skeleton} from "@/components/ui/skeleton";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue} from "@/components/ui/select";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";
import {configuredInterpreter, interpreterQuery} from "@/lib/settings";
import {TableDataEditor} from "@/components/table-data-editor";
import {SqliteCsvImportButton} from "@/components/sqlite-csv-import-dialog";
import {Nl2sqlQuestionRow} from "@/components/nl2sql-question-row";
import {
    columnTypeCatalog,
    dbEngineLabel,
    isSafeColumnType,
    type DbColumnType,
    type DbTypeGroup,
} from "@/lib/db-types";
import {
    ORM_FLAVORS,
    ORM_FLAVOR_DESCRIPTIONS,
    ORM_FLAVOR_LABELS,
    ORM_FLAVOR_TITLES,
    type OrmFlavor,
    generateOrmModels,
    relationsReportFromSchema,
} from "@/lib/sql-orm";

/**
 * the SQLite SQL workbench — schema tree + query editor
 * + results grid + saved queries (localStorage), over the read-only
 * /api/sqlite-query route. Opened from the file context menu on .db
 * files and the Data menu.
 *
 * a GRAPHICAL SCHEMA view (ER diagram) was added — tables
 * render as nodes with typed columns (primary keys keyed, foreign-key
 * links drawn as curves), zoomable and exportable as SVG. The two
 * views (SQL / Diagram) are tabs in the workbench body.
 */

export interface ColumnInfo {
    name: string;
    type: string;
    pk?: boolean;
}

export interface ForeignKey {
    from: string;
    table: string;
    to: string;
}

export interface TableInfo {
    name: string;
    type: string;
    columns: ColumnInfo[];
    rows: number | null;
    fks?: ForeignKey[];
}

/** One index of the schema (Section 6,— from
 *  PRAGMA index_list(<table>) + index_info(<name>). */
export interface IndexInfo {
    name: string;
    table: string;
    unique?: boolean;
    /** c = CREATE INDEX, u = UNIQUE constraint, pk = PRIMARY KEY. */
    origin?: string;
    partial?: boolean;
    columns?: string[];
}

interface QueryResult {
    columns: string[];
    rows: unknown[][];
    truncated?: boolean;
    changes?: number;
}

interface SqliteWorkbenchProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    folderSlug: string;
    fileSlug: string;
    fileName: string;
    /** Table to open straight in the Data (GUI CRUD) view — set when
     *  the viewer's "Browse data" button opened the workbench. */
    initialTable?: string | null;
    /** View to open straight away — "data" (the default with an
     *  initialTable) or "schema" (the GUI schema editor, opened by the
     *  .db viewer's per-table "Structure ▸" buttons). */
    initialView?: "data" | "schema" | null;
    /** Open straight in WRITE mode (the .db viewer's "Edit database"
     *  button) — turns the toggle on, persists it, and lands on the
     *  schema editor so editing is one click, not three. */
    initialWriteMode?: boolean;
}

const HISTORY_KEY = "praxam.sql-queries";
/** localStorage key for the write-mode toggle — default OFF). */
const WRITE_KEY = "praxam.sql-write";

/* ── CROSS-SURFACE MUTATION BROADCAST ──────────────────────────────
 * Every successful mutation of a database file (the workbench SQL
 * editor, the GUI grid's Save) dispatches ONE window CustomEvent so
 * every OTHER view of the SAME file refetches — the inline .db
 * viewer's tabs (schema diagram / tables / relations / ORM models /
 * schema SQL) all follow a save made anywhere: "once I CRUD and save,
 * other tabs should be affected". The literal is repeated in
 * table-data-editor.tsx on purpose (no circular value import). */
export const SQLITE_MUTATED_EVENT = "praxam:sqlite-mutated";

/** The broadcast detail — fileName for display, folder + file slug for
 *  EXACT matching (two folders can hold same-named databases). */
export interface SqliteMutatedDetail {
    fileName: string;
    folderSlug?: string;
    fileSlug?: string;
    /** Origin surface — the workbench's own listener ignores its own
     *  broadcasts (source "workbench") so a save from inside does not
     *  trigger a redundant refetch loop. */
    source?: string;
}

/** Broadcast one mutation of a database file to every open surface. */
function broadcastSqliteMutation(detail: SqliteMutatedDetail): void {
    window.dispatchEvent(new CustomEvent<SqliteMutatedDetail>(SQLITE_MUTATED_EVENT, {detail}));
}

/** Styled tooltip wrapper for the workbench's controls — the native
 *  title attribute never shows on touch devices and reads as a lag on
 *  desktop, so the primary affordances carry the styled card too. */
function Tip({label, children, side = "bottom"}: {label: string; children: React.ReactNode; side?: "top" | "bottom" | "left" | "right"}) {
    return (
        <Tooltip delayDuration={250}>
            <TooltipTrigger asChild>{children}</TooltipTrigger>
            <TooltipContent side={side} sideOffset={4} className="max-w-[300px] text-xs leading-relaxed">{label}</TooltipContent>
        </Tooltip>
    );
}

/** ── ENGINE-AWARE COLUMN TYPE PICKER ────────────────────────────
 * A grouped dropdown of the types the DETECTED engine + version
 * accept (SQLite 3.37+ gains the STRICT set, DuckDB gets its own
 * catalog), with a Custom… escape hatch for arbitrary affinity
 * spellings. Used by the New Table draft rows and the Add Column
 * form — the old free-text inputs accepted typos that only failed
 * at CREATE time. */
function ColumnTypeSelect({
    value,
    onChange,
    groups,
    ariaLabel,
    className,
}: {
    value: string;
    onChange: (type: string) => void;
    groups: DbTypeGroup[];
    ariaLabel: string;
    className?: string;
}) {
    // Custom mode renders a free-text input instead of the list —
    // entered through the "Custom…" item, left by picking any listed
    // type (or clearing the input).
    const [custom, setCustom] = React.useState(false);
    React.useEffect(() => {
        // A value that is no longer in the catalog (hand-typed before,
        // or restored from a stale draft) keeps the custom input.
        if (!custom && value) {
            const known = groups.some((g) => g.types.some((t) => t.name === value));
            if (!known) setCustom(true);
        }
    }, [value, groups, custom]);
    if (custom) {
        return (
            <span className="inline-flex items-center gap-1">
                <input
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder="TEXT"
                    className={cn("rounded border bg-background px-1.5 font-mono text-[11px]", className ?? "h-6 w-24")}
                    aria-label={`${ariaLabel} (custom)`}
                    spellCheck={false}
                />
                <Tip label="Back to the type list.">
                    <button
                        type="button"
                        className="shrink-0 rounded border px-1 py-0.5 text-[9px] text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => {
                            setCustom(false);
                            if (value && !isSafeColumnType(value)) onChange("TEXT");
                        }}
                        aria-label={`${ariaLabel} — back to list`}
                    >
                        List
                    </button>
                </Tip>
            </span>
        );
    }
    const activeHint = groups.flatMap((g) => g.types).find((t) => t.name === value)?.hint;
    return (
        <Select
            value={value}
            onValueChange={(v) => {
                if (v === "__custom__") {
                    setCustom(true);
                    return;
                }
                onChange(v);
            }}
        >
            <Tip label={activeHint ?? "Pick the column type — the list matches this database's engine and version."}>
                <SelectTrigger size="sm" className={cn("gap-1 font-mono text-[11px]", className)} aria-label={ariaLabel}>
                    <SelectValue placeholder="TEXT"/>
                </SelectTrigger>
            </Tip>
            <SelectContent className="max-h-72">
                {groups.map((group) => (
                    <SelectGroup key={group.label}>
                        <SelectLabel className="text-[10px] uppercase tracking-wider">{group.label}</SelectLabel>
                        {group.types.map((t: DbColumnType) => (
                            <SelectItem key={t.name} value={t.name} className="gap-2 text-xs font-mono">
                                <span>{t.name}</span>
                                <span className="text-[10px] font-sans text-muted-foreground">{t.hint}</span>
                            </SelectItem>
                        ))}
                    </SelectGroup>
                ))}
                <SelectGroup>
                    <SelectLabel className="text-[10px] uppercase tracking-wider">Other</SelectLabel>
                    <SelectItem value="__custom__" className="gap-2 text-xs">
                        <span className="italic">Custom…</span>
                        <span className="text-[10px] text-muted-foreground">type any affinity spelling</span>
                    </SelectItem>
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}

function loadHistory(): string[] {
    try {
        const raw = window.localStorage.getItem(HISTORY_KEY);
        return raw ? (JSON.parse(raw) as string[]).slice(0, 30) : [];
    } catch {
        return [];
    }
}

function saveHistory(queries: string[]): void {
    try {
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(queries.slice(0, 30)));
    } catch {
        /* quota — ignore */
    }
}

// ─── ER diagram layout ─────────────────────────────────────────────

/** Base text size of the diagram — the SAME 13px the .sql source
 *  view and every CodeViewSurface render at, so the .db diagram bars
 *  read at the unified code-view size (before the diagram's own zoom
 *  or the viewer's zoom multiplier). */
const DIAGRAM_FONT_PX = 13;
/** Geometry derived from the base font: row height, header height,
 *  paddings and gaps all scale with it. */
const ROW_H = Math.round(DIAGRAM_FONT_PX * 1.85); // 24
const HEAD_H = Math.round(DIAGRAM_FONT_PX * 2.3); // 30
const PAD_X = 10;
const COL_W_GAP = 56;
const ROW_W_GAP = 48;

interface NodeBox {
    table: TableInfo;
    x: number;
    y: number;
    w: number;
    h: number;
    colY: (colName: string) => number | null;
}

/** Deterministic grid layout for the ER diagram. */
function layoutTables(tables: TableInfo[]): { nodes: NodeBox[]; width: number; height: number } {
    const usable = tables.filter((t) => t.type === "table" || t.type === "view");
    const perRow = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(usable.length))));
    // Char width ≈ 0.62em at the diagram font — the box fits the
    // longest name + type pair with the same headroom at any size.
    const charW = DIAGRAM_FONT_PX * 0.62;
    const measure = (t: TableInfo) => {
        const longest =
            Math.max(t.name.length, ...t.columns.map((c) => c.name.length + c.type.length + 4)) + 4;
        return Math.max(190, Math.min(360, Math.round(longest * charW)));
    };
    const nodes: NodeBox[] = [];
    let rowMaxH = 0;
    let x = 16;
    let y = 16;
    let maxX = 16;
    usable.forEach((t, i) => {
        const w = measure(t);
        const h = HEAD_H + t.columns.length * ROW_H + 6;
        // Snapshot THIS node's coordinates — the colY closure must not
        // capture the mutable loop `y` (it keeps growing after row wraps,
        // which used to push FK edge endpoints outside the viewBox and
        // clip every relation line).
        const nodeX = x;
        const nodeY = y;
        const node: NodeBox = {
            table: t,
            x: nodeX,
            y: nodeY,
            w,
            h,
            colY: (colName: string) => {
                const idx = t.columns.findIndex((c) => c.name === colName);
                return idx === -1 ? null : nodeY + HEAD_H + idx * ROW_H + ROW_H / 2;
            },
        };
        nodes.push(node);
        rowMaxH = Math.max(rowMaxH, h);
        maxX = Math.max(maxX, x + w);
        x += w + COL_W_GAP;
        if ((i + 1) % perRow === 0) {
            x = 16;
            y += rowMaxH + ROW_W_GAP;
            rowMaxH = 0;
        }
    });
    // Canvas covers the TALLEST node (the last node's bottom used to
    // define the height, clipping taller table boxes in mixed rows).
    const maxY = nodes.reduce((m, n) => Math.max(m, n.y + n.h), 16);
    return {
        nodes,
        width: maxX + 16,
        height: maxY + 16,
    };
}

/** The schema diagram itself — pure SVG, no external deps.
 *  Exported for the .sql file viewer's schema diagram too
 *  (parseSqlSchema produces compatible TableInfo objects).
 *
 *  Features: zoom + Fit (measured against the SCROLL CONTAINER so
 *  repeated clicks never compound), draggable table nodes (drag any
 *  table to rearrange — Reset layout restores the grid), a table
 *  filter, column-type / row-count toggles, and full COLOR control:
 *  colorize every relation its own color, colorize every table its
 *  own color, unify everything back to the default scheme, or pick
 *  an exact color for any single line / table. */
const EDGE_PALETTE = [
    "#0ea5e9", "#f97316", "#8b5cf6", "#10b981", "#ef4444", "#eab308",
    "#ec4899", "#14b8a6", "#6366f1", "#f43f5e", "#84cc16", "#a855f7",
];
const TABLE_PALETTE = [
    "#10b981", "#0ea5e9", "#f97316", "#8b5cf6", "#ef4444", "#eab308",
    "#ec4899", "#14b8a6", "#6366f1", "#f43f5e", "#84cc16", "#a855f7",
];
const DEFAULT_EDGE_COLOR = "#0ea5e9";
const DEFAULT_TABLE_COLOR = "#10b981";

export function SchemaDiagram({
                                  tables,
                                  onPickTable,
                              }: {
    tables: TableInfo[];
    /** Optional — clicking a table node focuses it in the host UI
     * (the .sql viewer sets a focused chip; the .db viewer simply
     * re-uses the diagram standalone). */
    onPickTable?: (name: string) => void;
}) {
    const [zoom, setZoom] = React.useState(1);
    const [filterText, setFilterText] = React.useState("");
    const [showTypes, setShowTypes] = React.useState(true);
    const [showRows, setShowRows] = React.useState(true);
    const {nodes, width, height} = React.useMemo(() => layoutTables(tables), [tables]);
    const svgRef = React.useRef<SVGSVGElement | null>(null);

    // ── Drag: user-moved table positions override the grid layout.
    const [positions, setPositions] = React.useState<Record<string, { x: number; y: number }>>({});
    const dragRef = React.useRef<{
        name: string;
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        moved: boolean;
    } | null>(null);
    const justDraggedRef = React.useRef(false);

    // ── Color control: per-line / per-table custom picks + the two
    //    one-click schemes (distinct / unified defaults).
    const [lineColorMode, setLineColorMode] = React.useState<"unified" | "distinct">("unified");
    const [tableColorMode, setTableColorMode] = React.useState<"unified" | "distinct">("unified");
    const [customLineColors, setCustomLineColors] = React.useState<Record<string, string>>({});
    const [customTableColors, setCustomTableColors] = React.useState<Record<string, string>>({});
    /** The INLINE color panel toggle (replaces the dropdown — see the
     *  toolbar comment; the panel lives under the toolbar, never in a
     *  menu, so the OS color picker cannot close it mid-pick). */
    const [colorsPanelOpen, setColorsPanelOpen] = React.useState(false);

    /** The grid layout with the dragged overrides applied (the
     * FK edges, the canvas bounds and the colY closures all follow the
     * FINAL positions so relations track a dragged table). */
    const positionedNodes = React.useMemo(() => {
        return nodes.map((n) => {
            const p = positions[n.table.name];
            if (!p) return n;
            return {
                ...n,
                x: p.x,
                y: p.y,
                colY: (colName: string) => {
                    const idx = n.table.columns.findIndex((c) => c.name === colName);
                    return idx === -1 ? null : p.y + HEAD_H + idx * ROW_H + ROW_H / 2;
                },
            };
        });
    }, [nodes, positions]);
    // The canvas always covers dragged nodes too (a table dragged to the
    // far right must never clip outside the viewBox).
    const canvasW = Math.max(width, ...positionedNodes.map((n) => n.x + n.w + 16));
    const canvasH = Math.max(height, ...positionedNodes.map((n) => n.y + n.h + 16));

    const fkEdges = React.useMemo(() => {
        const edges: Array<{
            id: string;
            path: string;
            label: string;
            selfLoop: boolean;
        }> = [];
        const byName = new Map(positionedNodes.map((n) => [n.table.name, n]));
        for (const node of positionedNodes) {
            for (const fk of node.table.fks ?? []) {
                const target = byName.get(fk.table);
                if (!target) continue;
                const sy = node.colY(fk.from) ?? node.y + HEAD_H / 2;
                const ty = target.colY(fk.to) ?? target.colY("id") ?? target.y + HEAD_H / 2;
                let path: string;
                if (target === node) {
                    // Self-reference: loop around the right side.
                    const rx = node.x + node.w;
                    path = `M ${rx - 2} ${sy} C ${rx + 46} ${sy}, ${rx + 46} ${ty}, ${rx - 2} ${ty}`;
                } else {
                    const sourceRight = node.x + node.w / 2 < target.x + target.w / 2;
                    const sx = sourceRight ? node.x + node.w : node.x;
                    const tx = sourceRight ? target.x : target.x + target.w;
                    const mid = (sx + tx) / 2;
                    path = `M ${sx} ${sy} C ${mid} ${sy}, ${mid} ${ty}, ${tx} ${ty}`;
                }
                edges.push({
                    id: `${node.table.name}.${fk.from}->${fk.table}.${fk.to}`,
                    path,
                    label: fk.from === fk.to ? fk.from : `${fk.from} → ${fk.to}`,
                    selfLoop: target === node,
                });
            }
        }
        return edges;
    }, [positionedNodes]);

    /** Fit measures the SCROLL CONTAINER (the visible viewport), never
     *  the scaled SVG itself — the old fit measured its own zoomed
     *  width, so every click shaved 8/width off the zoom and repeated
     *  clicks kept shrinking the diagram. Width always binds; height is
     *  only considered when the container has REAL extra room (in some
     *  layouts the container's height is driven by the scaled svg
     *  itself — fitting against it compounded the shrink). The clamp
     *  matches Zoom In (0.3–2.0). */
    const fit = () => {
        const svg = svgRef.current;
        if (!svg) return;
        const container = svg.parentElement;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const availW = Math.max(80, rect.width - 16);
        let scale = availW / canvasW;
        if (rect.height > canvasH * zoom + 8) {
            scale = Math.min(scale, (rect.height - 16) / canvasH);
        }
        scale = Math.min(2, Math.max(0.3, scale));
        setZoom(Math.round(scale * 100) / 100);
    };

    const exportSvg = () => {
        const svg = svgRef.current;
        if (!svg) return;
        const clone = svg.cloneNode(true) as SVGSVGElement;
        clone.setAttribute("width", String(canvasW));
        clone.setAttribute("height", String(canvasH));
        const xml = new XMLSerializer().serializeToString(clone);
        const blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${xml}`], {
            type: "image/svg+xml",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "schema-diagram.svg";
        a.click();
        URL.revokeObjectURL(url);
    };

    // ── Drag handlers (pointer events with capture; a <4px move stays a
    //    click so picking a table still works).
    const pointerToSvg = (clientX: number, clientY: number) => {
        const svg = svgRef.current;
        if (!svg) return null;
        const rect = svg.getBoundingClientRect();
        return {x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom};
    };
    const onNodePointerDown = (e: React.PointerEvent<SVGGElement>, n: NodeBox) => {
        if (e.button !== 0) return;
        const p = pointerToSvg(e.clientX, e.clientY);
        if (!p) return;
        dragRef.current = {name: n.table.name, startX: p.x, startY: p.y, origX: n.x, origY: n.y, moved: false};
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
            /* capture is best-effort */
        }
    };
    const onNodePointerMove = (e: React.PointerEvent<SVGGElement>) => {
        const d = dragRef.current;
        if (!d) return;
        const p = pointerToSvg(e.clientX, e.clientY);
        if (!p) return;
        const dx = p.x - d.startX;
        const dy = p.y - d.startY;
        if (!d.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        d.moved = true;
        justDraggedRef.current = true;
        setPositions((prev) => ({
            ...prev,
            [d.name]: {x: Math.max(0, d.origX + dx), y: Math.max(0, d.origY + dy)},
        }));
    };
    const onNodePointerUp = (e: React.PointerEvent<SVGGElement>) => {
        if (!dragRef.current) return;
        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
            /* release is best-effort */
        }
        dragRef.current = null;
        // Reset AFTER the click event that follows pointerup, so a drag
        // never double-triggers the table-pick action.
        window.setTimeout(() => {
            justDraggedRef.current = false;
        }, 0);
    };

    const effectiveEdgeColor = (edgeId: string, index: number) =>
        customLineColors[edgeId] ??
        (lineColorMode === "distinct" ? EDGE_PALETTE[index % EDGE_PALETTE.length] : DEFAULT_EDGE_COLOR);
    const effectiveTableColor = (name: string, index: number) =>
        customTableColors[name] ??
        (tableColorMode === "distinct" ? TABLE_PALETTE[index % TABLE_PALETTE.length] : DEFAULT_TABLE_COLOR);

    // The filter — a table matches when its name OR any column name
    // contains the text (case-insensitive). Non-matching tables dim to
    // 25% (layout stays stable — nothing re-flows).
    const needle = filterText.trim().toLowerCase();
    const tablesByName = React.useMemo(
        () => new Map(tables.map((t) => [t.name, t])),
        [tables]
    );
    const tableMatches = (t: TableInfo) => {
        if (!needle) return true;
        if (t.name.toLowerCase().includes(needle)) return true;
        return t.columns.some((c) => c.name.toLowerCase().includes(needle));
    };
    const matchCount = needle ? positionedNodes.filter((n) => tableMatches(n.table)).length : positionedNodes.length;

    if (nodes.length === 0) {
        return (
            <p className="text-xs text-muted-foreground p-4">
                No tables in this database — the diagram appears once tables exist.
            </p>
        );
    }

    const optionToggle = (
        activeState: boolean,
        onToggle: () => void,
        label: string,
        title: string,
    ) => (
        <button
            type="button"
            onClick={onToggle}
            aria-pressed={activeState}
            title={title}
            className={cn(
                "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors",
                activeState
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
        >
            <Eye className="size-3"/>
            {label}
        </button>
    );

    return (
        <div className="flex flex-col min-h-0 flex-1">
            {/* the redesigned toolbar — a padded header bar with a
          hairline underneath. Nothing touches the upper border of the
          view any more (the old row had pb-2 only and the buttons +
          legend rode the very top edge). */}
            <div className="flex flex-wrap items-center gap-1.5 border-b bg-muted/20 px-2.5 py-2 shrink-0">
                <Button variant="outline" size="sm" className="h-7 gap-1 text-xs"
                        onClick={() => setZoom((z) => Math.max(0.3, Math.round((z - 0.1) * 10) / 10))} title="Zoom out"
                        aria-label="Zoom out">
                    <ZoomOut className="size-3"/>
                </Button>
                <span className="text-[11px] tabular-nums text-muted-foreground w-12 text-center">
          {Math.round(zoom * 100)}%
        </span>
                <Button variant="outline" size="sm" className="h-7 gap-1 text-xs"
                        onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.1) * 10) / 10))} title="Zoom in"
                        aria-label="Zoom in">
                    <ZoomIn className="size-3"/>
                </Button>
                <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={fit}
                        title="Fit the whole diagram into the visible area (both axes)">
                    <Maximize2 className="size-3"/> Fit
                </Button>
                <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={exportSvg}
                        title="Download the diagram as an .svg file">
                    <Download className="size-3"/> Export SVG
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 text-xs"
                    onClick={() => setPositions({})}
                    disabled={Object.keys(positions).length === 0}
                    title="Restore the automatic grid layout (clears every dragged table position)"
                >
                    <RotateCcw className="size-3"/> Reset layout
                </Button>
                {/* ── Colors — an INLINE, collapsible color panel. The old
            design nested <input type="color"> inside Radix dropdown
            items: the OS color picker steals focus, Radix closes the
            menu on focus-outside, and the aborting native picker made
            BOTH "Table colors…" and "Relation colors…" feel dead.
            Native inputs in a plain panel never fight the menu — every
            pick applies live. */}
                <Button
                    variant={colorsPanelOpen ? "default" : "outline"}
                    size="sm"
                    className="h-7 gap-1 text-xs"
                    onClick={() => setColorsPanelOpen((v) => !v)}
                    aria-pressed={colorsPanelOpen}
                    title="Open the color panel — one-click schemes plus an exact color for any single table or relation line"
                >
                    <Palette className="size-3"/> Colors
                </Button>
                {/* Options: filter + column types + row counts */}
                <label className="ml-auto flex items-center gap-1.5"
                       title="Filter tables by name or column — non-matching tables dim">
                    <Search className="size-3 text-muted-foreground"/>
                    <input
                        value={filterText}
                        onChange={(e) => setFilterText(e.target.value)}
                        placeholder="filter tables…"
                        aria-label="Filter tables in the diagram"
                        className="h-7 w-36 rounded-md border bg-background px-2 text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    />
                </label>
                {optionToggle(showTypes, () => setShowTypes((v) => !v), "Types", "Show or hide the column type column (INTEGER, TEXT, …) inside each table node")}
                {optionToggle(showRows, () => setShowRows((v) => !v), "Rows", "Show or hide the row-count label in each table header")}
            </div>
            {colorsPanelOpen && (
                <div className="border-b bg-muted/10 px-2.5 py-2 shrink-0" data-testid="schema-color-panel">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-6 gap-1 text-[10px]"
                            onClick={() => {
                                setLineColorMode("distinct");
                                setCustomLineColors({});
                            }}
                            title="Every foreign-key relation gets its own color"
                        >
                            <Link2 className="size-3" style={{color: EDGE_PALETTE[1]}}/> Colorize Relations
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-6 gap-1 text-[10px]"
                            onClick={() => {
                                setTableColorMode("distinct");
                                setCustomTableColors({});
                            }}
                            title="Every table header gets its own color"
                        >
                            <Table2 className="size-3" style={{color: TABLE_PALETTE[1]}}/> Colorize Tables
                        </Button>
                        <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 gap-1 text-[10px]"
                            onClick={() => {
                                setLineColorMode("unified");
                                setTableColorMode("unified");
                                setCustomLineColors({});
                                setCustomTableColors({});
                            }}
                            title="Back to the default scheme — one color for all relations, one for all tables"
                        >
                            <Palette className="size-3 text-muted-foreground"/> Unify Colors
                        </Button>
                        <span className="text-[10px] text-muted-foreground">picks apply live · drag a swatch for the OS picker</span>
                    </div>
                    <div className="mt-1.5 grid gap-2 lg:grid-cols-2">
                        {/* Per-table custom colors */}
                        <div className="rounded-md border bg-background p-1.5">
                            <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Table
                                Colors</p>
                            <div className="max-h-44 overflow-y-auto space-y-0.5 pr-1">
                                {positionedNodes.map((n) => (
                                    <label key={n.table.name}
                                           className="flex items-center gap-1.5 text-[11px] rounded px-1 py-0.5 hover:bg-muted/50">
                                        <input
                                            type="color"
                                            aria-label={`Color for table ${n.table.name}`}
                                            value={customTableColors[n.table.name] ?? effectiveTableColor(n.table.name, positionedNodes.indexOf(n))}
                                            onChange={(e) => setCustomTableColors((prev) => ({
                                                ...prev,
                                                [n.table.name]: e.target.value
                                            }))}
                                            className="h-5 w-8 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0.5"
                                        />
                                        <span className="flex-1 truncate">{n.table.name}</span>
                                        {customTableColors[n.table.name] && (
                                            <button
                                                type="button"
                                                className="text-[10px] text-muted-foreground hover:text-foreground"
                                                onClick={() =>
                                                    setCustomTableColors((prev) => {
                                                        const next = {...prev};
                                                        delete next[n.table.name];
                                                        return next;
                                                    })
                                                }
                                                title="Back to the scheme color"
                                            >
                                                Reset
                                            </button>
                                        )}
                                    </label>
                                ))}
                            </div>
                        </div>
                        {/* Per-relation custom colors */}
                        <div className="rounded-md border bg-background p-1.5">
                            <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Relation
                                Colors</p>
                            {fkEdges.length > 0 ? (
                                <div className="max-h-44 overflow-y-auto space-y-0.5 pr-1">
                                    {fkEdges.map((e, idx) => (
                                        <label key={e.id}
                                               className="flex items-center gap-1.5 text-[11px] rounded px-1 py-0.5 hover:bg-muted/50">
                                            <input
                                                type="color"
                                                aria-label={`Color for relation ${e.label}`}
                                                value={customLineColors[e.id] ?? effectiveEdgeColor(e.id, idx)}
                                                onChange={(ev) => setCustomLineColors((prev) => ({
                                                    ...prev,
                                                    [e.id]: ev.target.value
                                                }))}
                                                className="h-5 w-8 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0.5"
                                            />
                                            <span className="flex-1 truncate" title={e.id}>{e.label}</span>
                                            {customLineColors[e.id] && (
                                                <button
                                                    type="button"
                                                    className="text-[10px] text-muted-foreground hover:text-foreground"
                                                    onClick={() =>
                                                        setCustomLineColors((prev) => {
                                                            const next = {...prev};
                                                            delete next[e.id];
                                                            return next;
                                                        })
                                                    }
                                                    title="Back to the scheme color"
                                                >
                                                    Reset
                                                </button>
                                            )}
                                        </label>
                                    ))}
                                </div>
                            ) : (
                                <p className="px-1 py-2 text-[10px] text-muted-foreground italic">No foreign-key
                                    relations in this schema.</p>
                            )}
                        </div>
                    </div>
                </div>
            )}
            {/* the legend row — its own padded line under the
          toolbar (it used to share the crowded first row). */}
            <div
                className="flex items-center gap-3 px-2.5 py-1.5 text-[11px] text-muted-foreground border-b bg-muted/10 shrink-0">
        <span className="flex items-center gap-1">
          <KeyRound className="size-3 text-amber-500"/> primary key
        </span>
                <span className="flex items-center gap-1">
          <Link2 className="size-3"
                 style={{color: lineColorMode === "distinct" || Object.keys(customLineColors).length > 0 ? EDGE_PALETTE[0] : DEFAULT_EDGE_COLOR}}/>
          foreign key{lineColorMode === "distinct" ? " (each relation its own color)" : ""}
        </span>
                <span className="flex items-center gap-1">
          <GripHorizontal className="size-3"/> drag a table to rearrange
        </span>
                {needle && (
                    <span className="ml-auto text-[10px]">
            {matchCount}/{positionedNodes.length} table{positionedNodes.length === 1 ? "" : "s"} match &ldquo;{filterText.trim()}&rdquo;
          </span>
                )}
            </div>
            <div className="m-2 mt-3 rounded-md border flex-1 min-h-[280px] overflow-auto bg-muted/20">
                <svg
                    ref={svgRef}
                    width={canvasW * zoom}
                    height={canvasH * zoom}
                    viewBox={`0 0 ${canvasW} ${canvasH}`}
                    className="block"
                    role="img"
                    aria-label="Database schema diagram"
                >
                    {/* FK edges UNDER the nodes — each edge carries its EFFECTIVE
              color (a custom pick, the distinct palette, or the unified
              default) as a plain attribute so the .svg export keeps it.
              Edges dim with their endpoints when the filter is active. */}
                    <g>
                        {fkEdges.map((e, idx) => {
                            const color = effectiveEdgeColor(e.id, idx);
                            const [left, right] = e.id.split("->");
                            const srcName = left.split(".")[0];
                            const tgtName = right.split(".")[0];
                            const srcTable = tablesByName.get(srcName);
                            const tgtTable = tablesByName.get(tgtName);
                            const endpointDimmed =
                                !!needle &&
                                (!srcTable || !tgtTable || !tableMatches(srcTable) || !tableMatches(tgtTable));
                            return (
                                <g key={e.id} style={{opacity: endpointDimmed ? 0.2 : 1}}>
                                    <path
                                        d={e.path}
                                        fill="none"
                                        stroke={color}
                                        strokeWidth={1.4}
                                    />
                                    <circle
                                        cx={e.path.split(" ")[1]}
                                        cy={e.path.split(" ")[2]}
                                        r={3}
                                        fill={color}
                                    />
                                </g>
                            );
                        })}
                    </g>
                    {/* Table nodes — DRAGGABLE: grab anywhere on a node and move
              it; the relation lines follow. The name click still loads
              the table's rows (a real drag never triggers the pick). */}
                    {positionedNodes.map((n) => {
                        const idx = positionedNodes.indexOf(n);
                        const color = effectiveTableColor(n.table.name, idx);
                        return (
                            <g
                                key={n.table.name}
                                transform={`translate(${n.x}, ${n.y})`}
                                style={{
                                    opacity: needle && !tableMatches(n.table) ? 0.25 : 1,
                                    cursor: "grab",
                                }}
                                onPointerDown={(e) => onNodePointerDown(e, n)}
                                onPointerMove={onNodePointerMove}
                                onPointerUp={onNodePointerUp}
                                onPointerCancel={onNodePointerUp}
                            >
                                <rect
                                    width={n.w}
                                    height={n.h}
                                    rx={6}
                                    className="fill-background stroke-border"
                                    strokeWidth={1.2}
                                />
                                <rect
                                    width={n.w}
                                    height={HEAD_H}
                                    rx={6}
                                    fill={color}
                                    fillOpacity={0.18}
                                />
                                <rect
                                    y={HEAD_H - 6}
                                    width={n.w}
                                    height={6}
                                    fill={color}
                                    fillOpacity={0.18}
                                />
                                <text
                                    x={PAD_X}
                                    y={HEAD_H - 10}
                                    className="fill-foreground font-semibold cursor-pointer"
                                    style={{fontSize: DIAGRAM_FONT_PX}}
                                    onClick={() => {
                                        if (justDraggedRef.current) return;
                                        onPickTable?.(n.table.name);
                                    }}
                                >
                                    {n.table.name}
                                </text>
                                {showRows && n.table.rows !== null && (
                                    <text
                                        x={n.w - PAD_X}
                                        y={HEAD_H - 10}
                                        textAnchor="end"
                                        className="fill-muted-foreground"
                                        style={{fontSize: Math.round(DIAGRAM_FONT_PX * 0.88)}}
                                    >
                                        {n.table.rows} rows
                                    </text>
                                )}
                                {n.table.columns.map((c, i) => {
                                    const y = HEAD_H + i * ROW_H;
                                    return (
                                        <g key={c.name}>
                                            <text x={PAD_X} y={y + Math.round(ROW_H * 0.68)} className="fill-foreground"
                                                  style={{fontSize: DIAGRAM_FONT_PX}}>
                                                {c.pk ? "🔑 " : ""}
                                                {c.name}
                                            </text>
                                            {showTypes && (
                                                <text
                                                    x={n.w - PAD_X}
                                                    y={y + Math.round(ROW_H * 0.68)}
                                                    textAnchor="end"
                                                    className="fill-muted-foreground"
                                                    style={{
                                                        fontSize: Math.round(DIAGRAM_FONT_PX * 0.88),
                                                        fontStyle: "italic"
                                                    }}
                                                >
                                                    {c.type}
                                                </text>
                                            )}
                                        </g>
                                    );
                                })}
                            </g>
                        );
                    })}
                </svg>
            </div>
        </div>
    );
}

export function SqliteWorkbench({open, onOpenChange, folderSlug, fileSlug, fileName, initialTable, initialView, initialWriteMode}: SqliteWorkbenchProps) {
    const {toast} = useToast();
    const [tables, setTables] = React.useState<TableInfo[] | null>(null);
    /** Section 6,— the schema tree's index list + the
     *  write-mode toggle (default OFF, persisted per-browser). */
    const [indexes, setIndexes] = React.useState<IndexInfo[] | null>(null);
    const [writeMode, setWriteMode] = React.useState(false);
    /* ── ENGINE IDENTITY — reported by the schema GET (sqlite + the
     *  runtime's version). Drives the column-type catalogs of the
     *  schema editor (STRICT types need 3.37+) and the header badge
     *  so the user always sees WHICH engine version edits target. */
    const [engineVersion, setEngineVersion] = React.useState<string | null>(null);
    /** Bumped after a successful write-mode mutation → re-fetch the
     *  schema (a CREATE/DROP changes the tree). */
    const [schemaNonce, setSchemaNonce] = React.useState(0);
    /** Bumped after a write-mode mutation ran in THIS workbench's SQL
     *  editor → the Data view's grid reloads its rows (see TableDataEditor's
     *  refreshSignal prop), so a DDL / INSERT / UPDATE / DELETE typed in
     *  SQL shows up in the GUI view without a manual reload. */
    const [dataNonce, setDataNonce] = React.useState(0);
    const [schemaError, setSchemaError] = React.useState<string | null>(null);
    const [sql, setSql] = React.useState("SELECT name, type FROM sqlite_master ORDER BY name");
    const [result, setResult] = React.useState<QueryResult | null>(null);
    const [queryError, setQueryError] = React.useState<string | null>(null);
    const [busy, setBusy] = React.useState(false);
    /** The NL→SQL row's explanation hint (dismissible; cleared on a
     *  database switch + whenever a new question replaces the editor). */
    const [nlHint, setNlHint] = React.useState<string | null>(null);
    const [history, setHistory] = React.useState<string[]>([]);
    const [savedQueries, setSavedQueries] = React.useState<Array<{ label: string; sql: string }>>([]);
    /* ── View mode: the SQL editor, the ER diagram or the DATA view
     * (the GUI CRUD grid). An initialTable from the host's "Browse
     * data" button opens straight on the Data view. */
    const [view, setView] = React.useState<"sql" | "diagram" | "data" | "schema">(
        initialTable && initialView !== "schema" ? "data" : initialView === "schema" ? "schema" : "sql"
    );
    const [dataTable, setDataTable] = React.useState<string | null>(initialTable ?? null);
    /** The table the SCHEMA EDITOR is focused on ("Structure ▸" from the
     *  viewer, or a table card click inside the workbench). */
    const [schemaTable, setSchemaTable] = React.useState<string | null>(initialView === "schema" ? (initialTable ?? null) : null);

    // Follow a NEW initialTable from the host — the viewer's Browse
    // button can re-target an already-mounted workbench onto another
    // table (the useState initializers above only run on mount).
    React.useEffect(() => {
        if (initialTable) {
            if (initialView === "schema") {
                setSchemaTable(initialTable);
                setView("schema");
            } else {
                setDataTable(initialTable);
                setView("data");
            }
        }
    }, [initialTable, initialView]);

    /* ── Cross-surface refresh: when ANOTHER surface mutates this same
     *  database file (the inline viewer, a future writer), bump the
     *  schema + data nonces so EVERY view of this workbench (schema
     *  tree, diagram, Data grid, schema editor) refetches — "once I
     *  CRUD and save, other tabs should be affected". Broadcasts with
     *  source "workbench" (this dialog's own saves) are ignored: those
     *  already bumped the nonces at the call site. */
    React.useEffect(() => {
        if (!open) return;
        const onExternalMutation = (e: Event) => {
            const detail = (e as CustomEvent<SqliteMutatedDetail>).detail;
            if (!detail || detail.source === "workbench") return;
            if ((detail.folderSlug !== undefined || detail.fileSlug !== undefined) && (detail.folderSlug !== folderSlug || detail.fileSlug !== fileSlug)) {
                return;
            }
            setSchemaNonce((n) => n + 1);
            setDataNonce((n) => n + 1);
        };
        window.addEventListener(SQLITE_MUTATED_EVENT, onExternalMutation);
        return () => window.removeEventListener(SQLITE_MUTATED_EVENT, onExternalMutation);
    }, [open, folderSlug, fileSlug]);

    React.useEffect(() => {
        if (open) {
            setHistory(loadHistory());
            try {
                const raw = window.localStorage.getItem(`${HISTORY_KEY}:saved`);
                setSavedQueries(raw ? (JSON.parse(raw) as Array<{ label: string; sql: string }>) : []);
            } catch {
                setSavedQueries([]);
            }
            // WRITE MODE — defaults OFF, remembered per-browser. Off = the
            // server keeps the read-only URI and SQLite itself refuses
            // mutations. The viewer's "Edit database" button pins it ON
            // for this open (and remembers the choice, like the toggle).
            if (initialWriteMode) {
                setWriteMode(true);
                try {
                    window.localStorage.setItem(WRITE_KEY, "1");
                } catch {
                    /* quota — session-only then */
                }
                toast({
                    title: "Write mode ON",
                    description: "The database opened in edit mode — every statement executes for real. Turn it off with the toggle above.",
                    variant: "warning",
                });
            } else {
                try {
                    setWriteMode(window.localStorage.getItem(WRITE_KEY) === "1");
                } catch {
                    setWriteMode(false);
                }
            }
        }
    }, [open, initialWriteMode, toast]);

    const toggleWriteMode = (on: boolean) => {
        setWriteMode(on);
        try {
            window.localStorage.setItem(WRITE_KEY, on ? "1" : "0");
        } catch {
            /* quota — session-only then */
        }
        toast({
            title: on ? "Write mode ON" : "Write mode off",
            description: on
                ? "INSERT / UPDATE / DELETE / CREATE / ALTER / DROP now execute for real against this database."
                : "Queries are read-only again (SELECT / PRAGMA / EXPLAIN).",
            variant: on ? "warning" : "default",
        });
    };

    // Load the schema whenever the target database changes (or after a
    // write-mode mutation bumped the nonce).
    React.useEffect(() => {
        if (!open) return;
        let cancelled = false;
        setTables(null);
        setIndexes(null);
        setEngineVersion(null);
        setSchemaError(null);
        setNlHint(null);
        void (async () => {
            try {
                const res = await fetch(
                    `/api/sqlite-query?folder=${encodeURIComponent(folderSlug)}&file=${encodeURIComponent(fileSlug)}${interpreterQuery()}`
                );
                const json = await res.json();
                if (cancelled) return;
                if (!res.ok || !json.ok) {
                    setSchemaError(json.error ?? `HTTP ${res.status}`);
                    setTables([]);
                } else if (!Array.isArray(json.tables)) {
                    // Defensive: an ok response WITHOUT the table list would
                    // leave every view silently empty — surface it instead.
                    setSchemaError("The schema response carried no table list.");
                    setTables([]);
                } else {
                    setTables(json.tables as TableInfo[]);
                    setIndexes(Array.isArray(json.indexes) ? (json.indexes as IndexInfo[]) : []);
                    // The engine version the schema read reported (null when
                    // an older server omitted it — the catalogs fall back).
                    setEngineVersion(typeof json.engineVersion === "string" ? json.engineVersion : null);
                }
            } catch (err) {
                if (!cancelled) setSchemaError((err as Error).message);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [open, folderSlug, fileSlug, schemaNonce]);

    /* The engine-keyed column-type catalog — SQLite types gated by the
     * DETECTED version (STRICT needs 3.37+). Memoized so the schema
     * editor's rows share one list. */
    const typeGroups = React.useMemo(() => columnTypeCatalog("sqlite", engineVersion), [engineVersion]);

    /** Schema summary for the NL→SQL prompt — every table + view with its
     *  typed columns and approximate row count, the same facts the schema
     *  tree shows. */
    const nl2sqlTables = React.useMemo(() => {
        if (!tables || tables.length === 0) return undefined;
        return tables
            .map(
                (t) =>
                    `${t.name}(${t.columns.map((c) => `${c.name}${c.type ? ` ${c.type}` : ""}`).join(", ")})${
                        t.rows != null ? ` -- ~${t.rows.toLocaleString()} rows` : ""
                    }`
            )
            .join("\n");
    }, [tables]);

    const runQuery = async (text?: string) => {
        const statement = (text ?? sql).trim();
        if (!statement) return;
        setBusy(true);
        setQueryError(null);
        setResult(null);
        try {
            const res = await fetch("/api/sqlite-query", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    folder: folderSlug,
                    file: fileSlug,
                    sql: statement,
                    // selected-env passthrough.
                    interpreter: configuredInterpreter(),
                    // WRITE MODE only true when the user turned the
                    //  toggle ON — the route then drops mode=ro.
                    write: writeMode === true,
                }),
            });
            const json = await res.json();
            if (!res.ok || !json.ok) {
                setQueryError(json.error ?? `HTTP ${res.status}`);
            } else {
                setResult({
                    columns: json.columns ?? [],
                    rows: json.rows ?? [],
                    truncated: json.truncated,
                    changes: json.changes
                });
                const next = [statement, ...history.filter((q) => q !== statement)].slice(0, 30);
                setHistory(next);
                saveHistory(next);
                // A successful write-mode MUTATION (no result columns → it was
                //  INSERT/UPDATE/DELETE/DDL) refreshes the schema tree — new
                //  tables/columns appear immediately — reloads the Data view's
                //  rows, and broadcasts to every other surface of this file
                //  (the inline viewer's tabs) so they refetch too.
                // Mutation detection: DDL/DML verbs, OR a statement that
                // returned no columns — the verb test catches INSERT …
                // RETURNING / DELETE … RETURNING, which DO return result
                // columns but still mutate the database.
                const mutationVerb = /^\s*(INSERT|REPLACE|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|VACUUM|REINDEX)\b/i.test(statement);
                if (writeMode && (mutationVerb || (json.columns ?? []).length === 0)) {
                    setSchemaNonce((n) => n + 1);
                    setDataNonce((n) => n + 1);
                    broadcastSqliteMutation({fileName, folderSlug, fileSlug, source: "workbench"});
                }
            }
        } catch (err) {
            setQueryError((err as Error).message);
        } finally {
            setBusy(false);
        }
    };

    const persistSaved = (list: Array<{ label: string; sql: string }>) => {
        setSavedQueries(list);
        try {
            window.localStorage.setItem(`${HISTORY_KEY}:saved`, JSON.stringify(list.slice(0, 50)));
        } catch {
            /* quota — ignore */
        }
    };

    /* ── The GUI SCHEMA EDITOR's write path — one helper for every
     * schema mutation (CREATE / DROP / RENAME TABLE, ADD / RENAME /
     * DROP COLUMN). Refuses to run while write mode is off (asks the
     * user through the same toggle first), runs the statement through
     * the write-mode connection, and on success refreshes the schema
     * tree + the Data view and broadcasts the mutation so EVERY other
     * surface of this file (the inline .db viewer's tabs) refetches. */
    const runSchemaWrite = async (sql: string, title: string): Promise<boolean> => {
        if (!writeMode) {
            toast({
                title: "Write mode is off",
                description: "Turn on write mode (the toggle above) to edit the schema — schema edits are real DDL.",
                variant: "warning",
            });
            return false;
        }
        setBusy(true);
        try {
            const res = await fetch("/api/sqlite-query", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    folder: folderSlug,
                    file: fileSlug,
                    sql,
                    interpreter: configuredInterpreter(),
                    write: true,
                }),
            });
            const json = await res.json();
            if (!res.ok || !json.ok) {
                toast({
                    title: `${title} failed`,
                    description: json.error ?? `HTTP ${res.status}`,
                    variant: "destructive",
                });
                return false;
            }
            // Same refresh + broadcast as the SQL view's mutations.
            setSchemaNonce((n) => n + 1);
            setDataNonce((n) => n + 1);
            broadcastSqliteMutation({fileName, folderSlug, fileSlug, source: "workbench"});
            return true;
        } catch (err) {
            toast({
                title: `${title} failed`,
                description: (err as Error).message,
                variant: "destructive",
            });
            return false;
        } finally {
            setBusy(false);
        }
    };

    const pickTable = (name: string) => {
        // Picking a table now opens the GUI DATA view on it (browsing
        // and editing in one place); the SQL query loads alongside as a
        // one-click shortcut for the SQL view.
        setDataTable(name);
        setView("data");
        setSql(`SELECT * FROM "${name}" LIMIT 100`);
        toast({
            title: "Data view",
            description: `Browsing ${name} — edit cells inline, add or delete rows, then Save changes.`,
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <ResizableDialogContent id="sqlite-workbench" defaultW={1180} defaultH={740}
                                    className="overflow-hidden flex flex-col">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Database className="size-4 text-emerald-500"/>
                        SQL Workbench — {fileName}
                        {/* The ENGINE badge — which engine + version every
                            statement runs against (drives the type
                            catalogs too, e.g. STRICT needs 3.37+). */}
                        <Badge variant="outline" className="text-[10px] font-mono gap-1"
                               title={`Statements run on ${dbEngineLabel("sqlite")}${engineVersion ? ` ${engineVersion}` : ""} — the column-type lists in the schema editor match this engine version.`}>
                            {dbEngineLabel("sqlite")}{engineVersion ? ` ${engineVersion}` : ""}
                        </Badge>
                    </DialogTitle>
                    <DialogDescription className="flex flex-wrap items-center gap-2">
                        {writeMode
                            ? "Write mode is ON — every statement executes for real (INSERT / UPDATE / DELETE / CREATE / ALTER / DROP included)."
                            : "Read-only queries against the project database (SELECT / PRAGMA / EXPLAIN). Writes are refused by the read-only connection."}
                        {/* ── WRITE-MODE TOGGLE — defaults OFF, remembered
             *  per-browser; ON drops the server-side mode=ro guard. */}
                        <Tip
                            label={writeMode
                                ? "Write mode is ON — click to turn it off and re-enable the read-only connection."
                                : "Turn on write mode to allow INSERT / UPDATE / DELETE / CREATE / ALTER / DROP — the database file opens without the read-only guard."}
                        >
                            <label
                                className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-medium cursor-pointer select-none"
                            >
                                <input
                                    type="checkbox"
                                    checked={writeMode}
                                    onChange={(e) => toggleWriteMode(e.target.checked)}
                                    className="size-3 accent-red-500"
                                    aria-label="Write mode — allow modifying statements"
                                />
                                <span className={writeMode ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}>
                Write mode {writeMode ? "· ON" : "· off"}
              </span>
                            </label>
                        </Tip>
                    </DialogDescription>
                </DialogHeader>

                {/* View switcher — padded clear of the description above and
            the schema/query workspace below so the buttons never touch
            either block. Each button carries a styled tooltip (the
            native title stays as the touch fallback). */}
                <div className="flex items-center gap-1.5 shrink-0 pt-2 pb-3">
                    <Tip label="The SQL editor — free statements against the database, results grid below, history + saved queries (Ctrl+↵ runs).">
                        <Button
                            variant={view === "sql" ? "default" : "outline"}
                            size="sm"
                            className="h-7 gap-1.5 text-xs"
                            onClick={() => setView("sql")}
                        >
                            <Table2 className="size-3.5"/> SQL query
                        </Button>
                    </Tip>
                    <Tip label="The ER diagram — tables as nodes, primary keys keyed, foreign-key links drawn as curves; zoom, pan and SVG export.">
                        <Button
                            variant={view === "diagram" ? "default" : "outline"}
                            size="sm"
                            className="h-7 gap-1.5 text-xs"
                            onClick={() => setView("diagram")}
                        >
                            <Network className="size-3.5"/> Schema diagram
                        </Button>
                    </Tip>
                    {/* ── The DATA view — GUI CRUD over the table rows
                        (inline cell edits, add / delete rows, save as
                        real SQL) plus the table's DDL one toggle away. */}
                    <Tip label="Browse and edit table rows in a grid — changes compile to real SQL (write mode required to save).">
                        <Button
                            variant={view === "data" ? "default" : "outline"}
                            size="sm"
                            className="h-7 gap-1.5 text-xs"
                            onClick={() => setView("data")}
                        >
                            <Database className="size-3.5"/> Data
                        </Button>
                    </Tip>
                    {/* ── The SCHEMA EDITOR view — GUI CRUD over the schema
                        itself: create / rename / drop tables and add /
                        rename / drop columns, compiled to real DDL (write
                        mode required, like every mutation here). */}
                    <Tip label="Create / rename / drop tables and add / rename / drop columns in a visual editor — compiled to real DDL (write mode required).">
                        <Button
                            variant={view === "schema" ? "default" : "outline"}
                            size="sm"
                            className="h-7 gap-1.5 text-xs"
                            onClick={() => setView("schema")}
                        >
                            <PenLine className="size-3.5"/> Schema edit
                        </Button>
                    </Tip>
                    {view === "diagram" && tables && (
                        <Badge variant="secondary" className="text-[10px]">
                            {tables.filter((t) => t.type === "table").length} tables ·{" "}
                            {(tables ?? []).reduce((n, t) => n + (t.fks?.length ?? 0), 0)} relations
                        </Badge>
                    )}
                </div>

                {view === "diagram" ? (
                    <div className="flex flex-col min-h-0 flex-1 pt-1">
                        {schemaError && (
                            <p className="text-xs text-red-600 dark:text-red-400 mb-2">{schemaError}</p>
                        )}
                        {tables === null && !schemaError ? (
                            /* Diagram-shaped skeleton — node blocks with
                             * header + column bars, matching the ER layout
                             * the loaded diagram will paint. */
                            <div className="space-y-3" aria-busy="true" aria-label="Reading schema…">
                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <Loader2 className="size-3 animate-spin"/> Reading schema…
                                </div>
                                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                                    {Array.from({length: 6}).map((_, i) => (
                                        <div key={`dg-${i}`} className="rounded-md border p-2">
                                            <Skeleton className="mb-2 h-5 w-3/4"/>
                                            {Array.from({length: 3}).map((__, j) => (
                                                <Skeleton key={j} className="mb-1 h-3.5" style={{width: `${90 - ((j * 13 + i * 7) % 30)}%`}}/>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <SchemaDiagram tables={tables ?? []} onPickTable={pickTable}/>
                        )}
                    </div>
                ) : view === "data" ? (
                    <div className="flex min-h-0 flex-1 flex-col pt-1">
                        {schemaError && (
                            <p className="mb-2 text-xs text-red-600 dark:text-red-400">{schemaError}</p>
                        )}
                        {tables === null && !schemaError ? (
                            /* Grid-shaped skeleton — one toolbar bar + a
                             * sticky header row + striped data rows, the
                             * exact shape the CRUD grid paints. */
                            <div className="space-y-2" aria-busy="true" aria-label="Reading schema…">
                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <Loader2 className="size-3 animate-spin"/> Reading schema…
                                </div>
                                <Skeleton className="h-8 w-56"/>
                                <div className="overflow-hidden rounded-md border">
                                    <div className="flex border-b bg-muted/40 px-2 py-1.5">
                                        {Array.from({length: 5}).map((_, j) => (
                                            <Skeleton key={j} className="m-1 h-3.5 flex-1"/>
                                        ))}
                                    </div>
                                    {Array.from({length: 6}).map((_, i) => (
                                        <div key={`dr-${i}`} className="flex px-2 py-1.5 border-b border-border/40 last:border-0">
                                            {Array.from({length: 5}).map((_, j) => (
                                                <Skeleton key={j} className="m-1 h-3.5 flex-1"/>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <TableDataEditor
                                folderSlug={folderSlug}
                                fileSlug={fileSlug}
                                fileName={fileName}
                                tables={tables ?? []}
                                writeMode={writeMode}
                                onRequestWriteMode={() => toggleWriteMode(true)}
                                onMutated={() => setSchemaNonce((n) => n + 1)}
                                initialTable={dataTable}
                                refreshSignal={dataNonce}
                            />
                        )}
                    </div>
                ) : view === "schema" ? (
                    <div className="flex min-h-0 flex-1 flex-col pt-1">
                        {schemaError && (
                            <p className="mb-2 text-xs text-red-600 dark:text-red-400">{schemaError}</p>
                        )}
                        {tables === null && !schemaError ? (
                            /* Editor-shaped skeleton — the two-column schema
                             * editor layout: a table rail with row bars on
                             * the left, a structure card + form on the
                             * right, the shape the panel paints. */
                            <div className="grid gap-3 p-3 lg:grid-cols-[minmax(260px,340px)_1fr]" aria-busy="true" aria-label="Reading schema…">
                                <div className="space-y-3">
                                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                        <Loader2 className="size-3 animate-spin"/> Reading schema…
                                    </div>
                                    {Array.from({length: 5}).map((_, i) => (
                                        <Skeleton key={`tl-${i}`} className="h-8 w-full rounded-md"/>
                                    ))}
                                </div>
                                <div className="space-y-3">
                                    <div className="space-y-2 rounded-md border p-3">
                                        <Skeleton className="h-5 w-40"/>
                                        {Array.from({length: 4}).map((_, i) => (
                                            <Skeleton key={`ts-${i}`} className="h-6 w-full"/>
                                        ))}
                                    </div>
                                    <Skeleton className="h-24 w-full rounded-md"/>
                                </div>
                            </div>
                        ) : (
                            <SchemaEditorPanel
                                folderSlug={folderSlug}
                                fileSlug={fileSlug}
                                fileName={fileName}
                                tables={tables ?? []}
                                writeMode={writeMode}
                                onRequestWriteMode={() => toggleWriteMode(true)}
                                onRunWrite={runSchemaWrite}
                                initialTable={schemaTable}
                                typeGroups={typeGroups}
                                engineVersion={engineVersion}
                                onPickTable={(name) => {
                                    setSchemaTable(name);
                                }}
                            />
                        )}
                    </div>
                ) : (
                    <div className="grid grid-cols-[220px_1fr] gap-3 min-h-0 flex-1 pt-2">
                        {/* Schema tree */}
                        <div className="rounded-md border overflow-y-auto max-h-[52vh] p-2 space-y-2">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Schema</p>
                            {schemaError && <p className="text-xs text-red-600 dark:text-red-400">{schemaError}</p>}
                            {tables === null && !schemaError && (
                                /* Rail-shaped skeleton — table headers with
                                 * indented column bars, the shape the schema
                                 * tree paints once loaded. */
                                <div className="space-y-2" aria-busy="true" aria-label="Reading schema…">
                                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                        <Loader2 className="size-3 animate-spin"/> Reading schema…
                                    </div>
                                    {Array.from({length: 5}).map((_, i) => (
                                        <div key={`st-${i}`} className="space-y-1">
                                            <Skeleton className="h-5 w-4/5"/>
                                            {Array.from({length: 2}).map((__, j) => (
                                                <Skeleton key={j} className="ml-4 h-3.5" style={{width: `${70 - ((j * 17 + i * 9) % 26)}%`}}/>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            )}
                            {tables?.map((t) => (
                                <div key={`${t.type}-${t.name}`} className="text-[13px]">
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            className="flex-1 min-w-0 text-left font-medium hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center gap-1.5"
                                            onClick={() => pickTable(t.name)}
                                            title={`Browse and edit ${t.name} in the Data view`}
                                        >
                                            <Database className="size-3 text-muted-foreground shrink-0"/>
                                            <span className="truncate">{t.name}</span>
                                            {t.rows !== null && <Badge variant="secondary"
                                                                       className="ml-auto text-[10px] shrink-0">{t.rows}</Badge>}
                                        </button>
                                        {/* Secondary action — load the table's SELECT into
                       the SQL view (the old click behavior). */}
                                        <button
                                            type="button"
                                            className="shrink-0 rounded p-0.5 text-muted-foreground/60 hover:bg-muted hover:text-foreground"
                                            onClick={() => {
                                                setSql(`SELECT * FROM "${t.name}" LIMIT 100`);
                                                setView("sql");
                                            }}
                                            title={`Load SELECT * FROM "${t.name}" into the SQL editor`}
                                            aria-label={`Query ${t.name} in SQL view`}
                                        >
                                            <Play className="size-3"/>
                                        </button>
                                    </div>
                                    {t.columns.length > 0 && (
                                        <ul className="pl-4 py-0.5 space-y-0.5">
                                            {t.columns.map((c) => (
                                                <li key={c.name} className="text-[11px] text-muted-foreground truncate">
                                                    {c.pk ? "🔑 " : ""}
                                                    {c.name} <span className="opacity-60">({c.type})</span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            ))}

                            {/* ── INDEXES in the schema tree every index
                  from PRAGMA index_list per table, grouped under its
                  table, with unique / origin badges and the covered
                  columns. Click loads its PRAGMA index_info query. */}
                            {(indexes ?? []).length > 0 && (
                                <div className="pt-1 border-t space-y-1" data-testid="schema-indexes">
                                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                                        <KeyRound className="size-3"/> Indexes ({(indexes ?? []).length})
                                    </p>
                                    {(indexes ?? []).map((idx) => (
                                        <button
                                            key={`${idx.table}-${idx.name}`}
                                            type="button"
                                            className="w-full text-left rounded px-1 py-0.5 hover:bg-muted/60 flex items-center gap-1.5"
                                            onClick={() => {
                                                const q = `PRAGMA index_info("${idx.name}")`;
                                                setSql(q);
                                                toast({
                                                    title: "Index query loaded",
                                                    description: `${q} — press Run (Ctrl+↵).`,
                                                });
                                            }}
                                            title={`PRAGMA index_info("${idx.name}") — ${(idx.columns ?? []).join(", ")}`}
                                        >
                                            <KeyRound className="size-2.5 text-amber-500 shrink-0"/>
                                            <span className="text-[11px] font-mono truncate flex-1">{idx.name}</span>
                                            {idx.unique && (
                                                <Badge variant="outline" className="text-[9px] px-1 py-0 shrink-0"
                                                       title="UNIQUE index">
                                                    UNIQUE
                                                </Badge>
                                            )}
                                            {idx.origin && idx.origin !== "c" && (
                                                <Badge variant="outline" className="text-[9px] px-1 py-0 shrink-0"
                                                       title={`Implicit index from ${idx.origin === "u" ? "a UNIQUE constraint" : "the PRIMARY KEY"}`}>
                                                    {idx.origin === "u" ? "UQ" : "PK"}
                                                </Badge>
                                            )}
                                            <span
                                                className="text-[9px] text-muted-foreground shrink-0 truncate max-w-24"
                                                title={`On table ${idx.table}`}>
                        {idx.table}
                      </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Editor + results */}
                        <div className="space-y-2 min-w-0 flex flex-col">
              {/* ── Ask in plain English — the NL→SQL row over the
                  configured AI provider (/api/ai-nl2sql). The returned
                  query only FILLS the editor and the explanation rides the
                  dismissible hint above it — the user still presses Run
                  themselves. */}
              <Nl2sqlQuestionRow
                  dialect="sqlite"
                  tables={nl2sqlTables}
                  disabled={busy}
                  placeholder="top 5 rows in some table by some column…"
                  onSql={({sql: generated, explanation}) => {
                      setSql(generated);
                      setNlHint(explanation || null);
                  }}
              />
              {nlHint && (
                  <div
                      className="flex items-start gap-2 rounded-md border border-icon-info/30 bg-icon-info/10 px-3 py-2"
                      role="status"
                      aria-label="AI query explanation"
                  >
                      <Lightbulb className="size-3.5 shrink-0 text-icon-info mt-0.5" aria-hidden/>
                      <span className="min-w-0 flex-1 break-words text-xs leading-relaxed">
                          {nlHint}
                      </span>
                      <button
                          type="button"
                          className="shrink-0 rounded p-0.5 text-muted-foreground/70 transition-colors hover:bg-foreground/10 hover:text-foreground"
                          onClick={() => setNlHint(null)}
                          aria-label="Dismiss the AI query explanation"
                          title="Dismiss the explanation hint"
                      >
                          <X className="size-3.5"/>
                      </button>
                  </div>
              )}
              <textarea
                  value={sql}
                  onChange={(e) => setSql(e.target.value)}
                  onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          e.preventDefault();
                          void runQuery();
                      }
                  }}
                  placeholder="SELECT * FROM …"
                  className="w-full h-24 rounded-md border bg-muted/30 p-2 font-mono text-[13px] resize-none focus-visible:outline-none focus-visible:ring-1"
                  aria-label="SQL statement"
              />
                            <div className="flex flex-wrap items-center gap-2">
                                <Button size="sm" className="h-7 gap-1.5 text-xs" disabled={busy}
                                        onClick={() => void runQuery()}>
                                    {busy ? <Loader2 className="size-3 animate-spin"/> : <Play className="size-3"/>}
                                    Run (Ctrl+↵)
                                </Button>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 gap-1.5 text-xs"
                                    onClick={() => {
                                        const label = window.prompt("Save this query as…", sql.slice(0, 40));
                                        if (label) persistSaved([{
                                            label: label.slice(0, 60),
                                            sql
                                        }, ...savedQueries.filter((q) => q.sql !== sql)]);
                                    }}
                                >
                                    <Save className="size-3"/>
                                    Save query
                                </Button>
                                {/* ── CSV IMPORT — the self-contained button + dialog
                     *  (picks a .csv/.tsv, plans types, CREATE TABLE +
                     *  chunked INSERTs through this same route). */}
                                <SqliteCsvImportButton
                                    folderSlug={folderSlug}
                                    fileSlug={fileSlug}
                                    fileName={fileName}
                                    writeMode={writeMode}
                                    onRequestWriteMode={() => toggleWriteMode(true)}
                                    onImported={() => {
                                        setSchemaNonce((n) => n + 1);
                                        setDataNonce((n) => n + 1);
                                        broadcastSqliteMutation({fileName, folderSlug, fileSlug, source: "workbench"});
                                    }}
                                />
                                {savedQueries.map((q) => (
                                    <Badge
                                        key={q.label}
                                        variant="outline"
                                        className="cursor-pointer hover:bg-muted gap-1"
                                        onClick={() => setSql(q.sql)}
                                        title={q.sql}
                                    >
                                        {q.label}
                                        <Trash2
                                            className="size-3 opacity-50 hover:opacity-100"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                persistSaved(savedQueries.filter((s) => s.label !== q.label));
                                            }}
                                        />
                                    </Badge>
                                ))}
                            </div>

                            {queryError && (
                                <p className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 rounded-md p-2">{queryError}</p>
                            )}

                            {result && (
                                <div className="rounded-md border overflow-auto max-h-[26vh]">
                                    {result.columns.length === 0 ? (
                                        <p className="text-xs text-muted-foreground p-3">
                                            Statement
                                            executed{result.changes !== undefined ? ` — rowcount ${result.changes}` : ""}.
                                        </p>
                                    ) : (
                                        <table
                                            className="w-full text-[13px] font-mono"
                                            role="grid"
                                            aria-rowcount={result.rows.length}
                                        >
                                            <thead className="sticky top-0 bg-muted">
                                            <tr className="[&>th]:border-b" role="row">
                                                {/* the row-INDEX column (plan §6 "index
display in the SQLite workbench") — every
result row is numbered, mirroring the
editor's line gutter. */}
                                                <th className="w-10 text-right font-normal text-muted-foreground px-2 py-1 border-b whitespace-nowrap"
                                                    aria-label="Row index">#
                                                </th>
                                                {result.columns.map((c) => (
                                                    <th key={c} role="columnheader"
                                                        className="text-left font-medium px-2 py-1 border-b whitespace-nowrap">{c}</th>
                                                ))}
                                            </tr>
                                            </thead>
                                            <tbody>
                                            {result.rows.map((row, i) => (
                                                <tr key={i} role="row" aria-rowindex={i + 1}
                                                    className={cn(i % 2 === 1 && "bg-muted/30")}>
                                                    <td className="text-right text-muted-foreground tabular-nums select-none px-2 py-1 border-b border-border/40 font-mono text-[13px]"
                                                        aria-label={`Row ${i + 1}`}>{i + 1}</td>
                                                    {row.map((cell, j) => (
                                                        <td key={j} role="gridcell"
                                                            className="px-2 py-1 border-b border-border/40 whitespace-nowrap font-mono text-[13px]">
                                                            {cell === null ? <span
                                                                className="text-muted-foreground italic">NULL</span> : String(cell)}
                                                        </td>
                                                    ))}
                                                </tr>
                                            ))}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            )}

                            {history.length > 0 && (
                                <details className="text-xs">
                                    <summary className="cursor-pointer text-muted-foreground">Recent queries
                                        ({history.length})
                                    </summary>
                                    <ul className="pl-3 space-y-1 py-1">
                                        {history.slice(0, 10).map((q) => (
                                            <li key={q}>
                                                <button type="button"
                                                        className="text-left font-mono text-[13px] hover:text-emerald-600 truncate"
                                                        onClick={() => setSql(q)}>
                                                    {q.slice(0, 90)}
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </details>
                            )}
                        </div>
                    </div>
                )}
            </ResizableDialogContent>
        </Dialog>
    );
}

// ─── Inline database file viewer ────────────────────────

/**
 * The viewer Praxam shows when a .db / .sqlite file is OPENED —
 * replaces the old "Unsupported file type" card. Renders a schema
 * overview (table cards with row counts, PK/FK-marked columns) and a
 * big "Open SQL workbench" button. All data comes from the read-only
 * /api/sqlite-query schema endpoint.
 */
/* ── SCHEMA EDITOR — the GUI CRUD surface over the schema itself ────
 * The fourth workbench view: create / rename / drop TABLES and add /
 * rename / drop COLUMNS in a visual editor. Every action compiles to
 * real DDL (CREATE TABLE / ALTER TABLE …) and runs through the SAME
 * write-mode connection + mutation broadcast as the SQL editor and the
 * Data grid — so a save here refreshes the schema tree, the Data view
 * and every inline .db viewer tab of the same file. */
interface SchemaEditorPanelProps {
    folderSlug: string;
    fileSlug: string;
    fileName: string;
    tables: TableInfo[];
    writeMode: boolean;
    onRequestWriteMode: () => void;
    /** Runs one DDL statement through the write-mode connection;
     *  returns true on success (the host refreshes + broadcasts). */
    onRunWrite: (sql: string, title: string) => Promise<boolean>;
    /** Table focused by the host ("Structure ▸" from the viewer). */
    initialTable?: string | null;
    /** Notifies the host which table is focused (keeps schemaTable in
     *  sync so switching views preserves the selection). */
    onPickTable?: (name: string) => void;
    /** The ENGINE-KEYED column-type catalog (grouped list the type
     *  dropdowns render — SQLite vs DuckDB, version-gated STRICT). */
    typeGroups: DbTypeGroup[];
    /** The detected engine version (shown in the panel header; drives
     *  the catalog gating upstream). Null = not reported yet. */
    engineVersion?: string | null;
}

/** SQLite identifier quoting — double quotes, inner quotes doubled. */
function sqlIdent(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
}

/** One column row of the new-table form. */
interface DraftColumn {
    name: string;
    type: string;
    pk: boolean;
    /** "table.column" a REFERENCES clause points at ("" = none). */
    fk: string;
}

function SchemaEditorPanel({
                              tables,
                              writeMode,
                              onRequestWriteMode,
                              onRunWrite,
                              initialTable,
                              typeGroups,
                              engineVersion,
                          }: SchemaEditorPanelProps) {
    const {toast} = useToast();
    const tableList = React.useMemo(() => tables.filter((t) => t.type === "table"), [tables]);
    const [selected, setSelected] = React.useState<string | null>(
        initialTable ?? tableList[0]?.name ?? null
    );
    // Keep the selection valid as the (refreshed) schema changes.
    React.useEffect(() => {
        if (selected && !tableList.some((t) => t.name === selected)) {
            setSelected(tableList[0]?.name ?? null);
        }
    }, [tableList, selected]);
    const current = React.useMemo(
        () => tableList.find((t) => t.name === selected) ?? null,
        [tableList, selected]
    );

    // ── New table form ──────────────────────────────────────────
    const [newTableName, setNewTableName] = React.useState("");
    const [draftColumns, setDraftColumns] = React.useState<DraftColumn[]>([
        {name: "id", type: "INTEGER", pk: true, fk: ""},
    ]);

    // ── Add-column form (for the selected table) ────────────────
    const [newColumnName, setNewColumnName] = React.useState("");
    const [newColumnType, setNewColumnType] = React.useState("TEXT");
    const [newColumnFk, setNewColumnFk] = React.useState("");

    // ── Rename forms ───────────────────────────────────────────
    const [renameTableTo, setRenameTableTo] = React.useState("");
    const [columnRename, setColumnRename] = React.useState<{ from: string; to: string } | null>(null);

    const createTable = async () => {
        const name = newTableName.trim();
        if (!name) {
            toast({title: "Name the table first", variant: "destructive"});
            return;
        }
        if (tableList.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
            toast({title: `A table named "${name}" already exists`, variant: "destructive"});
            return;
        }
        const cols = draftColumns.filter((c) => c.name.trim() !== "");
        if (cols.length === 0) {
            toast({title: "Add at least one column", variant: "destructive"});
            return;
        }
        const definitions = cols.map((c) => {
            let def = `${sqlIdent(c.name.trim())} ${isSafeColumnType(c.type) ? c.type.trim() : "TEXT"}`;
            if (c.pk) def += " PRIMARY KEY";
            const fkRef = c.fk.trim();
            if (fkRef) {
                const [fkTable, fkColumn] = fkRef.split(".");
                if (fkTable?.trim() && fkColumn?.trim()) {
                    def += ` REFERENCES ${sqlIdent(fkTable.trim())} (${sqlIdent(fkColumn.trim())})`;
                }
            }
            return def;
        });
        const sql = `CREATE TABLE ${sqlIdent(name)} (${definitions.join(", ")})`;
        const ok = await onRunWrite(sql, `Create table ${name}`);
        if (ok) {
            setSelected(name);
            setNewTableName("");
            setDraftColumns([{name: "id", type: "INTEGER", pk: true, fk: ""}]);
        }
    };

    const dropTable = async (name: string) => {
        const ok = await onRunWrite(`DROP TABLE ${sqlIdent(name)}`, `Drop table ${name}`);
        if (ok && selected === name) setSelected(null);
    };

    const renameTable = async () => {
        const to = renameTableTo.trim();
        if (!current || !to || to === current.name) return;
        const ok = await onRunWrite(
            `ALTER TABLE ${sqlIdent(current.name)} RENAME TO ${sqlIdent(to)}`,
            `Rename table to ${to}`
        );
        if (ok) {
            setSelected(to);
            setRenameTableTo("");
        }
    };

    const addColumn = async () => {
        const col = newColumnName.trim();
        if (!current || !col) return;
        let def = `${sqlIdent(col)} ${isSafeColumnType(newColumnType) ? newColumnType.trim() : "TEXT"}`;
        const fkRef = newColumnFk.trim();
        if (fkRef) {
            const [fkTable, fkColumn] = fkRef.split(".");
            if (fkTable?.trim() && fkColumn?.trim()) {
                def += ` REFERENCES ${sqlIdent(fkTable.trim())} (${sqlIdent(fkColumn.trim())})`;
            }
        }
        const ok = await onRunWrite(
            `ALTER TABLE ${sqlIdent(current.name)} ADD COLUMN ${def}`,
            `Add column ${col} to ${current.name}`
        );
        if (ok) {
            setNewColumnName("");
            setNewColumnType("TEXT");
            setNewColumnFk("");
        }
    };

    const renameColumn = async (from: string, to: string) => {
        if (!current || !to.trim() || to.trim() === from) return;
        const ok = await onRunWrite(
            `ALTER TABLE ${sqlIdent(current.name)} RENAME COLUMN ${sqlIdent(from)} TO ${sqlIdent(to.trim())}`,
            `Rename column ${from} to ${to.trim()}`
        );
        if (ok) setColumnRename(null);
    };

    const dropColumn = async (col: string) => {
        if (!current) return;
        await onRunWrite(
            `ALTER TABLE ${sqlIdent(current.name)} DROP COLUMN ${sqlIdent(col)}`,
            `Drop column ${col} from ${current.name}`
        );
    };

    return (
        <div className="min-h-0 flex-1 overflow-y-auto rounded-md border">
            {!writeMode && (
                <div className="flex flex-wrap items-center gap-2 border-b bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                    <Eye className="size-3.5 shrink-0"/>
                    Read-only — schema edits need write mode.
                    <Tip label="Turn on write mode to allow schema edits — every action here compiles to real DDL that changes the database file.">
                        <Button
                            size="sm"
                            variant="outline"
                            className="ml-auto h-6 gap-1 px-2 text-[11px]"
                            onClick={onRequestWriteMode}
                        >
                            Turn on write mode
                        </Button>
                    </Tip>
                </div>
            )}
            <div className="grid gap-3 p-3 lg:grid-cols-[minmax(260px,340px)_1fr]">
                {/* ── LEFT: the table list + the new-table form ── */}
                <div className="space-y-3">
                    <section className="space-y-1.5">
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            Tables ({tableList.length})
                            {/* The detected engine — the type dropdowns'
                                catalog is keyed to it (STRICT types need
                                SQLite 3.37+). */}
                            <Badge variant="outline" className="text-[9px] font-mono"
                                   title={`The column-type lists are matched to this database's engine${engineVersion ? ` (detected ${engineVersion})` : ""}.`}>
                                {dbEngineLabel("sqlite")}{engineVersion ? ` ${engineVersion}` : ""}
                            </Badge>
                        </p>
                        <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                            {tableList.map((t) => (
                                <div
                                    key={t.name}
                                    className={cn(
                                        "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors",
                                        selected === t.name
                                            ? "border-emerald-500/50 bg-emerald-500/10"
                                            : "border-transparent hover:bg-muted/50"
                                    )}
                                >
                                    <button
                                        type="button"
                                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                                        onClick={() => setSelected(t.name)}
                                        title={`${t.name} — ${t.columns.length} columns${t.fks?.length ? `, ${t.fks.length} relation(s)` : ""}`}
                                    >
                                        <Table2 className="size-3 shrink-0 text-emerald-500"/>
                                        <span className="min-w-0 flex-1 truncate font-mono">{t.name}</span>
                                        <span className="shrink-0 text-[9px] text-muted-foreground">
                                            {t.columns.length}c
                                        </span>
                                    </button>
                                </div>
                            ))}
                            {tableList.length === 0 && (
                                <p className="px-1 text-[11px] text-muted-foreground">
                                    No tables yet — create the first one below.
                                </p>
                            )}
                        </div>
                    </section>

                    {/* The new-table form. */}
                    <section className="space-y-2 rounded-md border bg-muted/20 p-2.5">
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                            <Plus className="size-3"/> New table
                        </p>
                        <input
                            value={newTableName}
                            onChange={(e) => setNewTableName(e.target.value)}
                            placeholder="table name (e.g. readings)"
                            className="h-7 w-full rounded-md border bg-background px-2 font-mono text-xs"
                            aria-label="New table name"
                            spellCheck={false}
                        />
                        <div className="space-y-1">
                            {draftColumns.map((c, i) => (
                                <div key={i} className="flex items-center gap-1">
                                    <input
                                        value={c.name}
                                        onChange={(e) =>
                                            setDraftColumns((prev) =>
                                                prev.map((p, j) => (j === i ? {...p, name: e.target.value} : p))
                                            )
                                        }
                                        placeholder="column"
                                        className="h-6 min-w-0 flex-1 rounded border bg-background px-1.5 font-mono text-[11px]"
                                        aria-label={`Column ${i + 1} name`}
                                        spellCheck={false}
                                    />
                                    <ColumnTypeSelect
                                        value={c.type}
                                        onChange={(type) =>
                                            setDraftColumns((prev) =>
                                                prev.map((p, j) => (j === i ? {...p, type} : p))
                                            )
                                        }
                                        groups={typeGroups}
                                        ariaLabel={`Column ${i + 1} type`}
                                        className="h-6 w-24"
                                    />
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setDraftColumns((prev) =>
                                                prev.map((p, j) => (j === i ? {...p, pk: !p.pk} : p))
                                            )
                                        }
                                        className={cn(
                                            "h-6 shrink-0 rounded border px-1.5 text-[9px] font-semibold",
                                            c.pk
                                                ? "border-amber-500/50 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                                : "text-muted-foreground"
                                        )}
                                        aria-pressed={c.pk}
                                        title="Toggle PRIMARY KEY for this column"
                                    >
                                        PK
                                    </button>
                                    <input
                                        value={c.fk}
                                        onChange={(e) =>
                                            setDraftColumns((prev) =>
                                                prev.map((p, j) => (j === i ? {...p, fk: e.target.value} : p))
                                            )
                                        }
                                        placeholder="fk: table.column"
                                        className="h-6 w-28 rounded border bg-background px-1.5 font-mono text-[10px]"
                                        aria-label={`Column ${i + 1} foreign key (table.column)`}
                                        spellCheck={false}
                                    />
                                    <button
                                        type="button"
                                        className="size-6 shrink-0 rounded text-muted-foreground hover:text-red-500"
                                        onClick={() =>
                                            setDraftColumns((prev) =>
                                                prev.length > 1 ? prev.filter((_, j) => j !== i) : prev
                                            )
                                        }
                                        title="Remove this column from the draft"
                                        aria-label="Remove draft column"
                                    >
                                        <Trash2 className="mx-auto size-3"/>
                                    </button>
                                </div>
                            ))}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 gap-1 px-2 text-[11px]"
                                onClick={() =>
                                    setDraftColumns((prev) => [...prev, {name: "", type: "TEXT", pk: false, fk: ""}])
                                }
                                title="Add another column to the draft"
                            >
                                <Plus className="size-3"/> Column
                            </Button>
                            <Button
                                size="sm"
                                className="ml-auto h-6 gap-1 px-2 text-[11px]"
                                disabled={!writeMode || newTableName.trim() === ""}
                                onClick={() => void createTable()}
                                title="CREATE TABLE … — runs as real DDL (write mode required)"
                            >
                                Create table
                            </Button>
                        </div>
                    </section>
                </div>

                {/* ── RIGHT: the selected table's structure + CRUD ── */}
                <div className="space-y-3">
                    {current ? (
                        <>
                            <section className="space-y-2 rounded-md border p-3">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Table2 className="size-4 text-emerald-500"/>
                                    <span className="font-mono text-sm font-semibold">{current.name}</span>
                                    <Badge variant="secondary" className="text-[10px]">
                                        {current.columns.length} columns
                                    </Badge>
                                    {current.fks && current.fks.length > 0 && (
                                        <Badge variant="outline" className="text-[10px]">
                                            {current.fks.length} relation{current.fks.length === 1 ? "" : "s"}
                                        </Badge>
                                    )}
                                    <div className="ml-auto flex items-center gap-1.5">
                                        <input
                                            value={renameTableTo}
                                            onChange={(e) => setRenameTableTo(e.target.value)}
                                            placeholder="rename to…"
                                            className="h-7 w-36 rounded-md border bg-background px-2 font-mono text-xs"
                                            aria-label={`Rename table ${current.name} to`}
                                            spellCheck={false}
                                        />
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            className="h-7 gap-1 px-2 text-xs"
                                            disabled={!writeMode || renameTableTo.trim() === "" || renameTableTo.trim() === current.name}
                                            onClick={() => void renameTable()}
                                            title="ALTER TABLE … RENAME TO (write mode required)"
                                        >
                                            Rename
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 gap-1 px-2 text-xs text-red-600 hover:text-red-700 dark:text-red-400"
                                            disabled={!writeMode}
                                            onClick={() => void dropTable(current.name)}
                                            title="DROP TABLE … — deletes the table and all its rows (write mode required)"
                                        >
                                            <Trash2 className="size-3.5"/> Drop table
                                        </Button>
                                    </div>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs">
                                        <thead>
                                        <tr className="border-b text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                                            <th className="py-1.5 pr-3">Column</th>
                                            <th className="py-1.5 pr-3">Type</th>
                                            <th className="py-1.5 pr-3">Key</th>
                                            <th className="py-1.5 pr-3">References</th>
                                            <th className="py-1.5 text-right">Actions</th>
                                        </tr>
                                        </thead>
                                        <tbody>
                                        {current.columns.map((col) => (
                                            <tr key={col.name} className="border-b last:border-0">
                                                <td className="py-1.5 pr-3 font-mono">{col.name}</td>
                                                <td className="py-1.5 pr-3 text-muted-foreground">{col.type}</td>
                                                <td className="py-1.5 pr-3">
                                                    {col.pk ? (
                                                        <span className="rounded bg-amber-500/15 px-1.5 text-[9px] font-semibold text-amber-600 dark:text-amber-400">
                                                            PK
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted-foreground">—</span>
                                                    )}
                                                </td>
                                                <td className="py-1.5 pr-3 font-mono text-[11px] text-muted-foreground">
                                                    {(current.fks ?? []).find((fk) => fk.from === col.name)
                                                        ? `${(current.fks ?? []).find((fk) => fk.from === col.name)!.table}(${
                                                            (current.fks ?? []).find((fk) => fk.from === col.name)!.to
                                                        })`
                                                        : "—"}
                                                </td>
                                                <td className="py-1.5">
                                                    <div className="flex items-center justify-end gap-1">
                                                        {columnRename?.from === col.name ? (
                                                            <div className="flex items-center gap-1">
                                                                <input
                                                                    value={columnRename.to}
                                                                    onChange={(e) =>
                                                                        setColumnRename({from: col.name, to: e.target.value})
                                                                    }
                                                                    placeholder="new name"
                                                                    className="h-6 w-24 rounded border bg-background px-1.5 font-mono text-[11px]"
                                                                    aria-label={`Rename column ${col.name} to`}
                                                                    spellCheck={false}
                                                                />
                                                                <Button
                                                                    size="sm"
                                                                    className="h-6 px-2 text-[10px]"
                                                                    disabled={!writeMode || columnRename.to.trim() === ""}
                                                                    onClick={() => void renameColumn(col.name, columnRename.to)}
                                                                    title="ALTER TABLE … RENAME COLUMN"
                                                                >
                                                                    Save
                                                                </Button>
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    className="h-6 px-2 text-[10px]"
                                                                    onClick={() => setColumnRename(null)}
                                                                >
                                                                    Cancel
                                                                </Button>
                                                            </div>
                                                        ) : (
                                                            <>
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    className="h-6 px-2 text-[10px]"
                                                                    disabled={!writeMode}
                                                                    onClick={() => setColumnRename({from: col.name, to: col.name})}
                                                                    title="Rename this column (ALTER TABLE … RENAME COLUMN)"
                                                                >
                                                                    Rename
                                                                </Button>
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    className="h-6 px-2 text-[10px] text-red-600 hover:text-red-700 dark:text-red-400"
                                                                    disabled={!writeMode}
                                                                    onClick={() => void dropColumn(col.name)}
                                                                    title="Drop this column (ALTER TABLE … DROP COLUMN — SQLite 3.35+)"
                                                                >
                                                                    Drop
                                                                </Button>
                                                            </>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                        </tbody>
                                    </table>
                                </div>
                            </section>

                            {/* Add column — the table-level C of column CRUD. */}
                            <section className="space-y-2 rounded-md border bg-muted/20 p-3">
                                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    <Plus className="size-3"/> Add column to {current.name}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <input
                                        value={newColumnName}
                                        onChange={(e) => setNewColumnName(e.target.value)}
                                        placeholder="column name"
                                        className="h-7 w-40 rounded-md border bg-background px-2 font-mono text-xs"
                                        aria-label="New column name"
                                        spellCheck={false}
                                    />
                                    <ColumnTypeSelect
                                        value={newColumnType}
                                        onChange={setNewColumnType}
                                        groups={typeGroups}
                                        ariaLabel="New column type"
                                        className="h-7 w-36"
                                    />
                                    <input
                                        value={newColumnFk}
                                        onChange={(e) => setNewColumnFk(e.target.value)}
                                        placeholder="fk: table.column (optional)"
                                        className="h-7 w-44 rounded-md border bg-background px-2 font-mono text-xs"
                                        aria-label="New column foreign key"
                                        spellCheck={false}
                                    />
                                    <Button
                                        size="sm"
                                        className="h-7 gap-1 px-2 text-xs"
                                        disabled={!writeMode || newColumnName.trim() === ""}
                                        onClick={() => void addColumn()}
                                        title="ALTER TABLE … ADD COLUMN (write mode required)"
                                    >
                                        <Plus className="size-3.5"/> Add column
                                    </Button>
                                </div>
                                <p className="text-[10px] leading-relaxed text-muted-foreground">
                                    Every action compiles to real DDL and runs through the write-mode connection;
                                    a successful edit refreshes the schema tree, the Data view and every other
                                    tab of this database automatically. Foreign keys on an EXISTING table can
                                    only be added with a new column (SQLite cannot ALTER an existing column's
                                    relation) — for anything else the SQL view is the escape hatch.
                                </p>
                            </section>
                        </>
                    ) : (
                        <div className="grid h-full min-h-40 place-items-center rounded-md border text-xs text-muted-foreground">
                            Select a table to edit its structure — or create one on the left.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export function DbFileViewer({
                                 folderSlug,
                                 fileSlug,
                                 fileName,
                                 onOpenWorkbench,
                                 fontScale = 1,
                                 onSchemaMeta,
                                 refreshSignal,
                             }: {
    folderSlug: string;
    fileSlug: string;
    fileName: string;
    /** Opens the SQL workbench — optionally straight onto one table's
     *  Data (GUI CRUD) view when a card's Browse button was used, its
     *  structure (the schema editor) when "Structure ▸" was used, or
     *  straight into WRITE mode (the header's "Edit database"
     *  button) so editing is one click. */
    onOpenWorkbench?: (table?: string, view?: "data" | "schema", write?: boolean) => void;
    /** The viewer toolbar's zoom multiplier — scales the whole card /
     *  report surface (the diagram tab carries its own zoom controls). */
    fontScale?: number;
    /** Reports the schema summary UP to the host header — the .db
     *  viewer renders INSIDE the file-viewer's single header row (no
     *  second name/subtitle band): the Database icon, the file name and
     *  the "SQLite database — N tables, M views, K relations, ~R rows"
     *  subtitle all live in that one header. */
    onSchemaMeta?: (meta: {
        tableCount: number;
        viewCount: number;
        fkCount: number;
        totalRows: number;
        ready: boolean;
    }) => void;
    /** External refresh bump (the header's "Refresh schema" button —
     *  the host owns the header, this viewer owns the schema fetch). */
    refreshSignal?: number;
}) {
    const [tables, setTables] = React.useState<TableInfo[] | null>(null);
    const [error, setError] = React.useState<string | null>(null);
    const [reloadKey, setReloadKey] = React.useState(0);
    const [tab, setTab] = React.useState<"diagram" | "tables" | "relations" | "orm" | "ddl">("diagram");
    const [ormFlavor, setOrmFlavor] = React.useState<OrmFlavor>("sqlalchemy");
    /* ── The DDL (Schema SQL) tab — the CREATE statements straight from
     *  sqlite_master ("get the schema content itself"). Fetched lazily
     *  on first open of the tab, invalidated by every schema reload so
     *  it always re-reads after a CRUD save. */
    const [ddlText, setDdlText] = React.useState<string | null>(null);
    const [ddlLoading, setDdlLoading] = React.useState(false);
    const [ddlError, setDdlError] = React.useState<string | null>(null);
    /* The table picked from the diagram's fallback path — highlights its
     *  card on the Tables tab (see pickTable below). */
    const [focusedTable, setFocusedTable] = React.useState<string | null>(null);
    const {toast} = useToast();

    React.useEffect(() => {
        let cancelled = false;
        setTables(null);
        setError(null);
        void (async () => {
            try {
                const res = await fetch(
                    `/api/sqlite-query?folder=${encodeURIComponent(folderSlug)}&file=${encodeURIComponent(fileSlug)}${interpreterQuery()}`
                );
                const json = await res.json();
                if (cancelled) return;
                if (!res.ok || !json.ok) {
                    setError(json.error ?? `HTTP ${res.status}`);
                    setTables([]);
                } else if (!Array.isArray(json.tables)) {
                    // Defensive: an ok response WITHOUT the table list would
                    // leave every tab silently empty — surface it instead.
                    setError("The schema response carried no table list.");
                    setTables([]);
                } else {
                    setTables(json.tables as TableInfo[]);
                }
            } catch (err) {
                if (!cancelled) setError((err as Error).message);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [folderSlug, fileSlug, reloadKey]);

    /* ── The header's refresh button — the host header bumps
     *  refreshSignal; this viewer answers by re-reading the schema
     *  (reloadKey drives every derived surface: tabs, DDL, reports). */
    React.useEffect(() => {
        if (refreshSignal === undefined) return;
        if (refreshSignal === 0) return; // initial mount — the load below covers it
        setReloadKey((k) => k + 1);
    }, [refreshSignal]);

    /* ── Report the schema summary UP to the host header (the single
     *  header row shows the Database icon + name + "SQLite database —
     *  N tables, M views, K relations, ~R rows" subtitle from HERE). */
    const tableCount = tables?.filter((t) => t.type === "table").length ?? 0;
    const viewCount = tables?.filter((t) => t.type === "view").length ?? 0;
    const fkCount = (tables ?? []).reduce((n, t) => n + (t.fks?.length ?? 0), 0);
    const totalRows = (tables ?? []).reduce((n, t) => n + (t.rows ?? 0), 0);
    React.useEffect(() => {
        onSchemaMeta?.({tableCount, viewCount, fkCount, totalRows, ready: tables !== null});
    }, [onSchemaMeta, tableCount, viewCount, fkCount, totalRows, tables]);

    /* The live schema adapted to the ORM/report generators' table shape
     * (views skipped — they have no model). */
    const ormTables = React.useMemo(
        () =>
            (tables ?? [])
                .filter((t) => t.type === "table")
                .map((t) => ({
                    name: t.name,
                    type: "table" as const,
                    columns: t.columns.map((c) => ({name: c.name, type: c.type, pk: c.pk ?? false})),
                    rows: null,
                    fks: t.fks ?? [],
                })),
        [tables]
    );
    const relationsText = React.useMemo(() => relationsReportFromSchema(ormTables), [ormTables]);
    const ormCode = React.useMemo(
        () => generateOrmModels(ormFlavor, ormTables),
        [ormTables, ormFlavor]
    );

    const copyText = (label: string, value: string) => {
        void navigator.clipboard?.writeText(value).then(() =>
            toast({title: `${label} copied`, variant: "success"})
        );
    };

    /* Load the whole database's DDL once (tables + views + indexes) —
     *  the schema content itself, for the DDL tab. Every fetch carries a
     *  generation number: a schema reload landing while a fetch is
     *  still in flight supersedes it, so a stale response is discarded
     *  instead of rendered. */
    const ddlGenRef = React.useRef(0);
    const loadDdl = React.useCallback(() => {
        if (ddlLoading) return;
        setDdlLoading(true);
        setDdlError(null);
        const gen = ++ddlGenRef.current;
        void fetch("/api/sqlite-query", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                folder: folderSlug,
                file: fileSlug,
                sql: "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type DESC, name",
                interpreter: configuredInterpreter(),
                write: false,
            }),
        })
            .then((res) => res.json())
            .then((json) => {
                if (gen !== ddlGenRef.current) return; // superseded by a reload
                if (!json.ok) {
                    setDdlError(json.error ?? "The DDL could not be read.");
                    setDdlText(null);
                    return;
                }
                const lines = (json.rows ?? []).map(
                    (row: unknown[]) => `-- ${String(row[0])}: ${String(row[1])}\n${String(row[2] ?? "")};`
                );
                setDdlText(lines.length > 0 ? lines.join("\n\n") : "-- This database defines no objects with DDL.");
            })
            .catch((err: Error) => {
                if (gen === ddlGenRef.current) setDdlError(err.message);
            })
            .finally(() => {
                if (gen === ddlGenRef.current) setDdlLoading(false);
            });
    }, [folderSlug, fileSlug, ddlLoading]);

    // Open of the DDL tab triggers the lazy load (once per reload key).
    React.useEffect(() => {
        if (tab === "ddl" && ddlText === null && !ddlError) {
            loadDdl();
        }
    }, [tab, ddlText, ddlError, loadDdl]);

    /* Any schema reload — the Refresh button, a mutation broadcast, a
     *  different file opened — invalidates the cached DDL (so the Schema
     *  SQL tab re-reads the CURRENT CREATE statements instead of the
     *  pre-mutation ones) and supersedes an in-flight DDL fetch. */
    React.useEffect(() => {
        ddlGenRef.current += 1;
        setDdlText(null);
        setDdlError(null);
        setDdlLoading(false);
    }, [reloadKey, folderSlug, fileSlug]);

    /* CROSS-SURFACE SYNC — subscribe to the mutation broadcast: a save
     *  made in the workbench (its SQL editor or the GUI grid) against
     *  THIS file bumps reloadKey, which re-fetches the ONE shared tables
     *  list every tab derives from (diagram / cards / relations / ORM)
     *  and invalidates the cached DDL. "Once I CRUD and save, other tabs
     *  should be affected" — this is the listener end. */
    React.useEffect(() => {
        const onSqliteMutated = (e: Event) => {
            const detail = (e as CustomEvent<SqliteMutatedDetail>).detail;
            if (!detail) return;
            // EXACT slug match when the broadcaster sent them (two folders
            // can hold same-named databases); the file name alone is the
            // fallback for broadcasters without slugs.
            if (detail.fileSlug !== undefined || detail.folderSlug !== undefined) {
                if (detail.fileSlug !== fileSlug || detail.folderSlug !== folderSlug) return;
            } else if (detail.fileName !== fileName) {
                return;
            }
            setReloadKey((k) => k + 1);
        };
        window.addEventListener(SQLITE_MUTATED_EVENT, onSqliteMutated);
        return () => window.removeEventListener(SQLITE_MUTATED_EVENT, onSqliteMutated);
    }, [folderSlug, fileSlug, fileName]);

    /* Picking a table node in this viewer's diagram opens the workbench
     *  straight on that table's Data (GUI CRUD) view — the SAME affordance
     *  the workbench's own diagram has (its pickTable). Without a
     *  workbench callback the click falls back to switching this viewer
     *  to its Tables tab with the card highlighted, so the affordance
     *  never dead-ends. */
    const pickTable = (name: string) => {
        if (onOpenWorkbench) {
            onOpenWorkbench(name, "data");
            return;
        }
        setFocusedTable(name);
        setTab("tables");
    };

    /* "Structure ▸" on a table card opens the workbench's SCHEMA EDITOR
     *  on that table (the visual DDL surface — create / rename / drop
     *  tables and columns). */
    const openStructure = (name: string) => {
        onOpenWorkbench?.(name, "schema");
    };

    return (
        <div
            /* Full width — the same footprint the .sql schema viewer uses
             * (no max-w cap, no centering), so a wide editor pane shows the
             * diagram / card grid edge to edge. Zoom scales the WHOLE card
             * via the CSS zoom property: the card mixes absolute text-*
             * classes with em-based ones, so a font-size multiplier alone
             * never scaled everything — zoom multiplies every computed
             * length uniformly (fonts, paddings, badges, the diagram).
             * NO name/subtitle header row here — the file-viewer's single
             * header row carries the Database icon, the file name and the
             * tables/views/relations/rows subtitle (onSchemaMeta above). */
            className="p-4 md:p-6 pt-0 w-full"
            /* Font parity with the .sql source view (CodeViewSurface renders
             * 13×zoom px monospace): the root keeps 13px + CSS zoom so every
             * em-based text inside the .db card renders at the SAME effective
             * size as the .sql view — the primary content (table names,
             * column rows, results) reads identically in both viewers. */
            style={{fontSize: "13px", zoom: fontScale === 1 ? undefined : fontScale}}
        >
            {error && (
                <div
                    className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-400 mb-4">
                    {error}
                </div>
            )}
            {tables === null && !error && (
                // Schema-shaped skeleton while the table list loads (matches
                // the FileSkeleton sqlite shape: a schema rail of table
                // headers + row bars) — replaced the bare spinner line so the
                // loading state reads as "content arriving", and it only
                // clears when the schema read succeeded (or errored).
                <div className="space-y-3" aria-busy="true" aria-label={`Reading schema for ${fileName}…`}>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground justify-center">
                        <Loader2 className="size-3.5 animate-spin"/> Reading schema for {fileName}…
                    </div>
                    <div className="flex gap-3">
                        <div className="w-44 shrink-0 space-y-2">
                            {Array.from({length: 5}).map((_, i) => (
                                <Skeleton key={`st-${i}`} className="h-6 w-full rounded"/>
                            ))}
                        </div>
                        <div className="flex-1 space-y-2">
                            {Array.from({length: 6}).map((_, i) => (
                                <Skeleton key={`sr-${i}`} className="h-4 rounded"
                                          style={{width: `${88 - ((i * 11) % 34)}%`}}/>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* The view-mode schema tabs — the .sql file viewer's graphical
          schema (diagram / relations / ORM) for LIVE .db databases: the
          same ER diagram the workbench renders, fed by the API's table
          list, with the card grid (tables) one tab away. The strip shows
          for EVERY successfully read schema — including a ZERO-TABLE
          database, whose tabs each render their own friendly empty state
          instead of a blank pane. */}
            {tables && !error && (
                <>
                    <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-2 rounded-t-md">
                        <div className="flex overflow-hidden rounded-md border text-xs" role="tablist"
                             aria-label="Database view mode">
                            {(["diagram", "tables", "relations", "orm", "ddl"] as const).map((t) => (
                                <button
                                    key={t}
                                    type="button"
                                    role="tab"
                                    aria-selected={tab === t}
                                    onClick={() => setTab(t)}
                                    className={cn(
                                        "px-3 py-1.5 transition-colors",
                                        tab === t ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium" : "text-muted-foreground hover:bg-muted/60"
                                    )}
                                >
                                    {t === "diagram"
                                        ? "Schema Diagram"
                                        : t === "tables"
                                            ? "Tables"
                                            : t === "relations"
                                                ? "Relations"
                                                : t === "orm"
                                                    ? "ORM Models"
                                                    : "Schema SQL"}
                                </button>
                            ))}
                        </div>
                        {tab === "orm" && (
                            <div className="flex flex-wrap items-center gap-0.5 rounded-md border bg-background p-0.5"
                                 role="group" aria-label="ORM flavor">
                                {ORM_FLAVORS.map((f) => (
                                    <button
                                        key={f}
                                        type="button"
                                        onClick={() => setOrmFlavor(f)}
                                        aria-pressed={ormFlavor === f}
                                        title={ORM_FLAVOR_TITLES[f]}
                                        className={cn(
                                            "h-6 rounded px-2 text-[11px] font-medium transition-colors",
                                            ormFlavor === f
                                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                                        )}
                                    >
                                        {ORM_FLAVOR_LABELS[f]}
                                    </button>
                                ))}
                            </div>
                        )}
                        {(tab === "orm" || tab === "relations") && (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 gap-1 text-xs"
                                onClick={() => copyText(tab === "orm" ? "ORM models" : "Relations report", tab === "orm" ? ormCode : relationsText)}
                                title={tab === "orm" ? `Copy the generated ${ORM_FLAVOR_LABELS[ormFlavor]} output` : "Copy the relations report"}
                            >
                                Copy
                            </Button>
                        )}
                        {tab === "ddl" && ddlText !== null && (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 gap-1 text-xs"
                                onClick={() => copyText("Schema SQL", ddlText)}
                                title="Copy the whole schema's CREATE statements"
                            >
                                Copy
                            </Button>
                        )}
                        <span className="ml-auto text-[0.95em] text-muted-foreground" title={fileName}>
              {tableCount} table{tableCount === 1 ? "" : "s"} · {fkCount} relation{fkCount === 1 ? "" : "s"}
                            {viewCount ? ` · ${viewCount} view${viewCount === 1 ? "" : "s"}` : ""}
            </span>
                    </div>

                    <div className="min-h-0 rounded-b-md">
                        {tab === "diagram" ? (
                            <SchemaDiagram tables={tables} onPickTable={pickTable}/>
                        ) : tab === "relations" ? (
                            <pre className="p-4 font-mono text-[1em] whitespace-pre-wrap"
                                 aria-label="Foreign key relations">
                {relationsText}
              </pre>
                        ) : tab === "orm" ? (
                            ormTables.length === 0 ? (
                                <p className="p-4 text-[0.95em] text-muted-foreground">
                                    No tables yet — the ORM models appear once tables exist (create
                                    one in the workbench: SQL view, write mode ON).
                                </p>
                            ) : (
                                <div className="space-y-2 p-3">
                                    <p className="text-[0.85em] text-muted-foreground">
                                        {ORM_FLAVOR_DESCRIPTIONS[ormFlavor]}
                                    </p>
                                    <pre
                                        className="rounded-md border bg-muted/20 p-3 font-mono text-[1em] whitespace-pre-wrap"
                                        aria-label={`Generated ${ormFlavor} output`}>
                  {ormCode}
                </pre>
                                </div>
                            )
                        ) : tab === "ddl" ? (
                            /* ── The Schema SQL tab — the CREATE statements of every
                             *  object, straight from sqlite_master (lazy-loaded, see
                             *  loadDdl). One copy button up top, one scrollable <pre>. */
                            <div className="space-y-2 p-3">
                                <p className="text-[0.85em] text-muted-foreground">
                                    The schema content itself — every CREATE TABLE / VIEW / INDEX statement
                                    of this database, exactly as SQLite stores it.
                                </p>
                                {ddlLoading && (
                                    /* DDL-shaped skeleton — comment-header bars
                                     * alternating with code blocks, the shape the
                                     * CREATE statements paint. */
                                    <div className="space-y-2" aria-busy="true" aria-label="Reading the schema SQL…">
                                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                            <Loader2 className="size-3.5 animate-spin"/> Reading the schema SQL…
                                        </div>
                                        <div className="rounded-md border bg-muted/20 p-3">
                                            {Array.from({length: 6}).map((_, i) => (
                                                <Skeleton key={`ddl-${i}`} className="mb-1.5 h-3.5"
                                                          style={{width: `${88 - ((i * 12) % 36)}%`}}/>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {ddlError && !ddlLoading && (
                                    <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                                        {ddlError} —{" "}
                                        <button
                                            type="button"
                                            className="underline underline-offset-2"
                                            onClick={() => {
                                                setDdlText(null);
                                                setDdlError(null);
                                            }}
                                        >
                                            retry
                                        </button>
                                    </p>
                                )}
                                {!ddlLoading && !ddlError && ddlText !== null && (
                                    <pre
                                        className="rounded-md border bg-muted/20 p-3 font-mono text-[1em] whitespace-pre-wrap max-h-[60vh] overflow-auto"
                                        aria-label="Schema SQL (DDL)">
                    {ddlText}
                  </pre>
                                )}
                            </div>
                        ) : tables.length === 0 ? (
                            /* Zero-table database — a friendly empty state, never a
                             * blank grid (the tab strip above stays reachable). */
                            <p className="p-4 text-[0.95em] text-muted-foreground">
                                This database has no tables yet — open the workbench (write mode
                                ON) and CREATE one; every tab updates the moment it is saved.
                            </p>
                        ) : (
                            <div className="grid gap-3 sm:grid-cols-2 p-1">
                                {tables.map((t) => (
                                    <div key={`${t.type}-${t.name}`}
                                         className={cn(
                                             "rounded-lg border bg-card p-3",
                                             /* The diagram-pick highlight — the focused table's
                                              * card reads as "picked" until another is chosen. */
                                             focusedTable === t.name && "ring-2 ring-emerald-500/60"
                                         )}>
                                        <div className="flex items-center gap-2 mb-2">
                                            <Table2 className="size-3.5 text-emerald-500 shrink-0"/>
                                            <span className="text-[1em] font-semibold truncate">{t.name}</span>
                                            {t.type === "view" &&
                                              <Badge variant="outline" className="text-[9px] shrink-0">VIEW</Badge>}
                                            {t.rows !== null && (
                                                <Badge variant="secondary"
                                                       className="ml-auto text-[9px] shrink-0 tabular-nums">
                                                    {t.rows.toLocaleString()} rows
                                                </Badge>
                                            )}
                                            {/* ── BROWSE — open the workbench straight on this
                                                table's Data (GUI CRUD) view; the card stays
                                                highlighted for when the user returns to the tab. */}
                                            {t.type === "table" && onOpenWorkbench && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="ml-1 h-6 shrink-0 gap-1 px-1.5 text-[10px]"
                                                    onClick={() => {
                                                        setFocusedTable(t.name);
                                                        onOpenWorkbench(t.name, "data");
                                                    }}
                                                    title={`Browse and edit ${t.name} in the workbench's Data view`}
                                                >
                                                    <Eye className="size-3"/> Browse
                                                </Button>
                                            )}
                                            {/* ── STRUCTURE — open the workbench's SCHEMA EDITOR
                                                on this table (create / rename / drop tables and
                                                columns — the visual DDL surface). */}
                                            {t.type === "table" && onOpenWorkbench && (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-6 shrink-0 gap-1 px-1.5 text-[10px]"
                                                    onClick={() => openStructure(t.name)}
                                                    title={`Edit ${t.name}'s structure in the workbench's schema editor (write mode required)`}
                                                >
                                                    <PenLine className="size-3"/> Structure
                                                </Button>
                                            )}
                                        </div>
                                        <ul className="space-y-0.5">
                                            {t.columns.slice(0, 12).map((c) => (
                                                /* 1em = 13px root — the same effective size as the
                                                 * .sql source view's code lines (was 0.85em ≈ 11px,
                                                 * which made .db read noticeably smaller). */
                                                <li key={c.name} className="text-[1em] flex items-center gap-1.5">
                                                    {c.pk ? (
                                                        <KeyRound className="size-2.5 text-amber-500 shrink-0"/>
                                                    ) : (
                                                        (t.fks ?? []).some((f) => f.from === c.name) ? (
                                                            <Link2 className="size-2.5 text-icon-info shrink-0"/>
                                                        ) : (
                                                            <span className="size-2.5 shrink-0"/>
                                                        )
                                                    )}
                                                    <span className="truncate">{c.name}</span>
                                                    <span
                                                        className="ml-auto text-muted-foreground italic shrink-0">{c.type}</span>
                                                </li>
                                            ))}
                                            {t.columns.length > 12 && (
                                                <li className="text-[0.9em] text-muted-foreground">+{t.columns.length - 12} more…</li>
                                            )}
                                        </ul>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}
