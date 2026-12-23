/**
 * csv-import.test.ts — unit tests for the pure CSV → SQLite planning
 * helpers in src/lib/csv-import.ts: table-name derivation, column-name
 * sanitization/uniquifying, INTEGER/REAL/TEXT inference from the row
 * sample, CREATE TABLE / chunked INSERT statement generation, and SQL
 * literal escaping (quotes doubled, empty cells → NULL).
 *
 * The RFC 4180 PARSING those plans build on is covered separately by
 * csv-rfc4180.test.ts — these tests start from parsed tables.
 */
import {describe, expect, it} from "vitest";
import {
    CSV_INSERT_CHUNK,
    buildCreateTableSql,
    chunkedInsertSql,
    deriveTableName,
    inferColumnType,
    planCsvImport,
    planCsvText,
    quoteSqlIdentifier,
    sqlLiteral,
} from "@/lib/csv-import";

describe("deriveTableName", () => {
    it("strips the extension and lowercases", () => {
        expect(deriveTableName("Sales-Report.csv")).toBe("sales_report");
        expect(deriveTableName("my data.tsv")).toBe("my_data");
    });
    it("prefixes a leading digit with t_", () => {
        expect(deriveTableName("2024-data.csv")).toBe("t_2024_data");
    });
    it("falls back to imported_data for junk names", () => {
        expect(deriveTableName("!!!.csv")).toBe("imported_data");
        expect(deriveTableName(".csv")).toBe("imported_data");
    });
    it("collapses identifier-hostile runs to single underscores", () => {
        expect(deriveTableName("a  --  b.csv")).toBe("a_b");
    });
});

describe("inferColumnType", () => {
    it("INTEGER when every non-empty sample cell is a plain integer", () => {
        expect(inferColumnType(["1", "2", ""])).toBe("INTEGER");
        expect(inferColumnType(["-3", "+40"])).toBe("INTEGER");
    });
    it("REAL when decimals/exponents appear and all parse", () => {
        expect(inferColumnType(["1.5", "2", "1e3"])).toBe("REAL");
        expect(inferColumnType([".5", "2.25e-2"])).toBe("REAL");
    });
    it("TEXT for anything else — words, mixed, dates", () => {
        expect(inferColumnType(["1", "abc"])).toBe("TEXT");
        expect(inferColumnType(["2024-01-02", "2024-01-03"])).toBe("TEXT");
        expect(inferColumnType(["0x10", "0x20"])).toBe("TEXT");
    });
    it("TEXT for an all-empty sample (empty cells never force a type)", () => {
        expect(inferColumnType(["", "", ""])).toBe("TEXT");
    });
});

describe("planCsvImport", () => {
    it("sanitizes headers, dedupes names, infers per-column types", () => {
        const plan = planCsvImport(["User Id", "Price", "Price", ""], [
            ["1", "1.5", "3", "x"],
            ["2", "2.5", "4", "y"],
        ]);
        expect(plan.columns).toEqual([
            {name: "User_Id", type: "INTEGER"},
            {name: "Price", type: "REAL"},
            {name: "Price_1", type: "INTEGER"},
            {name: "col_4", type: "TEXT"},
        ]);
        expect(plan.rows).toHaveLength(2);
    });
    it("samples only the first 50 rows for types — later rows never widen", () => {
        const rows = Array.from({length: 80}, (_, i) => [i < 50 ? String(i) : "late-text"]);
        const plan = planCsvImport(["n"], rows as string[][]);
        expect(plan.columns[0]!.type).toBe("INTEGER");
        // The non-conforming late row still rides along in the data.
        expect(plan.rows[60]).toEqual(["late-text"]);
    });
    it("planCsvText parses + plans in one step (comma and tab)", () => {
        const plan = planCsvText("a,b\n1,x\n", ",");
        expect(plan.columns.map((c) => c.name)).toEqual(["a", "b"]);
        expect(plan.columns[0]!.type).toBe("INTEGER");
        const tsv = planCsvText("a\tb\n1\tx\n", "\t");
        expect(tsv.columns[1]!.type).toBe("TEXT");
    });
});

describe("SQL generation", () => {
    const cols = [
        {name: "id", type: "INTEGER" as const},
        {name: "name", type: "TEXT" as const},
        {name: "score", type: "REAL" as const},
    ];

    it("quoteSqlIdentifier doubles inner double quotes", () => {
        expect(quoteSqlIdentifier(`we"ird`)).toBe(`"we""ird"`);
    });
    it("buildCreateTableSql quotes names and keeps file column order", () => {
        expect(buildCreateTableSql("sales", cols)).toBe(
            `CREATE TABLE "sales" ("id" INTEGER, "name" TEXT, "score" REAL);`
        );
    });
    it("sqlLiteral escapes single quotes in TEXT and NULLs empty numbers", () => {
        expect(sqlLiteral("o'brien", "TEXT")).toBe(`'o''brien'`);
        expect(sqlLiteral("", "INTEGER")).toBe("NULL");
        expect(sqlLiteral("", "REAL")).toBe("NULL");
        expect(sqlLiteral("42", "INTEGER")).toBe("42");
        expect(sqlLiteral("1.5", "REAL")).toBe("1.5");
        // A non-numeric cell in an inferred numeric column degrades to NULL.
        expect(sqlLiteral("oops", "INTEGER")).toBe("NULL");
    });
    it("chunkedInsertSql batches rows into multi-row INSERTs at the chunk size", () => {
        const rows = Array.from({length: 1201}, (_, i) => [String(i), `n${i}`, String(i / 2)]);
        const stmts = chunkedInsertSql("t", cols, rows);
        expect(stmts).toHaveLength(3); // 500 + 500 + 201
        expect(stmts[0]).toMatch(/^INSERT INTO "t" VALUES \(\d+,'n\d+',[\d.]+\),/);
        // Chunk 1 covers rows 0..499 (the last tuple is row 499).
        expect(stmts[0]).toContain(`(499,'n499',249.5)`);
        expect(stmts[2]).toContain(`(1200,'n1200',600)`);
        expect(stmts[0]!.endsWith(";")).toBe(true);
    });
    it("respects a custom chunk size", () => {
        const stmts = chunkedInsertSql("t", cols, [["1", "a", "1.5"], ["2", "b", "2.5"], ["3", "c", "3.5"]], 2);
        expect(stmts).toHaveLength(2);
        expect(stmts[0]).toBe(`INSERT INTO "t" VALUES (1,'a',1.5),(2,'b',2.5);`);
    });
    it("produces no statements for zero rows or zero columns", () => {
        expect(chunkedInsertSql("t", cols, [])).toEqual([]);
        expect(chunkedInsertSql("t", [], [["x"]])).toEqual([]);
    });
    it("CSV_INSERT_CHUNK is 500 (the documented batch size)", () => {
        expect(CSV_INSERT_CHUNK).toBe(500);
    });
});
