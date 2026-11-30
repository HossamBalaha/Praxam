# Praxis — Architecture

This document describes the load-bearing rules of the codebase: the layer map, the layout
invariants, the state-management contract, the file-operation API surface, the quality gates,
and the testing architecture. It is written **from the code** — every rule below is enforced
by a module, a test, or a lint gate, and the file names are given so you can verify each
claim.

Long topics are split into sub-files under [`READMEs/`](./READMEs/) and referenced from
here:

- [READMEs/ARCHITECTURE-SPLIT-PANES.md](./READMEs/ARCHITECTURE-SPLIT-PANES.md) — §2.1–2.2, the split-pane engine.
- [READMEs/ARCHITECTURE-OVERLAYS.md](./READMEs/ARCHITECTURE-OVERLAYS.md) — §2.3–2.5, overlays, scrolling, progressive
  rendering, the highlight worker.
- [READMEs/ARCHITECTURE-PYRIGHT-LSP.md](./READMEs/ARCHITECTURE-PYRIGHT-LSP.md) — §7, the Pyright sidecar.

Companion references (content, not rules): the feature map
[READMEs/FEATURES-OVERVIEW.md](./READMEs/FEATURES-OVERVIEW.md) +
[READMEs/README-FEATURES.md](./READMEs/README-FEATURES.md), the settings catalog
[READMEs/SETTINGS-REFERENCE.md](./READMEs/SETTINGS-REFERENCE.md), the key map
[READMEs/SHORTCUTS.md](./READMEs/SHORTCUTS.md), and the full route inventory
[READMEs/API-CONTRACTS.md](./READMEs/API-CONTRACTS.md).

---

## 1. The layer map

The app is a **single-page Next.js application with a JSON API**. There is exactly one page (`src/app/page.tsx` +
`src/app/layout.tsx`); everything else is either a component, a pure
lib module, or an API route.

| Layer              | Contents                                                                                                                                                                                                                                                                                                                                    | Rule                                                                                                                                         |
|--------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------|
| `src/app/`         | `page.tsx` (15,672 lines — the orchestrator monolith, being decomposed), `layout.tsx`                                                                                                                                                                                                                                                       | The only place allowed to wire top-level components together.                                                                                |
| `src/app/api/`     | **127 `route.ts` files** across 110 top-level route folders (+ 1 non-route helper, `local-history/list/route-helpers.ts`)                                                                                                                                                                                                                   | The **only** layer allowed to touch `fs`, `child_process`, or the network. No React.                                                         |
| `src/components/`  | 159 app components (141 directly + 15 in `toolbox/` + 1 in `settings/`, plus `code-viewer-types.ts`, `CodeViewSurface.tsx`, `UndoHistoryDialog.tsx`, `ClipboardHistoryDialog.tsx` (now a floating non-modal panel) and the new `DiffFileView.tsx`; the round removed `breadcrumbs-bar.tsx`) and 32 shadcn/ui primitives in `components/ui/` | Browser-only. May call `/api/*`, never `fs`.                                                                                                 |
| `src/lib/`         | 170 pure modules directly (+ `examples-data/` with 91 content modules, + `__tests__/` with 111 test files and the `fixtures/mock-langserver.mjs` mock server)                                                                                                                                                                               | Pure logic: string transforms, parsers, localStorage stores. Imported by both routes and components — must not import React components back. |
| `src/layout/`      | `split-pane-engine.ts`, `code-overlay-engine.ts`                                                                                                                                                                                                                                                                                            | Pure geometry engines (zero React/DOM), unit-tested in `src/layout/__tests__/`.                                                              |
| `src/hooks/`       | 7 hooks (`use-keyboard-shortcuts`, `use-pyright-lsp`, `use-tab-lifecycle`, `use-live-lint-diagnostics`, `use-examples`, `use-pwa-install`, `use-toast`)                                                                                                                                                                                     | React glue over lib modules.                                                                                                                 |
| Workers            | `highlight-worker.ts` (syntax), `extensions-worker.ts` (extension sandbox)                                                                                                                                                                                                                                                                  | Run off the main thread; communicate by structured-clone JSON protocols.                                                                     |
| `e2e/`, `scripts/` | 23 Playwright specs / 90 tests; 9 build/dev/verify scripts                                                                                                                                                                                                                                                                                  | Test and tooling surfaces.                                                                                                                   |

Data flow is one-directional: **components → API routes → lib/fs**. The page uses 53
`next/dynamic` lazy imports (all `{ ssr: false }`) so the initial bundle stays small; the
API layer is where the sandbox, rate limiting, and auth (`src/proxy.ts`) live.
Cross-component signalling uses the window event bus (§3.3), not shared mutable stores (one deliberate exception:
`src/lib/focus-state.ts`, a tiny `useSyncExternalStore` store
that publishes the Focus timer's live mode/phase/clock so the navbar's session controls
can re-label themselves without re-rendering the page — the same pattern's exemption is
documented in §3.3). The "export EVERYTHING" pipeline is the mirror of the run-mode
exports: `src/lib/full-export.ts` collects one section per bottom-panel tab (fetch-based
surfaces via `Promise.allSettled`, never throwing) and renders the SAME document into
per-format additions for all eight report exports; the gates live in
`Settings.exportSections` (`settings.ts` — the registry, the default-checked contract and
the per-key project merge).

The page's top-level layout, in render order: `MenuBar` → `FocusSessions` → sidebar
`FolderTree` → editor column (`EditorTabs` + `WorkspaceWelcome` / `FileViewer` /
`CodeViewer` / `SplitFilePane` / `EmptyState`) → bottom dock (`OutputPanel`, `DiagnosticsPanel`,
`TodoPanel`, `TestsPanel`, `ConsolePanel`,
`PlotsPanel`, `TerminalPanel`) → right `AiChatSidebar` → overlays (`VariableGridDialogHost`,
`TemplatePickerDialog`, `FolderPickerDialog`, `ShortcutsDialog`, `TabSwitcherOverlay`,
`PerfHud`, `OfflineIndicator`).

## 2. Core layout invariants

The editor layout is governed by two pure engines in `src/layout/`. Their invariants are the
difference between an IDE that feels solid and one that drifts.

### 2.1 The gutter invariant — *N panes ⇒ exactly N − 1 gutters*

A layout with `N` panes renders exactly `N − 1` draggable gutters, and a gutter drag
redistributes width **only within its own pair**. `split-pane-engine.ts` is the single
source of truth (`gutterCount`, `gutterIndices`, `panePairForGutter` — the last returns
`null` on a wiring mistake instead of guessing). The pane cap is `MAX_SPLIT_PANES = 4`;
each pane keeps `SPLIT_SHARE_FLOOR = 10`% when its pair can afford it. **Full
contract → [READMEs/ARCHITECTURE-SPLIT-PANES.md](./READMEs/ARCHITECTURE-SPLIT-PANES.md).**

### 2.2 The share invariants

Pane shares are **whole integer percents summing to exactly 100**, `sizes.length ===
panes.length` always (hidden panes keep theirs), the group width clamps to `[10, 90]`
(`SPLIT_GROUP_WIDTH_MIN`/`MAX`), and at most 4 panes exist. `splitLayoutViolations(state)`
audits all of this after every transition in a 500-step randomized test storm;
`restoreSplitLayout` never trusts a corrupt saved snapshot — it falls back to equal
shares. Visibility is deliberately orthogonal to content: the menu toggle hides the group
without clearing it. **Full
contract → [READMEs/ARCHITECTURE-SPLIT-PANES.md](./READMEs/ARCHITECTURE-SPLIT-PANES.md#the-share-invariants).**

### 2.3 Text and overlay layers share ONE scroll container

All decoration layers (squiggles, fold chevrons, diff/coverage strips, spell chips, blame
gutter, rainbow brackets) are absolutely-positioned children of the **same** `overflow-auto`
scroller as the text, so they scroll for free and are positioned by the pure math in
`code-overlay-engine.ts` (`lineTopOf`, the ±40-line overlay window with 20-line hysteresis,
`viewRowTopOf` returning `null` for hidden rows). **Full
contract → [READMEs/ARCHITECTURE-OVERLAYS.md](./READMEs/ARCHITECTURE-OVERLAYS.md#text-and-overlay-layers-share-one-scroll-container).**

### 2.4 A clipping surface must never depend on measurement to clip

Overlays may depend on measurement (a stale rect displaces a decoration by a pixel until the
`MutationObserver` re-measures). **Clipping surfaces may not**: the collapsed "Show less"
preview clips with CSS geometry only (`overflow-hidden` + `overscroll-behavior: contain` +
scroll-offset re-pinning), never with a measured "clip to this height" — a stale measurement
there would leak scrollbars or clip the wrong rows. `e2e/show-less-clip-regressions.spec.ts` pins this
behaviour. **Full
contract → [READMEs/ARCHITECTURE-OVERLAYS.md](./READMEs/ARCHITECTURE-OVERLAYS.md#a-clipping-surface-must-never-depend-on-measurement-to-clip).**

### 2.5 Worker grammars must match the main-thread registry

Syntax highlighting runs in one module Web Worker with a JSON protocol (`{id, code, language}` → `{id, tokens}` /
`{id, error}`), an LRU cache of 96 results, and a
`workerBroken` latch that falls back to a main-thread simple renderer. The main-thread Prism
registry (`src/lib/highlighter.ts`) and the worker registry (`src/lib/highlight-worker.ts`)
are **hand-maintained mirrors** (the same grammar set, plus the kind→grammar router in
`lib/prism-language.ts`) — the mirror is now PINNED by the 49-test parity suite
(`src/lib/__tests__/highlight-worker-parity.test.ts`, added the
remaining-issues round 2), so a registry that drifts — wrong dependency order, a missing
base grammar, a main-thread import that pulls extra mutating grammars — FAILS CI instead
of shipping a color-flickering editor. Adding a language remains three coordinated edits (worker registry, main
registry, the kind router), and the parity suite is the
checklist. Since the EDIT-mode backdrops ride the same worker
pipeline too: `code-viewer-edit-backdrop.tsx` renders per-line runs from
`flattenRuns`/`runsToLines` (exported from `worker-highlight.tsx`) and refreshes them on
the typing pause, which is why a worker-language addition now also fixes the editor's
keep-color typing backdrop for that language.

**Persistent colors on the edited lines (round 4):** the both-ends
diff's edited MIDDLE no longer renders plain while the worker refresh is
in flight — `tokenizeSyncMain` (in `highlight-client.ts`) tokenizes it
SYNCHRONOUSLY on the main thread through the refractor/core singleton
PrismLight populates (`highlighter.ts` registers on the same instance —
one module, zero extra bundle; the token→JSON serializer is shared with
the worker via `highlight-serialize.ts`). Every buffer below the shared
40 KB plain ceiling tokenizes the whole live buffer per keystroke (perfect full-context colors — undo/redo jumps color
instantly too), so
the keystroke frame and the worker's pause refresh read the SAME
full-context tokenization and the colors cannot flip between them (the
remaining-issues round raised this from 24 KB — the old middle-region
standalone tokenization could disagree with the worker's full-context
tree for constructs that span lines, which read as colors flipping
off/on while writing). When the worker is
unavailable the snapshot is seeded and refreshed from the sync tokenizer,
so the backdrop keeps full colors with no worker at all; the old
plain-while-typing behavior survives only for the no-grammar case.

**Cache identity (mode-switch round):** the highlight LRU cache
in `highlight-client.ts` is keyed by `language + length + ContentHash64`
— a FULL-CONTENT 64-bit digest (two independent 32-bit FNV-style lanes
folded over every character). The pre-fix key (language + length +
first/last 64 chars) was NOT content-unique: any same-length edit in the
buffer's middle (a replaced character — the most everyday edit there is)
hit the PREVIOUS buffer's cache entry, and the worker's pause refresh
handed back its token tree, which the backdrop painted VERBATIM (`run.text` comes from the tree) — the just-edited line
visibly
reverted / the undone "XXX" was back on screen until the next
length-changing keystroke re-tokenized. That was the SECOND, deeper
root cause of both the residual "edited line turns black, then the
color comes back" flicker and the "XXX appears again after Ctrl+Z"
sighting — the history stack was never corrupted, the view was
painting a stale cached tree. Collision odds for a realistic editing
session are now ~K²/2⁶⁴; the end-to-end no-stale-tree contract is
pinned by `highlight-cache-identity.test.ts`, which drives the REAL
worker module in-process through a fake `Worker` (and fails against
the old key, verified by temporarily restoring it).

**Worker-backed SOURCE views (mode-switch round):** every
grammar-bearing source view — the raw text twin every code kind
renders, the Markdown Source view, and the HTML Source + Split panes —
now renders through `WorkerOrPlainHighlightBlock` (the same block the
Python editor's view uses) instead of the main-thread
`react-syntax-highlighter`. The main-thread element build for a large
CSS/HTML file cost 300–650 ms per mount (measured: a 33 KB / 1,005-line
CSS file cost ~330–350 ms, an 83 KB one ~570–650 ms), and EVERY
view↔edit switch unmounted and remounted it — the "switching between
view and edit modes lags for CSS files" report. The worker block
paints a metrically-identical `<pre>` SKELETON instantly (a REAL
`<pre>` with gutter chips, so the `CodeViewSurface` overlay metrics
measure correctly at skeleton time), tokenizes off the main thread,
and its per-line span commit is ~10× cheaper (~40 ms for 1,000 lines);
the LRU cache makes the switch round-trips free. Pixel identity holds
because ONE shared builder (`lib/SourceViewStyle.ts`) assembles the
exact `customStyle`/`lineNumberStyle` pair both the worker block and
its main-thread `SyntaxHighlighter` fallback consume (the theme merge
runs through the same `createStyleObject` call react-syntax-highlighter
itself uses); the whole worker path is gated by Settings → Editor →
"Web worker highlighting" and skipped for kinds with no grammar.
The switch is pinned end-to-end by `css-view-worker-cache-identity.spec.ts`:
two view↔edit round trips on a ~30 KB CSS file with NO main-thread long
task above 300 ms.

**ALL THREE editing surfaces share the keep-color backdrop (undo
round):** the Python editor (`code-viewer.tsx`), the Markdown studio (`markdown-studio.tsx`) AND the multi-language file
viewer (`file-viewer.tsx`) now render the SAME `EditHighlightBackdrop` behind
their transparent-text textareas. The file viewer was the last one still
carrying the 160 ms typing hot-window — every keystroke swapped its whole
backdrop to a plain `<pre>` (the "edited line turns black while typing"
flicker for every non-Python language); the hot-window state is gone and
only the 40 KB permanent-plain perf ceiling remains. The component takes
an `overflowWrap` prop so the backdrop wraps `anywhere` exactly like the
file viewer's textarea (colors stay glued to the glyphs on long
unbreakable tokens).

**The ONE sequenced undo engine (undo round):** both editors'
undo/redo now runs through the shared, unit-tested `EditorUndoHistory`
(`src/lib/editor-undo.ts`) instead of two hand-maintained snapshot-array
copies. The engine owns the whole policy — numbered (`seq`) entries,
1500 ms typing-burst coalescing, structural-edit group boundaries,
programmatic-rewrite groups that invalidate the redo timeline, depth
eviction, per-buffer `reset()` — and its contract is pinned by
`src/lib/__tests__/editor-undo.test.ts`. The native textarea undo stays
SEALED in the default "managed" mode; Edit ▸ "Praxis-Managed Undo
History" (backed by the `editorUndoHistory` setting) switches to the
browser's default undo LIVE — both editors re-read the mode on
`praxis:settings-saved` and stand their interceptions down. The
crash-recovery dirty-buffer restore (the page-level workspace session's
stored unsaved Python buffer) is GATED to editors the user has not
touched since the file opened (`page.tsx` re-checks `isEditMode()` /
`getEditState()` inside the 120 ms restore timer — the LIVE session wins;
the pre-gate restore could materialize on a render AFTER the user had
already typed and pressed Ctrl+Z, resurrecting just-removed content and
pushing ghost groups onto the history — the "XXX appears again"
report).

**Worker LOADING (round 2):** the in-app
`new Worker(new URL("./highlight-worker.ts", import.meta.url))` pattern is broken in
the Turbopack PRODUCTION build (the generated bootstrap crashes with
`SyntaxError: "[object Object]" is not valid JSON`, and the emitted `.ts` asset is
served as `video/mp2t`). The worker therefore ships as a PRE-BUILT static asset:
`scripts/build-highlight-worker.mjs` bundles `src/lib/highlight-worker.ts` into
`public/highlight-worker.js` (re-generated by every `bun run build`; the file is
committed so `next dev` needs no build step), `src/lib/highlight-client.ts`
constructs it from the literal `/highlight-worker.js` URL, and the worker-only
`src/lib/worker-globals.ts` first-import sets `self.Prism.disableWorkerMessageHandler`
before Prism evaluates (Prism's built-in JSON-string message listener otherwise throws
on the app's structured-clone messages). Changing the worker's source now requires
re-running the generator — `bun run build` does it automatically. **Worker FRESHNESS (the stale-worker root cause):**
the asset is rebuilt every release under the SAME
URL, so it must never be served cache-first — the service worker's static-asset
branch (content-hashed `/_next/static` URLs only) now routes `/highlight-worker.js`
NETWORK-FIRST (fresh while online, last-good copy replayed only offline), purges every
cached copy on activation, and `src/lib/highlight-client.ts` itself deletes any cached
worker entries from Cache Storage BEFORE the first construction (guarded singleton —
concurrent tokenizations cannot double-build). A browser that once ran an older build
otherwise kept tokenizing with the OLD grammar set — the "CSS inside `<style>` is
uncolored in view/edit mode, colors appear while typing, then vanish again" report. **Worker GRAMMAR REGISTRATION
ORDER (remaining-issues round 2):** the
registry is now in STRICT DEPENDENCY ORDER — markup → clike → css (after
markup, so `markup.tag.addInlined('style', 'css')` runs) → the javascript
family (after clike) → yaml → markdown (after markup + yaml) → graphql (after
markdown) → the c family (after clike) → markup-templating → php → the
standalone grammars. The previous order listed languages by "popularity":
markdown ran 4th — BEFORE its `markup` (22nd) and `yaml` (5th) dependencies —
so `Prism.languages.extend('markup', {})` cloned undefined, the partial
grammar crashed the worker module AT IMPORT (`languages.markdown[url].inside`
is not an object), `onmessage` was never wired and EVERY tokenize call in the
app silently fell back to the main thread. `clike` — the base of
javascript/java/c/go/kotlin/dart/groovy/fsharp — was never registered at all (refractor/core bundles it on the MAIN
thread, which is why only the worker
was broken), and `css` ran before `markup`, so the `<style>` embed never
happened. The PARITY is now pinned, not just intended:
`src/lib/__tests__/highlight-worker-parity.test.ts` (49 tests) drives the
real worker module through a `self` shim and asserts byte-identical
serialized trees between the worker and the main-thread singleton for ALL 45
language ids the app can map — including the `<style>` embed tokens and the
no-`control-flow`-alias pollution check. **Main-thread grammar-set alignment (same round):** `highlighter.ts` imports
the DEEP
`react-syntax-highlighter/dist/esm/prism-light` entry — the package ROOT's
ESM index re-exports `./prism`, which pulls the FULL ~270-grammar `refractor`
index onto the shared `refractor/core` singleton, and its extras MUTATE our
grammars (js-extras unshifts a `control-flow` alias onto javascript's keyword
list, css gains nested runs) until the singleton's trees diverged from the
worker's — the same class of color-flip the core-alignment fix below closed,
reintroduced through the import graph. Both sides now register the SAME
grammar set (the worker's 44 registry entries; the main thread's 46
registrations minus the js/html/xml aliases the grammars own themselves,
plus refractor/core's four bundled bases — yaml now registered BEFORE
markdown on both sides for the front-matter embed). **The stale-DOM seal (same round):** both editors'
`handleEditChange` writes the buffer into the
textarea's DOM value in the SAME task whenever it differs, and the undo/redo
pops place the snapshot's caret synchronously — a controlled textarea's DOM
value only re-syncs when React COMMITS, and on this heavy page that can land
a frame or more behind a restore; a keystroke inside the window inserted into
the OLD DOM text and its onChange resurrected the just-undone content (the
in-editor half of the "XXX appears again" report — the session-restore gate
fixed the page-level half). **The view-mode switch guard (same round):**
`file-viewer.tsx`'s `cancelEdit` (the toolbar Cancel, the View segment button
and the "Switch To View Mode" context row all funnel through it) asks through
the IDE-styled AlertDialog when the buffer is dirty, mirroring the Python
editor's `confirmEditGuard`; the viewer's AUTOSAVE mirrors the saved text into
the view-mode `content` state so the dirty check only prompts when edits
would really be lost (the manual `handleSave` already did this — the autosave
was the gap, and it also made the post-autosave view render the pre-edit
file). **Worker CORE
ALIGNMENT (remaining-issues round):** the worker imports
`prismjs/components/prism-core` — the SAME clean base `refractor/core` builds on —
instead of the full `prismjs` entry. The full entry ships with the built-in
markup / css / clike / javascript grammars already registered, so the refractor
grammar modules the worker then ran silently SKIPPED them, and its token trees
disagreed with the main thread's exactly where those built-ins own the grammar (the CSS inside an HTML `<style>` block
was a colored `property` token while
typing and RAW PLAIN TEXT from the worker's pause refresh — the visible color
flip while editing HTML). With the clean core, both sides run the same grammar
modules over the same base and produce identical trees for every language. **Full
contract → [READMEs/ARCHITECTURE-OVERLAYS.md](./READMEs/ARCHITECTURE-OVERLAYS.md#worker-grammars-must-match-the-main-thread-registry).**

## 3. State management rules

### 3.1 Untitled drafts are memory-only — no implicit disk writes

Untitled drafts (the API-client `.http` scratch files) live **only in React refs** —
`untitledHttpDraftsRef` and `untitledHttpCounterRef` in `src/hooks/use-tab-lifecycle.ts` —
never in `useState`, never on disk, never in localStorage. The header of
`src/lib/tab-lifecycle.ts` states the rule verbatim: *nothing writes to disk without an
explicit Save As; an untitled draft never blocks a tab switch, and never routes ⌘S into an
editor that is not mounted*. The machinery: `nextUntitledDraft(n)` mints `Untitled-N.http`
tabs (`untitled-http-N` ids); `draftTabFor` builds the dirty, untitled tab (empty slugs,
`untitled: true`); `routeSaveIntent(activeTab, fileKind)` decides where a save goes (`"open-save-as"` |
`"file-viewer"` | `"code-viewer"`); `liveDraftIds(openTabs,
closedTabHistory)` keeps the drafts reachable through the reopen history; and
`evictDeadDrafts` garbage-collects texts no live tab claims — "a draft freed here is gone
for good". `SAVE_AS_DEFAULT_NAME` is `"requests.http"`; `normalizeSaveAsName` appends the
`.http` extension but never invents a name for an empty input. Closed-tab history is capped
at `CLOSED_TAB_HISTORY_CAP = 10` (newest-first, deduped). The persisted session excludes
untitled drafts by design — a reload drops them.

### 3.2 Client state is client state

Per-browser UI state (settings, fold state, bookmarks, zoom, layouts) lives in **`localStorage`** under `praxis.*` keys
(prefix from `src/lib/config.ts` — `STORAGE_PREFIX`,
overridable via `NEXT_PUBLIC_STORAGE_PREFIX`). The server holds **no per-user UI state**.
Key families: `praxis.settings` (all settings, `src/lib/settings.ts`), `praxis.session`
(workspace session), `praxis.layout` (sidebar width + code panel height),
`praxis.layout-preset`, `praxis.code-theme`, `praxis.output-theme`, `praxis.language`,
`praxis.collab.{identity,settings}`, `praxis.focus-{settings,stats,pos}`, `praxis.ambient`,
`praxis-custom-shortcuts`, `praxis-tab-order`, `praxis-pinned-tabs`, `praxis.run-history`,
`praxis.recent-{scripts,commands}`, `praxis.offline-writes`, `praxis-folded.<folder>.<file>`,
`praxis.fold-state`, `praxis.http.{envs,activeEnv,history,collections}`,
`praxis.extensions.enabled`, and roughly 60 more (full inventory in
[READMEs/SETTINGS-REFERENCE.md](./READMEs/SETTINGS-REFERENCE.md#storage-model)).

The one deliberate exception: per-project overrides live in
`<project>/.praxis/settings.json` on disk and are merged key-by-key for map-shaped settings (`mergeProjectSettings`,
`GET/POST /api/project-settings`), so the same project can carry
its own dictionary/spell-ignore/appearance overrides across machines. Project pins win for
plain values; map-shaped keys (`topRightQuickActions`, `formatLangIndent`,
`formatLangAutoSave`) merge per key so a shipped empty project map can never reset browser
choices. `.praxis/` also carries `active-project.json` (the active project pointer),
`projects.json` (the created-projects registry), `notes.json`, `appearance.json`, and
`spell-ignore.json`.

### 3.3 Cross-component communication uses the window event bus

Components signal each other with `CustomEvent`s on `window`, all named `praxis:*` — **~100 distinct names** (65 of them
dispatched or listened in `page.tsx`, 203 dispatch
constructor sites repo-wide). The bus exists because `page.tsx` orchestrates components that
must not import each other. Highest-traffic events: `praxis:settings-saved` (13
dispatches / 12 listeners), `praxis:focus-command` (12), `praxis:refresh-folders` (9),
`praxis:announce` (9), `praxis:reveal-current` (7), `praxis:open-refactor-palette` (7),
`praxis:split-editor` (5), `praxis:open-local-history` (5), `praxis:git-refresh` (5),
`praxis:find-usages` (5), `praxis:file-saved` (5), plus `praxis:goto-line`,
`praxis:term-cd`, `praxis:breakpoints-changed`, and `praxis:lsp-diagnostics` (dispatched by
`use-pyright-lsp.ts` with `{folderSlug, fileSlug, diagnostics}` in the detail). The
contract: events carry a small serializable `detail`, listeners clean up after themselves (every `addEventListener` has
a paired `removeEventListener`), and **no event handler
writes files directly** — mutations go through API routes. Menu-bar events carry a
monotonic `nonce` (`nextMenuEventNonce()`), because `FolderTree` renders two instances (desktop + mobile drawer) that
both listen — the nonce set dedupes cross-instance echoes.

*Note : two editor-level behaviors deliberately do NOT ride the bus —
the Enter comment continuation is a pure function call inside each editor's keydown
handler (`commentContinuationPrefix` in `lib/editor-block-ops.ts`, shared by the Python
and non-Python editors), and the Run-All background indicator is plain prop wiring (`batchRunning` / `batchDone` /
`batchTotal` / `onOpenBatchDialog` → the `Footer`
component) because the footer already re-renders with the page on every batch SSE event.*

*Note (round 3): the Focus timer's LIVE state is the one sanctioned shared-store
exemption — `lib/focus-state.ts` publishes `{mode, phase, remainingMs}` through
`useSyncExternalStore` so the navbar's Focus menu re-labels its session controls ("Countdown running · 24:59", "
Pause · …", "Stop Session · …") on every tick WITHOUT
the bus (an event per second would be noise) and without lifting the timer into the
page (the widget owns the countdown; the menu only reads the snapshot).*

*Note (undo/clipboard round): two more shared registries join that exemption —
`lib/UndoHistoryRegistry.ts` and `lib/ClipboardHistory.ts`. The Undo History modal needs
the ACTIVE editor's undo stacks, but the two editors are never mounted together and the
FileViewer exposes no imperative handle: each editor REGISTERS `{getHistory, jumpTo,
fileName}` (functions reading live refs, so one registration per file stays fresh) on
mount and unregisters on unmount — the page-level modal polls the registry, no prop
plumbing, zero page re-renders. The clipboard history store owns its own persistence (`praxis.clipboardHistory`) and
notifies through BOTH a subscribe set and the
`praxis:clipboard-changed` event; its capture hooks (the document `copy` listener + the
`navigator.clipboard.writeText` wrapper installed once by `InitClipboardHistory`) and the
`praxis:clipboard-insert` paste channel (both editors insert at the caret through their
`handleEditChange` — ONE undo group, exactly like a normal paste) are the round's new bus
names, alongside `praxis:open-undo-history` (Settings → Editor → "Open timeline…" opens
the modal).*

### 3.4 Heavy page state goes through refs when it must not re-render

`page.tsx` holds 74 `useRef`s beside 165 `useState`s. Anything that changes faster than the
UI should paint lives in a ref: the run-sink map (`runSinksRef` — latest streamed result
per file), the code cache (`codeCacheRef` backed by `globalThis.__codeCache`, LRU-capped at
`CODE_CACHE_MAX = 240`), the mtime validation map (`codeMtimesRef`), the tab-state mirror (`tabsStateRef` — keeps the
Ctrl+Tab handler free of stale closures), navigation history (`navHistoryRef`), tab MRU order (`tabMruRef`, capped at
30), abort controllers (`runAbortControllersRef` — lets Stop break an in-flight fetch before the first SSE event).
Similarly `code-viewer.tsx` mirrors `contentRef`/`interpreterRef` fresh on every render so
imperative methods never read stale closures. Pointer-driven layout (split-gutter drags,
panel resize, sidebar resize) additionally goes through `rafThrottle`
(`src/lib/raf-batch.ts`): one state commit per animation frame, last arguments win — built
because "each direct setState re-rendered the whole page component — the classic 'IDE lags
while resizing' source". Keystroke-frequency page state (cursor position, selection,
word counts) goes through the external store in `src/lib/footer-store.ts`
(`useSyncExternalStore`, snapshots replaced only on actual change) instead of page state —
the fix for "editing is very slow like lagging".

### 3.5 The session snapshot is forward-compatible

`src/lib/workspace-session.ts` persists the workspace layout to localStorage key
`"praxis.session"` (with a one-time migration from the legacy `"praxis.session.v1"`):
open tabs, active tab, split-pane snapshot, bottom panel, split widths, dirty buffers (capped at `MAX_DIRTY = 12`,
`MAX_DIRTY_BYTES = 262,144`, 3-day TTL), terminal sessions, and
console session id.

**final — the editor-tab session (`praxis.session` is the LAYOUT twin; the TAB session
lives at `praxis.session`… see `SESSION_KEY` in `page.tsx`) restores ON DEMAND, not on launch.**
Every launch lands on the welcome screen (the user-facing "clean clear" contract); the welcome
card's *Reopen last session* button dispatches `praxis:restore-session`, which runs
`restoreSavedSession()` — tabs + active tab + split panes + caret, all validated against the
live folder listing — and toasts the outcome. The session still SAVES on every change (gated by
`sessionSettledRef` so the transient empty load state can never clobber it); only the automatic
restore is gone. URL deep links (`?folder=&file=`) keep opening directly.

Forward compatibility rules:

- Snapshots carry `version: 1`; a **future** version is dropped wholesale rather than
  half-parsed (a new field can never crash an old client or vice versa).
- Newer *optional* fields are added through typed accessors (`readBottomPanel` / `readSplitWidths` / `withBottomPanel` /
  `withSplitWidths`) that sanitize
  ranges — bottom height 5–95, split ratio 0.1–0.9, right rail 160–800 px — and return `null`
  for old snapshots so the page keeps its defaults. A non-boolean `open` or a bogus
  `activeTab` drops the whole bottom-panel block — "half-restored UI state is worse than none".
- Saves are debounced (500 ms default; the page uses 700 ms for layout changes and 400 ms on
  dirty-buffer capture), flushed on `beforeunload`, and on a quota error the snapshot is
  retried **once without dirty buffers** (the layout survives even when buffers don't fit).

## 4. The file-operation API contract

**Every file-touching route imports shared helpers from `@/lib/scripts`** (1,442 lines).
The common shape:

- `export const runtime = "nodejs"` and `export const dynamic = "force-dynamic"` — these
  routes touch `fs` and must never be statically evaluated or run on an edge runtime. (The
  two plain listing routes `/api/folders` and `/api/projects` declare neither.)
- POST + JSON body; an unparsable body is a 400 `{ "error": "Invalid JSON body." }` (the
  multipart route `/api/upload-zip` says `"Expected multipart/form-data upload."` instead).
- Success is `{ ok: true, … }`; failure is `{ error: string }` with a meaningful status code (400/404/409/413/415/500).

**Root resolution** (`getScriptsRoot()`): the active project root (module state set via
`/api/projects`, persisted atomically — temp file + `fs.rename` — to
`<defaultRoot>/.praxis/active-project.json`) → the `SCRIPTS_ROOT` env var (Docker/standalone;
plus a standalone-chdir climb-out) → the default `python_scripts/` directory. Project
switches are vetted by `projectRootRejectionReason()` + `FORBIDDEN_ROOT_NAMES` (19 reserved
names: `node_modules`, `.next`, `.git`, `.svn`, `.hg`, `public`, `src`, `.vscode`, `.idea`,
`prisma`, `db`, `mini-services`, `scripts`, `out`, `dist`, `build`, `.cache`, `.turbo`,
`.vercel`) — drive roots, the app's own directory, and dot-folders are rejected with
readable reasons.

**The sandbox guard** — every per-file route resolves paths through
`resolveScriptPath(folderSlug, fileSlug)` in `src/lib/scripts.ts`, which rebuilds the path from
deslugged names and then contains it:

```ts
// A resolved path must stay inside the scripts root, and must be a real file.
const rel = path.relative(scriptsRoot, absPath);
if (rel.startsWith("..") || path.isAbsolute(rel)) {
  return null;
}
```

Slugs are base64url (`slugify`/`deslugify` — lossless for any Unicode name), so raw
traversal strings never reach the path builder; `.py`-only unless `{anyKind: true}`. A
file's slug always encodes its **relative path inside the folder** (nested files included).
Sub-folder paths go through `sanitizeSubPath` (rejects `..`, `\`, leading/trailing `/`,
dot-prefixed and empty segments); renames must match
`NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _\-.()]{0,200}\.[A-Za-z0-9]+$/`, stay within the source
directory, and return **409** when the destination exists. `fs.rename` is used for moves (atomic on the same
filesystem). Every `file-write` (and `import-py`) captures pre-write
content and saves a local-history snapshot through the shared `saveLocalHistorySnapshot`
(best-effort, pruned to the newest 50 per file under `os.tmpdir()/praxis-local-history/`).

**Slug addressing — the two forms.** Data-file routes (`/api/data-file`, `/api/data-sheet`)
accept the preferred `folder=<slug>` + `file=<base64url slug of the file's relative path>`
form (resolves nested files; `/` allowed) OR the legacy `name=<plain filename>` form that
resolves against the **folder root only** — clients must send `file=<slug>` whenever the
listing provides one (`DataFileInfo.slug` from `/api/folders`, alongside `dir`/`path`), or
nested data files (`"Data Files/x.csv"`) 404. The Data File Browser keys its selection by the
entry's `path` (two subfolders may share a basename) and resolves "Open in editor" by slug
→ path → bare name in that order.

**Watching** is `fs.watch`, not polling: `POST /api/watch` opens an SSE stream on one file (`watching` → debounced 500
ms `changed` events → `timeout` after 5 minutes), and
`/api/watch-dir` watches a folder recursively and invalidates the 5-second folders cache on
every event.

**Archive/zip family.** `/api/folder-zip` (GET) and `/api/batch-zip` (POST) stream downloads
under `ZIP_LIMITS = { maxEntryBytes: 512 MB, maxTotalBytes: 2 GB, maxEntries: 20,000 }`;
`/api/compress` writes the zip ON DISK (never overwrites — `name (2).zip` counters);
`/api/upload-zip` imports a zip (≤ 200 MB) as a new project or into a folder; `/api/archive`
lists/extracts archives inline (≤ 512 MB) with capability-gated format support (zip always;
tar/tgz/tbz2/txz via system `tar`; single-file gz always via node:zlib; xz/bz2 via
`runStream -dc`; rar via the built-in WASM `node-unrar-js`, else `unrar`, else 7-Zip with
the RAR codec; 7z via the vendored `bin/7za` probed first). The full per-route contract
lives in [READMEs/API-FILES-FOLDERS.md](./READMEs/API-FILES-FOLDERS.md).

## 5. Quality gates (the safety net)

Three gates, run in this order by `bun run check` (and by any external pipeline you wire up):

1. **`bun run typecheck`** — `tsc --noEmit` against `strict: true` TypeScript (`noImplicitAny: false`; build-time tsc is
   skipped via
   `typescript.ignoreBuildErrors: true` because tsc + turbopack OOMs on 4 GB machines — the
   standalone typecheck is the gate).
2. **`bun run lint`** — ESLint behind `scripts/lint-with-budget.mjs`: a **warning budget
   ratchet**. The budget lives in `.lint-warning-budget` (currently **0** — warning-free
   since the lint-debt cleanup) and may only move **down**. Errors always fail;
   only the warning count *above* the budget fails. (`bun run lint:raw` is the ungated
   escape hatch. The script resolves a real `node` binary because eslint under bun's
   compat layer dies on this codebase.)
3. **`bun run test`** — the Vitest suite (§6). The same files also pass under Bun's own
   `bun test` runner — the suite is runner-agnostic by contract (see §6).

The same spirit governs file sizes: `max-lines` errors at 2,000 lines for every new file, with
the pre-existing monoliths grandfathered at exactly their current size (§8) — a budget may
only move down.

## 6. Testing architecture

- **Unit suite** — Vitest, `environment: "node"`, `include: ["src/**/*.test.ts"]`, alias
  `@` → `src`. jsdom is deliberately avoided: the tested modules are pure logic, and the
  few browser-facing stores mock `window` through the runner-compat shim's `stubGlobal`
  (see below). **105 test files** (103 in
  `src/lib/__tests__/` + 2 in `src/layout/__tests__/`), **1,911 `it`/`test` declarations**,
  including a fixtures directory (`mock-langserver.mjs`, a protocol-faithful fake Pyright
  used by the LSP tests — driven by `MOCK_LOG`/`MOCK_DELAY_MS` env vars and `KILL_SERVER` /
  `PUBLISH_DIAG` / `CROSS_FILE` text markers).
- **Runner-agnostic by contract** — the same 105 files pass under `vitest run` AND
  `bun test` (Bun remaps `"vitest"` imports onto `bun:test`, which lacks
  `vi.stubGlobal` / `vi.unstubAllGlobals` / `vi.advanceTimersByTimeAsync`).
  `src/lib/__tests__/helpers/runner-compat.ts` shims those three on the surface both
  runners share; suites that pin `process.env.*` restore it in `afterAll` (bun shares
  one process across files — vitest isolates per-file workers); and the root
  `bunfig.toml` (`[test] pathIgnorePatterns = ["e2e/**"]`) keeps `bun test` from
  loading the Playwright specs. Write new tests accordingly (CONTRIBUTING.md §Running
  the tests).
- **E2E suite** — Playwright, 23 specs / 90 tests (general, content-named files —
  `smoke`, `ui-surfaces`, `show-less-clip-regressions`, the `diff-support` /
  `html-style-css` / `zigzag-alignment` / `edit-zigzag-parity` / `css-view-worker-cache-identity`
  highlighting family, `undo-clipboard-modals`, `history-settings-tab`, `editor-undo-quality`,
  the `remaining-issues` / `final-fixes` / `ux-fixes` / `ui-fixes-batch-pill` regression
  families, and the run/export/tooling specs): app shell + folders API + health, a real Python run through
  the API, UI open/run with a zero-console-errors assertion, security headers, stdin
  rejection for unknown runs, markdown view/edit, the Show-Less clip regression, split-pane
  gutters, untitled-draft Save As, plus the pinned surfaces (the patch view, both
  history modals/panels, the zigzag parity, the History settings tab). The config is **serial, single-chromium (one
  worker), 120 s timeout, zero
  retries** — flakiness is fixed, not retried. The
  `webServer` boots `bun run dev` locally or `bun run start` when
  `PRAXIS_E2E_SERVER=prod` (CI runs the production build).
- **Contract tests** — `scripts/check-examples.ts` renders every one of the 3,700 embedded
  examples and pins the corpus contract (exactly 2,150 Python examples; 4 generated
  categories × 200; 14 categories × 25; every non-Python language exactly 50; duplicate
  IDs fail).

## 7. The Pyright language-server sidecar

Pyright runs as a managed sidecar process (spawned `--stdio`, single instance, crash-budgeted)
and provides cross-file F12 definition jumps, typed hovers, project-wide F2 rename with
preview, and live diagnostics. Every feature debounces on **both** sides of the wire, and
every gesture falls back to the pre-LSP text heuristics when the server is missing or dead —
the sidecar is an accelerator, never a dependency.

### 7.1 Module ownership

Ten modules, each with exactly one job: the manager (`src/lib/pyright-lsp.ts`) owns the
process, `lsp-jsonrpc` owns framing, `lsp-debounce` owns time, `lsp-mapping` owns
slugs ↔ URIs, `lsp-request` owns guards, `pyright-client` owns the fetch layer, seven thin
routes own HTTP, the hook owns React, and `editor-lsp-actions` owns the decision ladder. **Full
contract → [READMEs/ARCHITECTURE-PYRIGHT-LSP.md](./READMEs/ARCHITECTURE-PYRIGHT-LSP.md#module-ownership).**

### 7.2 Process lifecycle

`stopped → starting → ready`, with a crash path through `failed` back to `starting`, a
3-restart budget (forgiven only after the instance has served a real request), then
`unavailable` (negative-cached 30 s). The launch ladder is `PRAXIS_PYRIGHT_PATH` →
`node_modules/pyright/langserver.index.js` → `pyright-langserver` on PATH — never `npx`, and
never a shell (`shell: false`, `windowsHide: true`). Interpreter changes perform a clean
restart with a new generation. **Full
contract → [READMEs/ARCHITECTURE-PYRIGHT-LSP.md](./READMEs/ARCHITECTURE-PYRIGHT-LSP.md#process-lifecycle).**

### 7.3 Debouncing invariants (the two-sided contract)

Typing syncs on a 300 ms trailing edge (1,500 ms max wait), hovers on 150 ms (600 ms max
wait), diagnostics poll at 1,500 ms, the server coalesces didChange at ~120 ms — and **user
gestures (F12 / ⇧F12 / F2) are never debounced**. **Full
contract → [READMEs/ARCHITECTURE-PYRIGHT-LSP.md](./READMEs/ARCHITECTURE-PYRIGHT-LSP.md#debouncing-invariants--the-two-sided-contract).**

### 7.4 The fallback ladder

Ask the sidecar first; if there is no answer, run the pre-LSP text heuristics (`wordAt` +
`/api/full-text-search`), with the AST-lite parser in `python-symbols.ts` as the floor that
always works offline. **Full
contract → [READMEs/ARCHITECTURE-PYRIGHT-LSP.md](./READMEs/ARCHITECTURE-PYRIGHT-LSP.md#the-fallback-ladder).**

## 8. File-size budget ledger

Enforced by `eslint.config.mjs` (`max-lines`). Default cap: **2,000 lines** for any new
file. The pre-existing monoliths are grandfathered at exactly their line count on
2026-11-21 (Phase 2); **a budget may only move down** — extract a module, then lower the
number in the same change. `src/lib/examples-data/**` is exempt (content library, not
logic). Adding one line to a grandfathered file fails lint; new files never get an override.

| File                                    | Budget (lines)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
|-----------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `src/app/page.tsx`                      | 15,672 → 16,537 → 16,707 → 16,787 → 16,880 → 16,998 → 17,170 → 17,252 *(Run All live-progress + the dynamic folder Format batch + clean launch; final: app-styled Run-All confirm, live batch-output refresh, discard-and-switch guard fixes, manual session restore; the footer Run-All background chip + per-file-end result caching + the batch-completion panel refresh for the open file + the rail's visible thin scrollbar; final-fixes: the Line & Memory Profile output dialog wiring, the advanced Scheduled Runs tick delegation to the pure `computeTickPlan`, the DuckDB picker retarget and the Dependency Manager make-working-env pass-through; round 2: the Profile tab's run-history state + menu handler + panel mount and the schedule outcome-stamping effect — the surfaces live in `line-profile-panel.tsx` / `scheduler-dialog.tsx`; round 3: the "export EVERYTHING" wiring — `collectExportExtras` + the `exportSectionFlags` gates and the eight report handlers appending the tab sections, thin glue over `lib/full-export.ts`; round 5: the completed exhaustive-deps arrays — most notably the menu accelerator table's full 155-entry dependency list — raised the honest count to 17,212; budget 17,220, the ledger's first documented upward move, justified in `eslint.config.mjs`; editing round: 17,252 — the settings-live fix (`projectOverridesRef` mirror + the `mirrorProjectSettings` settle path that lands the final merged settings and re-broadcasts after the `.praxis/settings.json` write, so a saved toggle reaches open files); budget 17,260, the second documented upward move; "start unloaded" round: 17,042 — a DOWN move: the status bar / Footer + its live chips moved out to `components/status-footer.tsx` (the round's fixes — projectLoaded gate, landing-state wiring, restore-session/hist load-project flows, the pagehide param strip — landed in the freed space); undo/clipboard round: 17,153 — another DOWN move: the breadcrumbs bar mount + the EditorBreadcrumbs wrapper + the PythonSymbol import were REMOVED (the file-name strip was redundant above the editor), which more than paid for the new UndoHistoryDialog / ClipboardHistoryDialog mounts, the Ctrl+Shift+V chord, the clipboard capture init and the context-aware Data-tool flags)*                                                                          |
| `src/components/folder-tree.tsx`        | 10,520 → 11,530 → 11,562 → 11,573 *(folder Format menu + precomputed row stats + rAF scroll; final: 900px overscan + rAF-coalesced row measurement; round 5: the 41 completed `toast`/constant dep arrays + `VIRTUAL_ROW_ESTIMATE` hoisted to module scope; "start unloaded" round: the no-project landing state — Open the default project / Browse / Upload ZIP buttons)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/components/code-viewer.tsx`        | 8,596 → 9,112 → 9,133 → 9,105 → 9,140 → 9,142 → 9,189 → 9,217 *(final: live-buffer programmatic edits + the discardEdits imperative; : comment continuation in both Enter paths; round 2: the typing hot-window machinery was DELETED in favor of the shared `code-viewer-edit-backdrop.tsx` — net −28 lines; round 4: the pre-edit caret capture + the stale-guarded `restoreCaretAfterEdit` caret-race fix + the widened undo coalesce window; round 5: `BUILTIN_TAB_SNIPPETS` hoisted to module scope + ten completed dep arrays; editing round: the beforeinput capture the round-4 fix DOCUMENTED but never wired + the structural-edit coalescing close (typing after Enter is its own undo group) + the synchronous suspend re-arm in undoFn/redoFn; "start unloaded" round: the beforeinput historyUndo/historyRedo seal — OS-level undo routes to the snapshot stacks; undo round: 9,154 — a DOWN move: the hand-rolled snapshot arrays + their coalescing bookkeeping were replaced by the shared `lib/editor-undo.ts` engine, and the programmatic push sites collapsed onto `pushGroup`; remaining-issues round 2: 9,205 — the stale-DOM seal (handleEditChange glues the textarea DOM value to the buffer in the same task) + the synchronous DOM write + caret placement in undoFn/redoFn; mode-switch round: 9,217 — the dictionary-add undo branch now consumes the keystroke before returning, plugging the editor's LAST native-undo leak; undo/clipboard round: 9,280 — undoFn/redoFn's restore bodies collapsed onto the shared `restoreUndoSnapshot` (the same suspend/DOM-seal/caret-guard mechanics, now also the Undo History modal's jump path), plus the undo CONFIGURE effect (grouping timeout + max size, live via praxis:settings-saved), the UndoHistoryRegistry registration and the praxis:clipboard-insert paste listener)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `src/components/file-viewer.tsx`        | 7,729 → 8,172 → 8,195 → 8,202 → 8,348 → 8,259 *(final: the praxis:file-viewer-discard round-trip; : comment continuation in both Enter paths; round 5: dep-array completion + two stale directives pruned; editing round: the undo overhaul — per-change coalesced snapshot stacks (every edit group undoable, the 30-keystroke deep-undo pacing retired from this editor), the beforeinput pre-edit selection capture, stale-guarded caret restores (`restoreEditCaret` / `restoreEditSelection`), the stacks + window reset on file switch / cancel / discard, LIVE `ta.value` reads in the Enter / auto-pair / Tab / line-op / paste / template paths, and the buffer-ref sync in every seed path; "start unloaded" round: the native-undo seal — the keydown chords are ALWAYS consumed (an exhausted stack is a no-op), the context menu's execCommand undo/redo fallbacks removed, and the beforeinput history guard re-routes OS undo — the "multiple Ctrl+Z hallucinates" leaks; undo round: 8,356 — the snapshot arrays moved to the shared `lib/editor-undo.ts` engine, the 160 ms typing hot-window DELETED (the edit backdrop is now the keep-color `EditHighlightBackdrop`), and the `praxis:file-viewer-undo` / `-redo` listeners serve the Edit menu for non-Python kinds; remaining-issues round 2: 8,420 — the view-mode-switch unsaved-changes guard (cancelEdit → the IDE AlertDialog, performCancelEdit on confirm) + the autosave content mirror + the stale-DOM seal in handleEditChange/popFmtUndo/popFmtRedo, and `prismLanguageFor` extracted to `lib/prism-language.ts` to stay under the 8,500 max-lines ceiling; mode-switch round: 8,259 — a DOWN move: every grammar-kind source view (raw twin / Markdown Source / HTML Source + Split) now renders through the worker-backed `WorkerOrPlainHighlightBlock` with the shared `lib/SourceViewStyle.ts` builder, `CodeViewSurface` was extracted to `components/CodeViewSurface.tsx`, and the file also dropped under the 500 KB Babel deoptimization threshold (496 KB → 489 KB) that trips the React-compiler preserve-manual-memoization lint gate; undo/clipboard round: 8,326 — popFmtUndo/popFmtRedo collapsed onto a shared `restoreUndoSnapshot`, plus the undo CONFIGURE effect, the UndoHistoryRegistry registration (the modal's jump path for non-Python kinds) and the praxis:clipboard-insert paste listener)* |
| `src/components/toolbox/tool-extra.tsx` | 6,660                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `src/components/settings-dialog.tsx`    | 6,413 → 7,316 → 7,465 → 7,588 → 7,740 *(settings rows grew labels/hints; round 3: the Export tab — eleven section checkboxes + the one-click default reset; line budget 7,500; editing round: the ligature row's default-off note; undo/clipboard round: the Undo + Clipboard sections in the Editor tab; History-tab round: BOTH sections moved into the NEW dedicated History tab and the clipboard section grew the full Windows-style capture set (minimum entry size, duplicate policy, row preview length, record-app-copies, the open-panel button) + the nine search-index entries; budget 7,800)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/components/menu-bar.tsx`           | 4,151 → 4,455 → 4,546 *(final-fixes: the new-CV About The Author dialog + ORCiD/LinkedIn/Scholar rows; round 3: the Focus menu's dynamic session controls fed by `lib/focus-state.ts`; undo round: 4,568 — Undo/Redo now serve BOTH editors (routed by kind) and the "Praxis-Managed Undo History" checkbox joined the Edit menu; budget 4,570, an upward move justified in `eslint.config.mjs`; tooltip round: 4,613 — the quick-action Run button moved onto the styled Tooltip bridge (aria-disabled + a click guard, so its tooltip shows while inert) and every capability-gated Run/Go tooltip now names its file types; the menubar/dropdown `title`→styled-tooltip bridge itself (disabled items included) lives in `ui/menubar.tsx` / `ui/dropdown-menu.tsx`)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/components/output-panel.tsx`       | 3,687                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `src/components/diagnostics-panel.tsx`  | 2,997                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `src/components/chart-preview.tsx`      | 2,560                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `src/lib/ambient.ts`                    | 2,409                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `src/components/ai-chat-sidebar.tsx`    | 2,388                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `src/components/notebook-view.tsx`      | 2,104 → 2,180 *(round 2: the per-cell keep-color EditHighlightBackdrop swap replaced the shared hot-flag; the growth over 2,104 is the earlier comment-continuation wiring)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/components/dev-toolbox.tsx`        | 2,027                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

The companion warning budget is `.lint-warning-budget` = **0** (baseline 368 on
2026-11-21, ratcheted 368 → 367 → 360 → 358 by the Phase 2/2b/3 extractions, → 255 by
the extraction rounds, → 253 by the round-3 cleanups, then → **0** by the round-5
lint-debt cleanup that eliminated all 253 warnings — dead code, escapes, prefer-const,
every exhaustive-deps array, the memoization alignments and the stale directives) —
same rule: down only, and at zero it means any NEW warning fails `bun run lint`. The
four React-Compiler rules that remain **off** (`set-state-in-effect`, `refs`, `globals`,
`immutability`) cover 83 pre-existing render-pattern advisories across 30+ files — a
separate, deliberate refactor (see the note in `eslint.config.mjs`).

## 9. Where the docs live

The documentation set is part of the repo and versioned with the code. The root directory
holds only [README.md](./README.md) and this file; every detailed reference lives in
[`READMEs/`](./READMEs/):

| Document                                                                                                                                                         | Scope                                                            |
|------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------|
| [README.md](./README.md)                                                                                                                                         | Orientation, quick start, deployment, the documentation index    |
| [READMEs/FEATURES-OVERVIEW.md](./READMEs/FEATURES-OVERVIEW.md)                                                                                                   | Every feature, tool and menu option (the 15 menus, item by item) |
| [READMEs/README-FEATURES.md](./READMEs/README-FEATURES.md)                                                                                                       | Deep per-category feature reference                              |
| [READMEs/SHORTCUTS.md](./READMEs/SHORTCUTS.md)                                                                                                                   | Every keyboard shortcut (52 rebindable + all fixed keys)         |
| [READMEs/SETTINGS-REFERENCE.md](./READMEs/SETTINGS-REFERENCE.md) · [READMEs/README-SETTINGS.md](./READMEs/README-SETTINGS.md)                                    | Every setting/default/option · the prose guide + catalogues      |
| [READMEs/API-CONTRACTS.md](./READMEs/API-CONTRACTS.md)                                                                                                           | All 127 API routes with methods, params, bodies, responses       |
| [READMEs/README-PROJECT-LAYOUT.md](./READMEs/README-PROJECT-LAYOUT.md)                                                                                           | The directory tree with counts                                   |
| [READMEs/CONTRIBUTING.md](./READMEs/CONTRIBUTING.md) · [READMEs/SECURITY.md](./READMEs/SECURITY.md) · [READMEs/CODE_OF_CONDUCT.md](./READMEs/CODE_OF_CONDUCT.md) | Contribution, security and conduct policies                      |
