"use client";

import * as React from "react";
import Link from "next/link";
import {Play, Square} from "lucide-react";
import {cn} from "@/lib/utils";

/**
 * LandingDemo — the LIVE, READ-ONLY Praxam editor demo on the public
 * landing page: a miniature of the real IDE surface (menu strip, tab
 * bar, breadcrumbs, line numbers, syntax-colored Python, a minimap
 * column, a status bar) running a pre-scripted, deterministic demo
 * script, plus the structured Output panel the app is known for —
 * stdout, a captured figure, a DataFrame table and the variable
 * explorer — as switchable tabs, and a live-collaboration presence
 * chip so the "encrypted collab" pillar is visible at a glance.
 *
 * Deliberately NOT the real 16k-line IDE: the landing page must stay
 * light and server-rendered for search engines. What it proves is the
 * core promise — write Python, press Run, see stdout AND the captured
 * results — with zero install and zero keys. The visitor's next
 * click ("Open the real IDE") launches the full application.
 *
 * Read-only by design: the code cannot be edited here (the real
 * editing surface lives in the app); switching files, switching
 * output tabs, running and watching the typewriter output ARE
 * interactive. The output respects prefers-reduced-motion (the final
 * state renders immediately).
 */

/* ── The demo corpus ──────────────────────────────────────────── */

/** The star file — small, honest, and it produces a figure. The lines
 *  stay short so the code never clips at the pane edge (the visitor
 *  reads the WHOLE script at a glance — no horizontal scroll). */
const DEMO_PY = [
    '"""Estimate pi with random darts, then plot it."""',
    "import random",
    "",
    "def estimatePi(darts):",
    '    """Throw darts; count the quarter-circle hits."""',
    "    inside = 0",
    "    for i in range(darts):",
    "        x, y = random.random(), random.random()",
    "        if x * x + y * y <= 1.0:",
    "            inside += 1",
    "    return 4.0 * inside / darts",
    "",
    "for n in (100, 1_000, 10_000, 100_000):",
    '    print(f"{n:>7,d} darts -> pi ~ {estimatePi(n):.4f}")',
    "",
    'print("Figure captured: converging on pi.")',
].join("\n");

/** The companion file — shows that the IDE browses data too. */
const DEMO_CSV = [
    "darts,estimate",
    "100,3.1200",
    "1000,3.1280",
    "10000,3.1428",
    "100000,3.14192",
].join("\n");

/** The third tab — a SQL glance, because the workbench ships with the IDE. */
const DEMO_SQL = [
    "-- results.db — the runs land in SQLite, query them where they are.",
    "SELECT darts, ROUND(estimate, 4) AS pi_hat",
    "FROM runs",
    "ORDER BY darts;",
].join("\n");

/** The scripted OUTPUT of the demo run (typewriter lines). */
const DEMO_OUTPUT_LINES = [
    "$ python HelloPraxam.py",
    "    100 darts -> pi ≈ 3.1600",
    "  1,000 darts -> pi ≈ 3.1280",
    " 10,000 darts -> pi ≈ 3.1428",
    "100,000 darts -> pi ≈ 3.1419",
    "Figure captured: the estimate converges on pi.",
];

/** The DataFrame the Table tab renders (mirrors the CSV above). */
const DEMO_TABLE: Array<[string, string, string]> = [
    ["100", "3.1200", "quartet"],
    ["1,000", "3.1280", "ensemble"],
    ["10,000", "3.1428", "crowd"],
    ["100,000", "3.14192", "swarm"],
];

/** The Variables the Variables tab renders after the run. */
const DEMO_VARIABLES: Array<[string, string, string]> = [
    ["darts", "int", "100_000"],
    ["inside", "int", "78_548"],
    ["estimate", "float", "3.14192"],
    ["x, y", "float", "0.7291, 0.1994"],
];

/** The four output tabs the visitor can switch between. */
type OutputTab = "output" | "figure" | "table" | "variables";
const OUTPUT_TABS: Array<{key: OutputTab; label: string}> = [
    {key: "output", label: "Output"},
    {key: "figure", label: "Figure 1"},
    {key: "table", label: "Table"},
    {key: "variables", label: "Variables"},
];

/* ── The captured figure — an advanced miniature chart ─────────── */

/** The convergence chart: axes, gridlines, the true-pi reference, the
 *  estimate trajectory with point markers and end label — the same
 *  story a real matplotlib capture tells, drawn in a few KB of SVG. */
function ConvergenceFigure() {
    // The four estimates, mapped into the plot area.
    const points = [
        {x: 48, y: 52},
        {x: 118, y: 50},
        {x: 188, y: 42},
        {x: 258, y: 37},
    ];
    const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
    return (
        <svg
            viewBox="0 0 300 78"
            className="h-full w-full"
            role="img"
            aria-label="A line chart: the pi estimate converging toward 3.1416 as darts increase"
        >
            {/* The plot frame + horizontal gridlines. */}
            <rect x="34" y="8" width="258" height="54" fill="none" stroke="currentColor" strokeOpacity="0.15" strokeWidth="0.75"/>
            {[22, 36, 50].map((y) => (
                <line key={y} x1="34" y1={y} x2="292" y2={y} stroke="currentColor" strokeOpacity="0.08" strokeWidth="0.5"/>
            ))}
            {/* The true-pi reference line + its label. */}
            <line x1="34" y1="35.5" x2="292" y2="35.5" stroke="#10b981" strokeDasharray="4 3" strokeWidth="1"/>
            <text x="296" y="37.5" fontSize="6" fill="#10b981">π</text>
            {/* The Y axis ticks. */}
            {["3.12", "3.14", "3.16"].map((t, i) => (
                <text key={t} x="12" y={[26, 39, 52][i]} fontSize="5.5" fill="#a1a1aa">{t}</text>
            ))}
            {/* The estimate trajectory + markers. */}
            <path d={path} fill="none" stroke="#0ea5e9" strokeWidth="1.5"/>
            {points.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r="2.4" fill="#0ea5e9"/>
            ))}
            {/* The final point's value callout. */}
            <text x={points[3].x - 34} y={points[3].y - 7} fontSize="5.5" fill="#0ea5e9">3.14192</text>
            {/* X ticks. */}
            {[48, 118, 188, 258].map((x, i) => (
                <text key={x} x={x - 10} y="70" fontSize="6" fill="#a1a1aa">10{["²", "³", "⁴", "⁵"][i]}</text>
            ))}
            <text x="34" y="76" fontSize="5.5" fill="#a1a1aa">darts →</text>
            <text x="34" y="6" fontSize="5.5" fill="#a1a1aa">estimate vs. darts (matplotlib capture)</text>
        </svg>
    );
}

/** The minimap — a miniature text render: each line becomes up to
 *  three tiny bars whose widths and indents MIRROR the line's real
 *  shape (docstring amber, keywords sky, numbers violet, blanks
 *  sparse), with the viewport bracket over the visible middle. The
 *  old single-blob bars read as a colored smudge — this reads as
 *  text. */
function Minimap() {
    // One row per source line: [indent, width, kind] fragments.
    const rows: Array<Array<[number, number, string]>> = [
        [[0, 14, "amber"]],
        [[0, 5, "sky"], [6, 8, "sky"]],
        [],
        [[0, 3, "sky"], [4, 11, "violet"]],
        [[4, 10, "amber"]],
        [[4, 8, "sky"]],
        [[4, 6, "sky"]],
        [[8, 7, "sky"], [16, 9, "sky"]],
        [[8, 10, "sky"]],
        [[8, 8, "sky"]],
        [[4, 6, "sky"], [11, 9, "sky"]],
        [],
        [[0, 3, "sky"], [4, 12, "violet"]],
        [[4, 14, "sky"]],
        [],
        [[0, 15, "amber"]],
    ];
    return (
        <div className="flex w-7 shrink-0 flex-col gap-[2px] border-l border-border/40 bg-muted/20 px-1 py-2" aria-hidden="true">
            {rows.map((frags, i) => (
                <span key={i} className="relative flex h-[3px] items-center gap-[2px]">
                    {frags.map(([indent, width, kind], j) => (
                        <span
                            key={j}
                            style={{marginLeft: j === 0 ? `${Math.min(indent, 8)}px` : undefined, width: `${Math.min(width * 1.1, 18)}px`}}
                            className={cn(
                                "h-full rounded-[1px]",
                                kind === "amber" && "bg-amber-400/70",
                                kind === "sky" && "bg-icon-info/60",
                                kind === "violet" && "bg-violet-400/70"
                            )}
                        />
                    ))}
                    {/* The viewport bracket over the visible middle. */}
                    {i >= 5 && i < 11 && (
                        <span className="absolute -inset-y-[3px] -inset-x-[3px] rounded-sm border border-emerald-500/60"/>
                    )}
                </span>
            ))}
        </div>
    );
}

/* ── A tiny deterministic Python highlighter ─────────────────── */

/** One rendered token: text + its color class. */
interface Token {
    text: string;
    cls: string;
}

/** Tokenize one line of demo Python for coloring — keywords, builtins,
 *  strings (incl. f-strings), numbers, comments, decorators and the
 *  def-name. Small and regex-based; it only needs to look right for
 *  the corpus above (and typical Python), never to be complete. */
function tokenizePythonLine(line: string): Token[] {
    const tokens: Token[] = [];
    // Comment lines color wholesale.
    const commentIdx = line.indexOf("#");
    const code = commentIdx >= 0 ? line.slice(0, commentIdx) : line;
    const comment = commentIdx >= 0 ? line.slice(commentIdx) : "";
    const pattern =
        /(f?"(?:[^"\\]|\\.)*"|f?'(?:[^'\\]|\\.)*')|(\b(?:def|for|in|if|return|import|print|range|SELECT|FROM|ORDER|BY|AS|ROUND)\b)|(\b(?:True|False|None)\b)|(\b\d[\d_]*(?:\.\d+)?\b)|(->)|(=|\+|\*|\/|<=|,|\(|\)|:)/g;
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(code)) !== null) {
        if (match.index > last) tokens.push({text: code.slice(last, match.index), cls: ""});
        const cls = match[1]
            ? "text-amber-600 dark:text-amber-400"
            : match[2]
                ? "text-icon-info dark:text-icon-info"
                : match[3]
                    ? "text-orange-600 dark:text-orange-400"
                    : match[4]
                        ? "text-violet-600 dark:text-violet-400"
                        : match[5]
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-muted-foreground";
        tokens.push({text: match[0], cls});
        last = match.index + match[0].length;
    }
    if (last < code.length) tokens.push({text: code.slice(last), cls: ""});
    if (comment) tokens.push({text: comment, cls: "text-zinc-500 dark:text-zinc-400"});
    return tokens;
}

/** The Explorer rail — the project tree miniature (the sidebar a real
 *  IDE carries): the folder with chevron, per-kind file icons, the
 *  active file highlighted and the Git dirty badge on the CSV —
 *  clicking a row switches the demo file, so the demo BROWSES like
 *  the real Explorer. */
function DemoExplorer({activeFile, onSelect}: {
    activeFile: "py" | "csv" | "sql";
    onSelect: (file: "py" | "csv" | "sql") => void;
}) {
    const rows: Array<{key: "py" | "csv" | "sql"; label: string; kind: "py" | "csv" | "db"; dirty?: boolean}> = [
        {key: "py", label: "HelloPraxam.py", kind: "py"},
        {key: "csv", label: "results.csv", kind: "csv", dirty: true},
        {key: "sql", label: "query.sql", kind: "db"},
    ];
    return (
        <div className="hidden w-40 shrink-0 flex-col border-r border-border/60 bg-muted/20 sm:flex" aria-label="A miniature of the Explorer sidebar">
            {/* The folder header with the open chevron. */}
            <div className="flex items-center gap-1.5 px-2.5 py-2 text-[11px] font-medium text-foreground">
                <span className="text-emerald-600 dark:text-emerald-400" aria-hidden="true">▾</span>
                <span className="size-1.5 rounded-sm bg-emerald-500" aria-hidden="true"/>
                Python Projects
            </div>
            {/* The file rows — one per demo file. */}
            {rows.map((row) => (
                <button
                    key={row.key}
                    type="button"
                    onClick={() => onSelect(row.key)}
                    aria-pressed={activeFile === row.key}
                    className={cn(
                        "flex min-w-0 items-center gap-1.5 px-3.5 py-1 text-left font-mono text-[10.5px] transition-colors",
                        activeFile === row.key
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:bg-accent/50"
                    )}
                >
                    <span
                        className={cn(
                            "size-1.5 shrink-0 rounded-sm",
                            row.kind === "py" && "bg-icon-info",
                            row.kind === "csv" && "bg-amber-500",
                            row.kind === "db" && "bg-rose-500"
                        )}
                        aria-hidden="true"
                    />
                    <span className="truncate">{row.label}</span>
                    {/* The Git modified badge. */}
                    {row.dirty && (
                        <span className="ml-auto rounded bg-amber-500/15 px-1 text-[8px] font-semibold text-amber-600 dark:text-amber-400" aria-hidden="true">
                            M
                        </span>
                    )}
                </button>
            ))}
            {/* The honest footer chip. */}
            <div className="mt-auto flex items-center gap-1.5 border-t border-border/40 px-2.5 py-1.5 text-[9px] text-muted-foreground">
                <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true"/>
                3 files · git: main
            </div>
        </div>
    );
}

/** Which line of DEMO_PY each typewriter step corresponds to — drives
 *  the active-line highlight in the editor while the run "executes". */
const ACTIVE_LINE_BY_STEP = [13, 13, 13, 13, 13, 15];

/* ── The component ───────────────────────────────────────────── */

export function LandingDemo() {
    // Which demo file is open (the tab bar switches it).
    const [activeFile, setActiveFile] = React.useState<"py" | "csv" | "sql">("py");
    // Which structured output tab is shown.
    const [outputTab, setOutputTab] = React.useState<OutputTab>("output");
    // The typewriter state: how many output lines have rendered and
    // whether the run is going.
    const [shownLines, setShownLines] = React.useState(0);
    const [running, setRunning] = React.useState(false);
    const [runDone, setRunDone] = React.useState(false);
    const timersRef = React.useRef<number[]>([]);

    // Clear every pending typewriter timer on unmount / re-run.
    const clearTimers = React.useCallback(() => {
        for (const t of timersRef.current) window.clearTimeout(t);
        timersRef.current = [];
    }, []);
    React.useEffect(() => clearTimers, [clearTimers]);

    // The scripted run: lines type out ~220 ms apart, then the
    // structured tabs light up (the pill flips to done). prefers-
    // reduced-motion skips straight to the end.
    const runDemo = React.useCallback(() => {
        clearTimers();
        setShownLines(0);
        setOutputTab("output");
        setRunning(true);
        setRunDone(false);
        const reduceMotion =
            typeof window !== "undefined" &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduceMotion) {
            // Instant final state — no animation at all.
            setShownLines(DEMO_OUTPUT_LINES.length);
            setRunning(false);
            setRunDone(true);
            return;
        }
        DEMO_OUTPUT_LINES.forEach((_, i) => {
            timersRef.current.push(
                window.setTimeout(() => setShownLines(i + 1), 240 * (i + 1))
            );
        });
        timersRef.current.push(
            window.setTimeout(() => {
                setRunning(false);
                setRunDone(true);
            }, 240 * (DEMO_OUTPUT_LINES.length + 1))
        );
        // AUTO-REVEAL THE CAPTURED FIGURE — the headline feature (matplotlib
        // captures, DataFrame tables) used to sit behind a tab the visitor
        // had to click; the figure now shows itself a beat after the run
        // completes (the Output tab stays one click away).
        timersRef.current.push(
            window.setTimeout(() => setOutputTab("figure"), 240 * (DEMO_OUTPUT_LINES.length + 1) + 1200)
        );
    }, [clearTimers]);

    // Run once on first paint — the demo must be ALIVE before the
    // visitor's first click (the whole point of the section).
    React.useEffect(() => {
        runDemo();
    }, [runDemo]);

    const lines =
        activeFile === "py" ? DEMO_PY.split("\n") : activeFile === "csv" ? DEMO_CSV.split("\n") : DEMO_SQL.split("\n");

    // The active editor line while the run executes (py only).
    const activeLine = activeFile === "py" && running && shownLines > 0
        ? (ACTIVE_LINE_BY_STEP[Math.min(shownLines, ACTIVE_LINE_BY_STEP.length) - 1] ?? 13)
        : -1;

    return (
        <div
            className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-2xl shadow-black/5"
            role="region"
            aria-label="A live, read-only demo of the Praxam editor"
        >
            {/* ── The window chrome: traffic lights + the tab bar ── */}
            <div className="flex items-center gap-2 border-b border-border/60 bg-muted/40 px-3 py-2">
                <span className="flex shrink-0 gap-1.5" aria-hidden="true">
                    <span className="size-2.5 rounded-full bg-red-400"/>
                    <span className="size-2.5 rounded-full bg-amber-400"/>
                    <span className="size-2.5 rounded-full bg-emerald-400"/>
                </span>
                {/* The tabs — switching is the demo's "browse" gesture. */}
                <div className="flex min-w-0 items-center gap-1 overflow-x-auto" role="tablist" aria-label="Demo files">
                    {(
                        [
                            {key: "py", label: "HelloPraxam.py"},
                            {key: "csv", label: "results.csv"},
                            {key: "sql", label: "query.sql"},
                        ] as const
                    ).map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            role="tab"
                            aria-selected={activeFile === tab.key}
                            onClick={() => setActiveFile(tab.key)}
                            className={cn(
                                "shrink-0 rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors",
                                activeFile === tab.key
                                    ? "bg-background text-foreground shadow-sm"
                                    : "text-muted-foreground hover:bg-background/60"
                            )}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
                {/* The Run button — the demo's heartbeat. */}
                <button
                    type="button"
                    onClick={running ? undefined : runDemo}
                    disabled={running}
                    className="ml-auto flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-70"
                    aria-label={running ? "The demo script is running" : "Run the demo script"}
                >
                    {running ? <Square className="size-3"/> : <Play className="size-3"/>}
                    {running ? "Running…" : "Run"}
                </button>
            </div>

            {/* ── The breadcrumb strip ───────────────────────────── */}
            <div className="flex items-center gap-1.5 border-b border-border/40 px-3 py-1 text-[10px] text-muted-foreground">
                <span>Python Projects</span>
                <span aria-hidden="true">›</span>
                <span className="font-mono">{activeFile === "py" ? "HelloPraxam.py" : activeFile === "csv" ? "results.csv" : "results.db"}</span>
                {/* The live-collaboration presence chip — collab at a glance. */}
                <span className="ml-auto flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-600 dark:text-emerald-400">
                    <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true"/>
                    Guest-4821 · viewing
                </span>
            </div>

            {/* ── The editor surface (read-only) + the output panel ──
                The Explorer rail on the left completes the IDE silhouette
                (tree + code + output — the three-pane shape developers
                recognize at a glance). */}
            <div className="flex">
                <DemoExplorer activeFile={activeFile} onSelect={setActiveFile}/>
                <div className="grid min-w-0 flex-1 lg:grid-cols-2">
                {/* The code pane — line numbers, colored lines, minimap. The
                    short corpus fits without any horizontal scroll. */}
                <div className="flex min-h-[300px] overflow-hidden border-b border-border/60 bg-[#fafafa] dark:bg-[#18181b] lg:border-b-0 lg:border-r">
                    <div className="min-w-0 flex-1 p-3">
                        <pre className="font-mono text-[11.5px] leading-[1.7]" aria-label={activeFile === "py" ? "The demo Python source" : activeFile === "csv" ? "The demo CSV data" : "The demo SQL query"}>
                            {lines.map((line, i) => (
                                <div
                                    key={i}
                                    className={cn(
                                        "flex rounded-sm px-1",
                                        i === activeLine && "bg-emerald-500/10"
                                    )}
                                >
                                    <span className="w-7 shrink-0 select-none pr-3 text-right text-zinc-400 dark:text-zinc-600">{i + 1}</span>
                                    <span className="whitespace-pre">
                                        {activeFile === "py" || activeFile === "sql"
                                            ? tokenizePythonLine(line).map((t, j) => (
                                                    <span key={j} className={t.cls}>{t.text}</span>
                                                ))
                                            : line}
                                    </span>
                                </div>
                            ))}
                        </pre>
                    </div>
                    {/* The minimap column. */}
                    <Minimap/>
                </div>
                {/* The output pane — the structured tabs + the typewriter. */}
                <div className="flex min-h-[300px] flex-col bg-muted/20 p-3">
                    {/* The structured tab strip — the signature Praxam panel. */}
                    <div className="mb-2 flex items-center gap-1" role="tablist" aria-label="Output panels">
                        {OUTPUT_TABS.map((tab) => {
                            const enabled = tab.key === "output" || runDone;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    role="tab"
                                    aria-selected={outputTab === tab.key}
                                    disabled={!enabled}
                                    onClick={() => setOutputTab(tab.key)}
                                    className={cn(
                                        "rounded-md px-2 py-1 text-[10.5px] transition-colors",
                                        outputTab === tab.key
                                            ? "bg-background font-semibold text-foreground shadow-sm"
                                            : enabled
                                                ? "text-muted-foreground hover:bg-background/60"
                                                : "cursor-not-allowed text-muted-foreground/40"
                                    )}
                                    title={enabled ? `Show the ${tab.label} panel` : "Available once the run finishes"}
                                >
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>
                    {/* Output — the typewriter stdout. */}
                    {outputTab === "output" && (
                        <div className="flex-1 font-mono text-[11.5px] leading-[1.7]" aria-live="polite">
                            {DEMO_OUTPUT_LINES.slice(0, shownLines).map((line, i) => (
                                <div key={i} className={cn(i === 0 && "text-muted-foreground")}>{line}</div>
                            ))}
                            {running && (
                                <div className="mt-0.5 inline-block size-3 animate-pulse rounded-sm bg-emerald-500/70 align-middle" aria-hidden="true"/>
                            )}
                        </div>
                    )}
                    {/* Figure 1 — the captured matplotlib-style chart. */}
                    {outputTab === "figure" && (
                        <div className="flex-1 rounded-lg border border-border/60 bg-background p-2">
                            <div className="mb-1 text-[10px] font-medium text-muted-foreground">Figure 1 — estimate vs. darts</div>
                            <div className="h-36">
                                <ConvergenceFigure/>
                            </div>
                        </div>
                    )}
                    {/* Table — the DataFrame grid. */}
                    {outputTab === "table" && (
                        <div className="flex-1 overflow-hidden rounded-lg border border-border/60 bg-background">
                            <table className="w-full text-left font-mono text-[11px]">
                                <caption className="sr-only">The captured DataFrame of dart counts and estimates</caption>
                                <thead>
                                    <tr className="border-b border-border/60 bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                                        <th scope="col" className="px-2.5 py-1.5 font-semibold">darts</th>
                                        <th scope="col" className="px-2.5 py-1.5 font-semibold">estimate</th>
                                        <th scope="col" className="px-2.5 py-1.5 font-semibold">kind</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {DEMO_TABLE.map((row) => (
                                        <tr key={row[0]} className="border-b border-border/30 last:border-b-0">
                                            <td className="px-2.5 py-1 text-violet-600 dark:text-violet-400">{row[0]}</td>
                                            <td className="px-2.5 py-1 text-icon-info dark:text-icon-info">{row[1]}</td>
                                            <td className="px-2.5 py-1 text-muted-foreground">{row[2]}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                    {/* Variables — the explorer chips. */}
                    {outputTab === "variables" && (
                        <div className="flex flex-1 flex-wrap content-start gap-1.5" aria-live="polite">
                            {DEMO_VARIABLES.map(([name, type, value]) => (
                                <span key={name} className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-background px-2 py-1 font-mono text-[10.5px]">
                                    <span className="text-emerald-600 dark:text-emerald-400">{name}</span>
                                    <span className="text-[9px] text-muted-foreground">{type}</span>
                                    <span className="text-icon-info dark:text-icon-info">= {value}</span>
                                </span>
                            ))}
                        </div>
                    )}
                </div>
                </div>
            </div>

            {/* ── The status bar ─────────────────────────────────── */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-border/60 bg-muted/40 px-3 py-1 text-[10px] text-muted-foreground">
                <span className="flex items-center gap-1">
                    <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true"/>
                    venv · Python 3.12
                </span>
                <span>UTF-8</span>
                <span>Ln {activeFile === "py" ? "14" : "1"}, Col 8</span>
                <span className="ml-auto tabular-nums">{runDone ? "finished in 1.24s" : running ? "running…" : "ready"}</span>
            </div>

            {/* ── The demo's honest caption + the real-IDE CTA ── */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                <span>Read-only demo — the real IDE edits, saves and runs your own files.</span>
                <Link
                    href="/ide/"
                    className="ml-auto font-semibold text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                >
                    Open the real IDE →
                </Link>
            </div>
        </div>
    );
}
