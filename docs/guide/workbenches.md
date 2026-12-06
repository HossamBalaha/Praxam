# SQLite Workbench & CRUD

```{admonition} TL;DR
:class: tip
The SQLite workbench and its four views: the read-only-by-default SQL editor with its write-mode toggle, the ER schema diagram with SVG export, the Data view's GUI CRUD (inline cell edits, added and deleted rows compiled into real rowid-addressed SQL on save), and the visual schema editor for create/rename/drop of tables and columns. Opening a .db file in the editor adds the five-tab viewer (schema diagram, tables, relations, ORM models, schema SQL); every save refreshes every tab of the same file, including the ones you did not save from.
```

Open any `.db` / `.sqlite` / `.sqlite3` / `.db3` file (or **Data ▸ SQL workbench**) to get the workbench. It has four views:

## SQL query

- Query editor with Run (`Ctrl+Enter`), read-only by default.
- **Write mode** toggle (remembered per browser): OFF keeps the server's `mode=ro` connection so SQLite itself refuses mutations; ON runs INSERT/UPDATE/DELETE/CREATE/ALTER/DROP for real.
- Schema tree (tables, views, columns, indexes) — clicking a table opens it in the **Data** view; the small ▸ next to it loads `SELECT * …` into the editor.
- **Schema edit** — the visual schema editor (create / rename / drop tables and columns), described below.
- Saved queries + recent history (localStorage), results grid with row numbers.

## Schema diagram

The ER diagram renders every table as a node with typed columns, keys and FK edges — zoom/fit, drag-to-rearrange, table filter, type/row-count toggles, per-line/per-table color control and SVG export.

## Data (GUI CRUD)

The grid over one table's rows:

- **Browse**: first 200 rows load through the same `/api/sqlite-query` endpoint (rowid-addressed, so edits target exactly one row).
- **Edit cells inline** — changed cells highlight; the pending-changes counter tracks edits, new rows and deletions.
- **Add row** appends a blank row (leave cells empty for NULL — the "Empty = NULL" toggle decides whether an emptied cell writes `NULL` or `''`).
- **Delete / restore rows** — struck through until saved.
- **Save changes** compiles the diff into real SQL (`UPDATE … WHERE rowid`, `INSERT`, `DELETE`) and runs it through the write-mode connection; write mode is requested on click when off. Nothing is hidden — the footnote states exactly what runs.
- **DDL** toggles the table's `CREATE TABLE` (+ indexes) statements from `sqlite_master`, with copy.

:::{note}
`WITHOUT ROWID` tables have no rowid — they browse fine but edits go through the SQL view.
:::

## The `.db` viewer (file open)

Opening a database file in the editor area shows the schema card with five tabs:

- **Schema Diagram** — the same ER diagram.
- **Tables** — per-table cards with a **Browse** button that opens the workbench's Data view on that table.
- **Relations** — the textual foreign-key report.
- **ORM Models** — see [ORM Model Generation](orm-models.md).
- **Schema SQL** — every `CREATE` statement of the database, exactly as SQLite stores it, with one-click copy.


## Schema edit — visual CRUD over the schema

The fourth workbench view edits the schema itself in a form-driven editor instead of typing DDL:

- **New table** — name the table and define its columns (name, type, a `PK` toggle and an optional `table.column` foreign-key reference); the form compiles to a real `CREATE TABLE` statement.
- **Rename / drop table** — `ALTER TABLE … RENAME TO` and `DROP TABLE` with the same write-mode gate.
- **Add / rename / drop column** — per-column controls on the selected table's structure grid (`ALTER TABLE … ADD COLUMN` / `RENAME COLUMN` / `DROP COLUMN`).
- **Foreign keys** — a new column may carry a `table.column` reference; SQLite cannot alter an existing column's relation, so anything beyond that stays in the SQL view (the panel says so honestly).

Every action runs through the same write-mode connection as the SQL editor, with the same confirm-when-off gate — and the same mutation broadcast, so the schema tree, the Data grid and every inline `.db` viewer tab of the same file refresh the moment a save lands ("once I CRUD and save, other tabs are affected"). Mutations executed with a `RETURNING` clause also refresh every surface, and the workbench listens for external mutations of its file: all tabs — schema diagram, tables, data grid, schema editor, SQL — refresh on a save from any surface, not just the one you saved from.

## One header per `.db` file

The `.db` viewer renders inside the file viewer's single shared header row: the Database glyph, the file name and the live "SQLite database — N tables, M views, K relations, ~R rows" summary, with **Refresh schema** and **SQL Workbench** buttons sitting right next to the zoom cluster. No second name/subtitle band — the tabs (Schema Diagram / Tables / Relations / ORM Models / Schema SQL) react to the header refresh, and each table card carries both a **Browse** button (the Data grid) and a **Structure** button (the schema editor on that table).
