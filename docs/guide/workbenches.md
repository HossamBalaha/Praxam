# Workbenches — SQL engines, data tools and the remote surfaces

```{admonition} TL;DR
:class: tip
The workbench family in one page: the SQLite workbench and its CRUD views; the DuckDB analytical workbench (SELECT-only); the visual Schema Designer (drag-and-drop ER with SQLite/DuckDB DDL round-trip); the Anonymize Data tool (PII detection and four masking strategies over CSV/SQL); the CI Log Visualizer; the Docker container manager; the SSH remote workbench; and the interactive-rebase planner. Every section says where the feature lives in the menus, what it can and cannot do, and what runs where.
```

## The SQLite workbench & CRUD

Open any `.db` / `.sqlite` / `.sqlite3` / `.db3` file (or **Data ▸ SQL Workbench…**) to get the workbench. It has four views:

### SQL query

| Capability | Behavior |
|------------|----------|
| Query editor | Run with `Ctrl+Enter`, read-only by default |
| **Write mode** toggle (remembered per browser) | OFF keeps the server's `mode=ro` connection so SQLite itself refuses mutations; ON runs INSERT/UPDATE/DELETE/CREATE/ALTER/DROP for real |
| Schema tree | Tables, views, columns, indexes — clicking a table opens it in the **Data** view; the small ▸ next to it loads `SELECT * …` into the editor |
| Schema edit | The visual schema editor (create / rename / drop tables and columns), described below |
| History | Saved queries + recent history (localStorage), results grid with row numbers |

### Data (GUI CRUD)

The grid over one table's rows:

| Capability | Behavior |
|------------|----------|
| Browse | First 200 rows load through the same `/api/sqlite-query` endpoint (rowid-addressed, so edits target exactly one row) |
| Edit cells inline | Changed cells highlight; the pending-changes counter tracks edits, new rows and deletions |
| Add row | Appends a blank row (leave cells empty for NULL — the "Empty = NULL" toggle decides whether an emptied cell writes `NULL` or `''`) |
| Delete / restore rows | Struck through until saved |
| Save changes | Compiles the diff into real SQL (`UPDATE … WHERE rowid`, `INSERT`, `DELETE`) and runs it through the write-mode connection; write mode is requested on click when off. Nothing is hidden — the footnote states exactly what runs |
| DDL | Toggles the table's `CREATE TABLE` (+ indexes) statements from `sqlite_master`, with copy |

:::{note}
`WITHOUT ROWID` tables have no rowid — they browse fine but edits go through the SQL view.
:::

### The `.db` viewer (file open)

Opening a database file in the editor area shows the schema card with five tabs:

| Tab | What it shows |
|-----|----------------|
| Schema Diagram | The same ER diagram |
| Tables | Per-table cards with a **Browse** button that opens the workbench's Data view on that table |
| Relations | The textual foreign-key report |
| ORM Models | See [ORM Model Generation](orm-models.md) |
| Schema SQL | Every `CREATE` statement of the database, exactly as SQLite stores it, with one-click copy |

### Schema edit — visual CRUD over the schema

The fourth workbench view edits the schema itself in a form-driven editor instead of typing DDL:

| Action | Behavior |
|--------|----------|
| New table | Name the table and define its columns (name, type, a `PK` toggle and an optional `table.column` foreign-key reference); the form compiles to a real `CREATE TABLE` statement |
| Rename / drop table | `ALTER TABLE … RENAME TO` and `DROP TABLE` with the same write-mode gate |
| Add / rename / drop column | Per-column controls on the selected table's structure grid (`ALTER TABLE … ADD COLUMN` / `RENAME COLUMN` / `DROP COLUMN`) |
| Foreign keys | A new column may carry a `table.column` reference; SQLite cannot alter an existing column's relation, so anything beyond that stays in the SQL view (the panel says so honestly) |

Every action runs through the same write-mode connection as the SQL editor, with the same confirm-when-off gate — and the same mutation broadcast, so the schema tree, the Data grid and every inline `.db` viewer tab of the same file refresh the moment a save lands. Mutations executed with a `RETURNING` clause also refresh every surface, and the workbench listens for external mutations of its file: all tabs refresh on a save from any surface, not just the one you saved from.

### One header per `.db` file

The `.db` viewer renders inside the file viewer's single shared header row: the Database glyph, the file name and the live "SQLite database — N tables, M views, K relations, ~R rows" summary, with **Refresh schema** and **SQL Workbench** buttons sitting right next to the zoom cluster. No second name/subtitle band — the tabs react to the header refresh, and each table card carries both a **Browse** button (the Data grid) and a **Structure** button (the schema editor on that table).

## The DuckDB analytical workbench — SELECT-only

Parquet, CSV and Feather files get a second workbench (Tools ▸ Workbenches ▸ DuckDB Workbench…, the `.parquet` auto-offer, or — when opened without a file — a picker card listing every analytical file in the project, biggest first). The layout mirrors the SQLite side (header with engine badge, SQL editor with Run, zebra-striped results grid with sticky header, localStorage history of the last 8 queries), and it is **read-only by design — a SELECT-only gate, two independent layers**:

| Layer | What it enforces |
|-------|------------------|
| Statement classifier (TypeScript, `src/lib/sql-readonly.ts`) | Every submitted script is split into top-level statements (semicolon-aware, literal- and comment-safe), and EVERY non-empty statement must lead with one of SELECT / WITH / VALUES / EXPLAIN / PRAGMA — anything else is refused before a helper ever spawns, with the honest message: "The DuckDB workbench only accepts read-only (SELECT) queries — statements must start with SELECT, WITH, VALUES, EXPLAIN or PRAGMA." |
| Engine flag (the Python helper) | The helper reopens its catalog with duckdb's `read_only` flag, so even a future grammar change that slipped past the keyword gate cannot mutate anything |

Also true of the route: `POST /api/duckdb-query` loads the file as a table named after the file stem and runs the SQL over an in-memory copy — window functions, joins, CTEs, everything DuckDB supports. Results cap at 1000 rows with cells truncated at 200 characters, the helper is killed after 60 s, the user SQL is piped to the Python helper on stdin (never on the command line), and a missing `duckdb` package renders the install-hint card with a copyable `pip install duckdb`.

## Engines compared

| Capability | SQLite workbench | DuckDB workbench |
|------------|------------------|------------------|
| File types | `.db` `.sqlite` `.sqlite3` `.db3` | `.parquet` `.csv` `.feather` |
| Endpoint | `/api/sqlite-query` | `/api/duckdb-query` |
| Query runner | Ctrl+Enter, read-only by default | Ctrl+Enter, SELECT-only (two-layer gate) |
| Writes | write-mode toggle lifts `mode=ro` | none — queries run on an in-memory copy under a read-only flag |
| Schema view | schema tree plus ER diagram | schema chips: columns, types, samples, row count |
| Data CRUD grid | yes, rowid-addressed | no |
| Visual schema editor | yes, compiles to real DDL | no — see the Schema Designer below for DDL design |
| ORM models | yes (`src/lib/sql-orm.ts`) | no |
| Row cap | 500 (`MAX_ROWS`) | 1000, cells truncated at 200 chars |
| Query timeout | 15 s | 60 s |
| History | saved queries + recents (localStorage) | last 8 queries (localStorage) |

## The Schema Designer — drag-and-drop ER with a DDL round-trip

**Tools ▸ Workbenches ▸ Schema Designer…** opens a visual ER canvas over the pure model in `src/lib/schema-designer-model.ts`. Design a schema with the mouse, then emit DDL for either dialect — and import DDL back:

| Capability | Behavior |
|------------|----------|
| Canvas | Draggable table cards; column rows carry PK / FK / UNIQUE badges (click PK or UQ to toggle; click the FK chip to clear the edge) |
| Foreign keys | Drag a column ONTO another column to create the FK edge, rendered as a bezier between the two rows |
| Structure edits | Add / rename / delete table and column; per-column type dropdown shows the dialect's own keyword family |
| Dialect toggle | SQLite ⇄ DuckDB — a flip MIGRATES every column to the new family (8 keywords per dialect: INTEGER/TEXT/REAL/BLOB/BOOLEAN/DATE/TIMESTAMP/JSON vs INT/BIGINT/VARCHAR/DOUBLE/DECIMAL/STRUCT/DATE/TIMESTAMP) so a model's types always stay in-family |
| DDL import | A textarea fed through the shared `sql-schema-parser` (the same parser the SQLite ER diagram and the ORM generators use); an import lays tables out on a deterministic grid |
| DDL export | Copy + download, per dialect |

The round-trip guarantee: `importSchemaDdl(exportSchemaDdl(model), model.dialect)` reproduces the model's tables and columns (name / type / pk / unique / nullable / fk) in order. Canvas positions are designer state, never DDL state.

```mermaid
flowchart LR
    subgraph MODEL["The pure model (lib/schema-designer-model.ts)"]
        M["SchemaDesignerModel<br/>dialect + tables<br/>(name, columns, canvas positions)"]
    end
    DDL["DDL text<br/>CREATE TABLE …"]
    UI["The ER canvas<br/>drag cards · drag column onto column = FK edge"]
    UI -- "add / rename / delete<br/>toggle PK · flip dialect" --> M
    M -- "exportSchemaDdl(dialect)" --> DDL
    DDL -- "importSchemaDdl<br/>(shared sql-schema-parser,<br/>deterministic grid layout)" --> M
    M -- "flip dialect:<br/>migrateSchemaDialect" --> M2["same model, other family"]
    DDL -- "round-trip:<br/>import(export(model)) reproduces the model" --> M
```

## Anonymize Data — PII detection and masking

**Tools ▸ Workbenches ▸ Anonymize Data…** Paste or upload a CSV or a SQL dump; the detector proposes which columns look like PII, and you pick a masking strategy per column. Both halves are pure (`src/lib/data-anonymize.ts` — unit-tested, no DOM, no network):

| Piece | Behavior |
|-------|----------|
| PII detection | Column-shape heuristics: header forms (email / phone / card / ip / date / name spellings) verified against the values' shapes — the Luhn test for credit cards reuses the exact algorithm of the secret-shape detector in `ClipboardHistory.ts` |
| Masking | Per column, per strategy — see the strategies table below |
| CSV mode | Preserves structure through the RFC-4180 parse/stringify of `lib/csv-io.ts` |
| SQL mode | Rewrites ONLY single-quoted string literals inside `INSERT … VALUES` tuples — every other byte of the dump is copied verbatim |

**Detected PII classes:**

| PII class | Detection |
|-----------|-----------|
| email | local@domain.tld shape, no spaces |
| phone | 7–20 digits with +, spaces, parens, dots or dashes (≥7 digits) |
| creditCard | 13–19 digits passing the Luhn checksum |
| ipv4 | Dotted quad, each octet 0–255 |
| isoDate | ISO-8601 date, with or without a time part |
| name | Name-spelling header forms verified against value shapes |

**Masking strategies (per column):**

| Strategy | What it does |
|----------|--------------|
| keep | Leaves the column as-is (the default for non-PII columns) |
| redact | Blanks the values |
| hash | Pseudonym through an injectable hash — the default is a tiny sync FNV-1a pseudonym; the component injects a SubtleCrypto SHA-256 lookup |
| shuffle | A seeded permutation within the column (values stay real, assignments break) |
| fake | Format-preserving dummies: emails → `user###@example.com`, cards → a Luhn-valid `4111-1111-1111-####` |

```mermaid
flowchart TD
    A["Paste or upload<br/>CSV text / SQL dump"] --> B{"Mode"}
    B -- "CSV" --> C["RFC-4180 parse"]
    B -- "SQL dump" --> D["INSERT … VALUES tuples"]
    C --> E["detectPiiColumns<br/>header forms × value shapes"]
    D --> F["detectSqlDumpTargets"]
    E --> G["Per-column strategy picker<br/>keep · redact · hash · shuffle · fake"]
    F --> G
    G -- "CSV" --> H["anonymizeCsvText — same structure,<br/>masked columns"]
    G -- "SQL" --> I["anonymizeSqlDump — only single-quoted<br/>literals rewritten, every other byte verbatim"]
    H --> J["Review and download"]
    I --> J
```

## The CI Log Visualizer

**Tools ▸ Code Analysis ▸ CI Log Visualizer…** Paste a GitHub Actions run's plain-text log (or drop the `.txt` export from the run page). Jobs, steps, statuses, durations and failure excerpts render as a vertical pipeline. Everything is parsed locally — no network calls anywhere:

| Piece | Behavior |
|-------|----------|
| Parser (`src/lib/ci-log-parser.ts`) | Anchors on the documented raw-log shape: `##[group]<label>` opens a step, `##[endgroup]` closes it; `##[error]` / `##[warning]` / `##[notice]` are annotations (an error inside a step marks it FAILED, a warning WARNED); `Set up job` / `Complete job` groups delimit a job — a log without them parses as one job |
| Timestamps | Every system line carries a `2024-01-15T10:23:45.1234567Z` prefix; step and job durations come from the group's first/last timestamps |
| Defensive parsing | Missing timestamps (null), unknown markers (kept as plain lines), unterminated groups (closed at EOF) — the visualizer always renders something honest |
| Failure excerpts | The `##[error]` texts in order, plus the first lines following the first error |

## The Docker container manager

**Terminal ▸ Docker Containers…** manages the local daemon's containers through a strict-allowlist CLI bridge (`POST /api/docker`, `src/lib/docker-format.ts`):

| Action | CLI shape | Confirmation |
|--------|-----------|--------------|
| list | `docker ps -a --format json` (read-only) | none |
| logs | `docker logs --tail N <container>` (read-only, N ≤ 500) | none |
| inspect | `docker inspect <container>` (read-only) | none |
| start | `docker start <container>` | always asked |
| stop | `docker stop <container>` | always asked |
| restart | `docker restart <container>` | always asked |

Hard rules: argv-array spawning only (no shell — a crafted name can never become a second command), container refs validated before they reach argv, a 30 s timeout per call, output caps, and an honest 503 when the docker CLI is absent — the panel then says Docker is not available instead of pretending.

## The SSH remote workbench

**Terminal ▸ SSH Remote…** runs commands on a remote host over SSH while the IDE itself stays local. Honest limits, by design:

| Property | Behavior |
|----------|----------|
| Auth | The user's own key or agent — `BatchMode=yes` makes ssh FAIL instead of prompting; no passwords exist anywhere in this feature, and the localStorage config carries paths only |
| Scope | Runs commands on the REMOTE host as the configured user; the upload path is the CURRENT project file resolved through the same slug discipline every file route uses (no arbitrary local reads) |
| Command allowlist | None, BY DESIGN — the user owns the host — but every spawn is argv-array based (no shell on the local side) |
| Timeouts | Connect timeout 5 s (BatchMode + ConnectTimeout); one command runs at most 60 s; the test connection gets 15 s |
| Output | Capped at 1 MB |
| Upload | `scp` the current file to a remote path |

## The interactive-rebase planner

The branch picker's **Plan interactive rebase…** row opens the planner. The dialog lists the commits an interactive rebase onto the chosen branch would rewrite (`git log <onto>..HEAD`, oldest first — the exact todo order), one row per commit with an action dropdown and up/down reorder buttons:

| Action | Git meaning |
|---------|-------------|
| pick | Keep the commit as-is |
| reword | Keep it, but stop to edit its message — the new subject is written into the plan (an `exec git commit --amend` line) |
| edit | Stop at the commit to amend it |
| squash | Fold it into the previous commit, keeping both messages to edit |
| fixup | Fold it into the previous commit, discarding its message |
| drop | Remove the commit — the row is omitted from the todo (deleting the line is how a todo drops a commit) |

Pressing run compiles the plan into a real `GIT_SEQUENCE_EDITOR` todo and executes one `git rebase -i` — the plan runs as one atomic operation, with the honest failure surface if the rebase itself conflicts.

## The query round trip

```mermaid
flowchart TD
    A["open workbench"] --> B["GET schema"]
    B --> C{"engine"}
    C -->|SQLite| D["tables, columns, indexes, row counts"]
    C -->|DuckDB| E["columns, types, samples, row count"]
    D --> F["schema tree and ER diagram"]
    E --> G["schema chips"]
    F --> H["SQL editor, Run"]
    G --> H
    H --> I{"engine"}
    I -->|SQLite| J["POST /api/sqlite-query"]
    I -->|DuckDB| K["POST /api/duckdb-query<br/>SELECT-only classifier first"]
    J --> L["python helper, mode=ro unless write"]
    K --> M["python helper, SQL on stdin,<br/>read-only catalog flag"]
    L --> N["JSON columns and rows"]
    M --> N
    N --> O["results grid"]
    J -->|write| P["mutation broadcast"]
    P --> Q["every tab of the file refreshes"]
```
