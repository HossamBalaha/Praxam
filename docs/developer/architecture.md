# Architecture

```{admonition} TL;DR
:class: tip
The load-bearing architecture contract: the layer map (the app shell, components, lib modules, hooks, data and API routes), the core layout invariants, the state-management rules that govern data flow through the app, the file-operation API contract, the quality gates, the testing architecture, the Pyright sidecar, the file-size budget ledger and the deployment topologies. Every rule is written from the code and enforced by a module, a test or a lint gate, with the file names given so you can verify each claim — this is the contributor's source of truth for layers, data flow and design decisions. Long topics live in the merged sub-contract under docs/reference/.
```

This document describes the load-bearing rules of the codebase: the layer map, the layout invariants, the
state-management contract, the file-operation API surface, the quality gates, and the testing architecture. It is
written **from the code** — every rule below is enforced by a module, a test, or a lint gate, and the file names are
given so you can verify each claim. The one-page orientation map that used to sit beside it (the stack summary, the
deployment topologies) is folded in here — §10 carries the topologies, and §1 covers the stack.

Long topics live in the merged sub-contract file under `docs/reference/`, one section per topic:

- [docs/reference/architecture-reference.md](../reference/architecture-reference.md#split-panes) — §2.1–2.2, the
  split-pane engine.
- [docs/reference/architecture-reference.md](../reference/architecture-reference.md#text-and-overlay-layers-share-one-scroll-container) —
  §2.3–2.5, overlays, scrolling, progressive rendering, the highlight worker.
- [docs/reference/architecture-reference.md](../reference/architecture-reference.md#the-pyright-language-server-sidecar) —
  §7, the Pyright sidecar.

Companion references (content, not rules): the feature map [Feature Overview](../features-overview.md), the settings
catalog [Settings Reference](../settings.md), the key map [Shortcuts](../shortcuts.md), and the full route
inventory [API Reference](../reference/api-reference.md).

---

## 1. The layer map

The app is a **Next.js application with a JSON API**: the IDE itself is one page (`src/app/ide/page.tsx` + the root
`src/app/layout.tsx`), the public website renders from the sibling marketing pages under `src/app/`, and everything else
is either a component, a pure lib module, or an API route.

| Layer              | Contents                                                                                                                                                                                                                                 | Rule                                                                                                                                         |
|--------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------|
| `src/app/`         | `ide/page.tsx` (21,560 lines — the orchestrator monolith, being decomposed), `page.tsx` (the 324-line marketing landing page), `layout.tsx`                                                                                              | The only place allowed to wire top-level components together.                                                                                |
| `src/app/api/`     | **150 `route.ts` files** across 124 top-level route folders (+ 2 non-route helpers: `local-history/list/route-helpers.ts` and `lsp/lsp-dispatch.ts`)                                                                                     | The **only** layer allowed to touch `fs`, `child_process`, or the network. No React.                                                         |
| `src/components/`  | 170 app components directly (+ 15 in `toolbox/`, 3 in `settings/`, 6 in `site/`; `DiffFileView.tsx`, `collab-how-it-works.tsx` and `collaborate-menu.tsx` are among the direct children) and 32 shadcn/ui primitives in `components/ui/` | Browser-only. May call `/api/*`, never `fs`.                                                                                                 |
| `src/lib/`         | 235 pure modules directly (+ `examples-data/` with 91 content modules, + `__tests__/` with 182 test files and the `fixtures/mock-langserver.mjs` mock server)                                                                            | Pure logic: string transforms, parsers, localStorage stores. Imported by both routes and components — must not import React components back. |
| `src/layout/`      | `split-pane-engine.ts`, `code-overlay-engine.ts`                                                                                                                                                                                         | Pure geometry engines (zero React/DOM), unit-tested in `src/layout/__tests__/`.                                                              |
| `src/hooks/`       | 8 hooks (`use-keyboard-shortcuts`, `use-pyright-lsp`, `use-tab-lifecycle`, `use-live-lint-diagnostics`, `use-examples`, `use-pwa-install`, `use-smart-paste`, `use-toast`)                                                               | React glue over lib modules.                                                                                                                 |
| Workers            | `highlight-worker.ts` (syntax), `extensions-worker.ts` (extension sandbox)                                                                                                                                                               | Run off the main thread; communicate by structured-clone JSON protocols.                                                                     |
| `e2e/`, `scripts/` | 38 Playwright specs / 128 tests; 21 build/dev/verify scripts                                                                                                                                                                             | Test and tooling surfaces.                                                                                                                   |

```mermaid
flowchart TD
    Page["src/app/ide/page.tsx<br/>the IDE page (71 lazy imports, all ssr: false)"] --> Components["src/components/<br/>170 browser components"]
    Page --> Hooks["src/hooks/<br/>8 React hooks"]
    Components --> Layout["src/layout/<br/>2 pure geometry engines"]
    Components --> Workers["Workers<br/>highlight + extensions (off the main thread)"]
    Components --> Lib["src/lib/<br/>235 pure modules — no React imports"]
    Hooks --> Lib
    Components -->|"fetch /api/*"| Proxy["src/proxy.ts<br/>opt-in bearer auth + 3-class rate limits"]
    Proxy --> Routes["src/app/api/<br/>150 routes (nodejs runtime)"]
    Routes --> Lib
    Routes -->|"the ONLY layer allowed"| Host["fs · child_process · network"]
```

Data flow is one-directional: **components → API routes → lib/fs**. The page uses 71 `next/dynamic` lazy imports (all
`{ ssr: false }`) so the initial bundle stays small; the API layer is where the sandbox, rate limiting, and auth
(`src/proxy.ts`) live. Cross-component signalling uses the window event bus (§3.3), not shared mutable stores (one
deliberate exception: `src/lib/focus-state.ts`, a tiny `useSyncExternalStore` store that publishes the Focus timer's
live mode/phase/clock so the navbar's session controls can re-label themselves without re-rendering the page — the same
pattern's exemption is documented in §3.3). The "export EVERYTHING" pipeline is the mirror of the run-mode exports:
`src/lib/full-export.ts` collects one section per bottom-panel tab (fetch-based surfaces via `Promise.allSettled`, never
throwing) and renders the SAME document into per-format additions for all eight report exports; the gates live in
`Settings.exportSections` (`settings.ts` — the registry, the default-checked contract and the per-key project merge).

The page's top-level layout, in render order: `MenuBar` → `FocusSessions` → sidebar `FolderTree` → editor column
(`EditorTabs` + `WorkspaceWelcome` / `FileViewer` / `CodeViewer` / `SplitFilePane` / `EmptyState`) → bottom dock
(`OutputPanel`, `DiagnosticsPanel`, `TodoPanel`, `TestsPanel`, `ConsolePanel`, `PlotsPanel`, `TerminalPanel`) → right
`AiChatSidebar` → overlays (`VariableGridDialogHost`, `TemplatePickerDialog`, `FolderPickerDialog`, `ShortcutsDialog`,
`TabSwitcherOverlay`, `PerfHud`, `OfflineIndicator`).

## 2. Core layout invariants

The editor layout is governed by two pure engines in `src/layout/`. Their invariants are the difference between an IDE
that feels solid and one that drifts.

### 2.1 The gutter invariant — *N panes ⇒ exactly N − 1 gutters*

A layout with `N` panes renders exactly `N − 1` draggable gutters, and a gutter drag redistributes width **only within
its own pair**. `split-pane-engine.ts` is the single source of truth (`gutterCount`, `gutterIndices`,
`panePairForGutter` — the last returns `null` on a wiring mistake instead of guessing). The pane cap is
`MAX_SPLIT_PANES = 4`; each pane keeps `SPLIT_SHARE_FLOOR = 10`% when its pair can afford it. **Full
contract → [docs/reference/architecture-reference.md](../reference/architecture-reference.md#split-panes).**

### 2.2 The share invariants

Pane shares are **whole integer percents summing to exactly 100**, `sizes.length === panes.length` always (hidden panes
keep theirs), the group width clamps to `[10, 90]` (`SPLIT_GROUP_WIDTH_MIN`/`MAX`), and at most 4 panes exist.
`splitLayoutViolations(state)` audits all of this after every transition in a 500-step randomized test storm;
`restoreSplitLayout` never trusts a corrupt saved snapshot — it falls back to equal shares. Visibility is deliberately
orthogonal to content: the menu toggle hides the group without clearing it. **Full
contract → [docs/reference/architecture-reference.md](../reference/architecture-reference.md#the-share-invariants).**

### 2.3 Text and overlay layers share ONE scroll container

All decoration layers (squiggles, fold chevrons, diff/coverage strips, spell chips, blame gutter, rainbow brackets) are
absolutely-positioned children of the **same** `overflow-auto` scroller as the text, so they scroll for free and are
positioned by the pure math in `code-overlay-engine.ts` (`lineTopOf`, the ±40-line overlay window with 20-line
hysteresis, `viewRowTopOf` returning `null` for hidden rows). **Full
contract → [docs/reference/architecture-reference.md](../reference/architecture-reference.md#text-and-overlay-layers-share-one-scroll-container).**

### 2.4 A clipping surface must never depend on measurement to clip

Overlays may depend on measurement (a stale rect displaces a decoration by a pixel until the `MutationObserver`
re-measures). **Clipping surfaces may not**: the collapsed "Show less" preview clips with CSS geometry only
(`overflow-hidden` + `overscroll-behavior: contain` + scroll-offset re-pinning), never with a measured "clip to this
height" — a stale measurement there would leak scrollbars or clip the wrong rows.
`e2e/show-less-clip-regressions.spec.ts` pins this behaviour. **Full
contract → [docs/reference/architecture-reference.md](../reference/architecture-reference.md#a-clipping-surface-must-never-depend-on-measurement-to-clip).**

### 2.5 Worker grammars must match the main-thread registry

Syntax highlighting runs in one module Web Worker with a JSON protocol (`{id, code, language}` → `{id, tokens}` /
`{id, error}`), an LRU cache of 96 results, and a `workerBroken` latch that falls back to a main-thread simple renderer.
The main-thread Prism registry (`src/lib/highlighter.ts`) and the worker registry (`src/lib/highlight-worker.ts`) are
**hand-maintained mirrors** (the same grammar set, plus the kind→grammar router in `lib/prism-language.ts`) — the mirror
is now PINNED by the 49-test parity suite (`src/lib/__tests__/highlight-worker-parity.test.ts`), so a registry that
drifts — wrong dependency order, a missing base grammar, a main-thread import that pulls extra mutating grammars — FAILS
CI instead of shipping a color-flickering editor. Adding a language remains three coordinated edits (worker registry,
main registry, the kind router), and the parity suite is the checklist. Since the EDIT-mode backdrops ride the same
worker pipeline too: `code-viewer-edit-backdrop.tsx` renders per-line runs from `flattenRuns`/`runsToLines` (exported
from `worker-highlight.tsx`) and refreshes them on the typing pause, which is why a worker-language addition now also
fixes the editor's keep-color typing backdrop for that language.

**Persistent colors on the edited lines:** the both-ends diff's edited MIDDLE no longer renders plain while the worker
refresh is in flight — `tokenizeSyncMain` (in `highlight-client.ts`) tokenizes it SYNCHRONOUSLY on the main thread
through the refractor/core singleton PrismLight populates (`highlighter.ts` registers on the same instance — one module,
zero extra bundle; the token→JSON serializer is shared with the worker via `highlight-serialize.ts`). Every buffer below
the shared 40 KB plain ceiling tokenizes the whole live buffer per keystroke (perfect full-context colors — undo/redo
jumps color instantly too), so the keystroke frame and the worker's pause refresh read the SAME full-context
tokenization and the colors cannot flip between them (this was raised from 24 KB — the old middle-region standalone
tokenization could disagree with the worker's full-context tree for constructs that span lines, which read as colors
flipping off/on while writing). When the worker is unavailable the snapshot is seeded and refreshed from the sync
tokenizer, so the backdrop keeps full colors with no worker at all; the old plain-while-typing behavior survives only
for the no-grammar case.

**Cache identity:** the highlight LRU cache in `highlight-client.ts` is keyed by `language + length + ContentHash64` — a
FULL-CONTENT 64-bit digest (two independent 32-bit FNV-style lanes folded over every character). The pre-fix key
(language + length + first/last 64 chars) was NOT content-unique: any same-length edit in the buffer's middle (a
replaced character — the most everyday edit there is) hit the PREVIOUS buffer's cache entry, and the worker's pause
refresh handed back its token tree, which the backdrop painted VERBATIM (`run.text` comes from the tree) — the
just-edited line visibly reverted / the undone "XXX" was back on screen until the next length-changing keystroke
re-tokenized. That was the SECOND, deeper root cause of both the residual "edited line turns black, then the color comes
back" flicker and the "XXX appears again after Ctrl+Z" sighting — the history stack was never corrupted, the view was
painting a stale cached tree. Collision odds for a realistic editing session are now ~K²/2⁶⁴; the end-to-end
no-stale-tree contract is pinned by `highlight-cache-identity.test.ts`, which drives the REAL worker module in-process
through a fake `Worker` (and fails against the old key, verified by temporarily restoring it).

**Worker-backed SOURCE views:** every grammar-bearing source view — the raw text twin every code kind renders, the
Markdown Source view, and the HTML Source + Split panes — now renders through `WorkerOrPlainHighlightBlock` (the same
block the Python editor's view uses) instead of the main-thread `react-syntax-highlighter`. The main-thread element
build for a large CSS/HTML file cost 300–650 ms per mount (measured: a 33 KB / 1,005-line CSS file cost ~330–350 ms, an
83 KB one ~570–650 ms), and EVERY view↔edit switch unmounted and remounted it — the "switching between view and edit
modes lags for CSS files" report. The worker block paints a metrically-identical `<pre>` SKELETON instantly (a REAL
`<pre>` with gutter chips, so the `CodeViewSurface` overlay metrics measure correctly at skeleton time), tokenizes off
the main thread, and its per-line span commit is ~10× cheaper (~40 ms for 1,000 lines); the LRU cache makes the switch
round-trips free. Pixel identity holds because ONE shared builder (`lib/SourceViewStyle.ts`) assembles the exact
`customStyle`/`lineNumberStyle` pair both the worker block and its main-thread `SyntaxHighlighter` fallback consume (the
theme merge runs through the same `createStyleObject` call react-syntax-highlighter itself uses); the whole worker path
is gated by Settings → Editor → "Web worker highlighting" and skipped for kinds with no grammar. The switch is pinned
end-to-end by `css-view-worker-cache-identity.spec.ts`: two view↔edit round trips on a ~30 KB CSS file with NO
main-thread long task above 300 ms.

**ALL THREE editing surfaces share the keep-color backdrop:** the Python editor (`code-viewer.tsx`), the Markdown studio
(`markdown-studio.tsx`) AND the multi-language file viewer (`file-viewer.tsx`) now render the SAME
`EditHighlightBackdrop` behind their transparent-text textareas. The file viewer was the last one still carrying the 160
ms typing hot-window — every keystroke swapped its whole backdrop to a plain `<pre>` (the "edited line turns black while
typing" flicker for every non-Python language); the hot-window state is gone and only the 40 KB permanent-plain perf
ceiling remains. The component takes an `overflowWrap` prop so the backdrop wraps `anywhere` exactly like the file
viewer's textarea (colors stay glued to the glyphs on long unbreakable tokens).

**The ONE sequenced undo engine:** both editors' undo/redo now runs through the shared, unit-tested `EditorUndoHistory`
(`src/lib/editor-undo.ts`) instead of two hand-maintained snapshot-array copies. The engine owns the whole policy —
numbered (`seq`) entries, 1500 ms typing-burst coalescing, structural-edit group boundaries, programmatic-rewrite groups
that invalidate the redo timeline, depth eviction, per-buffer `reset()` — and its contract is pinned by
`src/lib/__tests__/editor-undo.test.ts`. The native textarea undo stays SEALED in the default "managed" mode; Edit ▸
"Praxam-Managed Undo History" (backed by the `editorUndoHistory` setting) switches to the browser's default undo LIVE —
both editors re-read the mode on `praxam:settings-saved` and stand their interceptions down. The crash-recovery
dirty-buffer restore (the page-level workspace session's stored unsaved Python buffer) is GATED to editors the user has
not touched since the file opened (`page.tsx` re-checks `isEditMode()` / `getEditState()` inside the 120 ms restore
timer — the LIVE session wins; the pre-gate restore could materialize on a render AFTER the user had already typed and
pressed Ctrl+Z, resurrecting just-removed content and pushing ghost groups onto the history — the "XXX appears again"
report).

**Worker LOADING:** the in-app `new Worker(new URL("./highlight-worker.ts", import.meta.url))` pattern is broken in the
Turbopack PRODUCTION build (the generated bootstrap crashes with `SyntaxError: "[object Object]" is not valid JSON`, and
the emitted `.ts` asset is served as `video/mp2t`). The worker therefore ships as a PRE-BUILT static asset:
`scripts/build-highlight-worker.mjs` bundles `src/lib/highlight-worker.ts` into `public/highlight-worker.js`
(re-generated by every `bun run build`; the file is committed so `next dev` needs no build step),
`src/lib/highlight-client.ts` constructs it from the literal `/highlight-worker.js` URL, and the worker-only
`src/lib/worker-globals.ts` first-import sets `self.Prism.disableWorkerMessageHandler` before Prism evaluates (Prism's
built-in JSON-string message listener otherwise throws on the app's structured-clone messages). Changing the worker's
source now requires re-running the generator — `bun run build` does it automatically. **Worker FRESHNESS (the
stale-worker root cause):** the asset is rebuilt every release under the SAME URL, so it must never be served
cache-first — the service worker's static-asset branch (content-hashed `/_next/static` URLs only) now routes
`/highlight-worker.js` NETWORK-FIRST (fresh while online, last-good copy replayed only offline), purges every cached
copy on activation, and `src/lib/highlight-client.ts` itself deletes any cached worker entries from Cache Storage BEFORE
the first construction (guarded singleton — concurrent tokenizations cannot double-build). A browser that once ran an
older build otherwise kept tokenizing with the OLD grammar set — the "CSS inside `<style>` is uncolored in view/edit
mode, colors appear while typing, then vanish again" report. **Worker GRAMMAR REGISTRATION ORDER:** the registry is now
in STRICT DEPENDENCY ORDER — markup → clike → css (after markup, so `markup.tag.addInlined('style', 'css')` runs) → the
javascript family (after clike) → yaml → markdown (after markup + yaml) → graphql (after markdown) → the c family (after
clike) → markup-templating → php → the standalone grammars. The previous order listed languages by "popularity":
markdown ran 4th — BEFORE its `markup` (22nd) and `yaml` (5th) dependencies — so `Prism.languages.extend('markup', {})`
cloned undefined, the partial grammar crashed the worker module AT IMPORT (`languages.markdown[url].inside` is not an
object), `onmessage` was never wired and EVERY tokenize call in the app silently fell back to the main thread. `clike` —
the base of javascript/java/c/go/kotlin/dart/groovy/fsharp — was never registered at all (refractor/core bundles it on
the MAIN thread, which is why only the worker was broken), and `css` ran before `markup`, so the `<style>` embed never
happened. The PARITY is now pinned, not just intended: `src/lib/__tests__/highlight-worker-parity.test.ts` (49 tests)
drives the real worker module through a `self` shim and asserts byte-identical serialized trees between the worker and
the main-thread singleton for ALL 45 language ids the app can map — including the `<style>` embed tokens and the no-
`control-flow`-alias pollution check. **Main-thread grammar-set alignment:** `highlighter.ts` imports the DEEP
`react-syntax-highlighter/dist/esm/prism-light` entry — the package ROOT's ESM index re-exports `./prism`, which pulls
the FULL ~270-grammar `refractor` index onto the shared `refractor/core` singleton, and its extras MUTATE our grammars
(js-extras unshifts a `control-flow` alias onto javascript's keyword list, css gains nested runs) until the singleton's
trees diverged from the worker's — the same class of color-flip the core-alignment fix below closed, reintroduced
through the import graph. Both sides now register the SAME grammar set (the worker's 44 registry entries; the main
thread's 46 registrations minus the js/html/xml aliases the grammars own themselves, plus refractor/core's four bundled
bases — yaml now registered BEFORE markdown on both sides for the front-matter embed). **The stale-DOM seal:** both
editors' `handleEditChange` writes the buffer into the textarea's DOM value in the SAME task whenever it differs, and
the undo/redo pops place the snapshot's caret synchronously — a controlled textarea's DOM value only re-syncs when React
COMMITS, and on this heavy page that can land a frame or more behind a restore; a keystroke inside the window inserted
into the OLD DOM text and its onChange resurrected the just-undone content (the in-editor half of the "XXX appears
again" report — the session-restore gate fixed the page-level half). **The view-mode switch guard:** `file-viewer.tsx`'s
`cancelEdit` (the toolbar Cancel, the View segment button and the "Switch To View Mode" context row all funnel through
it) asks through the IDE-styled AlertDialog when the buffer is dirty, mirroring the Python editor's `confirmEditGuard`;
the viewer's AUTOSAVE mirrors the saved text into the view-mode `content` state so the dirty check only prompts when
edits would really be lost (the manual `handleSave` already did this — the autosave was the gap, and it also made the
post-autosave view render the pre-edit file). **Worker CORE ALIGNMENT:** the worker imports
`prismjs/components/prism-core` — the SAME clean base `refractor/core` builds on — instead of the full `prismjs` entry.
The full entry ships with the built-in markup / css / clike / javascript grammars already registered, so the refractor
grammar modules the worker then ran silently SKIPPED them, and its token trees disagreed with the main thread's exactly
where those built-ins own the grammar (the CSS inside an HTML `<style>` block was a colored `property` token while
typing and RAW PLAIN TEXT from the worker's pause refresh — the visible color flip while editing HTML). With the clean
core, both sides run the same grammar modules over the same base and produce identical trees for every language. **Full
contract → [docs/reference/architecture-reference.md](../reference/architecture-reference.md#worker-grammars-must-match-the-main-thread-registry).**

## 3. State management rules

### 3.1 Untitled drafts are memory-only — no implicit disk writes

Untitled drafts (the API-client `.http` scratch files) live **only in React refs** — `untitledHttpDraftsRef` and
`untitledHttpCounterRef` in `src/hooks/use-tab-lifecycle.ts` — never in `useState`, never on disk, never in
localStorage. The header of `src/lib/tab-lifecycle.ts` states the rule verbatim: *nothing writes to disk without an
explicit Save As; an untitled draft never blocks a tab switch, and never routes ⌘S into an editor that is not mounted*.
The machinery: `nextUntitledDraft(n)` mints `Untitled-N.http` tabs (`untitled-http-N` ids); `draftTabFor` builds the
dirty, untitled tab (empty slugs, `untitled: true`); `routeSaveIntent(activeTab, fileKind)` decides where a save goes
(`"open-save-as"` | `"file-viewer"` | `"code-viewer"`); `liveDraftIds(openTabs, closedTabHistory)` keeps the drafts
reachable through the reopen history; and `evictDeadDrafts` garbage-collects texts no live tab claims — "a draft freed
here is gone for good". `SAVE_AS_DEFAULT_NAME` is `"requests.http"`; `normalizeSaveAsName` appends the `.http` extension
but never invents a name for an empty input. Closed-tab history is capped at `CLOSED_TAB_HISTORY_CAP = 10`
(newest-first, deduped). The persisted session excludes untitled drafts by design — a reload drops them.

### 3.2 Client state is client state

Per-browser UI state (settings, fold state, bookmarks, zoom, layouts) lives in **`localStorage`** under `praxam.*` keys
(prefix from `src/lib/config.ts` — `STORAGE_PREFIX`, overridable via `NEXT_PUBLIC_STORAGE_PREFIX`). The server holds
**no per-user UI state**. Key families: `praxam.settings` (all settings, `src/lib/settings.ts`), `praxam.session`
(workspace session), `praxam.layout` (sidebar width + code panel height), `praxam.layout-preset`, `praxam.code-theme`,
`praxam.output-theme`, `praxam.language`, `praxam.collab.{identity,settings}`, `praxam.focus-{settings,stats,pos}`,
`praxam.ambient`, `praxam-custom-shortcuts`, `praxam-tab-order`, `praxam-pinned-tabs`, `praxam.run-history`,
`praxam.recent-{scripts,commands}`, `praxam.offline-writes`, `praxam-folded.<folder>.<file>`, `praxam.fold-state`,
`praxam.http.{envs,activeEnv,history,collections}`, `praxam.extensions.enabled`, and roughly 60 more (full inventory in
the storage-model section of {doc}`the Settings Reference <../settings>`).

The one deliberate exception: per-project overrides live in `<project>/.praxam/settings.json` on disk and are merged
key-by-key for map-shaped settings (`mergeProjectSettings`, `GET/POST /api/project-settings`), so the same project can
carry its own dictionary/spell-ignore/appearance overrides across machines. Project pins win for plain values;
map-shaped keys (`topRightQuickActions`, `formatLangIndent`, `formatLangAutoSave`) merge per key so a shipped empty
project map can never reset browser choices. `.praxam/` also carries `active-project.json` (the active project pointer),
`projects.json` (the created-projects registry), `notes.json`, `appearance.json`, and `spell-ignore.json`.

### 3.3 Cross-component communication uses the window event bus

Components signal each other with `CustomEvent`s on `window`, all named `praxam:*` — **~100 distinct names** (65 of them
dispatched or listened in `page.tsx`, 203 dispatch constructor sites repo-wide). The bus exists because `page.tsx`
orchestrates components that must not import each other. Highest-traffic events: `praxam:settings-saved` (13
dispatches / 12 listeners), `praxam:focus-command` (12), `praxam:refresh-folders` (9), `praxam:announce` (9),
`praxam:reveal-current` (7), `praxam:open-refactor-palette` (7), `praxam:split-editor` (5), `praxam:open-local-history`
(5), `praxam:git-refresh` (5), `praxam:find-usages` (5), `praxam:file-saved` (5), plus `praxam:goto-line`,
`praxam:term-cd`, `praxam:breakpoints-changed`, and `praxam:lsp-diagnostics` (dispatched by `use-pyright-lsp.ts` with
`{folderSlug, fileSlug, diagnostics}` in the detail). The contract: events carry a small serializable `detail`,
listeners clean up after themselves (every `addEventListener` has a paired `removeEventListener`), and **no event
handler writes files directly** — mutations go through API routes. Menu-bar events carry a monotonic `nonce`
(`nextMenuEventNonce()`), because `FolderTree` renders two instances (desktop + mobile drawer) that both listen — the
nonce set dedupes cross-instance echoes.

*Note : two editor-level behaviors deliberately do NOT ride the bus — the Enter comment continuation is a pure function
call inside each editor's keydown handler (`commentContinuationPrefix` in `lib/editor-block-ops.ts`, shared by the
Python and non-Python editors), and the Run-All background indicator is plain prop wiring (`batchRunning` /
`batchDone` / `batchTotal` / `onOpenBatchDialog` → the `Footer` component) because the footer already re-renders with
the page on every batch SSE event.*

*Note: the Focus timer's LIVE state is the one sanctioned shared-store exemption — `lib/focus-state.ts` publishes
`{mode, phase, remainingMs}` through `useSyncExternalStore` so the navbar's Focus menu re-labels its session controls ("
Countdown running · 24:59", " Pause · …", "Stop Session · …") on every tick WITHOUT the bus (an event per second would
be noise) and without lifting the timer into the page (the widget owns the countdown; the menu only reads the
snapshot).*

*Note: two more shared registries join that exemption — `lib/UndoHistoryRegistry.ts` and `lib/ClipboardHistory.ts`. The
Undo History modal needs the ACTIVE editor's undo stacks, but the two editors are never mounted together and the
FileViewer exposes no imperative handle: each editor REGISTERS `{getHistory, jumpTo, fileName}` (functions reading live
refs, so one registration per file stays fresh) on mount and unregisters on unmount — the page-level modal polls the
registry, no prop plumbing, zero page re-renders. The clipboard history store owns its own persistence (
`praxam.clipboardHistory`) and notifies through BOTH a subscribe set and the `praxam:clipboard-changed` event; its
capture hooks (the document `copy` listener + the `navigator.clipboard.writeText` wrapper installed once by
`InitClipboardHistory`) and the `praxam:clipboard-insert` paste channel (both editors insert at the caret through their
`handleEditChange` — ONE undo group, exactly like a normal paste) are the clipboard feature's bus names, alongside
`praxam:open-undo-history` (Settings → Editor → "Open timeline…" opens the modal).*

### 3.4 Heavy page state goes through refs when it must not re-render

`src/app/ide/page.tsx` holds 42 `useRef`s beside 119 `useState`s. Anything that changes faster than the UI should paint
lives in a ref: the run-sink map (`runSinksRef` — latest streamed result per file), the code cache (`codeCacheRef`
backed by `globalThis.__codeCache`, LRU-capped at `CODE_CACHE_MAX = 240`), the mtime validation map (`codeMtimesRef`),
the tab-state mirror (`tabsStateRef` — keeps the Ctrl+Tab handler free of stale closures), navigation history
(`navHistoryRef`), tab MRU order (`tabMruRef`, capped at 30), abort controllers (`runAbortControllersRef` — lets Stop
break an in-flight fetch before the first SSE event). Similarly `code-viewer.tsx` mirrors `contentRef`/`interpreterRef`
fresh on every render so imperative methods never read stale closures. Pointer-driven layout (split-gutter drags, panel
resize, sidebar resize) additionally goes through `rafThrottle` (`src/lib/raf-batch.ts`): one state commit per animation
frame, last arguments win — built because "each direct setState re-rendered the whole page component — the classic 'IDE
lags while resizing' source". Keystroke-frequency page state (cursor position, selection, word counts) goes through the
external store in `src/lib/footer-store.ts` (`useSyncExternalStore`, snapshots replaced only on actual change) instead
of page state — the fix for "editing is very slow like lagging".

### 3.5 The session snapshot is forward-compatible

`src/lib/workspace-session.ts` persists the workspace layout to localStorage key `"praxam.session"` (with a one-time
migration from the legacy `"praxam.session.v1"`): open tabs, active tab, split-pane snapshot, bottom panel, split
widths, dirty buffers (capped at `MAX_DIRTY = 12`, `MAX_DIRTY_BYTES = 262,144`, 3-day TTL), terminal sessions, and
console session id.

**final — the editor-tab session (`praxam.session` is the LAYOUT twin; the TAB session lives at `praxam.session.tabs`,
see `tab-session.ts`) restores per the `sessionRestore` setting, default "auto"** — a plain refresh auto-restores: the
launch effect (no URL deep link, no `?collab=` invite) dispatches `praxam:restore-session`, which loads the active
project on demand and runs `restoreSavedSession()` — tabs + active tab + split panes + caret + the bottom-panel layout,
all validated against the live folder listing. "ask" keeps the clean welcome screen with the one-click *Reopen last
session (N tabs)* button; "off" never offers it. The session SAVES on every change (armed by real use — `sessionArmedRef`,
whose flag the debounced writer captures at SCHEDULE time, never at fire time: a restore arms the saver synchronously
before the `openTabs` commit re-runs the effect, so a mount-scheduled timer reading the freshly armed ref while holding
the mount-time empty snapshot could persist `{tabs: []}` over the live session — the session-restore reopen-offer flake, closed
by the capture — so the transient empty load state can never clobber it), and the LAYOUT-snapshot writer is
ARMED-BY-CHANGE the same way: its mount/StrictMode run must never clobber the saved panel+console layout before the
restore reads it (the refresh-state fix; the restore reads the in-memory `wsRef` snapshot). The Console tab's
executed-code scrollback rides its own key (`console-scrollback.ts`) and rehydrates through the panel's lazy `useState`
initializer, continuing the In[N] numbering when the status ping re-adopts the still-alive kernel. URL deep links
(`?folder=&file=`) and collab invites always win over the saved session.

Forward compatibility rules:

- Snapshots carry `version: 1`; a **future** version is dropped wholesale rather than half-parsed (a new field can never
  crash an old client or vice versa).
- Newer *optional* fields are added through typed accessors (`readBottomPanel` / `readSplitWidths` / `withBottomPanel` /
  `withSplitWidths`) that sanitize ranges — bottom height 5–95, split ratio 0.1–0.9, right rail 160–800 px — and return
  `null` for old snapshots so the page keeps its defaults. A non-boolean `open` or a bogus `activeTab` drops the whole
  bottom-panel block — "half-restored UI state is worse than none".
- Saves are debounced (500 ms default; the page uses 700 ms for layout changes and 400 ms on dirty-buffer capture),
  flushed on `beforeunload`, and on a quota error the snapshot is retried **once without dirty buffers** (the layout
  survives even when buffers don't fit).

## 4. The file-operation API contract

**Every file-touching route imports shared helpers from `@/lib/scripts`** (1,642 lines). The common shape:

- `export const runtime = "nodejs"` and `export const dynamic = "force-dynamic"` — these routes touch `fs` and must
  never be statically evaluated or run on an edge runtime. (The two plain listing routes `/api/folders` and
  `/api/projects` declare neither.)
- POST + JSON body; an unparsable body is a 400 `{ "error": "Invalid JSON body." }` (the multipart route
  `/api/upload-zip` says `"Expected multipart/form-data upload."` instead).
- Success is `{ ok: true, … }`; failure is `{ error: string }` with a meaningful status code (400/404/409/413/415/500).

**Root resolution** (`getScriptsRoot()`): the active project root (module state set via `/api/projects`, persisted
atomically — temp file + `fs.rename` — to `<defaultRoot>/.praxam/active-project.json`) → the `SCRIPTS_ROOT` env var
(Docker/standalone; plus a standalone-chdir climb-out) → the default `python_scripts/` directory. Project switches are
vetted by `projectRootRejectionReason()` + `FORBIDDEN_ROOT_NAMES` (19 reserved names: `node_modules`, `.next`, `.git`,
`.svn`, `.hg`, `public`, `src`, `.vscode`, `.idea`, `prisma`, `db`, `mini-services`, `scripts`, `out`, `dist`, `build`,
`.cache`, `.turbo`, `.vercel`) — drive roots, the app's own directory, and dot-folders are rejected with readable
reasons.

**The sandbox guard** — every per-file route resolves paths through `resolveScriptPath(folderSlug, fileSlug)` in
`src/lib/scripts.ts`, which rebuilds the path from deslugged names and then contains it:

```ts
// A resolved path must stay inside the scripts root, and must be a real file.
const rel = path.relative(scriptsRoot, absPath);
if (rel.startsWith("..") || path.isAbsolute(rel)) {
  return null;
}
```

Slugs are base64url (`slugify`/`deslugify` — lossless for any Unicode name), so raw traversal strings never reach the
path builder; `.py`-only unless `{anyKind: true}`. A file's slug always encodes its **relative path inside the folder**
(nested files included). Sub-folder paths go through `sanitizeSubPath` (rejects `..`, `\`, leading/trailing `/`,
dot-prefixed and empty segments); renames must match `NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _\-.()]{0,200}\.[A-Za-z0-9]+$/`,
stay within the source directory, and return **409** when the destination exists. `fs.rename` is used for moves (atomic
on the same filesystem). Every `file-write` (and `import-py`) captures pre-write content and saves a local-history
snapshot through the shared `saveLocalHistorySnapshot` (best-effort, pruned to the newest 50 per file under
`os.tmpdir()/praxam-local-history/`).

**Slug addressing — the two forms.** Data-file routes (`/api/data-file`, `/api/data-sheet`) accept the preferred
`folder=<slug>` + `file=<base64url slug of the file's relative path>` form (resolves nested files; `/` allowed) OR the
legacy `name=<plain filename>` form that resolves against the **folder root only** — clients must send `file=<slug>`
whenever the listing provides one (`DataFileInfo.slug` from `/api/folders`, alongside `dir`/`path`), or nested data
files (`"Data Files/x.csv"`) 404. The Data File Browser keys its selection by the entry's `path` (two subfolders may
share a basename) and resolves "Open in editor" by slug → path → bare name in that order.

**Watching** is `fs.watch`, not polling: `POST /api/watch` opens an SSE stream on one file (`watching` → debounced 500
ms `changed` events → `timeout` after 5 minutes), and `/api/watch-dir` watches a folder recursively and invalidates the
5-second folders cache on every event.

**Archive/zip family.** `/api/folder-zip` (GET) and `/api/batch-zip` (POST) stream downloads under
`ZIP_LIMITS = { maxEntryBytes: 512 MB, maxTotalBytes: 2 GB, maxEntries: 20,000 }`; `/api/compress` writes the zip ON
DISK (never overwrites — `name (2).zip` counters); `/api/upload-zip` imports a zip (≤ 200 MB) as a new project or into a
folder; `/api/archive` lists/extracts archives inline (≤ 512 MB) with capability-gated format support (zip always;
tar/tgz/tbz2/txz via system `tar`; single-file gz always via node:zlib; xz/bz2 via `runStream -dc`; rar via the built-in
WASM `node-unrar-js`, else `unrar`, else 7-Zip with the RAR codec; 7z via the vendored `bin/7za` probed first). The full
per-route contract lives in [docs/reference/api-reference.md](../reference/api-reference.md).

## 5. Quality gates (the safety net)

Three gates, run in this order by `bun run check` (and by any external pipeline you wire up):

1. **`bun run typecheck`** — `tsc --noEmit` against `strict: true` TypeScript (`noImplicitAny: false`; build-time tsc is
   skipped via `typescript.ignoreBuildErrors: true` because tsc + turbopack OOMs on 4 GB machines — the standalone
   typecheck is the gate).
2. **`bun run lint`** — ESLint behind `scripts/lint-with-budget.mjs`: a **warning budget ratchet**. The budget lives in
   `.lint-warning-budget` (currently **0** — warning-free since the lint-debt cleanup) and may only move **down**.
   Errors always fail; only the warning count *above* the budget fails. (`bun run lint:raw` is the ungated escape hatch.
   The script resolves a real `node` binary because eslint under bun's compat layer dies on this codebase.)
3. **`bun run test`** — the Vitest suite (§6), the canonical gate. `bun test` loads the same files; the residual
   `bun:test` runtime gaps are stated in §6.

The same spirit governs file sizes: `max-lines` errors at 2,000 lines for every new file, with the pre-existing
monoliths grandfathered at exactly their current size (§8) — a budget may only move down.

## 6. Testing architecture

- **Unit suite** — Vitest, `environment: "node"`, `include: ["src/**/*.test.ts"]`, alias `@` → `src`. jsdom is
  deliberately avoided: the tested modules are pure logic, and the few browser-facing stores mock `window` through the
  runner-compat shim's `stubGlobal` (see below). **185 test files** (182 in `src/lib/__tests__/` + 2 in
  `src/layout/__tests__/` + 1 in `src/components/ui/__tests__/`), **3,039 tests as the runner reports**, including a
  fixtures directory (`mock-langserver.mjs`, a protocol-faithful fake Pyright used by the LSP tests — driven by
  `MOCK_LOG`/`MOCK_DELAY_MS` env vars and `KILL_SERVER` / `PUBLISH_DIAG` / `CROSS_FILE` text markers).
- **Runner-agnostic where it matters** — the canonical runner is **Vitest** (the `bun run check` gate): 185 files /
  3,039 tests, all passing. `bun test` loads the same files through Bun's `vitest` → `bun:test` remap and passes the
  bulk of them (2,987), but 52 tests across a handful of suites (the extension-integrity digests, the test-file scope
  walker, the collab identity, the recorder/timeline math, the token bucket, the DEFLATE codec) hit `bun:test` runtime
  gaps — path resolution, fs and crypto.subtle timing differ from node — so the runner-compat contract is: write tests
  runner-compatibly through `src/lib/__tests__/helpers/runner-compat.ts` (it shims `vi.stubGlobal` /
  `vi.unstubAllGlobals` / `vi.advanceTimersByTimeAsync`, which `bun:test` lacks), suites that pin `process.env.*`
  restore it in `afterAll`, and the root `bunfig.toml` (`[test] pathIgnorePatterns = ["e2e/**"]`) keeps `bun test` from
  loading the Playwright specs. The shipped gate (`bun run check` → vitest) is the one CI and releases run.
- **E2E suite** — Playwright, 38 specs / 128 enumerated tests (general, content-named files — `smoke`, `ui-surfaces`,
  `show-less-clip-regressions`, the `diff-support` / `html-style-css` / `zigzag-alignment` / `edit-zigzag-parity` /
  `css-view-worker-cache-identity` highlighting family, `undo-clipboard-modals`, `history-settings-tab`,
  `editor-undo-quality`, the `remaining-issues` / `final-fixes` / `ux-fixes` / `ui-fixes-batch-pill` regression
  families, and the run/export/tooling specs): app shell + folders API + health, a real Python run through the API, UI
  open/run with a zero-console-errors assertion, security headers, stdin rejection for unknown runs, markdown view/edit,
  the Show-Less clip regression, split-pane gutters, untitled-draft Save As, plus the pinned surfaces (the patch view,
  both history modals/panels, the zigzag parity, the History settings tab). `extensions-and-outputs.spec.ts` pins the
  third-batch regressions: the LongModule run keeps BOTH tree layers toggling under 4x CPU throttle, a heavy console
  entry leaves the Explorer responsive (the `output-caps` render ceiling), the Extensions card flips Install ↔
  Uninstall, the menu's installed section RUNS plugins (Lorem Ipsum inserts its three paragraphs at the caret), Open
  Project lists DELIBERATE opens only (never API-adopted projects), and a refresh restores the project through the real
  UI flow. The remaining-issues additions pin: Say hello greets WITHOUT an editor and never nags (the `hasActiveEditor`
  guard), its insert lands in a `.txt` AND a `.c` file (any text file counts as the editor), and saving the settings
  never opens a file (the ProjectOverview.md report). `small-screen-chrome.spec.ts` pins the narrow-window fixes: every
  menubar menu stays reachable at 900 px and 740 px (the scrollable menu row — the last menu's right edge used to sit at
  1044 px) and the editor chrome carries no overlapping controls (DOM-geometry audit) in view and edit mode, python and
  txt alike. Three further specs pin the newest interface fixes: `explorer-search-collapse.spec.ts` (folders and
  subfolders collapse/re-open while a search auto-expands the tree, and the pre-search layout returns when the search
  clears), `run-elapsed-counter.spec.ts` (the live "Running script…" elapsed readout never restarts mid-run when the
  runId lands) and `collab-action-mirror.spec.ts` (file opens, runs and tab closes each emit the mirrored action label).
  The config is **serial, single-chromium (one worker), 120 s timeout, zero retries** — flakiness is fixed, not retried.
  The `webServer` boots `bun run dev` locally or `bun run start` when `PRAXAM_E2E_SERVER=prod` (CI runs the production
  build).
- **Contract tests** — `scripts/check-examples.ts` renders every one of the 3,700 embedded examples and pins the corpus
  contract (exactly 2,150 Python examples; 4 generated categories × 200; 14 categories × 25; every non-Python language
  exactly 50; duplicate IDs fail).

## 7. The Pyright language-server sidecar

Pyright runs as a managed sidecar process (spawned `--stdio`, single instance, crash-budgeted) and provides cross-file
F12 definition jumps, typed hovers, project-wide F2 rename with preview, and live diagnostics. Every feature debounces
on **both** sides of the wire, and every gesture falls back to the pre-LSP text heuristics when the server is missing or
dead — the sidecar is an accelerator, never a dependency.

### 7.1 Module ownership

Ten modules, each with exactly one job: the manager (`src/lib/pyright-lsp.ts`) owns the process, `lsp-jsonrpc` owns
framing, `lsp-debounce` owns time, `lsp-mapping` owns slugs ↔ URIs, `lsp-request` owns guards, `pyright-client` owns the
fetch layer, seven thin routes own HTTP, the hook owns React, and `editor-lsp-actions` owns the decision ladder. **Full
contract → [docs/reference/architecture-reference.md](../reference/architecture-reference.md#module-ownership).**

### 7.2 Process lifecycle

`stopped → starting → ready`, with a crash path through `failed` back to `starting`, a 3-restart budget (forgiven only
after the instance has served a real request), then `unavailable` (negative-cached 30 s). The launch ladder is
`PRAXAM_PYRIGHT_PATH` → `node_modules/pyright/langserver.index.js` → `pyright-langserver` on PATH — never `npx`, and
never a shell (`shell: false`, `windowsHide: true`). Interpreter changes perform a clean restart with a new generation.
**Full
contract → [docs/reference/architecture-reference.md](../reference/architecture-reference.md#process-lifecycle).**

### 7.3 Debouncing invariants (the two-sided contract)

Typing syncs on a 300 ms trailing edge (1,500 ms max wait), hovers on 150 ms (600 ms max wait), diagnostics poll at
1,500 ms, the server coalesces didChange at ~120 ms — and **user gestures (F12 / ⇧F12 / F2) are never debounced**.
**Full
contract → [docs/reference/architecture-reference.md](../reference/architecture-reference.md#debouncing-invariants--the-two-sided-contract).**

### 7.4 The fallback ladder

Ask the sidecar first; if there is no answer, run the pre-LSP text heuristics (`wordAt` + `/api/full-text-search`), with
the AST-lite parser in `python-symbols.ts` as the floor that always works offline. **Full
contract → [docs/reference/architecture-reference.md](../reference/architecture-reference.md#the-fallback-ladder).**

## 8. File-size budget ledger

Enforced by `eslint.config.mjs` (`max-lines`). Default cap: **2,000 lines** for any new file. The pre-existing monoliths
are grandfathered at exactly their line count on 2026-11-21; **a budget may only move down** — extract a module, then
lower the number in the same change. `src/lib/examples-data/**` is exempt (content library, not logic). Adding one line
to a grandfathered file fails lint; new files never get an override.

### The current subsystems (the newest modules)

| Module                                                          | Role                                                                                                                                                                                       |
|-----------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `src/lib/python-interpreter.ts`                                 | venv discovery (incl. conda dirs, project-local venvs, pipenv/poetry families) + `locateVenvAtPath` for the manual Locate flow                                                             |
| `src/app/api/envs/locate/route.ts`                              | `POST /api/envs/locate` — validates a user-located venv folder/binary                                                                                                                      |
| `src/components/venv-locate-dialog.tsx`                         | the Settings → Python "Locate venv…" filesystem browser                                                                                                                                    |
| `src/components/table-data-editor.tsx`                          | the SQLite workbench's Data view — GUI CRUD compiling to real SQL                                                                                                                          |
| `src/lib/sql-orm.ts`                                            | six ORM flavors (SQLAlchemy, Django, Prisma, Eloquent, TypeORM, GORM) via the shared `generateOrmModels` registry                                                                          |
| `src/lib/html-preview-doc.ts`                                   | the file viewer's srcDoc builder — linked `<link rel=stylesheet>` CSS fetched and inlined, media URLs rewritten                                                                            |
| `src/lib/update-check.ts` + `src/app/api/update-check/route.ts` | the GitHub release check (server-side proxy; cadence + per-version skip in settings)                                                                                                       |
| `src/components/ambient-mixer-dialog.tsx`                       | the mixer panel — 50% wider (840px), always-adjustable sliders, active-blend derivation from live volumes, the live sound-wave canvas (five styles) that doubles as the minimized wave bar |
| `docs/` + `.readthedocs.yaml`                                   | the ReadTheDocs site — Sphinx + Furo over MyST Markdown (guide pages + the `reference/` set)                                                                                               |

| File                                    | Budget (lines)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
|-----------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `src/app/ide/page.tsx`                  | 15,672 → 16,537 → 16,707 → 16,787 → 16,880 → 16,998 → 17,170 → 17,252 → 19,460 *(Run All live-progress + the dynamic folder Format batch + clean launch; final: app-styled Run-All confirm, live batch-output refresh, discard-and-switch guard fixes, manual session restore; the footer Run-All background chip + per-file-end result caching + the batch-completion panel refresh for the open file + the rail's visible thin scrollbar; final-fixes: the Line & Memory Profile output dialog wiring, the advanced Scheduled Runs tick delegation to the pure `computeTickPlan`, the DuckDB picker retarget and the Dependency Manager make-working-env pass-through; the Profile tab's run-history state + menu handler + panel mount and the schedule outcome-stamping effect — the surfaces live in `line-profile-panel.tsx` / `scheduler-dialog.tsx`; the "export EVERYTHING" wiring — `collectExportExtras` + the `exportSectionFlags` gates and the eight report handlers appending the tab sections, thin glue over `lib/full-export.ts`; the completed exhaustive-deps arrays — most notably the menu accelerator table's full 155-entry dependency list — raised the honest count to 17,212; budget 17,220, the ledger's first documented upward move, justified in `eslint.config.mjs`; 17,252 — the settings-live fix (`projectOverridesRef` mirror + the `mirrorProjectSettings` settle path that lands the final merged settings and re-broadcasts after the `.praxam/settings.json` write, so a saved toggle reaches open files); budget 17,260, the second documented upward move; 17,042 — a DOWN move: the status bar / Footer + its live chips moved out to `components/status-footer.tsx` (the same change's fixes — projectLoaded gate, landing-state wiring, restore-session/hist load-project flows, the pagehide param strip — landed in the freed space); 17,153 — another DOWN move: the breadcrumbs bar mount + the EditorBreadcrumbs wrapper + the PythonSymbol import were REMOVED (the file-name strip was redundant above the editor), which more than paid for the new UndoHistoryDialog / ClipboardHistoryDialog mounts, the Ctrl+Shift+V chord, the clipboard capture init and the context-aware Data-tool flags)*                            |
| `src/components/folder-tree.tsx`        | 10,520 → 11,530 → 11,562 → 11,573 → 12,100 *(folder Format menu + precomputed row stats + rAF scroll; final: 900px overscan + rAF-coalesced row measurement; the 41 completed `toast`/constant dep arrays + `VIRTUAL_ROW_ESTIMATE` hoisted to module scope; the no-project landing state — Open the default project / Browse / Upload ZIP buttons)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/components/code-viewer.tsx`        | 8,596 → 9,112 → 9,133 → 9,105 → 9,140 → 9,142 → 9,189 → 9,217 → 9,500 *(final: live-buffer programmatic edits + the discardEdits imperative; : comment continuation in both Enter paths; the typing hot-window machinery was DELETED in favor of the shared `code-viewer-edit-backdrop.tsx` — net −28 lines; the pre-edit caret capture + the stale-guarded `restoreCaretAfterEdit` caret-race fix + the widened undo coalesce window; `BUILTIN_TAB_SNIPPETS` hoisted to module scope + ten completed dep arrays; the beforeinput capture that the caret-race fix DOCUMENTED but never wired + the structural-edit coalescing close (typing after Enter is its own undo group) + the synchronous suspend re-arm in undoFn/redoFn; the beforeinput historyUndo/historyRedo seal — OS-level undo routes to the snapshot stacks; 9,154 — a DOWN move: the hand-rolled snapshot arrays + their coalescing bookkeeping were replaced by the shared `lib/editor-undo.ts` engine, and the programmatic push sites collapsed onto `pushGroup`; 9,205 — the stale-DOM seal (handleEditChange glues the textarea DOM value to the buffer in the same task) + the synchronous DOM write + caret placement in undoFn/redoFn; 9,217 — the dictionary-add undo branch now consumes the keystroke before returning, plugging the editor's LAST native-undo leak; 9,280 — undoFn/redoFn's restore bodies collapsed onto the shared `restoreUndoSnapshot` (the same suspend/DOM-seal/caret-guard mechanics, now also the Undo History modal's jump path), plus the undo CONFIGURE effect (grouping timeout + max size, live via praxam:settings-saved), the UndoHistoryRegistry registration and the praxam:clipboard-insert paste listener)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `src/components/file-viewer.tsx`        | 7,729 → 8,172 → 8,195 → 8,202 → 8,348 → 8,259 → 8,700 *(final: the praxam:file-viewer-discard round-trip; : comment continuation in both Enter paths; dep-array completion + two stale directives pruned; the undo overhaul — per-change coalesced snapshot stacks (every edit group undoable, the 30-keystroke deep-undo pacing retired from this editor), the beforeinput pre-edit selection capture, stale-guarded caret restores (`restoreEditCaret` / `restoreEditSelection`), the stacks + window reset on file switch / cancel / discard, LIVE `ta.value` reads in the Enter / auto-pair / Tab / line-op / paste / template paths, and the buffer-ref sync in every seed path; the native-undo seal — the keydown chords are ALWAYS consumed (an exhausted stack is a no-op), the context menu's execCommand undo/redo fallbacks removed, and the beforeinput history guard re-routes OS undo — the "multiple Ctrl+Z hallucinates" leaks; 8,356 — the snapshot arrays moved to the shared `lib/editor-undo.ts` engine, the 160 ms typing hot-window DELETED (the edit backdrop is now the keep-color `EditHighlightBackdrop`), and the `praxam:file-viewer-undo` / `-redo` listeners serve the Edit menu for non-Python kinds; 8,420 — the view-mode-switch unsaved-changes guard (cancelEdit → the IDE AlertDialog, performCancelEdit on confirm) + the autosave content mirror + the stale-DOM seal in handleEditChange/popFmtUndo/popFmtRedo, and `prismLanguageFor` extracted to `lib/prism-language.ts` to stay under the 8,500 max-lines ceiling; 8,259 — a DOWN move: every grammar-kind source view (raw twin / Markdown Source / HTML Source + Split) now renders through the worker-backed `WorkerOrPlainHighlightBlock` with the shared `lib/SourceViewStyle.ts` builder, `CodeViewSurface` was extracted to `components/CodeViewSurface.tsx`, and the file also dropped under the 500 KB Babel deoptimization threshold (496 KB → 489 KB) that trips the React-compiler preserve-manual-memoization lint gate; 8,326 — popFmtUndo/popFmtRedo collapsed onto a shared `restoreUndoSnapshot`, plus the undo CONFIGURE effect, the UndoHistoryRegistry registration (the modal's jump path for non-Python kinds) and the praxam:clipboard-insert paste listener)* |
| `src/components/toolbox/tool-extra.tsx` | 6,660 → 7,500                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/components/settings-dialog.tsx`    | 6,413 → 7,316 → 7,465 → 7,588 → 7,740 → 8,250 *(settings rows grew labels/hints; the Export tab — eleven section checkboxes + the one-click default reset; line budget 7,500; the ligature row's default-off note; the Undo + Clipboard sections in the Editor tab; the History-tab move: BOTH sections moved into the NEW dedicated History tab and the clipboard section grew the full Windows-style capture set (minimum entry size, duplicate policy, row preview length, record-app-copies, the open-panel button) + the nine search-index entries; budget 7,800; the last-visited-tab memory + the Advanced tab's update-check rows + the Locate-venv wiring)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/components/menu-bar.tsx`           | 4,151 → 4,455 → 4,546 → 4,905 *(final-fixes: the new-CV About The Author dialog + ORCiD/LinkedIn/Scholar rows; the Focus menu's dynamic session controls fed by `lib/focus-state.ts`; 4,568 — Undo/Redo now serve BOTH editors (routed by kind) and the "Praxam-Managed Undo History" checkbox joined the Edit menu; budget 4,570, an upward move justified in `eslint.config.mjs`; 4,613 — the quick-action Run button moved onto the styled Tooltip bridge (aria-disabled + a click guard, so its tooltip shows while inert) and every capability-gated Run/Go tooltip now names its file types; the menubar/dropdown `title`→styled-tooltip bridge itself (disabled items included) lives in `ui/menubar.tsx` / `ui/dropdown-menu.tsx`)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/components/output-panel.tsx`       | 3,687 → 4,000                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/components/diagnostics-panel.tsx`  | 2,997 → 3,500                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/components/chart-preview.tsx`      | 2,560 → 3,000                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/lib/ambient.ts`                    | 2,409 → 3,000 *(the 121-track catalog)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `src/components/ai-chat-sidebar.tsx`    | 2,388 → 3,000                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `src/components/notebook-view.tsx`      | 2,104 → 2,180 → 3,000 *(the per-cell keep-color EditHighlightBackdrop swap replaced the shared hot-flag; the growth over 2,104 is the comment-continuation wiring)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/components/dev-toolbox.tsx`        | 2,027 → 3,000                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     
| `src/components/sqlite-workbench.tsx`   | 2,579 → 2,900 *(the visual Schema edit view + the Data view mount; RETURNING-aware mutation detection + the external-mutation listener)*                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

The companion warning budget is `.lint-warning-budget` = **0** (baseline 368 on 2026-11-21, ratcheted 368 → 367 → 360 →
358 by the Phase 2/2b/3 extractions, → 255 → 253 by further extractions and cleanups, then → **0** by the dedicated
lint-debt cleanup that eliminated all 253 warnings — dead code, escapes, prefer-const, every exhaustive-deps array, the
memoization alignments and the stale directives) — same rule: down only, and at zero it means any NEW warning fails
`bun run lint`. The four React-Compiler rules that remain **off** (`set-state-in-effect`, `refs`, `globals`,
`immutability`) cover 83 pre-existing render-pattern advisories across 30+ files — a separate, deliberate refactor (see
the note in `eslint.config.mjs`).

## 9. Where the docs live

The documentation set is part of the repo and versioned with the code, and it ships as
the [ReadTheDocs site](https://praxam.readthedocs.io/) (Sphinx + Furo, built from `docs/`). The root directory holds
`README.md` (the orientation) and `CHANGELOG.md` (the release log) — the architecture contract lives HERE, in `docs/`,
next to the code it describes; every detailed reference lives under `docs/reference/` — the former root `READMEs/`
folder and its two doc mirrors were consolidated into that ONE home (no duplicated copies to keep in sync):

| Document                                                                                                                 | Scope                                                             |
|--------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------|
| `README.md` (repo root)                                                                                                  | Orientation, quick start, deployment, the documentation index     |
| [Feature Overview](../features-overview.md)                                                                              | Every feature the app ships, grouped by workflow                  |
| [Menu Reference](../reference/menus-reference.md)                                                                        | Every menu, item by item (the 16 menus + context menus + palette) |
| [Shortcuts](../shortcuts.md)                                                                                             | Every keyboard shortcut (52 rebindable + all fixed keys)          |
| [docs/settings.md](../settings.md)                                                                                       | Every setting, default, option and effect — the one-page catalog  |
| [docs/reference/api-reference.md](../reference/api-reference/)                                                           | All API routes with methods, params, bodies, responses            |
| [docs/reference/project-layout.md](../reference/project-layout/)                                                         | The directory tree with counts                                    |
| `CONTRIBUTING.md` · `SECURITY.md` · `CODE_OF_CONDUCT.md` (repo root; SECURITY is mirrored at [Security](../security.md)) | Contribution, security and conduct policies                       |

## 10. Deployment topologies

The same standalone bundle serves every supported deployment; only the shell around it changes.

| Topology   | Pieces                                                                                             | When                      |
|------------|----------------------------------------------------------------------------------------------------|---------------------------|
| Local dev  | `bun run dev` on :3333, projects under `python_scripts/` (or any opened folder)                    | day-to-day editing        |
| Standalone | `bun run build` → `.next/standalone/server.js` + the vendored `bin/7za`                            | single-host deploy        |
| Container  | The Docker image (Bun + Python + the science stack), volume-mounted scripts folder                 | reproducible hosting      |
| Proxied    | The bundled reverse proxy in front of the app, the token guard at the proxy layer                  | anything beyond localhost |
| Desktop    | The Electron wrapper around the standalone server (loopback-only bind, hardened context isolation) | the native window         |

Anything that exposes the port beyond localhost requires `PRAXAM_ACCESS_TOKEN` — see [Security](../security.md) for the
full exposure contract (the proxy's bearer wall, the cross-site browser-initiation guard, and the per-class rate
limits).
