# Architecture Reference

```{admonition} TL;DR
:class: tip
The three deep editor-architecture contracts — the overlay, scrolling and highlighting engine (one shared scroll container, windowed overlays, the highlight worker), the pure split-pane layout engine, and the managed Pyright language-server sidecar — each with its module ownership, invariants and test coverage. It is written for contributors changing the viewer's rendering, the workspace layout or the language-intelligence layers.
```

Three long architecture topics live here, one per section: overlays, scrolling and highlighting; split panes; and the
Pyright language-server sidecar. Each section is the full contract for its topic; the summaries live in {doc}
`../developer/architecture` (§2.1–2.2 the split-pane engine, §2.3–2.5 overlays/scrolling/progressive rendering/the
highlight worker, §7 the Pyright sidecar).

(overlays-scrolling-highlighting)=

## Overlays, scrolling & highlighting

Everything you see floating over code in the viewer — squiggles, spell chips, fold chevrons, find rects, diff/coverage
strips, blame gutter, rainbow brackets — is positioned by one pure math module, `src/layout/code-overlay-engine.ts`, and
mounted inside ONE scroll container shared with the text. This section is the full contract; the summary lives in {doc}
`../developer/architecture` §2.3–2.5.

---

### Text and overlay layers share ONE scroll container

```mermaid
flowchart TD
    subgraph VIEWER["code-viewer.tsx (a column)"]
        HEADER["header (shrink-0)"]
        BODY["body — the ONLY scroll container<br/>relative · flex-1 · min-h-0 · overflow-auto"]
        FOOTER["footer (shrink-0, optional)"]
    end
    subgraph CLIP["one clipped wrapper inside the body"]
        TEXT["the text layer (codeBodyRef)<br/>relative — NOT scrollable"]
        O1["<pre> overlays<br/>whitespace · indent guides · rainbow brackets"]
        O2["decoration divs<br/>squiggles · chips · find rects · strips"]
        MINIMAP["minimap / sticky header / fades"]
    end
    HEADER --- BODY --- FOOTER
    BODY ~~~ CLIP
    TEXT --- O1
    TEXT --- O2
    TEXT --- MINIMAP
```

Everything you see floating over code in the viewer — squiggles, spell chips, fold chevrons, find rects, diff/coverage
strips, blame gutter, rainbow brackets — is positioned by one pure math module, `src/layout/code-overlay-engine.ts`, and
mounted inside ONE scroll container shared with the text. Because every layer is an absolutely-positioned child of the
same clipped wrapper, they all scroll together for free: no nested scrollers, no scroll-sync code. This section is the
full contract; the summary lives in {doc}`../developer/architecture` §2.3–2.5.

- The scroller: `<div ref={scrollContainerRef} tabIndex={0} role="region">` with
  `className="relative flex-1 min-h-0 …"`, `overflow-auto` in normal mode. It is focusable so `Home`/`End`/`Ctrl+Home`/
  `Ctrl+End` work in view mode.
- The inner content div (`codeBodyRef`, `className="relative"`) is **not** scrollable — `codeBodyRef.scrollTo` would be
  a no-op, which is exactly why the find bars drive `scrollContainerRef` instead.
- All decoration layers are absolutely-positioned children of the same clipped wrapper that owns the code: `<pre>`
  overlays (whitespace, indent guides, rainbow brackets) are `absolute inset-0 pointer-events-none`; overlay divs use
  `absolute` plus `top: lineTop(row)` px. Overlays therefore scroll **for free** with the text — no nested scrollers, no
  scroll-sync code. The comments in the file state the invariant verbatim: "the words and the overlays share ONE clip;
  zero nested scroll containers."

In collapsed (non-expanded) view mode the scroller hard-locks `overflow-hidden` + `overscroll-behavior: contain`, and
the sticky header, progress chip, bottom fade gradient, minimap, and the "Show less" pill all live inside or around this
same container hierarchy.

#### Measurement

What is measured, and when:

| Quantity             | How                                                                                                                                                            | Fallback         |
|----------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------|
| `viewportHeight`     | `ResizeObserver` on the scroll container, reading `clientHeight` (classic-scrollbar-safe), change-quantized ±2 px.                                             | —                |
| `measuredLineHeight` | A `useLayoutEffect` queries `.linenumber`, `.react-syntax-highlighter-line-number`, `[data-line-number]` inside `codeBodyRef`; `rect.height` of the first hit. | `fontSize * 1.6` |
| `measuredCodeTop`    | Same probe; `rect.top − containerRect.top`.                                                                                                                    | `16`             |
| `measuredCodeLeft`   | Same probe; `rect.right − containerRect.left` (fallback: the first `<span>` inside `code`).                                                                    | `0`              |
| `measuredCharWidth`  | A hidden probe `<span>` of exactly 100 `M` glyphs (same font/size/letter-spacing), `width / 100`.                                                              | —                |
| `viewWrapCols`       | `wrapColumnCount(pre.clientWidth − padR − measuredCodeLeft, probeW)`.                                                                                          | `Infinity`       |

A **MutationObserver latch** handles the worker-highlighting case: with web-worker highlighting the first render is a
metrically-identical SKELETON with no line-number/code elements, so the layout effect found nothing and
`measuredCodeLeft` stayed 0 (the "zigzags shifted right" bug — ~11 px off on a 13 px font, stuck forever because the
effect deps never change once the worker's real `<pre>` lands). The fix: when `measure()` returns false, a
`MutationObserver` on `codeBodyRef` (`{childList: true, subtree: true}`) re-runs the measurement (rAF-coalesced) the
moment a real element appears, then disconnects; wrap columns are recomputed late; a `setTimeout(10_000)`
safety-disconnects the observer. `measuredCodeLeftRef` mirrors the state because the wrap-width read happens after the
`setMeasuredCodeLeft` call — state is one render stale, the ref is fresh within the effect.

Stale-measurement consequences are deliberately bounded: a stale rect displaces a decoration by a pixel until the
observer re-measures. Overlay POSITIONING may depend on measurement; overlay CLIPPING may not (next section).

#### The overlay window (windowing with hysteresis)

The mounted-decoration window is computed by pure functions:

| Export                                                                          | Semantics                                                                                                                                                                                                                                      |
|---------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `OVERLAY_WINDOW_MARGIN`                                                         | `40` — look-above/look-below lines around the visible range.                                                                                                                                                                                   |
| `OVERLAY_WINDOW_HYSTERESIS`                                                     | `20` — commit a new window only when an edge moved ≥ this many lines.                                                                                                                                                                          |
| `overlayWindowFromScroll(scrollTop, clientHeight, rowHeight, codeTop, margin?)` | `first = max(1, floor((scrollTop − codeTop) / rowHeight) − margin)`; `last = ceil((scrollTop + clientHeight) / rowHeight) + margin`. Returns **`null` while `rowHeight <= 0`** (measurement in flight) — the caller keeps the previous window. |
| `overlayWindowChanged(next, prev, hysteresis?)`                                 | True iff either edge moved ≥ the hysteresis.                                                                                                                                                                                                   |
| `lineInOverlayWindow(line, first, last)`                                        | Inclusive on both edges.                                                                                                                                                                                                                       |
| `lineTopOf(row, rowHeight, codeTop)`                                            | `(row − 1) * rowHeight + codeTop`.                                                                                                                                                                                                             |
| `buildRawLineToViewRow(code, symbols, foldedLines, codeFolding)`                | Maps raw line numbers to display rows; lines inside a folded symbol map to `0` (hidden); each folded symbol's def line is followed by one placeholder row. An empty map (identity) when folding is off or nothing is folded.                   |
| `viewRowTopOf(rawLine, ctx)`                                                    | Returns **`null`** when the row is hidden under a fold, past the collapsed preview's cut, or past the progressive-render frontier; otherwise `lineTopOf(row, …)`.                                                                              |
| `buildViewRowPrefix(lines, wordWrap, wrapCols, tabSize, hasWrappedMarks)`       | Null when wrapping is off; else each line's wrapped-row surplus (from `wrappedRowCount` in `@/lib/editor-geometry`).                                                                                                                           |
| `windowedOverlayRange(first, last, margin, nodeCount)`                          | Clamps a node index window to the array; builds a `spacer` of newlines standing in for hidden rows above; **`null`** for an empty window.                                                                                                      |
| `gutterDigitCount(totalLines)`                                                  | Digits of the widest line number.                                                                                                                                                                                                              |
| `gutterMinWidthOf(totalLines)`                                                  | `` `max(2.5em, ${digits}ch + 1.2em)` `` — the line-number gutter minWidth (the alignment fix for files ≥ 100 lines).                                                                                                                           |

The wiring in `code-viewer.tsx`: on every `scroll` event (passive), one `requestAnimationFrame` is scheduled (skipped
when one is pending); `compute()` derives the next window with `overlayWindowFromScroll`; a `null` keeps the previous
window; the hysteresis gate commits only when either edge moved ≥ 20 lines. Result: "a couple of re-renders per scroll
GESTURE, never per scroll frame." The window is also recomputed once on mount and when
`[measuredLineHeight, measuredCodeTop, fontSize, lineHeight]` change.

Every overlay family gates its mounting on `overlayFirst`/`overlayLast`: fold chevrons, the timing overlay, the git-diff
gutter, coverage strips (capped at 4,000 markers), bookmarks, diagnostics, find rects, spell chips, and the
rainbow-bracket window via `windowedOverlayRange(overlayFirst, overlayLast, OVERLAY_WINDOW_MARGIN, nodes.length)` in
BOTH view and edit mode — the hidden rows above collapse into the newline `spacer`, so a 5,000-line file mounts ~120
line fragments instead of 5,000.

#### Folds and the progressive frontier

**View-mode folds** (`foldedSymbols: Set<number>` of def lines): chevron buttons in a dedicated gutter left of the line
numbers, gated to the overlay window; toggling updates the set; persistence is a per-file localStorage slot
`praxam-folded.<folderSlug>.<fileSlug>` storing the JSON array of folded line numbers, filtered on load to lines that
are valid symbol lines of the CURRENT file (no phantom folds after edits). `buildFoldedView` (`src/lib/fold-view.ts`)
drops hidden body lines and inserts one placeholder row after the def line —
`▸ def foo(args) … (N lines hidden — click to expand)` — with the symbol name truncated to 60 chars. Fold keys are
`type:name` while unique among same-type symbols, else `type:name#line` (the fix for React duplicate-key crashes on
sibling `else` blocks).

**Edit-mode folds** (`editFoldedKeys: Set<string>`): presentational only — an opaque box covers the folded body (click
to expand), gutter numbers dim, the textarea text is untouched. Persistence is `src/lib/fold-state.ts`: localStorage key
**`praxam.fold-state`** ("deliberately WITHOUT a numeric suffix"), an LRU cap of `FOLD_STATE_MAX_FILES = 50` entries of
`Record<fileId, string[]>` where `fileId = "<folderSlug>/<fileSlug>"`. Writes are debounced
`FOLD_SAVE_DEBOUNCE_MS = 400`, only USER fold actions schedule writes (`foldMutatedRef`), and a snapshot ref is flushed
on unmount/file-switch. `loadFoldState` is SSR-guarded and per-entry validated so one corrupted entry cannot take the
map down.

Folded regions shrink the display-row space the ±40-line window scrolls through: `rawLineToViewRow` maps folded bodies
to `0`, and `viewRowTopOf` returns `null` for hidden rows, so marks under folds never mount.

**The progressive frontier** (`src/lib/code-chunks.ts` + `src/components/code-viewer-progressive.tsx`): files longer
than `FULL_CHUNK_THRESHOLD = 800` lines render in `FULL_CHUNK_LINES = 200`-line chunks (200 was chosen over 500 because
a 500-line chunk's main-thread tokenize measured ~1.8 s). `splitSafeChunks` is a state machine over `'''`/`"""` so chunk
boundaries NEVER fall inside a triple-quoted string. `ProgressiveCodeBody` owns the mounted-chunk counter: resets to 0
on chunk-set change, reports `onFrontier(startRows[1] ?? Infinity)` at mount START (rows past chunk 1 are gated from the
first frame), increments once per `requestAnimationFrame` per chunk, and reports `onFrontier(Infinity)` at mount END.
Each chunk renders with CSS `content-visibility: auto` + `containIntrinsicSize: auto chunkLines * lineHeightPx`. The
parent keeps `mountedRowLimit` state (a pinned progress chip shows while it is finite); the counter deliberately lives
OUTSIDE the 8.6k-line viewer because re-rendering the whole viewer per chunk measured 1.3–1.8 s long tasks on a
3,600-line file. Files above `MAX_RENDER_LINES = 5000` get the "Large file … download to view" fallback.

---

### A clipping surface must never depend on measurement to clip

The rule: overlays may depend on measurement (a stale rect displaces a decoration by a pixel until the
`MutationObserver` re-measures). **Clipping surfaces may not** — a stale measurement there would leak scrollbars or clip
the wrong rows, which is precisely the class of bug `e2e/show-less-clip-regressions.spec.ts` ("Show Less: one shared
clip, zero scrollbars, overlays glued to the words") pins.

The collapsed "Show less" preview clips with CSS geometry only (`src/lib/clip-math.ts` constants):

| Constant                     | Value               |
|------------------------------|---------------------|
| `COLLAPSED_LINE_COUNT`       | `8` (fallback rows) |
| `COLLAPSED_FALLBACK_CLIP_PX` | `220`               |
| `CLIP_BOTTOM_BUDGET_PX`      | `20`                |
| `CLIP_PRE_BOTTOM_PAD_PX`     | `16`                |
| `VIEW_PAD_TRIM_MAX_PX`       | `16`                |

`collapsedRowCount(viewportH, lineH, codeTop) = max(8, floor((viewportH − codeTop − 20) / rowH))`;
`collapsedClipHeight = min(floor(viewportH), round(codeTop + rows * rowH + 16))`;
`isFileCollapsible(totalLines, rowCount) = totalLines > rowCount` (ANY overflow clips — the old `+2` slack left a
1–2-line scroll sliver).

The exact mechanism, all CSS:

1. The clip lives on the wrapper that owns BOTH the code and every absolutely-positioned overlay:
   `maxHeight: collapsedClipPx` + `overflow: hidden` (outer), repeated on an inner clip div. Clipping only the code
   container previously left overlays extending `scrollHeight` — a few pixels of vertical scroll with words sliding
   under screen-glued chips.
2. The scroll container itself hard-locks `overflow-hidden` + `overscroll-behavior: contain` in every collapsed
   view-mode file (cell/notebook view is exempt); a belt-and-braces effect zeroes `scrollTop` on activation and re-pins
   it to 0 on every capture-phase scroll event while collapsed — killing rubber-band/momentum drift.
3. The `<pre>`s switch `overflow-x-auto` → `overflow-hidden` when collapsed, because `overflow-x: auto` computes
   `overflow-y: auto` (CSS §11.1.1) and painted a nested vertical scrollbar; the worker path takes an explicit
   `clipOverflow={!expanded}`.
4. NO max-height transition and NO framer-motion `animate maxHeight` — collapse and expand are INSTANT so clip +
   overlays + container land in final geometry in one frame. (An `undefined` animate value used to be treated as a
   removed key; the inline max-height got stuck at ~220 px — "white screen with zigzags".)
5. The "Show less"/"Show full code" toggle pill is `absolute bottom-3 right-3 z-30` on the viewer root.

The mark-position math (`viewRowTopOf`) already returns `null` for rows past the collapse cut, so marks and text agree
without any measured clipping.

#### Progressive rendering

See *Folds and the progressive frontier* above for the chunk machinery. Two additional details: the loader row (
"Rendering N of M lines…") renders in-flow per chunk so frame 0 paints it before the heaviest tokenize runs, and
`viewPadTrim` trims a ≤16 px scroll leftover (`VIEW_PAD_TRIM_MAX_PX`) from the `<pre>` bottom padding so expanded
short-overflow files show no scrollbar sliver.

#### The sticky header is its own component

`src/components/code-viewer-sticky-header.tsx` (`StickyScrollHeader`, `React.memo`): pins the innermost def/class/method
containing the first visible line (deepest `indent`, tie → later `line`), but only once that header line has scrolled
above the first visible line (the VS Code no-pin-at-top behavior: `if (best && best.line >= line) best = null`). It has
its own passive rAF-throttled scroll listener on the shared `scrollRef` and only `setState`s when the pinned symbol
changes. The wrapper is `sticky top-0 z-30 h-0 pointer-events-none`; the inner bar is `absolute left-0 right-0` at
`rowH` px with the code background, a rotated chevron, `formatSymbol(symbol)`, an optional docstring (md+ only), and a
right-aligned `L{line}`.

Two instances exist: the view-mode one is a `<button>` that jumps to the symbol; the edit-mode one is pure presentation
(`pointer-events-none` throughout so it never steals a click/focus from the textarea) fed by `useDeferredValue`-deferred
symbols. The perf rationale in comments: per-crossing setState used to re-render the whole viewer — 250–860 ms long
tasks, ~9 fps on a 3,600-line file (41 fps with sticky off).

The minimap column (`src/components/minimap-column.tsx`) is likewise its own component: a 64 px (`w-16`) canvas rail,
DPR raster capped at 2, one 1-px row per line, gray-coded by leading-whitespace bucket, a translucent viewport rect,
pointer-drag scrubbing with `minimapScrollTargetForRatio`, and scroll sync via one passive scroll listener plus
`ResizeObserver`s on the scroller AND its first element child, all rAF-coalesced. It hides above
`MINIMAP_MAX_LINES = 8000` (static "minimap off · N lines" note) and when the content is not scrollable.

---

### Worker grammars must match the main-thread registry

Syntax highlighting runs in ONE module Web Worker (`src/lib/highlight-worker.ts`), created lazily by
`src/lib/highlight-client.ts`:

```ts
// The static, pre-built asset is served as a plain JS module worker
// (bundled by scripts/build-highlight-worker.mjs — see below).
const worker = new Worker("/highlight-worker.js", { type: "module" });
```

**The JSON protocol (exact fields):** request `postMessage({ id, code, language })`; response success
`postMessage({ id, tokens })`; response failure `postMessage({ id, error })`.
`SerializedToken = { types: string[]; value?; children? }` (structured-clone-safe plain JSON; aliases folded into
`types`; a single plain-text child collapses to a leaf). An unknown `language` falls back to the python grammar.

**The client guarantees:**

- **LRU cache of 96 results** (`CACHE_MAX = 96`), keyed by
  `` `${language} ${code.length} ${code.slice(0,64)} ${code.slice(-64)}` ``; LRU touch is delete + re-insert; only
  successful responses are cached.
- **`workerBroken` latch**: `worker.onerror` (or a construction throw) sets the latch, rejects every pending request,
  terminates the worker, and nulls the reference — a PERMANENT main-thread fallback for the session. `ensureWorker()`
  returns null while broken.
- **Per-request timeout of 10,000 ms** resolving `null` ("never hang the UI"); the caller falls back to the pre-worker
  main-thread renderer.
- `tokenizeHighlight(code, language = "python", timeoutMs = 10_000)` resolves `null` whenever the worker is
  unavailable — callers MUST fall back (`WorkerOrPlainHighlightBlock` is the drop-in switch).
- **`tokenizeSyncMain(code, language = "python")`**: the MAIN-THREAD synchronous sibling — tokenizes through the
  refractor/core singleton that PrismLight's `registerLanguage` calls populate (the SAME instance the view mode reads
  grammars from; one module, zero extra bundle), serializing via the shared `src/lib/highlight-serialize.ts` (the
  worker's own serializer, extracted). Resolves `null` only when no grammar is registered at all (falls back to python
  first, like the worker). The edit-mode backdrop (`code-viewer-edit-backdrop.tsx`) uses it to color the freshly EDITED
  lines on the very keystroke — whole buffers below the 40 KB shared plain ceiling (raised from 24 KB so the keystroke
  frame and the worker's pause refresh read the SAME full-context tokenization — a flip is impossible by construction),
  the edited region + 8 context lines above that — so the edited line never drops to default coloring while typing (and
  undo/redo jumps color instantly). It also seeds and refreshes the snapshot when the worker is unavailable, keeping the
  backdrop fully colored with no worker at all.

**Worker CORE ALIGNMENT:** the worker imports `prismjs/components/prism-core` — the SAME clean Prism base the main
thread's `refractor/core` singleton is built on — NOT the full `prismjs` entry. The full entry ships with the built-in
markup / css / clike / javascript grammars already registered, so the refractor grammar modules the worker runs silently
SKIP them ("do not duplicate registrations") and its token trees can disagree with the main thread's exactly where those
built-ins own the grammar: the documented instance is the CSS inside an HTML `<style>` block — a colored `property`
token on the main thread's synchronous keystroke tokenizer, RAW PLAIN TEXT from the worker's pause refresh — the visible
color flip while editing HTML. With the clean core, both sides run the same grammar modules over the same base and
produce identical trees for every language.

**Worker REGISTRATION ORDER + the import-graph twin:** dependency order is LOAD-BEARING — the refractor grammar modules
EXTEND / READ their dependencies at registration time (markdown `extend`s `markup` and embeds `yaml`; jsx `extend`s
`markup` + javascript; the c family `extend`s `clike`; css calls `markup.tag.addInlined('style', 'css')`; graphql embeds
markdown). The older REGISTRY was ordered by "popularity": markdown ran before markup and yaml, `clike` was never
registered, and css ran before markup — the worker module CRASHED AT IMPORT (`languages.markdown[url].inside`
undefined), `onmessage` was never wired, and every tokenize call in the app silently fell back to the main thread. The
REGISTRY is now strictly dependency-ordered (markup → clike → css → the javascript family → yaml → markdown → graphql →
the c family → markup-templating → php → the standalone set). The twin hazard lived in the IMPORT GRAPH:
`highlighter.ts` used to import the `react-syntax-highlighter` ROOT index, whose ESM index re-exports `./prism` — which
pulls the FULL ~270-grammar `refractor` index onto the shared singleton, and its extras MUTATE our grammars (js-extras
unshifts a `control-flow` alias onto javascript's keyword list; css gains nested selector runs) until the main thread's
trees diverged from the worker's — the same color-flip class as the core misalignment, reintroduced through an import.
`highlighter.ts` now imports the DEEP `dist/esm/prism-light` entry (refractor/core only) and registers exactly the
worker's grammar set, with yaml BEFORE markdown (the front-matter embed). **Parity is PINNED:**
`src/lib/__tests__/highlight-worker-parity.test.ts` (49 tests) drives the real worker module through a `self` shim and
asserts byte-identical serialized trees for all 45 language ids the app can map, the `<style>` embed tokens, and the no-
`control-flow` pollution — a registry that drifts now FAILS `bun run check` instead of shipping a flickering editor.

**The edit backdrop's MOUNT SEED:** the backdrop's first paint (before the first worker round-trip lands) used the full
`SyntaxHighlighter` — a SECOND whole-file main-thread tokenize on every view→edit switch. It now renders
`tokenizeSyncMain`'s lines through the same `ColoredLine` pipeline (`p-${i}` keys match the settled snapshot render, so
the seed→worker swap patches memoized lines in place) — colored on the mount frame, pixel-identical to what the worker
lands, and the `SyntaxHighlighter` branch survives only as the no-grammar fallback.

The fallback renderer (`src/components/worker-highlight.tsx`) re-renders the serialized token tree through the SAME
react-syntax-highlighter span pipeline (same `token <type>` classes, same inline line-number spans), so worker and
main-thread output are pixel-identical. While the round trip is in flight it shows a metrically-identical `<pre>`
SKELETON — a REAL `<pre>` (not a div) carrying per-line line-number GUTTER chips and shimmer rows, so a host that
measures the pre's computed font/line-height and the first pure-number span's gutter width (the FileViewer's
`CodeViewSurface`) gets identical metrics on the skeleton frame and the token frame. The shared `customStyle` +
`lineNumberStyle` overrides let the FILE viewer's four source-view sites (raw twin / Markdown Source / HTML Source /
HTML Split) adopt this worker-backed render with their own gutter/padding metrics — the main-thread
`react-syntax-highlighter` element build cost 300–650 ms per mount on large CSS/HTML files and lagged every view↔edit
switch; the shared `lib/SourceViewStyle.ts` builder feeds both the worker block and its fallback so the two paths stay
pixel-identical.

**The registry mirror hazard.** Prism grammars are registered in two hand-maintained lists — the main thread
(`src/lib/highlighter.ts`, PrismLight — the same grammar set plus the js/html/xml aliases the grammars own themselves,
yaml registered BEFORE markdown) and the worker (`src/lib/highlight-worker.ts` REGISTRY — the dependency-ordered 44
entries: markup, clike, css, javascript, typescript, jsx, tsx, yaml, markdown, graphql, c, cpp, java, scala, go, kotlin,
dart, groovy, fsharp, markup-templating, php, python, bash, json, toml, sql, r, matlab, ini, ruby, lua, perl, rust,
julia, swift, powershell, batch, zig, elixir, haskell, erlang, clojure, ocaml, diff). The lists match 1:1 today and the
parity suite pins it. A third file routes FileKind → grammar (`prismLanguageFor` in `lib/prism-language.ts`, driven by
`fileKindFromExt` in `src/lib/scripts.ts`). Adding a highlightable language is therefore THREE coordinated edits — miss
one and the grammar is registered-but-unreachable, routed-but-unregistered (plain gray), or highlighted differently on
the two threads (the parity suite catches the last one). The documented instance: html/markdown were once missing from
the router AND markup unregistered, so view-source rendered plain gray.

Unit coverage: `src/layout/__tests__/code-overlay-engine.test.ts` (window derivation, hysteresis, fold maps,
`viewRowTopOf` null cases, wrapped-row prefixes, the newline spacer, gutter digit sizing) plus `src/lib/__tests__/`
suites for `fold-state`, `fold-view`, `clip-math`, `code-chunks`, and `minimap`.

## Split panes

The split-pane layout is governed by one pure engine: `src/layout/split-pane-engine.ts` (538 lines). It imports
**nothing** — no React, no DOM, no storage. Every rule below is enforced by that module and proven by
`src/layout/__tests__/split-pane-engine.test.ts` (60 tests, 100% branch coverage). All persistence and drag-glue lives
outside the engine, in `src/app/page.tsx` and `src/lib/workspace-session.ts`; the view half of the contract lives in
`src/components/split-file-pane.tsx` ("the engine owns the pane MODEL, THIS component is the pane VIEW").

This section is the full contract; the summary lives in {doc}`../developer/architecture` §2.1–2.2.

---

### State shape

```ts
// The orientation the pane group stacks in, relative to the main editor.
export type SplitOrientation = "right" | "down";

// The complete layout state. Generic over the pane content T.
export interface SplitLayoutState<T> {
  // Whether the pane group is mounted at all.
  open: boolean;
  // Which way the group stacks beside ("right") or below ("down") the main editor.
  orientation: SplitOrientation;
  // Panes left-to-right (right) or top-to-bottom (down), capped at MAX_SPLIT_PANES.
  panes: T[];
  // Each pane's share of the group, in whole percents, summing to exactly 100.
  sizes: number[];
  // The main-editor <-> group divider position, in percent of the editor row/column.
  groupWidthPercent: number;
}
```

Praxam instantiates `SplitLayoutState<SplitTarget>` in `page.tsx`, where each target is an open-file reference
(`folderSlug`, `fileSlug`, `fileName`, `folderName`).

#### Exported constants

| Constant                    | Value | Meaning                                                                 |
|-----------------------------|-------|-------------------------------------------------------------------------|
| `SPLIT_SHARE_FLOOR`         | `10`  | The smallest share one pane may keep, in percent of the group.          |
| `MAX_SPLIT_PANES`           | `4`   | The most panes one group may hold; the UI caps multi-splits here.       |
| `SPLIT_GROUP_WIDTH_MIN`     | `10`  | The smallest width of the whole pane group vs the main editor, percent. |
| `SPLIT_GROUP_WIDTH_MAX`     | `90`  | The largest width of the whole pane group vs the main editor, percent.  |
| `SPLIT_GROUP_WIDTH_DEFAULT` | `50`  | The group's default share of the main editor row/column, percent.       |

#### Exported functions (21)

| Function                                                               | Behavior and edge cases                                                                                                                                                                                                                                                                                          |
|------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `closedSplitLayout<T>()`                                               | The neutral default: `{open: false, orientation: "right", panes: [], sizes: [], groupWidthPercent: 50}`.                                                                                                                                                                                                         |
| `gutterCount(paneCount)`                                               | `Math.max(0, n − 1)`; degenerate non-positive counts return 0.                                                                                                                                                                                                                                                   |
| `gutterIndices(paneCount)`                                             | `[0 … n−2]`, exactly `gutterCount(n)` entries.                                                                                                                                                                                                                                                                   |
| `panePairForGutter<T>(state, gutterIndex)`                             | Returns `{first: g, second: g + 1}`; returns **`null`** when `g < 0 \|\| g + 1 >= panes.length` — a wiring-mistake detector that refuses to guess.                                                                                                                                                               |
| `equalSplitShares(count)`                                              | `[]` for `n ≤ 0`; `base = floor(100 / n)`; the remainder is added 1% at a time from the LAST pane backwards, so the sum is exactly 100.                                                                                                                                                                          |
| `renormalizeSplitSizes(sizes)`                                         | `[]` for empty input; total = sum of clamped-non-negative values; a degenerate total falls back to `equalSplitShares`; otherwise each pane is rescaled to `round(v / total · 100)` with rounding drift fixed onto the last pane.                                                                                 |
| `adjustAdjacentSplitSizes(sizes, firstIndex, deltaPercent)`            | Pair-sum-invariant, floor-clamped, whole-percent redistribution. Returns the **original array reference** (identity no-op) when the pair index is out of range, the delta is non-finite, or rounding absorbs the delta — the no-op reference avoids a pointless re-render. Always returns a new array otherwise. |
| `openSplitLayout<T>(state, orientation, targets)`                      | Identity no-op for an empty target list; caps `targets.slice(0, MAX_SPLIT_PANES)`; assigns `equalSplitShares`; sets `open: true` and the orientation.                                                                                                                                                            |
| `restoreSplitLayout<T>(state, orientation, targets, savedSizes?)`      | Caps targets FIRST; trusts `savedSizes` only when its length equals the capped pane count, the sum is exactly 100, and every value is ≥ `SPLIT_SHARE_FLOOR` — anything else (older snapshot, corruption, missing) falls back to equal shares. Always opens.                                                      |
| `setSplitGroupVisible<T>(state, visible)`                              | Flips ONLY `open`; panes and sizes ride along (menu hide/restore semantics).                                                                                                                                                                                                                                     |
| `applySplitPreset<T>(state, preset)`                                   | Forces `{open, orientation}` in one step without touching panes or sizes.                                                                                                                                                                                                                                        |
| `toggleSplitLayout<T>(state, orientation, targets)`                    | When already open in the same orientation with no targets: close **and clear**. With explicit targets: re-target (never close). In the other orientation: re-open oriented.                                                                                                                                      |
| `retargetSplitPane<T>(state, index, next)`                             | Identity no-op for out-of-range index; otherwise replaces exactly one pane, sizes untouched.                                                                                                                                                                                                                     |
| `closeSplitPane<T>(state, index)`                                      | Identity no-op for out-of-range index; removing the last pane closes the whole group (`{open: false, panes: [], sizes: []}`); otherwise survivors are `renormalizeSplitSizes`-rescaled back to exactly 100.                                                                                                      |
| `resizeSplitGutter<T>(state, gutterIndex, deltaPercent)`               | Refuses (identity) when `panePairForGutter` is null; otherwise delegates to `adjustAdjacentSplitSizes`.                                                                                                                                                                                                          |
| `dragSplitGutterFrom<T>(state, startSizes, gutterIndex, deltaPercent)` | The frozen-snapshot drag primitive — see [Dragging from a frozen snapshot](#dragging-from-a-frozen-snapshot).                                                                                                                                                                                                    |
| `nudgeSplitGutter<T>(state, gutterIndex, stepPercent)`                 | Delegates to `resizeSplitGutter` with a fixed step (keyboard gutter resize); positive grows the left/top pane.                                                                                                                                                                                                   |
| `healSplitLayout<T>(state)`                                            | Returns the same object when the layout is consistent; a pane-less group gets `sizes: []`; a sizes/panes length mismatch is rebuilt to `equalSplitShares`.                                                                                                                                                       |
| `setSplitGroupWidth<T>(state, percent)`                                | Identity no-op for a non-finite percent; otherwise clamps into `[SPLIT_GROUP_WIDTH_MIN, SPLIT_GROUP_WIDTH_MAX]` (10–90).                                                                                                                                                                                         |
| `paneBasisPercent<T>(state, paneIndex)`                                | Returns `state.sizes[paneIndex]`, or `undefined` for an out-of-range pane.                                                                                                                                                                                                                                       |
| `splitLayoutViolations<T>(state)`                                      | The audit function — see [The audit function](#the-audit-function).                                                                                                                                                                                                                                              |

---

### The gutter invariant — *N panes ⇒ exactly N − 1 gutters*

A group of `N` panes has **exactly `N − 1` gutters**, one between every adjacent pair: gutter `g` sits between pane `g`
and pane `g + 1`. The old bug (the historical 3-pane divider bug this module exists to protect) rendered a decorative
divider for panes `2..n` with no pointer wiring. `gutterCount`, `gutterIndices` and `panePairForGutter` make the correct
topology the only expressible one, and the test suite proves it mathematically for every pane count (an exhaustive sweep
for every `n` from 0 to 128).

A gutter drag redistributes width **only within its own pair** — the sum of every other pane is untouched. The
pair-local clamp during a drag is floor-aware: each pane of the dragged pair stays ≥ `SPLIT_SHARE_FLOOR` (10), *relaxed
to `pairSum / 2` when the pair cannot afford the full floor*, so tiny pairs never deadlock.

At render time `page.tsx` renders one separator before each pane with `paneIndex > 0`, which yields exactly
`paneCount − 1` separators — the topology emerges from the loop and matches the engine's arithmetic. Both drag surfaces
are `role="separator"` with `tabIndex={0}`, use pointer capture plus window `pointermove`/`pointerup` listeners, and are
throttled by `rafThrottle` (one state commit per animation frame — see {doc}`../developer/architecture` §3.4). A
mouse-only guard ignores non-primary-button pointers: `if (e.pointerType === "mouse" && e.button !== 0) return;`.

---

### The share invariants

1. `sizes.length === panes.length` **always** — hidden panes keep their shares.
2. `panes.length ≤ MAX_SPLIT_PANES` (4) whenever panes exist.
3. Every share is a whole integer (no fractional percents).
4. Shares sum to exactly 100 whenever panes exist.
5. Every share ≥ `SPLIT_SHARE_FLOOR` (10) when its pair can afford it.
6. The group width sits inside `[10, 90]` percent.

**Visibility is orthogonal to content — deliberately.** The menu Split toggle HIDES the group without clearing it
(`setSplitGroupVisible`); toggling it back restores the same panes at the same sizes. Conversely an open group may
legitimately hold ZERO panes (the empty-split hint state). Neither state is a violation.

The group-width drag surface (main editor ↔ pane group) advertises `aria-valuemin=20` / `aria-valuemax=80` and the page
pre-clamps to 20–80 before calling `setSplitGroupWidth`, which re-clamps to the engine's wider 10–90 range — an
intentional UI narrowing of the engine's legal range. Keyboard arrows move it ±2; intra-group gutters are
keyboard-nudged ±2 via `nudgeSplitGutter` relative to the *current* sizes (not the frozen snapshot).

---

### Dragging from a frozen snapshot

The frozen-snapshot rule exists because of a measured bug. The naive implementation applied each pointermove's delta on
top of the previous applied frame:

```ts
// Every pointermove recomputes the next array from THIS fixed starting point.
const startSizes = splitPaneSizes;

// The cumulative delta is applied through the frozen snapshot, not the live state.
setSplitLayout((prev) => dragSplitGutterFrom(prev, startSizes, pairIndex, deltaPercent));
```

Applying the cumulative delta through a `(prev) => …` updater re-applied it on top of the last applied frame EVERY
frame — the shares accelerated and slammed into the 10% floor within one small drag.
`dragSplitGutterFrom(state, startSizes, gutterIndex, deltaPercent)` encodes exactly this rule: the pair is validated
against the **current live state** (a gutter that no longer exists is refused), while the delta is applied to the
**frozen `startSizes`** captured at pointer-down. The test "applies every move against the pointer-down snapshot" pins
the arithmetic: `+10` then `+20` lands at `+20`, not `+30`.

During a drag the page sets `document.body.style.cursor` to `col-resize`/`row-resize` and `userSelect: "none"`; `onUp`
cancels the throttle, removes the listeners, and resets cursor and user-select. There is no `pointercancel` handler —
the `pointerup` path plus the self-heal effect below cover abandoned drags.

A related self-heal guard runs at the page level: an effect calls `healSplitLayout` on every `splitLayout` change, so
any pane/sizes tear (for example a retarget landing mid-drag) is healed back to consistent shares. `healSplitLayout`
returns the same object for an already-consistent layout, which keeps the effect from looping.

---

### Transitions and restore

- **Open**: `openSplitLayout` assigns equal shares, drops targets beyond 4, and ignores an empty target list entirely.
- **Toggle**: same orientation + no targets ⇒ close and clear (the event path); explicit targets ⇒ re-target; other
  orientation ⇒ re-open oriented.
- **Menu hide / preset**: `setSplitGroupVisible` / `applySplitPreset` only flip visibility and orientation, preserving
  panes + sizes for restore.
- **Session restore**: `restoreSplitLayout` caps at 4 first, then trusts `savedSizes` only when length matches, the sum
  is exactly 100, and every value ≥ 10 — otherwise equal shares. It never half-applies a corrupt snapshot.
- **Page-level restore** (`page.tsx`): gated by the `sessionRestore` setting, one-shot via `sessionRestoredRef`, skipped
  when a URL deep-link pre-picked a file. Targets are re-validated against the fresh folder listing (deleted files are
  dropped); a corrupt snapshot is caught and falls back to a single pane. The group width is restored from the
  orientation-appropriate ratio (`verticalRatio` when "down", else `horizontalRatio`) through `setSplitGroupWidth`,
  which rounds and clamps.
- **Split open events**: the page listens to the `praxam:split-editor` / `praxam:split-editor-down` custom events; the
  fallback target is the most recent OTHER open tab (the current file mirrors into a pane only when it is the sole tab).

---

### The audit function

`splitLayoutViolations(state)` returns a list of human-readable violations, checked in this order:

1. `sizes.length !== panes.length` → `"sizes length L does not match pane count N"` — early return; the deeper checks
   are meaningless without alignment.
2. `panes.length === 0` → return (the empty-split hint state is legal).
3. `panes.length > MAX_SPLIT_PANES` → `"pane count N exceeds the cap 4"`.
4. Any non-integer size → `"non-integer share X"` (one per offending value).
5. `sum !== 100` → `"shares sum to N, not 100"`.
6. Any `sizes[i] < SPLIT_SHARE_FLOOR` → `"pane i share N is below the floor 10"`.
7. `groupWidthPercent` outside `[10, 90]` → `"group width N is out of range"`.

The tests run the audit after EVERY transition of a 500-step randomized storm (LCG seed 20261121;
open/close/drag/toggle/heal/retarget operations), asserting both that `gutterCount === max(0, panes − 1)` and that the
audit stays empty after each step. The app may also call it in dev builds as a cheap assertion; today the audit is
test-side only.

---

### Persistence

The engine itself persists nothing. The keys in play (grep-verified):

| Key                    | Owner                          | Content                                                                                                                                                                                                                                                                                             |
|------------------------|--------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `praxam.session`       | `src/lib/workspace-session.ts` | `WorkspaceSession` v1: `openTabs`, `activeTab`, `splitPane` `{open, orientation, targets, sizes?}`, `bottomPanel`, `splitWidths {horizontalRatio, verticalRatio, rightRailWidth}`, `dirtyBuffers`, `terminalSessions`, `consoleSessionId`, `savedAt`. A stale/unknown version is dropped wholesale. |
| `praxam.session.v1`    | legacy                         | One-time migration into `praxam.session`.                                                                                                                                                                                                                                                           |
| `praxam.layout-preset` | `src/lib/layout-presets.ts`    | The selected preset id; removed on Reset layout.                                                                                                                                                                                                                                                    |
| `praxam.layout`        | `page.tsx`                     | `sidebarWidth` (160–480) and `codePanelHeight` (10–90) only — NOT split state.                                                                                                                                                                                                                      |

The save path (`page.tsx`): while the split group is open with panes, `splitPane` is saved as
`{open: true, orientation, targets, sizes}` (the dragged per-pane shares persist, so a reload lands the multi-pane
layout at the same sizes); otherwise `{open: false, orientation, targets: []}`. Both ratios are stored as
`splitPaneWidthPercent / 100`, so an orientation flip keeps each layout's last size. Saves go through
`saveWorkspaceSession(snapshot, 700)` (debounced) with a `beforeunload` flush. The loader sanitizes `sizes` to finite
values in `(0, 100)` before handing them to `restoreSplitLayout`, which applies the final trust checks.

The pane view (`split-file-pane.tsx`) receives `basisPercent?: number` and renders `style={{ flex: `0 1 ${basisPercent}%
` }}`, falling back to `flex-1 basis-0` classes when undefined — "undefined only in the transitional frame where the
sizes array trails the pane list".

---

### Test coverage

`src/layout/__tests__/split-pane-engine.test.ts` — 60 `it` blocks under 21 `describe` groups, written in two proof
styles (exhaustive examples and property sweeps), claiming 100% branch coverage. Highlights:

- The gutter invariant proven by an exhaustive sweep for every `n` from 0 to 128.
- The 3-pane ⇒ 2-gutter shape of that historical divider bug.
- Equal-share remainder distribution with a sweep for every count.
- Pair-sum invariance and floor clamps under `adjustAdjacentSplitSizes`.
- The frozen-snapshot drag arithmetic (`+10` then `+20` lands at `+20`).
- `restoreSplitLayout` trusting well-formed saved shares and rejecting unsound ones.
- The menu hide/restore toggle preserving panes AND sizes.
- The audit flagging every violation class (and accepting the legal visibility extremes).
- The 500-step randomized transition storm asserting the invariants after EVERY step.
- A module-surface test asserting exactly the 21 exports the page consumes.

## The Pyright language-server sidecar

Pyright runs as a managed sidecar process (spawned `--stdio`, single instance, crash-budgeted) and provides cross-file
F12 definition jumps, typed hovers, project-wide F2 rename with preview, and live diagnostics. Every feature debounces
on BOTH sides of the wire, and every gesture falls back to the pre-LSP text heuristics when the server is missing or
dead — the sidecar is an accelerator, never a dependency. This section is the full contract; the summary lives in {doc}
`../developer/architecture` §7.

---

### Module ownership

Ten modules, each with exactly one job:

| Module                               | Owns                                                                                                                                                                                                  | Key exports                                                                                                                                                                                                                                                        |
|--------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `src/lib/pyright-lsp.ts`             | The server-side **process manager**: spawn, JSON-RPC correlation, the lifecycle state machine, the crash budget, document sync, the diagnostics cache, the `globalThis.__praxamPyrightLsp` singleton. | `class PyrightLspManager` (`getStatus`, `resolveLaunch`, `ensure`, `stop`, `syncDocument`, `closeDocument`, `clearDocuments`, `hover/definition/references/prepareRename/rename`, `getDiagnostics`), `getPyrightLspManager()`, `resetPyrightLspManagerForTests()`. |
| `src/lib/lsp-jsonrpc.ts`             | Pure byte-level JSON-RPC **framing** over stdio (`Content-Length` headers) with resync and tolerant parsing.                                                                                          | `encodeLspMessage(payload)`, `class LspMessageDecoder`, `MAX_LSP_BODY_BYTES = 32 MiB`, `MAX_LSP_HEADER_BYTES = 16 KiB`.                                                                                                                                            |
| `src/lib/lsp-debounce.ts`            | The pure **time** primitive: trailing-edge + max-wait-capped debounce with 5 invariants and an injectable clock.                                                                                      | `createLspDebouncer<T>({delayMs, maxWaitMs, onFlush, clock?})` → `{push, pending, flush, cancel}`.                                                                                                                                                                 |
| `src/lib/lsp-mapping.ts`             | Pure **translators**: LSP 0-based ↔ Praxam 1-based positions, `file://` URI → folder/file, raw LSP results → UI row shapes.                                                                           | `toOneBasedLine`, `toOneBasedCol`, `uriToAbsolutePath`, `locateScriptPath`, `mapHover`, `mapDefinition`, `mapReferenceLocations`, `mapDiagnostics`, `mapPrepareRename`, `mapRenameEdits`, `applyExactRenames`, `severityFromLsp`.                                  |
| `src/lib/lsp-request.ts`             | Shared **request-body parsing** + traversal-guarded file resolution for every `/api/lsp/*` route, plus a bounded line-snippet reader.                                                                 | `resolveLspDocument(body)`, `readLineSnippet(absPath, line)` (files > 2 MB skipped, snippets trimmed to 200 chars), `joinScriptPath`.                                                                                                                              |
| `src/lib/pyright-client.ts`          | The browser **fetch + shape-validation layer** for `/api/lsp/*` — never throws; corrupt rows collapse to fallback values.                                                                             | `postLspDocument`, `fetchLspHover`, `fetchLspDefinition`, `fetchLspReferences`, `fetchLspRenamePrepare`, `fetchLspRenameApply`, `fetchLspDiagnostics`, `fetchLspStatus`, `mergeLspDiagnostics`.                                                                    |
| `src/hooks/use-pyright-lsp.ts`       | **React**: document sync, debounced hover, the SSE diagnostics stream (the 1.5 s poll stays as the fallback), immediate F12/⇧F12/F2, the availability latch.                                          | `usePyrightLsp(options): PyrightLspSession`.                                                                                                                                                                                                                       |
| `src/lib/editor-lsp-actions.ts`      | The **decision ladder** for F12 / ⇧F12 gestures (kept out of the 8.6k-line code-viewer; unit-testable; no React/DOM).                                                                                 | `gotoDefinitionViaLsp`, `referencesViaLsp`.                                                                                                                                                                                                                        |
| `src/lib/python-symbols.ts`          | The no-sidecar **symbol fallback**: the AST-lite regex parser.                                                                                                                                        | `parsePythonSymbols`, `formatSymbol`.                                                                                                                                                                                                                              |
| 12 thin routes (`src/app/api/lsp/*`) | **HTTP**: one route per LSP surface, nothing else.                                                                                                                                                    | See the route table below.                                                                                                                                                                                                                                         |

#### Route table

All routes: `runtime = "nodejs"`, `dynamic = "force-dynamic"`, validation via `resolveLspDocument` (400 +
`{ok: false, error}` on malformed input). A missing pyright is a feature downgrade, never an error — `unavailable`
answers HTTP **200** with `available: false`.

| Route                         | Method    | Request (exact fields)                                                                                                                       | Response (exact fields)                                                                                                                                                                                                                                         |
|-------------------------------|-----------|----------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `/api/lsp/document`           | POST      | `folder`, `file`, `content?`, `close?`, `interpreter?`                                                                                       | `{ ok, available, state, reason, generation, serverVersion }`                                                                                                                                                                                                   |
| `/api/lsp/hover`              | POST      | `folder`, `file`, `content`, `line` (1-based), `col` (1-based), `interpreter?`                                                               | `{ ok, available, hover: { title, body? } \| null }`                                                                                                                                                                                                            |
| `/api/lsp/definition`         | POST      | `folder`, `file`, `content`, `line`, `col`, `interpreter?`                                                                                   | `{ ok, available, targets: [{ folderName, fileName, folderSlug, fileSlug, line, col }], externalCount }`                                                                                                                                                        |
| `/api/lsp/references`         | POST      | `folder`, `file`, `content`, `line`, `col`, `interpreter?`                                                                                   | `{ ok, available, hits: [{ folder, folderSlug, file, fileSlug, line, snippet }] }` (same shape as `/api/full-text-search`)                                                                                                                                      |
| `/api/lsp/rename`             | POST      | Phase 1: `folder`, `file`, `content`, `line`, `col`, `interpreter?`. Phase 2 adds `mode: "apply"`, `newName` (`/^[A-Za-z_][A-Za-z0-9_]*$/`). | Phase 1: `{ ok, available, supported, placeholder?, line?, col?, endCol? }`. Phase 2: `{ ok, available, supported, source: "pyright", name, files, totalOccurrences }` with per-file `occurrences: [{ line, col, endCol, snippet, context: "code", defSite }]`. |
| `/api/lsp/diagnostics`        | GET       | query `folder`, `file`                                                                                                                       | `{ ok, available, diagnostics: [{ line, col?, severity, message }], version }` — reads the manager's cache only, never spawns.                                                                                                                                  |
| `/api/lsp/symbols`            | GET+POST  | `folder`, `file`, `content?`, `lspOff?`                                                                                                      | `{ ok, available, symbols: [{ name, kind, line, character, selectionLine, selectionCharacter, detail? }] }` — the flat document outline; `kind` is the raw LSP SymbolKind number (5 = Class, 12 = Function, …).                                                 |
| `/api/lsp/semantic-tokens`    | GET+POST  | `folder`, `file`, `content?`, `lspOff?`                                                                                                      | `{ ok, available, tokens: { data: number[] } \| null, legend: string[] }` — the RAW five-int-per-token encoding plus the paired legend; deliberately not wired into editor highlighting (the future semantic highlighter's extension point).                    |
| `/api/lsp/code-actions`       | POST      | `folder`, `file`, `content`, `line`, `col`, `endLine?`, `endCol?`, `diagnostics?`, `lspOff?`                                                 | `{ ok, available, actions: [{ title, kind?, edit: [{ startLine, startCharacter, endLine, endCharacter, newText }], isPreferred? }] }` — quick fixes for the CURRENT document only; actions living in other files drop.                                          |
| `/api/lsp/warm`               | POST      | `lspOff?`                                                                                                                                    | `{ ok, state, generation, servers }` — the background sidecar warm-up at app load; a refused warm (no interpreter, crash backoff) is a normal `{ ok: true, state: "unavailable" \| "failed" }`, never an error.                                                 |
| `/api/lsp/diagnostics/stream` | GET (SSE) | query `folder`, `file`, `lspOff?`                                                                                                            | Events `data: { diagnostics, version, generation }` — the initial snapshot on connect, then every publish/restart the 250 ms server-side watcher observes; `: ping` every 15 s; self-closes after 5 min (the client reconnects; the snapshot heals misses).     |
| `/api/lsp/status`             | GET       | none                                                                                                                                         | `{ ok, state, ready, available, reason, serverVersion, pythonPath, generation, restarts, startedAt, processAlive }` — pure snapshot, never spawns.                                                                                                              |

---

### Process lifecycle

States: `stopped → starting → ready`, with a crash path through `failed` back to `starting`, and a terminal
`unavailable`:

1. `stopped → starting` when `ensure()` begins a spawn; `starting → ready` on a successful `initialize` handshake
   (generation += 1, `startedAt` stamped).
2. `ready → failed` on a child exit while `restarts < DEFAULT_MAX_AUTO_RESTARTS (3)`; `failed → starting` on the next
   `ensure()` after the backoff window (`DEFAULT_BACKOFF_MS = 2_000`).
3. Any state → `unavailable` when `restarts >= 3` ("gave up after N crashes"), negative-cached for
   `DEFAULT_NEGATIVE_PROBE_TTL_MS = 30_000` (30 s). Launch-resolution failure or a spawn error takes the same path.
4. `stop(reason)` (shutdown, interpreter change) → `stopped`, clearing documents, diagnostics, `serverVersion`,
   `pythonPath`.

The crash budget is **forgiven only when the instance has served a real feature request**: `servedSinceStart` is set
after a resolved hover/definition/references/prepareRename/rename; a crash after serving resets `restarts = 1` (a fresh
incident), a crash before serving accumulates. A successful handshake alone does NOT reset the budget.

**The launch ladder** (`resolveLaunch()`, exact order):

1. The `PRAXAM_PYRIGHT_PATH` env var — a `.js/.cjs/.mjs` path runs through `process.execPath` (works on Windows where
   `.cmd` shims would need a shell); otherwise an X_OK-probed direct executable.
2. `<projectRoot>/node_modules/pyright/langserver.index.js` — what `bun add -d pyright` installs.
3. Bare `pyright-langserver` on `PATH` (POSIX only, probed per PATH dir with `fs.accessSync(X_OK)`).

**Never `npx`** — npx's cold-start latency and network behaviour make it unusable for a keystroke-latency-sensitive
sidecar. The spawn is always
`spawn(command, [...args, "--stdio"], { stdio: ["pipe","pipe","pipe"], windowsHide: true, shell: false })` — no shell
anywhere, so no injection and no `.cmd` parsing.

**Interpreter changes** perform a clean restart: when the requested path differs from the running `pythonPath`,
`ensure()` stops the process ("interpreter changed") and restarts against the new path; `generation` increments on each
successful start so clients detect the restart and re-sync. The `initialize` handshake carries
`initializationOptions.python.pythonPath`, so pyright resolves types against that interpreter.

**Orphan prevention:** the initialize params carry `processId: process.pid` (pyright self-terminates if the Praxam
server dies); static once-per-process hooks on `exit`/`SIGINT`/`SIGTERM` SIGKILL the singleton child. A clean `stop()`
sends `shutdown` with a 1,500 ms budget, an `exit` notification, waits a 400 ms grace, then SIGKILL (idempotent). The
manager is pinned on `globalThis.__praxamPyrightLsp` — HMR-proof.

The JSON-RPC details: `Content-Length: <utf-8 body bytes>\r\n\r\n` framing (body byte count, not char count); the
decoder is incremental over raw Buffers with resync-to-next-header for wrapper noise, an oversized-header drop (16 KiB),
a body cap (32 MiB), and tolerant `JSON.parse` that reports faults without wedging. The initialize params are
`{ processId, clientInfo: { name: "praxam" }, capabilities: {}, rootUri: null, initializationOptions: { python: { pythonPath } } }` —
no client capabilities are advertised; `workspace/configuration` server requests are answered with one benign `{}` per
item; `textDocument/publishDiagnostics` is cached per-URI with a monotonic version bump. The initialize handshake times
out at `DEFAULT_INIT_TIMEOUT_MS = 15_000`; each request at `DEFAULT_REQUEST_TIMEOUT_MS = 5_000` — and a timeout NEVER
kills the server: the pending entry is deleted so a late response is dropped by unknown id.

---

### Debouncing invariants — the two-sided contract

| Surface                         | Value                                                                           | Constant                                                 |
|---------------------------------|---------------------------------------------------------------------------------|----------------------------------------------------------|
| Typing sync — trailing edge     | **300 ms**                                                                      | `DOCUMENT_SYNC_DELAY_MS` (client hook)                   |
| Typing sync — max wait ceiling  | **1500 ms**                                                                     | `DOCUMENT_SYNC_MAX_WAIT_MS`                              |
| Hover debounce                  | **150 ms**                                                                      | `HOVER_DELAY_MS`                                         |
| Hover max wait                  | **600 ms**                                                                      | `HOVER_MAX_WAIT_MS`                                      |
| Hover stale-response drop       | a sequence number — a response whose `seq !== hoverSeqRef.current` is discarded | (not a timer)                                            |
| Diagnostics poll interval       | **1500 ms**, only while `status === "ready"`                                    | `DIAGNOSTICS_POLL_MS`                                    |
| Server-side didChange coalesce  | **120 ms**                                                                      | `DEFAULT_COALESCE_MS` (manager)                          |
| Live ruff re-lint (edit buffer) | **700 ms**                                                                      | `LIVE_LINT_DEBOUNCE_MS` (`use-live-lint-diagnostics.ts`) |

**User gestures (F12 / ⇧F12 / F2) are NEVER debounced** — they are immediate, user-initiated calls (`definitionAt`,
`referencesAt`, `renamePrepareAt`, `renameApplyAt`), and any request touching a document force-flushes the pending
server-side coalesced change first (`immediate: true` sync inside `withCurrentDocument`).

The composed effective typing rate: ≤ ~4 posts/second client-side, collapsed to one `didChange` per 120 ms server-side.
The `lsp-debounce` primitive itself guarantees five invariants: (1) trailing edge, latest-wins, fires once; (2) flush
within `maxWaitMs` of the window's opening push; (3) at most one scheduled timer; (4) `cancel()` drops payload and timer
so the callback never fires; (5) `flush()` fires immediately.

---

### The fallback ladder

Ask the sidecar first; if there is no answer, run the pre-LSP text heuristics, with the AST-lite parser as the floor
that always works offline:

1. **Sidecar (LSP-first)** — `gotoDefinitionViaLsp` / `referencesViaLsp` in `src/lib/editor-lsp-actions.ts` require (a)
   a session (the `availableRef` latch true) and (b) a position `{line ≥ 1, col ≥ 1}`, then ask the sidecar immediately.
   In-project targets jump (first target for F12); external-only targets toast "definition is in `<package>`"; semantic
   hits open the peek-references popup (same `ReferenceHit` shape as text search).
2. **Pre-LSP text heuristics** — on no session / no position / `available: false` / an empty answer, the functions
   return `false`/`null` and the caller runs its fallback: `wordAt` + `/api/full-text-search` feeding the same popup /
   Find Usages dialog. If the sidecar answered "no definition found", the heuristic still gets a chance (dynamic
   patterns pyright cannot resolve).
3. **`python-symbols.ts` AST-lite parser** — the regex `def`/`async def`/`class`/block parser powering the symbol
   outline, folding, and hover fallback whenever the sidecar is unavailable. Works fully offline.

The client hook's behavior on top: on mount/file-open it pushes `{folder, file, content, interpreter}` into the 300 ms
doc-sync debouncer; on file switch it fire-and-forgets a `didClose` for the previous document; on unmount the same for
the current one. Every fresh diagnostics batch is relayed to the app as
`window.dispatchEvent(new CustomEvent("praxam:lsp-diagnostics", { detail: { folderSlug, fileSlug, diagnostics } }))` for
the Problems panel; the poll skips `version === 0` with zero rows and re-renders only on a version change. The first
sync answering `available: false` latches the hook to `"unavailable"` (hover flush becomes a no-op); the latch resets
when the interpreter changes — a changed interpreter legitimizes a retry.

Security posture: `resolveLspDocument` runs every request through `resolveScriptPath(folderSlug, fileSlug)` from
`@/lib/scripts` (deslugged, `.py`-only, `path.relative` containment, `fs.stat` isFile) — a crafted slug cannot escape
the scripts root through the LSP routes any more than through `/api/code`. `locateScriptPath` re-applies the same guard
to server→client URIs (external results are counted or dropped, never navigated). Body caps: 32 MiB wire messages, 16
KiB headers, 2 MB snippets. The stderr tail is bounded at 4,096 chars. Every route 400s on non-JSON bodies, missing
slugs, `line/col < 1`, missing content, or an invalid `newName` identifier — verbatim error strings.

Test coverage (`src/lib/__tests__/`): `pyright-lsp.test.ts` (launch resolution incl. env precedence, handshake,
didChange coalescing, diagnostics caching, request timeouts without a server kill, crash backoff/budget/give-up,
interpreter restart + generation bump, shutdown, singleton), `lsp-jsonrpc.test.ts`, `lsp-debounce.test.ts`,
`lsp-mapping.test.ts`, `pyright-client.test.ts`, `editor-lsp-actions.test.ts`, `python-symbols.test.ts`, plus the
protocol-faithful mock server `fixtures/mock-langserver.mjs` — a Content-Length-framed Node script driven by `MOCK_LOG`/
`MOCK_DELAY_MS` env vars and text markers (`KILL_SERVER`, `PUBLISH_DIAG`, `CROSS_FILE`, `mock_symbol`), so the whole
lifecycle is proven in CI without pyright.
