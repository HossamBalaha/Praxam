/**
 * sql-write-sandbox.ts — the pure DRY-RUN validator behind the NL→SQL
 * write-statement sandbox (src/app/api/ai-nl2sql/route.ts).
 *
 * The NL→SQL route still PROMPTS for read-only SELECT answers, but a
 * model occasionally answers a data-change question with the write the
 * user actually asked for ("delete rows older than 2020" → DELETE …).
 * Instead of discarding that answer, the route now runs it through
 * THIS sandbox — a dry-run validation that never executes anything:
 *
 *  ▸ PARSE-LEVEL VALIDATION — the DuckDB query path is reachable only
 *    over HTTP (its Python helper and spawn plumbing are module-private
 *    to /api/duckdb-query), so the parse check is an honest pure
 *    statement-shape walk: a SINGLE statement leading with INSERT /
 *    UPDATE / DELETE, quote-aware balanced parentheses, terminated
 *    string literals and quoted identifiers, and no smuggled DDL /
 *    system verbs (the engine stays read-only by design — nothing the
 *    route returns is ever executed by the workbench).
 *
 *  ▸ SCHEMA COMPATIBILITY — the tables the statement references are
 *    extracted (INSERT INTO / UPDATE / DELETE FROM / FROM / JOIN, sub-
 *    query- and table-function-aware) and verified against the
 *    connected catalog's table list. The DuckDB workbench passes its
 *    catalog as the schema summary (it knows exactly one table — the
 *    file's stem), so the route parses the summary's table names
 *    (parseCatalogTablesFromSummary) when no engine listing is at hand.
 *
 * The verdict the route returns — {validated, reasons} — is ADVISORY:
 * the statement is PRESENTED to the user for manual approval and is
 * never auto-applied (the read-only engine would refuse it anyway).
 *
 * Everything here is pure: no fetch, no fs, no state — fully
 * unit-tested in __tests__/sql-write-sandbox.test.ts.
 */
import {firstSqlKeyword, splitSqlStatements} from "@/lib/sql-readonly";

/** The write verbs the sandbox admits (statement-leading only). */
export type WriteVerb = "insert" | "update" | "delete";

/** The advisory verdict the route attaches to a write statement. */
export interface WriteStatementVerdict {
    /** True when the parse check AND the schema check both passed. */
    validated: boolean;
    /** One human-readable line per check outcome (never empty). */
    reasons: string[];
}

/** The mid-statement verbs a plain INSERT/UPDATE/DELETE must not carry
 *  (DDL, catalogs, transactions, dynamic SQL — the write sandbox admits
 *  plain data changes only; INSERT/UPDATE/DELETE themselves are legal
 *  mid-statement because of `ON CONFLICT DO UPDATE` clauses). */
const FORBIDDEN_MID_VERB_RE =
    /\b(REPLACE|MERGE|DROP|CREATE|ALTER|TRUNCATE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|GRANT|REVOKE|CALL|EXEC|EXECUTE|LOAD|INSTALL|COPY)\b/i;

/** The non-table keywords that may follow FROM / JOIN (never a table name). */
const FROM_FOLLOWER_SKIP = new Set(["SELECT", "VALUES", "LATERAL", "ONLY"]);

/** Detect a SINGLE-statement INSERT / UPDATE / DELETE (the sandbox's
 *  trigger). Multi-statement scripts, CTE-led writes and anything else
 *  answer null — those stay on the route's plain 400 rejection path. */
export function detectWriteStatement(sql: string): WriteVerb | null {
    const statements = splitSqlStatements(sql ?? "");
    if (statements.length !== 1) return null;
    const keyword = firstSqlKeyword(statements[0]!);
    if (keyword === "INSERT") return "insert";
    if (keyword === "UPDATE") return "update";
    if (keyword === "DELETE") return "delete";
    return null;
}

/** Strip SQL line comments, block comments and string literals
 *  (single- and double-quoted, '' doubling) so keyword checks never
 *  fire on quoted content — the same masking the NL→SQL route uses. */
function stripSqlNoise(sql: string): string {
    return sql
        .replace(/--[^\n]*/g, " ")
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/'(?:[^']|'')*'/g, "''")
        .replace(/"(?:[^"]|"")*"/g, '""');
}

/** Walk the statement once, quote-aware: verify that every parenthesis
 *  opens and closes, and that every string literal / quoted identifier
 *  terminates before the statement ends. Returns the first problem
 *  found, or null when the shape is sound. Pure. */
function bracketQuoteProblem(sql: string): string | null {
    let depth = 0;
    let i = 0;
    while (i < sql.length) {
        const ch = sql[i]!;
        // ── comments never count toward the balance.
        if (ch === "-" && sql[i + 1] === "-") {
            const nl = sql.indexOf("\n", i);
            i = nl === -1 ? sql.length : nl + 1;
            continue;
        }
        if (ch === "/" && sql[i + 1] === "*") {
            const close = sql.indexOf("*/", i + 2);
            i = close === -1 ? sql.length : close + 2;
            continue;
        }
        // ── single-quoted literal and quoted identifier ('' / "" doubling).
        if (ch === "'" || ch === '"') {
            i++;
            let closed = false;
            while (i < sql.length) {
                if (sql[i] === ch) {
                    if (sql[i + 1] === ch) {
                        i += 2;
                        continue;
                    }
                    closed = true;
                    i++;
                    break;
                }
                i++;
            }
            if (!closed) {
                return `The statement has an unterminated ${ch === "'" ? "string literal" : "quoted identifier"} — quoting must close before the statement ends.`;
            }
            continue;
        }
        // ── bracket depth.
        if (ch === "(") {
            depth++;
            i++;
            continue;
        }
        if (ch === ")") {
            depth--;
            if (depth < 0) return "The statement closes a parenthesis that was never opened.";
            i++;
            continue;
        }
        i++;
    }
    if (depth > 0) return `The statement leaves ${depth} parenthesis${depth === 1 ? "" : "es"} unclosed.`;
    return null;
}

/** Parse-level validation of one model-produced write statement — the
 *  sandbox's DRY-RUN shape walk: a SINGLE statement (a semicolon inside
 *  a string literal never folds into a second one), leading with INSERT /
 *  UPDATE / DELETE, balanced parentheses, terminated quoting (valid
 *  identifier quoting), and no smuggled DDL / system verb (checked on
 *  the literal-masked text so a column named "delete" or a message
 *  string stays legal). Pure. */
export function ValidateWriteStatement(sql: string): { ok: boolean; reasons: string[] } {
    const cleaned = (sql ?? "").trim();
    const reasons: string[] = [];
    if (!cleaned) {
        return {ok: false, reasons: ["The generated SQL was empty."]};
    }
    // ── single statement (a trailing semicolon is tolerated; any other
    //    semicolon means the model answered with a script).
    const statements = splitSqlStatements(cleaned);
    if (statements.length !== 1) {
        reasons.push(`The answer must be a single statement — ${statements.length} statements were generated.`);
    }
    // ── the leading verb.
    const verb = detectWriteStatement(cleaned);
    if (!verb) {
        const keyword = firstSqlKeyword(cleaned);
        reasons.push(`A write statement must lead with INSERT, UPDATE or DELETE (got "${keyword || "(empty)"}").`);
    }
    // ── quote-aware bracket balance.
    const balance = bracketQuoteProblem(cleaned);
    if (balance) reasons.push(balance);
    // ── no DDL / system verbs smuggled into the body.
    const masked = stripSqlNoise(cleaned);
    const forbidden = FORBIDDEN_MID_VERB_RE.exec(masked);
    if (forbidden) {
        reasons.push(`The statement contains the keyword "${forbidden[0].toUpperCase()}" — the sandbox only admits plain INSERT, UPDATE and DELETE statements.`);
    }
    return {ok: reasons.length === 0, reasons};
}

/** One significant token of the table extractor: an identifier (quoted
 *  or bare, possibly dotted) or a punctuation mark. */
interface SqlToken {
    text: string;
    /** True for "…" / `…` / […] quoted identifiers. */
    quoted: boolean;
    /** True when the next non-space character after the token is "(". */
    callsParens: boolean;
}

/** Tokenize a statement into identifier / punctuation tokens, skipping
 *  comments and string literals (literals never name tables). Pure. */
function tokenizeForTables(sql: string): SqlToken[] {
    const tokens: SqlToken[] = [];
    let i = 0;
    while (i < sql.length) {
        const ch = sql[i]!;
        // ── comments and string literals: skip wholesale.
        if (ch === "-" && sql[i + 1] === "-") {
            const nl = sql.indexOf("\n", i);
            i = nl === -1 ? sql.length : nl + 1;
            continue;
        }
        if (ch === "/" && sql[i + 1] === "*") {
            const close = sql.indexOf("*/", i + 2);
            i = close === -1 ? sql.length : close + 2;
            continue;
        }
        if (ch === "'") {
            while (i < sql.length) {
                if (sql[i] === "'") {
                    if (sql[i + 1] === "'") {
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
        // ── quoted identifiers become one token, unquoted inside.
        if (ch === '"' || ch === "`" || ch === "[") {
            const closeCh = ch === "[" ? "]" : ch;
            let inner = "";
            i++;
            while (i < sql.length) {
                if (sql[i] === closeCh) {
                    if (sql[i + 1] === closeCh && closeCh !== "]") {
                        inner += closeCh;
                        i += 2;
                        continue;
                    }
                    i++;
                    break;
                }
                inner += sql[i]!;
                i++;
            }
            tokens.push({text: inner, quoted: true, callsParens: false});
            continue;
        }
        // ── words.
        if (/[A-Za-z_]/.test(ch)) {
            let word = "";
            while (i < sql.length && /[A-Za-z0-9_]/.test(sql[i]!)) {
                word += sql[i]!;
                i++;
            }
            // a dotted name (schema.table) glues into one token — the
            // LAST segment is the table name in the local catalog.
            while (sql[i] === "." && /[A-Za-z_"`[]/.test(sql[i + 1] ?? "")) {
                word = "";
                i++;
                if (sql[i] === '"' || sql[i] === "`" || sql[i] === "[") {
                    const q = sql[i] === "[" ? "]" : sql[i]!;
                    i++;
                    while (i < sql.length && sql[i] !== q) {
                        word += sql[i]!;
                        i++;
                    }
                    i++;
                } else {
                    while (i < sql.length && /[A-Za-z0-9_]/.test(sql[i]!)) {
                        word += sql[i]!;
                        i++;
                    }
                }
            }
            let j = i;
            while (j < sql.length && /\s/.test(sql[j]!)) j++;
            tokens.push({text: word, quoted: false, callsParens: sql[j] === "("});
            continue;
        }
        // ── punctuation (one token each — paren state matters).
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        tokens.push({text: ch, quoted: false, callsParens: false});
        i++;
    }
    return tokens;
}

/** Extract the table names a write statement references — INSERT INTO
 *  and UPDATE targets, DELETE FROM / FROM / JOIN sources, skipping
 *  subqueries ("(" after FROM) and table-function calls
 *  (read_parquet('…')). Dotted names collapse to their last segment.
 *  Best-effort and pure: a malformed statement simply yields fewer
 *  names (the shape validator is the authority on malformed input). */
export function ExtractWriteTables(sql: string): string[] {
    const tokens = tokenizeForTables(sql ?? "");
    const tables: string[] = [];
    const seen = new Set<string>();
    const push = (name: string) => {
        if (!name || seen.has(name.toLowerCase())) return;
        seen.add(name.toLowerCase());
        tables.push(name);
    };
    let prev = "";
    for (const token of tokens) {
        // Only identifier-shaped tokens can be tables (quoted identifiers
        // may hold spaces — the quoted flag carries them).
        const isWord = token.quoted || /^[A-Za-z_][A-Za-z0-9_]*$/.test(token.text);
        if (!isWord) {
            prev = token.text;
            continue;
        }
        const upper = token.quoted ? "" : token.text.toUpperCase();
        if (prev === "INTO" || prev === "UPDATE") {
            // INTO / UPDATE take a table, always (a "(" here is the
            // column list, not a function call).
            push(token.text);
        } else if (prev === "FROM" || prev === "JOIN") {
            // FROM/JOIN sources: skip keywords and table-function calls.
            const keywordFollower = !token.quoted && FROM_FOLLOWER_SKIP.has(upper);
            const tableFunction = !token.quoted && token.callsParens;
            if (!keywordFollower && !tableFunction) push(token.text);
        }
        // A quoted identifier is never a keyword — a sentinel prev keeps a
        // table legitimately named "from" from arming the FROM branch.
        prev = token.quoted ? "\u0000quoted" : upper;
    }
    return tables;
}

/** The full dry-run verdict: parse-level shape validation, then the
 *  schema compatibility check of every extracted table against the
 *  connected catalog's table list. `catalogTables` may be empty — the
 *  verdict then honestly reports that the schema check could not run
 *  (validated stays false: an unverifiable write is not a validated
 *  write). Pure. */
export function buildWriteVerdict(sql: string, catalogTables: readonly string[]): WriteStatementVerdict {
    const shape = ValidateWriteStatement(sql);
    if (!shape.ok) {
        return {validated: false, reasons: shape.reasons};
    }
    const reasons: string[] = ["Parse check passed — one well-formed, balanced, single write statement."];
    const referenced = ExtractWriteTables(sql);
    if (referenced.length === 0) {
        return {
            validated: false,
            reasons: [...reasons, "No table name could be extracted from the statement, so it could not be verified against the connected catalog."],
        };
    }
    if (!catalogTables || catalogTables.length === 0) {
        return {
            validated: false,
            reasons: [...reasons, "Schema check unavailable — the connected catalog's table list was not provided, so the statement could not be verified against it."],
        };
    }
    const known = new Set(catalogTables.map((t) => t.toLowerCase()));
    const missing = referenced.filter((t) => !known.has(t.toLowerCase()));
    if (missing.length > 0) {
        for (const table of missing) {
            reasons.push(`Table "${table}" is not in the connected catalog (known: ${catalogTables.join(", ")}).`);
        }
        return {validated: false, reasons};
    }
    reasons.push(`Schema check passed — every referenced table (${referenced.join(", ")}) exists in the connected catalog.`);
    return {validated: true, reasons};
}

/** Parse the table names out of the schema summary the workbenches send
 *  with their NL→SQL questions — `sales_2024(region VARCHAR, total
 *  DECIMAL) -- ~12,000 rows`. A name is an identifier directly followed
 *  by "(" that is not a type keyword; quoted names are unquoted. Pure,
 *  tolerant: a summary without the shape yields []. */
export function parseCatalogTablesFromSummary(tables: string): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const typeWords = new Set([
        "INTEGER", "INT", "BIGINT", "TEXT", "VARCHAR", "REAL", "DOUBLE", "DECIMAL", "BLOB", "BOOLEAN",
        "DATE", "TIMESTAMP", "JSON", "STRUCT", "PRIMARY", "KEY", "UNIQUE", "NOT", "NULL", "REFERENCES", "CHECK", "DEFAULT",
    ]);
    const re = /("([^"]|"")+"|`([^`])+`|[A-Za-z_][A-Za-z0-9_$]*)\s*\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(tables ?? "")) !== null) {
        const raw = m[1]!;
        const name = raw.startsWith('"') || raw.startsWith("`") ? raw.slice(1, -1).replace(/""/g, '"') : raw;
        if (!name || typeWords.has(name.toUpperCase())) continue;
        if (seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        out.push(name);
    }
    return out;
}
