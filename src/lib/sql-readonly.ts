/**
 * sql-readonly.ts — the pure statement classifier behind the DuckDB
 * workbench's read-only guard (src/app/api/duckdb-query/route.ts).
 *
 * The endpoint must never run a statement that can mutate anything (no
 * CREATE / INSERT / UPDATE / DELETE / COPY / ATTACH / SET …), so every
 * submitted script is classified HERE, in TypeScript, BEFORE a Python
 * helper is ever spawned. The engine-level second layer (the helper
 * reopens its catalog with duckdb's read_only flag) catches anything a
 * future grammar change might slip past the keyword gate — the two
 * layers are independent on purpose.
 *
 * What counts as read-only here: a statement whose FIRST keyword (after
 * leading whitespace and SQL comments) is one of SELECT / WITH / VALUES
 * / EXPLAIN / PRAGMA. The check is case-insensitive and semicolon-aware:
 * a script is split into its top-level statements first (semicolons
 * inside '…' / "…" / `…` / $tag$…$tag$ / E'…' literals and inside
 * -- line / block comments never split), and EVERY non-empty statement
 * must pass the keyword gate. An empty statement (a stray ";" or
 * whitespace between semicolons) is skipped, not rejected.
 */

/** The leading keywords a read-only statement may start with. */
export const SQL_READONLY_KEYWORDS: readonly string[] = [
    "SELECT",
    "WITH",
    "VALUES",
    "EXPLAIN",
    "PRAGMA",
];

/** The honest, user-facing constraint message (the API echoes it). */
export const SQL_READONLY_MESSAGE =
    "The DuckDB workbench only accepts read-only (SELECT) queries — statements must start with SELECT, WITH, VALUES, EXPLAIN or PRAGMA.";

/** One classified statement: its text and the verdict. */
export interface SqlStatementCheck {
    /** The statement's text with surrounding whitespace/comments kept. */
    statement: string;
    /** 1-based ordinal among the non-empty statements of the script. */
    index: number;
    /** The first keyword (upper-cased) when one exists, else "". */
    firstKeyword: string;
    /** True when the first keyword is in the read-only allowlist. */
    readOnly: boolean;
}

/** The verdict for a whole script. */
export interface SqlReadOnlyCheck {
    ok: boolean;
    /** All non-empty statements with their individual verdicts. */
    statements: SqlStatementCheck[];
    /** The first offending statement's ordinal (absent when ok). */
    offendingIndex?: number;
    /** The offending statement's first keyword (absent when ok). */
    offendingKeyword?: string;
    /** A human refusal naming the constraint (absent when ok). */
    reason?: string;
}

/**
 * Split a SQL script into top-level statements on semicolons. Semicolons
 * inside string literals ('…', with '' doubling), quoted identifiers
 * ("…" / `…`), dollar-quoted bodies ($$…$$ and $tag$…$tag$), E'…'
 * escape-string literals and inside -- line / slash-star block comments
 * never split. Pure.
 */
export function splitSqlStatements(sql: string): string[] {
    const parts: string[] = [];
    let current = "";
    let i = 0;
    while (i < sql.length) {
        const ch = sql[i];
        // ── comments: skip to their end without scanning for quotes or
        //    semicolons inside them.
        if (ch === "-" && sql[i + 1] === "-") {
            const nl = sql.indexOf("\n", i);
            const end = nl === -1 ? sql.length : nl;
            current += sql.slice(i, end);
            i = end;
            continue;
        }
        if (ch === "/" && sql[i + 1] === "*") {
            const close = sql.indexOf("*/", i + 2);
            const end = close === -1 ? sql.length : close + 2;
            current += sql.slice(i, end);
            i = end;
            continue;
        }
        // ── dollar-quoted body: $$…$$ or $tag$…$tag$ (the closing tag
        //    must match the opening one; a lone $ is an ordinary char).
        if (ch === "$") {
            const tagMatch = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(i));
            if (tagMatch) {
                const tag = tagMatch[0];
                const close = sql.indexOf(tag, i + tag.length);
                const end = close === -1 ? sql.length : close + tag.length;
                current += sql.slice(i, end);
                i = end;
                continue;
            }
        }
        // ── quoted regions: '…' (with '' doubling), "…", `…` and the
        //    E'…' escape-string form (backslash escapes apply there).
        if (ch === "'" || ch === '"' || ch === "`" || (ch === "E" && (sql[i + 1] === "'" || sql[i + 1] === '"'))) {
            const quote = ch === "E" ? sql[i + 1] : ch;
            const escapes = ch === "E";
            current += ch === "E" ? ch : "";
            i += ch === "E" ? 1 : 0;
            current += sql[i];
            i++;
            while (i < sql.length) {
                const c = sql[i];
                current += c;
                if (escapes && c === "\\") {
                    // one escaped char rides along, even a quote or backslash.
                    if (i + 1 < sql.length) {
                        current += sql[i + 1];
                        i += 2;
                        continue;
                    }
                    i++;
                    continue;
                }
                if (c === quote) {
                    if (!escapes && sql[i + 1] === quote) {
                        // doubled quote = a literal quote char, still inside.
                        current += sql[i + 1];
                        i += 2;
                        continue;
                    }
                    i++;
                    break;
                }
                i++;
            }
            continue;
        }
        // ── top-level semicolon: statement boundary.
        if (ch === ";") {
            parts.push(current);
            current = "";
            i++;
            continue;
        }
        current += ch;
        i++;
    }
    parts.push(current);
    return parts.filter((p) => p.trim().length > 0);
}

/** The first keyword of one statement, skipping leading whitespace and
 *  SQL comments (a statement may open with a comment banner). Upper-cased;
 *  "" when the statement holds no word at all. Pure. */
export function firstSqlKeyword(statement: string): string {
    let i = 0;
    while (i < statement.length) {
        const ch = statement[i];
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        // skip a line comment.
        if (ch === "-" && statement[i + 1] === "-") {
            const nl = statement.indexOf("\n", i);
            i = nl === -1 ? statement.length : nl + 1;
            continue;
        }
        // skip a block comment.
        if (ch === "/" && statement[i + 1] === "*") {
            const close = statement.indexOf("*/", i + 2);
            i = close === -1 ? statement.length : close + 2;
            continue;
        }
        break;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(statement.slice(i));
    return word ? word[0].toUpperCase() : "";
}

/**
 * Classify every statement of a script against the read-only keyword
 * allowlist. Pure — no state, no I/O; unit-tested directly (the API route
 * is a thin wrapper). The refusal names the offending statement ordinal,
 * its first keyword and the constraint itself.
 */
export function checkReadOnlySql(sql: string, keywords: readonly string[] = SQL_READONLY_KEYWORDS): SqlReadOnlyCheck {
    const allow = new Set(keywords.map((k) => k.toUpperCase()));
    const statements: SqlStatementCheck[] = [];
    for (const statement of splitSqlStatements(sql ?? "")) {
        const firstKeyword = firstSqlKeyword(statement);
        statements.push({
            statement,
            index: statements.length + 1,
            firstKeyword,
            readOnly: allow.has(firstKeyword),
        });
    }
    const offender = statements.find((s) => !s.readOnly);
    if (!offender) {
        return {ok: true, statements};
    }
    return {
        ok: false,
        statements,
        offendingIndex: offender.index,
        offendingKeyword: offender.firstKeyword || "(empty)",
        reason:
            `${SQL_READONLY_MESSAGE} Statement ${offender.index} starts with ` +
            `"${offender.firstKeyword || "(no keyword)"}", which may modify data or the catalog.`,
    };
}
