# Running Code & Output

```{admonition} TL;DR
:class: tip
What pressing Run (Ctrl+Enter) actually starts: the script executes through the selected interpreter with stdout/stderr streaming live, figures, DataFrame tables, variables, coverage and pytest results captured while the run is still going, and input() prompts answered live through the Output panel's stdin box. Beyond the foreground run it covers background runs, Run-All-In-Folder batches and cron-like scheduled runs, plus the 29+ other languages on their own detected runtimes. The rest of the page is the Output panel itself (tabs, folding, themes, sanitized rendering), the step-through Tutor with its live memory-model diagram, line and memory profiling, time-travel replay, run history with cached outputs and pinned baselines, and the export family.
```

## The run pipeline

Pressing **Run** (`Ctrl+Enter`) executes the open file:

- **Python** runs through the selected/located interpreter with a captured environment: stdout/stderr stream live, figures stabilize into the Figures tab, DataFrames into Tables, variables into Variables, coverage into Coverage, pytest results into Tests — all while the run is still going.
- **Interactive stdin**: when the script calls `input()`, the Output panel's stdin box answers live (Settings → Cache → interactive stdin). A "waiting for input" hint appears.
- **29+ other languages** run through their own detected runtimes with the same streaming, history and exports.

Runs can be demoted to the **Background Runs** tab (a newer Run takes over the Output panel); a clickable status-bar chip tracks "Run All In Folder" batches; the scheduler fires runs on cron-like patterns with weekday/window/cap options.

## The Output panel

- **Tabs**: Text, Figures, Tables, Variables, Coverage, Tests — plus a wrap toggle, search/filter box, clear, pin-baseline and the export family.
- **Themes**: the output renders in a selectable theme (paper, terminal, dark, solarized…; Settings → Editor → Output theme).
- **Folding**: runs of 3+ identical lines collapse into one clickable row; expanded folds stay expanded across output updates (the fold key is the run's start line, so streaming updates never re-collapse what you opened).
- **Auto width**: the body scrolls vertically only — long lines wrap (word wrap on by default) and wide grids scroll inside their own containers, never a horizontal axis on the whole panel.
- **Escaping hardening**: output text is fully escaped and sanitized before rendering — only printable text plus SGR color codes ever reach the DOM, so control-sequence payloads (ANSI control sequences stripped up front, e.g. hyperlinks inside Python 3.13 colorized tracebacks) can never corrupt the panel.

## Step-through tutor

The **Tutor** tab records a trace of the run and steps through it: a scrubber, narration, the live memory-model diagram (call stack left, heap right) — the diagram auto-fits the panel width — plus HTML/PNG/PDF export of any step.

## Profiling & replay

- **Profile tab**: line timing and tracemalloc tables with share bars, resizable Excel-grade columns, comparison against the previous run and heat overlays in the editor.
- **Replay / time-travel**: recorded traces scrub through variable states; the debugger adds breakpoints, stack watch and a watch grid.

## Run management

Run history (per file, searchable), cached output reload (honor the TTL), pinned baselines with diff view, output delivery dialog, and exports:

- Markdown, HTML (styled), PDF, IPYNB, TXT, JSON, LaTeX, RST.

The output cache also trims each cached run to **100 KB** and keeps a parsed in-memory cache, so a huge output can never stall the explorer — the run list keeps loading and collapse/expand keeps responding no matter how large the raw output was.
- "Export EVERYTHING" bundles every bottom-panel tab — configurable in Settings → Export.
