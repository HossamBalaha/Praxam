/**
 * pure planning helpers for the CSV → SQLite importer (the SQL
 * workbench's "Import CSV…" button). The RFC 4180 parsing itself lives
 * in csv-io.ts (parseCsv); this module layers the SQL-workbench
 * specifics on top of the parsed table:
 *
 * ▸ deriveTableName — a filename becomes a legal, readable table name;
 * ▸ inferColumnType — INTEGER / REAL / TEXT from a SAMPLE of rows
 *   (the first 50 by default, the size the import dialog documents);
 * ▸ planCsvImport — sanitized, unique column names + inferred types;
 * ▸ buildCreateTableSql / chunkedInsertSql — the exact SQL statements
 *   the workbench sends through /api/sqlite-query, one statement per
 *   request (the route executes exactly one statement per POST, so a
 *   500-row chunk is ONE multi-row INSERT — atomic by itself).
 *
 * All pure string/array math — no DOM, no fetch — so the unit tests in
 * src/lib/__tests__/csv-import.test.ts cover every branch.
 */

import {parseCsv} from "@/lib/csv-io";

/** The column types the importer infers (SQLite affinity spellings). */
export type CsvColumnType = "INTEGER" | "REAL" | "TEXT";

/** One planned column — the sanitized name + the inferred affinity. */
export interface CsvColumnPlan {
    name: string;
    type: CsvColumnType;
}

/** The whole import plan: typed columns + the (string) data rows. */
export interface CsvImportPlan {
    columns: CsvColumnPlan[];
    rows: string[][];
}

/** How many rows inferColumnType samples per column (documented in the
 *  import dialog: "types inferred from the first 50 rows"). */
export const CSV_TYPE_SAMPLE_ROWS = 50;

/** Rows per multi-row INSERT — the importer's chunk size. Also safely
 *  at SQLite's default compound-select ceiling (500 rows of VALUES),
 *  so one chunk can never exceed the engine's own limit. */
export const CSV_INSERT_CHUNK = 500;

/** One [A-Za-z0-9_] identifier character run inside a name; everything
 *  else collapses to a single underscore. */
function sanitizeIdentifier(raw: string): string {
    const cleaned = raw.replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
    return cleaned.slice(0, 60);
}

/** A filename → a legal, readable table name: strip the extension,
 *  non-identifier runs become single underscores, a leading digit gets
 *  a t_ prefix (SQLite accepts it, but a prefix keeps the name easy
 *  to type and quote-free in other tools), empty → imported_data. */
export function deriveTableName(fileName: string): string {
    const stem = fileName.replace(/\.[^.]+$/, "");
    let name = sanitizeIdentifier(stem);
    if (!name) return "imported_data";
    if (/^[0-9]/.test(name)) name = `t_${name}`;
    return name.toLowerCase();
}

/** Integer literal: optional sign + digits only (no hex, no separators). */
const INT_RE = /^[+-]?\d+$/;
/** Floating literal: the classic decimal + exponent shapes. */
const FLOAT_RE = /^[+-]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?$/;

/** Infer one column's SQLite affinity from a sample of its raw cell
 *  strings: every NON-EMPTY sampled cell must fit the type (empty
 *  cells become NULL and never force TEXT). INTEGER beats REAL beats
 *  TEXT — the narrowest type every sample agrees on. A column with no
 *  non-empty sample stays TEXT (the safe default for later rows). */
export function inferColumnType(sample: string[]): CsvColumnType {
    const values = sample.filter((v) => v !== "");
    if (values.length === 0) return "TEXT";
    if (values.every((v) => INT_RE.test(v))) return "INTEGER";
    // INT_RE already matched nothing here, so REAL means: every value
    // parses as a float while at least one has a decimal/exponent part.
    if (values.every((v) => FLOAT_RE.test(v))) return "REAL";
    return "TEXT";
}

/** Header row + data rows → the import plan: sanitized column names
 *  (uniquified — two "id" columns become id and id_1; an empty header
 *  becomes col_2 by position) and inferred types sampled from the
 *  first CSV_TYPE_SAMPLE_ROWS rows. */
export function planCsvImport(headers: string[], rows: string[][]): CsvImportPlan {
    const sample = rows.slice(0, CSV_TYPE_SAMPLE_ROWS);
    const used = new Set<string>();
    const columns: CsvColumnPlan[] = headers.map((h, i) => {
        let name = sanitizeIdentifier(h);
        if (!name) name = `col_${i + 1}`;
        if (used.has(name)) {
            let n = 1;
            while (used.has(`${name}_${n}`)) n++;
            name = `${name}_${n}`;
        }
        used.add(name);
        return {
            name,
            type: inferColumnType(sample.map((r) => r[i] ?? "")),
        };
    });
    return {columns, rows};
}

/** One CSV document text → a full plan (parse + column planning). */
export function planCsvText(text: string, sep = ","): CsvImportPlan {
    const {headers, rows} = parseCsv(text, sep);
    return planCsvImport(headers, rows);
}

/** Quote an identifier the only safe way — double quotes with inner
 *  double quotes doubled (SQL standard, what SQLite itself expects). */
export function quoteSqlIdentifier(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
}

/** The CREATE TABLE statement for the plan (columns in file order). */
export function buildCreateTableSql(tableName: string, columns: CsvColumnPlan[]): string {
    const cols = columns.map((c) => `${quoteSqlIdentifier(c.name)} ${c.type}`).join(", ");
    return `CREATE TABLE ${quoteSqlIdentifier(tableName)} (${cols});`;
}

/** One CSV cell as an SQL literal: TEXT cells are quoted with ''
 *  doubled; INTEGER/REAL cells pass their numeric text through, while
 *  an EMPTY cell (or one that no longer matches the inferred type —
 *  later rows can disagree with the sample) becomes NULL. */
export function sqlLiteral(value: string, type: CsvColumnType): string {
    if (type === "TEXT") return `'${value.replace(/'/g, "''")}'`;
    const v = value.trim();
    if (v === "") return "NULL";
    if (type === "INTEGER" && INT_RE.test(v)) return v;
    if (type === "REAL" && FLOAT_RE.test(v)) return v;
    return "NULL";
}

/** The data rows → one multi-row INSERT statement per CSV_INSERT_CHUNK
 *  rows (`INSERT INTO "t" VALUES (…),(…)…;`). Each statement is a
 *  single INSERT, so the route's one-statement-per-POST contract holds
 *  and every chunk commits atomically by itself. */
export function chunkedInsertSql(
    tableName: string,
    columns: CsvColumnPlan[],
    rows: string[][],
    chunkSize: number = CSV_INSERT_CHUNK
): string[] {
    const table = quoteSqlIdentifier(tableName);
    const width = columns.length;
    // A zero-column plan (a headers-only document with no header row)
    // has no legal INSERT shape — nothing to import.
    if (width === 0) return [];
    const statements: string[] = [];
    for (let start = 0; start < rows.length; start += chunkSize) {
        const tuples = rows.slice(start, start + chunkSize).map((row) => {
            const cells = columns.map((c, i) => sqlLiteral(row[i] ?? "", c.type));
            return `(${cells.join(",")})`;
        });
        if (tuples.length > 0) {
            statements.push(`INSERT INTO ${table} VALUES ${tuples.join(",")};`);
        }
    }
    return statements;
}
