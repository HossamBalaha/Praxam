# Changelog

All notable changes to **Praxam** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com), and this project adheres
to [Semantic Versioning](https://semver.org).

## [0.3.0] - 2026-12-06

### Added

- **The collaboration remodel and remote-display layer**: Guests now work in their own independent, draggable, resizable
  popup window over the owner's screen. The host can switch live between **Mirror mode** (broadcast, where all
  participants see and interact with the same view) and **Individual mode** (independent viewports, where actions
  execute on the host but view state is per-guest). The session bar and card show the live mode, and peer carets/flags
  render in both view and edit modes.
- **View/frame transfer and input mapping**: The host captures its running application and streams it via **DOM frames**
  (serialized app shell, CSS inlined with caching, raw-DEFLATE compressed) or **screen video** (WebRTC rasterized to
  JPEG). Guest clicks, scrolls, and keystrokes are mapped, relayed (AES-GCM sealed), validated, and injected into the
  host's live DOM.
- **The thin `/join` guest page and guest popup**: Invite links and QR codes point to a lightweight `/join?collab=…`
  page that never boots the full IDE. Guests get a draggable, minimizable, maximizable remote-display window with
  fit/zoom/pan controls, Interact/Pan-view tools, and engine/fps/participant readouts.
- **Multi-collaborator support and live session hosting**: Multiple guests connect simultaneously. The collaboration
  relay now supports door passwords (verified on every SSE connect and POST), AES-GCM encryption of all operation
  payloads, and automatic password rotation. External hosting is supported via tunnel/reverse proxy configurations.
- **Session Replay Studio and persistent Live activity feed**: Record any live session as an encrypted event log
  (local + peer actions, edits, carets, terminal output), replay with timeline scrubbing, and export. The session card
  keeps the last 24 mirrored actions for two minutes with per-peer colors.
- **State synchronization and UI-action mirroring**: Menu clicks, view ⇄ edit mode flips, live edits in edit-mode
  viewers, and horizontal/vertical scroll mirroring now replicate in real time across all connected windows. UI actions
  mirror on every peer's screen via a validated `uiaction` presence kind.
- **Terminal output mirroring and follow mode**: Terminal output relays to the room under a peer banner. A joiner's
  editor can now follow the presenter, opening the same file and jumping to the line when the host switches files or
  moves their caret.
- **Create Session / Join Session dialogs with participant caps**: The Collaborate menu now features dedicated dialogs
  for creating and joining sessions, including a live probe (`GET /api/collab?probe=1`) that reports unknown rooms,
  wrong passwords, or session capacity before connecting.
- **A dedicated top-level Extensions menu and five-tab Extensions center**: Extensions moved to a top-level menu. The
  center includes **Manage** (built-ins + installed), **Examples Gallery** (12 functional example plugins), **Plugin
  Tutor** (7-step in-app walkthrough), **Verify Plugin** (field-by-field manifest report), and **Test Plugin I/O** (live
  sandbox console).
- **Installable plugins and snippet marketplace**: Plugins are JSON manifests with worker-side JavaScript, validated
  before execution. The Snippet Manager gained a Marketplace tab, cross-device AES-GCM-sealed sync, and a
  Snippet-to-Extension Promoter.
- **Visual schema editor and GUI CRUD for SQLite databases**: Create, rename, or drop tables and columns in a
  form-driven editor, compiled to real DDL. The workbench gained a Data view for inline cell editing, add/delete rows,
  and "Empty = NULL" toggles, plus Schema SQL (DDL) surfaces.
- **Eloquent, TypeORM, and GORM ORM model generation**: The flavor selector now offers six flavors (SQLAlchemy, Django,
  Prisma, Eloquent, TypeORM, GORM) for generating ORM models from schema.
- **Six new tools**: Semantic Snippet Search (matching by code shape), Git Graph View (visual DAG of repository
  history), Smart Paste (context-aware clipboard conversion), Project Health Score (test coverage, TODO density,
  dependency staleness), Voice Transcripts (opt-in local speech-to-text), and Run Diff Timeline (side-by-side comparison
  of the last ten runs).
- **The public website and GitHub Pages deployment**: A marketing front page at `/` with a live, read-only editor demo,
  and the IDE moved to `/ide`. Includes `/tour`, `/download`, `/templates`, `/extensions`, `/collaboration`,
  `/release-notes` (RSS-enabled), `/architecture`, `/privacy`, `/accessibility`, and `/security`. Automatically deployed
  via GitHub Actions.
- **ReadTheDocs documentation**: A full Sphinx site under `docs/` rendered with Furo theme, covering every feature,
  guide, settings, shortcuts, and developer guide, with zero warnings.
- **Bitly-style SHORT links for Publish Snapshot**: The share sheet's primary link is a short
  `<origin>/s/<8-char code>`, stored on the machine's Praxam server, with a scannable QR code built from the short link.
- **Ambient mixer expansion and sound waves**: 38 one-click real-world blends, 121 synthesized sounds, and 10 selectable
  live sound-wave canvas styles (Bars, Wave, Mirror, Bubbles, Radar, Ribbon, Dots, Tunnel, Sunburst, Equalizer mirror).
  The mixer can minimize to the wave bar alone.
- **Update checks with reminders**: Server-side proxy to GitHub Releases API, comparing against the build's version,
  with startup reminders and skip actions.
- **HTML previews capturing linked stylesheets**: `<link>` tags in sandboxed srcDoc previews are resolved, fetched, and
  inlined as `<style>` blocks, with relative URLs rewritten.
- **Explorer Advanced Search and "Browse data" buttons**: A draggable popup for advanced filtering (name, extension,
  description/tags, case-sensitivity). Every table card in the `.db` viewer opens the workbench straight on that table's
  Data view.
- **"Use device public IP" for collaboration invites**: One-click fill of `http://<public-ip>:<port>` resolved
  server-side, with an AES-GCM encrypted session badge.
- **Draggable PERF HUD and resizable ambient mixer**: The performance overlay and floating mixer can now be
  dragged/resized by edge/corner grips, with Free ⇄ 1:1 ratio toggles and persisted sizes.
- **"Reopen the last project on launch" and "Examples open mode"**: Defaults to restoring the last session on clean
  launch. Examples can now open as unsaved in-memory drafts when no project is loaded, or save straight into the project
  folder.
- **Python environment discovery for Ubuntu/Linux and "Locate venv…" browser**: Expanded scanning for conda, micromamba,
  system binaries, and project-local venvs, plus a server-side folder picker with a validating probe route.
- **Session restore modes and Run output sharing**: "Restore automatically" is the new default. Finished run labels and
  output tails ride the terminal mirror so every connected window sees execution results.
- **Live mouse pointers and remote cursors**: Peers in an open file render their colored caret + name flag. A master
  switch toggles remote cursors for behind-the-scenes sessions.
- **The two-minute tour rebuilt**: Advanced miniatures for Explorer, editor, structured Output, collab scene, and share
  scene, with autoplay, speed control, direction-aware slide-ins, and per-step keyboard-shortcut chips.
- **Git availability gating and Project Health recheck explained**: Git menu actions are disabled with honest tooltips
  when no repository is present. The Recheck control now carries a full tooltip and helper line explaining its function.
- **Collapse all / Expand all in the JSON inspector**: One click folds or unfolds every object and array in the tree.
- **`DISCLAIMER.md` and `IP_NOTICE.md`**: Added liability, local-execution risk, data privacy, AI-content, and domain
  disclaimers, plus an Intellectual Property & Ideas Protection Notice detailing the two-layer model (open code,
  reserved ideas).
- **New unit suites**: Extensive new tests for remote-display, collab-modes, session-replay, snapshot-store, ORM
  flavors, update-check, html-preview-doc, and more, bringing the total to over 2,200 passing tests.

### Changed

- **The collaboration remodel — a true remote-desktop-style remote display**: The previous state-synchronization logic
  (buffer mirroring, terminal sharing, structured view-sync actions) was discarded entirely in favor of view/frame
  transfer and input mapping.
- **Stream-quality control end to end**: The guest popup gained a **Stream** menu (resolution, fps, quality tier) whose
  requests ride the relay's validated presence to the host. The host merges defaults with every active guest ask,
  retuning the live engines on the next tick.
- **The join door is now visibly gated**: A `/join?collab=…` visit no longer silently auto-tries the room code; the
  entry card shows with a required door-password/key field. Guest connections can no longer create rooms or steal
  hostship.
- **Popup auto-fit and DOM-frame fidelity**: Maximizing, restoring, or minimizing the guest popup re-fits its viewport.
  DOM frames no longer degrade to gray boxes; live `<canvas>` is snapshotted, `<video>` elements ride their current
  frame, live form state is mirrored, and scrolled regions are reproduced at the exact scroll offset.
- **Docs version auto-sync**: `docs/conf.py` now reads `package.json` at build time, ensuring the published docs always
  show the pushed release's version, preventing drift.
- **DOM-frame fidelity, round two**: The capture root is now the whole `document.body`, streaming body-level portal
  overlays. The frame wrapper carries `<html>`/body theme classes, so dark-mode frames finally render dark, and inert
  payloads are hollowed out.
- **The join door's rejoin timing**: A remembered door only slips straight back in when written within the last 90
  seconds. Revisiting later shows the door card with a "remembered from your last visit" hint.
- **The settings dialog's vertical rail auto-fits and source surfaces wrap**: The sidebar width hugs the widest tab name
  with real breathing room. Source badges and toast paths wrap instead of truncating.
- **The double-mouse echo and owner-cursor echo closed**: Host-side session elements are marked `data-collab-chrome` and
  stripped at capture time. Injected events are ignored by the tracker, so the painted owner's cursor is genuinely the
  owner's hand.
- **The DOM engine's per-capture walk cost halved**: Form-state mirror and scroll-offset emulation now share one
  parallel walk, halving the walk cost.
- **The download page's version auto-tracks the release**: `docs/conf.py` exposes the package.json version as a MyST
  substitution, generating artifact names at docs build time.
- **Trademark-safe wording, project-wide**: Third-party remote-desktop vendors previously name-dropped are replaced by
  generic descriptive terms.
- **The Intellectual Property & Ideas Protection Notice is now a documentation page**: Summarizes the repository's
  `IP_NOTICE.md` and points at every project legal and community file.
- **Popup frames no longer flash between updates**: Incoming frames are preloaded offscreen and only take the screen
  once decoded (committed-frame double buffer), eliminating the blank flash.
- **The stream is bounded-latency end to end**: Host frame POSTs are awaited and ride the ship gate, preventing
  unbounded pile-up. The relay skips frames for guests whose SSE pipe is draining, keeping the stream near-live.
- **Deep-shelled screens keep their mirroring**: The form-state + scroll-offset repair walk cap is raised to 24,000
  elements, ensuring real workspaces fit comfortably.
- **DOM frames ship on a CSS channel**: The stylesheet text rides only frames where it changed, dropping the wire
  payload of a steady-state DOM frame from "whole app CSS + DOM" to "DOM only".
- **The stream's round-trip ceiling is doubled**: The host's frame POST pipeline is now two deep, doubling the ceiling
  and preventing stale state.
- **Saner Auto defaults for the screen engine**: Auto frame rate resolves to 10 fps and Auto resolution caps at 1280 px,
  preventing heavy 1920-px JPEGs on the whole session.
- **Intellectual property made explicit**: The new `IP_NOTICE.md` states the two-layer model (open code under CC BY-NC
  4.0, reserved ideas) with express patent reservation and trademark rules.
- **Retired with the state-sync era**: Spatial voice channel signaling, editor-side peer cursor overlays,
  follow/auto-follow, scroll mirroring, and buffer/terminal sync were retired as the IDE page lost ~1,200 lines of
  state-sync wiring.
- **Support the project — the coffee QR**: Help ▸ Support The Project opens a dialog with a phone-scannable coffee QR
  beside the link.
- **The release workflow guide**: Documented the full path from local gate through version-bump consistency,
  annotated-tag CI trigger, manual Windows build chain, and GitHub Actions housekeeping.
- **Clean project launch and "Reopen last session"**: The app opens on the welcome screen on every launch, with a
  one-click "Reopen last session" button restoring tabs, active file, split panes, and caret.
- **Font ligatures off by default**: A fresh install now renders plain ASCII operators, with a one-time settings schema
  migration flipping returning installs.
- **Live Focus menu session controls**: "Start Countdown" shows the armed clock and disables itself while counting.
- **Dependency Manager spacing pass and Explorer scroll smoothness**: Vertical rhythm tightened, overscan hysteresis
  widened, and per-row hover repaints removed.
- **Line and Memory Profile tab**: Opens and auto-switches to a new persistent Profile bottom-panel tab, accumulating
  runs into session history.
- **Installer upgrade announcements and App-styled Run All confirmation**: Windows installer detects existing
  installations; browser-default confirmation replaced by standard AlertDialog.
- **"Show full code" default and Default themes**: Long files now open expanded. Code editor defaults to One Light,
  run-output to Daylight.
- **Unified diff Git-style patch view and CSS view/edit mode lag elimination**: `.diff`/`.patch` files open in Git-style
  patch view. View renders through the same worker-backed pipeline as the Python editor.
- **Mode-switch project hygiene and `prismLanguageFor` relocation**: `CodeViewSurface` extracted, shared source-view
  style pair moved to `lib/SourceViewStyle.ts`, and kind-to-Prism grammar map relocated.
- **Unsaved edit protection in non-Python languages and Redundant file-name bar removal**: Leaving edit mode with
  unsaved edits asks first via AlertDialog. Symbol-path breadcrumbs bar removed.
- **About The Author update**: Re-rendered from the current portfolio with updated degree names, citation metrics,
  awards, and publication details.

### Fixed

- **Collaboration and Session Sync**: Two tabs of one browser never mirrored each other (per-tab identity), ghost-room
  trap in Join dialog, host's guest permission enforced backwards, snapshot restore failure, refresh with live session
  keeps full state, public collaboration links "no access" fixed (token wall exemption, guest diagnosis, SSE buffering),
  "Only the cursor is synced" closed via two-envelope crypto scheme, collab e2e specs hardened for dev-mode timing.
- **UI and Layout Polish**: Clicking a folder no longer opens its first file, console scrollback adoption race and
  marker accumulation, "Nothing publishable in that folder" fixed, path traversal in local-history API and drive-by CSRF
  fixed, deployment defaults secured, dead menu-mirror close frames and duplicated error boundary removed, documentation
  set consolidated, Explorer folders collapse/expand during search, refresh/relaunch no longer loses DEFAULT project,
  long-output run no longer freezes Explorer, `?project=default` launch no longer loses project, skeleton loading across
  popup surfaces, Explorer search filter showed every file fixed, Extensions center tabs vertical scrollbar added, open
  menu unreachable under floating widget fixed, settings search results now actually open the setting, desktop splash
  "logo swap" lag fixed, SQLite `RETURNING` mutations cross-surface refresh fixed, refresh with no project open no
  longer loads default project, ambient mixer wave-style menu rendered behind panel fixed, hydration failure on
  production boot fixed, Run All left Output panel collapsed fixed, floating windows opened below true center fixed,
  Output DOM corruption/dead fold toggles fixed, ambient mixer froze while Settings open fixed, File ▸ Open Project MRU
  pollution fixed, scheme-less IP external hosts forced `https://` fixed, menubar clipped right-side menus on narrow
  screens fixed, Project Health recheck button overlap fixed, AI test preview double vertical scrollbar fixed, Tests
  panel nested failure-message scrollbar fixed.
- **Editor and Code Handling**: `.exe` fixture removed, `NameError` in LongModule.py fixed, Say hello / Lorem Ipsum
  inserts with txt/C file open fixed, multiple Ctrl+Z "XXX" hallucination and undo history corruption resolved (session
  restore stomping, DOM value desync, native-undo leaks, coalescing window/caret placement, highlight LRU cache key
  collision), HTML/CSS edit-mode flicker and coloring persistence fixed (worker crash, divergent Prism cores, sync
  tokenizer ceiling, stale service worker caching), pretty-printed `.jsonl` files fixed, settings toggles not reaching
  open files fixed, caret-placement race scrambling fast typing fixed, tutor/time-travel export in expanded view fixed,
  project settings resurrecting unticked export sections fixed, long file names cut in headers fixed, installer upgrade
  notice missing fixed, Scheduled Runs "last: OK" never showing fixed, unknown-source download guidance added, Explorer
  scroll lag fixed, menu-bar "Run All In Folder" event leak fixed, dismissed Run All dialog reopening fixed, "No
  subfolders here" vertical centering fixed, restored UI components, Editor Enter misplaced code fixed, "Discard and
  switch" re-prompting fixed, ghost "Unsaved changes" modal fixed, tab session and workspace layout key collision fixed,
  Run All output not refreshed/available fixed, README Electron badge broken image fixed, fit-content floating windows
  positioning fixed, modals re-opening off-center fixed, bottom dock rail scrollbar fixed, footer status chips
  flickering fixed, DuckDB Workbench silent no-op fixed, "Close Anyway" button styling fixed, Line and Memory Profile
  multi-second void fixed, three shipped example programs broken code fixed, menu tooltips on disabled items fixed,
  edit-mode spell zigzags alignment fixed, capability-gated menu item tooltips fixed, view-mode and edit-mode base color
  fixed, view-mode zigzags offset fixed.

### Housekeeping

- **No versioning outside the canonical places**: Every revision-artifact marker was rewritten as a content description.
  Artifact-named e2e scratch files were renamed, and batch-numbered specs were consolidated. Version strings now live
  only in CHANGELOG.md, package.json, CITATION.cff, and the docs.
- **Version bumped to 0.3.0**: Across `package.json`, `CITATION.cff`, and the example template badge. `APP_VERSION` is
  injected from package.json at build time. No `[Unreleased]` section remains.
- **The desktop app now ASKS before exiting**: The window's close event is intercepted with an app-styled dialog.
- **Unit suites grew**: To 137 files / 2,291 tests, pinning plugin-manifest validation, terminal sanitization, output
  caps, and more.
- **The `python_scripts/README/` folder was dissolved**: Folded into the docs, and every Markdown file was normalized to
  single-line paragraphs.
- **Docs reference set CONSOLIDATED**: Root `READMEs/` and `docs/READMEs/` mirrors removed. `docs/reference/` is the
  single source. `mkdocs.yml` removed.
- **Docs: one home, no duplicated mirrors**: Root `ARCHITECTURE.md` and `SECURITY.md` copies removed.
  `docs/changelog.md` became a MyST `{include}` of the root `CHANGELOG.md`.
- **The Collaborate menu was extracted**: To keep `menu-bar.tsx` under the lint line budget.
- **The e2e suite grew**: To 35 specs / 112+ tests, pinning long-module tree toggles, heavy-console caps, Extensions
  card flips, and UI-flow project restores.
- **Developer Experience and Lint Budget**: Lint warning budget ratcheted to 0. Unused variables, dead code, and
  incomplete dependency arrays cleaned up.
- **Test Runner Compatibility**: Unit suite is runner-agnostic, passing under both `vitest run` and `bun test`.
- **Typecheck and Snapshot Hygiene**: `bun run check` is immune to local snapshot folders. Typecheck failures resolved.
- **Test Suite Naming and Documentation**: Versioned file names renamed to content-based names. Residual version tags
  scrubbed.
- **Docs admonition pass for the Furo build**: Legacy mkdocs-style blocks converted to proper MyST directives.
- **The IDE route moved from `/` to `/ide/`**: PWA `start_url`, service worker, sitemap, and e2e paths follow it.
- **Lint budgets**: Raised for `page.tsx`, `file-viewer.tsx`, and `menu-bar.tsx` with documented growth notes.
- **New unit tests**: Added for caret-insert, api-guard-collab-exempt, collab crypto envelopes, shape search, smart
  paste, health pillars, voice-transcript smoothing, run-diff LCS, and more.
- **Docs (ReadTheDocs)**: New pages added for download, collaboration, templates, privacy, safety, and accessibility.
  `sphinx -W` build is green.
- **One version, one place**: Every in-flight 0.3.x bump folded back. No version strings exist in the e2e suite.
- **Markdown files keep natural wrapping**: Audited for no arbitrary hard line breaks.
- **The documentation set redesigned**: As one exhaustive, merged Furo site with TL;DR admonitions, exhaustive
  settings/shortcuts/menu references, and zero warnings.

## [0.2.0] - 2026-11-30

### Added

- **`e2e/remaining-issues-2.spec.ts`**: The 6-test regression suite for the remaining-issues round 2. This includes the
  XXX scenario on a CSS file, rapid Ctrl+Z presses walking the sequenced history, a LIVE worker-asset probe, the
  keystroke-frame color assertion, the view-mode-switch guard dialog flow, and the view-to-edit switch latency
  measurements.
- **`src/lib/__tests__/highlight-worker-parity.test.ts`**: The 49-test worker and main grammar-parity suite. It verifies
  the worker module loads correctly, the clike-based family tokenizes with keyword branches, the HTML `<style>` embed
  runs, and the worker's serialized token trees are byte-identical to the main-thread singleton's for all 45 language
  IDs.
- **`e2e/remaining-issues.spec.ts`**: The 5-test regression suite for this round. It covers the gated session-restore
  scenario, the long-session variant, the `<style>`-block color persistence, the mid-file color persistence, and the
  frame-accurate rAF flicker sweep.
- **IDE-managed undo history**: The IDE's own undo history is now an explicit Edit-menu option named "Praxis-Managed
  Undo History". The shared sequenced `EditorUndoHistory` engine owns Ctrl+Z, Ctrl+Shift+Z, and Ctrl+Y in both editors,
  keeping the browser's native textarea undo queue sealed. The choice persists in settings via the `editorUndoHistory`
  key and applies live.
- **Cross-editor Undo and Redo**: Edit ▸ Undo and Redo now serve both editors. The click routes by file kind in the
  page, dispatching new `praxis:file-viewer-undo` and `praxis:file-viewer-redo` events for non-Python files.
- **One-click package installation**: One-click "Install" buttons are now placed next to every missing-package copy
  command. The DuckDB workbench and hypothesis workbench missing-package cards now carry the `PipInstallButton`, running
  `pip install` into the selected Python environment.
- **`.ndjson` file support**: `.ndjson` files now open in the JSON inspector. The canonical NDJSON extension is
  classified as a `json` kind and joins `.jsonl` in the data-file browser.
- **`?project=default` URL launch parameter**: This parameter starts the app with the active project's tree already
  loaded. The e2e suite and desktop shortcuts use it to open Praxis pre-loaded.
- **Editing round regression suites**: Two new regression suites pin the editing round's fixes.
  `e2e/editor-undo-quality.spec.ts` contains four production probes against the FileViewer editor.
  `src/lib/__tests__/settings-ligature-migration.test.ts` contains five cases pinning the extracted-pure
  `migrateSettingsBlob`.
- **Step-through tutor diagram export**: The Step-through tutor's memory-model diagram is now exported. The pure diagram
  pipeline moved to `src/lib/tutor-diagram.ts` and gained `diagramToSvg`, a standalone-SVG serializer of the same layout
  the panel renders.
- **`tokenizeSyncMain` function**: Main-thread synchronous Prism tokenization through the refractor core singleton is
  now available in `src/lib/highlight-client.ts`. This serves as the foundation of the persistent-colors edit backdrop.
- **"Export EVERYTHING at once"**: Every report export now bundles every bottom-panel tab, not just the source and
  stdout. The bundle is configurable in the new Settings ▸ Export tab with eleven checkboxes, all ticked by default.
- **Tutor and Time-travel debugger exports**: Both run modes gained styled HTML, PNG image, and real PDF exports. The
  Profile tab's export menu carries the same HTML, PNG, and PDF family.
- **Excel-grade slowest-lines columns**: The Profile tab's slowest-lines table auto-fits every column to its actual cell
  content. Every column border carries a drag-to-resize grip, and manually dragged widths persist at
  `praxis.profileColWidths.v1`.
- **Line and Memory Profile advanced report**: The new Profile tab is a real profiler surface featuring summary chips, a
  slowest-lines table with proportional share bars, the tracemalloc per-function table, and a comparison against the
  previous run.
- **Zoom and export in run modes**: Both run modes gained an advanced zoom ladder scaling the whole body. Both also
  gained the Output panel's export family, built by the pure, unit-tested `src/lib/trace-export.ts`.
- **Scheduled Runs round 2**: Every schedule can now fire only on chosen weekdays. Each row shows a recent-runs popover,
  schedules can be duplicated, the whole set exports and imports as JSON, long lists get a filter box, and Pause all and
  Resume all act on the whole set.
- **Run All background indicator**: A clickable "Run All" chip in the status bar carries a live finished and total
  counter while a "Run All In Folder" batch runs. It reopens the live batch dialog on click.
- **Comment continuation on Enter**: Pressing Enter inside a line comment starts the next line with the same comment
  token at the same indentation. Single-caret and multi-caret Enter paths share the pure, unit-tested
  `commentContinuationPrefix` helper.
- **Run All In Folder live progress**: The batch dialog now shows a real progress bar, the file currently executing with
  its index, and a per-file log that fills in one by one as each file finishes.
- **CITATION.cff support**: Citation File Format files classify as YAML-family text. They open, edit, spell-check,
  validate, re-indent, and highlight like `.yaml`.
- **Extensionless text files**: Well-known extensionless names like `LICENSE`, `AUTHORS`, `NOTICE`, `CONTRIBUTING`,
  `CHANGELOG`, `Makefile`, `Dockerfile`, and `Jenkinsfile` open as editable text. Unknown extensionless files are
  content-sniffed.
- **Dynamic Folder Format menu**: Folders and subfolders now have a Format right-click submenu. It formats only the
  suitable file types and hides entirely when no file in the folder is formattable.
- **Fast Markdown badge rendering**: Linked badge rows render as clickable badge images. Badge images load eagerly, the
  app preconnects to badge hosts, and a shimmering skeleton pill holds the badge's shape while it streams in.
- **Dependency Manager environment switching**: A new Environment row lists every discovered interpreter plus the
  configured working env. Switching re-lists instantly and changes nothing app-wide until "Make Current Working Env"
  persists it.
- **Scheduled Runs advanced options**: Every schedule can now carry a custom interval, a daily firing window, a run cap,
  and a ready pattern. The add row exposes all four fields behind an Advanced toggle with live validation.
- **Scheduled Runs and Run Queue sizing**: Both dialogs grew in width and height, and every file path now wraps instead
  of ellipsizing, keeping long labels fully readable.
- **Show in large area**: Both bottom-panel run modes gained a maximize control that promotes the same component
  instance to a centered overlay. The recording, step, narration, watches, and time breakpoints survive the round trip.
- **Snippet starter pack**: The snippet library no longer starts life-empty. The API seeds a 16-entry starter pack on
  first run only, covering Python, JavaScript, Bash, R, and MATLAB.
- **Clipboard History**: Every text copy is recorded through central capture hooks. The store persists to
  `praxis.clipboardHistory`, dedupes re-copies, caps entries, and features a live filter box. It is implemented as a
  draggable, non-modal floating panel, allowing the editor and history to work together without locking the page.
  `Ctrl+Shift+V` toggles the panel, and keyboard flow includes real listbox semantics. Settings allow configuring
  minimum entry size, duplicate policy, row preview length, and recording tool-button copies.
- **Advanced undo configuration and timeline**: The engine's grouping timeout and max history size are now user settings
  that apply live. The new Undo History modal lists every recorded state, and "Restore" jumps straight to any state,
  bypassing sequential walks while preserving the timeline via `jumpUndoTo` and `jumpRedoTo`.
- **Dedicated Settings History tab**: The undo and clipboard history configuration now reside in their own discoverable
  tab. The clipboard section includes the full capture set, and all keys joined the settings search index.
- **Context-aware Data tools**: Chart Preview and Transform Pipeline enable only when a text CSV or TSV table is
  actually active. Profile This File enables only for the table viewers it applies to, and handlers exit silently on a
  context mismatch.

### Changed

- **Clean project launch**: The app now starts with no project loaded. A clean launch shows a "No project open" landing
  state. Loading is always a deliberate act via File ▸ Open project, Explorer buttons, or explicit URL parameters.
- **Font ligatures off by default**: The Settings ▸ Editor switch still turns JetBrains Mono's contextual programming
  ligatures on, but a fresh install now renders plain ASCII operators. A one-time settings schema migration flips
  returning installs.
- **Live Focus menu session controls**: "Start Countdown" shows the armed clock and disables itself while counting. The
  smart button relabels Start, Pause, and Resume by mode, and a pulsing dot marks the running countdown.
- **Dependency Manager spacing pass**: The dialog's vertical rhythm tightened, and the Packages toolbar gained real
  breathing room under the Environment band.
- **Explorer scroll smoothness**: The tree virtualizer's overscan hysteresis widened, and per-row hover repaints were
  removed to reduce style recalculations during long flicks.
- **Line and Memory Profile tab**: Run ▸ Line and Memory Profile now opens and auto-switches to a new persistent Profile
  bottom-panel tab. Every click accumulates a run into the session history.
- **Installer upgrade announcements**: The Windows assisted installer now detects an existing installation and shows a
  notice that continuing replaces the older version while preserving projects and settings. macOS builds are now ad-hoc
  signed.
- **App-styled Run All confirmation**: The browser-default confirmation box is replaced by the standard AlertDialog
  family, featuring the scoped file count in the title.
- **"Show full code" default**: Long files now open expanded. The default for Settings ▸ Editor ▸ "Collapse long files
  by default" flipped to off, with a one-time settings migration applying the new default.
- **Clean launch every time**: The app opens on the welcome screen on every launch. The welcome card gained a one-click
  "Reopen last session" button, restoring tabs, active file, split panes, and caret on demand.
- **Default themes**: The code editor now defaults to One Light, and the run-output panel defaults to Daylight.
- **Ambient mixer expansion**: 38 one-click real-world blends were added. The blend chips now live in their own inner
  vertical scroller.
- **Unified diff Git-style patch view**: `.diff` and `.patch` files now open in a Git-style patch view featuring
  per-file section cards, colored rows with line-number gutters, and word-level highlights. A Patch to Source toggle
  keeps the diff-grammar syntax coloring one click away.
- **CSS view and edit mode lag elimination**: The view now renders through the same worker-backed pipeline the Python
  editor uses. Tokenization occurs off the main thread, and an instant metrically-identical skeleton ensures correct
  measurements.
- **Mode-switch project hygiene**: `CodeViewSurface` was extracted to `components/CodeViewSurface.tsx`, and the shared
  source-view style pair moved to `lib/SourceViewStyle.ts`, keeping the file viewer under lint ceilings.
- **CSS view to edit switch lag eliminated**: With the worker repaired, entering edit mode paints the sync-colored
  backdrop on the mount frame while the worker tokenizes off-thread.
- **`prismLanguageFor` relocation**: The kind to Prism grammar map moved from `components/file-viewer.tsx` to
  `lib/prism-language.ts`.
- **Unsaved edit protection in non-Python languages**: Leaving edit mode with unsaved edits no longer silently discards
  them. All exit paths funnel through one guarded cancel action that asks first through the standard AlertDialog.
- **Redundant file-name bar removal**: The symbol-path breadcrumbs bar was removed along with its associated logic,
  returning the space to the editor.
- **About The Author update**: Help ▸ About The Author re-rendered from the current portfolio, featuring updated degree
  names, citation metrics, awards, and publication details.

### Fixed

- **Multiple Ctrl+Z "XXX" Hallucination and Undo History Corruption**:
    - **Page-level session restore stomping**: The workspace session's dirty-buffer capture would snapshot the unsaved
      buffer and restore it on the next re-render, resurrecting just-removed text. The restore is now gated to only feed
      an untouched editor.
    - **DOM value desynchronization**: Editors' restores updated React state but not the textarea's DOM value
      synchronously. A stale-DOM seal now writes the buffer into the textarea's DOM value in the same task.
    - **Native-undo leaks**: Three native-undo leaks let the browser's undo queue fire underneath our stacks. All three
      are now sealed, and the Python editor's dictionary-add undo branch now consumes the keystroke.
    - **Coalescing window and caret placement**: Structural edits now properly close the typing coalescing window, and
      pre-edit selection is captured via `beforeinput` to ensure the caret restores exactly where the undone group
      started.
    - **Highlight LRU cache key collision**: The cache previously keyed entries by language, length, and head/tail
      characters, causing same-length middle edits to return stale token trees. The key now carries a full-content
      64-bit digest to guarantee uniqueness.
- **HTML/CSS Edit-Mode Flicker and Coloring Persistence**:
    - **Worker crash at import**: The worker's grammar registry was in the wrong dependency order, causing it to crash
      at evaluation. The registry is now strictly dependency-ordered.
    - **Divergent Prism cores**: The main thread and worker imported different Prism bases, causing silent divergence in
      token trees. Both sides now run the same grammar modules over the same clean `prism-core` base.
    - **Synchronous keystroke tokenizer ceiling**: The edit backdrop's first paint previously did a second whole-file
      main-thread tokenize. It now mount-seeds from the synchronous tokenizer, and the synchronous full-buffer
      tokenization ceiling was raised to 40 KB.
    - **Stale service worker caching**: The service worker's static-asset strategy was cache-first, replaying an old
      worker script. It now serves `/highlight-worker.js` network-first and purges cached copies on activation.
- **Pretty-printed `.jsonl` files**: The JSON inspector's NDJSON fallback assumed one record per line. The parsing now
  lives in `lib/json-records.ts` and uses a record-stream scanner to extract each top-level JSON value individually.
- **Settings toggles not reaching open files**: The Settings dialog's save broadcast merged just-saved local values with
  stale project overrides. The page now merges through a fresh mirror of the overrides.
- **Caret-placement race scrambling fast typing**: Every programmatic edit scheduled its caret positioning for the next
  animation frame. Every deferred placement is now stale-guarded, applying only while the buffer is still the exact
  content the position was computed for.
- **Tutor and time-travel debugger export in expanded view**: The Export dropdown rendered behind the expanded panel.
  The menu content now layers above the panel, making all formats reachable.
- **Project settings resurrecting unticked export sections**: `exportSections` was not in the per-key-merged map
  settings. It now merges per key, ensuring project pins win and browser entries fill the rest.
- **Long file names cut in headers**: File names in the tutor and time-travel debugger headers now wrap instead of
  ellipsizing, keeping the full name readable.
- **Installer upgrade notice missing**: The `build/installer.nsh` file was gitignored. It is now restored, and
  `.gitignore` keeps the file while still ignoring build output.
- **Scheduled Runs "last: OK" never showing**: The page now stamps the `lastOutcome` field and a newest-first history
  from every new run-history entry matching the schedule's file.
- **Unknown-source download guidance**: Every GitHub Actions desktop artifact now ships with a generated SHA-256
  checksum file, and the release body explains how to verify downloads and open the app past OS prompts.
- **Explorer scroll lag**: The virtualized tree's scroll and resize handling is now rAF-coalesced, the overscan band
  widened, and subfolder row counts are precomputed once at row-flatten time.
- **Menu-bar "Run All In Folder" event leak**: The menu item passed the DOM click event into the batch scope argument.
  The handler now normalizes any non-string scope away.
- **Dismissed Run All dialog reopening**: Triggering Run All again while a batch is running now reopens the live batch
  dialog instead of dead-ending on a toast.
- **"No subfolders here" vertical centering**: The Open Project Folder picker's empty states now fill the ScrollArea's
  fixed height so the message sits in the true vertical center.
- **Restored UI components**: `ui/label.tsx` and `ui/separator.tsx` were restored from the base library after shipping
  empty in the previous archive.
- **Editor Enter misplaced code**: Every programmatic single-caret edit now computes from the live DOM buffer, and the
  buffer ref syncs synchronously on every edit.
- **"Discard and switch" re-prompting**: The discard action now drops the live viewer's buffer first, resets the
  page-level dirty mirror, and clears the left tab's dirty dot.
- **Ghost "Unsaved changes" modal**: The dialog's file name now resolves from the active tab or the current tree
  selection, and a dirty mirror with no open file is treated as stale and cleared silently.
- **Tab session and workspace layout key collision**: The tab session now lives at its own key through
  `lib/tab-session.ts`, and both stores persist deterministically.
- **Run All output not refreshed**: Each `file-end` event now pushes its result straight into the output panel when that
  file is the one open in the editor.
- **Run All output availability**: Each per-file result is cached the instant its `file-end` event arrives, so opening a
  file that already finished mid-batch auto-loads its fresh output immediately.
- **README Electron badge broken image**: The badge row's Electron link now points to a proper badge URL, rendering
  correctly on GitHub.
- **Fit-content floating windows positioning**: A ResizeObserver now keeps the window glued to the real height's center
  on every content resize until the user drags.
- **Modals re-opening off-center**: Floating windows now land in the true horizontal and vertical center on every open,
  with recentering firing on re-shown portals.
- **Bottom dock rail scrollbar**: The rail now keeps a thin styled scrollbar, rendered only when the list actually
  overflows.
- **Footer status chips flickering**: `mergeStatusBarItem` now updates the chip in place, and `setState` gained a no-op
  guard that skips the emit entirely.
- **DuckDB Workbench silent no-op**: The workbench now opens for every file state, showing a no-file picker card when an
  analytical file is not active.
- **"Close Anyway" button styling**: The dirty-tab close confirmation's action button now uses the same muted outline as
  the switch guard's action.
- **Line and Memory Profile multi-second void**: The profiler now has a real output surface that opens instantly and
  fills with summary chips and tables.
- **Three shipped example programs broken code**: The Julia regex and Swift equality examples now emit the intended
  source with properly escaped backslashes.
- **Menu tooltips on disabled items**: Every titled menubar item's title attribute now renders as a fast Radix tooltip,
  and the disabled state no longer hides it.
- **Edit-mode spell zigzags alignment**: `markSpellWords` now demands a non-letter on both sides of every word, ensuring
  the full mark list is identical between view and edit mode.
- **Capability-gated menu item tooltips**: The shared capability hint now carries the concrete extension list for every
  kind, naming the file types that enable the action.
- **View-mode and edit-mode base color**: `WorkerHighlightBlock` now resolves the theme plain color and merges it into
  the pre style, ensuring the worker render, main-thread fallback, and edit backdrop are pixel-identical.
- **View-mode zigzags offset**: The gutter chip is now located by its class with a pure-number heuristic kept as a
  secondary path, and a one-shot MutationObserver re-measures when a late-mounting pre appears.

### Housekeeping

- **Developer Experience and Lint Budget**: The lint warning budget ratcheted to 0, enforcing a zero-warning policy.
  Unused variables, dead code, and incomplete dependency arrays were cleaned up. `eslint.config.mjs` gained standard
  unused-variable ignore patterns.
- **Test Runner Compatibility**: The unit suite is now runner-agnostic, passing under both `vitest run` and `bun test`.
  A compatibility shim implements Vitest-only primitives for Bun, and environment pinning was fixed to prevent
  cross-test pollution in Bun's shared process.
- **Typecheck and Snapshot Hygiene**: `bun run check` is now immune to local snapshot folders, which are excluded from
  `tsconfig.json`, `eslint.config.mjs`, and `.gitignore`. Typecheck failures in `comment-continuation.test.ts` were
  resolved by properly exporting the helper.
- **Test Suite Naming and Documentation**: Versioned file names were renamed to content-based names. Residual version
  tags in comments and documentation were scrubbed. The unused orchestration workspace mentions were removed.
  `CITATION.cff` and `package.json` reflect the 2026-11-30 release date.

## [0.1.0] - 2026-11-26

### Added

- **Polyglot Execution Engine**: Browser and desktop IDE supporting Python first alongside 29+ languages.
- **Interactive Python Scientific Workbenches**: Streaming stdout and stderr output, automatic matplotlib figure
  capture, pandas DataFrame previews, live variable inspector, line-by-line code coverage, profiling panels, and
  integrated Ruff and mypy diagnostics.
- **Language Intelligence**: Integrated Pyright LSP sidecar, Web Worker syntax highlighting, and 7-dictionary
  spellchecking.
- **Data and Web Workbenches**: Built-in SQLite, DuckDB in-memory SQL runner, and CORS-free HTTP API client workbench.
- **Workspace, Git and AI Tools**: Auto-discovered filesystem chapter trees, integrated terminal, local Git workflows,
  offline write queue with F5-proof session restoration, and OpenAI-compatible AI provider integration.
- **Accessibility and Internationalization**: WCAG-minded interface with English and Arabic UI localization and PWA
  offline support.
- **Native Desktop Distributions**: Cross-platform desktop packaging via Electron and electron-builder, producing
  single-file portable executables and system installers for Windows, Linux, and macOS.
- **CI/CD and Documentation**: Automated GitHub Actions pipelines for CI verification and multi-OS desktop release
  builds, alongside full architecture and feature documentation.
