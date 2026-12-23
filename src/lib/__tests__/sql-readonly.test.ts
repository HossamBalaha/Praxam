/**
 * sql-readonly.test.ts — the DuckDB endpoint's read-only statement
 * classifier contract (src/lib/sql-readonly.ts).
 *
 *  1. Allowed leading keywords pass (SELECT / WITH / VALUES / EXPLAIN /
 *     PRAGMA, case-insensitive, after leading comments).
 *  2. Every mutating keyword is rejected — one by one and in batch.
 *  3. The split is semicolon-aware: literals, identifiers, dollar-quoted
 *     bodies, E'…' strings and comments containing ";" never split.
 *  4. Multi-statement scripts: ALL statements must pass; the refusal
 *     names the offending ordinal and keyword.
 *  5. Empty statements / trailing semicolons are skipped, not rejected.
 */
import {describe, expect, it} from "vitest";
import {
    checkReadOnlySql,
    firstSqlKeyword,
    splitSqlStatements,
    SQL_READONLY_KEYWORDS,
    SQL_READONLY_MESSAGE,
} from "../sql-readonly";

describe("checkReadOnlySql — allowed statements", () => {
    it("accepts every allowlisted leading keyword, case-insensitively", () => {
        for (const kw of SQL_READONLY_KEYWORDS) {
            expect(checkReadOnlySql(`${kw.toLowerCase()} something;`).ok).toBe(true);
            expect(checkReadOnlySql(`${kw} something;`).ok).toBe(true);
        }
    });

    it("accepts CTEs, VALUES rows, EXPLAIN and PRAGMA forms", () => {
        expect(checkReadOnlySql("WITH t AS (SELECT 1) SELECT * FROM t").ok).toBe(true);
        expect(checkReadOnlySql("VALUES (1, 'a'), (2, 'b')").ok).toBe(true);
        expect(checkReadOnlySql("EXPLAIN ANALYZE SELECT count(*) FROM read_csv_auto('x.csv')").ok).toBe(true);
        expect(checkReadOnlySql("PRAGMA table_info('tbl');").ok).toBe(true);
    });

    it("skips leading comments and whitespace before the first keyword", () => {
        expect(checkReadOnlySql("/* banner */\n-- second line\n  select 1").ok).toBe(true);
        expect(firstSqlKeyword("-- note\n/* block */ SELECT 1")).toBe("SELECT");
    });
});

describe("checkReadOnlySql — refused statements", () => {
    it("rejects every mutating leading keyword", () => {
        const mutating = [
            "CREATE TABLE t (x INT)",
            "INSERT INTO t VALUES (1)",
            "UPDATE t SET x = 2",
            "DELETE FROM t",
            "DROP TABLE t",
            "ALTER TABLE t ADD COLUMN y INT",
            "COPY t TO 'out.parquet' (FORMAT PARQUET)",
            "ATTACH 'file.db' AS f",
            "SET memory_limit = '1GB'",
            "TRUNCATE t",
        ];
        for (const sql of mutating) {
            const check = checkReadOnlySql(sql);
            expect(check.ok).toBe(false);
            expect(check.reason).toContain(SQL_READONLY_MESSAGE.split("—")[0].trim());
        }
    });

    it("names the offending statement ordinal and keyword", () => {
        const check = checkReadOnlySql("SELECT 1;\nDROP TABLE t;\nSELECT 2");
        expect(check.ok).toBe(false);
        expect(check.offendingIndex).toBe(2);
        expect(check.offendingKeyword).toBe("DROP");
        expect(check.reason).toContain("Statement 2");
        expect(check.reason).toContain("DROP");
    });

    it("rejects a parenthesized statement (no allowlisted first keyword)", () => {
        // Spec-literal: the FIRST keyword must be allowlisted — a leading
        // "(" is not, even though the query itself would be read-only.
        expect(checkReadOnlySql("(SELECT 1) UNION (SELECT 2)").ok).toBe(false);
    });

    it("rejects keyword prefixes that merely START like an allowlisted word", () => {
        expect(checkReadOnlySql("SELECTED_NOISE").ok).toBe(false);
        expect(checkReadOnlySql("WITHIN GROUP (ORDER BY x)").ok).toBe(false);
    });
});

describe("splitSqlStatements — semicolon-aware splitting", () => {
    it("splits plain multi-statement scripts", () => {
        expect(splitSqlStatements("SELECT 1; SELECT 2;")).toHaveLength(2);
        expect(splitSqlStatements("SELECT 1;\n;  ;\nSELECT 2")).toHaveLength(2);
    });

    it("never splits on semicolons inside literals or identifiers", () => {
        expect(splitSqlStatements("SELECT 'a;b'")).toHaveLength(1);
        expect(splitSqlStatements("SELECT \"col;name\", `tick;name`")).toHaveLength(1);
        expect(splitSqlStatements("SELECT 'it''s;fine'")).toHaveLength(1);
        expect(splitSqlStatements("SELECT $$a;b$$")).toHaveLength(1);
        expect(splitSqlStatements("SELECT $tag$lorem;ipsum$tag$")).toHaveLength(1);
        expect(splitSqlStatements("SELECT E'a\\';b'")).toHaveLength(1);
    });

    it("never splits on semicolons inside comments", () => {
        expect(splitSqlStatements("SELECT 1 -- ; not a split\n")).toHaveLength(1);
        expect(splitSqlStatements("SELECT /* ; */ 1")).toHaveLength(1);
    });

    it("splits the moment a semicolon lands at the top level after a literal", () => {
        const parts = splitSqlStatements("SELECT 'a;b'; DROP TABLE t");
        expect(parts).toHaveLength(2);
        expect(checkReadOnlySql("SELECT 'a;b'; DROP TABLE t").offendingKeyword).toBe("DROP");
    });

    it("keeps a semicolon-bearing literal script read-only", () => {
        const check = checkReadOnlySql("SELECT $$; DROP TABLE x$$ AS payload");
        expect(check.ok).toBe(true);
    });

    it("an unterminated literal degrades to one statement (never a phantom split)", () => {
        expect(splitSqlStatements("SELECT 'unterminated")).toHaveLength(1);
    });
});

describe("firstSqlKeyword", () => {
    it("extracts and upper-cases the first keyword", () => {
        expect(firstSqlKeyword("  select * from t")).toBe("SELECT");
        expect(firstSqlKeyword("with x as (select 1) select * from x")).toBe("WITH");
    });

    it("returns the empty string for comment-only or empty statements", () => {
        expect(firstSqlKeyword("")).toBe("");
        expect(firstSqlKeyword("-- nothing here")).toBe("");
    });
});
