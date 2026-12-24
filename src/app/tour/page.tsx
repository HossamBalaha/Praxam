"use client";

import * as React from "react";
import Link from "next/link";
import {
    Braces,
    Boxes,
    Check,
    ChevronLeft,
    ChevronRight,
    CloudOff,
    Database,
    GitBranch,
    History,
    KeyRound,
    Languages,
    LayoutGrid,
    MonitorSmartphone,
    Pause,
    Play,
    Puzzle,
    Rocket,
    RotateCcw,
    ShieldCheck,
    SquareTerminal,
    Users,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {SiteShell} from "@/components/site/site-shell";

/**
 * The Interactive Product Tour — a scripted, step-through walkthrough
 * of the Praxam workflow (the "core promise" demo the landing page
 * teases). Each step renders a miniature of the IDE surface it
 * describes — hand-drawn in the same design tokens, not screenshots —
 * so the tour is crisp at any zoom, dark-mode aware and instantly
 * navigable: next/prev buttons, the dot rail, the keyboard (arrows,
 * Home/End), autoplay with a pause, and a progress rule.
 * prefers-reduced-motion disables the autoplay transitions.
 *
 * The miniatures are deliberately the most ADVANCED drawings on the
 * site (menu strips, tab bars with dirty dots, breakpoint gutters,
 * minimaps with viewport brackets, structured output tabs with a
 * coverage meter, presence chips, mirrored-action feeds — the surfaces
 * a real screenshot would carry) and each step names the concrete
 * BENEFIT it earns the user. The tour's second job — after explaining
 * the workflow — is to attract: the "Why Praxam" band under the stage
 * carries SIXTEEN major benefits in one glanceable strip, the numbers
 * row carries the honest counters, and the "who runs with it" band
 * names the three audiences the workflow serves.
 *
 * It is a client island because the stepping state (index, playing)
 * is interactive; the page itself stays light — no editor, no worker,
 * just the story: point it at a folder, press Run, read the output,
 * and share only what you choose.
 *
 * The advanced layer on top: every step carries a "Try it live" CTA
 * into the real surface it depicts plus a collapsible "Under the
 * hood" technical note; the collaboration step grows an in-card
 * Mirror / Individual toggle that live-switches the narration AND
 * the miniature; and the furthest-visited step persists to
 * localStorage (praxam.tour.progress) so returning visitors get a
 * "Resume at step N" affordance — offered, never auto-jumped.
 */

/** One tour step: the narration plus the miniature it depicts. */
interface TourStep {
    /** The step title (the rail label). */
    title: string;
    /** The narration paragraph. */
    body: string;
    /** The concrete benefit this step earns the user (the chip). */
    benefit: string;
    /** Which miniature scene to render. */
    scene: "explorer" | "run" | "output" | "intel" | "debug" | "collab" | "share" | "customize";
    /** The keyboard shortcuts this step's surface carries — rendered
     *  as chip rows under the narration so the tour teaches the KEYS,
     *  not just the clicks (the "more advanced" upgrade). */
    kbd: string[];
    /** The "Try it live" CTA — jumps straight into the real surface
     *  this step depicts (the emerald button at the narration card's
     *  bottom). */
    tryIt: {label: string; href: string};
    /** An optional one-or-two-sentence technical note, folded behind
     *  the "Under the hood" disclosure in the narration card. */
    detail?: string;
}

/** The two collaboration session modes the collab step can narrate —
 *  Mirror (everything follows) vs Individual (view stays, data syncs
 *  quietly). The in-card segmented toggle live-switches the
 *  narration AND the miniature between them. */
type CollabMode = "mirror" | "individual";

const STEPS: readonly TourStep[] = [
    {
        title: "Point it at your folder",
        body: "The Explorer lists your existing directory of scripts — nothing is uploaded, nothing is converted. Folders, Markdown docs, data files and databases all browse in place, with Git badges (modified / added) on the dirty files and search that collapses the tree to the hits.",
        benefit: "Zero migration — your current projects work as-is, Git state visible at a glance",
        scene: "explorer",
        kbd: ["Ctrl+B — toggle the Explorer", "Ctrl+P — go to file", "Ctrl+Shift+H — search everywhere"],
        tryIt: {label: "Try it live — point it at a folder", href: "/ide"},
        detail: "The tree reads your real directory in place — nothing is indexed or uploaded — and the Git badges come straight from the repository's own status, the same modified / added flags git would print.",
    },
    {
        title: "Press Run",
        body: "Runs execute on your machine with the interpreter you picked — your venvs are discovered automatically. The pill counts the elapsed time honestly, the active line lights up as the script executes, and the Output panel streams stdout the moment it happens.",
        benefit: "Your real interpreter, your real environment — not a sandbox in someone else's cloud",
        scene: "run",
        kbd: ["Ctrl+Enter — run the file", "Ctrl+. — stop the run", "Shift+Enter — run the code cell"],
        tryIt: {label: "Try it live — press Run", href: "/ide"},
        detail: "Runs launch under the interpreter you picked — .venv folders are discovered and offered automatically — and stdout is streamed as it is written, so the panel fills in real time rather than after the exit code.",
    },
    {
        title: "Read everything the run produced",
        body: "Figures, DataFrame tables, variables, coverage and even live input() land in structured tabs under the run — not a wall of text. A step-through tutor can explain any line when you want the why, not just the what, and the coverage meter shows what the run actually exercised.",
        benefit: "Understanding in one glance — plots, data, state and coverage captured for you",
        scene: "output",
        kbd: ["Ctrl+J — toggle the bottom panel", "Ctrl+` — the terminal", "Ctrl+K — the search palette"],
        tryIt: {label: "Try it live — read the output", href: "/ide"},
        detail: "Each artifact is captured from the live run itself: figures are pulled out of the matplotlib renderer, DataFrames serialize into sortable tables, and coverage is measured from the lines the run actually executed.",
    },
    {
        title: "Code that knows itself",
        body: "A real language server (Pyright for Python, with Go, TypeScript/JavaScript and Rust behind the same adapter) reads the project as you type: completions ranked by symbol, signature help, go-to-definition, rename across files, and diagnostics squiggled with quick-fixes — the editor understands the AST, not just the characters.",
        benefit: "Refactor-grade editing — rename a symbol once, everywhere, with the compiler checking your back",
        scene: "intel",
        kbd: ["Tab — accept the completion", "F12 — go to definition", "Shift+F6 — rename the symbol", "Alt+Enter — the quick-fix menu"],
        tryIt: {label: "Try it live — feel the intelligence", href: "/ide"},
        detail: "Python intelligence is Pyright speaking the Language Server Protocol over JSON-RPC — the same standard other editors speak — and the same client drives the Go, TypeScript, JavaScript and Rust servers behind it.",
    },
    {
        title: "Stop on any line",
        body: "Click a gutter, set the breakpoint, run — the script pauses with the full frame on display: the variables and their live values, the call stack you can walk up, watches that re-evaluate every step, and a flame graph of where the time actually went once it finishes.",
        benefit: "Debug like the big IDEs — breakpoints, stepping, stack and profile, zero setup",
        scene: "debug",
        kbd: ["Click the gutter — toggle a breakpoint", "Conditional breakpoints + logpoints — the pdb cockpit", "cProfile — the flame graph in the Diagnostics panel"],
        tryIt: {label: "Try it live — set a breakpoint", href: "/ide"},
        detail: "The debugger pauses the interpreter on your breakpoint and reads the frame directly — variables, the call stack, the watches — and the flame graph is assembled from a line-level profile of the same run.",
    },
    {
        title: "Share the session, not your screen",
        body: "One room code and every connected window — browser or desktop app — mirrors the same IDE live: the menus, the hover-opened submenus, the item under their pointer, even right-click menus open where the pointer rests, exactly like a remote desktop. Prefer to work apart? Switch to Individual and only the files, runs and edits sync quietly — your view never moves.",
        benefit: "Pair-program with anyone, anywhere — live like a shared screen, encrypted like a vault",
        scene: "collab",
        kbd: ["Mirror — every menu, hover and right-click reflects", "Individual — views stay your own, data still syncs", "AES-GCM + door password, end to end"],
        tryIt: {label: "Try it live — open a room", href: "/collaboration"},
        detail: "Every mirrored action travels as an encrypted event, sealed with AES-GCM end to end; the door password never leaves the host's hands, and what mirrors is UI state — menus, hovers, right-clicks — not a video feed.",
    },
    {
        title: "Share only what you choose",
        body: "Publish a read-only snapshot link of the files you pick, export the whole session (figures, tables, history included), or keep everything on the machine — the local-first default. Your call, every time.",
        benefit: "Full control — private by default, public only on purpose",
        scene: "share",
        kbd: ["Ctrl+Shift+H — the run history", "Session Replay — record + replay", "Zip / HTML / .ipynb on demand"],
        tryIt: {label: "Try it live — publish a snapshot", href: "/features/python-ide"},
        detail: "The snapshot link carries exactly the files you checked, rendered read-only for anyone who opens it; the exporters bundle figures, tables and the run history into standalone HTML, .ipynb, Markdown or a zip.",
    },
    {
        title: "Make it yours",
        body: "Twenty-plus themes, workspace session presets (your tabs, splits and panels saved per activity), a permission-prompted extension system, a snippet marketplace and the customizable shortcut registry — the IDE bends to how YOU work, and the layout survives every reload: your tabs, unsaved buffers and panels come back exactly as you left them.",
        benefit: "A workspace that fits you — and remembers where you were",
        scene: "customize",
        kbd: ["Ctrl+, — settings", "Ctrl+Shift+P — command palette", "F5 — everything restores"],
        tryIt: {label: "Try it live — make it yours", href: "/download"},
        detail: "Layout state — open tabs, splits, even unsaved buffers — persists locally and restores on reload, extension code only loads behind an explicit permission prompt, and the focus timer's ambient mixer carries a 121-track catalog.",
    },
];

/** The collab step's segmented-toggle chips — the two session modes
 *  the user can feel the difference between. */
const COLLAB_MODE_CHIPS: Array<{id: CollabMode; label: string; hint: string}> = [
    {id: "mirror", label: "Mirror", hint: "everything follows"},
    {id: "individual", label: "Individual", hint: "view stays, data syncs"},
];

/** The per-mode narration for the collab step — the toggle
 *  live-switches body, benefit line and key chips (and the miniature
 *  switches with them), so the difference is felt, not described. */
const COLLAB_COPY: Record<CollabMode, {body: string; benefit: string; kbd: string[]}> = {
    mirror: {
        body: "One room code and every connected window — browser or desktop app — mirrors the same IDE live: the menus, the hover-opened submenus, the item under their pointer, even right-click menus open where the pointer rests. Exactly like a remote desktop — except it is your real IDE, crisp at any zoom, and nothing is a video feed.",
        benefit: "Pair-program like you share one keyboard — every menu, hover and click lands everywhere at once",
        kbd: ["Menus + submenus — mirrored live", "Hovers + right-clicks — mirrored live", "AES-GCM + door password, end to end"],
    },
    individual: {
        body: "Same room, calmer windows: each person keeps their own view — their tabs, their scroll, their open menus — while the files, runs and edits sync quietly in the background. Nothing jumps, nothing follows you; the data arrives and your screen never moves.",
        benefit: "Work side by side without losing your place — the data syncs, the view never moves",
        kbd: ["Files + edits — synced quietly", "Runs + outputs — synced quietly", "Your tabs, scroll and menus stay yours"],
    },
};

/** The autoplay cadence (ms per step) — per speed. The speed is a
 *  first-class control now (Slow / Normal / Fast chips beside the
 *  play button); the countdown bar under the stage animates over the
 *  same duration so you always see WHEN the next step lands. */
const STEP_MS_BY_SPEED: Record<TourSpeed, number> = {slow: 15_000, normal: 9_000, fast: 5_000};
type TourSpeed = "slow" | "normal" | "fast";
const SPEED_CHIPS: Array<{id: TourSpeed; label: string}> = [
    {id: "slow", label: "0.5×"},
    {id: "normal", label: "1×"},
    {id: "fast", label: "1.5×"},
];

/** The sixteen major benefits — the "why pick this" band under the tour. */
const BENEFITS = [
    {
        icon: Rocket,
        accent: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
        title: "Zero install, zero account",
        body: "Open the IDE in a browser tab and press Run — no signup, no cloud workspace, nothing to configure. Prefer a window? The desktop build is one download away.",
    },
    {
        icon: ShieldCheck,
        accent: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
        title: "Local-first privacy",
        body: "Projects live on your disk and runs execute on your machine. No telemetry, no analytics — the optional AI features use your own keys through your own provider.",
    },
    {
        icon: Braces,
        accent: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
        title: "Python, treated properly",
        body: "Captured matplotlib figures, DataFrame tables, a variable explorer, coverage, live input() answering and a step-through tutor — the whole lab, built in.",
    },
    {
        icon: Languages,
        accent: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
        title: "30 languages, one Run button",
        body: "JavaScript to F#, Bash to OCaml — every runnable kind gets a detected runtime, streaming output and a worker sandbox, so one IDE covers the polyglot practice.",
    },
    {
        icon: Users,
        accent: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
        title: "Encrypted collaboration",
        body: "Share a room code and guests' cursors, edits, tabs and terminal mirror live — AES-GCM end to end, with the door password always in the host's hands.",
    },
    {
        icon: MonitorSmartphone,
        accent: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
        title: "Browser, desktop or Docker",
        body: "The same IDE in a tab, an Electron window (Windows / macOS / Linux, checksums published) or a container — and the web app works offline as a PWA.",
    },
    {
        icon: CloudOff,
        accent: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
        title: "Works fully offline",
        body: "The IDE itself never needs the network — it installs as a PWA, runs on a plane, and only touches the internet for the features you explicitly point at it.",
    },
    {
        icon: RotateCcw,
        accent: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
        title: "Session Replay",
        body: "Record a session — every edit, run and output — then replay it later like a video, with the timeline scrubbing through exactly what happened and when.",
    },
    {
        icon: KeyRound,
        accent: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
        title: "AI that answers to your keys",
        body: "Chat, completion and test generation are opt-in and BYO-key: your provider, your model, your bill — and your code never trains anyone else's model.",
    },
    {
        icon: History,
        accent: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
        title: "Run history that lasts",
        body: "Every run is kept with its output, timing and figures — reopen any past run, or line up the last few side by side to spot a regression the moment it appears.",
    },
    {
        icon: LayoutGrid,
        accent: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
        title: "Workspace sessions",
        body: "Save the whole layout — open tabs, split panes, bottom panel, AI sidebar — as named presets per activity, and restore your exact working surface in one click.",
    },
    {
        icon: Boxes,
        accent: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
        title: "Starter kits and templates",
        body: "Project templates open straight into the IDE as preloaded drafts, so a data-analysis or scripting setup is one click instead of an afternoon of scaffolding.",
    },
    {
        icon: GitBranch,
        accent: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
        title: "Git built in, honestly gated",
        body: "Commit, history, branches, stashes and a visual graph view — the repository actions enable the moment a repository is detected, and say so when one is not.",
    },
    {
        icon: Database,
        accent: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
        title: "SQL and DuckDB workbenches",
        body: "Browse SQLite and DuckDB databases with a visual schema editor, engine-matched column types, and query Parquet/CSV in place — the data never leaves the folder.",
    },
    {
        icon: Puzzle,
        accent: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
        title: "Extensions and themes",
        body: "A permission-prompted plugin system, a snippet marketplace with encrypted sync, and twenty-plus interface themes — the IDE bends to how you work.",
    },
    {
        icon: SquareTerminal,
        accent: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
        title: "Terminal, tasks and timers",
        body: "Real terminals, a task runner, the Pomodoro focus timer with ambient sound, and 2,100+ tests pinning the whole thing — the workshop, not just the editor.",
    },
] as const;

/** The "who runs with it" band — three honest audiences. */
const AUDIENCES = [
    {
        title: "Students and learners",
        body: "Run real Python with captured figures and tables, follow the step-through tutor, and submit a self-contained session report — no notebook account required.",
    },
    {
        title: "Scientists and analysts",
        body: "Point it at the data folder, query parquet/CSV with DuckDB, profile every column, and export figures and tables with the analysis intact.",
    },
    {
        title: "Script builders and tinkerers",
        body: "Thirty languages, a task runner, Git built in, and an offline toolbox — the polyglot workbench that stays out of your way and on your machine.",
    },
] as const;

/** The IDE menu strip every scene carries — the shared "app chrome". */
function SceneMenuBar() {
    return (
        <div className="flex items-center gap-2 rounded-t-xl border border-border/60 border-b-0 bg-muted/40 px-2.5 py-1" aria-hidden="true">
            <span className="flex items-center gap-1 font-semibold text-foreground">
                <span className="size-2.5 rounded-sm bg-emerald-500"/>Praxam
            </span>
            <span className="flex flex-wrap gap-2 text-[9px] text-muted-foreground">
                {["File", "Edit", "View", "Run", "Tools", "Git", "Window", "Help"].map((m) => (
                    <span key={m}>{m}</span>
                ))}
            </span>
            <span className="ml-auto rounded border border-border/60 bg-background px-1.5 py-0.5 text-[8.5px] text-muted-foreground">⌘K palette</span>
        </div>
    );
}

/** A miniature of the Explorer pane — the folder tree with a filter,
 *  chevrons, per-kind icons, Git dirty badges and a hit count. */
function SceneExplorer() {
    const rows: Array<[string, "folder-open" | "folder" | "py" | "md" | "txt" | "csv" | "db"]> = [
        ["Data & Docs", "folder-open"],
        ["  Reports", "folder"],
        ["    Summary.md", "md"],
        ["  Notes.txt", "txt"],
        ["  results.db", "db"],
        ["Python Projects", "folder-open"],
        ["  HelloPraxam.py", "py"],
        ["  MonteCarloPi.py", "py"],
        ["  utils.py", "py"],
        ["  results.csv", "csv"],
        ["Languages", "folder"],
    ];
    // The files the Git badge marks (M = modified, A = added).
    const gitBadges: Record<string, string> = {
        "  MonteCarloPi.py": "M",
        "  utils.py": "A",
    };
    // The mini code pane's lines: [line number, code, color kind].
    const codeRows: Array<[string, string, string]> = [
        ["1  ", "import random", "plain"],
        ["2  ", "from utils import clamp", "import"],
        ["3  ", "", "plain"],
        ["4  ", "def estimatePi(darts):", "def"],
        ["5  ", '    """Throw darts; count hits."""', "doc"],
        ["6  ", "    inside = 0", "plain"],
        ["7  ", "    for i in range(darts):", "kw"],
        ["8  ", "        x, y = random.random(), random.random()", "plain"],
        ["9  ", "        if x * x + y * y <= 1.0:", "kw"],
        ["10 ", "            inside += 1", "plain"],
        ["11 ", "    return 4.0 * inside / darts", "kw"],
        ["12 ", "", "plain"],
        ["13 ", "for n in (100, 1_000, 100_000):", "kw"],
        ["14 ", "    print(n, estimatePi(n))", "plain"],
        ["15 ", "", "plain"],
        ["16 ", "print('Figure captured.')", "plain"],
    ];
    return (
        <div className="flex h-full flex-col overflow-hidden rounded-xl" role="img" aria-label="A miniature of the Praxam Explorer beside a code editor: the folder tree with a filter box and Git badges, and the selected file open with syntax colors">
            <SceneMenuBar/>
            <div className="flex h-full min-h-0 gap-2 border border-border/60 bg-muted/20 p-3">
                {/* The tree pane with its filter row and Git badges. */}
                <div className="flex w-[45%] min-w-0 flex-col gap-2">
                    <div className="flex items-center gap-1.5 rounded-md border border-border/60 bg-background px-2 py-1">
                        <span className="font-mono text-[10px] text-muted-foreground">Filter folders…</span>
                        <span className="ml-auto rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-600 dark:text-emerald-400">4 hits</span>
                    </div>
                    <div className="min-h-0 flex-1 overflow-hidden">
                        {rows.map(([label, kind]) => (
                            <div key={label} className="flex items-center gap-1.5 font-mono text-[10px]">
                                {kind === "folder-open" ? (
                                    <span className="text-emerald-600 dark:text-emerald-400" aria-hidden="true">▾</span>
                                ) : kind === "folder" ? (
                                    <span className="text-muted-foreground" aria-hidden="true">▸</span>
                                ) : (
                                    <span aria-hidden="true"> </span>
                                )}
                                <span
                                    className={cn(
                                        "size-1.5 shrink-0 rounded-sm",
                                        kind.startsWith("folder") && "bg-emerald-500",
                                        kind === "py" && "bg-sky-500",
                                        kind === "md" && "bg-violet-500",
                                        kind === "txt" && "bg-muted-foreground/50",
                                        kind === "csv" && "bg-amber-500",
                                        kind === "db" && "bg-rose-500"
                                    )}
                                    aria-hidden="true"
                                />
                                <span className={cn("truncate", label.trim() === "HelloPraxam.py" ? "text-foreground" : "text-muted-foreground")}>
                                    {label.trim()}
                                </span>
                                {/* The Git dirty badge — M/A in amber/emerald. */}
                                {gitBadges[label] && (
                                    <span
                                        className={cn(
                                            "ml-1 rounded px-1 text-[8px] font-semibold",
                                            gitBadges[label] === "M" ? "bg-amber-500/15 text-amber-600 dark:text-amber-400" : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                        )}
                                        aria-hidden="true"
                                    >
                                        {gitBadges[label]}
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                    <div className="mt-auto flex items-center gap-2 rounded-md border border-border/40 bg-background px-2 py-1 text-[9px] text-muted-foreground">
                        <span>4 folders · 7 files</span>
                        <span className="ml-auto flex items-center gap-1"><span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true"/>git · main ✓</span>
                    </div>
                </div>
                {/* The mini code pane — the selected file with syntax colors,
                    an active-line highlight and a caret. */}
                <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-md border border-border/60 bg-background">
                    <div className="flex items-center gap-1.5 border-b border-border/50 bg-muted/40 px-2 py-1 font-mono text-[9px]">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground">HelloPraxam.py</span>
                        <span className="text-muted-foreground">utils.py ●</span>
                        <span className="ml-auto text-emerald-600 dark:text-emerald-400">venv · 3.12</span>
                    </div>
                    <pre className="min-h-0 flex-1 overflow-hidden p-2 font-mono text-[9.5px] leading-[1.8]">
                        {codeRows.map(([num, code, kind], i) => (
                            <div
                                key={num}
                                className={cn(
                                    "flex",
                                    i === 7 && "bg-emerald-500/10"
                                )}
                            >
                                <span className="w-6 shrink-0 select-none pr-2 text-right text-muted-foreground/60">{num}</span>
                                <span
                                    className={cn(
                                        "whitespace-pre",
                                        (kind === "def" || kind === "import") && "text-sky-600 dark:text-sky-400",
                                        kind === "doc" && "text-amber-600 dark:text-amber-400",
                                        kind === "kw" && "text-violet-600 dark:text-violet-400"
                                    )}
                                >
                                    {code}
                                    {i === 7 && <span className="ml-0.5 inline-block h-3 w-0.5 translate-y-0.5 bg-emerald-500" aria-hidden="true"/>}
                                </span>
                            </div>
                        ))}
                    </pre>
                    {/* The mini stdout strip — the run already happened. */}
                    <div className="flex flex-col gap-0.5 border-t border-border/50 bg-muted/20 px-2 py-1 font-mono text-[8.5px] leading-relaxed">
                        <span className="text-muted-foreground/70">100000 3.1419 · figure captured</span>
                        <span className="text-emerald-600 dark:text-emerald-400">exit 0 · finished in 1.24s</span>
                    </div>
                </div>
            </div>
        </div>
    );
}

/** A miniature of the editor mid-run: the tab bar with a dirty dot,
 *  the Run button, the honest elapsed pill, an active-line highlight,
 *  a breakpoint in the gutter, the minimap with a viewport bracket. */
function SceneRun() {
    return (
        <div className="flex h-full flex-col overflow-hidden rounded-xl" role="img" aria-label="A miniature of the editor with the Run button, an active-line highlight, a breakpoint, a minimap and an elapsed-time pill">
            <SceneMenuBar/>
            <div className="flex h-full min-h-0 flex-col gap-2 border border-border/60 bg-muted/20 p-3">
                <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1 rounded-md border border-border/60 bg-background p-0.5">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-foreground">HelloPraxam.py</span>
                        <span className="px-1.5 py-0.5 font-mono text-[9.5px] text-muted-foreground">utils.py ●</span>
                    </div>
                    <span className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">Run</span>
                    <span className="ml-auto rounded-full border border-border/60 bg-background px-2 py-0.5 text-[10px] tabular-nums text-muted-foreground">Running script… 3s</span>
                </div>
                <div className="flex flex-1 gap-2 overflow-hidden">
                    <div className="flex flex-1 flex-col gap-1 pt-0.5 text-right font-mono text-[10px] text-zinc-400">
                        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                            <span key={n} className="relative -right-0.5">
                                {n === 4 && <span className="absolute -left-3.5 size-1.5 rounded-full bg-rose-500" aria-hidden="true"/>}
                                {n}
                            </span>
                        ))}
                    </div>
                    <pre className="flex-1 overflow-hidden font-mono text-[10px] leading-[1.7] text-foreground">
{`def estimatePi(darts):
    inside = 0
    for i in range(darts):
        x, y = random.random(), random.random()
        if x * x + y * y <= 1.0:
            inside += 1
    return 4.0 * inside / darts`}
                    </pre>
                    {/* The minimap sliver with its viewport bracket. */}
                    <div className="flex w-4 flex-col gap-[1.5px] border-l border-border/40 pl-1 pt-1" aria-hidden="true">
                        {["amber", "sky", "sky", "sky", "sky", "sky", "sky", "violet", "blank", "sky", "blank", "amber"].map((c, i) => (
                            <span
                                key={i}
                                className={cn(
                                    "h-[1.5px] rounded-full",
                                    c === "amber" && "w-3 bg-amber-400/70",
                                    c === "sky" && "w-4 bg-sky-400/60",
                                    c === "violet" && "w-2.5 bg-violet-400/70",
                                    c === "blank" && "w-1"
                                )}
                                style={i >= 3 && i < 6 ? {outline: "1px solid rgba(16,185,129,0.5)"} : undefined}
                            />
                        ))}
                    </div>
                </div>
                {/* The streaming stdout strip — output lands the moment it
                    happens (the run's whole point). */}
                <div className="flex flex-col gap-0.5 overflow-hidden rounded-md border border-border/60 bg-background px-2 py-1 font-mono text-[9px] leading-relaxed">
                    <span className="text-muted-foreground/70">$ python HelloPraxam.py</span>
                    <span className="text-foreground">{"  1,000 darts -> pi ~ 3.1280"}</span>
                    <span className="text-emerald-600 dark:text-emerald-400">{"100,000 darts -> pi ~ 3.1419"}<span className="ml-1 inline-block h-2.5 w-1 translate-y-0.5 animate-pulse bg-emerald-500/70" aria-hidden="true"/></span>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-border/40 bg-background px-2 py-1 text-[9px] text-muted-foreground">
                    <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true"/>venv · Python 3.12</span>
                    <span>Ln 4, Col 22</span>
                    <span className="ml-auto rounded bg-emerald-500/10 px-1.5 text-emerald-600 dark:text-emerald-400">0 errors · 1 hint</span>
                </div>
            </div>
        </div>
    );
}

/** A miniature of the Output panel's structured tabs — stdout, the
 *  captured figure with a confidence band, the DataFrame table with a
 *  sort arrow, the variable chips and a coverage meter. */
function SceneOutput() {
    return (
        <div className="flex h-full flex-col overflow-hidden rounded-xl" role="img" aria-label="A miniature of the Output panel with structured tabs: stdout, a captured figure, a data table, variable chips and a coverage meter">
            <SceneMenuBar/>
            <div className="flex h-full min-h-0 flex-col gap-2 border border-border/60 bg-muted/20 p-3">
                <div className="flex flex-wrap gap-1">
                    {["Output", "Figure 1", "Table", "Variables", "Coverage"].map((tab, i) => (
                        <span
                            key={tab}
                            className={cn(
                                "rounded-md px-2 py-0.5 text-[10px]",
                                i === 1 ? "bg-background font-semibold text-foreground shadow-sm" : "text-muted-foreground"
                            )}
                        >
                            {tab}
                        </span>
                    ))}
                    <span className="ml-auto flex items-center gap-1 text-[9.5px] text-muted-foreground">↻ rerun · ⏱ 1.24s</span>
                </div>
                {/* The captured figure with gridlines + reference + band. */}
                <div className="rounded-md border border-border/60 bg-background p-2">
                    <svg viewBox="0 0 220 56" className="h-full max-h-20 w-full" aria-hidden="true">
                        <line x1="8" y1="28" x2="212" y2="28" stroke="#10b981" strokeDasharray="3 2" strokeWidth="1"/>
                        <line x1="8" y1="10" x2="8" y2="46" stroke="currentColor" strokeOpacity="0.15" strokeWidth="0.75"/>
                        <line x1="8" y1="46" x2="212" y2="46" stroke="currentColor" strokeOpacity="0.15" strokeWidth="0.75"/>
                        {/* The confidence band narrowing as darts grow. */}
                        <path d="M14,10 L78,16 L142,22 L206,24 L206,32 L142,36 L78,40 L14,46 Z" fill="#0ea5e9" fillOpacity="0.10"/>
                        <path d="M14,12 L78,15 L142,19 L206,20.5" fill="none" stroke="#0ea5e9" strokeWidth="1.5"/>
                        <circle cx="14" cy="12" r="2" fill="#0ea5e9"/>
                        <circle cx="78" cy="15" r="2" fill="#0ea5e9"/>
                        <circle cx="142" cy="19" r="2" fill="#0ea5e9"/>
                        <circle cx="206" cy="20.5" r="2" fill="#0ea5e9"/>
                        <text x="188" y="14" fontSize="5" fill="#0ea5e9">3.1419</text>
                        <text x="176" y="34" fontSize="5" fill="#10b981">π = 3.1416</text>
                        <text x="150" y="52" fontSize="5" fill="#a1a1aa">matplotlib capture · PNG</text>
                    </svg>
                </div>
                {/* The DataFrame sliver with a sort indicator. */}
                <div className="overflow-hidden rounded-md border border-border/60 bg-background">
                    <div className="flex border-b border-border/50 bg-muted/40 px-1.5 py-0.5 font-mono text-[8.5px] uppercase tracking-wide text-muted-foreground">
                        <span className="w-14">darts ▾</span>
                        <span className="w-16">estimate</span>
                        <span className="ml-auto">rows 4</span>
                    </div>
                    {["100 → 3.1600", "10,000 → 3.1428", "100,000 → 3.1419"].map((r) => (
                        <div key={r} className="px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">{r}</div>
                    ))}
                </div>
                {/* The coverage meter. */}
                <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
                    <span>coverage</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full w-[72%] rounded-full bg-emerald-500/80" aria-hidden="true"/>
                    </span>
                    <span className="tabular-nums text-emerald-600 dark:text-emerald-400">72%</span>
                </div>
            </div>
        </div>
    );
}

/** A miniature of the code-intelligence surface: the completion popup
 *  with the ranked match and signature strip, a diagnostics squiggle
 *  with its quick-fix, breadcrumbs, and the symbol chip row. */
function SceneIntel() {
    const codeRows: Array<[string, string, string]> = [
        ["12", "def estimatePi(darts: int) -> float:", "def"],
        ["13", '    """Throw darts; count hits."""', "doc"],
        ["14", "    inside = 0", "plain"],
        ["15", "    for i in range(darts):", "kw"],
        ["16", "        x, y = random.random(), random.random()", "plain"],
        ["17", "        if x * x + y * y <= 1.0:", "kw"],
        ["18", "            inside += 1", "plain"],
        ["19", "    return 4.0 * inside / darts", "kw"],
    ];
    return (
        <div className="flex h-full flex-col overflow-hidden rounded-xl" role="img" aria-label="A miniature of the code-intelligence layer: a completion popup with a selected match, a signature strip, a diagnostics squiggle with a quick-fix, breadcrumbs and symbol chips">
            <SceneMenuBar/>
            <div className="flex h-full min-h-0 flex-col gap-2 border border-border/60 bg-muted/20 p-3">
                {/* Breadcrumbs + the symbol's reference count. */}
                <div className="flex items-center gap-1.5 font-mono text-[9px] text-muted-foreground">
                    <span>montecarlopi.py</span>
                    <span aria-hidden="true">›</span>
                    <span className="text-foreground">estimatePi</span>
                    <span className="ml-auto rounded-full bg-sky-500/10 px-1.5 py-0.5 text-[8.5px] font-semibold text-sky-600 dark:text-sky-400">3 references</span>
                </div>
                <div className="relative flex-1 rounded-md border border-border/60 bg-background p-2 font-mono text-[10px] leading-[1.9]">
                    {codeRows.map(([num, code, kind], i) => (
                        <div key={num} className={cn("flex", i === 6 && "bg-emerald-500/10")}>
                            <span className="w-6 shrink-0 select-none pr-2 text-right text-muted-foreground/60">{num}</span>
                            <span
                                className={cn(
                                    "whitespace-pre",
                                    (kind === "def" || kind === "doc") && "text-sky-600 dark:text-sky-400",
                                    kind === "doc" && "text-amber-600 dark:text-amber-400",
                                    kind === "kw" && "text-violet-600 dark:text-violet-400"
                                )}
                            >
                                {code}
                                {/* The diagnostics squiggle — the undefined
                                    name underlined in amber. */}
                                {i === 5 && (
                                    <span className="ml-0.5 font-bold text-amber-500 underline decoration-wavy decoration-amber-500 underline-offset-4" title="Undefined name `inside`? — quick-fix available">insde</span>
                                )}
                                {i === 6 && <span aria-hidden="true"> </span>}
                            </span>
                        </div>
                    ))}
                    {/* The completion popup — ranked matches, the selected
                        one highlighted, a signature strip on top. */}
                    <div className="absolute bottom-1.5 left-[4.7rem] z-10 w-[13.5rem] rounded-md border border-border bg-popover shadow-lg">
                        <div className="border-b border-border/60 bg-muted/40 px-2 py-1 text-[8.5px] text-muted-foreground">
                            <span className="text-foreground font-semibold">estimatePi</span>(darts: <span className="text-sky-600 dark:text-sky-400">int</span>) → <span className="text-sky-600 dark:text-sky-400">float</span>
                        </div>
                        {[
                            ["estimatePi", "the function you typed 80% of", true],
                            ["estimate_pi_Leibniz", "montecarlopi.py", false],
                            ["estimate_area", "geometry.py", false],
                        ].map(([name, hint, selected]) => (
                            <div
                                key={name as string}
                                className={cn(
                                    "flex items-center gap-1.5 px-2 py-1 text-[9.5px]",
                                    selected ? "rounded-sm bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"
                                )}
                            >
                                <span className={cn("size-1.5 shrink-0 rounded-sm", selected ? "bg-emerald-500" : "bg-sky-500/60")} aria-hidden="true"/>
                                <span className="truncate font-mono">{name as string}</span>
                                <span className="ml-auto truncate text-[8px] italic">{hint as string}</span>
                            </div>
                        ))}
                        <div className="border-t border-border/60 px-2 py-0.5 text-[8px] text-muted-foreground">↑↓ choose · Tab accept · Esc close</div>
                    </div>
                </div>
                {/* The quick-fix + symbol-action chips. */}
                <div className="flex flex-wrap items-center gap-1.5 text-[9.5px]">
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-600 dark:text-amber-400">⚡ quick-fix: rename to `inside`</span>
                    <span className="rounded-full border border-border/60 px-2 py-0.5 text-muted-foreground">Shift+F6 rename symbol</span>
                    <span className="rounded-full border border-border/60 px-2 py-0.5 text-muted-foreground">F12 go to def</span>
                    <span className="ml-auto text-muted-foreground">Pyright · Go, TS, JS, Rust behind it</span>
                </div>
            </div>
        </div>
    );
}

/** A miniature of the debug surface: the paused debugger bar, a
 *  breakpoint in the gutter with the paused line highlighted, the
 *  variables and call stack, and the flame-graph strip. */
function SceneDebug() {
    return (
        <div className="flex h-full flex-col overflow-hidden rounded-xl" role="img" aria-label="A miniature of the debugging surface: a paused debugger toolbar, a breakpoint with the paused line, a variables and call-stack panel, and a flame graph strip">
            <SceneMenuBar/>
            <div className="flex h-full min-h-0 flex-col gap-2 border border-border/60 bg-muted/20 p-3">
                {/* The paused debugger toolbar. */}
                <div className="flex items-center gap-1.5 rounded-md border border-border/60 bg-background px-2 py-1.5 text-[10px]">
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-600 dark:text-amber-400">
                        <span className="size-1.5 animate-pulse rounded-full bg-amber-500" aria-hidden="true"/>paused
                    </span>
                    {[
                        ["▶", "continue"],
                        ["↷", "step over"],
                        ["↘", "step into"],
                        ["↰", "step out"],
                    ].map(([glyph, label]) => (
                        <span
                            key={label}
                            className="inline-flex items-center gap-1 rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground"
                            title={label}
                        >
                            {glyph}
                        </span>
                    ))}
                    <span className="ml-auto font-mono text-[9px] text-muted-foreground">line 18 · darts = 100 000</span>
                </div>
                <div className="flex min-h-0 flex-1 gap-2">
                    {/* The paused code pane — breakpoint dot in the
                        gutter, paused line highlighted. */}
                    <div className="relative flex min-w-0 flex-1 flex-col rounded-md border border-border/60 bg-background p-2 font-mono text-[10px] leading-[1.9]">
                        {[
                            ["14", "    inside = 0", false],
                            ["15", "    for i in range(darts):", false],
                            ["16", "        x, y = random.random(), random.random()", false],
                            ["17", "        if x * x + y * y <= 1.0:", false],
                            ["18", "            inside += 1", true],
                            ["19", "    return 4.0 * inside / darts", false],
                        ].map(([num, code, paused]) => (
                            <div key={num as string} className={cn("flex", paused && "bg-amber-500/15")}>
                                <span className="relative w-6 shrink-0 select-none pr-2 text-right text-muted-foreground/60">
                                    {num as string}
                                    {/* The breakpoint dot rides line 18's gutter. */}
                                    {(num as string) === "18" && (
                                        <span className="absolute -left-0.5 top-1/2 -translate-y-1/2 size-2 rounded-full bg-rose-500 ring-2 ring-rose-500/30" aria-hidden="true"/>
                                    )}
                                </span>
                                <span className="whitespace-pre text-muted-foreground">
                                    {code as string}
                                    {paused ? <span className="ml-0.5 inline-block h-3 w-0.5 translate-y-0.5 bg-amber-500" aria-hidden="true"/> : null}
                                </span>
                            </div>
                        ))}
                        {/* The watch chip — re-evaluated every step. */}
                        <span className="absolute right-2 top-2 rounded-full border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 text-[8.5px] font-semibold text-sky-600 dark:text-sky-400">watch · inside &lt; darts ✓</span>
                    </div>
                    {/* The variables + call-stack rail. */}
                    <div className="flex w-[38%] min-w-0 flex-col gap-1.5 rounded-md border border-border/60 bg-background p-2">
                        <span className="text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">Variables</span>
                        {[
                            ["darts", "100000"],
                            ["inside", "78539"],
                            ["x, y", "0.5231, 0.8478"],
                        ].map(([k, v]) => (
                            <div key={k} className="flex items-baseline gap-1 font-mono text-[9px]">
                                <span className="truncate text-foreground">{k}</span>
                                <span className="truncate text-muted-foreground">= {v}</span>
                            </div>
                        ))}
                        <span className="mt-1 text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">Call stack</span>
                        <div className="flex flex-col gap-0.5 font-mono text-[9px]">
                            <span className="truncate text-emerald-600 dark:text-emerald-400">estimatePi · line 18</span>
                            <span className="truncate text-muted-foreground">↳ &lt;module&gt; · line 24</span>
                        </div>
                    </div>
                </div>
                {/* The flame-graph strip — where the time went. */}
                <div className="flex flex-col gap-1">
                    <div className="flex h-4 overflow-hidden rounded-sm border border-border/60" aria-hidden="true">
                        {[
                            ["estimatePi", "bg-emerald-500/70", 46],
                            ["random.random", "bg-sky-500/70", 31],
                            ["range", "bg-violet-500/60", 12],
                            ["&lt;module&gt;", "bg-amber-500/60", 11],
                        ].map(([label, color, w]) => (
                            <span
                                key={label as string}
                                className={cn("flex items-center truncate px-1 text-[7.5px] font-semibold text-white/90", color as string)}
                                style={{width: `${w as number}%`}}
                            >
                                {label as string}
                            </span>
                        ))}
                    </div>
                    <span className="text-[9px] text-muted-foreground">flame graph · 1.24s total · sorted by self time</span>
                </div>
            </div>
        </div>
    );
}

/** A miniature of the collaboration surface in EITHER session mode.
 *  Mirror — the HOST window and a GUEST window render the SAME open
 *  menu (the mirrored menubar + submenu + the peer's hover highlight)
 *  for the "shared screen" feel; Individual — each window keeps its
 *  OWN view while a quiet sync feed carries the files, runs and
 *  edits. The in-card mode toggle live-switches this miniature
 *  alongside the narration. */
function SceneCollab({mode}: {mode: CollabMode}) {
    // Whether the room currently mirrors every window's state.
    const isMirror = mode === "mirror";
    // The mirrored menu both windows render identically.
    const mirroredMenu = (
        <div className="flex flex-col gap-0.5 rounded-md border border-border/60 bg-popover p-1 shadow-lg">
            {[
                ["Workbenches", "▸", true], // the open submenu trigger
                ["Code Analysis", "", false],
                ["Snippets & Library", "", false],
            ].map(([label, arrow, active]) => (
                <span
                    key={label as string}
                    className={cn(
                        "flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[8.5px]",
                        active ? "bg-muted text-foreground" : "text-muted-foreground"
                    )}
                >
                    {label as string}
                    {arrow ? <span className="ml-auto text-muted-foreground" aria-hidden="true">{arrow as string}</span> : null}
                </span>
            ))}
        </div>
    );
    // The submenu the host drilled into — mirrored on the guest too.
    const mirroredSub = (
        <div className="flex flex-col gap-0.5 rounded-md border border-sky-500/40 bg-popover p-1 shadow-lg">
            <span className="px-1 text-[7.5px] uppercase tracking-wide text-muted-foreground">Workbenches</span>
            <span className="flex items-center gap-1 rounded-sm bg-sky-500/15 px-1.5 py-0.5 text-[8.5px] text-foreground">
                SQL workbench
                {/* The REMOTE HOVER marker — the peer's pointer rests
                    here in Mirror mode, so every window highlights it
                    (peer pointers are not shared in Individual). */}
                {isMirror && <span className="ml-auto size-1.5 rounded-full bg-sky-500" aria-hidden="true"/>}
            </span>
            <span className="px-1.5 py-0.5 text-[8.5px] text-muted-foreground">API client</span>
            <span className="px-1.5 py-0.5 text-[8.5px] text-muted-foreground">Hex editor</span>
        </div>
    );
    return (
        <div
            className="flex h-full flex-col overflow-hidden rounded-xl"
            role="img"
            aria-label={isMirror
                ? "A miniature of the everything-mirrored collaboration session: the host window and a guest window showing the same open menu, submenu and hovered item, with a live activity feed beneath"
                : "A miniature of the individual-mode collaboration session: the host and the guest each keep their own view — different tabs, their own scroll — while the files, runs and edits sync quietly in the background"}
        >
            <SceneMenuBar/>
            <div className="flex h-full min-h-0 flex-col gap-2 border border-border/60 bg-muted/20 p-3">
                {/* The room header — who is in, how it is sealed. */}
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">● live · room swift-falcon-42</span>
                    <span className="ml-auto text-[10px] text-muted-foreground">AES-GCM · door password ✓</span>
                </div>
                {/* The TWO windows — in Mirror every menu, submenu and
                    hover reflects across them (the shared-screen
                    effect); in Individual each window keeps its own. */}
                <div className="relative flex min-h-0 flex-1 gap-2">
                    {/* The host window. */}
                    <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-md border border-border/60 bg-background p-1.5">
                        <span className="flex items-center gap-1 text-[8.5px] font-semibold text-foreground">
                            <span className="size-1.5 rounded-full bg-rose-500" aria-hidden="true"/>HostUser
                            <span className="ml-auto font-normal text-muted-foreground">desktop app</span>
                        </span>
                        <div className="flex gap-1">
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[8px] font-semibold text-foreground">Tools ▸ Workbenches</span>
                            {mirroredMenu}
                            {mirroredSub}
                        </div>
                        <span className="mt-auto text-[8px] text-muted-foreground">
                            {isMirror ? "their pointer: SQL workbench ↑" : "your view — nobody moves it"}
                        </span>
                    </div>
                    {/* The guest window — IDENTICAL surface state in
                        Mirror; its OWN tab, scroll and cursor in
                        Individual. */}
                    {isMirror ? (
                        <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-md border border-sky-500/40 bg-background p-1.5">
                            <span className="flex items-center gap-1 text-[8.5px] font-semibold text-foreground">
                                <span className="size-1.5 rounded-full bg-sky-500" aria-hidden="true"/>Guest-4821
                                <span className="ml-auto font-normal text-muted-foreground">browser tab</span>
                            </span>
                            <div className="flex gap-1">
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[8px] font-semibold text-foreground">Tools ▸ Workbenches</span>
                                {mirroredMenu}
                                {mirroredSub}
                            </div>
                            <span className="mt-auto text-[8px] text-sky-600 dark:text-sky-400">mirrored · right-click menus too</span>
                        </div>
                    ) : (
                        <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-md border border-sky-500/40 bg-background p-1.5">
                            <span className="flex items-center gap-1 text-[8.5px] font-semibold text-foreground">
                                <span className="size-1.5 rounded-full bg-sky-500" aria-hidden="true"/>Guest-4821
                                <span className="ml-auto font-normal text-muted-foreground">browser tab</span>
                            </span>
                            {/* Their OWN open tabs — a different file, their own scroll. */}
                            <div className="flex gap-1">
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[8px] font-semibold text-foreground">Notes.md</span>
                                <span className="rounded px-1.5 py-0.5 text-[8px] text-muted-foreground">HelloPraxam.py ●</span>
                            </div>
                            <span className="text-[8px] leading-snug text-muted-foreground"># their own scroll, their own cursor</span>
                            <span className="mt-auto text-[8px] text-sky-600 dark:text-sky-400">own view · never moves ✓</span>
                        </div>
                    )}
                </div>
                {/* The persistent action feed — what each peer is
                    doing: mirrored UI actions in Mirror, quiet data
                    sync in Individual. */}
                <div className="flex flex-col gap-1 rounded-md border border-border/60 bg-background px-2 py-1.5 text-[9.5px]">
                    <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-rose-500" aria-hidden="true"/><span className="text-rose-600 dark:text-rose-400">HostUser</span><span className="text-muted-foreground">{isMirror ? "opened Tools ▸ Workbenches · now" : "ran estimatePi(100_000) · output synced · now"}</span></span>
                    <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-sky-500" aria-hidden="true"/><span className="text-sky-600 dark:text-sky-400">Guest-4821</span><span className="text-muted-foreground">{isMirror ? "edited MonteCarloPi.py:12 · 2s ago" : "edited MonteCarloPi.py:12 · synced quietly · 2s ago"}</span></span>
                </div>
                {/* The mode strip — which session mode the room is in,
                    mirroring the in-card toggle's live state. */}
                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5", isMirror ? "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400" : "border-border/60")}>Mirror — every window follows{isMirror ? " ✓" : ""}</span>
                    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5", isMirror ? "border-border/60" : "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400")}>Individual — views stay your own{isMirror ? "" : " ✓"}</span>
                </div>
            </div>
        </div>
    );
}

/** A miniature of the share surfaces: the read-only snapshot dialog
 *  and the export menu side by side, with a copyable-link chip. */
function SceneShare() {
    return (
        <div className="flex h-full flex-col justify-center gap-2 rounded-xl border border-border/60 bg-muted/20 p-4 sm:flex-row sm:items-center" role="img" aria-label="A miniature of the publish snapshot dialog with file checkboxes and a shareable link, next to the export options">
            {/* The publish dialog. */}
            <div className="flex-1 rounded-xl border border-border/60 bg-background p-3 shadow-sm">
                <div className="text-[11px] font-semibold">Publish read-only snapshot</div>
                <div className="mt-1 text-[10px] leading-relaxed text-muted-foreground">Pick the files, get one link — anyone can read the code, nobody can change it.</div>
                <div className="mt-2 flex flex-col gap-1 font-mono text-[9.5px]">
                    <span className="flex items-center gap-1.5"><span className="rounded border border-emerald-500 bg-emerald-500/20 px-0.5 text-[8px] text-emerald-600 dark:text-emerald-400" aria-hidden="true">✓</span>HelloPraxam.py</span>
                    <span className="flex items-center gap-1.5"><span className="rounded border border-emerald-500 bg-emerald-500/20 px-0.5 text-[8px] text-emerald-600 dark:text-emerald-400" aria-hidden="true">✓</span>results.csv</span>
                    <span className="flex items-center gap-1.5"><span className="rounded border border-border bg-muted/40 px-0.5 text-[8px]" aria-hidden="true"> </span>Notes.txt</span>
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate rounded-md border border-border/60 bg-muted/40 px-2 py-1 font-mono text-[10px] text-muted-foreground">https://…/#praxam=…</span>
                    <span className="rounded-md bg-emerald-600 px-1.5 py-1 text-[9px] font-semibold text-white" aria-hidden="true">copy</span>
                </div>
            </div>
            {/* The export menu — everything leaves WITH the results. */}
            <div className="flex flex-1 flex-col gap-1 rounded-xl border border-border/60 bg-background p-3 text-[10px] shadow-sm">
                <span className="font-semibold">Export the session…</span>
                {["Standalone HTML (figures embedded)", "Jupyter notebook (.ipynb)", "Markdown report + tables", "Session Replay recording", "Zip of the project"].map((item) => (
                    <span key={item} className="text-muted-foreground">↳ {item}</span>
                ))}
            </div>
        </div>
    );
}

/** A miniature of the customize surfaces: the theme picker with a
 *  live swatch strip, the workspace-sessions chips (named layout
 *  presets), the extensions toggle row and the snippet marketplace
 *  search — the "make it yours" layer. */
function SceneCustomize() {
    return (
        <div className="flex h-full flex-col overflow-hidden rounded-xl" role="img" aria-label="A miniature of the Praxam customization surfaces: the theme picker, workspace session presets, extension switches and the snippet marketplace">
            <SceneMenuBar/>
            <div className="flex h-full min-h-0 gap-2 border border-border/60 bg-muted/20 p-3">
                {/* The theme picker — a live swatch strip. */}
                <div className="flex w-[42%] min-w-0 flex-col gap-1.5 rounded-md border border-border/60 bg-background p-2">
                    <span className="text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">Theme</span>
                    <div className="flex flex-wrap gap-1">
                        {["#10b981", "#0ea5e9", "#8b5cf6", "#f59e0b", "#f43f5e", "#14b8a6"].map((c, i) => (
                            <span
                                key={c}
                                className={cn("size-4 rounded-md border", i === 0 ? "border-2 border-emerald-500 shadow-sm" : "border-border/60")}
                                style={{backgroundColor: c}}
                                aria-hidden="true"
                            />
                        ))}
                    </div>
                    <span className="text-[10px] text-foreground">Modern Minimal</span>
                    <span className="text-[9px] leading-snug text-muted-foreground">47 themes · light + dark · font + text-size scaling</span>
                    {/* The accessibility suite lives one row down. */}
                    <div className="mt-auto flex flex-col gap-0.5 text-[8.5px] leading-snug text-muted-foreground">
                        <span>High contrast · reduce motion · dyslexia font</span>
                        <span className="text-emerald-600 dark:text-emerald-400">a11y suite on by design</span>
                    </div>
                </div>
                {/* Workspace sessions — the named layout presets. */}
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-md border border-border/60 bg-background p-2">
                    <span className="text-[9.5px] font-semibold uppercase tracking-wide text-muted-foreground">Workspace sessions</span>
                    <div className="flex flex-wrap gap-1">
                        {["Deep work", "Debugging", "Teaching", "Review"].map((s, i) => (
                            <span
                                key={s}
                                className={cn(
                                    "rounded-full border px-1.5 py-0.5 text-[9px]",
                                    i === 0
                                        ? "border-emerald-500/50 bg-emerald-500/10 font-semibold text-emerald-600 dark:text-emerald-400"
                                        : "border-border/60 text-muted-foreground"
                                )}
                            >
                                {s}
                            </span>
                        ))}
                    </div>
                    {/* The session card — tabs + splits + panel state. */}
                    <div className="flex flex-col gap-1 rounded border border-border/50 bg-muted/30 p-1.5 font-mono text-[8.5px] leading-relaxed text-muted-foreground">
                        <span>tabs: 4 · splits: 2 · panel: terminal</span>
                        <span className="text-emerald-600 dark:text-emerald-400">restored after F5 — buffers intact</span>
                    </div>
                    {/* Extensions + snippets. */}
                    <div className="mt-auto flex flex-col gap-1">
                        <div className="flex items-center gap-1.5 text-[9px]">
                            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/50 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true">✓</span>
                            <span className="text-foreground">Extensions</span>
                            <span className="text-muted-foreground">permission-prompted</span>
                        </div>
                        <div className="flex items-center gap-1.5 rounded border border-border/60 bg-muted/30 px-1.5 py-1 text-[9px]">
                            <span className="text-muted-foreground">Search snippets…</span>
                            <span className="ml-auto rounded-full bg-violet-500/10 px-1.5 text-[8.5px] font-semibold text-violet-600 dark:text-violet-400">2,100+ tests</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

/** Map a scene id to its miniature — every scene accepts the collab
 *  mode prop; only the collab miniature reads it (the rest ignore
 *  it), so the toggle can live-switch the collab scene in place. */
const SCENES: Record<TourStep["scene"], (props: {mode: CollabMode}) => React.ReactElement> = {
    explorer: SceneExplorer,
    run: SceneRun,
    output: SceneOutput,
    intel: SceneIntel,
    debug: SceneDebug,
    collab: SceneCollab,
    share: SceneShare,
    customize: SceneCustomize,
};

/** The persisted progress record — the furthest step ever visited
 *  plus whether the tour has been completed (stored under
 *  praxam.tour.progress). */
interface TourProgress {
    furthest: number;
    completed: boolean;
}

/** The localStorage key the tour's progress record lives under. */
const TOUR_PROGRESS_KEY = "praxam.tour.progress";

export function ProductTour() {
    // The current step index.
    const [step, setStep] = React.useState(0);
    // Autoplay: advances every STEP_MS_BY_SPEED[speed] while playing.
    const [playing, setPlaying] = React.useState(true);
    // The autoplay speed (Slow / Normal / Fast) — a first-class control.
    const [speed, setSpeed] = React.useState<TourSpeed>("normal");
    // The travel direction of the last navigation (for the slide-in).
    const [direction, setDirection] = React.useState<1 | -1>(1);
    // The collab step's session mode — the in-card segmented toggle
    // live-switches the narration AND the miniature between Mirror
    // and Individual.
    const [collabMode, setCollabMode] = React.useState<CollabMode>("mirror");
    // The persisted tour progress — furthest step + completion flag.
    const [progress, setProgress] = React.useState<TourProgress>({furthest: 0, completed: false});
    // Whether the persisted progress has been read once on mount —
    // gates the resume affordance and any writes back to storage.
    const [progressReady, setProgressReady] = React.useState(false);
    const timerRef = React.useRef<number | undefined>(undefined);

    // Respect prefers-reduced-motion: autoplay starts OFF.
    React.useEffect(() => {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            setPlaying(false);
        }
    }, []);

    // ── Persisted progress (localStorage) ───────────────────────
    // Mount: read the furthest step + completion flag — the tour
    // never auto-jumps on load, it only OFFERS the resume.
    React.useEffect(() => {
        try {
            const raw = window.localStorage.getItem(TOUR_PROGRESS_KEY);
            if (raw) {
                const parsed = JSON.parse(raw) as Partial<TourProgress>;
                const stored = typeof parsed.furthest === "number" && Number.isFinite(parsed.furthest) ? parsed.furthest : 0;
                setProgress({
                    furthest: Math.min(Math.max(Math.trunc(stored), 0), STEPS.length - 1),
                    completed: parsed.completed === true,
                });
            }
        } catch {
            /* storage blocked or corrupted — the tour still works without persistence. */
        }
        setProgressReady(true);
    }, []);

    // Track: grow the furthest step as the user advances; reaching
    // the last step marks the tour completed.
    React.useEffect(() => {
        if (!progressReady) {
            return;
        }
        setProgress((prev) => {
            const furthest = Math.max(prev.furthest, step);
            const completed = prev.completed || step === STEPS.length - 1;
            if (furthest === prev.furthest && completed === prev.completed) {
                return prev;
            }
            return {furthest, completed};
        });
    }, [step, progressReady]);

    // Persist: mirror the progress record to localStorage whenever it
    // changes — only after the mount-time read, so the stale default
    // never clobbers the stored record.
    React.useEffect(() => {
        if (!progressReady) {
            return;
        }
        try {
            window.localStorage.setItem(TOUR_PROGRESS_KEY, JSON.stringify(progress));
        } catch {
            /* storage blocked — keep the in-memory progress. */
        }
    }, [progress, progressReady]);

    // ── Deep-linkable steps (#step-N) ─────────────────────────────
    // The tour is shareable PER STEP: mounting with #step-3 opens on
    // step 3, every navigation rewrites the hash (replaceState, so the
    // back button walks the step history), and hashchange (Back /
    // Forward) drives the step in turn. Malformed hashes fall back to
    // step 1 silently.
    const stepFromHash = (): number => {
        const m = /^#step-(\d+)$/.exec(window.location.hash);
        if (!m) return 0;
        const n = Number.parseInt(m[1] ?? "0", 10);
        return Number.isFinite(n) ? Math.min(Math.max(n - 1, 0), STEPS.length - 1) : 0;
    };
    const goToStep = React.useCallback((next: number) => {
        setStep((prev) => {
            const wrapped = ((next % STEPS.length) + STEPS.length) % STEPS.length;
            setDirection(wrapped >= prev ? 1 : -1);
            try {
                window.history.replaceState(null, "", wrapped === 0 ? "#step-1" : `#step-${wrapped + 1}`);
            } catch {
                /* history blocked — the step still moves */
            }
            return wrapped;
        });
    }, []);
    React.useEffect(() => {
        // Mount: honor a deep-linked step in the hash (without moving
        // the history the user landed with).
        const fromHash = stepFromHash();
        if (fromHash > 0) setStep(fromHash);
        const onHashChange = () => setStep(stepFromHash());
        window.addEventListener("hashchange", onHashChange);
        return () => window.removeEventListener("hashchange", onHashChange);
    }, []);

    // The autoplay timer — one interval, restarted on manual navigation
    // AND on speed changes (the interval cadence is the speed's).
    React.useEffect(() => {
        if (!playing) return;
        timerRef.current = window.setInterval(() => {
            goToStep(step + 1);
        }, STEP_MS_BY_SPEED[speed]);
        return () => window.clearInterval(timerRef.current);
    }, [playing, speed, step, goToStep]);

    // Keyboard stepping — arrows, Home/End; Space toggles autoplay;
    // the numbers 1..9 jump straight to a step (the rail's keyboard).
    React.useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "ArrowRight") {
                goToStep(step + 1);
            } else if (e.key === "ArrowLeft") {
                goToStep(step - 1);
            } else if (e.key === "Home") {
                goToStep(0);
            } else if (e.key === "End") {
                goToStep(STEPS.length - 1);
            } else if (/^[1-9]$/.test(e.key)) {
                const n = Number.parseInt(e.key, 10) - 1;
                if (n < STEPS.length) goToStep(n);
            } else if (e.key === " ") {
                // Only when the focus is on the page body (not a button).
                if (document.activeElement === document.body) {
                    e.preventDefault();
                    setPlaying((v) => !v);
                }
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [step, goToStep]);

    const current = STEPS[step];
    const Scene = SCENES[current.scene];

    // The collab step narrates its CURRENT mode — the in-card toggle
    // live-switches the body, the benefit line, the key chips and the
    // miniature together, so the difference is felt, not described.
    const isCollabStep = current.scene === "collab";
    const modeCopy = COLLAB_COPY[collabMode];
    const stepBody = isCollabStep ? modeCopy.body : current.body;
    const stepBenefit = isCollabStep ? modeCopy.benefit : current.benefit;
    const stepKbd = isCollabStep ? modeCopy.kbd : current.kbd;

    // Start over: rewind to step 1 and forget the remembered progress
    // (so the completion row and the resume affordance retire too).
    const startOver = () => {
        goToStep(0);
        setProgress({furthest: 0, completed: false});
    };

    return (
        <SiteShell active="/tour">
            {/* ── Hero ──────────────────────────────────────────── */}
            <section className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">The two-minute tour</h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        Eight steps, one promise: your folder becomes a working IDE — the runs execute on
                        your machine, the intelligence is real (LSP, debugger, profiler), the output is
                        captured in full, and nothing leaves unless you share it. Step through with the
                        arrows, the numbered rail, the number keys, or let it play at your pace — slow
                        autoplay is exactly two minutes, and every step has its own shareable link.
                    </p>
                    {/* The resume affordance — the tour remembers the
                        furthest step reached; it never auto-jumps, it
                        only offers the jump back to it. */}
                    {progressReady && !progress.completed && progress.furthest > step && (
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                            <span className="text-[13px] text-muted-foreground">Been here before?</span>
                            <button
                                type="button"
                                onClick={() => goToStep(progress.furthest)}
                                aria-label={`Resume the tour at step ${progress.furthest + 1}: ${STEPS[progress.furthest].title}`}
                                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-[12.5px] font-medium text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-400"
                            >
                                <History className="size-3.5" aria-hidden="true"/>
                                Resume at step {progress.furthest + 1} — {STEPS[progress.furthest].title}
                            </button>
                        </div>
                    )}
                </div>
            </section>

            {/* ── The tour stage ────────────────────────────────── */}
            <section aria-label="The interactive tour" className="border-b border-border/60">
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10">
                    {/* The screen-reader announcements — every step change
                        narrates itself without stealing focus. */}
                    <p className="sr-only" aria-live="polite">
                        {`Tour step ${step + 1} of ${STEPS.length}: ${current.title}. ${stepBenefit}${isCollabStep ? ` Session mode: ${collabMode === "mirror" ? "Mirror — every window follows" : "Individual — views stay your own, data still syncs"}.` : ""}`}
                    </p>
                    {/* The stage: narration on the left, the miniature on
                        the right (stacked on small screens). */}
                    <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-stretch">
                        <div className="flex flex-col gap-4">
                            {/* The narration card + the collab mode
                                toggle + the benefit chip + the keyboard
                                chips + the under-the-hood note + the
                                try-it-live CTA. */}
                            <div className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5">
                                <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                                    Step {step + 1} of {STEPS.length}
                                </span>
                                <h2 className="text-xl font-semibold">{current.title}</h2>
                                {/* The collab step's segmented mode toggle —
                                    live-switches the narration below AND
                                    the miniature beside it, so the user
                                    FEELS Mirror vs Individual. */}
                                {isCollabStep && (
                                    <div className="flex flex-col gap-1.5">
                                        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">Session mode — feel the difference</span>
                                        <div className="flex items-center gap-1 self-start rounded-xl border border-border/60 bg-muted/30 p-1" role="group" aria-label="Collaboration session mode">
                                            {COLLAB_MODE_CHIPS.map((chip) => (
                                                <button
                                                    key={chip.id}
                                                    type="button"
                                                    onClick={() => {
                                                        // Picking a mode is engagement — pause the autoplay so the comparison is not cut short.
                                                        setPlaying(false);
                                                        setCollabMode(chip.id);
                                                    }}
                                                    aria-pressed={collabMode === chip.id}
                                                    className={cn(
                                                        "flex flex-col items-start rounded-lg px-2.5 py-1 text-left transition-colors",
                                                        collabMode === chip.id
                                                            ? "bg-emerald-600 text-white dark:bg-emerald-500"
                                                            : "text-muted-foreground hover:bg-accent"
                                                    )}
                                                >
                                                    <span className="text-[11.5px] font-semibold">{chip.label}</span>
                                                    <span className="text-[9px] leading-tight opacity-85">{chip.hint}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{stepBody}</p>
                                {/* The concrete benefit this step earns. */}
                                <span className="mt-1 flex items-start gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.07] px-3 py-2 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                                    <span aria-hidden="true">★</span>
                                    {stepBenefit}
                                </span>
                                {/* The keyboard chips — the KEYS this step's
                                    surface carries (the tour teaches
                                    shortcuts, not just clicks). */}
                                <div className="flex flex-wrap gap-1.5" aria-label="Shortcuts for this step">
                                    {stepKbd.map((hint) => (
                                        <span
                                            key={hint}
                                            className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-muted/40 px-2 py-1 font-mono text-[10.5px] text-muted-foreground"
                                        >
                                            {hint}
                                        </span>
                                    ))}
                                </div>
                                {/* The under-the-hood disclosure — the
                                    one-or-two-sentence technical note this
                                    step can back up. */}
                                {current.detail && (
                                    <details className="group rounded-xl border border-border/60 bg-muted/20 px-3 py-2">
                                        <summary className="flex cursor-pointer select-none items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground list-none hover:text-foreground [&::-webkit-details-marker]:hidden">
                                            <ChevronRight className="size-3.5 motion-safe:transition-transform group-open:rotate-90" aria-hidden="true"/>
                                            Under the hood
                                        </summary>
                                        <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">{current.detail}</p>
                                    </details>
                                )}
                                {/* The try-it-live CTA — jump straight into
                                    the real surface this step depicts. */}
                                <Link
                                    href={current.tryIt.href}
                                    className="mt-1 flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                                >
                                    {current.tryIt.label}
                                    <span aria-hidden="true">→</span>
                                </Link>
                            </div>
                            {/* The controls: prev / play-pause / next + the
                                speed chips. */}
                            <div className="flex items-center gap-2" role="group" aria-label="Tour controls">
                                <button
                                    type="button"
                                    onClick={() => goToStep(step - 1)}
                                    className="flex size-9 items-center justify-center rounded-xl border border-border transition-colors hover:bg-accent"
                                    aria-label="Previous step"
                                >
                                    <ChevronLeft className="size-4"/>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPlaying((v) => !v)}
                                    className="flex size-9 items-center justify-center rounded-xl border border-border transition-colors hover:bg-accent"
                                    aria-label={playing ? "Pause the autoplay" : "Play the autoplay"}
                                    aria-pressed={playing}
                                >
                                    {playing ? <Pause className="size-4"/> : <Play className="size-4"/>}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => goToStep(step + 1)}
                                    className="flex size-9 items-center justify-center rounded-xl border border-border transition-colors hover:bg-accent"
                                    aria-label="Next step"
                                >
                                    <ChevronRight className="size-4"/>
                                </button>
                                {/* The speed chips — the autoplay cadence
                                    (Slow 15s / Normal 9s / Fast 5s per
                                    step); the countdown bar follows the
                                    same clock. */}
                                <div className="ml-1 flex items-center gap-1 rounded-xl border border-border/60 p-0.5" role="group" aria-label="Autoplay speed">
                                    {SPEED_CHIPS.map((chip) => (
                                        <button
                                            key={chip.id}
                                            type="button"
                                            onClick={() => setSpeed(chip.id)}
                                            aria-pressed={speed === chip.id}
                                            aria-label={`Autoplay speed ${chip.label}`}
                                            className={cn(
                                                "rounded-lg px-2 py-1 text-[11px] font-medium tabular-nums transition-colors",
                                                speed === chip.id
                                                    ? "bg-emerald-600 text-white dark:bg-emerald-500"
                                                    : "text-muted-foreground hover:bg-accent"
                                            )}
                                        >
                                            {chip.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            {/* The chapter rail — numbered, titled chips
                                (the direct jump per step; each step's link
                                is shareable via the URL hash). */}
                            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Tour chapters">
                                {STEPS.map((s, i) => (
                                    <button
                                        key={s.title}
                                        type="button"
                                        role="tab"
                                        aria-selected={i === step}
                                        aria-label={`Chapter ${i + 1}: ${s.title}`}
                                        onClick={() => goToStep(i)}
                                        className={cn(
                                            "flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors",
                                            i === step
                                                ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                                : "border-border/60 text-muted-foreground hover:bg-accent"
                                        )}
                                    >
                                        <span
                                            className={cn(
                                                "flex size-4.5 items-center justify-center rounded-full font-mono text-[9.5px] font-semibold tabular-nums",
                                                i === step ? "bg-emerald-600 text-white dark:bg-emerald-500" : "bg-muted text-muted-foreground"
                                            )}
                                            aria-hidden="true"
                                        >
                                            {i + 1}
                                        </span>
                                        {s.title}
                                    </button>
                                ))}
                            </div>
                        </div>
                        {/* The miniature stage — a fixed height so scenes
                            never jump the layout between steps. */}
                        <div className="min-h-[340px] lg:min-h-[380px]">
                            {/* The scene remounts per step; the slide comes
                                from the direction of travel (the next step
                                slides in from the right, Back slides in
                                from the left) — instant under
                                reduced-motion via the motion-safe classes. */}
                            <div
                                key={step}
                                className={cn(
                                    "h-full motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300",
                                    direction > 0
                                        ? "motion-safe:slide-in-from-right-4"
                                        : "motion-safe:slide-in-from-left-4"
                                )}
                            >
                                <Scene mode={collabMode}/>
                            </div>
                            {/* The countdown rail — how long until autoplay
                                advances. A CSS animation keyed on step+speed
                                (so manual navigation restarts it honestly);
                                paused when the autoplay is paused. The
                                animation lives in globals.css's
                                @keyframes praxam-tour-step. */}
                            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                                <div
                                    key={`${step}-${speed}-${playing ? "run" : "hold"}`}
                                    className="h-full rounded-full bg-emerald-600/70 dark:bg-emerald-400/70"
                                    style={{
                                        animation: playing
                                            ? `praxam-tour-step ${STEP_MS_BY_SPEED[speed]}ms linear forwards`
                                            : "none",
                                        width: playing ? undefined : "100%",
                                    }}
                                />
                            </div>
                        </div>
                    </div>

                    {/* The progress rule — where the tour is overall. */}
                    <div
                        className="h-1 w-full overflow-hidden rounded-full bg-muted"
                        role="progressbar"
                        aria-valuemin={1}
                        aria-valuemax={STEPS.length}
                        aria-valuenow={step + 1}
                        aria-label="Tour progress"
                    >
                        <div
                            className="h-full rounded-full bg-emerald-600 transition-all duration-300 dark:bg-emerald-400"
                            style={{width: `${((step + 1) / STEPS.length) * 100}%`}}
                        />
                    </div>
                    {/* The completion row — once the last step has been
                        reached, a subtle check and the start-over
                        affordance ride the progress rule. */}
                    {progressReady && progress.completed && (
                        <div className="flex flex-wrap items-center gap-3 text-[13px]">
                            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                                <Check className="size-4" aria-hidden="true"/>
                                Tour completed
                            </span>
                            <button
                                type="button"
                                onClick={startOver}
                                className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-3 py-1 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                            >
                                <RotateCcw className="size-3.5" aria-hidden="true"/>
                                Start over
                            </button>
                            {/* Announce the completion to assistive tech the moment it flips. */}
                            <p className="sr-only" aria-live="polite">Tour completed.</p>
                        </div>
                    )}
                </div>
            </section>

            {/* ── Why Praxam — the sixteen major benefits band ─── */}
            <section aria-label="Why Praxam" className="border-b border-border/60 bg-muted/20">
                <div className="mx-auto w-full max-w-6xl px-4 py-14">
                    <h2 className="text-2xl font-bold tracking-tight">Why people run with Praxam</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        The same eight steps could run anywhere. These sixteen are the reasons to run them
                        HERE — the honest pitch, in one strip.
                    </p>
                    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {BENEFITS.map((benefit) => (
                            <div key={benefit.title} className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                                <span className={cn("flex size-9 items-center justify-center rounded-xl", benefit.accent)}>
                                    <benefit.icon className="size-4.5" aria-hidden="true"/>
                                </span>
                                <h3 className="text-[15px] font-semibold">{benefit.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{benefit.body}</p>
                            </div>
                        ))}
                    </div>
                    {/* The numbers strip — the honest counters. */}
                    <dl className="mt-8 grid grid-cols-2 gap-4 rounded-2xl border border-border/60 bg-card p-5 text-center sm:grid-cols-4">
                        {[
                            ["30", "languages with a Run button"],
                            ["0", "accounts, telemetry, phoning home"],
                            ["2,100+", "tests pinning the behavior"],
                            ["100%", "of runs executing locally"],
                        ].map(([value, label]) => (
                            <div key={label} className="flex flex-col gap-1">
                                <dt className="sr-only">{label}</dt>
                                <dd className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{value}</dd>
                                <dd className="text-[12px] leading-snug text-muted-foreground">{label}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
            </section>

            {/* ── Who runs with it — the audience band ─────────── */}
            <section aria-label="Who Praxam is for" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-14">
                    <h2 className="text-2xl font-bold tracking-tight">Built for the people who actually run code</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        One workflow, three very different desks — each gets the same local-first engine
                        tuned to how they work.
                    </p>
                    <div className="mt-8 grid gap-4 md:grid-cols-3">
                        {AUDIENCES.map((aud) => (
                            <div key={aud.title} className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                                <h3 className="text-[15px] font-semibold">{aud.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{aud.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── The closing CTA ───────────────────────────────── */}
            <section aria-label="Start using Praxam" className="bg-muted/30">
                <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-4 px-4 py-14 text-center">
                    <h2 className="text-2xl font-bold tracking-tight">That&apos;s the whole idea</h2>
                    <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                        Everything else — 29 more languages, the SQL workbench, the extension system,
                        the desktop builds — hangs off these eight steps. The best next move is
                        opening the IDE and pointing it at a folder you already have.
                    </p>
                    <div className="flex flex-wrap justify-center gap-3">
                        <Link
                            href="/ide/"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                        >
                            <Rocket className="size-4" aria-hidden="true"/>
                            Open the IDE
                        </Link>
                        <Link
                            href="/templates"
                            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                        >
                            Or start from a template
                        </Link>
                    </div>
                </div>
            </section>
        </SiteShell>
    );
}

export default ProductTour;
