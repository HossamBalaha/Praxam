# Editor & Viewers

```{admonition} TL;DR
:class: tip
How files open and get edited: the View/Edit modes with per-editor zoom, the Python editor (completion, signature help, rainbow brackets, ruff/mypy diagnostics with quick-fixes, # %% cells, multi-caret editing, Vim mode), the Markdown studio with synced live preview, notebooks rendered with real JSON write-back, and the sandboxed HTML/CSS preview that resolves linked stylesheets against the file's folder. Data viewers (CSV, JSON, SQLite) and the media/document tools (images with EXIF, audio/video, PDFs, archives, hex) get their summaries with links to the deep dives.
```

## View / Edit modes

Every text file opens in **View** (syntax-highlighted, fast, virtualized for huge files). Switch to **Edit** with the
View|Edit segmented control (or `F2`/double-click) for the inline editor with the same theme, format-on-save,
auto-indent and block inserts.

- The toolbar groups rare actions into dropdowns: **File** (open folder, download, copy), **AI** (explain, improve,
  tests, external routing), **Insert** (language-aware code blocks).
- On small screens the edit-mode cluster (Insert / Save / Cancel) collapses into a single **Editing** dropdown so the
  toolbar never overlaps.
- Zoom persists per editor (`praxam.codeZoom`); the stats chip shows lines plus live error/warning/misspelling counts.

The two modes are two render paths in one component (`src/components/code-viewer.tsx`) — the read-only highlighted view
and a real textarea for edits, sharing one undo engine:

```mermaid
flowchart TD
    subgraph V["View path"]
        A["open file"] --> B["GET /api/file"]
        B --> C{"over 800 lines?"}
        C -->|no| D["single highlight block"]
        C -->|yes| E["200-line chunks, one per frame"]
        D --> F["overlay window, 40-line margin"]
        E --> F
        F --> G["marks mount for windowed rows only"]
    end
    subgraph W["Edit path"]
        H["F2 / double-click"] --> I["textarea"]
        I --> J["editor-undo groups"]
        J --> K["format-on-save, POST /api/file-write"]
    end
```

Overlays that must land on exact rows (line numbers, squiggles, spell chips, bookmark markers) never mount for the whole
file: `src/layout/code-overlay-engine.ts` derives the visible row window plus a 40-line margin (`OVERLAY_WINDOW_MARGIN`)
and only marks inside it render, recomputed on scroll behind a 20-line hysteresis (`OVERLAY_WINDOW_HYSTERESIS`) so a
scroll gesture re-renders a couple of times, never per frame.

Large files shed features in steps instead of freezing the tab, and a chip at the top-left states exactly what got
disabled — every step below is a constant in the code:

| File size                 | Constant                                                  | What changes                                                                                                                                                                                          |
|---------------------------|-----------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| over 800 lines            | `FULL_CHUNK_THRESHOLD` (`src/lib/code-chunks.ts`)         | rendering turns progressive — chunks of `FULL_CHUNK_LINES` (200) mount one per animation frame behind a live "Rendering N of M lines" loader, and chunk boundaries never split a triple-quoted string |
| over 5,000 lines          | `MAX_RENDER_LINES` (`src/components/code-viewer.tsx`)     | view mode stops rendering and shows the too-large fallback with a download button; Edit still loads the text, without syntax colors                                                                   |
| over 8,000 lines          | `MINIMAP_MAX_LINES` (`src/lib/minimap.ts`)                | the minimap is dropped                                                                                                                                                                                |
| over 40,000 chars in Edit | `EDIT_PLAIN_MAX_CHARS` (`src/components/code-viewer.tsx`) | the edit-mode highlight backdrop goes plain — a single paused re-highlight at this size takes seconds                                                                                                 |

Both modes share one undo history per buffer (`src/lib/editor-undo.ts`): typing bursts inside `EDITOR_UNDO_COALESCE_MS`
(1500 ms) merge into one group, structural edits always open a fresh one, the stack keeps `EDITOR_UNDO_STACK_MAX` (300)
groups, and when caps evict entries a `praxam:undo-evicted` notice says so instead of trimming silently.

## Python editor

- Code completion (keywords + symbols + dictionary), signature help, rainbow brackets, indent guides, sticky scroll,
  bookmarks, Vim mode (Settings → Editor).
- Inline diagnostics (ruff/mypy) with quick-fixes; the blame gutter and git diff gutters can be toggled per setting.
- Cells (`# %%`) run individually; multi-caret editing supports case-preserving replace and block ops (rectangular box
  selection is not implemented).

Feature availability splits by mode — every row below comes from the component's own gates
(`src/components/code-viewer.tsx`):

| Feature                                          | View                                 | Edit                                        |
|--------------------------------------------------|--------------------------------------|---------------------------------------------|
| Syntax highlighting                              | Prism blocks, chunked past 800 lines | highlight backdrop, plain past 40,000 chars |
| Minimap                                          | yes (20 to 8,000 lines)              | no                                          |
| Sticky scroll header                             | yes                                  | no                                          |
| Bookmark gutter markers                          | yes                                  | yes — Ctrl+F2 toggles                       |
| Spell check and replace                          | yes                                  | yes, re-checked on the live buffer          |
| Multi-caret and block ops                        | no                                   | yes                                         |
| Vim mode with ex bar                             | no                                   | yes                                         |
| Completion, signature help, auto-pairs, snippets | no                                   | yes                                         |
| Format Document and format-on-save               | no                                   | yes                                         |

Vim mode (Settings → Editor) layers a headless modal engine in front of the textarea (`src/lib/vim-mode.ts`): every
keydown is offered to the controller first and unconsumed keys fall through to the editor's native handling, `u` and
Ctrl+R stay host-owned so the editor's undo stack remains the single history, and the ex command bar wires to the
editor's real save and close hooks:

| Ex command     | Also accepted                                                         | Effect                                                        |
|----------------|-----------------------------------------------------------------------|---------------------------------------------------------------|
| `:w`           | `:write`                                                              | save through the save hook                                    |
| `:q`           | `:q!`, `:quit`                                                        | close through the close hook                                  |
| `:wq`          | `:x`                                                                  | save, then close                                              |
| `:noh`         | `:nohl`, `:nohlsearch`                                                | clear the ex bar's message                                    |
| `:set nu`      | `:set number`; off with `:set nonu`, `:set nonumber`                  | absolute line numbers                                         |
| `:set rnu`     | `:set relativenumber`; off with `:set nornu`, `:set norelativenumber` | relative numbers, hybrid — the caret line stays absolute      |
| `:%s/old/new/` | trailing `g`                                                          | substitute the first match per line; `g` replaces every match |

Diagnostics also arrive from the Pyright LSP sidecar: the editor's hook (`src/hooks/use-pyright-lsp.ts`) syncs the
buffer with a 300 ms debounce (1500 ms max wait), requests hover with a 150 ms debounce (600 ms max) and receives live
diagnostics through an SSE PUSH stream (`GET /api/lsp/diagnostics/stream`): the sidecar pushes
`textDocument/publishDiagnostics` into a server-side cache, a 250 ms server-side watcher
(`src/lib/lsp-diagnostics-watcher.ts`) fires the moment the cache moves, and each fresh batch is broadcast as a
`praxam:lsp-diagnostics` window event for the Problems panel, re-rendering only when the per-file version changes. The
stream self-closes every 5 minutes and reconnects (the initial snapshot heals any missed batch); when the stream cannot
be established — an offline route, an old deployment, the JSON "no server" answer — the hook falls back to the original
1500 ms poll (`src/app/api/lsp/diagnostics/route.ts`) unchanged.

## Crash recovery: what survives a reload

Unsaved edits are captured to the workspace session (`praxam.session`) every 4 seconds and synchronously on close —
and the capture now asks **both** editors, so a `.py` buffer and a markdown/SQL/JSON/text buffer survive identically.
The restore feeds a stored buffer back into whichever viewer owns the file, but only into an editor you have not
touched since it opened (your live typing always wins over the snapshot).

```mermaid
flowchart TD
    A["edit any file"] --> B["4 s capture tick / beforeunload"]
    B --> C["getEditState()"]
    C --> D{"buffer dirty?"}
    D -->|yes| E["praxam.session dirtyBuffers[key]"]
    D -->|no| F["entry removed"]
    E --> G["reload / F5"]
    G --> H["file loads"]
    H --> I{"stored buffer for this file?"}
    I -->|yes| J{"user already typing?"}
    J -->|no| K["restore + caret + scrollTop"]
    J -->|yes| L["live session wins"]
    I -->|no| M["normal open"]
```

| What is restored                                    | Python editor | Every other editor (markdown, SQL, JSON, text, HTML…) | Notes                                                                                                    |
|-----------------------------------------------------|---------------|--------------------------------------------------------|----------------------------------------------------------------------------------------------------------|
| The unsaved edit buffer                             | yes           | yes                                                    | one shot per open; a file you already typed in keeps YOUR buffer                                          |
| Caret position and exact scroll offset              | yes           | yes                                                     | scroll round-trips even when the caret sits mid-screen                                                   |
| Open tabs, split layout, bottom panel, terminal contexts | yes      | yes                                                     | the whole workspace session doc (`src/lib/workspace-session.ts`)                                         |
| Undo history                                        | yes           | yes                                                     | per-file timeline re-hydrated from sessionStorage + the IndexedDB mirror                                  |
| Storage corruption after an interrupted upgrade     | —             | —                                                       | the one-time migration pass (`src/lib/storage-migrations.ts`) deletes the stale `.v1` twin keys a v1 pass left behind — cleared galleries stay cleared |

## Markdown studio

`.md` files offer Studio mode: editor + live preview with synced scrolling and outline, plus format, front-matter
awareness, badges, KaTeX math and Mermaid diagrams.

## Notebooks

`.ipynb` renders as cells with outputs, per-cell run, execution counts and a notebook-aware outline; the edit mode
writes back real JSON.

## HTML & CSS

- HTML files render in a sandboxed iframe. **Linked stylesheets load**: `<link href="styles.css" rel="stylesheet">` is
  resolved against the file's folder, fetched and inlined into the preview, and relative image/script URLs are rewritten
  to the file API — the preview shows the page as a browser serving the folder would.
- Layouts: Preview / Split / Source, word wrap, beautify in edit mode.
- The bottom-panel **Preview** tab serves any HTML entry document of the active folder through `/api/preview` with live
  reload (a watcher streams change events) and piped console output.

## Data viewers

- **CSV/TSV**: grid editor with sorting, filtering, formulas, statistics, transform pipeline, chart preview.
- **JSON/NDJSON**: the inspector tree with JSONPath queries, leaf editing, format/minify, and collapse-all / expand-all.
- **SQLite `.db`**: schema card, ER diagram, tables, relations, ORM models and Schema SQL; Browse buttons jump into the
  workbench's Data view.

See [Data Files & JSON](data-files.md) and [SQLite Workbench & CRUD](workbenches.md) for the deep dives.

## Media & documents

Images (with EXIF, crop, convert), audio/video (trim, convert, waveform), PDFs (info, merge/split, page images),
archives (zip/tar/gz/rar browse + extract), and a hex editor with in-place guarded editing for any binary.
