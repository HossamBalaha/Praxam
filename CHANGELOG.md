# Changelog

All notable changes to **Praxis** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com),
and this project adheres to [Semantic Versioning](https://semver.org).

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