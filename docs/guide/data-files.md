# Data Files & JSON

```{admonition} TL;DR
:class: tip
What Praxam does with data files: CSV/TSV/spreadsheets open in a grid editor with column statistics, chart preview and the chainable transform pipeline (filter/sort/select/rename/group-by/pivot/join with a live preview); JSON/JSONL/NDJSON open in the tree inspector with JSONPath queries, leaf editing and format/minify; Parquet and Feather surface through the DuckDB workbench. The page also covers the archives browser, the hex editor and the media studios (image, audio, video, PDF) — use it to find the right viewer for any file kind.
```

## Data file browser

Every data file in a folder is one click away (**Data ▸ Data files**): CSV/TSV/XLSX, JSON/JSONL/NDJSON, YAML/TOML/INI, Parquet/Feather, SQLite `.db`, and more — each opening in its purpose-built viewer.

## CSV / TSV / spreadsheets

- **Grid editor**: sticky headers, sorting, filtering, formula bar (arithmetic over columns), cell editing, add/delete rows and columns.
- **Column statistics**: per-column min/max/mean/median/distinct/missing with distributions.
- **Chart preview**: quick charts over the loaded table.
- **Transform pipeline** (Data ▸ Transform pipeline…): chain filter / sort / select / rename / group-by / pivot / join steps with a live preview, then download the result or save it into the project as a new file. The dialog **auto-heights** to its content — no dead space below a short table.

## JSON & NDJSON

The JSON inspector renders a collapsible tree of the parsed document:

- **Tree / Text** modes; live validation with a jump-to-error-line button.
- **Collapse all / Expand all** — one click folds or unfolds every object and array in the document (no more toggling node by node).
- **JSONPath queries** (`$.items[?(@.price > 10)]` — wildcards and filters included) highlight matches in the tree and list the first results.
- **Leaf editing** — double-click a string/number/boolean to edit in place; committed edits rewrite the whole document; the toolbar's Undo edit pops the last change.
- **Format / Minify** one-click rewrites (record streams keep their layout — NDJSON files are never corrupted).
- `.ndjson` opens in the same inspector with a record-count badge.

## SQLite

See [SQLite Workbench & CRUD](workbenches.md).

## Parquet, Feather, DuckDB

The DuckDB workbench runs SQL over Parquet/CSV sources; spreadsheets (`.xlsx`) open in the grid editor; Parquet/Feather surface schema + preview through the data-sheet API.

## Archives, hex, media

- **Archives**: `.zip`, `.tar`, `.tar.gz`, `.tgz`, `.gz`, `.rar` browse and extract in place.
- **Hex editor**: offset navigation, search, guarded in-place editing.
- **Media studios**: image (crop/convert/EXIF), audio (trim/convert), video (trim/convert), PDF (merge/split/info) — see the Tools menu.
