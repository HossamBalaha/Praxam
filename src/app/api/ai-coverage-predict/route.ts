import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {
    AI_REQUEST_LIMITS,
    createChatCompletion,
    sanitizeProvider,
} from "@/lib/ai";
import {getScriptsRoot, resolveScriptPath, safeFolderName} from "@/lib/scripts";
import {PredictUntestedCoverage, type FunctionCoveragePrediction} from "@/lib/coverage-predictor";

/**
 * POST /api/ai-coverage-predict
 *
 * Body: { folder?, file?, content?, tests?, provider?, enrich? }
 *
 * STATICALLY predicts which logical branches of a Python file are
 * likely untested — WITHOUT RUNNING ANYTHING (the pure engine is
 * lib/coverage-predictor.ts: an indentation + AST-lite scan of the
 * def/if/elif/else/for/while/try/except/match-case structure, matched
 * against the calls + @pytest.mark.parametrize mentions found in the
 * test files' sources).
 *
 * The file under analysis is resolved like every file route (folder +
 * file slugs, containment-guarded) and read from disk — unless the
 * client passes `content` (the LIVE editor buffer). The test sources
 * come from EITHER the client (`tests: [{name, content}]`) or a
 * server-side walk of the folder for the conventional pytest names
 * (test_*.py / *_test.py / conftest.py, recursive, capped).
 *
 * AI ENRICHMENT (optional, secondary): when the client sends a chat
 * provider AND `enrich` is not false, ONE non-streaming
 * createChatCompletion call (the same plumbing /api/ai-chat uses) asks
 * the model to rewrite the per-branch reasons as one-line prose. The
 * static prediction stays PRIMARY: any enrichment failure degrades to
 * the static reasons with an `enrichmentError` note — the endpoint is
 * fully offline-capable.
 *
 * Response: { ok, prediction: CoveragePredictionResult, testFiles:
 * string[], enriched: boolean, enrichmentError?: string }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Cap on walked test files (the pytest-name convention match). */
const MAX_TEST_FILES = 200;
/** Cap on one test file's bytes (a monster test module adds no signal). */
const MAX_TEST_BYTES = 256 * 1024;
/** Cap on the source file's bytes (the route body limit still applies). */
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;
/** Cap on prediction rows sent to the AI enrichment prompt. */
const MAX_ENRICH_ROWS = 60;

/** True for the conventional pytest file names. */
function isTestFileName(name: string): boolean {
    const lower = name.toLowerCase();
    return lower.startsWith("test_") || lower.endsWith("_test.py") || lower === "conftest.py";
}

/** Walk a folder dir for pytest test files (same prune rules the other
 *  walkers use: dot-dirs, node_modules, __pycache__, venv). */
async function discoverTestFiles(folderDir: string): Promise<string[]> {
    const out: string[] = [];
    // The recursive step (a BFS queue keeps the walk shallow-first).
    const queue: string[] = [folderDir];
    while (queue.length > 0 && out.length < MAX_TEST_FILES) {
        const dir = queue.shift() as string;
        let entries: Array<{name: string; isDirectory: () => boolean}> = [];
        try {
            entries = (await fs.readdir(dir, {withFileTypes: true})) as unknown as Array<{name: string; isDirectory: () => boolean}>;
        } catch {
            continue; // unreadable dir — skip it
        }
        for (const entry of entries) {
            if (out.length >= MAX_TEST_FILES) break;
            if (entry.name.startsWith(".")) continue;
            if (entry.isDirectory()) {
                if (entry.name === "node_modules" || entry.name === "__pycache__" || entry.name === "venv" || entry.name === ".venv") continue;
                queue.push(path.join(dir, entry.name));
                continue;
            }
            if (isTestFileName(entry.name)) out.push(path.join(dir, entry.name));
        }
    }
    return out;
}

/** Read a file as utf-8 text, null when it is absent / too big / binary. */
async function readTextCapped(abs: string, capBytes: number): Promise<string | null> {
    try {
        const stat = await fs.stat(abs);
        if (!stat.isFile() || stat.size > capBytes) return null;
        const buf = await fs.readFile(abs);
        // A NUL byte means binary — no test signal lives there.
        if (buf.includes(0)) return null;
        return buf.toString("utf-8");
    } catch {
        return null;
    }
}

interface PredictRequestBody {
    folder?: string;
    file?: string;
    content?: string;
    tests?: Array<{name?: string; content?: string}>;
    provider?: unknown;
    enrich?: boolean;
}

/** The AI enrichment prompt: compact JSON in, compact JSON out. The
 * rewritten reason must stay a STATIC TEST-EVIDENCE statement — the
 * "no test file references run_pipeline( — the function is likely never
 * executed" report came from the free-form rewrite drifting into a
 * runtime claim the static analyzer cannot make, so the prompt now
 * forbids it explicitly and repeats the required framing. */
function buildEnrichmentPrompt(file: string, rows: FunctionCoveragePrediction[]): string {
    const compact = rows.map((r) => ({
        function: r.function,
        line: r.line,
        branches: r.untestedBranches.map((b) => ({line: b.line, kind: b.kind})),
    }));
    return [
        `You are a test-coverage analyst. A static analyzer predicted these branches of ${file} are likely untested (predicted statically, nothing ran):`,
        JSON.stringify(compact),
        "",
        "Rewrite each prediction's reason as ONE clear sentence (max 120 chars) a Python developer can act on",
        "(name the concrete test case to add, e.g. \"add a test calling X with a negative value\").",
        "HARD RULES the sentence must obey:",
        "- It states what the TESTS do not cover (static test-reference evidence) — NEVER a runtime claim.",
        "- NEVER use or imply: executed, not executed, never executed, likely never executed, runs, ran, is called at runtime, dead code.",
        "- Keep the framing \"no test drives this branch\" / \"presumed untested by the static analysis\" — the function may run fine at runtime.",
        "- If you cannot name a concrete test to add, say which test-reference evidence is missing instead.",
        'Reply with STRICT JSON only: {"reasons":[{"function":"<name>","line":<line>,"branchLine":<line>,"reason":"<sentence>"}]} — no prose outside JSON.',
    ].join("\n");
}

export async function POST(request: Request) {
    // ── Body-size guard — reject oversized bodies before parsing. ──
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > AI_REQUEST_LIMITS.maxBodyBytes) {
        return NextResponse.json({error: "Request body too large."}, {status: 413});
    }
    let body: PredictRequestBody;
    try {
        body = (await request.json()) as PredictRequestBody;
    } catch {
        return NextResponse.json({error: "Invalid JSON body."}, {status: 400});
    }
    // The file under analysis: the live buffer when the client sent one,
    // else the resolved file on disk.
    let fileLabel = body.file ?? "";
    let source = typeof body.content === "string" ? body.content : "";
    if (body.folder && body.file) {
        const resolved = await resolveScriptPath(body.folder, body.file);
        if (!resolved) {
            return NextResponse.json({error: "File not found inside python_scripts/."}, {status: 404});
        }
        fileLabel = resolved.fileName;
        if (source.length === 0) {
            const text = await readTextCapped(resolved.absPath, MAX_SOURCE_BYTES);
            if (text === null) {
                return NextResponse.json({error: "Could not read the file (missing, binary, or too large)."}, {status: 404});
            }
            source = text;
        }
    } else if (source.length === 0) {
        return NextResponse.json({error: "Body must include 'folder' + 'file' slugs or a 'content' string."}, {status: 400});
    }
    // The test sources: the client's list, or the folder walk.
    let testFiles: string[] = [];
    let testSources: string[] = [];
    if (Array.isArray(body.tests)) {
        for (const t of body.tests) {
            if (t && typeof t.content === "string" && t.content.length > 0) {
                testFiles.push(typeof t.name === "string" && t.name ? t.name : `test-${testSources.length + 1}`);
                testSources.push(t.content);
            }
        }
    } else if (body.folder) {
        const folderName = safeFolderName(body.folder);
        if (folderName) {
            const folderDir = path.join(getScriptsRoot(), folderName);
            testFiles = await discoverTestFiles(folderDir);
            const read = await Promise.all(testFiles.map((abs) => readTextCapped(abs, MAX_TEST_BYTES)));
            testSources = read.filter((t): t is string => t !== null);
        }
    }
    // ── The static prediction (PRIMARY — pure, offline, deterministic). ──
    const prediction = PredictUntestedCoverage({file: fileLabel, source, tests: testSources});
    // ── The optional AI enrichment (SECONDARY — one call, best-effort). ──
    let enriched = false;
    let enrichmentError: string | undefined;
    if (body.enrich !== false && prediction.functions.length > 0) {
        const provider = sanitizeProvider(body.provider);
        if (provider) {
            try {
                const completion = (await createChatCompletion(provider, {
                    messages: [{role: "user", content: buildEnrichmentPrompt(fileLabel, prediction.functions.slice(0, MAX_ENRICH_ROWS))}],
                })) as {choices?: Array<{message?: {content?: string}}>} | null | undefined;
                const raw = completion?.choices?.[0]?.message?.content ?? "";
                // Tolerate markdown fences around the JSON.
                const jsonText = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
                const start = jsonText.indexOf("{");
                const end = jsonText.lastIndexOf("}");
                if (start >= 0 && end > start) {
                    const parsed = JSON.parse(jsonText.slice(start, end + 1)) as {
                        reasons?: Array<{function?: string; line?: number; branchLine?: number; reason?: string}>;
                    };
                    // Merge: a matching (function, branchLine) pair replaces the
                    // static reason; everything unmatched keeps its static text.
                    // A reason that drifts into a RUNTIME claim ("likely never
                    // executed" and friends) is REJECTED — the static engine
                    // cannot know runtime behavior, so the enrichment must
                    // not either; the row keeps its honest static reason.
                    const RUNTIME_CLAIM_RE = /\b(?:never\s+execut|not\s+execut|execut\w*\s+at\s+runtime|likely\s+never\s+run|dead\s+code|is\s+never\s+called\s+at\s+runtime|never\s+runs?)\b/i;
                    for (const r of parsed.reasons ?? []) {
                        if (typeof r.reason !== "string" || r.reason.trim().length === 0) continue;
                        if (RUNTIME_CLAIM_RE.test(r.reason)) continue;
                        if (typeof r.function !== "string" || typeof r.branchLine !== "number") continue;
                        const fn = prediction.functions.find((f) => f.function === r.function && f.line === r.line);
                        const branch = fn?.untestedBranches.find((b) => b.line === r.branchLine);
                        if (branch) {
                            branch.reason = r.reason.trim().slice(0, 200);
                            enriched = true;
                        }
                    }
                }
            } catch (err) {
                // Enrichment failure NEVER fails the static result.
                enrichmentError = (err as Error).message;
            }
        }
    }
    return NextResponse.json({ok: true, prediction, testFiles, enriched, ...(enrichmentError ? {enrichmentError} : {})});
}
