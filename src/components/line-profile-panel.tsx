"use client";

/**
 * line-profile-panel — the ADVANCED, PERSISTENT output surface of Run ▸
 * Line & Memory Profile (rework, round 2).
 *
 * Round 1 gave the profiler an instant-open dialog. The user's follow-up:
 * "Line and Memory Profile needs to be more advanced than that. Also,
 * every time I click on it, it starts from scratch — why not add a new
 * tab below the replay or tutor, and when I click Line and Memory
 * Profile it opens that tab automatically, like record and play in the
 * menu?"
 *
 * This panel is that tab:
 *  • Run ▸ Line & Memory Profile now OPENS THE PROFILE TAB (the same
 *    setBottomPanelOpen + setBottomTab pattern Record & Replay uses)
 *    and starts a run into it — skeleton rows while profiling.
 *  • Every run ACCUMULATES in a session history (newest first, 20
 *    kept): file, mode, wall-clock duration, result — clicking one
 *    shows its full breakdown, nothing is ever "from scratch" again.
 *  • The detail view is a real profiler report: summary chips, a
 *    slowest-lines table with proportional bars and click-to-jump, the
 *    tracemalloc per-function table, and a COMPARISON against the
 *    previous run of the same file (total-time delta + per-line deltas
 *    with faster/slower arrows).
 *  • Export options mirror the Output panel's family: Markdown report,
 *    CSV per-line timings, raw JSON.
 *  • The editor's amber heat gutter is wired in: an indicator chip and
 *    a one-click clear.
 */
import * as React from "react";
import {Gauge, Loader2, Maximize2, MemoryStick, Minimize2, Timer, Trash2, TriangleAlert, Download} from "lucide-react";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Skeleton} from "@/components/ui/skeleton";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {cn} from "@/lib/utils";
import {
    buildPdfReport,
    downloadBlobFile,
    downloadTextFile,
    exportBaseName,
    renderHtmlToPngBlob,
} from "@/lib/trace-export";

/** The /api/line-profile response (unchanged from the dialog era). */
export interface LineProfileResult {
    ok: boolean;
    error?: string;
    lines?: Record<string, number>;
    slowest?: Array<{ line: number; us: number; text: string }>;
    totalUs?: number;
    memory?: Array<{ func: string; bytes: number; count: number }>;
}

/** One accumulated profile run (the session history entry). */
export interface LineProfileRun {
    id: string;
    fileName: string;
    folderSlug: string;
    fileSlug: string;
    mode: "line" | "memory" | "both";
    startedAt: number;
    /** Wall-clock profiling duration (null while running). */
    durationMs: number | null;
    phase: "running" | "done";
    result: LineProfileResult | null;
}

export type LineProfileMode = "line" | "memory" | "both";

/** Format microseconds for humans. */
function fmtUs(us: number): string {
    if (us >= 1_000_000) return `${(us / 1_000_000).toFixed(2)} s`;
    if (us >= 1_000) return `${(us / 1_000).toFixed(2)} ms`;
    return `${us.toFixed(0)} µs`;
}

/** Format bytes for humans. */
function fmtBytes(bytes: number): string {
    if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
}

/** Compact "3m ago" style relative time for the history rows. */
function timeAgo(at: number): string {
    const sec = Math.max(0, Math.round((Date.now() - at) / 1000));
    if (sec < 60) return `${sec}s ago`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
    if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
    return `${Math.floor(sec / 86400)}d ago`;
}

/* ── round 3 — the slowest-lines table's EXCEL-GRADE columns ──
 * "Slowest lines make the columns fit automatically and let me be
 * allowed to drag and fit the columns myself like excel": every column
 * has an id, a floor/ceiling and an AUTO width measured from the
 * actual cell text (canvas measureText — no layout thrash); the Source
 * column absorbs the remainder so the table always FILLS the panel.
 * A drag on a column border switches that column to MANUAL (persisted
 * at praxis.profileColWidths.v1, Excel-style); double-clicking a grip
 * or pressing "Auto-fit" returns it to measured. */

/** The slowest-lines table columns. */
const PROFILE_TABLE_COLUMNS = [
    {Id: "rank", Label: "#", Min: 30, Max: 64},
    {Id: "line", Label: "Line", Min: 46, Max: 90},
    {Id: "time", Label: "Time", Min: 58, Max: 120},
    {Id: "share", Label: "Share", Min: 120, Max: 260},
    {Id: "delta", Label: "Δ prev", Min: 62, Max: 110},
    {Id: "source", Label: "Source", Min: 140, Max: 720},
] as const;

type ProfileColumnId = (typeof PROFILE_TABLE_COLUMNS)[number]["Id"];

/** localStorage pocket for the manually dragged column widths. */
const PROFILE_COL_KEY = "praxis.profileColWidths.v1";

/** Load the persisted manual widths (partial — missing = auto). */
function loadManualColumnWidths(): Partial<Record<ProfileColumnId, number>> {
    try {
        const raw = window.localStorage.getItem(PROFILE_COL_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as Partial<Record<ProfileColumnId, number>>;
        const clean: Partial<Record<ProfileColumnId, number>> = {};
        for (const col of PROFILE_TABLE_COLUMNS) {
            const v = parsed[col.Id];
            if (typeof v === "number" && Number.isFinite(v) && v >= col.Min && v <= col.Max) {
                clean[col.Id] = Math.round(v);
            }
        }
        return clean;
    } catch {
        return {};
    }
}

/** Persist the manual widths (throttled by the caller). */
function saveManualColumnWidths(widths: Partial<Record<ProfileColumnId, number>>): void {
    try {
        window.localStorage.setItem(PROFILE_COL_KEY, JSON.stringify(widths));
    } catch {
        /* private mode */
    }
}

/** Measure the AUTO width of every column from the row data with an
 *  offscreen canvas (12px app mono font) — no DOM reads, no reflow. */
function measureAutoColumnWidths(
    rows: Array<{line: number; us: number; text: string}>,
    deltas: Array<string | null>,
    containerWidth: number
): Record<ProfileColumnId, number> {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const textWidth = (s: string) => (ctx ? ctx.measureText(s).width : s.length * 7.2);
    if (ctx) ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    const widthOf = (s: string) => textWidth(s);
    const cells = (col: ProfileColumnId): string[] => {
        const head = PROFILE_TABLE_COLUMNS.find((c) => c.Id === col)!.Label;
        const body = rows.slice(0, 250).map((r, i) => {
            switch (col) {
                case "rank": return String(i + 1);
                case "line": return `L${r.line}`;
                case "time": return fmtUs(r.us);
                case "share": return "100%";
                case "delta": return deltas[i] ?? "—";
                case "source": return r.text.trim().slice(0, 120);
            }
        });
        return [head, ...body];
    };
    const widths = {} as Record<ProfileColumnId, number>;
    let fixedSum = 0;
    for (const col of PROFILE_TABLE_COLUMNS) {
        if (col.Id === "source") continue;
        const longest = Math.max(...cells(col.Id).map(widthOf), 0);
        const w = Math.round(Math.min(col.Max, Math.max(col.Min, longest + 26)));
        widths[col.Id] = w;
        fixedSum += w;
    }
    // The Source column absorbs the remainder (min 140, max 720 / 55% of
    // the container) so the table fills the width without horizontal
    // scroll until the user drags it wider.
    const remainder = containerWidth - fixedSum;
    widths.source = Math.round(
        Math.min(Math.max(PROFILE_TABLE_COLUMNS[5]!.Min, remainder), Math.max(160, containerWidth * 0.55))
    );
    return widths;
}

/** HTML-escape for the profile's standalone exports. */
function escapeHtmlText(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/** The run's STANDALONE HTML export — the same "good view" family as
 *  the tutor/debugger exports (dark surface, badges, styled tables). */
function buildProfileHtml(run: LineProfileRun): string {
    const result = run.result;
    const slowest = result?.slowest ?? [];
    const memory = (result?.memory ?? []).filter((m) => m.bytes > 0);
    const maxUs = Math.max(...slowest.map((s) => s.us), 1);
    const maxBytes = Math.max(...memory.map((m) => m.bytes), 1);
    const slowRows = slowest
        .map((s, i) => {
            const share = (s.us / maxUs) * 100;
            return (
                `<tr>` +
                `<td class="num">${i + 1}</td>` +
                `<td class="num">L${s.line}</td>` +
                `<td class="num">${escapeHtmlText(fmtUs(s.us))}</td>` +
                `<td><span class="bar"><span class="fill" style="width:${Math.max(3, share).toFixed(0)}%"></span><span class="pct">${share.toFixed(0)}%</span></span></td>` +
                `<td class="src">${escapeHtmlText(s.text.trim() || "—")}</td>` +
                `</tr>`
            );
        })
        .join("\n");
    const memRows = memory
        .map((m) => {
            const share = (m.bytes / maxBytes) * 100;
            return (
                `<tr>` +
                `<td>${escapeHtmlText(m.func)}</td>` +
                `<td class="num">${escapeHtmlText(fmtBytes(m.bytes))}</td>` +
                `<td><span class="bar"><span class="fill sky" style="width:${Math.max(3, share).toFixed(0)}%"></span><span class="pct">${share.toFixed(0)}%</span></span></td>` +
                `<td class="num">${m.count}</td>` +
                `</tr>`
            );
        })
        .join("\n");
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Line &amp; Memory Profile — ${escapeHtmlText(run.fileName)}</title>
<style>
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { background:#0d1117; color:#c9d1d9; margin:0; padding:28px 32px 48px; font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
header { border-bottom:1px solid #30363d; padding-bottom:14px; margin-bottom:22px; }
header h1 { margin:0 0 6px; font-size:19px; color:#f0f6fc; }
header .meta { color:#8b949e; font-size:11.5px; }
h2 { color:#58a6ff; font-size:14.5px; margin:26px 0 10px; padding-bottom:5px; border-bottom:1px solid #21262d; }
table { border-collapse:collapse; width:100%; font-size:11.5px; }
th { text-align:left; color:#8b949e; font-weight:600; border-bottom:1px solid #30363d; padding:5px 10px 5px 0; white-space:nowrap; }
td { border-bottom:1px solid #21262d; padding:4px 10px 4px 0; vertical-align:top; }
td.num, th.num { text-align:right; }
.src { color:#8b949e; }
.bar { display:inline-flex; align-items:center; gap:8px; min-width:170px; }
.fill { display:inline-block; height:6px; border-radius:999px; background:#e3b341; min-width:3px; }
.fill.sky { background:#79c0ff; }
.pct { color:#8b949e; font-size:10.5px; }
.empty { color:#8b949e; font-style:italic; }
footer { margin-top:34px; color:#484f58; font-size:10.5px; border-top:1px solid #21262d; padding-top:10px; }
</style>
</head>
<body>
<header>
<h1>Line &amp; Memory Profile</h1>
<div class="meta">File: <strong>${escapeHtmlText(run.fileName)}</strong> · Mode: ${run.mode === "both" ? "timing + memory" : run.mode} · Total ${escapeHtmlText(fmtUs(result?.totalUs ?? 0))} · Profiled in ${((run.durationMs ?? 0) / 1000).toFixed(1)} s · ${new Date(run.startedAt).toLocaleString()}</div>
</header>
<h2>Slowest lines</h2>
${slowest.length === 0 ? `<p class="empty">(no per-line timings)</p>` : `<table><thead><tr><th class="num">#</th><th class="num">Line</th><th class="num">Time</th><th>Share</th><th>Source</th></tr></thead><tbody>${slowRows}</tbody></table>`}
${memory.length > 0 ? `<h2>Memory by function (tracemalloc)</h2><table><thead><tr><th>Function</th><th class="num">Bytes</th><th>Share</th><th class="num">Allocs</th></tr></thead><tbody>${memRows}</tbody></table>` : ""}
<footer>Exported from Praxis — self-contained document, opens offline in any browser.</footer>
</body>
</html>`;
}

/** The run's PDF report sections (rendered by buildPdfReport). */
function buildProfilePdfSections(run: LineProfileRun): Array<{
    title: string;
    paragraphs: string[];
    table?: {headers: string[]; rows: string[][]};
}> {
    const result = run.result;
    const slowest = result?.slowest ?? [];
    const memory = (result?.memory ?? []).filter((m) => m.bytes > 0);
    return [
        {
            title: "Summary",
            paragraphs: [
                `File: ${run.fileName}`,
                `Mode: ${run.mode === "both" ? "timing + memory" : run.mode}`,
                `Total traced time: ${fmtUs(result?.totalUs ?? 0)}`,
                `Profiled in ${((run.durationMs ?? 0) / 1000).toFixed(1)} s`,
                `Exported: ${new Date().toLocaleString()}`,
            ],
        },
        ...(slowest.length > 0
            ? [{
                title: "Slowest lines",
                paragraphs: [] as string[],
                table: {
                    headers: ["#", "Line", "Time", "Source"],
                    rows: slowest.slice(0, 200).map((s, i) => [
                        String(i + 1),
                        `L${s.line}`,
                        fmtUs(s.us),
                        s.text.trim().slice(0, 60) || "-",
                    ]),
                },
            }]
            : []),
        ...(memory.length > 0
            ? [{
                title: "Memory by function (tracemalloc)",
                paragraphs: [] as string[],
                table: {
                    headers: ["Function", "Bytes", "Allocs"],
                    rows: memory.slice(0, 100).map((m) => [m.func.slice(0, 44), fmtBytes(m.bytes), String(m.count)]),
                },
            }]
            : []),
    ];
}

/** The Markdown report for one run. */
function buildProfileMarkdown(run: LineProfileRun): string {
    const result = run.result;
    const lines: string[] = [];
    lines.push(`# Praxis Line & Memory Profile — ${run.fileName}`);
    lines.push("");
    lines.push(`- Recorded: ${new Date(run.startedAt).toLocaleString()}`);
    lines.push(`- File: ${run.fileName}`);
    lines.push(`- Mode: ${run.mode === "both" ? "timing + memory" : run.mode === "memory" ? "memory only" : "timing only"}`);
    if (run.durationMs !== null) lines.push(`- Profiling wall time: ${(run.durationMs / 1000).toFixed(2)} s`);
    lines.push("");
    if (!result?.ok) {
        lines.push("## Error");
        lines.push("");
        lines.push(result?.error ?? "The profile failed.");
        return lines.join("\n");
    }
    lines.push(`- Total traced time: ${result.totalUs ? fmtUs(result.totalUs) : "—"}`);
    lines.push("");
    const slowest = result.slowest ?? [];
    if (slowest.length > 0) {
        lines.push("## Slowest lines");
        lines.push("");
        lines.push("| Rank | Line | Time | Share | Source |");
        lines.push("|---:|---:|---:|---:|---|");
        const max = Math.max(...slowest.map((s) => s.us), 1);
        slowest.forEach((row, i) => {
            const share = ((row.us / max) * 100).toFixed(1);
            lines.push(`| ${i + 1} | ${row.line} | ${fmtUs(row.us)} | ${share}% | ${row.text.trim() || "—"} |`);
        });
        lines.push("");
    }
    const memory = (result.memory ?? []).filter((m) => m.bytes > 0);
    if (memory.length > 0) {
        lines.push("## Memory by function (tracemalloc)");
        lines.push("");
        lines.push("| Function | Bytes | Allocations |");
        lines.push("|---|---:|---:|");
        for (const m of memory) {
            lines.push(`| ${m.func} | ${fmtBytes(m.bytes)} | ${m.count} |`);
        }
        lines.push("");
    }
    const lineCount = Object.keys(result.lines ?? {}).length;
    if (lineCount > 0) {
        lines.push(`_${lineCount} lines carry heat marks in the editor gutter._`);
    }
    return lines.join("\n");
}

/** The per-line CSV for one run. */
function buildProfileCsv(run: LineProfileRun): string {
    const result = run.result;
    const rows = result?.slowest ?? [];
    const header = '"rank","line","microseconds","source"';
    const body = rows.map((row, i) => {
        const source = row.text.replace(/"/g, '""').replace(/\r?\n/g, "\\n").trim();
        return `${i + 1},${row.line},${row.us},"${source}"`;
    });
    return [header, ...body].join("\n");
}

export function LineProfilePanel({
                                     active,
                                     runs,
                                     selectedId,
                                     onSelect,
                                     onRemove,
                                     onClear,
                                     onRun,
                                     canRun,
                                     onGoToLine,
                                     heatActive,
                                     onClearHeat,
                                     mode,
                                     onModeChange,
                                 }: {
    active: boolean;
    runs: LineProfileRun[];
    selectedId: string | null;
    onSelect: (id: string) => void;
    onRemove: (id: string) => void;
    onClear: () => void;
    /** Start a new profile for the current file (the Run menu handler). */
    onRun: () => void;
    /** Whether a runnable Python file is open right now. */
    canRun: boolean;
    onGoToLine?: (line: number) => void;
    /** Whether the editor gutter currently shows profile heat. */
    heatActive: boolean;
    onClearHeat: () => void;
    mode: LineProfileMode;
    onModeChange: (mode: LineProfileMode) => void;
}) {
    // The selected run defaults to the newest when nothing is picked.
    const selected = runs.find((r) => r.id === selectedId) ?? runs[0] ?? null;
    const result = selected?.result ?? null;
    const hasLine = selected?.mode === "line" || selected?.mode === "both";
    const hasMemory = selected?.mode === "memory" || selected?.mode === "both";
    // Memoized: the `?? []` fallback would otherwise mint a fresh array
    // every render and invalidate the auto-width useMemo below (and
    // every other keyed consumer) on each pass.
    const slowest = React.useMemo(() => result?.slowest ?? [], [result]);
    const memory = (result?.memory ?? []).filter((m) => m.bytes > 0);
    const totalUs = result?.totalUs ?? 0;
    const maxUs = Math.max(...slowest.map((s) => s.us), 1);
    const maxBytes = Math.max(...memory.map((m) => m.bytes), 1);

    // The previous run of the SAME file (before the selected one) — the
    // baseline for the comparison chips and per-line deltas.
    const previousRun = React.useMemo(() => {
        if (!selected) return null;
        const sameFile = runs.filter(
            (r) => r.id !== selected.id
                && r.folderSlug === selected.folderSlug
                && r.fileSlug === selected.fileSlug
                && r.phase === "done"
                && r.result?.ok
        );
        return sameFile.find((r) => r.startedAt < selected.startedAt) ?? null;
    }, [runs, selected]);
    const previousTotal = previousRun?.result?.totalUs ?? null;
    const totalDelta = previousTotal && previousTotal > 0 && result?.ok
        ? (totalUs - previousTotal) / previousTotal
        : null;

    /** Per-line delta vs the previous run (null = no baseline row). */
    const lineDelta = (line: number, us: number): number | null => {
        const prevRow = previousRun?.result?.slowest?.find((s) => s.line === line);
        if (!prevRow || prevRow.us <= 0) return null;
        return (us - prevRow.us) / prevRow.us;
    };

    /* ── round 3 — "Show in large area" (the same CSS promotion
     * the Tutor and Time-travel debugger use) + the Excel-grade
     * slowest-lines columns. */
    const [expanded, setExpanded] = React.useState(false);
    // Escape exits the large area (capture-phase so the panel never
    // depends on where focus sits) — same pattern as the tutor/debugger.
    React.useEffect(() => {
        if (!expanded) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.stopPropagation();
                setExpanded(false);
            }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [expanded]);

    /** The delta cell TEXT per slowest row (feeds both the table and the
     *  auto-fit measurement). */
    const deltaLabels = React.useMemo(
        () => slowest.map((row) => {
            const delta = lineDelta(row.line, row.us);
            return delta === null ? null : `${delta <= 0 ? "▼" : "▲"} ${Math.abs(delta * 100).toFixed(0)}%`;
        }),
        // lineDelta closes over previousRun (stable per render pass).
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [slowest, previousRun]
    );

    /** The table's scroll container width — drives the auto-fit math. */
    const tableHostRef = React.useRef<HTMLDivElement | null>(null);
    const [tableHostWidth, setTableHostWidth] = React.useState(720);
    React.useEffect(() => {
        const el = tableHostRef.current;
        if (!el || typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(() => {
            setTableHostWidth((prev) => {
                const w = el.clientWidth || 720;
                return Math.abs(w - prev) < 4 ? prev : w;
            });
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, [hasLine]);

    /** AUTO widths — measured from the cell text (canvas), Source
     *  absorbs the remainder. Recomputed whenever the data or the host
     *  width changes. */
    const autoWidths = React.useMemo(
        () => measureAutoColumnWidths(slowest, deltaLabels, tableHostWidth),
        [slowest, deltaLabels, tableHostWidth]
    );

    /** MANUAL widths (null = auto) — dragged per column, persisted at
     *  praxis.profileColWidths.v1 so the user's layout survives page
     *  reloads, exactly like an Excel sheet's saved column widths. */
    const [manualWidths, setManualWidths] = React.useState<Partial<Record<ProfileColumnId, number>>>(() =>
        typeof window === "undefined" ? {} : loadManualColumnWidths()
    );
    React.useEffect(() => {
        saveManualColumnWidths(manualWidths);
    }, [manualWidths]);

    /** The EFFECTIVE width per column (manual wins, else auto). */
    const effectiveWidth = (id: ProfileColumnId): number => manualWidths[id] ?? autoWidths[id] ?? 120;

    /** Excel-style drag-resize — pointer-captured so the drag survives
     *  leaving the grip; clamped to the column's floor/ceiling. */
    const colDragRef = React.useRef<{id: ProfileColumnId; startX: number; startW: number} | null>(null);
    const beginColumnResize = (id: ProfileColumnId) => (e: React.PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        colDragRef.current = {id, startX: e.clientX, startW: effectiveWidth(id)};
        try {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
            /* capture unsupported */
        }
    };
    const moveColumnResize = (e: React.PointerEvent) => {
        const drag = colDragRef.current;
        if (!drag) return;
        const col = PROFILE_TABLE_COLUMNS.find((c) => c.Id === drag.id)!;
        const next = Math.round(Math.min(col.Max, Math.max(col.Min, drag.startW + (e.clientX - drag.startX))));
        setManualWidths((prev) => (prev[drag.id] === next ? prev : {...prev, [drag.id]: next}));
    };
    const endColumnResize = (e: React.PointerEvent) => {
        colDragRef.current = null;
        try {
            (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
        } catch {
            /* not captured */
        }
    };
    /** Double-click a grip (or the Auto-fit button) → that column (or
     *  all of them) returns to the measured auto width. */
    const resetColumn = (id: ProfileColumnId) => {
        setManualWidths((prev) => {
            const next = {...prev};
            delete next[id];
            return next;
        });
    };
    const resetAllColumns = () => setManualWidths({});

    /** Export the selected run in one of the six formats (round
     *  3: + styled HTML "good view", PNG image and a real PDF — the
     *  same export family the Tutor tab carries; the menu layers above
     *  the z-[81] large-area panel). */
    const exportAs = async (format: "md" | "csv" | "json" | "html" | "png" | "pdf") => {
        if (!selected || !selected.result) return;
        const base = exportBaseName(selected.fileName);
        if (format === "md") {
            downloadTextFile(buildProfileMarkdown(selected), `${base}-profile.md`, "text/markdown");
        } else if (format === "csv") {
            downloadTextFile(buildProfileCsv(selected), `${base}-profile-lines.csv`, "text/csv");
        } else if (format === "json") {
            downloadTextFile(
                JSON.stringify(
                    {
                        exportedAt: new Date().toISOString(),
                        fileName: selected.fileName,
                        mode: selected.mode,
                        startedAt: new Date(selected.startedAt).toISOString(),
                        durationMs: selected.durationMs,
                        result: selected.result,
                    },
                    null,
                    2
                ),
                `${base}-profile.json`,
                "application/json"
            );
        } else if (format === "html") {
            downloadTextFile(buildProfileHtml(selected), `${base}-profile.html`, "text/html");
        } else if (format === "png") {
            try {
                const blob = await renderHtmlToPngBlob(buildProfileHtml(selected));
                downloadBlobFile(blob, `${base}-profile.png`);
            } catch (err) {
                console.error("[praxis] profile PNG export failed", err);
                return;
            }
        } else {
            try {
                const blob = await buildPdfReport(
                    "Line & Memory Profile",
                    `${selected.fileName} - total ${fmtUs(selected.result.totalUs ?? 0)} - exported ${new Date().toLocaleString()}`,
                    buildProfilePdfSections(selected)
                );
                downloadBlobFile(blob, `${base}-profile.pdf`);
            } catch (err) {
                console.error("[praxis] profile PDF export failed", err);
                return;
            }
        }
    };

    return (
        <>
            {/* Large-area backdrop (round 3) — click anywhere to
                exit, exactly like the Tutor / Time-travel debugger. */}
            {expanded && (
                <div
                    className="fixed inset-0 z-[80] bg-black/60"
                    onClick={() => setExpanded(false)}
                    aria-hidden
                />
            )}
            <section
                aria-label="Line and memory profile"
                className={cn(
                    "min-h-0 flex flex-col",
                    expanded
                        ? "fixed left-[5vw] top-[5vh] z-[81] h-[90vh] w-[90vw] rounded-lg border bg-background shadow-2xl"
                        : cn("h-full", active ? "flex" : "hidden")
                )}
            >
            {/* header row — mode selector, run, export, heat, clear */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-2 pt-3">
                <Gauge className="size-4 text-amber-500" aria-hidden/>
                <p className="text-sm font-semibold">Line &amp; Memory Profile</p>
                {/* mode selector — what the NEXT run records */}
                <div className="flex items-center rounded-md border p-0.5" role="group"
                     aria-label="Profiler mode">
                    {(["line", "both", "memory"] as const).map((m) => (
                        <button
                            key={m}
                            type="button"
                            onClick={() => onModeChange(m)}
                            aria-pressed={mode === m}
                            title={
                                m === "line" ? "Time every line (gutter heat)"
                                    : m === "memory" ? "tracemalloc per-function deltas only"
                                        : "Both per-line timing and memory"
                            }
                            className={cn(
                                "rounded px-2 py-0.5 text-[11px] transition-colors",
                                mode === m
                                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                    : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            {m === "line" ? "Timing" : m === "both" ? "Both" : "Memory"}
                        </button>
                    ))}
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    {/* heat gutter indicator + clear */}
                    {heatActive && (
                        <Badge variant="outline"
                               className="gap-1 border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-600 dark:text-amber-400"
                               title="The editor gutter shows per-line heat from the latest profile">
                            heat in gutter
                        </Badge>
                    )}
                    {heatActive && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-muted-foreground"
                            onClick={onClearHeat}
                            title="Remove the amber heat marks from the editor gutter"
                        >
                            Clear heat
                        </Button>
                    )}
                    {/* export options for the selected run — the Tutor
                        tab's family (round 3: styled HTML / PNG / PDF on
                        top of MD / CSV / JSON). The content layers at
                        z-[90] so it opens ABOVE the z-[81] large-area
                        panel. */}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm" className="h-7 gap-1 text-xs"
                                    disabled={!selected?.result}
                                    aria-label="Export the selected profile run"
                                    title="Export the selected run — styled HTML, PNG image, PDF report, Markdown, CSV line timings or raw JSON">
                                <Download className="size-3"/>
                                Export
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="z-[90]">
                            <DropdownMenuItem onClick={() => void exportAs("html")}>
                                Styled HTML report (.html)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void exportAs("png")}>
                                PNG image (.png)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void exportAs("pdf")}>
                                PDF report (.pdf)
                            </DropdownMenuItem>
                            <DropdownMenuSeparator/>
                            <DropdownMenuItem onClick={() => void exportAs("md")}>
                                Markdown report (.md)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void exportAs("csv")}>
                                Line timings (.csv)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void exportAs("json")}>
                                Raw result (.json)
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {runs.length > 0 && (
                        <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs text-muted-foreground"
                                onClick={onClear} title="Remove every profile run from this session">
                            <Trash2 className="size-3"/>
                            Clear
                        </Button>
                    )}
                    {/* round 3 — show in large area (like the Tutor
                        tab): the whole report at 90% of the screen. */}
                    <Button
                        variant="outline"
                        size="icon"
                        className="size-7"
                        onClick={() => setExpanded((v) => !v)}
                        aria-label={expanded ? "Exit the large area" : "Show in large area"}
                        aria-expanded={expanded}
                        title={expanded ? "Back to the bottom panel (Esc)" : "Show in large area — 90% of the screen, centered (like the Tutor tab; Esc to exit)"}
                    >
                        {expanded ? <Minimize2 className="size-3.5"/> : <Maximize2 className="size-3.5"/>}
                    </Button>
                    <Button size="sm" className="h-7 gap-1.5 text-xs" disabled={!canRun} onClick={onRun}
                            title={canRun
                                ? "Profile the current script (adds a run to the history)"
                                : "Open a Python file to profile it"}>
                        <Timer className="size-3"/>
                        Run profile
                    </Button>
                </div>
            </div>

            {/* body — history sidebar + detail */}
            <div className="flex-1 min-h-0 flex gap-0 border-t">
                {/* history sidebar (newest first) */}
                <aside className="w-64 shrink-0 border-r overflow-y-auto p-2 space-y-1"
                       aria-label="Profile run history" role="list">
                    {runs.length === 0 ? (
                        <p className="px-2 py-4 text-[11px] leading-relaxed text-muted-foreground">
                            No runs yet — Run ▸ Line &amp; Memory Profile (or the Run profile button)
                            starts one. Every run accumulates here for the whole session.
                        </p>
                    ) : (
                        runs.map((r) => (
                            <div
                                key={r.id}
                                role="listitem"
                                onClick={() => onSelect(r.id)}
                                className={cn(
                                    "group cursor-pointer rounded-md border px-2 py-1.5 transition-colors",
                                    selected?.id === r.id
                                        ? "border-amber-500/50 bg-amber-500/10"
                                        : "border-border hover:bg-muted/50"
                                )}
                                aria-current={selected?.id === r.id}
                            >
                                <div className="flex items-center gap-1.5">
                                    {r.phase === "running" ? (
                                        <Loader2 className="size-3 shrink-0 animate-spin text-amber-500" aria-hidden/>
                                    ) : (
                                        <span
                                            className={cn(
                                                "size-2 shrink-0 rounded-full",
                                                r.result?.ok ? "bg-emerald-500" : "bg-red-500"
                                            )}
                                            aria-hidden
                                        />
                                    )}
                                    {/* full file name — wraps, never truncates */}
                                    <p className="min-w-0 flex-1 break-all text-[11px] font-medium leading-tight"
                                       title={r.fileName}>
                                        {r.fileName || "—"}
                                    </p>
                                    <button
                                        type="button"
                                        aria-label={`Remove the profile run of ${r.fileName}`}
                                        title="Remove this run from the history"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onRemove(r.id);
                                        }}
                                        className="opacity-0 transition-opacity group-hover:opacity-100 text-muted-foreground hover:text-red-400"
                                    >
                                        <Trash2 className="size-3"/>
                                    </button>
                                </div>
                                <p className="pl-4 text-[10px] text-muted-foreground">
                                    {timeAgo(r.startedAt)}
                                    {" · "}
                                    {r.mode === "both" ? "timing+mem" : r.mode === "memory" ? "memory" : "timing"}
                                    {r.phase === "done" && r.result?.ok && r.result.totalUs
                                        ? ` · ${fmtUs(r.result.totalUs)}`
                                        : ""}
                                    {r.phase === "done" && !r.result?.ok ? " · failed" : ""}
                                </p>
                            </div>
                        ))
                    )}
                </aside>

                {/* detail — the selected run's report */}
                <div className="flex-1 min-w-0 overflow-y-auto p-3 space-y-3" role="region"
                     aria-label="Selected profile run details">
                    {!selected ? (
                        <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                            Select a run on the left — or start one.
                        </div>
                    ) : selected.phase === "running" ? (
                        <div className="space-y-3" role="status" aria-label={`Profiling ${selected.fileName}`}>
                            <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2.5">
                                <Timer className="size-4 animate-pulse text-amber-500 shrink-0"/>
                                <p className="text-xs">
                                    Profiling <span className="font-medium break-all">{selected.fileName}</span> —
                                    the tracer runs every line and records timing
                                    {hasMemory ? " and tracemalloc deltas" : ""}. The report fills in here the
                                    moment it lands.
                                </p>
                            </div>
                            <Skeleton className="h-8 w-2/3 rounded-md"/>
                            <Skeleton className="h-40 w-full rounded-md"/>
                            <Skeleton className="h-24 w-1/2 rounded-md"/>
                        </div>
                    ) : !result?.ok ? (
                        <div className="flex flex-col items-center justify-center gap-3 p-6 text-center">
                            <p className="max-w-md rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-400"
                               role="alert">
                                {result?.error ?? "The profile failed."}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                                Recorded {timeAgo(selected.startedAt)} — {selected.fileName}
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* summary chips + comparison */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="secondary" className="text-[10px]">
                                    total {fmtUs(totalUs)}
                                </Badge>
                                {slowest.length > 0 && (
                                    <Badge variant="outline" className="text-[10px]"
                                           title="The single slowest line">
                                        slowest L{slowest[0]!.line} · {fmtUs(slowest[0]!.us)}
                                    </Badge>
                                )}
                                {memory.length > 0 && (
                                    <Badge variant="outline" className="gap-1 text-[10px]"
                                           title="The function that allocated the most">
                                        <MemoryStick className="size-2.5"/>
                                        {memory[0]!.func} · {fmtBytes(memory[0]!.bytes)}
                                    </Badge>
                                )}
                                {selected.durationMs !== null && (
                                    <Badge variant="outline" className="text-[10px]"
                                           title="Wall-clock time of the profiling run itself">
                                        profiled in {(selected.durationMs / 1000).toFixed(1)} s
                                    </Badge>
                                )}
                                {/* total-time delta vs the previous run of the same file */}
                                {totalDelta !== null && (
                                    <Badge variant="outline"
                                           className={cn(
                                               "gap-1 text-[10px]",
                                               totalDelta <= 0
                                                   ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                                   : "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400"
                                           )}
                                           title={`Total traced time vs the previous run of this file (${fmtUs(previousTotal ?? 0)})`}>
                                        {totalDelta <= 0 ? "▼" : "▲"} {Math.abs(totalDelta * 100).toFixed(0)}% vs previous
                                    </Badge>
                                )}
                            </div>

                            {/* slowest lines — bars + jump + delta +
                                (round 3) AUTO-FIT columns with
                                Excel-style drag-to-resize grips and an
                                Auto-fit reset. */}
                            {hasLine && (
                                <div className="overflow-hidden rounded-md border">
                                    <div className="flex items-center gap-1.5 border-b bg-muted/40 px-2.5 py-1.5">
                                        <Timer className="size-3 text-muted-foreground" aria-hidden/>
                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                            Slowest lines
                                        </span>
                                        <span className="text-[10px] text-muted-foreground">
                                            click a row to jump · drag a column border to resize
                                        </span>
                                        {/* Auto-fit — returns every manually dragged
                                            column to its measured width (double-clicking
                                            a single grip resets just that one). */}
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="ml-auto h-6 gap-1 px-2 text-[10px] text-muted-foreground"
                                            onClick={resetAllColumns}
                                            disabled={Object.keys(manualWidths).length === 0}
                                            aria-label="Auto-fit the slowest-lines columns"
                                            title="Auto-fit — reset every column to its measured width (double-click a column border to reset one)"
                                        >
                                            <Timer className="size-3"/>
                                            Auto-fit
                                        </Button>
                                    </div>
                                    {slowest.length === 0 ? (
                                        <p className="p-3 text-xs text-muted-foreground">
                                            No per-line timings recorded for this run.
                                        </p>
                                    ) : (
                                        <div ref={tableHostRef} className="max-h-72 overflow-auto">
                                            <table className="text-xs" role="grid"
                                                   style={{tableLayout: "fixed", width: "100%", minWidth: PROFILE_TABLE_COLUMNS.reduce((sum, c) => sum + effectiveWidth(c.Id), 0)}}>
                                                <colgroup>
                                                    {PROFILE_TABLE_COLUMNS.map((col) => (
                                                        <col key={col.Id} style={{width: effectiveWidth(col.Id)}}/>
                                                    ))}
                                                </colgroup>
                                                <thead className="sticky top-0 bg-muted">
                                                <tr className="[&>th]:border-b" role="row">
                                                    {PROFILE_TABLE_COLUMNS.map((col, colIndex) => (
                                                        <th key={col.Id}
                                                            className={cn(
                                                                "relative px-2 py-1 text-left font-medium",
                                                                (col.Id === "rank" || col.Id === "line") && "text-left"
                                                            )}
                                                            scope="col"
                                                            aria-label={`${col.Label} column — drag the border to resize`}
                                                        >
                                                            {col.Label}
                                                            {/* The Excel-style resize grip — every column
                                                                except the last one gets one on its right
                                                                border; pointer-captured, clamped to the
                                                                column's floor/ceiling, double-click resets
                                                                to the measured auto width. */}
                                                            {colIndex < PROFILE_TABLE_COLUMNS.length - 1 && (
                                                                <span
                                                                    role="separator"
                                                                    aria-orientation="vertical"
                                                                    aria-label={`Resize the ${col.Label} column`}
                                                                    title="Drag to resize — double-click to auto-fit this column"
                                                                    onPointerDown={beginColumnResize(col.Id)}
                                                                    onPointerMove={moveColumnResize}
                                                                    onPointerUp={endColumnResize}
                                                                    onPointerCancel={endColumnResize}
                                                                    onDoubleClick={() => resetColumn(col.Id)}
                                                                    className={cn(
                                                                        "absolute right-0 top-0 h-full w-1.5 cursor-ew-resize touch-none z-10",
                                                                        "bg-transparent hover:bg-amber-500/50 transition-colors",
                                                                        manualWidths[col.Id] !== undefined && "bg-amber-500/25"
                                                                    )}
                                                                />
                                                            )}
                                                        </th>
                                                    ))}
                                                </tr>
                                                </thead>
                                                <tbody>
                                                {slowest.map((row, i) => {
                                                    const share = row.us / maxUs;
                                                    const deltaLabel = deltaLabels[i];
                                                    return (
                                                        <tr
                                                            key={`${row.line}-${i}`}
                                                            role="row"
                                                            className={cn(
                                                                "[&>td]:border-b",
                                                                onGoToLine && "cursor-pointer hover:bg-muted/50"
                                                            )}
                                                            onClick={onGoToLine ? () => onGoToLine(row.line) : undefined}
                                                            title={onGoToLine ? `Jump to line ${row.line} in the editor` : row.text}
                                                        >
                                                            <td className="px-2 py-1 text-muted-foreground" role="cell">{i + 1}</td>
                                                            <td className="px-2 py-1 font-mono" role="cell">L{row.line}</td>
                                                            <td className="px-2 py-1 font-mono whitespace-nowrap" role="cell">
                                                                {fmtUs(row.us)}
                                                            </td>
                                                            <td className="px-2 py-1" role="cell">
                        <span className="flex items-center gap-1.5">
                          <span className="h-1.5 rounded-full bg-amber-500/70"
                                style={{width: `${Math.max(3, share * 100)}%`}} aria-hidden/>
                          <span className="text-[10px] text-muted-foreground">
                            {(share * 100).toFixed(0)}%
                          </span>
                        </span>
                                                            </td>
                                                            <td className="px-2 py-1 whitespace-nowrap" role="cell">
                                                                {deltaLabel === null ? (
                                                                    <span className="text-muted-foreground">—</span>
                                                                ) : (
                                                                    <span className={cn(
                                                                        "font-mono text-[10px]",
                                                                        deltaLabel.startsWith("▼")
                                                                            ? "text-emerald-600 dark:text-emerald-400"
                                                                            : "text-red-600 dark:text-red-400"
                                                                    )}>
                                                                        {deltaLabel}
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="overflow-hidden text-ellipsis whitespace-nowrap px-2 py-1 font-mono text-muted-foreground"
                                                                role="cell" title={row.text}>
                                                                {row.text.trim() || "—"}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* tracemalloc per-function table */}
                            {hasMemory && (
                                <div className="overflow-hidden rounded-md border">
                                    <div className="flex items-center gap-1.5 border-b bg-muted/40 px-2.5 py-1.5">
                                        <MemoryStick className="size-3 text-muted-foreground" aria-hidden/>
                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                            Memory by function (tracemalloc)
                                        </span>
                                    </div>
                                    {memory.length === 0 ? (
                                        <p className="p-3 text-xs text-muted-foreground">
                                            No positive memory deltas recorded for this run.
                                        </p>
                                    ) : (
                                        <div className="max-h-60 overflow-y-auto">
                                            <table className="w-full text-xs" role="grid">
                                                <thead className="sticky top-0 bg-muted">
                                                <tr className="[&>th]:border-b" role="row">
                                                    <th className="px-2 py-1 text-left font-medium" scope="col">Function</th>
                                                    <th className="px-2 py-1 text-left font-medium" scope="col">Bytes</th>
                                                    <th className="w-1/4 px-2 py-1 text-left font-medium" scope="col">Share</th>
                                                    <th className="px-2 py-1 text-left font-medium" scope="col">Allocs</th>
                                                </tr>
                                                </thead>
                                                <tbody>
                                                {memory.map((m, i) => (
                                                    <tr key={`${m.func}-${i}`} className="[&>td]:border-b" role="row">
                                                        <td className="max-w-0 truncate px-2 py-1 font-mono" role="cell"
                                                            title={m.func}>{m.func}</td>
                                                        <td className="px-2 py-1 font-mono whitespace-nowrap" role="cell">
                                                            {fmtBytes(m.bytes)}
                                                        </td>
                                                        <td className="px-2 py-1" role="cell">
                        <span className="flex items-center gap-1.5">
                          <span className="h-1.5 rounded-full bg-sky-500/70"
                                style={{width: `${Math.max(3, (m.bytes / maxBytes) * 100)}%`}} aria-hidden/>
                        </span>
                                                        </td>
                                                        <td className="px-2 py-1 font-mono text-muted-foreground" role="cell">
                                                            {m.count}
                                                        </td>
                                                    </tr>
                                                ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* gutter hint */}
                            <p className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] leading-relaxed">
                                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-500" aria-hidden/>
                                {heatActive
                                    ? "The amber heat marks in the editor gutter come from the selected run — the darker the mark, the hotter the line."
                                    : "Selecting a finished run paints its per-line heat marks into the editor gutter."}
                            </p>
                        </>
                    )}
                </div>
            </div>
        </section>
        </>
    );
}