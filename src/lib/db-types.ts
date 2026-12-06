/**
 * Engine-aware column-type catalogs for the database editors.
 *
 * The New Table / Add Column forms used to be free-text inputs for the
 * column type. They are now engine-keyed dropdowns: the list a user
 * picks from is derived from the database engine AND its detected
 * version (SQLite 3.37+ gains the STRICT-table type set, older builds
 * keep the classic affinity list), so the offered types always match
 * what the file on disk will actually accept.
 */

/** The engines the workbenches can edit today. */
export type DbEngineId = "sqlite" | "duckdb";

/** One pickable type entry. */
export interface DbColumnType {
    /** The type name as written into DDL (e.g. "VARCHAR(255)"). */
    name: string;
    /** One-line hint shown in the dropdown / tooltip. */
    hint: string;
}

/** A labeled group of types (rendered as a SelectGroup). */
export interface DbTypeGroup {
    /** Group label (e.g. "Core storage classes"). */
    label: string;
    types: DbColumnType[];
}

/** Parse a dotted version string ("3.45.1") into comparable numbers. */
export function parseDbVersion(version: string): number[] {
    const parts = (version || "").split(".").map((p) => Number.parseInt(p, 10));
    const clean = parts.map((p) => (Number.isFinite(p) ? p : 0));
    while (clean.length < 3) clean.push(0);
    return clean.slice(0, 3);
}

/** True when `version` is at least `major.minor.patch`. */
export function dbVersionAtLeast(version: string, major: number, minor: number, patch = 0): boolean {
    const v = parseDbVersion(version);
    if (v[0] !== major) return v[0] > major;
    if (v[1] !== minor) return v[1] > minor;
    return v[2] >= patch;
}

/** SQLite — the five core storage classes every build accepts. */
const SQLITE_CORE: DbTypeGroup = {
    label: "Core storage classes",
    types: [
        {name: "INTEGER", hint: "Signed integer, up to 8 bytes — the classic primary-key type."},
        {name: "TEXT", hint: "UTF-8 text (STRING / CHAR family maps here)."},
        {name: "REAL", hint: "8-byte IEEE floating point."},
        {name: "BLOB", hint: "Raw bytes, stored exactly as given."},
        {name: "NUMERIC", hint: "Numeric affinity — stores INTEGER or REAL as given."},
    ],
};

/** SQLite — common aliases the engine happily accepts (type affinity). */
const SQLITE_ALIASES: DbTypeGroup = {
    label: "Common aliases (type affinity)",
    types: [
        {name: "INT", hint: "Alias of INTEGER."},
        {name: "BIGINT", hint: "64-bit integer alias of INTEGER."},
        {name: "SMALLINT", hint: "16-bit integer alias of INTEGER."},
        {name: "TINYINT", hint: "8-bit integer alias of INTEGER."},
        {name: "BOOLEAN", hint: "Numeric alias — stores 0 / 1."},
        {name: "VARCHAR(255)", hint: "Text affinity — length is not enforced by SQLite."},
        {name: "NVARCHAR(255)", hint: "Text affinity, Unicode spelling."},
        {name: "CHAR(36)", hint: "Fixed-length text affinity (e.g. UUID strings)."},
        {name: "CLOB", hint: "Text affinity for large character payloads."},
        {name: "DOUBLE PRECISION", hint: "Real affinity."},
        {name: "FLOAT", hint: "Real affinity."},
        {name: "DECIMAL(10,2)", hint: "Numeric affinity — SQLite keeps the text form."},
        {name: "DATE", hint: "Stored as TEXT / REAL / INTEGER by the driver."},
        {name: "DATETIME", hint: "Stored as TEXT / REAL / INTEGER by the driver."},
    ],
};

/** SQLite 3.37+ — the exact type set a STRICT table accepts. */
const SQLITE_STRICT: DbTypeGroup = {
    label: "STRICT tables (SQLite 3.37+)",
    types: [
        {name: "INT", hint: "STRICT integer (only whole numbers accepted)."},
        {name: "INTEGER", hint: "STRICT integer, allows the rowid alias."},
        {name: "REAL", hint: "STRICT float."},
        {name: "TEXT", hint: "STRICT text."},
        {name: "BLOB", hint: "STRICT blob."},
        {name: "ANY", hint: "STRICT any — any value, no coercion."},
    ],
};

/** DuckDB — the analytical engine's practical type set. */
const DUCKDB_GROUPS: DbTypeGroup[] = [
    {
        label: "Core types",
        types: [
            {name: "INTEGER", hint: "32-bit signed integer (INT)."},
            {name: "BIGINT", hint: "64-bit signed integer (INT8)."},
            {name: "DOUBLE", hint: "64-bit float."},
            {name: "VARCHAR", hint: "Variable-length string."},
            {name: "BOOLEAN", hint: "TRUE / FALSE."},
            {name: "BLOB", hint: "Raw bytes."},
        ],
    },
    {
        label: "Exact & wide numerics",
        types: [
            {name: "DECIMAL(18,3)", hint: "Exact decimal with scale."},
            {name: "HUGEINT", hint: "128-bit integer."},
            {name: "UBIGINT", hint: "Unsigned 64-bit integer."},
            {name: "FLOAT", hint: "32-bit float."},
            {name: "SMALLINT", hint: "16-bit integer."},
            {name: "TINYINT", hint: "8-bit integer."},
        ],
    },
    {
        label: "Date, time & intervals",
        types: [
            {name: "DATE", hint: "Calendar date."},
            {name: "TIME", hint: "Time of day."},
            {name: "TIMESTAMP", hint: "Date + time (microsecond precision)."},
            {name: "TIMESTAMPTZ", hint: "Timezone-aware timestamp."},
            {name: "INTERVAL", hint: "A span of time."},
        ],
    },
    {
        label: "Nested & special",
        types: [
            {name: "UUID", hint: "128-bit UUID."},
            {name: "JSON", hint: "JSON text with typed accessors."},
            {name: "ENUM('a','b')", hint: "A custom enumeration."},
            {name: "INTEGER[]", hint: "A list of integers (ARRAY)."},
            {name: "STRUCT(a INTEGER, b VARCHAR)", hint: "A nested row."},
            {name: "MAP(VARCHAR, INTEGER)", hint: "A key→value map."},
        ],
    },
];

/**
 * The type catalog for an engine + detected version. The SQLite list is
 * version-aware: 3.37+ gains the STRICT group, older builds skip it.
 */
export function columnTypeCatalog(engine: DbEngineId, engineVersion?: string | null): DbTypeGroup[] {
    if (engine === "duckdb") {
        return DUCKDB_GROUPS;
    }
    const groups = [SQLITE_CORE, SQLITE_ALIASES];
    if (!engineVersion || dbVersionAtLeast(engineVersion, 3, 37)) {
        // No version reported (older server) — still offer STRICT: the
        // worst case is a clear engine error on CREATE, never data loss.
        groups.push(SQLITE_STRICT);
    }
    return groups;
}

/** Every flat type name of a catalog (quick membership checks). */
export function catalogTypeNames(groups: DbTypeGroup[]): Set<string> {
    const names = new Set<string>();
    for (const group of groups) {
        for (const t of group.types) names.add(t.name);
    }
    return names;
}

/** Human label for an engine id. */
export function dbEngineLabel(engine: DbEngineId): string {
    return engine === "duckdb" ? "DuckDB" : "SQLite";
}

/**
 * Validate a custom-typed column type for DDL safety — identifiers,
 * parens, commas, spaces and quotes only (mirrors the old create-table
 * sanitizer, now shared by both the dropdown's custom mode and the
 * draft builder).
 */
export function isSafeColumnType(type: string): boolean {
    return /^[A-Za-z0-9_ (),']+$/.test(type.trim()) && type.trim() !== "";
}
