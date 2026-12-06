# Editor & Viewers

```{admonition} TL;DR
:class: tip
How files open and get edited: the View/Edit modes with per-editor zoom, the Python editor (completion, signature help, rainbow brackets, ruff/mypy diagnostics with quick-fixes, # %% cells, multi-caret editing, Vim mode), the Markdown studio with synced live preview, notebooks rendered with real JSON write-back, and the sandboxed HTML/CSS preview that resolves linked stylesheets against the file's folder. Data viewers (CSV, JSON, SQLite) and the media/document tools (images with EXIF, audio/video, PDFs, archives, hex) get their summaries with links to the deep dives.
```

## View / Edit modes

Every text file opens in **View** (syntax-highlighted, fast, virtualized for huge files). Switch to **Edit** with the View|Edit segmented control (or `F2`/double-click) for the inline editor with the same theme, format-on-save, auto-indent and block inserts.

- The toolbar groups rare actions into dropdowns: **File** (open folder, download, copy), **AI** (explain, improve, tests, external routing), **Insert** (language-aware code blocks).
- On small screens the edit-mode cluster (Insert / Save / Cancel) collapses into a single **Editing** dropdown so the toolbar never overlaps.
- Zoom persists per editor (`praxam.codeZoom`); the stats chip shows lines plus live error/warning/misspelling counts.

## Python editor

- Code completion (keywords + symbols + dictionary), signature help, rainbow brackets, indent guides, sticky scroll, bookmarks, Vim mode (Settings → Editor).
- Inline diagnostics (ruff/mypy) with quick-fixes; the blame gutter and git diff gutters can be toggled per setting.
- Cells (`# %%`) run individually; multi-caret editing supports box selection, case-preserving replace and block ops.

## Markdown studio

`.md` files offer Studio mode: editor + live preview with synced scrolling and outline, plus format, front-matter awareness, badges, KaTeX math and Mermaid diagrams.

## Notebooks

`.ipynb` renders as cells with outputs, per-cell run, execution counts and a notebook-aware outline; the edit mode writes back real JSON.

## HTML & CSS

- HTML files render in a sandboxed iframe. **Linked stylesheets load**: `<link href="styles.css" rel="stylesheet">` is resolved against the file's folder, fetched and inlined into the preview, and relative image/script URLs are rewritten to the file API — the preview shows the page as a browser serving the folder would.
- Layouts: Preview / Split / Source, word wrap, beautify in edit mode.
- The bottom-panel **Preview** tab serves any HTML entry document of the active folder through `/api/preview` with live reload (a watcher streams change events) and piped console output.

## Data viewers

- **CSV/TSV**: grid editor with sorting, filtering, formulas, statistics, transform pipeline, chart preview.
- **JSON/NDJSON**: the inspector tree with JSONPath queries, leaf editing, format/minify, and collapse-all / expand-all.
- **SQLite `.db`**: schema card, ER diagram, tables, relations, ORM models and Schema SQL; Browse buttons jump into the workbench's Data view.

See [Data Files & JSON](data-files.md) and [SQLite Workbench & CRUD](workbenches.md) for the deep dives.

## Media & documents

Images (with EXIF, crop, convert), audio/video (trim, convert, waveform), PDFs (info, merge/split, page images), archives (zip/tar/gz/rar browse + extract), and a hex editor with in-place guarded editing for any binary.
