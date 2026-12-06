# Feature Overview

```{admonition} TL;DR
The exhaustive inventory of everything Praxam ships, grouped the way the app is organized: browsing & files, editing, running, data workbenches, AI, collaboration, focus & ambience, analysis tools and platform polish. Every item is present tense and complete — when this page says "121 ambient sounds", the full catalog is one click away on the Focus & Ambient page. If you want WHERE a menu item lives, read the Menu Reference instead; if you want what a knob does, read the Settings Reference.
```

Praxam is the browser & desktop polyglot IDE — Python first, plus 29 more runtimes. This page is the complete inventory; every section ends with the guide page that covers the workflow in depth.

```{note}
Numbers that look counted are counted: 30 language runtimes (29 detected runtimes plus Python), 121 ambient tracks, 38 one-click blends, 10 wave styles, 3,700 examples across 27 language groups, 609 Developer Toolbox tools in 20 categories, 39 pure-SVG chart types, 47 interface themes, 232 indexed settings across 17 tabs, 52 rebindable keyboard shortcuts, 61 file templates.
```

## Core browsing & files

- Real-file explorer over the project tree: nested folders, per-folder filters, favorites, tags, drag & drop, hidden-file toggle, size/count badges — and clicking a folder header SELECTS that folder (the emerald highlight + name tint) as the target for Publish actions, without opening any file inside it.
- **Explorer search**: the box filters as you type (an extension query like `.csv` / `*.csv` switches to strict extension-only matching), an **X** button clears the search (Esc too), and **Advanced Search** opens a draggable popup stacking name-contains, extension list, description/tags and case-sensitivity on top of the query. While a search auto-expands the tree so matches stay visible, folder headers and subfolder chevrons still collapse and re-open on click.
- **Open any folder on disk** as the active project (File ▸ Open Project ▸ Open Folder…) with breadcrumbs and a rejection-aware picker — and with no project open, the landing card lists the projects Praxam opened recently (falling back to the registered list only before the first open) for one-click switching.
- **Examples preview without a project**: with no project loaded, opening an example lands in an editable, unsaved draft tab — Run asks you to save it first; with a project loaded, examples are still created as real files.
- 46 file kinds open in purpose-built viewers: Python, Markdown (studio with synced preview), notebooks (`.ipynb`), HTML (sandboxed preview that loads linked stylesheets), CSS, JSON/NDJSON (inspector tree), CSV/TSV/XLSX (grid editor with formulas), YAML/TOML/INI (with validation), SQL (ER diagram + ORM tabs), SQLite `.db` (schema + CRUD), images, audio, video, PDFs, archives, hex, diffs and patches — 40 extensionless file names (Makefile, Dockerfile, LICENSE…) classify by whole name, and unknown extensionless files get an 8 KB content sniff. The complete extension table is the {doc}`File Types & Languages <reference/file-types-and-languages>` page.
- Git status everywhere: gutter marks in the viewer, the diff panel, branch picker, commit dialog, stash, log, blame and folder compare.
- **Starter kits**: six project blueprints (data analysis, package skeleton, ML experiment, report bundle, CLI tool, FastAPI app) open from the website gallery as in-memory drafts or scaffold onto disk.
- **Publish Snapshot Link** (File ▸ Publish Snapshot Link…): the active folder's text files pack into a shareable form (deflate + base64, the shorter of plain/compressed wins), and the IDE-styled share sheet opens with a bitly-style SHORT link — `<origin>/s/<8-char code>`, stored once on this machine's Praxam server — as the primary link: one-click copy, open-in-a-new-tab, a where-it-runs line naming the origin, and a QR code built from the short link (a ~30-character link is a small, instantly scannable code on any phone). The full self-contained link (the whole workspace inside the URL hash) stays in the sheet as the collapsible offline fallback for sharing without the server, with the payload stats beside it. When no server is reachable (static hosting), the sheet leads with the full link and the QR says so honestly.
- **One-Click Static Publish** (File ▸ Publish Static Gallery…): the project (or a picked subset) becomes ONE self-contained, syntax-highlighted, read-only gallery page — figures embedded as base64, a table of contents, dark-mode aware — rendering offline forever.

## Editor & diagnostics

- View/Edit modes per file, split panes (`Ctrl+\`), multi-caret editing, block insert menus, format/auto-indent across 34 formattable languages, find & replace, symbol outline, go-to-symbol, sticky headers, code folding.
- Diagnostics from ruff + mypy with inline squiggles, a Diagnostics tab and click-to-line jumps; type inlay hints and quick-fixes under the type-checking power mode.
- Editor-managed undo history shared across both editors, plus a visual undo timeline (Edit ▸ Undo History…): every recorded state listed, jump backward or forward to any of them.
- **Vim mode** in the Python editor: normal/insert/visual, counts, operators, registers, marks, dot-repeat, `q` macros and `:commands`.
- **Responsive toolbars** — on small screens the editing cluster collapses into one dropdown so nothing overlaps.
- Code screenshots three ways (window / whole file / dragged region), 15 palettes plus Auto, DPI-accurate exports.

## Running code

- Python runs with live streaming output, figures, DataFrames, variables, coverage, tests and trace recording; interactive `input()` answered from the Output panel.
- 29 additional language runtimes run through their detected interpreters with the same Output panel, run history, pinned baselines and diffs against the previous run — 30 languages total.
- Run All in Folder batches with a live-progress dialog; background runs keep streaming when you switch files; scheduled runs with weekday/window/cap options; a run queue with per-run Stop.
- Console (REPL) sessions with magics, a multi-Python runner, a step-through tutor with memory-model diagrams, and line/memory profiling.
- Runtime provisioning: when a run hits a missing runtime, the guided card carries the exact per-platform install command — the IDE never installs anything itself.

## Data & database workbenches

- **SQLite workbench**: schema tree, indexes, saved queries, write-mode toggle (default read-only), ER diagram (zoom/drag/colorize/SVG export), relations report, ORM models in six flavors (SQLAlchemy, Django, Prisma, Eloquent, TypeORM, GORM), the Data view for GUI CRUD and a visual Schema editor compiled to real DDL.
- **One header, every view**: `.db` files open under a single header with Refresh schema and SQL Workbench — no stacked duplicate rows — and every save broadcasts a mutation so all open tabs refresh together.
- DuckDB workbench over Parquet/CSV, a transform pipeline with live preview, chart previews (39 pure-SVG chart types in 8 categories), column statistics, a formula grid, archive tools and a hex editor.
- JSON inspector with JSONPath queries, leaf editing, format/minify and collapse-all / expand-all; the data profiler's column-profile card deck (inferred kinds, five-number summaries, IQR outliers, 8-bucket histograms, top values).

## AI integration

- Bring-your-own OpenAI-compatible providers (Ollama, LM Studio, vLLM, llama.cpp, Z.AI API, OpenRouter or any custom base URL) with server-side key storage; explain / improve / generate-tests from the editor toolbar; inline chat; streaming AI chat with `@file ▸ symbol` mentions and `path:line` citations; AI code review of the working tree; agent mode for multi-file edits with per-file approvals; AI completion popups; external AI endpoints (Gemini, Claude, ChatGPT) for the ask-elsewhere flows.

## Plugins & extensions

- **Installable plugins** (the top-level Extensions menu): install from a `.json` file, pasted JSON or the built-in template; the manifest is validated (shape, permission whitelist, id collisions, size caps) then started immediately in a sandboxed Web Worker — contributing commands, status-bar items, snippets and editor actions. Uninstall stops the worker and purges its storage; a Plugin Tutor, Verify Plugin and Test Plugin I/O complete the center.
- The **Extensions system** toggle (Settings ▸ Advanced) is the master switch; individual first-party examples are managed from Tools ▸ Extensions.

## Collaboration — the remote-desktop-style layer

- **Live sessions**: share a room code or invite link; guests watch (read-only) or edit with live cursor presence, colored carets and name flags in the editor, and the remote-desktop-style mouse-pointer layer with name flags anywhere in the app.
- **The two interaction modes** (host-owned per session, switchable live from the session card): in **Mirror mode** every popup window — website, desktop app, whatever is in the room — follows the same surface in real time: files opened, tabs switched/closed, runs started/stopped, dialogs opened/closed, the bottom panel and terminal, the menu bar's dropdowns WITH their submenus and the hovered item's highlight, every right-click context menu (replayed at the same relative spot), every dropdown in the app (the Explorer's New menu, the sidebar option menus, the quick-action dropdowns), the Explorer and AI-chat sidebars, distraction-free mode, and the interface theme. Everything mirrors — not just the menus: the whole UI, live.
- **Individual mode**: everyone keeps their own view; saved/created files and executed runs land silently on every window.
- **Follow mode**: joiners' editors follow the presenter — file switches and caret jumps replicate live; a local click suspends the jumps for 15 s; hosts lead and are never hijacked.
- **The live activity feed**: every mirrored action renders as a friendly line in the session card ("opened Tools ▸ Workbenches", "collapsed the Explorer sidebar", "is pointing at Save As… in the File menu"), and a peer editing a file your screen does not have open shows a "✎ <file>" chip with a Show button.
- **Runs execute on the HOST's machine**: every participant's Run button — the host's AND each guest's — executes on the host's Praxam server; a session shares one interpreter, one environment and one filesystem. The session card says so on both sides.
- **AES-GCM encrypted payloads** (buffers, terminal, mirror actions, voice signaling; the key derived from the session secret handed to authenticated peers), room passwords with optional auto-rotation, participant caps (2–16), voice channels with spatial audio placing each speaker at their pointer, opt-in voice transcripts, and the Session Replay Studio for recorded sessions.
- **Public sharing**: the external-host flow — "Use device public IP", the reachability probe, and the tunnel guidance (cloudflared, ngrok, Tailscale, Caddy) — builds invite links that work from anywhere. The full explainer is the {doc}`Collaboration <guide/collaboration>` guide.

## Focus & ambience

- Floating focus timer with four presets (Pomodoro 25/5, 52/17 rule, Deep work 90, Custom), session tracking, zen mode and its own settings.
- **Ambient mixer**: 121 locally-synthesized sounds in 8 categories, 38 one-click blends, 10 wave styles, master volume, full manual control — sliders adjust any sound directly, the active blend stays highlighted only while the mix still matches, the panel is resizable (with the Free ⇄ 1:1 ratio chip), its drop-down menus open above the panel, and its wave canvas dances in ten styles (Bars, Wave, Mirror, Bubbles, Radar, Ribbon, Dots, Tunnel, Sunburst, Equalizer mirror). The complete catalog — all 121 sounds, 38 blends and 10 wave styles — is the {doc}`Focus & Ambient <guide/focus-ambient>` page.

## The ecosystem surfaces

- **Regex Lab** (Tools ▸ Code Analysis): live-highlight match groups against the current buffer or selection, per-group chips, flag toggles (g/i/m/s/x) and one-click copy of the Python `re` snippet.
- **Visual Dependency Graph** (Tools ▸ Code Analysis): an interactive, node-based map of the project's imports — Python, JavaScript/TypeScript and CSS — in a fully resizable dialog, with draggable nodes, hover-traced neighbors, click-to-open, import-cycle flagging, a file filter and the external-package strip. Entry points sit left; the layout is deterministic.
- **Workspace Sessions** (Window ▸ Workspace Sessions…): save the current working surface under an activity name and restore it whole in one click; sessions live in local storage, newest first, capped at 12.
- **Notebook ⇄ Script Refinery** (Tools ▸ Code Analysis): one click both ways — notebooks become clean sectioned scripts (markdown cells as Python docstrings), scripts split back into notebooks through the `# %%` convention; round-trips are stable.
- **Snippet marketplace & encrypted sync**: a Marketplace tab (curated community catalog, one-click install), cross-device sync as AES-GCM-sealed packs (a PBKDF2-SHA256 passphrase derives the key; the exported file is ciphertext + salt + IV — zero-knowledge), and the Snippet-to-Extension Promoter.
- **Session Replay Studio** (Collaborate ▸ Session Replay Studio…): record any live session as an encrypted event log, then replay it with timeline scrubbing, per-participant tracks, 1x/2x/4x playback and passphrase-sealed exports — voice transcripts included when opted in.
- **Collaborative voice channels**: built-in WebRTC audio over the room's encrypted relay, with spatial audio placing each remote speaker at their pointer (walk your cursor to someone to hear them clearly).
- **Smart Paste**: the clipboard detected and converted on paste — CSV into a `pd.DataFrame` literal, JSON into a dict/list with `True/False/None`, a URL into a dated citation comment; paste as-is stays one click away.
- **Project Health** (Tools ▸ Environment): test coverage, TODO density and dependency staleness blended into a weighted score with a grade ring — computed locally, nothing sent anywhere.
- **Run Diff Timeline** (Tools ▸ Code Analysis): the last ten runs of the open file compared — timing bars, an LCS stdout diff, the "2.1× slower" verdict, figure pairs and stderr tails.
- **Git Graph View** (Git ▸ Graph View…): the repository as a visual DAG — branch lanes, curved edges, merge commits ringed, refs badged, the stash strip, and a click-through panel with the commit's colored patch.
- **Semantic Snippet Search**: find the snippet that LOOKS like this — the query's shape (keywords, punctuation, nesting) matched by trigram similarity against the library.
- **API Playground, GraphQL + auto-mocks**: the `.http` workbench sends REST or GraphQL (query + variables as a JSON POST) through the same relay, and the Mock button fabricates a deterministic, plausible response locally.
- **In-IDE Data Profiler** (Data ▸ Data Profiler…): the full column-profile card deck, docked beside the editor.
- **AI review before committing** (Settings ▸ Nav, off by default — privacy-first, local models supported).
- The keyboard Shortcut Trainer and the searchable shortcuts reference complete the surfaces.

## Analysis & workflow tools

- Exports: Markdown, HTML, PDF, IPYNB, TXT, JSON, LaTeX, RST — bundling every bottom-panel tab in one click ("Export EVERYTHING", the eleven sections selectable in Settings ▸ Export).
- Clipboard history (the Win+V-style floating panel), compare dialogs (file-to-file, clipboard), output delivery, screenshot studio, local file history with per-save snapshots and rollback.
- **A dynamic download hub**: the version the download page serves is asked from the GitHub Releases API at render time; when GitHub is unreachable the page falls back to the build's own version and says so.
- **The Tools menu reorganized into submenus** — Code Quality, Export, Code Analysis, Snippets & Library, Workbenches, Environment, Appearance & Access — one level deep, nothing removed.

## Platform & polish

- Desktop (Electron) builds for Windows (portable + NSIS), Linux (AppImage + deb) and macOS (zip + dmg) — IDE-only windows (no marketing landing in the desktop app), with an IDE-styled exit confirmation and sudo-aware Linux launches.
- **Default port 3333** with automatic +1 incrementing until a port is free — the port in use shows in the status footer's port chip.
- **Session restore** (Settings ▸ Nav, default: restore automatically): a refresh brings back the open tabs, the active file, unsaved buffers (content, caret, scroll position), the split-pane layout, the bottom panel, the terminal sessions and the Python console kernel — including the console's `In[N]` scrollback and numbering, so the kernel and the console pick up where they left off.
- **The two-minute tour** (the website's /tour page): six deep-linkable steps with per-step shortcut chips, a titled chapter rail, direction-aware scene transitions, an autoplay countdown with Slow / Normal / Fast speeds, a sixth "Make it yours" scene and aria-live narration.
- Update checks against the GitHub releases with startup/daily/weekly reminders.
- Full accessibility suite (high contrast, large text, dyslexia-friendly font, color-blind mode, reduce motion, screen reader mode, wrap Tab navigation…), i18n (English/Arabic with full RTL), the 47-theme engine, a draggable performance HUD, and a menu-tooltips on/off setting.
- **Output sanitization**: run output is stripped of every non-SGR escape sequence before rendering, so hostile or colorized output can never corrupt the IDE's DOM.
- Plain-language statement pages: {doc}`Architecture & Safety <safety>`, {doc}`Privacy <privacy>` and {doc}`Accessibility <accessibility>`.
