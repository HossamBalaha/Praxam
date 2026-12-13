# Data Files & JSON

```{admonition} TL;DR
:class: tip
What Praxam does with data files: CSV/TSV/spreadsheets open in a grid editor with column statistics, chart preview and the chainable transform pipeline (filter/sort/select/rename/group-by/pivot/join with a live preview); JSON/JSONL/NDJSON open in the tree inspector with JSONPath queries, leaf editing and format/minify; Parquet and Feather surface through the DuckDB workbench. The page also covers the archives browser, the hex editor and the media studios (image, audio, video, PDF) — use it to find the right viewer for any file kind.
```

## Data file browser

Every data file in a folder is one click away (**Data ▸ Data files**): CSV/TSV/XLSX, JSON/JSONL/NDJSON, YAML/TOML/INI,
Parquet/Feather, SQLite `.db`, and more — each opening in its purpose-built viewer.

Every listed entry carries a base64url `slug` of its path relative to the folder (src/lib/data-file-types.ts); the
`file=` query parameter addresses nested files, while the legacy `name=` form only reaches files sitting directly in the
folder root.

| Format                                     | How it opens                                      | Editing                                       | Export paths                                        |
|--------------------------------------------|---------------------------------------------------|-----------------------------------------------|-----------------------------------------------------|
| `.csv` `.tsv`                              | text read; RFC 4180 parse in the browser          | grid editor; saves as text                    | pipeline download or save as new file; raw download |
| `.xlsx` `.xls`                             | `/api/data-sheet` (pandas + openpyxl, sheet tabs) | grid editor; save via `/api/data-sheet-write` | in-place write-back                                 |
| `.parquet` `.feather`                      | `/api/data-sheet` (pyarrow) or DuckDB SQL         | grid editor save; SQL over the file           | DuckDB query results                                |
| `.json`                                    | JSON inspector, whole-document parse              | leaf edits; Format / Minify                   | formatted rewrite                                   |
| `.jsonl` `.ndjson`                         | record-stream parse, per line or multi-line       | same inspector, record-count badge            | layout preserved                                    |
| `.db` `.sqlite` `.sqlite3` `.db3`          | SQLite workbench via `/api/sqlite-query`          | GUI CRUD behind the write toggle              | schema SQL copy                                     |
| `.yaml` `.yml` `.toml` `.ini` `.txt` `.md` | text view                                         | plain text editing                            | raw download                                        |

## CSV / TSV / spreadsheets

- **Grid editor**: sticky headers, sorting, filtering, formula bar (arithmetic over columns), cell editing, add/delete
  rows and columns.
- **Column statistics**: per-column min/max/mean/median/distinct/missing with distributions.
- **Chart preview**: quick charts over the loaded table.
- **Transform pipeline** (Data ▸ Transform pipeline…): chain filter / sort / select / rename / group-by / pivot / join
  steps with a live preview, then download the result or save it into the project as a new file. The dialog
  **auto-heights** to its content — no dead space below a short table.

A CSV edit stays in the browser until the final write; binary spreadsheets take the pandas route on save:

```mermaid
flowchart TD
    A["Open a CSV or TSV"] --> B["Server serves the text"]
    B --> C["parseCsv state machine"]
    C --> D["Grid edit: cells, rows, columns"]
    D --> E["Transform pipeline"]
    E --> F["Live preview, download or save as new file"]
    D --> G["Save"]
    G -->|"csv / tsv"| H["stringifyCsv, text file write"]
    G -->|"xlsx / parquet / feather"| I["History snapshot + /api/data-sheet-write"]
```

## JSON & NDJSON

The JSON inspector renders a collapsible tree of the parsed document:

- **Tree / Text** modes; live validation with a jump-to-error-line button.
- **Collapse all / Expand all** — one click folds or unfolds every object and array in the document (no more toggling
  node by node).
- **JSONPath queries** (`$.items[?(@.price > 10)]` — wildcards and filters included) highlight matches in the tree and
  list the first results.
- **Leaf editing** — double-click a string/number/boolean to edit in place; committed edits rewrite the whole document;
  the toolbar's Undo edit pops the last change.
- **Format / Minify** one-click rewrites (record streams keep their layout — NDJSON files are never corrupted).
- `.ndjson` opens in the same inspector with a record-count badge.

## SQLite

See [SQLite Workbench & CRUD](workbenches.md).

## Parquet, Feather, DuckDB

The DuckDB workbench runs SQL over Parquet/CSV sources; spreadsheets (`.xlsx`) open in the grid editor; Parquet/Feather
surface schema + preview through the data-sheet API.

## Size caps

Fixed constants in the route code — none are environment-configurable:

| Surface                               | Cap                             | Source                                       |
|---------------------------------------|---------------------------------|----------------------------------------------|
| Text preview (`/api/data-file`)       | 200,000 chars                   | `data-file/route.ts` slice                   |
| Sheet preview (`/api/data-sheet`)     | 1000 rows, 200 cols, 30 s       | `MAX_ROWS`, `MAX_COLS`, `TIMEOUT_MS`         |
| Sheet write (`/api/data-sheet-write`) | 100,000 rows, 500 cols, 60 s    | `MAX_ROWS`, `MAX_COLS`, `TIMEOUT_MS`         |
| SQLite query (`/api/sqlite-query`)    | 500 result rows, 15 s           | `MAX_ROWS`, `TIMEOUT_MS`                     |
| DuckDB query (`/api/duckdb-query`)    | 1000 rows, 200-char cells, 60 s | `fetchmany(1001)`, `stringify`, `TIMEOUT_MS` |
| Column profiler                       | 5000 rows scanned               | `parseCsvRows` default limit                 |
| Viewer text window                    | 1,000,000 chars                 | file-viewer truncation                       |

## Archives, hex, media

- **Archives**: `.zip`, `.tar`, `.tar.gz`, `.tgz`, `.gz`, `.rar` browse and extract in place.
- **Hex editor**: offset navigation, search, guarded in-place editing.
- **Media studios**: image (crop/convert/EXIF), audio (trim/convert), video (trim/convert), PDF (merge/split/info) — see
  the Tools menu.
