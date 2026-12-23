# Feature Overview

```{admonition} TL;DR
The exhaustive inventory of everything Praxam ships, grouped the way the app is organized: browsing & files, editing, running, data workbenches, AI, collaboration, focus & ambience, analysis tools and platform polish. Every item is present tense and complete — when this page says "121 ambient sounds", the full catalog is one click away on the Focus & Ambient page. If you want WHERE a menu item lives, read the Menu Reference instead; if you want what a knob does, read the Settings Reference.
```

Praxam is the browser & desktop polyglot IDE — Python first, plus 29 more runtimes. This page is the complete inventory;
every section ends with the guide page that covers the workflow in depth.

```{note}
Numbers that look counted are counted — each figure below is derived from the tree by `docs/CountDocsStats.py` and its sibling checkers:

| Counted                       | Value                                              |
|-------------------------------|----------------------------------------------------|
| Language runtimes             | 30 (29 detected + Python)                          |
| Ambient tracks                | 121                                                |
| One-click blends              | 38                                                 |
| Wave styles                   | 10                                                 |
| Ready-to-run examples         | 3,700 across 27 language groups                    |
| Developer Toolbox tools       | 615 in 20 categories                               |
| Pure-SVG chart types          | 39                                                 |
| Interface themes              | 50                                                 |
| Indexed settings              | 300 across 17 tabs                                 |
| Rebindable keyboard shortcuts | 56                                                 |
| File templates                | 61                                                 |
```

## Core browsing & files

- Real-file explorer over the project tree: nested folders, per-folder filters, favorites, tags, drag & drop,
  hidden-file toggle, size/count badges — and clicking a folder header SELECTS that folder (the emerald highlight + name
  tint) as the target for Publish actions, without opening any file inside it.
- **Explorer search**: the box filters as you type (an extension query like `.csv` / `*.csv` switches to strict
  extension-only matching), an **X** button clears the search (Esc too), and **Advanced Search** opens a draggable popup
  stacking name-contains, extension list, description/tags and case-sensitivity on top of the query. While a search
  auto-expands the tree so matches stay visible, folder headers and subfolder chevrons still collapse and re-open on
  click.
- **Open any folder on disk** as the active project (File ▸ Open Project ▸ Open Folder…) with breadcrumbs and a
  rejection-aware picker — and with no project open, the landing card lists the projects Praxam opened recently (falling
  back to the registered list only before the first open) for one-click switching.
- **Examples preview without a project**: with no project loaded, opening an example lands in an editable, unsaved draft
  tab — Run asks you to save it first; with a project loaded, examples are still created as real files.
- 49 file kinds open in purpose-built viewers: Python, Markdown (studio with synced preview), notebooks (`.ipynb`), HTML
  (sandboxed preview that loads linked stylesheets), CSS, JSON/NDJSON (inspector tree), CSV/TSV/XLSX (grid editor with
  formulas), YAML/TOML/INI (with validation), SQL (ER diagram + ORM tabs), SQLite `.db` (schema + CRUD), images, audio,
  video, PDFs, archives, hex, diffs and patches — 40 extensionless file names (Makefile, Dockerfile, LICENSE…) classify
  by whole name, and unknown extensionless files get an 8 KB content sniff. The complete extension table is the {doc}
  `File Types & Languages <reference/file-types-and-languages>` page.
- Git status everywhere: gutter marks in the viewer, the diff panel, branch picker, commit dialog, stash, log, blame and
  folder compare.
- **Starter kits**: six project blueprints (data analysis, package skeleton, ML experiment, report bundle, CLI tool,
  FastAPI app) open from the website gallery as in-memory drafts or scaffold onto disk.
- **Publish Snapshot Link** (File ▸ Publish Snapshot Link…): the active folder's text files pack into a shareable form
  (deflate + base64, the shorter of plain/compressed wins), and the IDE-styled share sheet opens with a bitly-style
  SHORT link — `<origin>/s/<8-char code>`, stored once on this machine's Praxam server — as the primary link: one-click
  copy, open-in-a-new-tab, a where-it-runs line naming the origin, and a QR code built from the short link (a ~
  30-character link is a small, instantly scannable code on any phone). The full self-contained link (the whole
  workspace inside the URL hash) stays in the sheet as the collapsible offline fallback for sharing without the server,
  with the payload stats beside it. When no server is reachable (static hosting), the sheet leads with the full link and
  the QR says so honestly.
- **One-Click Static Publish** (File ▸ Publish Static Gallery…): the project (or a picked subset) becomes ONE
  self-contained, syntax-highlighted, read-only gallery page — figures embedded as base64, a table of contents,
  dark-mode aware — rendering offline forever.

## Editor & diagnostics

- View/Edit modes per file, split panes (`Ctrl+\`), multi-caret editing, block insert menus, format/auto-indent across
  38 formattable languages (37 offline + Python via black/ruff), find & replace, symbol outline, go-to-symbol, sticky
  headers, code folding.
- Diagnostics from ruff + mypy with inline squiggles, a Diagnostics tab and click-to-line jumps; type inlay hints and
  quick-fixes under the type-checking power mode.
- Editor-managed undo history shared across both editors, plus a visual undo timeline (Edit ▸ Undo History…): every
  recorded state listed, jump backward or forward to any of them.
- **Vim mode** in the Python editor: normal/insert/visual, counts, operators, registers, marks, dot-repeat, `q` macros
  and `:commands`.
- **Responsive toolbars** — on small screens the editing cluster collapses into one dropdown so nothing overlaps.
- Code screenshots three ways (window / whole file / dragged region), 15 palettes plus Auto, DPI-accurate exports.

## Running code

- Python runs with live streaming output, figures, DataFrames, variables, coverage, tests and trace recording;
  interactive `input()` answered from the Output panel.
- 29 additional language runtimes run through their detected interpreters with the same Output panel, run history,
  pinned baselines and diffs against the previous run — 30 languages total.
- Run All in Folder batches with a live-progress dialog; background runs keep streaming when you switch files; scheduled
  runs with weekday/window/cap options; a run queue with per-run Stop.
- Console (REPL) sessions with magics, a multi-Python runner, a step-through tutor with memory-model diagrams, and
  line/memory profiling.
- Runtime provisioning: when a run hits a missing runtime, the guided card carries the exact per-platform install
  command — the IDE never installs anything itself.

## Data & database workbenches

- **SQLite workbench**: schema tree, indexes, saved queries, write-mode toggle (default read-only), ER diagram
  (zoom/drag/colorize/SVG export), relations report, ORM models in six flavors (SQLAlchemy, Django, Prisma, Eloquent,
  TypeORM, GORM), the Data view for GUI CRUD and a visual Schema editor compiled to real DDL.
- **One header, every view**: `.db` files open under a single header with Refresh schema and SQL Workbench — no stacked
  duplicate rows — and every save broadcasts a mutation so all open tabs refresh together.
- DuckDB workbench over Parquet/CSV, a transform pipeline with live preview, chart previews (39 pure-SVG chart types in
  8 categories), column statistics, a formula grid, archive tools and a hex editor.
- JSON inspector with JSONPath queries, leaf editing, format/minify and collapse-all / expand-all; the data profiler's
  column-profile card deck (inferred kinds, five-number summaries, IQR outliers, 8-bucket histograms, top values).

## AI integration

- Bring-your-own OpenAI-compatible providers (Ollama, LM Studio, vLLM, llama.cpp, Z.AI API, OpenRouter or any custom
  base URL) with server-side key storage; explain / improve / generate-tests from the editor toolbar; inline chat;
  streaming AI chat with `@file ▸ symbol` mentions and `path:line` citations; AI code review of the working tree; agent
  mode for multi-file edits with per-file approvals; AI completion popups; external AI endpoints (Gemini, Claude,
  ChatGPT) for the ask-elsewhere flows.

## Plugins & extensions

- **Installable plugins** (the top-level Extensions menu): install from a `.json` file, pasted JSON or the built-in
  template; the manifest is validated (shape, permission whitelist, id collisions, size caps) then started immediately
  in a sandboxed Web Worker — contributing commands, status-bar items, snippets and editor actions. Uninstall stops the
  worker and purges its storage; a Plugin Tutor, Verify Plugin and Test Plugin I/O complete the center.
- The **Extensions system** toggle (Settings ▸ Advanced) is the master switch; individual first-party examples are
  managed from Tools ▸ Extensions.

## Collaboration — the remote-desktop-style layer

- **Live sessions**: share a room code or invite link; guests watch (read-only) or edit with live cursor presence,
  colored carets and name flags in the editor, and the remote-desktop-style mouse-pointer layer with name flags anywhere
  in the app.
- **The two interaction modes** (host-owned per session, switchable live from the session card): in **Mirror mode**
  every popup window — website, desktop app, whatever is in the room — follows the same surface in real time: files
  opened, tabs switched/closed, runs started/stopped, dialogs opened/closed, the bottom panel and terminal, the menu
  bar's dropdowns WITH their submenus and the hovered item's highlight, every right-click context menu (replayed at the
  same relative spot), every dropdown in the app (the Explorer's New menu, the sidebar option menus, the quick-action
  dropdowns), the Explorer and AI-chat sidebars, distraction-free mode, and the interface theme. Everything mirrors —
  not just the menus: the whole UI, live.
- **Individual mode**: everyone keeps their own view; saved/created files and executed runs land silently on every
  window.
- **Follow mode**: joiners' editors follow the presenter — file switches and caret jumps replicate live; a local click
  suspends the jumps for 15 s; hosts lead and are never hijacked.
- **The live activity feed**: every mirrored action renders as a friendly line in the session card ("opened Tools ▸
  Workbenches", "collapsed the Explorer sidebar", "is pointing at Save As… in the File menu"), and a peer editing a file
  your screen does not have open shows a "✎ <file>" chip with a Show button.
- **Runs execute on the HOST's machine**: every participant's Run button — the host's AND each guest's — executes on the
  host's Praxam server; a session shares one interpreter, one environment and one filesystem. The session card says so
  on both sides.
- **AES-GCM encrypted payloads** (buffers, terminal, mirror actions, voice signaling; the key derived from the session
  secret handed to authenticated peers), room passwords with optional auto-rotation, participant caps (2–16), voice
  channels with spatial audio placing each speaker at their pointer, opt-in voice transcripts, and the Session Replay
  Studio for recorded sessions.
- **Public sharing**: the external-host flow — "Use device public IP", the reachability probe, and the tunnel guidance
  (cloudflared, ngrok, Tailscale, Caddy) — builds invite links that work from anywhere. The full explainer is the {doc}
  `Collaboration <guide/collaboration>` guide.

## Focus & ambience

- Floating focus timer with four presets (Pomodoro 25/5, 52/17 rule, Deep work 90, Custom), session tracking, zen mode
  and its own settings.
- **Ambient mixer**: 121 locally-synthesized sounds in 8 categories, 38 one-click blends, 10 wave styles, master volume,
  full manual control — sliders adjust any sound directly, the active blend stays highlighted only while the mix still
  matches, the panel is resizable (with the Free ⇄ 1:1 ratio chip), its drop-down menus open above the panel, and its
  wave canvas dances in ten styles (Bars, Wave, Mirror, Bubbles, Radar, Ribbon, Dots, Tunnel, Sunburst, Equalizer
  mirror). The complete catalog — all 121 sounds, 38 blends and 10 wave styles — is the {doc}
  `Focus & Ambient <guide/focus-ambient>` page.

## The ecosystem surfaces

- **Regex Lab** (Tools ▸ Code Analysis): live-highlight match groups against the current buffer or selection, per-group
  chips, flag toggles (g/i/m/s/x) and one-click copy of the Python `re` snippet.
- **Visual Dependency Graph** (Tools ▸ Code Analysis): an interactive, node-based map of the project's imports — Python,
  JavaScript/TypeScript and CSS — in a fully resizable dialog, with draggable nodes, hover-traced neighbors,
  click-to-open, import-cycle flagging, a file filter and the external-package strip. Entry points sit left; the layout
  is deterministic.
- **Workspace Sessions** (Window ▸ Workspace Sessions…): save the current working surface under an activity name and
  restore it whole in one click; sessions live in local storage, newest first, capped at 12.
- **Notebook ⇄ Script Refinery** (Tools ▸ Code Analysis): one click both ways — notebooks become clean sectioned scripts
  (markdown cells as Python docstrings), scripts split back into notebooks through the `# %%` convention; round-trips
  are stable.
- **Snippet marketplace & encrypted sync**: a Marketplace tab (curated community catalog, one-click install),
  cross-device sync as AES-GCM-sealed packs (a PBKDF2-SHA256 passphrase derives the key; the exported file is
  ciphertext + salt + IV — zero-knowledge), and the Snippet-to-Extension Promoter.
- **Session Replay Studio** (Collaborate ▸ Session Replay Studio…): record any live session as an encrypted event log,
  then replay it with timeline scrubbing, per-participant tracks, 1x/2x/4x playback and passphrase-sealed exports —
  voice transcripts included when opted in.
- **Collaborative voice channels**: built-in WebRTC audio over the room's encrypted relay, with spatial audio placing
  each remote speaker at their pointer (walk your cursor to someone to hear them clearly).
- **Smart Paste**: the clipboard detected and converted on paste — CSV into a `pd.DataFrame` literal, JSON into a
  dict/list with `True/False/None`, a URL into a dated citation comment; paste as-is stays one click away.
- **Project Health** (Tools ▸ Environment): test coverage, TODO density and dependency staleness blended into a weighted
  score with a grade ring — computed locally, nothing sent anywhere.
- **Run Diff Timeline** (Tools ▸ Code Analysis): the last ten runs of the open file compared — timing bars, an LCS
  stdout diff, the "2.1× slower" verdict, figure pairs and stderr tails.
- **Git Graph View** (Git ▸ Graph View…): the repository as a visual DAG — branch lanes, curved edges, merge commits
  ringed, refs badged, the stash strip, and a click-through panel with the commit's colored patch.
- **Semantic Snippet Search**: find the snippet that LOOKS like this — the query's shape (keywords, punctuation,
  nesting) matched by trigram similarity against the library.
- **API Playground, GraphQL + auto-mocks**: the `.http` workbench sends REST or GraphQL (query + variables as a JSON
  POST) through the same relay, and the Mock button fabricates a deterministic, plausible response locally.
- **In-IDE Data Profiler** (Data ▸ Data Profiler…): the full column-profile card deck, docked beside the editor.
- **AI review before committing** (Settings ▸ Nav, off by default — privacy-first, local models supported).
- The keyboard Shortcut Trainer and the searchable shortcuts reference complete the surfaces.

## Analysis & workflow tools

- Exports: Markdown, HTML, PDF, IPYNB, TXT, JSON, LaTeX, RST — bundling every bottom-panel tab in one click ("Export
  EVERYTHING", the eleven sections selectable in Settings ▸ Export).
- Clipboard history (the Win+V-style floating panel), compare dialogs (file-to-file, clipboard), output delivery,
  screenshot studio, local file history with per-save snapshots and rollback.
- **A dynamic download hub**: the version the download page serves is asked from the GitHub Releases API at render time;
  when GitHub is unreachable the page falls back to the build's own version and says so.
- **The Tools menu reorganized into submenus** — Code Quality, Export, Code Analysis, Snippets & Library, Workbenches,
  Environment, Appearance & Access — one level deep, nothing removed.

## Platform & polish

- Desktop (Electron) builds for Windows (portable + NSIS), Linux (AppImage + deb) and macOS (zip + dmg) — IDE-only
  windows (no marketing landing in the desktop app), with an IDE-styled exit confirmation and sudo-aware Linux launches.
- **Default port 3333** with automatic +1 incrementing until a port is free — the port in use shows in the status
  footer's port chip.
- **Session restore** (Settings ▸ Nav, default: restore automatically): a refresh brings back the open tabs, the active
  file, unsaved buffers (content, caret, scroll position), the split-pane layout, the bottom panel, the terminal
  sessions and the Python console kernel — including the console's `In[N]` scrollback and numbering, so the kernel and
  the console pick up where they left off.
- **The two-minute tour** (the website's /tour page): six deep-linkable steps with per-step shortcut chips, a titled
  chapter rail, direction-aware scene transitions, an autoplay countdown with Slow / Normal / Fast speeds, a sixth "Make
  it yours" scene and aria-live narration.
- Update checks against the GitHub releases with startup/daily/weekly reminders.
- Full accessibility suite (high contrast, large text, dyslexia-friendly font, color-blind mode, reduce motion, screen
  reader mode, wrap Tab navigation…), i18n (English/Arabic with full RTL), the 50-theme engine, a draggable performance
  HUD, and a menu-tooltips on/off setting.
- **Output sanitization**: run output is stripped of every non-SGR escape sequence before rendering, so hostile or
  colorized output can never corrupt the IDE's DOM.
- Plain-language statement pages: {doc}`Architecture & Safety <safety>`, {doc}`Privacy <privacy>` and {doc}
  `Accessibility <accessibility>`.

---

## The deep-dive inventory (ported from the README)

The sections below keep the exhaustive one-line-per-feature detail that used to live in the repository's README — every
item still maps to a real component or route.

Every feature below maps to a real component or route. **Full detail, per category, lives
in [docs/features-overview.md](https://praxam.readthedocs.io/en/latest/features-overview/).**

### Analysis & workflow tools

**Semantic Snippet Search** (Tools → Snippets & Library → Snippets…, type `shape:` + a fragment) — find the snippet that
LOOKS like this: shape tokens (keywords, punctuation, nesting — identifiers/literals/comments collapsed) matched by
trigram similarity + a skeleton-containment bonus · **Git Graph View** (Git → Graph View…) — the repository as a visual
DAG: branch lanes, merge forks ringed, refs badged, the stash strip, click-through commit diffs; pan/zoom/focus ·
**Smart Paste** (automatic on paste into the Python editor; Tools → Code Analysis → Smart Paste…) — CSV → `pd.DataFrame`
literal, JSON → dict/list literal, URL → dated citation comment, insertion at the caret with undo intact · **Project
Health** (Tools → Environment → Project Health…) — test coverage, TODO density and dependency staleness scored locally
into one grade card with hotspots and outdated chips · **Voice Transcripts** (the voice channel's opt-in Transcribe
toggle) — on-device speech-to-text streaming a live transcript strip, every segment captured time-aligned on the Session
Replay timeline (a replayed session can be read, not just watched) · **Run Diff Timeline** (Tools → Code Analysis → Run
Diff Timeline…) — the last ten runs of the open file compared: timing-bar timeline, LCS stdout diff, timing verdict,
figures pair, stderr tails.

Plus: **the collaboration mirroring bug fixed at the root** — ops sealed with a SHA-256 stream envelope (`enc:v0:`)
where browsers hide WebCrypto (plain-HTTP rooms), with a `cryptocap` handshake so mixed localhost/HTTP rooms pick the
envelope every peer can open; non-Python guest edits and tab switches mirror too; the whole `/api/collab` subtree is
exempt from the optional access-token wall so public-link guests keep their diagnostics · **the download hub is
dynamic** — the version it serves is asked from the GitHub Releases API (revalidated hourly); a newer release updates
every artifact name, checksum row and verify command automatically · **the Tools menu reorganized into seven submenus**
(Code Quality / Export / Code Analysis / Snippets & Library / Workbenches / Environment / Appearance & Access) and **the
dependency graph redesigned** (pan/zoom, centered layered layout, import-cycle flagging, real relative-import
resolution, the node-click file-mapping bug fixed).

### The ecosystem surfaces

**Regex Lab** (Tools → Regex Lab…) — live-highlight match groups against the current buffer or selection, per-group
chips, flag toggles and one-click copy of the equivalent Python `re` snippet · **Visual Dependency Graph** (Tools →
Dependency Graph…) — the interactive, node-based map of the project's imports (Python/JS/TS/CSS): draggable nodes,
hover-traced neighbors, click-to-open, an external-package strip · **Workspace Sessions** (Window → Workspace
Sessions…) — named snapshots of the open tabs, split pane, bottom panel and terminal count, restorable per activity ·
**In-IDE Data Profiler** (Data → Data Profiler…) — the full column-profile card deck: kinds, missing/unique counts,
five-number summaries, IQR outliers, 8-bucket distributions, top values (the open CSV profiles automatically; drops and
pastes work too) · **API Playground GraphQL + auto-mocks** — the .http workbench's REST/GraphQL toggle plus a Mock
button that fabricates a deterministic response locally (the body's shape echoed; nothing leaves the machine) ·
**Notebook ⇄ Script Refinery** (Tools → Notebook ⇄ Script Refinery…) — one click both ways, markdown cells into
docstrings, round-trips stable · **Snippet Marketplace & encrypted sync** — the Snippet Manager's Marketplace tab (12
curated community snippets, one-click install) + cross-device sync as AES-GCM-sealed packs (PBKDF2-derived key; the
exported file is ciphertext + salt + IV) · **Snippet-to-Extension Promoter** — any saved snippet becomes a mini plugin
with its own manifest and permission prompt (exactly one permission: `editor.insertText`) through the regular extensions
pipeline · **One-Click Static Publish** (File → Publish Static Gallery…) — the project becomes ONE self-contained,
syntax-highlighted, read-only gallery page (figures embedded as base64) rendering offline forever · **Session Replay
Studio** (Collaborate → Session Replay Studio…) — record the live session as an encrypted event log and replay it with
timeline scrubbing, per-participant tracks and 1x/2x/4x playback · **Collaborative Voice Channels** (Collaborate → Voice
channel) — built-in WebRTC audio with **spatial audio**: each voice is placed at its speaker's pointer and the volume
follows cursor proximity; the signaling rides the room's encrypted relay · **AI Code Reviewer setting** (Settings →
AI) — "Run an AI review before committing": Git → Commit… opens the review of the working diff first; OFF by default,
and a local provider (Ollama / LM Studio via the OpenAI-compatible base URL) keeps it fully private · **Automated
Environment Provisioning** (Settings → Python) — a missing runtime surfaces the guided provisioning card with the exact
per-platform install command + a re-check, instead of a dead-end error · plus the built-in **Focus Mode & Pomodoro**,
the **Git Blame Lens** and the **Keyboard Shortcut Visualizer** (searchable cheat sheet + practice mode) that complete
the seventeen. On the website, the landing page carries the **Community Plugin Spotlight** (one example plugin
deterministically highlighted per ISO week).

### Core browsing

Virtualized multi-project file tree (fuzzy filter, favorites, git badges, `#tags`, Recent section) · **explorer
search** — an extension query (`.csv` / `*.csv`) switches to strict extension-only matching, an X button + Esc clear the
filter, and a draggable **Advanced Search** popup stacks name-contains, an extension list, description/tags and
case-sensitivity on top of the query — and while a search auto-expands the tree so matches stay visible, folder headers
and subfolder chevrons still collapse and re-open on click (the pre-search layout returns when the search clears) · with
**no project open** the landing card lists the projects Praxam opened RECENTLY (falling back to the registered list only
before the first open; File → Open project lists the same recents — never the raw registered scan), a refresh or
relaunch RESTORES the open project (default and custom alike — the pointer records the explicit choice, and a
`?project=default` launch syncs it once per tab session), and **opening an example lands in an editable, unsaved draft
tab by default** (Run asks you to save first; Settings → Editor → "Examples open mode" can restore the classic
write-into-the-project behavior) · per-kind renderers for every file type (Markdown, JSON/YAML/TOML, HTML sandbox, CSV,
images, video, audio, PDF, notebooks, SQLite) · **every grammar-bearing source view (
CSS/JS/TS/JSON/YAML/TOML/SQL/R/shell/HTML/Ruby/PHP/Go/…, the Markdown Source view and the HTML Source + Split panes)
renders through the WORKER-backed pipeline too** — the same `WorkerOrPlainHighlightBlock` the Python editor's view uses,
with a metrically-identical `<pre>` skeleton (gutter chips included, so the ruler/zigzag overlays measure correctly at
skeleton time) while the tokens land: the main-thread `react-syntax-highlighter` element build for a large CSS/HTML file
cost **300–650 ms per mount**, and every view↔edit switch unmounted and remounted it — that was the whole "switching
between view and edit modes lags for CSS files" report; the worker path tokenizes off the main thread and its per-line
span commit is ~10× cheaper (~40 ms for a 1,000-line file), so the switch paints instantly and the colors land
milliseconds later through the SAME customStyle/gutter/theme merge (pixel-identical, gated by Settings → Editor → "Web
worker highlighting", with the old main-thread render as the instant fallback — and the LRU cache makes the round-trip
revisits free) · **the shared CodeViewSurface (the view-mode overlay host for every grammar kind) locates the
line-number gutter chip by its CLASS, so the spell zigzags and the column ruler land pixel-perfect on the glyphs in view
mode for CSS, TOML, YAML, JSON, SQL, R, shell and the HTML source panes** — the old `firstElementChild` + pure-number
probe matched the LINE-ROW span both render pipelines wrap around each line, never detected the chip, and painted every
wavy underline a full gutter width (~55 px) LEFT of its word; pinned by `zigzag-alignment.spec.ts` at **dx = 0.00 px**
against Range-API glyph rects · **the zigzags now match WORD-FOR-WORD between view and edit mode** — the edit overlay
matched misspelled words with `\b(word)\b` while the spell API tokenizes maximal letter runs, so marks adjacent to
digits (`px` in `1px`), underscores or `#` existed only in view mode; both modes now mark the identical set (pinned by
`edit-zigzag-parity.spec.ts`) · **the worker-backed view and the edit backdrop render at the SAME base color** — the
theme's plain text color now paints the worker `<pre>`, so unthemed runs (CSS values, plain prose) no longer flip color
between modes · archive viewer for ZIP/tar/gz/xz/bz2/ RAR (built-in WASM)/7z (vendored `bin/7za`) · open **any** folder
on the machine as the project · GitHub + ZIP import · per-project `.praxam/` overrides that travel with the folder ·
**`CITATION.cff` and any `*.cff` open as YAML-family text** (edit, spell-check, validate, re-indent, full right-click
menus) · **extensionless text files work like real files** — `LICENSE`, `AUTHORS`, `NOTICE`, `CONTRIBUTING`, `Makefile`,
`Dockerfile`, `Jenkinsfile`, `Caddyfile` and 30+ more known names open as editable text, and unknown extensionless files
are content-sniffed (text opens as text, binaries stay in the hex viewer) · a **dynamic per-folder Format menu**
(right-click any folder/subfolder → Format ▸ — Auto-Format/Auto-Indent every suitable file, hidden entirely when nothing
in scope is formattable) · rAF-coalesced scrolling, a 900px virtualization overscan band and per-frame row-measurement
batching with precomputed row stats for a jank-free tree. · **File ▸ Recent Projects**: the last 10 projects Praxam
deliberately opened (a menu selection, a create, an upload, an import or a deep link), recency-sorted with a Clear
item — and File ▸ Open Project lists the same recents (never the raw registered scan and never a server-side adoption;
**Open Folder…** browses anywhere).

### Code execution

SSE-streamed runs (60 s default timeout, 2 MB cap, interactive stdin) · the Python prelude: live figures, DataFrame
tables, variables, coverage, test discovery · 29 more runtimes with install hints · Run All / Run Queue / Run Configs /
Scheduled Runs (intervals, daily windows, run caps, ready patterns, weekday sets, a recent-runs history popover, JSON
import/export and bulk pause/resume) / Multi-Python matrix / duration estimator · finish notifications + chime · **Run
All In Folder shows live progress** (a progress bar, the file currently executing, and a per-file log that fills in one
by one with wrapped paths — not just a spinner until the end), **re-opens the dismissed batch dialog** when triggered
again while the batch is still running, asks for confirmation through the same app-styled dialog as every other modal
(not the browser's default OK/Cancel box), and **streams each finished file's output straight into the panel when that
file is open in the editor**. While a batch runs in the background the **status bar carries a clickable `Run All 3/12`
chip** (Layers glyph, pulsing dot, live counter) that reopens the dialog at any time — and each file's output is cached
**the moment it finishes** (so opening any finished file mid-batch auto-loads its fresh result; the open file's panel is
also refreshed once more at batch completion — no switching away and back to see it).

### Editor & diagnostics

Line numbers, word wrap, indent guides, column ruler, rainbow brackets, sticky scroll, minimap, Code Lens, Vim mode,
multi-caret editing, snippets with tabstops · **unified diff (`.diff` / `.patch`) files open, edit and visualize like
every other language — and their VIEW mode is a git-style PATCH surface**: per-file section cards (path, `+N/−M/hunks`
stats, the muted meta lines), colored +/− rows with the OLD and NEW line-number gutters and a sign column, hunk-header
bands, and word-level intra-line highlights on paired lines (`lib/word-diff` — the same engine the Git panel uses), with
a persisted Patch ⇄ Source toggle (Source = the diff-grammar syntax coloring with spell zigzags; a file without `@@`
hunks falls back to Source automatically), and `python_scripts/Languages/Language Lab/PatchDemo.diff` + `DiffParser.py`
shipping as the workspace fixtures · **the visual Undo History timeline** (Edit ▸ Undo History…): every recorded edit
group listed newest-first around the live "Current" buffer, with per-state time, line/char counts and a preview —
**Restore jumps straight to ANY state, backward or forward**, timeline-preserving (Ctrl+Z / Ctrl+Shift+Z keep walking
after the jump) · **the Win+V-style clipboard history is a DRAGGABLE FLOATING PANEL** (Ctrl+Shift+V toggles it, Edit ▸
Clipboard History… opens it): every text copied in the app — user selections AND the ~40 programmatic copy buttons —
recorded, deduped and filterable; click an entry to paste it at the caret of the active editor. The panel is a non-modal
window in the ambient-mixer model: drag it anywhere by the header (position persisted), keep editing underneath, copy
more (entries appear live), ↑/↓/Enter/Delete drive the list, Esc closes — the editor and the history work TOGETHER ·
**Enter inside a line comment continues the comment at the same indentation** (`# Define the function to compute ⏎` →
`# descriptive summary statistics.` — in Python and all 29 other languages, preserving your `#comment`/`# comment` style; an
empty comment line exits the run) · worker-thread highlighting + progressive rendering for huge files · **flicker-free,
persistent-color typing in EVERY editor and EVERY language** — the Python editor, the Markdown studio AND the
multi-language file viewer (JS / TS / JSON / YAML / TOML / SQL / R / shell / HTML / Ruby / PHP / Go / Rust / Lua / …)
all render the same incremental keep-color backdrop: it tokenizes in the worker and keeps every unchanged line's colors
while you type, and the actively edited lines are tokenized SYNCHRONOUSLY on the main thread through the same grammar
registry the view mode uses — so the line you are typing on keeps its syntax colors on the very keystroke (every buffer
below the 40 KB plain ceiling tokenizes the whole buffer per keystroke — the keystroke frame and the worker's pause
refresh share ONE full-context tokenization, so the colors cannot flip between them; measured cost at the largest 39 KB
buffers: ~15-35 ms per edit, off the typing path's critical frame), undo/redo restores colors instantly too, and with
the worker unavailable the backdrop still runs fully colored on the sync tokenizer — the highlight worker also ships as
a pre-built static asset so it genuinely runs in the packaged app (the inlined Turbopack worker bootstrap never did),
and **the worker can never run STALE** (the failure mode behind the "CSS inside `<style>` is uncolored in view/edit
mode, colors appear while typing, then vanish again" report): the service worker's static-asset branch is cache-FIRST
and that strategy is only correct for content-hashed `/_next/static` URLs — applied to the stable-named
`/highlight-worker.js` it froze the first copy a browser ever fetched and replayed it on every later build, so an older
profile tokenized with the old grammar set while the app shell ran the new code. `/highlight-worker.js` is now served
NETWORK-FIRST (fresh while online, last-good copy replayed only offline) with a full purge of cached copies on
service-worker activation, and the highlight client itself deletes any cached worker entries from Cache Storage before
the FIRST construction — so even a browser still running the old service worker fetches the current worker from the
server (`html-style-css.spec.ts` pins the user-visible coloring contract in both modes), and the worker builds on the
SAME clean `prismjs/components/prism-core` base the main thread's `refractor/core` singleton uses (the full `prismjs`
entry pre-registers built-in markup/css grammars the worker's own modules then silently skipped — which is exactly how
the CSS inside an HTML `<style>` block used to flip colors on every typing pause) — and the highlight LRU cache is keyed
by a **full-content 64-bit digest** (`ContentHash64` in `lib/highlight-client.ts`, two independent FNV lanes over every
character): the old key (language + length + first/last 64 chars) was NOT content-unique, so any same-length edit in the
middle of a buffer (a replaced character — the most everyday edit there is) hit the PREVIOUS buffer's cache entry and
the worker's pause refresh handed back its token tree, which the backdrop painted VERBATIM — the just-edited line
visibly reverted / the undone "XXX" was back on screen until the next length-changing keystroke re-tokenized (the
second, deeper root cause of both the residual "edited line turns black, then the color comes back" flicker and the "XXX
appears again after Ctrl+Z" sighting; the digest makes distinct buffers map to distinct entries — collision odds for a
realistic editing session are ~K²/2⁶⁴, and the end-to-end no-stale-tree contract is pinned by
`highlight-cache-identity.test.ts`, which drives the REAL worker module in-process through a fake `Worker` and proves
the pre-fix key would have served buffer A's tokens to a different same-length buffer B); the source views' line-number
chips, paddings and theme merge assemble through ONE shared builder (`lib/SourceViewStyle.ts`) so the worker block and
its main-thread fallback stay pixel-identical · the worker's grammar registry is registered in STRICT DEPENDENCY ORDER
(markup → clike → css → the javascript family → yaml → markdown → graphql → the c family → markup-templating → php → the
standalone set) and the main thread's `react-syntax-highlighter` import is the DEEP `prism-light` entry — the root index
pulls the full ~270-grammar `refractor` set onto the shared singleton, and its extras (js-extras, …) mutated our
grammars until the main thread's trees silently diverged from the worker's; both sides now register the SAME grammar
set, and byte-identical worker/main token trees for all 45 language ids are pinned by a 49-test parity suite
(`highlight-worker-parity.test.ts`) — the pre-registry-fix worker actually CRASHED at import (markdown ran before its
markup/yaml dependencies, clike was never registered at all), which silently killed worker highlighting app-wide and
made every view↔edit switch re-tokenize on the main thread; the edit backdrop also MOUNT-SEEDS from the sync tokenizer
now, so entering edit mode paints the colored backdrop on the first frame without a second whole-file
`SyntaxHighlighter` pass · **undo you can trust in BOTH editors** — one shared, unit-tested, provably SEQUENCED history
engine (`lib/editor-undo.ts`) now backs the Python editor and the file viewer alike: every entry is numbered, every
content change records the previous buffer, typing bursts coalesce within a configurable window (one Ctrl+Z reverts a
word, not a letter — the **Grouping timeout** and the **Max history size** are Settings → Editor → Undo history entries
that apply live through the settings event, no reload), structural edits (Enter / paste / format / replace) always start
a fresh group AND close the coalescing window so the typing after an Enter is its own step, programmatic rewrites (AI
edit / completion / spell replace / format) are their own group that invalidates the redo timeline (Ctrl+Shift+Z can
never "restore" content from an abandoned timeline), snapshots record the PRE-edit caret (restored exactly where the
undone group started — captured by the textarea's `beforeinput`, never one keystroke ahead or at the next line's
beginning), caret placements are stale-guarded (your caret wins the moment you type), the history resets on every file
switch so Ctrl+Z can never pull another file's buffer back in, the browser's native undo is fully SEALED (keydown, the
context menu's execCommand fallback and the `beforeinput` historyUndo/historyRedo OS path all route to the engine — an
exhausted stack is a no-op, so hammering Ctrl+Z can never "restore" ancient content or poison the sequenced history),
and the page-level crash-recovery session restore is GATED to editors the user has not touched — the workspace
snapshot's stored unsaved buffer (a 4 s capture) used to materialize on a later render and stomp the LIVE buffer right
after a Ctrl+Z, resurrecting just-removed content and pushing ghost groups onto the history (the "XXX appears again"
report); it now only feeds an untouched editor, and the live session always wins — and every restore (undo/redo pops AND
programmatic rewrites) now writes the textarea's DOM value SYNCHRONOUSLY: the controlled-value commit used to land a
frame or more behind the restore, and a keystroke inside that window inserted into the OLD DOM text, whose onChange then
resurrected the just-undone content over the live buffer (the second half of the "XXX appears again" mechanism — the
editors' DOM was not refreshed even though the view was). Prefer the browser's default undo after all? **Edit ▸ "
Praxam-Managed Undo History"** turns the whole managed stack off (and back on) live — and Edit ▸ Undo / Redo now work
for the file viewer's editor too, not just Python — and the LAST native-undo leak is plugged: the Python editor's
dictionary-add undo branch returned without consuming the keystroke, so the browser's own Ctrl+Z ALSO ran on the
textarea and its native queue (which holds pre-reset states from before a file switch or an edit-mode entry) could still
"restore" ancient content over the live buffer (the file viewer's handler always consumed it; the Python one now does
too) — pinned end-to-end by `editor-undo-quality.spec.ts`'s no-native-undo test and unit-pinned by the literal
reproduction sequence (insert XXX, Ctrl+Z, three fresh edits in three different locations, Ctrl+Z again — the restored
buffer is the pre-last-edit state and XXX never resurfaces, same-length variants included) in `editor-undo.test.ts` ·
ruff lint (disk + live buffer), mypy type-checking with inlays, squiggly diagnostics, quick fixes, fix-all, organize
imports · spell check with 7 dictionaries and a project dictionary · F5-proof session persistence (saved always,
reopened on demand from the welcome card) · a dirty-switch guard that never ghost-prompts ("Unsaved changes in ''" is
gone, and Discard & switch truly discards — buffer, dirty dot and all) — and the same protection now guards LEAVING EDIT
MODE in EVERY language: the multi-language viewer's View button / toolbar Cancel / "Switch To View Mode" context-menu
row all ask through the IDE-styled "Unsaved Changes" dialog first (Keep editing / Switch to view mode), exactly like the
Python editor, and the guard is accurate because the viewer's autosave mirrors the saved text into the view buffer — an
autosaved-and-clean buffer never prompts, and the view after "autosave then switch" shows the saved file instead of the
pre-edit text · 37-language offline formatter engine (prettier/gofmt/rubocop preferred, built-in fallback) — per file
**and** per folder (right-click → Format ▸) · **One Light** as the fresh-default editor code theme.

- **Responsive toolbars** — on small screens the edit-mode cluster (Insert / Save / Cancel) collapses into a single
  "Editing" dropdown in both editors, so the tools never overlap; the bottom-panel Output/Tutor/Profile surfaces are
  auto-width (no horizontal scrollbar — long text wraps, wide grids scroll inside their own containers) and the Tutor's
  memory-model diagram scales to the panel.

### Debugging

Gutter breakpoints + pdb over SSE (locals, stack frames, watches) · time-travel debugger (record once, scrub
stdout/locals/line events backward) · Tutor view (the memory-model diagram with a plain-language narrator) — **both with
a 75–150% zoom ladder and a six-format export family (Markdown / CSV / JSON / styled standalone HTML / PNG image / real
PDF — all reachable from the expanded large-area view too) — and the tutor's DIAGRAM itself is exported: the HTML pins
the memory-model figure at the current step plus a collapsible per-step gallery, the PNG rasterizes it, the PDF embeds
it as a captioned image, the Markdown inlines it, and the page-level export-everything carries the final-state
figure** · line & memory profiling in a persistent **Profile tab** (accumulating run history, previous-run comparison
with faster/slower deltas, share bars, gutter heat, Excel-grade slowest-lines columns — auto-fit + drag-to-resize grips
with persisted manual widths — and the same HTML/PNG/PDF/MD/CSV/JSON export family, plus the expand-to-large-area
control like the Tutor tab; opened automatically by Run ▸ Line & Memory Profile) · pytest with watch mode, Hypothesis
property-based tests, pip-audit scans.

### Navigation & discoverability

⌘K script search + full-text mode · ⌘T project symbols · ⌘R file symbols · ⌘P quick-open · F12 definition · ⇧F12 peek
references · ⌥F7 usages · ⇧F6 rename · Back/Forward history · jump list overlay · bookmarks · TODO scanner · command
palette · in-editor find/replace with regex.

### Run management

Tabbed output panel (Output / Figures / DataFrames / Vars / Coverage / Tests) with baseline-pin +
diff-against-previous · persistent figure gallery · run history with exact rerun context · cached output on re-select ·
background runs with their own sinks · Run Queue with per-run Stop · offline write queue for saves.

### Sharing & export

11 export formats (MD / ipynb / HTML / TXT / JSON / PDF-print / session report / LaTeX / reST / copy-as-MD /
GitHub-ready zip) — and every report format bundles **EVERY bottom-panel tab at once** (Notes, TODOs, Tasks, Variables,
Async, Replay, Tutor, Profile runs — default all on, per-section checkboxes in Settings ▸ Export) · snapshot links that
pack the workspace into the URL hash — published through the IDE-styled share sheet with a bitly-style SHORT link
(`/s/<code>`, server-stored), a where-it-runs line, a QR code built from the short link (scannable on any phone), and
the full self-contained link kept as the offline fallback · the Screenshot Studio (window/code/region… shots, DPI-aware,
PNG/JPEG/WebP) · compress-to-ZIP · snapshot / diff / compare tools.

### Editor building blocks & examples

61-file templates manifest (8 file kinds) · Insert blocks · snippet library (palette + manager + packs) · **3,700
ready-to-run examples** across 27 language groups — Python 2,150, Markdown and Text 150 each, Web 100, every other
group exactly 50 — validated by a
contract test that compiles and executes every body · six project-scaffold blueprints.

### AI integration

OpenAI-compatible chat (Ollama/LM Studio/vLLM/llama.cpp/Z.AI/OpenRouter presets, server-side keyring so keys never touch
localStorage) · ghost-text completion · inline ⌘I chat with diff-apply · Explain/Improve · AI test generation · **Agent
Mode** (multi-file edit plans with per-file approval and drift checks) · AI code review of git diffs · external Ask-AI
endpoints · full sampling controls.

### Focus & ambience

Floating focus timer with presets + session stats · the **ambient mixer**: 121 locally-synthesized sounds in 8
categories, 38 one-click blends, 10 wave styles, master volume — a container-query grid that re-flows instead of
scrolling horizontally at the minimum width, a taller blends region — and **full manual control**: every volume slider
is always adjustable (moving one above zero enables the sound on the spot) and the active blend stays highlighted only
while the mix still matches it exactly, so any manual adjustment deselects it · both panels float non-modally, remember
their position and never trap focus.

### Non-.py studio & workspace power tools

Markdown studio (split editor + GFM preview + outline) — GitHub-grade rendering whose README **badge rows** (shields.io
et al.) load eagerly over a preconnected host, shimmer while they stream and fall back to a text pill when offline, so a
badge never renders as a blank gap · notebook view with a persistent kernel · editable CSV grids with a safe formula
engine · pandas sheet save-back · DuckDB + SQLite workbenches (ER diagrams, ORM export, one-click `pip install` cards
for missing packages) · API client (`.http`) · JSON inspector with JSONPath and record-stream parsing (`.jsonl` /
`.ndjson` — both one-record-per-line AND pretty-printed multi-line records) · hex editor · log viewer · PDF toolbar ·
media studios (image/audio/video/PDF — 615 offline Developer Toolbox tools in all) · dependency manager + env sync ·
task runner · AST explorer · bytecode inspector · docstring studio · transform pipeline · chart preview (39 SVG chart
types) · scaffold dialog.

### Polish & accessibility

50 interface themes · EN + AR (RTL) interface language · high contrast, large text, dyslexia-friendly, color-blind
palettes, reduce motion, screen reader mode, focus rings, sticky cursor, shortcut hints, wrap Tab navigation — applied
pre-paint with no flash · **every modal opens centered** (shadcn dialogs via CSS; floating tool windows like the
Developer Toolbox re-land in the true horizontal + vertical center on every open — size persisted, drag within the
session) · the bottom dock's vertical tab rail keeps a thin styled scrollbar whenever its tab column overflows ·
drag/float/resize dialogs with persisted geometry · legacy-browser gate.

### Performance & resilience

Web-worker tokenization (96-entry LRU + fallback) · progressive 200-line chunk rendering · click-time prefetching ·
`praxam:*` event bus + ref-backed fast state · per-panel error boundaries (a crashing panel never takes the IDE down) ·
offline app shell + write queue · performance HUD (FPS, keystroke→paint, SSE throughput) · warning-budget and file-size
ratchets.

### Language intelligence (Python)

Pyright sidecar (F12 / hovers / ⇧F12 / F2-rename / live diagnostics, crash-budgeted with a full fallback ladder) ·
ruff + mypy + docstring coverage · AST explorer · bytecode disasm · refactor palette (8 AST transforms) · rename with
symbol-aware previews · the persistent console with magics and a live variable explorer · completions with auto-import ·
signature help.

### Collaboration & Git

Live collaboration as a **true remote-desktop-style remote display** — the owner's actually running application is
captured as a live stream of frames and rendered inside every guest's own draggable popup, and the guests' clicks and
keys are mapped back and injected into the owner's live DOM (the next frames carry the change to everyone). **The guest
never runs a local instance of the project** — their whole world is the thin `/join` page (invite links point there; the
invite QR opens it on a phone) and the popup it mounts. **Two capture engines**, switchable live from the session card:
**DOM frames** (the default — the app shell serialized to a self-contained SVG on every visual change: vector-sharp at
any zoom, works everywhere, zero traffic while idle) and **screen video** (a WebRTC screen capture of the app window
rasterized to pixel frames at a capped fps — the desktop build auto-picks its own window through its display-media
handler). **Interaction modes** (Settings → Collaboration + the Create dialog; switchable live by the host):
**Mirror** — one broadcast stream, every guest sees the exact same frames and the popups share one zoom level;
**Individual** — the same stream, but each guest's popup keeps fully independent viewport controls (zoom / pan / fit,
local-only) while actions still execute on the owner. **Multi-collaborator popups** — every guest gets their own
draggable, resizable, minimizable, maximizable window with per-room geometry; the host sees each acting guest as a
colored **ghost cursor** over their own screen, and every frame carries the owner's cursor position so popups paint it
live. **Input mapping & injection** — popup coordinates map through the viewport transform into the frame's space, the
host resolves the element under the point and injects a full event sequence (focus management, manual scrolling of the
nearest scrollable ancestor, the value-setter path for text); a read-only room refuses guest input at the relay (the
popup shows the view-only badge). **The session card** carries the roster, the room code, the door password
(rotation-aware, with copy buttons), the invite link + **QR**, the live mode + engine switches, the action feed ("opened
the File menu", "clicked", "pressed Enter") and the read-only story — and the door diagnostics (waiting-for-host / wrong
password / session full / unreachable) each get their honest card on the join page. **AES-GCM sealed** frames + input
ops (a per-room session secret from the hello frame; a v0 keystream fallback for plain-HTTP LAN origins), a door
**password** verified on every connect and action (with optional automatic rotation), and **Use device public IP**
hosting with a **Test** reachability probe that says up front whether guests can actually reach that address (NAT /
firewall / port-forwarding verdict + the tunnel recommendation); copying an invite whose origin is still loopback or a
private LAN address warns with the same tunnel/external-host guidance · the full git suite: status badges, stage +
commit, history + patches, branches, stashes, per-file diffs with gutter markers, blame gutter,
push/pull/merge/rebase/clone escape hatch, the editable diff view, AI review, and a merge editor.

### Data & web workbenches

Data file gallery + text/binary previews · sheet previews (xlsx/parquet/feather) · editable grids with column-stat
bands · SQLite + DuckDB SQL · chart preview · transform pipeline (**auto-height** — the dialog grows with its content,
no dead space below a short table) · live HTML preview with a console pipe + device presets · the server fetch relay ·
run-figure serving · **the file viewer's HTML preview captures linked stylesheets** —
`<link href="styles.css" rel="stylesheet">` is resolved against the file's folder, fetched and inlined into the
sandboxed preview, with relative media/script URLs rewritten to the file API · **SQLite GUI CRUD** — the workbench's
Data view edits cells inline, adds/deletes rows and saves the diff as real SQL through the write-mode connection; the
DDL toggle and the `.db` viewer's Schema SQL tab surface every `CREATE` statement; per-table Browse buttons jump
straight into the data grid · **the visual Schema edit view** — create / rename / drop tables and add / rename / drop
columns with PK toggles, ENGINE-MATCHED type dropdowns and `table.column` foreign keys, compiled to real
`CREATE TABLE` / `ALTER TABLE` DDL through the same write-mode connection; the type lists are keyed to the DETECTED
engine and version (the schema API reports `sqlite3.sqlite_version`; STRICT types appear on 3.37+, a DuckDB catalog is
wired for the analytical engine, and a Custom… escape hatch accepts any affinity spelling), the workbench header and
schema editor carry a live "SQLite x.y.z" engine badge, and every save broadcasts the mutation so the schema tree,
diagram, Data grid and inline viewer tabs all refresh (mutations with `RETURNING` refresh every surface too, and the
workbench listens for external mutations of its file — all tabs refresh on a save from any surface) · **an Edit database
button on every `.db` header** — opens the workbench straight in WRITE mode on the visual schema editor (the databases
are editable in both worlds: the GUI editors and free SQL), with styled tooltips on the workbench's controls and
shape-matched skeletons while any schema loads · **one header per `.db` file** — the stacked duplicate name/subtitle
rows are merged into a single header (Database glyph, file name, the "N tables, M views, K relations, ~R rows" summary,
with Refresh schema + SQL Workbench beside the zoom) · **ORM model generation in six flavors** — SQLAlchemy, Django,
Prisma, **Eloquent (Laravel)**, TypeORM and GORM, generated client-side from any `.sql` DDL or live `.db` schema · **the
JSON inspector gained Collapse all / Expand all** alongside JSONPath queries, leaf editing and format/minify · **the
Data ▸ tools are context-aware** — Chart Preview, Transform Pipeline and Profile This File enable only when the file
they operate on is actually active (a text CSV / TSV table for the chart + pipeline, a table viewer for the stats band),
the navbar chart button follows the same gate, and a stale invocation exits silently instead of firing the irrelevant
"needs a CSV or TSV file open" warning while you are working on a spreadsheet or a database.

### Extensions & platform

Permission-scoped, Worker-sandboxed mini-plugins under a top-level **Extensions** menu with six destinations ordered by
the plugin lifecycle (Manage Extensions — the built-ins; the Examples Gallery with 12 installable example plugins whose
card buttons flip **Install ↔ Uninstall** with the state; **Installed Plugins** — your own manifests on their own tab,
with the install box, uninstall and a live count badge; the 7-step Plugin Tutor; Verify Plugin — per-check manifest
validation without installing; Test Plugin I/O — a live sandbox console with a test document + selection override where
you run commands and watch notifications, status bar, logs and storage). Below a divider the menu lists your **installed
plugins live** — one item per contributed command, and clicking one RUNS it right there (Lorem Ipsum inserts its three
paragraphs at the caret; **the insert contract**: `editor.insertText` lands at the caret (a selection is replaced), with
the end-of-buffer landing only when no editor is open; **any text file counts as the editor** — txt, c, md, even an
unsaved draft — and insert-happy plugins ask `praxam.hasActiveEditor()` first, so Say hello greets without nagging; with
NOTHING open an insert lands in a fresh untitled draft seeded with the text — insert plugins no longer need a pre-opened
editor) and a manager UI — **installable plugins** (install from a picked `.json` file, pasted JSON or the template
prefill; manifests are validated before anything is stored or executed, then started in their sandboxed worker the
moment the install lands; uninstall purges; re-installing an id replaces it) · PWA install · Docker/compose/Caddy
deployment · optional bearer-token auth + 3-class rate limiting · security headers on every route · the standalone
build · **default port 3333** with automatic +1 incrementing until a port is free (the footer shows the port actually in
use) · **update checks** — the app polls the GitHub releases through a server-side proxy and reminds on startup /
daily / weekly with per-version skip (Settings → Advanced, Help ▸ Check for Updates…) · the **desktop app runs under
`sudo` on Ubuntu** without Chromium's no-sandbox abort (the switch is applied automatically for elevated launches; a
normal user remains the supported setup) and **asks "Are you sure you want to exit Praxam?"** before closing · the
splash crossfades into the app (the splash logo animates in, the main window shows before the splash fades out, and the
boot loader rises in without the zoom — one continuous motion, no logo-swap flash) · **run output is sanitized** — every
non-SGR escape sequence (OSC hyperlinks, CSI modes, stray control bytes) is stripped before rendering, so hostile or
colorized output can never corrupt the IDE's DOM, the run-output cache trims each cached run to 100 KB with a parsed
in-memory cache, and the shared render ceiling (`output-caps`) bounds every OTHER output surface — console entries (500
KB), batch-runner panes (100 KB) and notebook cell outputs (500 KB), each with a visible “… N earlier characters hidden”
marker — so huge outputs never stall the explorer anywhere (collapse/expand keeps responding, pinned under CPU
throttle) · the **settings dialog reopens on your last visited tab** · **menu tooltips can be switched off** (Settings →
Nav) for clean, tooltip-free menus · the **performance HUD is draggable** (viewport-clamped, position persisted).

### Public website

- **Public website** — the landing page with the live read-only demo at `/`, the tour, download hub, templates gallery,
  extensions gallery, collaboration explainer, release notes feed (RSS), architecture & safety, privacy, accessibility
  and security pages, and the per-feature SEO pages.
- **GitHub Pages site** — the repository's Pages site is the SAME SITE the local server serves, automatically
  deployed: [`gh-pages.yml`](https://github.com/HossamBalaha/Praxam/blob/main/.github/workflows/gh-pages.yml) runs [
  `build-site-export.mjs`](https://github.com/HossamBalaha/Praxam/blob/main/scripts/build-site-export.mjs) — a static
  export of the real Next.js marketing pages with the repo name as the basePath — validates the bundle ([
  `check-gh-pages.mjs`](https://github.com/HossamBalaha/Praxam/blob/main/scripts/check-gh-pages.mjs)) and publishes it
  on every push to `main` that touches the site, on every published release and on a manual dispatch (enable once:
Settings → Pages → Source: GitHub Actions). The IDE itself cannot run on static
  hosting (every run is a localhost API call), so `/ide/` on the Pages host is a static signpost pointing at
  the [released IDE](https://github.com/HossamBalaha/Praxam/releases) and the docs; the repository and the Pages site
  coexist, neither replacing the other.

## Capability matrix

| Area          | Highlights                                                                                 | Entry points                              |
|---------------|--------------------------------------------------------------------------------------------|-------------------------------------------|
| Editor        | 30 languages, LSP hover/definition/rename, rainbow brackets, minimap, vim mode            | `src/components/code-viewer.tsx`          |
| Execution     | Python first-class (venv + pip), Node/C/C++/Go/Rust via tasks, run queue with per-run stop | `/api/run`, Run menu                      |
| Data          | CSV/TSV grid editor, DuckDB + SQLite workbenches, data profiler                            | `src/components/duckdb-workbench.tsx`     |
| Collaboration | Remote display (DOM frames + screen video), guest input injection, door-password rooms     | `src/components/collab-session.tsx`       |
| AI            | Chat with @-mentions, completions, test generation, review                                 | `/api/ai-*`                               |
| Desktop       | Electron shell, NSIS basic/advanced installer, first-run port prompt                       | `electron-main.js`, `build/installer.nsh` |

```mermaid
flowchart TD
  A[Praxam app] --> B[Browser / desktop]
  B --> C[Next.js server]
  C --> D[Execution APIs]
  C --> E[Collab relay]
  C --> F[LSP sidecars]
  B --> G[Editor + panels]
```
