import {NextResponse} from "next/server";
import {
    AI_REQUEST_LIMITS,
    type ClassifiedError,
    classifyAiError,
    createChatCompletion,
    sanitizeProvider,
} from "@/lib/ai";
import {
    buildWriteVerdict,
    detectWriteStatement,
    parseCatalogTablesFromSummary,
} from "@/lib/sql-write-sandbox";

/**
 * POST /api/ai-nl2sql
 *
 * Body: { dialect: "sqlite" | "duckdb", question: string,
 * tables?: string, provider?: {...} }
 *
 * Translates a natural-language question into ONE SQL query for the
 * requested dialect, through the active chat provider (the
 * user-configured OpenAI-compatible endpoint from Settings → AI; none
 * configured — no provider surfaces the shared "add a provider"
 * guidance error). The route asks the model for STRICT JSON and returns:
 *
 *   { ok: true, sql, explanation }
 *       — a SELECT (or WITH … SELECT): the statement only FILLS the
 *         workbench's editor (the user still presses Run themselves).
 *   { ok: true, kind: "write", sql, explanation,
 *     writeVerdict: {validated, reasons} }
 *       — the WRITE SANDBOX: the model answered a data-change question
 *         with a single INSERT / UPDATE / DELETE. Instead of executing
 *         anything, the route dry-run validates the statement (the
 *         pure statement-shape walk + the catalog table check of
 *         lib/sql-write-sandbox.ts) and returns it with an ADVISORY
 *         verdict. The workbench renders it as a review card with a
 *         Copy button — the user approves and applies it manually; the
 *         DuckDB engine stays read-only by design, so nothing the
 *         route returns is ever auto-applied.
 *   { ok: false, error, errorType?, retryable? } (400/5xx)
 *       — anything else the model produces: multiple statements,
 *         DDL, PRAGMA, or a malformed write that is not even a
 *         single INSERT/UPDATE/DELETE (the workbench never receives a
 *         statement it could not have typed itself).
 *
 * Server-side hardening (the same guards the other AI routes use):
 * - Request body capped at AI_REQUEST_LIMITS.maxBodyBytes (413 above).
 * - `question` is a required string capped at 500 chars; `tables` (an
 *   optional schema summary — also the catalog the write sandbox
 *   checks table names against) is capped at 4000 chars; `dialect` must
 *   be exactly "sqlite" or "duckdb".
 * - The model's answer is parsed defensively (first {...} JSON block)
 *   and validated BEFORE it is returned: SELECT-only for reads, the
 *   dry-run sandbox for single INSERT/UPDATE/DELETE answers.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Server-side caps. */
const MAX_QUESTION_CHARS = 500;
const MAX_TABLES_CHARS = 4_000;
const MAX_SQL_CHARS = 2_000;
const MAX_EXPLANATION_CHARS = 2_000;
/** Overall deadline for the one-shot completion. */
const TIMEOUT_MS = 45_000;

/** The verbs that make a statement anything but a read. Word-bounded and
 *  tested against the comment- and literal-stripped text so a quoted
 *  'insert failed' message or a column named "delete" stays legal. */
const FORBIDDEN_VERB_RE =
    /\b(INSERT|UPDATE|DELETE|REPLACE|MERGE|DROP|CREATE|ALTER|TRUNCATE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|GRANT|REVOKE|CALL|EXEC|EXECUTE|LOAD)\b/i;

const SYSTEM_PROMPT =
    "You translate natural-language questions into a single SQL query. " +
    "Return STRICT JSON of the shape {\"sql\":\"...\",\"explanation\":\"...\"} and NOTHING else — no prose outside the JSON, no markdown fences. " +
    "The sql MUST be ONE statement with no trailing semicolon: a SELECT (a WITH ... SELECT common-table expression is allowed) for read questions; " +
    "when the question explicitly asks to change stored data (insert / add, update / set, delete / remove rows), answer with that single INSERT, UPDATE or DELETE statement instead — never DDL, never PRAGMA, never multiple statements. " +
    "The explanation is one or two short sentences describing what the statement filters and changes. " +
    "Prefer standard SQL the given dialect supports and double-quote identifiers that need it.";

/** Strip SQL line comments, block comments and string literals
 *  (single- and double-quoted), so keyword checks never fire on quoted
 *  content. Pure. */
function stripSqlNoise(sql: string): string {
    return sql
        .replace(/--[^\n]*/g, " ")
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/'(?:[^']|'')*'/g, "''")
        .replace(/"(?:[^"]|"")*"/g, '""');
}

/** Validate that a model-produced statement is SELECT-only.
 *  Returns null when it is, or a clear rejection message when it is
 *  not (the route answers 400 with that message). Pure. */
export function selectOnlyViolation(sql: string): string | null {
    const cleaned = sql.trim();
    if (!cleaned) return "The generated SQL was empty.";
    // Trailing semicolons are tolerated; ANY other semicolon means
    // multiple statements.
    const noTail = cleaned.replace(/;+\s*$/, "").trim();
    if (noTail.includes(";")) {
        return "The generated SQL must be a single SELECT statement (no multiple statements).";
    }
    const first = (noTail.split(/[\s(]+/, 1)[0] ?? "").toUpperCase();
    if (first !== "SELECT" && first !== "WITH") {
        return `The generated SQL must start with SELECT (got "${first || "(empty)"}") — only read-only queries are allowed.`;
    }
    const stripped = stripSqlNoise(noTail);
    const forbidden = FORBIDDEN_VERB_RE.exec(stripped);
    if (forbidden) {
        return `The generated SQL contains the non-read-only keyword "${forbidden[0].toUpperCase()}" — only SELECT statements are allowed.`;
    }
    return null;
}

export async function POST(request: Request) {
    // ── Body-size guard — reject oversized bodies before parsing. ──
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (
        Number.isFinite(contentLength) &&
        contentLength > AI_REQUEST_LIMITS.maxBodyBytes
    ) {
        return NextResponse.json(
            {ok: false, error: "Request body too large."},
            {status: 413}
        );
    }

    let body: { dialect?: unknown; question?: unknown; tables?: unknown; provider?: unknown };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json(
            {ok: false, error: "Invalid JSON body."},
            {status: 400}
        );
    }

    // ── Field validation + caps. ──
    const dialect = body.dialect === "duckdb" ? "duckdb" : body.dialect === "sqlite" ? "sqlite" : null;
    if (!dialect) {
        return NextResponse.json(
            {ok: false, error: "Body must include 'dialect' as \"sqlite\" or \"duckdb\"."},
            {status: 400}
        );
    }
    const questionRaw = typeof body.question === "string" ? body.question : "";
    const question = questionRaw.trim().slice(0, MAX_QUESTION_CHARS);
    if (!question) {
        return NextResponse.json(
            {ok: false, error: "Body must include a non-empty 'question' string."},
            {status: 400}
        );
    }
    const tables =
        typeof body.tables === "string" && body.tables.trim()
            ? body.tables.trim().slice(0, MAX_TABLES_CHARS)
            : "";

    const dialectNote =
        dialect === "duckdb"
            ? "The dialect is DuckDB (analytical SQL over parquet/csv/feather tables)."
            : "The dialect is SQLite.";
    const schemaNote = tables
        ? `\nAvailable tables and columns:\n${tables}`
        : "\nNo schema was provided — use generic, plausible table and column names and note that in the explanation.";
    const userMessage = `${dialectNote}${schemaNote}\n\nQuestion: ${question}`;

    try {
        // TIMEOUT RACE — the losing timer is cleared once the fetch wins.
        let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
        const result = (await Promise.race([
            createChatCompletion(sanitizeProvider(body.provider), {
                messages: [
                    {role: "system", content: SYSTEM_PROMPT},
                    {role: "user", content: userMessage},
                ],
                thinkingDisabled: true,
            }),
            new Promise<never>((_, reject) => {
                timeoutHandle = setTimeout(
                    () => reject(new Error("The SQL generation timed out")),
                    TIMEOUT_MS
                );
            }),
        ])) as {
            choices?: Array<{ message?: { content?: string } }>;
        };
        clearTimeout(timeoutHandle);

        const raw = result?.choices?.[0]?.message?.content ?? "";
        // Defensive JSON extraction — the first {...} block, ignoring a
        // stray markdown fence around it.
        const start = raw.indexOf("{");
        const end = raw.lastIndexOf("}");
        let sql = "";
        let explanation = "";
        if (start >= 0 && end > start) {
            try {
                const parsed = JSON.parse(raw.slice(start, end + 1)) as {
                    sql?: unknown;
                    explanation?: unknown;
                };
                if (typeof parsed.sql === "string") sql = parsed.sql.trim();
                if (typeof parsed.explanation === "string") explanation = parsed.explanation.trim();
            } catch {
                /* fall through to the empty rejection below */
            }
        }
        if (!sql) {
            const ce: ClassifiedError = {
                type: "server",
                message: "The AI response was not valid JSON with a 'sql' field — rephrase the question and try again.",
                retryable: true,
            };
            return NextResponse.json(
                {ok: false, error: ce.message, errorType: ce.type, retryable: ce.retryable},
                {status: 502}
            );
        }
        // ── THE GATE — reads pass the SELECT-only check; a SINGLE
        // INSERT / UPDATE / DELETE answer takes the write sandbox
        // instead: a dry-run validation (parse shape + catalog tables)
        // whose advisory verdict rides the response. The statement is
        // PRESENTED for manual review, never executed by this app.
        const writeVerb = detectWriteStatement(sql);
        if (writeVerb) {
            // The catalog the schema check verifies against: the schema
            // summary the workbench sent (the DuckDB catalog is a
            // throwaway file the /api/duckdb-query path builds per
            // request, so the summary IS the connected catalog's table
            // list this route can honestly reach).
            const catalogTables = parseCatalogTablesFromSummary(tables);
            const verdict = buildWriteVerdict(sql, catalogTables);
            return NextResponse.json({
                ok: true,
                kind: "write",
                sql: sql.slice(0, MAX_SQL_CHARS),
                explanation: explanation.slice(0, MAX_EXPLANATION_CHARS),
                writeVerdict: verdict,
            });
        }
        // SELECT-ONLY GATE — reject anything that is not a single read.
        const violation = selectOnlyViolation(sql);
        if (violation) {
            return NextResponse.json(
                {ok: false, error: violation},
                {status: 400}
            );
        }
        return NextResponse.json({
            ok: true,
            sql: sql.slice(0, MAX_SQL_CHARS),
            explanation: explanation.slice(0, MAX_EXPLANATION_CHARS),
        });
    } catch (err) {
        const ce = classifyAiError(err);
        return NextResponse.json(
            {
                ok: false,
                error: ce.message,
                errorType: ce.type,
                retryable: ce.retryable,
            },
            {status: ce.type === "bad_request" ? 400 : 500}
        );
    }
}
