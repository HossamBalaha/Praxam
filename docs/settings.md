# Settings Reference

```{admonition} TL;DR
This page catalogs EVERY setting in the Praxam Settings dialog — all 17 tabs and all 300 entries in the dialog's search index — with each control's shape, options and default. Use it to find where a knob lives (search this page, or the dialog's own search box, which jumps straight to the row), what the default was before you changed it, and which settings also exist as per-project overrides in `.praxam/settings.json`.
```

Open the dialog with **⌘,** (Ctrl/Cmd+Comma), the gear button on the menu bar's right edge, or Tools → Appearance & Access ▸ Open Full Settings…. The tabs render as a vertical rail (Editor, History, Formatting, Python, Collaboration, Focus, AI, Nav, Accessibility, Capture, Media, Export, Backup, Cache, Advanced, Project, Shortcuts); the search box at the top matches on setting names AND descriptions, jumps to the right tab and flashes the row with an emerald highlight. The footer carries **Reset To Defaults**, **Cancel** and **Save** — Save also mirrors a copy (secrets stripped) into the active project's `.praxam/settings.json` when one exists.

Three settings families live OUTSIDE this dialog and persist immediately: **Collaboration** (its own store, `praxam.collab.settings`), **Focus** (the timer + ambient engine, `praxam.focus-settings` / `praxam.ambient`), and **custom keyboard shortcuts** (`praxam-custom-shortcuts`). They are included here so the catalog is complete.

```{figure} /_static/settings-rows.png
:alt: A horizontal bar chart of the indexed settings rows per tab.
:width: 100%

The indexed settings rows per tab, counted from the dialog's own `SETTINGS_INDEX` (the same numbers the search box walks).
```

The dialog's search is flat across every tab — one query, one ranked list, one jump:

```mermaid
flowchart LR
    A["Type in the search box"] --> B{"Match in the<br/>flat index?"}
    B -- no --> C["“No settings match” —<br/>the list stays empty"]
    B -- yes --> D["Ranked matches<br/>(name + description)"]
    D --> E["Click / Enter a match"]
    E --> F["Switch to the row's tab"]
    F --> G["Scroll the row into view"]
    G --> H["Emerald ring highlight<br/>fades after a beat"]
    H --> I["Edit → Save<br/>(draft-until-save)"]
```

```{note}
Every row in the dialog is also listed in its search index — 300 entries — so the dialog's own search finds anything below. A handful of index entries point at a shared row (e.g. the three screenshot-kind rows share one key); those are marked below.
```

## Editor (62 rows)

The largest tab: interface, code viewer, typography, naming style, editor assistance, prose features, data tables and testing.

### Interface

| Setting         | Control | Options / values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Default      |
|-----------------|---------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------|
| Interface theme | Select  | 50 themes — 23 light (Praxam Light, Studio Light, GitHub Light, One Light, Quiet Light, Nord Light, Material Lighter, Ayu Light, Everforest Light, Catppuccin Latte, Solarized Light, Gruvbox Light, Paper Sepia, High Contrast Light, Alabaster, Tomorrow, Horizon, Rosé Pine Dawn, Winter Is Coming (Light), Blueprint, Deuteranopia Safe, Protanopia Safe, Tritanopia Safe) and 27 dark (Praxam Dark, One Dark, Studio Dark+, Monokai, Dracula, Nord, Gruvbox Dark, Solarized Dark, Tokyo Night, Rosé Pine, GitHub Dark, Catppuccin Mocha, Catppuccin Frappé, Ayu Dark, Everforest Dark, Kanagawa Wave, Moonlight, Shades of Purple, Vesper, Synthwave '84, High Contrast Dark, Night Owl, Material Ocean, Arc Dark, Rosé Pine Moon, Panda Syntax, Terminal Green) | Praxam Light |
| Modal resizing  | Select  | Free — independent edges · Ratio — proportional                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Free         |
| Custom CSS      | Textarea | your own CSS rules, injected as one style element after the theme; `@import` is followed server-side inside a sandbox (max 3 levels, 32 KB per sheet, 32 files) and `javascript:` URLs are refused; everything else is inert CSS; Applied live and persisted under its own key; Reset clears it | (empty)      |
| Semantic palette | 7 color pickers | the per-class colors of the semantic-highlighting fallback (function · method · class · type · macro · variable · namespace) for files without a language server; every class follows the active theme's accent by default — pick a color to override, ✕ to follow the theme again, "Follow the theme for all" clears every override | Follow the theme |

The interface theme applies live as you pick (restored if you cancel); the same picker lives on the menu bar's right edge. Modal resizing controls how resizable dialogs (Chart Preview, Transform Pipeline, the workbenches) resize.

### Code viewer

| Setting                                     | Control     | Options / values                                                                                                                                                                                                                                                                                                                  | Default      |
|---------------------------------------------|-------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------|
| Show the per-run Capture picker             | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | on           |
| Default sort mode                           | Select      | Alphabetical · Modification time                                                                                                                                                                                                                                                                                                  | Alphabetical |
| Code syntax theme                           | Select      | Follow global theme, One Dark, One Light, Dracula, Studio Dark+, Nord, Night Owl, Material Oceanic, Material Dark, Material Light, Gruvbox Dark, Gruvbox Light, Tomorrow, Twilight, Atom Dark, GitHub Colors, Solarized Light, Duotone Dark, Duotone Light, Duotone Sea, Duotone Space, Duotone Forest, Duotone Earth, A11y Dark | One Light    |
| Show line numbers                           | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | on           |
| Vim mode                                    | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | off          |
| Default output theme                        | Select      | Midnight, Daylight, Dracula, Solarized Dark, Solarized Light, Monokai, Matrix, GitHub Dark                                                                                                                                                                                                                                        | Daylight     |
| Collapse long files by default              | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | off          |
| Word wrap                                   | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | off          |
| Formatting: parenthesize if/elif conditions | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | on           |
| Formatting: final newline                   | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | on           |
| Indentation                                 | Two selects | Spaces / Tab; width 2 / 4 / 8                                                                                                                                                                                                                                                                                                     | Spaces, 2    |
| Auto-format on save (black)                 | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | off          |
| Organize imports on save (ruff)             | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | off          |
| Trim trailing whitespace on save            | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | off          |
| Final newline on save                       | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | off          |
| Rainbow brackets + pair guides              | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | off          |
| Show the Recent files section               | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | on           |
| Show #tags in the explorer                  | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | on           |
| Show hidden files                           | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | off          |
| Recent files count                          | Select      | 3 / 5 / 8 / 10 / 15 / 20                                                                                                                                                                                                                                                                                                          | 5            |
| Bottom panel tabs position                  | Select      | Left (vertical rail) · Top (classic row)                                                                                                                                                                                                                                                                                          | Left         |
| Bottom panel tab labels                     | Select      | Icon + name · Icons only                                                                                                                                                                                                                                                                                                          | Icon + name  |
| New-favorite highlight (seconds)            | Number      | 0–300                                                                                                                                                                                                                                                                                                                             | 10           |
| Warn when Python is missing                 | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | on           |
| Enable per-script notes                     | Switch      | on / off                                                                                                                                                                                                                                                                                                                          | on           |

Vim mode enables modal editing in the Python editor — normal / insert / visual modes, counts, operators, registers, marks, dot-repeat, `q` macros and `:commands` (`:w`, `:%s/a/b/`); the mode indicator sits in the status bar, relative line numbers follow `:set rnu`.

### Typography

| Setting                  | Control         | Options / values    | Default |
|--------------------------|-----------------|---------------------|---------|
| Code font size (px)      | Number          | 10–20               | 13      |
| Line height              | Slider + number | 1.2–2.0 (step 0.05) | 1.6     |
| Letter spacing (px)      | Slider + number | −0.5–2.0 (step 0.1) | 0       |
| Font ligatures (≠ ≤ ≥ →) | Switch          | on / off            | off     |

### Naming style

Generated code (inserted blocks, examples, templates) follows these conventions — snake_case (`process_data`), camelCase (`processData`), PascalCase (`ProcessData`), kebab-case (`process-data`), UPPER_SNAKE (`PROCESS_DATA`):

| Setting                 | Default    |
|-------------------------|------------|
| Variables               | camelCase  |
| Functions               | PascalCase |
| Classes                 | PascalCase |
| Dict keys / JSON fields | camelCase  |
| File names              | PascalCase |

### Editor assistance & files

| Setting                                     | Control                                | Default |
|---------------------------------------------|----------------------------------------|---------|
| Show symbol outline (functions/classes)     | Switch                                 | on      |
| Inline diagnostics (ruff/mypy squiggles)    | Switch                                 | on      |
| Show git diff gutter markers                | Switch                                 | on      |
| Show the git blame gutter                   | Switch                                 | off     |
| Auto-save delay (ms)                        | Presets (Off / 1s / 5s / 30s) + number | 0 (off) |
| Show search/filter in output panel          | Switch                                 | on      |
| Auto-fold runs of identical output lines    | Switch                                 | on      |
| Output word wrap                            | Switch                                 | on      |
| Output render limit (lines)                 | Number                                 | 10,000  |
| Enable drag-drop file upload (.py / .ipynb) | Switch                                 | on      |

### Editor & prose

| Setting                                           | Control  | Default                                                                               |
|---------------------------------------------------|----------|---------------------------------------------------------------------------------------|
| Sticky scroll (headers pin while scrolling)       | Switch   | on                                                                                    |
| Symbol hover tooltips                             | Switch   | off                                                                                   |
| Indent guides                                     | Switch   | on                                                                                    |
| Typewriter scrolling                              | Switch   | off                                                                                   |
| Markdown studio for editing                       | Built-in | always on                                                                             |
| Code Lens (▶ Run · Usages · Rename · Tests chips) | Switch   | on                                                                                    |
| Ruler (master switch)                             | Switch   | on                                                                                    |
| Column ruler                                      | Number   | 80 (0 = off)                                                                          |
| Ruler line width (px)                             | Number   | 1 (1–6)                                                                               |
| Tab expands snippets                              | Switch   | on                                                                                    |
| Spell check markdown & text files                 | Switch   | on                                                                                    |
| Show fixing suggestions                           | Switch   | on                                                                                    |
| Suggestions shown                                 | Number   | 3 (1–8)                                                                               |
| Dictionary                                        | Select   | Auto-detect · English · Español · Français · Deutsch · Italiano · Português · Русский |

The spell checker auto-detects the file's language from its prose; misspelled words get a wavy red underline and a click offers near-matches and the project dictionary.

### Data file tables

| Setting                                                                   | Default |
|---------------------------------------------------------------------------|---------|
| Zebra rows                                                                | on      |
| Colored header                                                            | on      |
| Colored numbers (negatives red, positives green, booleans blue, NaN gray) | on      |
| Column statistics band (type / min / max / mean / unique / missing)       | on      |

### Testing

| Setting                                                       | Default |
|---------------------------------------------------------------|---------|
| Watch tests on save (re-run affected tests, debounced 800 ms) | off     |

## History (11 rows)

Undo history and the clipboard, in one place.

| Setting                          | Control | Options / values                          | Default     |
|----------------------------------|---------|-------------------------------------------|-------------|
| Praxam-managed undo              | Switch  | managed (on) / native browser (off)       | managed     |
| Grouping timeout (ms)            | Number  | 100–5,000                                 | 1,500       |
| Max history size (states)        | Number  | 10–5,000                                  | 300         |
| Undo History timeline            | Button  | opens the Edit ▸ Undo History… modal      | —           |
| Clipboard history                | Switch  | on / off                                  | on          |
| Clipboard history size (entries) | Number  | 1–500                                     | 50          |
| Minimum entry size (characters)  | Number  | 1–100                                     | 1           |
| Duplicate copies                 | Select  | Move to top (Win+V style) · Keep position | Move to top |
| Row preview length (characters)  | Number  | 40–400                                    | 160         |
| Record tool-button copies        | Switch  | on / off                                  | on          |
| Clear clipboard history          | Buttons | Clear now · Open panel…                   | —           |

The timeline modal lists every recorded state (typing bursts, structural edits, programmatic rewrites — AI edits, completions, formats, spell replaces) and jumps backward or forward to any of them. The clipboard history panel is the Win+V-style floating panel (**Ctrl/Cmd+Shift+V**), stored in local storage, text only.

## Formatting (35 rows + 37 language blocks)

The offline formatters for every language, plus the per-language runtime status list.

### All languages

| Setting                                       | Control          | Options / values                      | Default |
|-----------------------------------------------|------------------|---------------------------------------|---------|
| Formatter indent width                        | Select           | 2 / 4 / 8                             | 2       |
| Switch-to-editor delay before applying format | Presets + number | 0 / 10 / 50 / 250 ms; up to 2,000     | 10      |
| Final newline when formatting                 | Switch           | on / off                              | on      |
| Trim trailing whitespace on format            | Switch           | on / off                              | on      |
| Collapse blank-line runs on format            | Switch + select  | Max 1 / 2 / 3 blank lines             | on, 1   |
| Blank lines at file start on format           | Switch           | on / off                              | on      |
| Indent style on format                        | Select           | Keep · Spaces · Tabs                  | Keep    |
| Tab width for the indent conversion           | Select           | 2 / 4 / 8                             | 4       |
| Wrap prose lines on format                    | Switch + select  | 60 / 72 / 80 / 100 / 120 columns      | off, 80 |
| Line endings on format                        | Select           | Keep as saved · LF (\n) · CRLF (\r\n) | Keep    |
| Hygiene skips fenced code blocks              | Switch           | on / off                              | on      |
| Expand minified data files                    | Switch           | on / off                              | on      |
| Auto-format on save (all languages)           | Switch           | on / off                              | off     |

### Python format rules

| Setting                                    | Control                                                  | Default        |
|--------------------------------------------|----------------------------------------------------------|----------------|
| Python quote style on format               | Select — Keep as typed · ' → " (double) · " → ' (single) | ' → " (double) |
| Python: space after commas                 | Switch                                                   | on             |
| Python: True / False / None casing         | Switch                                                   | on             |
| Python: spaces before inline comments      | Select — 1 / 2 / 3 / 4                                   | 2              |
| Python: blank lines after the import block | Select — 0 / 1 / 2 / 3 / 4                               | 2              |

The inline-comment spacing also applies to **Auto-Indent** (`reindentPython` + the spacing pass): `df = len(observed) - 1# Calculate the DOF.` becomes `df = len(observed) - 1  # Calculate the DOF.` with the default two spaces.

Docstrings (triple-quoted) and comments are never touched; strings never re-escape.

### Language runtimes — installed & detected

A live status list (green/gray dot, version, per-language intro, install hints) plus a **Check again** button that re-probes every runtime. See {doc}`File Types & Languages <reference/file-types-and-languages>` for the full runtime table.

### The 37 per-language blocks

Every block (Markdown, HTML, TOML, JSON, YAML, CSS, SQL, JavaScript, TypeScript, MATLAB, Java, C, C++, R, Shell, Ruby, PHP, Go, Lua, Perl, Rust, Julia, Kotlin, Swift, PowerShell, Batch, Zig, Dart, Groovy, Scala, Elixir, Haskell, Erlang, Clojure, OCaml, F#, GraphQL) shows its runtime status and carries an **Indent width** select (Default / 2 / 4 / 8) and a **Format on save** select (Default / On / Off). Blocks with extra settings:

| Language                | Extra settings                                                                                                                                                                          |
|-------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Markdown                | Align Markdown tables (on) · Blank line before headings (on) · Bullet marker — / * (dash) · Preview reading width — Narrow (42rem) / Medium (48rem) / Wide (56rem) / Full pane (Medium) |
| HTML                    | Lowercase tag names on format (on) · Attribute quotes — Keep / ' → " (Keep) · Wrap long attribute lists (off; at 80 / 100 / 120 columns → 100)                                          |
| TOML                    | Align TOML key column (on)                                                                                                                                                              |
| JSON                    | Sort object keys on format (off)                                                                                                                                                        |
| CSS                     | One declaration per line (on)                                                                                                                                                           |
| SQL                     | Keyword case — Keep As Typed / UPPERCASE / lowercase (Keep)                                                                                                                             |
| JavaScript / TypeScript | Operator spacing (on) · Bracket spacing — `{ a: 1 }` vs `{a: 1}` (on) · Quote style — Keep / ' → " / " → ' (double)                                                                     |
| MATLAB                  | Operator spacing (on)                                                                                                                                                                   |
| YAML                    | Indent-only (tabs are never emitted for YAML)                                                                                                                                           |
| All others              | Indent + format-on-save only                                                                                                                                                            |

## Python (22 rows)

The interpreter, run behavior, type checking, profiling, docstrings and testing.

| Setting                                  | Control                       | Options / values                                                                                                                          | Default          |
|------------------------------------------|-------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------|------------------|
| Python interpreter                       | Select + Locate… / Clear      | Auto-detect (best available) + discovered environments (scientific-stack ✓/✗ marks, versions); Locate… probes a custom path server-side | Auto-detect      |
| Create virtualenv for current folder     | Button                        | creates `.venv/<folder>/` and switches to it                                                                                              | —                |
| Run timeout (seconds)                    | Number                        | 5–600                                                                                                                                     | 60               |
| Interactive stdin                        | Switch                        | on / off                                                                                                                                  | on               |
| Max output bytes per run                 | Number                        | ≥ 10,000                                                                                                                                  | 2,000,000        |
| Confirm before Run All                   | Switch                        | on / off                                                                                                                                  | on               |
| Run-duration warning threshold (seconds) | Number                        | ≥ 0 (0 = never)                                                                                                                           | 30               |
| Browser notification when a run finishes | Select + permission button    | Off · Only when tab is hidden · Always                                                                                                    | Only when hidden |
| Notify on failed / stopped runs too      | Switch                        | on / off                                                                                                                                  | on               |
| Play a chime when a run finishes         | Switch + volume slider + Test | volume 0–100                                                                                                                              | on, 60           |
| Auto-run on file change                  | Switch                        | on / off                                                                                                                                  | off              |
| Type checking power mode                 | Switch                        | on / off                                                                                                                                  | on               |
| Strictness profile                       | Select                        | loose · standard · strict                                                                                                                 | standard         |
| Mypy daemon (dmypy)                      | Switch                        | on / off                                                                                                                                  | on               |
| Profiler mode                            | Select                        | line timing · memory · both                                                                                                               | both             |
| Docstring style                          | Select                        | Google · NumPy · Sphinx                                                                                                                   | Google           |
| Branch coverage                          | Switch                        | on / off                                                                                                                                  | off              |
| Coverage fail-under threshold            | Number                        | 0–100 (0 = off)                                                                                                                           | 0                |
| Property-based tests (Hypothesis)        | Switch                        | on / off                                                                                                                                  | on               |
| Tutor view suggestions                   | Switch                        | on / off                                                                                                                                  | on               |
| Pre-run hook                             | Switch                        | on / off — a shell command runs in the file's project root BEFORE the interpreter starts; a non-zero exit aborts the run and the console shows the hook's labeled output block | off              |
| Pre-run hook command                     | Text                          | the shell command the hook executes (lint, seed fixtures, warm caches…)                                                                | (empty)         |
| Failing pre-run hook                     | Select                         | Abort the run (default) · Warn but continue — the labeled failure block still streams, and "Warn but continue" runs the main file anyway, for advisory hooks | Abort the run |
| Defer type-check diagnostics until save (pyright) | Switch             | on / off — the ACTIVE file's diagnostics update on save instead of while typing (for slower machines); other files stay live | off          |

Interactive stdin keeps runs' stdin open so `input()` prompts answer from the "stdin ▸" row under the Output panel; Off closes stdin at spawn. Type checking power mode adds type inlay hints, quick-fixes in Problems and the strictness profiles; the mypy daemon makes re-checks milliseconds instead of a cold run.

## Collaboration (17 rows)

Owns its own store and persists immediately (no Save button). See {doc}`Collaboration <guide/collaboration>` for the full mechanics.

| Setting                                       | Control                                     | Options / values                                                                        | Default                        |
|-----------------------------------------------|---------------------------------------------|-----------------------------------------------------------------------------------------|--------------------------------|
| Display name                                  | Text input                                  | —                                                                                       | (generated Guest-NNNN)         |
| Cursor color                                  | Select                                      | 10 palette colors                                                                       | identity fallback             |
| Guest permission                              | Select                                      | read-only · edit                                                                        | edit                           |
| Default interaction mode                      | Select                                      | Mirror — one shared view · Individual — own views                                       | Mirror                         |
| Show guest input cursors (watch their hands)  | Switch                                      | on / off                                                                                | on                             |
| Capture engine                                | Select                                      | DOM frames — on change · Screen video — live capture                                    | DOM frames                     |
| DOM mirror scope                              | Select                                      | Workspace content — themeless · Whole app — remote desktop                              | Workspace content             |
| Confirm destructive guest actions             | Switch                                      | on / off — a guest click on a delete/remove/clear-styled control asks the host first    | on                             |
| TURN relay server URL                          | Text                                        | a TURN server (turn:/turns: with a host) appended to the P2P transport's ICE list after STUN — the fallback that establishes direct connections behind strict symmetric NATs; stored locally, rides the handshake | (empty)                         |
| TURN username                                   | Text                                        | the TURN server's username (empty for open relays); stored locally only                  | (empty)                         |
| TURN credential                                 | Password                                    | the TURN server's credential; stored locally, sent nowhere but the TURN server          | (empty)                         |
| Default stream targets — resolution           | Select                                      | Auto (viewport) · 640 / 960 / 1280 / 1600 / 1920 px wide                                 | Auto (viewport)                |
| Default stream targets — frame rate           | Select                                      | Auto (engine) · 2 / 5 / 10 / 15 / 20 / 30 fps                                           | Auto (engine)                 |
| Default quality tier                          | Buttons                                     | Auto · Sharp · Balanced · Fast                                                         | Auto                           |
| Enable live sessions                          | Switch                                      | on / off                                                                                | on                             |
| Allow access from                             | Select                                      | This machine / LAN only · External networks too                                         | Local only                     |
| External host URL (external access only)      | Text + Test button + "Use device public IP" | placeholder `https://praxam.example.com · http://203.0.113.7:3333`                      | (empty)                        |
| Room password                                 | Select                                      | Room code is the password · Custom password                                            | Room code                      |
| Custom password (custom mode only)            | Text                                        | —                                                                                       | (empty)                        |
| Max participants per session                  | Select                                      | 2–16                                                                                    | 8                              |
| Rotate password every (minutes)               | Presets                                     | Off (0) / 15m / 30m / 1h / 6h                                                           | Off                            |

The tab also carries the under-development notice and the honest closer: rooms are password-gated, every relayed payload is AES-GCM encrypted, the relay only ever forwards ciphertext, and external sharing needs a tunnel or reverse proxy whose public address goes in the external host field.

## Focus (14 rows + the 121 ambient tracks)

Writes straight to the focus/ambient stores. See {doc}`Focus & Ambient <guide/focus-ambient>` for the exhaustive sound catalog.

| Setting                                  | Control    | Options / values                                   | Default       |
|------------------------------------------|------------|----------------------------------------------------|---------------|
| Preset                                   | Select     | Pomodoro 25/5 · 52/17 rule · Deep work 90 · Custom | Pomodoro 25/5 |
| Focus block (minutes)                    | Number     | 1–240                                              | 25            |
| Short break (minutes)                    | Number     | 1–60                                               | 5             |
| Daily focus goal (minutes)               | Number     | 0–720 (0 = off)                                    | 90            |
| Auto-chain next phase                    | Switch     | on / off                                           | on            |
| Chime when a phase ends                  | Switch     | on / off                                           | on            |
| Toast when a phase ends                  | Switch     | on / off                                           | on            |
| Countdown in the browser tab title       | Switch     | on / off                                           | on            |
| Progress presentation                    | Select     | Progress ring · Progress bar                       | ring          |
| Compact widget                           | Switch     | on / off                                           | off           |
| Zen mode                                 | Switch     | on / off                                           | off           |
| Start ambient sounds with focus sessions | Switch     | on / off                                           | off           |
| Ambient sounds (master switch)           | Switch     | on / off                                           | off           |
| Master volume                            | Slider + % | 0–100                                              | 70            |

The 121 per-track switches and sliders (all defaulting to 0/off, 45 when toggled on) render below, grouped by the eight ambient categories — Rain & Water, Fire & Air, Nature, Places, Urban & Machines, Noise & Tones, Space & Sci-Fi, Rhythmic & Tonal — with an **Open ambient mixer…** button.

## AI (6 rows + provider editors)

| Setting                               | Control                                                                                                            | Options / values                                                                       | Default                               |
|---------------------------------------|--------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------|---------------------------------------|
| Use for chat & completions            | Select                                                                                                             | the enabled providers                                                                  | (none configured)                     |
| Provider cards                        | Per card: enabled switch, name, OpenAI-compatible badge, Test button, base URL, model, API key + "Store on server" | quick-add presets: Ollama, LM Studio, vLLM, llama.cpp, Z.AI API, OpenRouter, Custom    | —                                     |
| AI code completion (suggestion popup) | Switch                                                                                                             | on / off                                                                               | off                                   |
| Verify the model before chatting      | Switch                                                                                                             | on / off                                                                               | on                                    |
| Enter sends the message               | Switch                                                                                                             | on / off                                                                               | on                                    |
| AI Chat system prompt                 | Textarea + Reset                                                                                                   | placeholder "You are a helpful coding assistant for Praxam, a Python IDE…"             | (built-in default)                    |
| AI Chat context chars                 | Number                                                                                                             | 500–20,000                                                                             | 6,000                                 |
| AI Chat max messages                  | Number                                                                                                             | 5–100                                                                                  | 50                                    |
| AI completion debounce (ms)           | Number                                                                                                             | 0–5,000                                                                                | 1,000                                 |
| External AI endpoints                 | Dynamic list + Add                                                                                                 | enabled switch, name, URL per row                                                      | Gemini, Claude, ChatGPT (all enabled) |
| AI question template                  | Textarea                                                                                                           | variables `{script_name}` `{source_code}` `{output}` `{error_or_success}` `{question}` | the template shown in the dialog      |

"Store on server" moves an API key to `~/.praxam/ai-keys.json` (mode 0600) so it never rides in browser storage; keys are never echoed raw. The verification probe pings the active provider with a trivial message when chat opens — an unreachable model disables the composer and shows the setup helper.

## Nav (10 rows + 32 quick-action switches)

| Setting                                    | Control                                                                  | Default               |
|--------------------------------------------|--------------------------------------------------------------------------|-----------------------|
| Full-text search by default in palette     | Switch                                                                   | off                   |
| Menu tooltips                              | Switch                                                                   | on                    |
| Reopen the last project on launch          | Switch                                                                   | on                    |
| Show git status badges (requires git repo) | Switch                                                                   | on                    |
| Run an AI review before committing         | Switch                                                                   | off                   |
| Runtime provisioning (guided installs)     | Switch — on = "prompt"                                                   | prompt                |
| Show file size in dropdown                 | Switch                                                                   | on                    |
| Show last-run status dot in dropdown       | Switch                                                                   | off                   |
| Restore the last session on reload         | Select — Restore automatically · Ask on the welcome card · Never restore | Restore automatically |
| Word count in the footer                   | Switch                                                                   | on                    |

**Top-right quick actions** — 13 default-on (Run, Jump to anything, Screenshots, Developer Toolbox, Layout presets, Terminal toggle, Search, AI chat, Run history, Refresh, Settings, Theme picker, Active-project chip) and 19 opt-in extras (Command palette, Distraction-free, Run queue, Scheduled runs, Go to file, Bookmarks, Dependency Manager, Jump list, Go to symbol in project, Snippets palette, Snippet Manager, Local file history, Commit history, Git changes, Chart preview, SQLite workbench, Fullscreen, Shortcut trainer, Keyboard shortcuts).

## Accessibility (11 rows)

| Setting                                                         | Default |
|-----------------------------------------------------------------|---------|
| Interface language (English / العربية — flips the shell to RTL) | English |
| High contrast mode                                              | off     |
| Large text mode                                                 | off     |
| Dyslexia-friendly mode                                          | off     |
| Color-blind friendly palette                                    | off · Red-green safe (deuteranopia/protanopia) · Blue-yellow safe (tritanopia) |
| Reduce motion                                                   | off     |
| Screen reader mode                                              | off     |
| Enhanced focus indicators                                       | off     |
| Sticky cursor indicator                                         | off     |
| Always show shortcut hints                                      | off     |
| Wrap Tab navigation                                             | off     |

The same switches are mirrored in Help ▸ Accessibility and Tools ▸ Appearance & Access.

## Capture (10 rows)

| Setting                               | Control               | Options / values                                                                                                                                                                                                           | Default |
|---------------------------------------|-----------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------|
| Inspect variables at exit             | Switch                | on / off                                                                                                                                                                                                                   | on      |
| Capture DataFrames (pandas HTML repr) | Switch                | on / off                                                                                                                                                                                                                   | on      |
| Trace code coverage (slower)          | Switch                | on / off                                                                                                                                                                                                                   | off     |
| Screenshot of the IDE window          | Button (Make default) | window kind                                                                                                                                                                                                                | default |
| Screenshot of the whole file          | Button                | code kind                                                                                                                                                                                                                  | —       |
| Screenshot of a dragged region        | Button                | selection kind                                                                                                                                                                                                             | —       |
| Screenshot theme                      | Select                | Auto + 15 palettes (One Dark, One Light, Nord, Monokai, Dracula, Gruvbox Dark, Gruvbox Light, Solarized Dark, Solarized Light, GitHub Dark, GitHub Light, Tokyo Night, Rosé Pine, High Contrast Dark, High Contrast Light) | Auto    |
| Screenshot image quality              | Slider                | 50–100%                                                                                                                                                                                                                    | 92      |
| Screenshot storage DPI                | Select                | 72, 96, 120, 144, 192, 220, 300, 400, 600                                                                                                                                                                                  | 300     |
| Screenshot file extension             | Select                | .png — lossless · .jpg — smaller · .webp — smallest                                                                                                                                                                        | .png    |

All three screenshot-kind rows write the one `defaultCaptureMode` key (the index carries a single entry covering them). Captures stay inside the app — no OS window picker.

## Media (8 rows)

| Setting           | Control                                             | Default |
|-------------------|-----------------------------------------------------|---------|
| Seconds per image | Select — 1s, 2s, 3s, 4s, 5s, 8s, 10s, 15s, 30s, 60s | 3s      |
| Transition        | Select — None / Fade / Slide                        | Fade    |
| Loop              | Switch                                              | on      |
| Auto-start        | Switch                                              | off     |
| Playback rate     | Select — 0.25×, 0.5×, 1×, 1.5×, 2×, 3×, 4×          | 1×      |
| Autoplay          | Switch                                              | off     |
| Default volume    | Slider 0–100%                                       | 100     |
| Loop by default   | Switch                                              | off     |

## Export (1 row + 11 checkboxes)

| Setting                                            | Default                                         |
|----------------------------------------------------|-------------------------------------------------|
| Export sections (choose what every export bundles) | all included (an unchecked section is excluded) |

The eleven sections: Source code, Run output (stdout / stderr), Figures, Notes, TODOs / FIXMEs, Tasks (task runner), Variables (kernel namespace), Async tasks, Replay (time-travel trace), Tutor (step-through walkthrough), Line & Memory Profile runs. The toast after each export lists exactly what shipped.

## Backup (actions only)

- **Clear Output Cache** / **Clear Run History** — destructive, with confirmation dialogs.
- **Export settings** — downloads the active project's `.praxam` folder as `praxam-settings-backup.zip` (settings.json,
appearance.json, notes.json, spell-ignore.json).
- **Import settings** — restores a previously exported backup into the project's `.praxam` folder.
- **Profiles** — three one-click setting patches: **Student** (inline AI help, autosave + auto-format, jump to errors,
bigger code), **Pro** (five-minute runs, no duration warnings, variable inspection + DataFrame capture, sticky scroll, minimap), **Minimal** (distraction-free: no completion popups, no inline diagnostics, no minimap/outline/recents/git chips, icon-only tabs, quiet toasts).

## Cache (5 rows)

| Setting                                     | Control                                     | Default          |
|---------------------------------------------|---------------------------------------------|------------------|
| Auto-load cached output on script selection | Switch                                      | on               |
| Cache TTL (seconds)                         | Number                                      | 604,800 (7 days) |
| History max entries                         | Number                                      | 25               |
| Show action notifications                   | Switch                                      | on               |
| Toast duration (ms)                         | Number + live badge (sticky / auto-dismiss) | 4,000            |

## Advanced (19 rows)

| Setting                                    | Control                                                          | Default               |
|--------------------------------------------|------------------------------------------------------------------|-----------------------|
| Check for updates                          | Select — Every startup / Once a day / Once a week / Never        | Every startup         |
| Update repository                          | Text + Check now                                                 | `HossamBalaha/Praxam` |
| Show the performance HUD                   | Switch                                                           | off                   |
| Default bottom panel tab                   | Select — Output / Diagnostics / Notes                            | Output                |
| Auto-switch to Output on run               | Switch                                                           | on                    |
| Auto-switch to Diagnostics on error        | Switch                                                           | off                   |
| Default run mode                           | Select — Normal / Coverage                                       | Normal                |
| Confirm before closing unsaved tab         | Switch                                                           | on                    |
| Auto-save on tab blur                      | Switch                                                           | off                   |
| Examples open mode (with a project open)   | Select — Save into the project folder / Open as an unsaved draft | draft                 |
| Show cursor position in footer             | Switch                                                           | on                    |
| Code folding (view mode)                   | Switch                                                           | on                    |
| Minimap (view mode)                        | Switch                                                           | off                   |
| Syntax highlighting                        | Switch (Web Worker tokenization with a main-thread fallback)     | on                    |
| Highlight current line                     | Switch                                                           | on                    |
| Extensions system                          | Switch                                                           | on                    |
| Show whitespace                            | Switch                                                           | off                   |
| Max line length hint                       | Number (0 = off)                                                 | 99                    |
| Show per-folder file-size stats in sidebar | Switch                                                           | on                    |

## Project (no rows — override management)

- **Save As Project Settings** — persists the current draft to `<project-root>/.praxam/settings.json`.
- **Clear All Project Settings** — deletes the file (disabled at zero overrides).
- **Active overrides (N)** — each key shows its value, a "project" badge and a **Reset To Global** button.

Rows overridden by the project show a "project" badge throughout the dialog; the header shows the live source ( "project — <path>" or "browser-local"). Secrets (`aiChatProviders` / `aiChatProviderId`) are always stripped from project files.

## Shortcuts (56 rebindable bindings)

Every entry shows the action, a rebind button ("Press keys…", Esc cancels), a "custom" badge when rebound, and a per-item reset; a conflict banner appears when a combo is already owned. Stored in local storage as `praxam-custom-shortcuts`. The complete registry — all seven groups and every default key — is the {doc} `Shortcuts <shortcuts>` page.

## Storage model — settings stored outside the dialog

| Store                                               | What lives there                                                                                                                      |
|-----------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------|
| `<project-root>/.praxam/settings.json`              | per-project overrides (map-shaped keys merge per-key; everything else replaces wholesale)                                             |
| `.praxam/appearance.json`                           | explorer folder/file icon & color customization                                                                                       |
| `.praxam/notes.json`                                | per-script notes                                                                                                                      |
| `.praxam/spell-ignore.json`                         | the project spell dictionary                                                                                                          |
| `.praxam/outputs.json`                              | the last finished run of every file (restored when the project re-opens — the outputs travel with the project folder)                 |
| `.praxam/outputs/*.json`                            | the per-run archive (one file per finished run, FIFO-capped at 200; surfaced in the Run history drawer's "From this project" section) |
| `praxam.focus-settings`                             | the focus timer's own store                                                                                                           |
| `praxam.ambient`                                    | the ambient mix state (`{on, master, vols}`)                                                                                          |
| `praxam.collab.settings` + `praxam.collab.identity` | the collaboration tab + the stable guest identity                                                                                     |
| `praxam-custom-shortcuts`                           | the rebinds above                                                                                                                     |
| `praxam.settings.lastTab`                           | the last-visited settings tab                                                                                                         |
| `~/.praxam/ai-keys.json`                            | AI provider keys moved off the browser (mode 0600)                                                                                    |
