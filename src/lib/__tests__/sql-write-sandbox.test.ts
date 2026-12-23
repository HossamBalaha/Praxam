/**
 * sql-write-sandbox.test.ts — the NL→SQL write-statement sandbox
 * contract (src/lib/sql-write-sandbox.ts): the write-verb detection
 * (single INSERT/UPDATE/DELETE only — multi-statement scripts and
 * CTE-led statements never enter the sandbox), the dry-run shape
 * validator ValidateWriteStatement (balanced parens, terminated
 * quoting, single statement, no smuggled DDL, a semicolon inside a
 * string literal never folding into a second one), the table extractor
 * ExtractWriteTables (INSERT INTO / UPDATE / DELETE FROM / FROM / JOIN
 * sources, subquery- and table-function-aware) and the dry-run verdict
 * (catalog compatibility + the honest "check unavailable" outcomes).
 */
import {describe, expect, it} from "vitest";
import {
    buildWriteVerdict,
    detectWriteStatement,
    ExtractWriteTables,
    parseCatalogTablesFromSummary,
    ValidateWriteStatement,
} from "../sql-write-sandbox";

describe("detectWriteStatement", () => {
    it("detects a single-statement INSERT / UPDATE / DELETE, case-insensitively", () => {
        expect(detectWriteStatement("INSERT INTO t (a) VALUES (1)")).toBe("insert");
        expect(detectWriteStatement("insert into t values (1);")).toBe("insert");
        expect(detectWriteStatement("UPDATE t SET a = 1")).toBe("update");
        expect(detectWriteStatement("delete from t where a = 1")).toBe("delete");
    });

    it("never admits multi-statement scripts, reads or CTE-led writes", () => {
        expect(detectWriteStatement("INSERT INTO t VALUES (1); DROP TABLE t;")).toBeNull();
        expect(detectWriteStatement("SELECT * FROM t")).toBeNull();
        expect(detectWriteStatement("WITH c AS (SELECT 1) INSERT INTO t SELECT * FROM c")).toBeNull();
        expect(detectWriteStatement("DROP TABLE t")).toBeNull();
        expect(detectWriteStatement("")).toBeNull();
        // a comment banner before the verb is still the leading verb
        expect(detectWriteStatement("-- archive pass\nDELETE FROM logs WHERE year < 2020")).toBe("delete");
    });
});

describe("ValidateWriteStatement", () => {
    it("accepts well-formed plain writes, including trailing semicolons and literals", () => {
        for (const sql of [
            "INSERT INTO t (a, b) VALUES (1, 'x; drop')",
            "UPDATE t SET a = a + 1 WHERE b = 'it''s fine'",
            "DELETE FROM t",
            'INSERT INTO "My Table" ("we ""col""") VALUES (1)',
            "UPDATE t SET a = 1;",
            "INSERT INTO t (a) SELECT a FROM u WHERE note = 'a; b';",
        ]) {
            expect(ValidateWriteStatement(sql)).toEqual({ok: true, reasons: []});
        }
    });

    it("rejects unbalanced parentheses", () => {
        const open = ValidateWriteStatement("INSERT INTO t (a) VALUES ((1)");
        expect(open.ok).toBe(false);
        expect(open.reasons.join(" ")).toContain("unclosed");
        const close = ValidateWriteStatement("UPDATE t SET a = (1)) WHERE b = 2");
        expect(close.ok).toBe(false);
        expect(close.reasons.join(" ")).toContain("never opened");
    });

    it("rejects unterminated string literals and quoted identifiers", () => {
        const literal = ValidateWriteStatement("INSERT INTO t (a) VALUES ('oops");
        expect(literal.ok).toBe(false);
        expect(literal.reasons.join(" ")).toContain("unterminated string literal");
        const ident = ValidateWriteStatement('UPDATE t SET a = 1 WHERE "oops = 2');
        expect(ident.ok).toBe(false);
        expect(ident.reasons.join(" ")).toContain("unterminated quoted identifier");
        // a doubled quote just before EOF is still an unterminated literal
        expect(ValidateWriteStatement("INSERT INTO t (a) VALUES ('ab''").ok).toBe(false);
    });

    it("rejects multiple statements and non-write leaders", () => {
        const multi = ValidateWriteStatement("DELETE FROM t; DELETE FROM u;");
        expect(multi.ok).toBe(false);
        expect(multi.reasons.join(" ")).toContain("single statement");
        const drop = ValidateWriteStatement("DROP TABLE t");
        expect(drop.ok).toBe(false);
        expect(drop.reasons.join(" ")).toContain("INSERT, UPDATE or DELETE");
        expect(ValidateWriteStatement("   ").ok).toBe(false);
    });

    it("rejects DDL / system verbs smuggled into the body, but not quoted content", () => {
        const smuggle = ValidateWriteStatement("UPDATE t SET a = 1 WHERE id IN (SELECT id FROM v); ATTACH 'x.db' AS f");
        expect(smuggle.ok).toBe(false);
        expect(smuggle.reasons.join(" ")).toContain("ATTACH");
        // literal content and column names never trigger the keyword gate
        expect(ValidateWriteStatement("UPDATE t SET note = 'please create a copy' WHERE flag = 'delete'").ok).toBe(true);
        // ON CONFLICT DO UPDATE is a legitimate part of a plain write
        expect(ValidateWriteStatement("INSERT INTO t (a) VALUES (1) ON CONFLICT (a) DO UPDATE SET b = 2").ok).toBe(true);
    });
});

describe("ExtractWriteTables", () => {
    it("extracts INSERT / UPDATE / DELETE targets and FROM / JOIN sources", () => {
        expect(ExtractWriteTables("INSERT INTO orders (a, b) VALUES (1, 2)")).toEqual(["orders"]);
        expect(ExtractWriteTables("UPDATE customers SET tier = 'gold' WHERE id = 3")).toEqual(["customers"]);
        expect(ExtractWriteTables("DELETE FROM logs WHERE year < 2020")).toEqual(["logs"]);
        expect(
            ExtractWriteTables("INSERT INTO t (a, b) SELECT a, b FROM staging JOIN regions ON region_id = rid")
        ).toEqual(["t", "staging", "regions"]);
    });

    it("skips subquery aliases, table-function calls and keyword followers", () => {
        // the subquery's INNER source is a real table (it must exist in
        // the catalog), but the alias after the closing paren never is.
        expect(ExtractWriteTables("DELETE FROM (SELECT * FROM t) alias")).toEqual(["t"]);
        expect(ExtractWriteTables("INSERT INTO t SELECT * FROM read_parquet('x.parquet')")).toEqual(["t"]);
        expect(ExtractWriteTables("INSERT INTO t SELECT * FROM read_csv_auto('a.csv') JOIN u ON x = y")).toEqual(["t", "u"]);
    });

    it("unquotes quoted tables, keeps spaces, collapses dotted names and dedupes", () => {
        expect(ExtractWriteTables('INSERT INTO "My Table" (a) VALUES (1)')).toEqual(["My Table"]);
        expect(ExtractWriteTables("DELETE FROM main.logs")).toEqual(["logs"]);
        expect(ExtractWriteTables("UPDATE T SET a = 1 WHERE b IN (SELECT c FROM t)")).toEqual(["T"]);
        // case-insensitive dedupe keeps the first spelling
        expect(ExtractWriteTables("DELETE FROM Logs WHERE x IN (SELECT y FROM logs)")).toEqual(["Logs"]);
    });
});

describe("parseCatalogTablesFromSummary", () => {
    it("reads the workbenches' schema-summary shape", () => {
        const summary = "sales_2024(region VARCHAR, total DECIMAL) -- ~12,000 rows";
        expect(parseCatalogTablesFromSummary(summary)).toEqual(["sales_2024"]);
        const quoted = '"Yearly Sales"(region VARCHAR) -- ~5 rows';
        expect(parseCatalogTablesFromSummary(quoted)).toEqual(["Yearly Sales"]);
    });

    it("never mistakes type keywords or bare prose for tables", () => {
        expect(parseCatalogTablesFromSummary("INTEGER(x)")).toEqual([]);
        expect(parseCatalogTablesFromSummary("No schema was provided")).toEqual([]);
        expect(parseCatalogTablesFromSummary("")).toEqual([]);
        const multi = "users(id INTEGER, email TEXT)\norders(id INTEGER, total REAL)";
        expect(parseCatalogTablesFromSummary(multi)).toEqual(["users", "orders"]);
    });
});

describe("buildWriteVerdict", () => {
    it("validates a well-formed write against tables the catalog has", () => {
        const verdict = buildWriteVerdict(
            "DELETE FROM sales_2024 WHERE year < 2020",
            ["SALES_2024", "other"]
        );
        expect(verdict.validated).toBe(true);
        expect(verdict.reasons).toHaveLength(2);
        expect(verdict.reasons[0]).toContain("Parse check passed");
        expect(verdict.reasons[1]).toContain("sales_2024");
        expect(verdict.reasons[1]).toContain("exists in the connected catalog");
    });

    it("reports every table the catalog does not have", () => {
        const verdict = buildWriteVerdict(
            "INSERT INTO logs (a) SELECT a FROM archive",
            ["sales_2024"]
        );
        expect(verdict.validated).toBe(false);
        expect(verdict.reasons.join(" ")).toContain('"logs"');
        expect(verdict.reasons.join(" ")).toContain('"archive"');
    });

    it("stays unvalidated when the catalog list or the tables are absent", () => {
        const noCatalog = buildWriteVerdict("UPDATE t SET a = 1", []);
        expect(noCatalog.validated).toBe(false);
        expect(noCatalog.reasons.join(" ")).toContain("Schema check unavailable");
        const noTables = buildWriteVerdict("UPDATE t SET a = 1", ["t"]).reasons.join(" ");
        expect(noTables).toContain("Schema check passed");
    });

    it("short-circuits to the parse reasons on a malformed statement", () => {
        const verdict = buildWriteVerdict("INSERT INTO t (a) VALUES ((1)", ["t"]);
        expect(verdict.validated).toBe(false);
        expect(verdict.reasons.join(" ")).toContain("unclosed");
        // a malformed statement never reaches the schema check wording
        expect(verdict.reasons.join(" ")).not.toContain("Schema check passed");
    });
});
