# Running Code & Output

```{admonition} TL;DR
:class: tip
What pressing Run (Ctrl+Enter) actually starts: the script executes through the selected interpreter with stdout/stderr streaming live, figures, DataFrame tables, variables, coverage and pytest results captured while the run is still going, and input() prompts answered live through the Output panel's stdin box. Beyond the foreground run it covers background runs, Run-All-In-Folder batches and cron-like scheduled runs, plus the 29+ other languages on their own detected runtimes. The rest of the page is the Output panel itself (tabs, folding, themes, sanitized rendering), the step-through Tutor with its live memory-model diagram, line and memory profiling, time-travel replay, run history with cached outputs and pinned baselines, and the export family.
```

## The run pipeline

Pressing **Run** (`Ctrl+Enter`) executes the open file:

- **Python** runs through the selected/located interpreter with a captured environment: stdout/stderr stream live,
  figures stabilize into the Figures tab, DataFrames into Tables, variables into Variables, coverage into Coverage,
  pytest results into Tests — all while the run is still going.
- **Interactive stdin**: when the script calls `input()`, the Output panel's stdin box answers live (Settings → Cache →
  interactive stdin). A "waiting for input" hint appears.
- **29+ other languages** run through their own detected runtimes with the same streaming, history and exports.

Runs can be demoted to the **Background Runs** tab (a newer Run takes over the Output panel); a clickable status-bar
chip tracks "Run All In Folder" batches; the scheduler fires runs on cron-like patterns with weekday/window/cap options.

A run is one SSE stream: POST `/api/run` spawns the selected interpreter with the capture prelude and streams one JSON
message per event until the child exits (`src/app/api/run/route.ts`) — and the non-Python runtimes stream the same shape
minus the prelude extras:

```mermaid
sequenceDiagram
    participant U as Output panel
    participant A as POST /api/run
    participant P as child process
    U->>A: Run click
    A->>P: spawn interpreter plus capture prelude
    A-->>U: start (runId, interpreter)
    loop until exit
        P-->>A: stdout and stderr chunks
        A-->>U: stdout / stderr events
        A->>A: poll run dir every 750 ms
        A-->>U: figure / dataframe events
    end
    opt input() prompt
        U->>A: POST /api/run-input
        A->>P: line on stdin
    end
    P-->>A: exit code
    A-->>U: end (exitCode, durationMs, figures)
    opt Stop button
        U->>A: POST /api/stop
        A->>P: SIGTERM then SIGKILL
        A-->>U: end (killed)
    end
    opt timeout
        A->>P: hard kill at runTimeoutSeconds
        A-->>U: end (timedOut)
    end
```

Every SSE message is one `data:` line whose JSON `type` field names the event — the exact names from
`src/app/api/run/route.ts`:

| `type`      | Payload                                                                                                                                                             | Meaning                                                                 |
|-------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------|
| `start`     | `runId`, `interpreter`                                                                                                                                              | first event; the runId registers the child so `/api/stop` can cancel it |
| `stdout`    | `text`                                                                                                                                                              | one stdout chunk                                                        |
| `stderr`    | `text`                                                                                                                                                              | one stderr chunk                                                        |
| `figure`    | `url`, `name`                                                                                                                                                       | a captured figure file, served under `/api/figure/<runId>/`             |
| `dataframe` | `name`, `url`, `dfName`, `shape`, `dtype`                                                                                                                           | a DataFrame HTML capture streamed mid-run                               |
| `end`       | `ok`, `exitCode`, `durationMs`, `truncated`, `killed`, `timedOut`, `figures`, `variables`, `coverage`, `dataframes`, `tests`, `stdoutBytes`, `stderrBytes`, `runId` | the final event (`interpreter` rides along)                             |
| `error`     | `message`                                                                                                                                                           | spawn-level failure — interpreter missing, launch error                 |

The generic non-Python stream emits the same `start` / `stdout` / `stderr` / `error` / `end` events — `figure` and
`dataframe` are the Python prelude's extras.

The `runId` lands in a global registry (`src/lib/run-registry.ts`): POST `/api/stop` sends SIGTERM (SIGKILL 1.5 s later
if the child survives it) and flags the run so the final event reports `killed: true`, and GET `/api/run/queue` lists
every live run — label, kind, pid, interactive flag — for the Run Queue panel. Answering a prompt through POST
`/api/run-input` (`{runId, text}` writes a line, `{runId, eof: true}` closes stdin) also re-arms the hard-kill timer, so
an interactive session never times out mid-conversation.

Figures, DataFrame HTML and the variables/coverage/test metadata land in a per-run folder under `RUN_TMP_ROOT`
(`<tmpdir>/statcomp-runs/<runId>` in `src/lib/scripts.ts`): the prelude writes each file the moment the script saves it,
a 750 ms artifact poll (`ARTIFACT_POLL_MS`) streams it into the Figures and Tables tabs while the run is still going,
and `/api/figure/<runId>/<name>` serves each file. The caps are enforced per stream — past `maxOutputBytes` the stream
stops and the `end` event carries `truncated`.

Before the interpreter's first run, GET `/api/env-drift` compares the project's `requirements.txt` against that
interpreter's pip freeze (name-normalized, extras ignored) and reports missing, version-mismatched and unlisted
packages; the freeze is cached five minutes per interpreter (`src/app/api/env-drift/route.ts`).

## The Output panel

- **Tabs**: Text, Figures, Tables, Variables, Coverage, Tests — plus a wrap toggle, search/filter box, clear,
  pin-baseline and the export family.
- **Themes**: the output renders in a selectable theme (paper, terminal, dark, solarized…; Settings → Editor → Output
  theme).
- **Folding**: runs of 3+ identical lines collapse into one clickable row; expanded folds stay expanded across output
  updates (the fold key is the run's start line, so streaming updates never re-collapse what you opened).
- **Auto width**: the body scrolls vertically only — long lines wrap (word wrap on by default) and wide grids scroll
  inside their own containers, never a horizontal axis on the whole panel.
- **Escaping hardening**: output text is fully escaped and sanitized before rendering — only printable text plus SGR
  color codes ever reach the DOM, so control-sequence payloads (ANSI control sequences stripped up front, e.g.
  hyperlinks inside Python 3.13 colorized tracebacks) can never corrupt the panel.

## Step-through tutor

The **Tutor** tab records a trace of the run and steps through it: a scrubber, narration, the live memory-model diagram
(call stack left, heap right) — the diagram auto-fits the panel width — plus HTML/PNG/PDF export of any step.

## Profiling & replay

- **Profile tab**: line timing and tracemalloc tables with share bars, resizable Excel-grade columns, comparison against
  the previous run and heat overlays in the editor.
- **Replay / time-travel**: recorded traces scrub through variable states; the debugger adds breakpoints, stack watch
  and a watch grid.

## Run management

Run history (per file, searchable), cached output reload (honor the TTL), pinned baselines with diff view, output
delivery dialog, and exports:

- Markdown, HTML (styled), PDF, IPYNB, TXT, JSON, LaTeX, RST.

The output cache also trims each cached run to **100 KB** and keeps a parsed in-memory cache, so a huge output can never
stall the explorer — the run list keeps loading and collapse/expand keeps responding no matter how large the raw output
was.

- "Export EVERYTHING" bundles every bottom-panel tab — configurable in Settings → Export.

## Run settings reference

The run pipeline reads these keys — defaults from `DEFAULT_SETTINGS` in `src/lib/settings.ts`, clamps from
`src/app/api/run/route.ts`:

| Setting key                   | Default     | Effect                                                                                                 |
|-------------------------------|-------------|--------------------------------------------------------------------------------------------------------|
| `runTimeoutSeconds`           | `60`        | hard kill timer per run; client overrides clamp at 600,000 ms (`TIMEOUT_LIMIT_MS`)                     |
| `interactiveStdin`            | `true`      | spawn with stdin open so `/api/run-input` can answer `input()` live; off closes stdin at spawn         |
| `maxOutputBytes`              | `2,000,000` | per-stream output cap; client overrides clamp at 16,000,000 (`MAX_OUTPUT_BYTES_LIMIT`)                 |
| `runDurationWarningThreshold` | `30`        | estimated seconds above which the "may take a while" dialog asks first (`src/lib/estimate-runtime.ts`) |
| `captureDataframes`           | `true`      | capture DataFrame tables by default (the per-run picker can override)                                  |
| `traceCoverage`               | `false`     | trace coverage by default                                                                              |
| `inspectVariables`            | `true`      | inspect variables by default                                                                           |
| `showPerRunFlags`             | `true`      | show the per-run Capture picker                                                                        |
| `confirmRunAll`               | `true`      | confirm before Run All in a folder                                                                     |
| `autoLoadCachedOutput`        | `true`      | auto-load the last run result when a script is selected                                                |
| `cacheTtlSeconds`             | `604800`    | cached-output TTL in seconds (7 days; `0` never expires)                                               |
