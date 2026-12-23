/**
 * schema-designer-model.ts — the PURE model behind the Schema Designer
 * workbench (Tools ▸ Workbenches ▸ Schema Designer…): tables with
 * typed columns (pk / fk / unique / nullable), free canvas positions,
 * a SQLite ⇄ DuckDB dialect toggle, DDL EXPORT and DDL IMPORT.
 *
 * DDL IMPORT reuses lib/sql-schema-parser.ts verbatim (parseSqlSchema
 * — the same parser the SQLite workbench's ER diagram and the ORM
 * generators feed from); this module only maps its SqlTableInfo rows
 * onto the designer's shape and normalizes the type keywords to the
 * dialect's canonical family.
 *
 * TYPES — each dialect owns an 8-keyword family; the model stores the
 * CANONICAL (lowercase) name and export maps it to the dialect's
 * keyword:
 *   · SQLite:  INTEGER / TEXT / REAL / BLOB / BOOLEAN / DATE / TIMESTAMP / JSON
 *   · DuckDB:  INT / BIGINT / VARCHAR / DOUBLE / DECIMAL / STRUCT / DATE / TIMESTAMP
 * A dialect flip MIGRATES every column to the new family
 * (migrateSchemaDialect) so a model's types always stay in-family —
 * which is what makes the round-trip guarantee below hold.
 *
 * ROUND-TRIP — importSchemaDdl(exportSchemaDdl(model), model.dialect)
 * reproduces the model's tables, columns (name / type / pk / unique /
 * nullable / fk) in order. Canvas positions are designer state, not
 * DDL state: an import lays tables out on a deterministic grid
 * (importSchemaDdl accepts an optional position map to keep them).
 *
 * Unit-tested in __tests__/schema-designer-model.test.ts.
 */
import {parseSqlSchema, type SqlSchema} from "@/lib/sql-schema-parser";

/** The two dialects the designer emits and parses. */
export type SchemaDialect = "sqlite" | "duckdb";

/** The canonical column type names (each dialect's family, lowercased). */
export type SchemaColumnType =
    | "integer"
    | "text"
    | "real"
    | "blob"
    | "boolean"
    | "json"
    | "int"
    | "bigint"
    | "varchar"
    | "double"
    | "decimal"
    | "struct"
    | "date"
    | "timestamp";

/** One column of a designer table. */
export interface SchemaDesignerColumn {
    name: string;
    type: SchemaColumnType;
    /** Primary-key membership (composite keys are allowed). */
    pk: boolean;
    /** The foreign-key target this column references, if any. */
    fk?: {table: string; column: string};
    /** A column-level UNIQUE constraint. */
    unique: boolean;
    /** False when the column carries NOT NULL. */
    nullable: boolean;
}

/** One table card on the canvas. */
export interface SchemaDesignerTable {
    name: string;
    columns: SchemaDesignerColumn[];
    /** The card's canvas position in px (designer state, never exported). */
    position: {x: number; y: number};
}

/** The whole designer document. */
export interface SchemaDesignerModel {
    dialect: SchemaDialect;
    tables: SchemaDesignerTable[];
}

/** One FK edge (derived from the columns' fk targets — the single source of truth). */
export interface SchemaRelation {
    fromTable: string;
    fromColumn: string;
    toTable: string;
    toColumn: string;
}

/** Each dialect's keyword family, in dropdown order (canonical → DDL keyword). */
const DIALECT_KEYWORDS: Record<SchemaDialect, Array<{canonical: SchemaColumnType; keyword: string}>> = {
    sqlite: [
        {canonical: "integer", keyword: "INTEGER"},
        {canonical: "text", keyword: "TEXT"},
        {canonical: "real", keyword: "REAL"},
        {canonical: "blob", keyword: "BLOB"},
        {canonical: "boolean", keyword: "BOOLEAN"},
        {canonical: "date", keyword: "DATE"},
        {canonical: "timestamp", keyword: "TIMESTAMP"},
        {canonical: "json", keyword: "JSON"},
    ],
    duckdb: [
        {canonical: "int", keyword: "INT"},
        {canonical: "bigint", keyword: "BIGINT"},
        {canonical: "varchar", keyword: "VARCHAR"},
        {canonical: "double", keyword: "DOUBLE"},
        {canonical: "decimal", keyword: "DECIMAL"},
        {canonical: "struct", keyword: "STRUCT"},
        {canonical: "date", keyword: "DATE"},
        {canonical: "timestamp", keyword: "TIMESTAMP"},
    ],
};

/** The cross-family keyword a foreign canonical maps to on export (the
 * nearest semantic equivalent — only hit by hand-built models, since a
 * dialect flip migrates every column into the new family first). */
const CROSS_DIALECT_EXPORT: Record<SchemaDialect, Partial<Record<SchemaColumnType, SchemaColumnType>>> = {
    sqlite: {
        int: "integer",
        bigint: "integer",
        varchar: "text",
        double: "real",
        decimal: "real",
        struct: "text",
    },
    duckdb: {
        integer: "int",
        text: "varchar",
        real: "double",
        blob: "varchar",
        boolean: "int",
        json: "varchar",
    },
};

/** The canonical name a parsed DDL type keyword normalizes to (the
 * dialect's own family first, then the other dialect's keywords so a
 * foreign dump still imports honestly; unknown keywords fall back to
 * the family's text slot). */
const KEYWORD_TO_CANONICAL: Record<SchemaDialect, Record<string, SchemaColumnType>> = {
    sqlite: {
        INTEGER: "integer",
        TEXT: "text",
        REAL: "real",
        BLOB: "blob",
        BOOLEAN: "boolean",
        DATE: "date",
        TIMESTAMP: "timestamp",
        JSON: "json",
        INT: "integer",
        BIGINT: "integer",
        VARCHAR: "text",
        DOUBLE: "real",
        DECIMAL: "real",
        STRUCT: "text",
    },
    duckdb: {
        INT: "int",
        BIGINT: "bigint",
        VARCHAR: "varchar",
        DOUBLE: "double",
        DECIMAL: "decimal",
        STRUCT: "struct",
        DATE: "date",
        TIMESTAMP: "timestamp",
        INTEGER: "int",
        TEXT: "varchar",
        REAL: "double",
        BLOB: "varchar",
        BOOLEAN: "int",
        JSON: "varchar",
    },
};

/** The dialect's dropdown family (canonical names, in order). */
export function schemaColumnTypes(dialect: SchemaDialect): SchemaColumnType[] {
    return DIALECT_KEYWORDS[dialect].map((entry) => entry.canonical);
}

/** The DDL keyword a canonical type exports as in the dialect. */
export function schemaTypeKeyword(dialect: SchemaDialect, type: SchemaColumnType): string {
    const inFamily = DIALECT_KEYWORDS[dialect].find((entry) => entry.canonical === type);
    if (inFamily) return inFamily.keyword;
    // A foreign canonical (hand-built model) — the nearest equivalent.
    const migrated = CROSS_DIALECT_EXPORT[dialect][type] ?? (dialect === "sqlite" ? "text" : "varchar");
    return DIALECT_KEYWORDS[dialect].find((entry) => entry.canonical === migrated)?.keyword ?? (dialect === "sqlite" ? "TEXT" : "VARCHAR");
}

/** The canonical name a parsed keyword belongs to (family first, then
 * the foreign family, then the honest text fallback). */
export function canonicalSchemaType(dialect: SchemaDialect, keyword: string): SchemaColumnType {
    const bare = keyword.replace(/\(.*\)$/s, "").trim().toUpperCase();
    return KEYWORD_TO_CANONICAL[dialect][bare] ?? (dialect === "sqlite" ? "text" : "varchar");
}

/** Migrate a model's columns into the NEXT dialect's family (the
 * dialect toggle's pure half — the UI calls this on flip). */
export function migrateSchemaDialect(model: SchemaDesignerModel, next: SchemaDialect): SchemaDesignerModel {
    return {
        dialect: next,
        tables: model.tables.map((table) => ({
            ...table,
            columns: table.columns.map((column) => ({...column, type: canonicalSchemaType(next, schemaTypeKeyword(model.dialect, column.type))})),
        })),
    };
}

/** The FK edges of the model (derived — column.fk is the source of truth). */
export function schemaRelations(model: SchemaDesignerModel): SchemaRelation[] {
    const relations: SchemaRelation[] = [];
    for (const table of model.tables) {
        for (const column of table.columns) {
            if (column.fk) relations.push({fromTable: table.name, fromColumn: column.name, toTable: column.fk.table, toColumn: column.fk.column});
        }
    }
    return relations;
}

/** Quote an identifier for DDL emission (always quoted — a reserved
 * word or a space never breaks the statement). */
function quoteIdent(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
}

/** The designer's DDL column type for a table ("" when it has none —
 * callers emit a pk-less body). */
function pkColumnsOf(table: SchemaDesignerTable): SchemaDesignerColumn[] {
    return table.columns.filter((column) => column.pk);
}

/** EXPORT — emit the model as CREATE TABLE statements for its dialect. */
export function exportSchemaDdl(model: SchemaDesignerModel): string {
    const blocks: string[] = [];
    for (const table of model.tables) {
        blocks.push(createTableDdl(table, model.dialect));
    }
    return blocks.join("\n\n") + (blocks.length > 0 ? "\n" : "");
}

/** One table's CREATE TABLE statement, in the export's exact shape — the
 *  shared emitter the export and the migration builder (a table ADDED
 *  between the baseline and the live model) both use. */
function createTableDdl(table: SchemaDesignerTable, dialect: SchemaDialect): string {
    const parts: string[] = [];
    const pks = pkColumnsOf(table);
    for (const column of table.columns) {
        // The column line: "name" TYPE [NOT NULL] [PRIMARY KEY] [UNIQUE] [REFERENCES …].
        let line = `    ${quoteIdent(column.name)} ${schemaTypeKeyword(dialect, column.type)}`;
        if (!column.nullable) line += " NOT NULL";
        // Inline PRIMARY KEY only for single-column keys — composite
        // keys ride the table-level clause below.
        if (column.pk && pks.length === 1) line += " PRIMARY KEY";
        if (column.unique) line += " UNIQUE";
        if (column.fk) line += ` REFERENCES ${quoteIdent(column.fk.table)} (${quoteIdent(column.fk.column)})`;
        parts.push(line);
    }
    // Composite primary keys become the table-level clause (what a
    // real engine expects, and what the parser reads back).
    if (pks.length > 1) parts.push(`    PRIMARY KEY (${pks.map((column) => quoteIdent(column.name)).join(", ")})`);
    return `CREATE TABLE ${quoteIdent(table.name)} (\n${parts.join(",\n")}\n);`;
}

/* ── DIFF-BASED MIGRATIONS (baseline → live model) ────────────────── */

/** One detected difference between the baseline and the live model —
 *  the Migration panel's table rows (BuildMigrationStatements renders
 *  these into statements). */
export interface SchemaMigrationChange {
    kind: "table-added" | "table-dropped" | "column-added" | "column-dropped" | "column-type" | "column-rename";
    /** The table the change belongs to. */
    table: string;
    /** The human description the panel lists. */
    detail: string;
    /** The old name / type (renames, type changes, drops). */
    from?: string;
    /** The new name / type (renames, type changes, adds). */
    to?: string;
}

/** The classic edit distance (used for best-effort rename detection). */
function editDistance(a: string, b: string): number {
    const dp = Array.from({length: a.length + 1}, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
    for (let j = 0; j <= b.length; j++) dp[0]![j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            dp[i]![j] = Math.min(
                dp[i - 1]![j]! + 1,
                dp[i]![j - 1]! + 1,
                dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
        }
    }
    return dp[a.length]![b.length]!;
}

/** True when two column names are close enough to call a rename
 *  best-effort (edit distance ≤ 2, or ≥ 3 shared leading characters). */
function looksLikeRename(a: string, b: string): boolean {
    if (a === b) return false;
    const la = a.toLowerCase();
    const lb = b.toLowerCase();
    if (editDistance(la, lb) <= 2) return true;
    const shared = Math.min(la.length, lb.length, 3);
    return shared === 3 && la.slice(0, 3) === lb.slice(0, 3) && Math.abs(la.length - lb.length) <= 4;
}

/** The structural diff between the baseline (the imported DDL) and the
 *  live model: tables added / dropped, columns added / dropped /
 *  retyped, and best-effort renames (same position + close name —
 *  flagged, never silently applied). Pure. */
export function DiffSchemaModels(before: SchemaDesignerModel, after: SchemaDesignerModel): SchemaMigrationChange[] {
    const changes: SchemaMigrationChange[] = [];
    const beforeTables = new Map(before.tables.map((t) => [t.name, t]));
    const afterNames = new Set(after.tables.map((t) => t.name));
    // tables ADDED — CREATE TABLE (export shape) renders them.
    for (const table of after.tables) {
        if (!beforeTables.has(table.name)) {
            changes.push({kind: "table-added", table: table.name, detail: `table added — ${table.columns.length} column${table.columns.length === 1 ? "" : "s"}`});
        }
    }
    // the columns of every table the baseline ALSO has.
    for (const afterTable of after.tables) {
        const beforeTable = beforeTables.get(afterTable.name);
        if (!beforeTable) continue;
        const beforeColumns = new Map(beforeTable.columns.map((c) => [c.name, c]));
        const afterColumns = new Map(afterTable.columns.map((c) => [c.name, c]));
        const dropped: Array<{column: SchemaDesignerColumn; position: number}> = [];
        const added: Array<{column: SchemaDesignerColumn; position: number}> = [];
        beforeTable.columns.forEach((column, position) => {
            if (!afterColumns.has(column.name)) dropped.push({column, position});
        });
        afterTable.columns.forEach((column, position) => {
            if (!beforeColumns.has(column.name)) added.push({column, position});
        });
        // RENAMES — best effort: a dropped column and an added column at
        // the SAME position with a close name collapse into one rename.
        const consumedDropped = new Set<number>();
        const consumedAdded = new Set<number>();
        for (const drop of dropped) {
            const match = added.find((add) => add.position === drop.position && !consumedAdded.has(add.position) && looksLikeRename(drop.column.name, add.column.name));
            if (!match) continue;
            consumedDropped.add(drop.position);
            consumedAdded.add(match.position);
            changes.push({kind: "column-rename", table: afterTable.name, from: drop.column.name, to: match.column.name, detail: `possible rename "${drop.column.name}" → "${match.column.name}" (same position, close name)`});
        }
        for (const drop of dropped) {
            if (!consumedDropped.has(drop.position)) {
                changes.push({kind: "column-dropped", table: afterTable.name, from: drop.column.name, detail: `column "${drop.column.name}" dropped`});
            }
        }
        for (const add of added) {
            if (!consumedAdded.has(add.position)) {
                changes.push({kind: "column-added", table: afterTable.name, to: add.column.name, detail: `column "${add.column.name}" added`});
            }
        }
        // TYPE CHANGES on the columns that survived under the same name.
        for (const column of afterTable.columns) {
            const old = beforeColumns.get(column.name);
            if (!old) continue;
            const typeChanged = old.type !== column.type;
            const nullChanged = old.nullable !== column.nullable;
            if (!typeChanged && !nullChanged) continue;
            const notes: string[] = [];
            if (typeChanged) notes.push(`${old.type} → ${column.type}`);
            if (nullChanged) notes.push(column.nullable ? "NOT NULL → nullable" : "nullable → NOT NULL");
            changes.push({kind: "column-type", table: afterTable.name, from: old.type, to: column.type, detail: `column "${column.name}": ${notes.join(", ")}`});
        }
    }
    // tables DROPPED — last, so their rows die after every other edit.
    for (const table of before.tables) {
        if (!afterNames.has(table.name)) {
            changes.push({kind: "table-dropped", table: table.name, detail: `table dropped — ${table.columns.length} column${table.columns.length === 1 ? "" : "s"} go with it`});
        }
    }
    return changes;
}

/** Render the diff between the baseline and the live model as ALTER
 *  statements (and the honest comment lines where an ALTER cannot
 *  exist): tables added → the export's exact CREATE TABLE shape;
 *  tables dropped → DROP TABLE; columns added → ADD COLUMN; columns
 *  dropped → DROP COLUMN (with the SQLite version note); type changes
 *  → an ALTER COLUMN comment + a note line (engines differ too much
 *  for one honest statement); renames → a best-effort comment with the
 *  RENAME suggestion. Pure — nothing here executes anything. */
export function BuildMigrationStatements(before: SchemaDesignerModel, after: SchemaDesignerModel, dialect: SchemaDialect): string[] {
    const statements: string[] = [];
    const beforeTables = new Map(before.tables.map((t) => [t.name, t]));
    const afterNames = new Set(after.tables.map((t) => t.name));
    // tables ADDED — the export's own CREATE TABLE emitter.
    for (const table of after.tables) {
        if (!beforeTables.has(table.name)) {
            statements.push(createTableDdl(table, dialect));
        }
    }
    // per-table column changes, in the live model's order.
    for (const afterTable of after.tables) {
        const beforeTable = beforeTables.get(afterTable.name);
        if (!beforeTable) continue;
        const beforeColumns = new Map(beforeTable.columns.map((c) => [c.name, c]));
        const afterColumns = new Map(afterTable.columns.map((c) => [c.name, c]));
        const dropped: Array<{column: SchemaDesignerColumn; position: number}> = [];
        const added: Array<{column: SchemaDesignerColumn; position: number}> = [];
        beforeTable.columns.forEach((column, position) => {
            if (!afterColumns.has(column.name)) dropped.push({column, position});
        });
        afterTable.columns.forEach((column, position) => {
            if (!beforeColumns.has(column.name)) added.push({column, position});
        });
        // renames first — a consumed pair emits its comment once.
        const consumedDropped = new Set<number>();
        const consumedAdded = new Set<number>();
        for (const drop of dropped) {
            const match = added.find((add) => add.position === drop.position && !consumedAdded.has(add.position) && looksLikeRename(drop.column.name, add.column.name));
            if (!match) continue;
            consumedDropped.add(drop.position);
            consumedAdded.add(match.position);
            statements.push(
                `-- best-effort rename (same position, close name) — review, then apply with:`,
                `-- ALTER TABLE ${quoteIdent(afterTable.name)} RENAME COLUMN ${quoteIdent(drop.column.name)} TO ${quoteIdent(match.column.name)};`
            );
        }
        for (const add of added) {
            if (consumedAdded.has(add.position)) continue;
            const column = add.column;
            const keyword = schemaTypeKeyword(dialect, column.type);
            // DuckDB accepts constraints inline on ADD COLUMN; SQLite
            // rejects NOT NULL without a DEFAULT — the honest split.
            let line = `ALTER TABLE ${quoteIdent(afterTable.name)} ADD COLUMN ${quoteIdent(column.name)} ${keyword}`;
            const skipped: string[] = [];
            if (column.pk) skipped.push("PRIMARY KEY");
            if (column.unique) skipped.push("UNIQUE");
            if (column.fk) skipped.push(`REFERENCES ${column.fk.table} (${column.fk.column})`);
            if (dialect === "duckdb") {
                if (!column.nullable) line += " NOT NULL";
                line += skipped.length > 0 ? ` -- apply separately: ${skipped.join(", ")}` : ";";
            } else {
                if (!column.nullable) skipped.unshift("NOT NULL (needs a DEFAULT on SQLite)");
                line += skipped.length > 0 ? `; -- apply separately on SQLite: ${skipped.join(", ")}` : ";";
            }
            statements.push(line);
        }
        for (const drop of dropped) {
            if (consumedDropped.has(drop.position)) continue;
            if (dialect === "sqlite") {
                statements.push(
                    `-- SQLite 3.35+ supports DROP COLUMN; older versions need the classic table rebuild:`,
                    `ALTER TABLE ${quoteIdent(afterTable.name)} DROP COLUMN ${quoteIdent(drop.column.name)};`
                );
            } else {
                statements.push(`ALTER TABLE ${quoteIdent(afterTable.name)} DROP COLUMN ${quoteIdent(drop.column.name)};`);
            }
        }
        // type changes — engines differ too much for one statement, so
        // the comment carries the exact ALTER for each side.
        for (const column of afterTable.columns) {
            const old = beforeColumns.get(column.name);
            if (!old) continue;
            const typeChanged = old.type !== column.type;
            const nullChanged = old.nullable !== column.nullable;
            if (!typeChanged && !nullChanged) continue;
            const what: string[] = [];
            if (typeChanged) what.push(`${schemaTypeKeyword(dialect, old.type)} → ${schemaTypeKeyword(dialect, column.type)}`);
            if (nullChanged) what.push(column.nullable ? "NOT NULL → nullable" : "nullable → NOT NULL");
            const typeHint = typeChanged ? `SET DATA TYPE ${schemaTypeKeyword("duckdb", column.type)}` : "";
            const nullHint = nullChanged ? (!column.nullable ? "SET NOT NULL" : "DROP NOT NULL") : "";
            const duckHint = `DuckDB: ALTER TABLE ${quoteIdent(afterTable.name)} ALTER ${quoteIdent(column.name)} ${[typeHint, nullHint].filter(Boolean).join("; ")};`;
            statements.push(
                `-- column change "${afterTable.name}"."${column.name}": ${what.join(", ")} — ALTER COLUMN differs per engine:`,
                `--   ${duckHint}`,
                `--   SQLite has no ALTER COLUMN — rebuild the table (create new, copy, drop old, rename).`
            );
        }
    }
    // tables DROPPED — last, after every other edit.
    for (const table of before.tables) {
        if (!afterNames.has(table.name)) {
            statements.push(`DROP TABLE ${quoteIdent(table.name)};`);
        }
    }
    return statements;
}

/** The deterministic grid an import lays tables out on. */
const IMPORT_GRID_X_GAP = 280;
const IMPORT_GRID_Y_GAP = 260;
const IMPORT_GRID_PER_ROW = 3;

/** IMPORT — parse DDL through the shared sql-schema-parser and map it
 * onto the designer's model (types normalized to the dialect's
 * canonical family). `keepPositions` lets a re-import of the model's
 * own export preserve the canvas layout. */
export function importSchemaDdl(ddl: string, dialect: SchemaDialect, keepPositions?: Map<string, {x: number; y: number}>): {model: SchemaDesignerModel; skipped: string[]} {
    const parsed: SqlSchema = parseSqlSchema(ddl);
    const tables: SchemaDesignerTable[] = parsed.tables.map((table, index) => ({
        name: table.name,
        columns: table.columns.map((column) => {
            // The column's FK edge — the parser's deduped table-level list.
            const fk = table.fks.find((f) => f.from === column.name);
            return {
                name: column.name,
                type: canonicalSchemaType(dialect, column.type),
                pk: column.pk === true,
                ...(fk ? {fk: {table: fk.table, column: fk.to}} : {}),
                unique: column.unique === true,
                nullable: column.nullable !== false,
            };
        }),
        position: keepPositions?.get(table.name) ?? {
            x: 24 + (index % IMPORT_GRID_PER_ROW) * IMPORT_GRID_X_GAP,
            y: 24 + Math.floor(index / IMPORT_GRID_PER_ROW) * IMPORT_GRID_Y_GAP,
        },
    }));
    return {model: {dialect, tables}, skipped: parsed.skipped};
}

/** A fresh model with one starter table (the empty-canvas seed). */
export function createStarterModel(dialect: SchemaDialect): SchemaDesignerModel {
    return {
        dialect,
        tables: [
            {
                name: "table_1",
                columns: [
                    {name: "id", type: dialect === "sqlite" ? "integer" : "int", pk: true, unique: false, nullable: false},
                    {name: "name", type: dialect === "sqlite" ? "text" : "varchar", pk: false, unique: false, nullable: true},
                ],
                position: {x: 24, y: 24},
            },
        ],
    };
}

/** The model with every canvas position zeroed — the structural
 * projection the round-trip guarantee compares (positions are designer
 * state, not DDL state). */
export function structuralSchema(model: SchemaDesignerModel): Omit<SchemaDesignerModel, "tables"> & {tables: Array<Omit<SchemaDesignerTable, "position">>} {
    return {
        dialect: model.dialect,
        tables: model.tables.map((table) => ({name: table.name, columns: table.columns})),
    };
}
