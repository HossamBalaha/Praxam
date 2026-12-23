/**
 * log-analyze.ts — pure heuristics for the Log Analyzer dialog
 * (src/components/log-analyzer-dialog.tsx).
 *
 * NO AI, no network, no DOM — string scanning only, so the summary is
 * instant, works offline, and is unit-testable (see
 * __tests__/log-analyze.test.ts). The dialog calls `analyzeLog` on the
 * (optionally pre-capped) file text and renders the returned summary
 * table + the stacked severity bar; the optional AI "Explain top error"
 * button is a separate, gated add-on that never blocks this pure path.
 *
 * The heuristics, deliberately simple:
 * - error lines:  /\b(ERROR|FATAL|CRITICAL|Traceback|Exception|panic|SEVERE)\b/i
 * - warning lines: /\b(WARN|WARNING)\b/ (case-sensitive — the classic
 *   level tokens are upper-case; lower-case prose stays uncounted)
 * - info lines:   /\b(INFO|Information)\b/i
 * - signatures: strip timestamps, IPs, numbers and quoted strings from an
 *   error line, then group by the first 60 chars of the normalized line
 *   (1-based `firstLine` of the group's first occurrence is kept)
 * - format: plain vs JSON-lines — JSON.parse on up to the first 20
 *   non-empty lines (all parse → "json-lines")
 * - time span: ISO timestamps found on the first + last lines parse as
 *   real dates → { start, end, durationMs }
 */

/** Hard cap on the analyzed text — the FIRST 200k chars (the head of a
 *  log is where the interesting errors live; analyzing 50MB in the
 *  renderer would freeze the UI). */
export const MAX_LOG_CHARS = 200_000;

/** How many characters one CHUNK of the chunked analyzer covers. Chunks
 *  are cut on LINE boundaries near this size, so a line is never split
 *  in half (a split line would produce two partial signatures — the
 *  exact double-count the aggregation must avoid). */
export const LOG_CHUNK_CHARS = 200_000;

/** How many chunks the chunked analyzer runs at most — 50 × 200 KB
 *  gives the "Expanded Log Analyzer Capacity" 10 MB budget (the old
 *  2 MB budget under-reported big production logs; the scan now also
 *  runs inside a Web Worker so the renderer never freezes). */
export const MAX_LOG_CHUNKS = 50;

/** The chunked analyzer's total budget — LOG_CHUNK_CHARS ×
 *  MAX_LOG_CHUNKS (10 MB). Everything past it is reported as unanalyzed
 *  through `truncated` / `originalChars`, never silently dropped. */
export const MAX_LOG_TOTAL_CHARS = LOG_CHUNK_CHARS * MAX_LOG_CHUNKS;

/** Lines the format probe parses before deciding plain vs JSON-lines. */
export const FORMAT_PROBE_LINES = 20;

/** Signatures are the first 60 chars of a normalized error line. */
export const SIGNATURE_CHARS = 60;

/** The top-N error signatures the summary keeps. */
export const TOP_SIGNATURES = 5;

/** Error-level lines (case-insensitive on purpose — "Traceback" and
 *  "panic" arrive in mixed case in real logs). */
export const LOG_ERROR_RE =
    /\b(ERROR|FATAL|CRITICAL|Traceback|Exception|panic|SEVERE)\b/i;

/** Warning-level lines (case-sensitive: WARN / WARNING tokens). */
export const LOG_WARN_RE = /\b(WARN|WARNING)\b/;

/** Info-level lines. */
export const LOG_INFO_RE = /\b(INFO|Information)\b/i;

/** An IPv4 address (stripped before signature grouping). */
const IPV4_RE = /\b\d{1,3}(?:\.\d{1,3}){3}\b/g;

/** One ISO-8601-ish timestamp: 2024-01-02T03:04:05.678Z / 2024-01-02
 *  03:04:05 +0200 / with a space instead of T. */
export const ISO_TIMESTAMP_RE =
    /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/;

/** One grouped error signature. */
export interface LogErrorSignature {
    /** The first 60 chars of the normalized line. */
    signature: string;
    /** How many error lines collapsed into this signature. */
    count: number;
    /** 1-based line number of the first occurrence. */
    firstLine: number;
}

/** The first-vs-last ISO time span, when both parse. */
export interface LogTimeSpan {
    startIso: string;
    endIso: string;
    /** end - start in milliseconds (negative is allowed — clocks skew). */
    durationMs: number;
}

/** "plain" or "json-lines". */
export type LogFormatHint = "plain" | "json-lines";

/** The whole computed summary — everything the dialog renders. */
export interface LogSummary {
    totalLines: number;
    errorCount: number;
    warningCount: number;
    infoCount: number;
    topErrors: LogErrorSignature[];
    format: LogFormatHint;
    timeSpan: LogTimeSpan | null;
    /** True when the input was longer than MAX_LOG_CHARS and only the
     *  head was analyzed (the dialog shows the truncation notice). */
    truncated: boolean;
    /** The input's original length in characters. */
    originalChars: number;
    /** The analyzed slice's length in characters. */
    analyzedChars: number;
}

/** Cap a log text at its first `maxChars` characters. Pure. */
export function capLogText(
    text: string,
    maxChars: number = MAX_LOG_CHARS
): { text: string; truncated: boolean; originalChars: number } {
    const originalChars = typeof text === "string" ? text.length : 0;
    if (originalChars <= maxChars) {
        return {text, truncated: false, originalChars};
    }
    return {text: text.slice(0, maxChars), truncated: true, originalChars};
}

/** Strip the volatile parts of a log line so near-identical errors
 *  collapse into one signature: quoted strings, IPv4 addresses,
 *  timestamps (ISO or clock-only), numbers and hex-ish tokens, then
 *  whitespace collapsing. Pure. */
export function normalizeLogLine(line: string): string {
    return line
        .replace(/"(?:[^"\\]|\\.)*"/g, " ")
        .replace(/'(?:[^'\\]|\\.)*'/g, " ")
        .replace(IPV4_RE, " ")
        .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, " ")
        .replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?\b/g, " ")
        .replace(/\b0x[0-9a-fA-F]+\b/g, " ")
        .replace(/\b[0-9a-fA-F]{8,}\b/g, " ")
        .replace(/\d[\d.,]*\d|\d/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/** The first 60 chars of a normalized line — the signature key. */
function signatureOf(line: string): string {
    const normalized = normalizeLogLine(line);
    return (normalized || line.trim()).slice(0, SIGNATURE_CHARS);
}

/** Extract the first ISO timestamp on a line and verify it parses as a
 *  real date. Returns null when the line has none / the parse is NaN. */
function firstIsoTimestamp(line: string): Date | null {
    const match = ISO_TIMESTAMP_RE.exec(line);
    if (!match) return null;
    // The space-separated form is not valid ISO for Date.parse — swap
    // in the T before parsing so "2024-01-02 03:04:05" parses too.
    const iso = match[0].replace(" ", "T");
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Decide plain vs JSON-lines: JSON.parse the first 20 non-empty lines;
 *  every one of them parsing (as an object) is "json-lines". Pure. */
function detectFormat(lines: string[]): LogFormatHint {
    let tried = 0;
    let parsed = 0;
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        tried++;
        if (tried > FORMAT_PROBE_LINES) break;
        try {
            const value = JSON.parse(trimmed) as unknown;
            if (value && typeof value === "object") parsed++;
        } catch {
            /* one non-JSON line is enough to stay "plain" */
        }
    }
    return tried > 0 && tried === parsed ? "json-lines" : "plain";
}

/** Analyze a log text and return the summary (see LogSummary). The input
 *  is capped at MAX_LOG_CHARS first (see capLogText); the returned
 *  `truncated`/`originalChars`/`analyzedChars` report the cap so the
 *  dialog can show the notice. Pure — no state, no I/O.
 *
 *  For files larger than 200k characters prefer {@link analyzeLogChunked}
 *  / {@link analyzeLogProgressive} — they cover up to
 *  MAX_LOG_TOTAL_CHARS (10 MB) in line-aligned chunks instead of this
 *  single-head cap. */
export function analyzeLog(rawText: string): LogSummary {
    const {text, truncated, originalChars} = capLogText(rawText ?? "");
    const lines = text.split("\n");

    let errorCount = 0;
    let warningCount = 0;
    let infoCount = 0;
    /** signature → {count, firstLine} over ERROR lines only. */
    const groups = new Map<string, { count: number; firstLine: number }>();

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (LOG_ERROR_RE.test(line)) {
            errorCount++;
            const sig = signatureOf(line);
            const existing = groups.get(sig);
            if (existing) {
                existing.count++;
            } else {
                groups.set(sig, {count: 1, firstLine: i + 1});
            }
        }
        if (LOG_WARN_RE.test(line)) warningCount++;
        if (LOG_INFO_RE.test(line)) infoCount++;
    }

    const topErrors = [...groups.entries()]
        .map(([signature, g]) => ({signature, count: g.count, firstLine: g.firstLine}))
        .sort((a, b) => b.count - a.count || a.firstLine - b.firstLine)
        .slice(0, TOP_SIGNATURES);

    // Time span — ISO timestamps on the first + last lines, when both
    // exist and both parse as real dates.
    const firstLine = lines.find((l) => l.trim()) ?? "";
    const lastLine = [...lines].reverse().find((l) => l.trim()) ?? "";
    const start = firstIsoTimestamp(firstLine);
    const end = firstIsoTimestamp(lastLine);
    const timeSpan =
        start && end
            ? {
                startIso: start.toISOString(),
                endIso: end.toISOString(),
                durationMs: end.getTime() - start.getTime(),
            }
            : null;

    return {
        totalLines: lines.length,
        errorCount,
        warningCount,
        infoCount,
        topErrors,
        format: detectFormat(lines),
        timeSpan,
        truncated,
        originalChars,
        analyzedChars: text.length,
    };
}

/* ── CHUNKED ANALYSIS ────────────────────────────────────────────────
 * analyzeLog covers only the first 200k characters. The chunked
 * pipeline below covers up to MAX_LOG_TOTAL_CHARS (10 MB) by cutting the
 * capped text into LINE-ALIGNED chunks of ~LOG_CHUNK_CHARS (a line is
 * never split — a straddling line would match twice and inflate both
 * its signature count and the level counters), scanning each chunk with
 * the SAME pure heuristics, and merging the per-chunk tallies. The
 * merge is what keeps a signature spanning a chunk edge counted ONCE:
 * its line lives wholly in one chunk, and identical lines in DIFFERENT
 * chunks merge by signature with summed counts + the earliest
 * firstLine. The shared merge lives in the LogTallyState helpers below
 * — the synchronous analyzer, the progressive (main-thread) analyzer
 * and the Web Worker (log-analyze-worker.ts) all drive the SAME state
 * machine, so their summaries can never drift. */

/** One chunk of the plan: its text plus the 1-based line number its
 *  first line carries in the ORIGINAL (capped) text. */
export interface LogChunk {
    text: string;
    startLine: number;
}

/** The chunking plan for a log text. */
export interface LogChunkPlan {
    chunks: LogChunk[];
    /** True when the input exceeded the 10 MB budget and only its head
     *  was chunked (the dialog states the covered share honestly). */
    truncated: boolean;
    originalChars: number;
    analyzedChars: number;
    /** The capped text's line count (split("\n") semantics). */
    totalLines: number;
}

/** Cut a log text into line-aligned chunks of at most ~chunkChars
 *  characters, over at most the total budget (chunkChars × maxChunks).
 *  A single line longer than chunkChars becomes its own chunk — the
 *  line-alignment invariant always wins over the size target. Pure. */
export function planLogChunks(
    rawText: string,
    chunkChars: number = LOG_CHUNK_CHARS,
    maxChunks: number = MAX_LOG_CHUNKS
): LogChunkPlan {
    const text = typeof rawText === "string" ? rawText : "";
    const originalChars = text.length;
    const budget = chunkChars * maxChunks;
    const capped = originalChars > budget ? text.slice(0, budget) : text;
    const truncated = capped.length < originalChars;
    const lines = capped.split("\n");
    const chunks: LogChunk[] = [];
    // (startLine bookkeeping: `pendingStart` tracks the 1-based line
    // number of the first line still sitting in the pending buffer.)
    let pending: string[] = [];
    let pendingChars = 0;
    let pendingStart = 1;
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
        const line = lines[lineIndex]!;
        const add = (pending.length === 0 ? 0 : 1) + line.length;
        if (pending.length > 0 && pendingChars + add > chunkChars) {
            chunks.push({text: pending.join("\n"), startLine: pendingStart});
            pending = [line];
            pendingChars = line.length;
            pendingStart = lineIndex + 1;
        } else {
            if (pending.length === 0) pendingStart = lineIndex + 1;
            pending.push(line);
            pendingChars += add;
        }
    }
    if (pending.length > 0) {
        chunks.push({text: pending.join("\n"), startLine: pendingStart});
    }
    return {
        chunks,
        truncated,
        originalChars,
        analyzedChars: capped.length,
        totalLines: lines.length,
    };
}

/** One chunk's pure tally — the same heuristics analyzeLog applies, but
 *  over a slice whose lines start at `startLine` (1-based) of the whole
 *  text, so signature firstLines come out absolute. */
export interface LogChunkTally {
    lineCount: number;
    errorCount: number;
    warningCount: number;
    infoCount: number;
    /** signature → {count, firstLine} over this chunk's ERROR lines. */
    signatures: Map<string, { count: number; firstLine: number }>;
}

/** Scan one chunk with the shared level/signature heuristics. Pure. */
export function scanLogChunk(chunkText: string, startLine: number): LogChunkTally {
    const lines = chunkText.split("\n");
    const tally: LogChunkTally = {
        lineCount: lines.length,
        errorCount: 0,
        warningCount: 0,
        infoCount: 0,
        signatures: new Map(),
    };
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const absolute = startLine + i;
        if (LOG_ERROR_RE.test(line)) {
            tally.errorCount++;
            const sig = signatureOf(line);
            const existing = tally.signatures.get(sig);
            if (existing) {
                existing.count++;
            } else {
                tally.signatures.set(sig, {count: 1, firstLine: absolute});
            }
        }
        if (LOG_WARN_RE.test(line)) tally.warningCount++;
        if (LOG_INFO_RE.test(line)) tally.infoCount++;
    }
    return tally;
}

/** Merge per-chunk tallies into the shared signature map — counts sum
 *  and the EARLIEST firstLine wins, so a signature occurring in several
 *  chunks reports one group with its true total and first occurrence.
 *  Pure (mutates only the passed accumulator). */
export function mergeLogTally(
    into: Map<string, { count: number; firstLine: number }>,
    tally: LogChunkTally
): void {
    for (const [sig, entry] of tally.signatures) {
        const existing = into.get(sig);
        if (existing) {
            existing.count += entry.count;
            existing.firstLine = Math.min(existing.firstLine, entry.firstLine);
        } else {
            into.set(sig, {count: entry.count, firstLine: entry.firstLine});
        }
    }
}

/** The running aggregation state shared by the synchronous chunked
 *  analyzer, the progressive (main-thread) analyzer and the Web Worker
 *  — ONE home for the cross-chunk merge rules (signature groups merge
 *  by earliest firstLine, the format probe keeps the first 20 non-empty
 *  lines, the time span rides the first/last non-empty lines) so the
 *  three drivers can never drift apart. */
export interface LogTallyState {
    errorCount: number;
    warningCount: number;
    infoCount: number;
    /** signature → {count, firstLine} over the ERROR lines seen so far. */
    groups: Map<string, { count: number; firstLine: number }>;
    /** The first FORMAT_PROBE_LINES non-empty lines (format detection). */
    probeLines: string[];
    /** The first and last non-empty lines seen (time-span edges). */
    firstNonEmpty: string | null;
    lastNonEmpty: string | null;
    /** The running sum of scanned chunk characters (progress math). */
    doneChars: number;
    /** The plan the state aggregates over (carries the honest totals). */
    plan: LogChunkPlan;
}

/** Start a fresh accumulator over a chunk plan. Pure. */
export function newLogTallyState(plan: LogChunkPlan): LogTallyState {
    return {
        errorCount: 0,
        warningCount: 0,
        infoCount: 0,
        groups: new Map(),
        probeLines: [],
        firstNonEmpty: null,
        lastNonEmpty: null,
        doneChars: 0,
        plan,
    };
}

/** Scan ONE chunk into the accumulator: level counts, signature merge
 *  (absolute firstLines), format-probe lines and time-span edges. Pure
 *  with respect to everything outside the passed state. */
export function accumulateLogTallyChunk(state: LogTallyState, chunk: LogChunk): void {
    const tally = scanLogChunk(chunk.text, chunk.startLine);
    state.errorCount += tally.errorCount;
    state.warningCount += tally.warningCount;
    state.infoCount += tally.infoCount;
    mergeLogTally(state.groups, tally);
    state.doneChars += chunk.text.length;
    // format probe + time-span edges — walk the chunk's lines only as
    // long as the probe still needs more non-empty lines.
    const lines = chunk.text.split("\n");
    for (const line of lines) {
        if (line.trim().length === 0) continue;
        if (state.firstNonEmpty === null) state.firstNonEmpty = line;
        state.lastNonEmpty = line;
        if (state.probeLines.length < FORMAT_PROBE_LINES) state.probeLines.push(line);
    }
}

/** Assemble the final LogSummary from a fully accumulated state — top
 *  signatures, format hint and ISO time span over the plan's honest
 *  coverage numbers. Pure. */
export function finishLogTally(state: LogTallyState): LogSummary {
    const topErrors = [...state.groups.entries()]
        .map(([signature, g]) => ({signature, count: g.count, firstLine: g.firstLine}))
        .sort((a, b) => b.count - a.count || a.firstLine - b.firstLine)
        .slice(0, TOP_SIGNATURES);
    const start = state.firstNonEmpty !== null ? firstIsoTimestamp(state.firstNonEmpty) : null;
    const end = state.lastNonEmpty !== null ? firstIsoTimestamp(state.lastNonEmpty) : null;
    const timeSpan =
        start && end
            ? {
                startIso: start.toISOString(),
                endIso: end.toISOString(),
                durationMs: end.getTime() - start.getTime(),
            }
            : null;
    return {
        totalLines: state.plan.totalLines,
        errorCount: state.errorCount,
        warningCount: state.warningCount,
        infoCount: state.infoCount,
        topErrors,
        format: detectFormat(state.probeLines),
        timeSpan,
        truncated: state.plan.truncated,
        originalChars: state.plan.originalChars,
        analyzedChars: state.plan.analyzedChars,
    };
}

/** The chunked analyzer — the same LogSummary analyzeLog produces, but
 *  covering up to MAX_LOG_TOTAL_CHARS (10 MB) in line-aligned chunks with
 *  per-signature counts aggregated across chunk boundaries. The chunk
 *  geometry parameters are optional and default to the production
 *  200 KB × 50 (tests shrink them). Pure and synchronous (the dialog
 *  drives the progressive wrapper or the Web Worker for paint between
 *  chunks). */
export function analyzeLogChunked(
    rawText: string,
    chunkChars: number = LOG_CHUNK_CHARS,
    maxChunks: number = MAX_LOG_CHUNKS
): LogSummary {
    const plan = planLogChunks(rawText ?? "", chunkChars, maxChunks);
    const state = newLogTallyState(plan);
    for (const chunk of plan.chunks) {
        accumulateLogTallyChunk(state, chunk);
    }
    return finishLogTally(state);
}

/** Progressive chunk analysis for the UI — the same pure pipeline as
 *  {@link analyzeLogChunked}, but each chunk is scanned in its own
 *  macrotask so the renderer can paint the progress line between
 *  chunks (a 10 MB synchronous pass would freeze the frame for the very
 *  files chunking exists to handle). This is the FALLBACK driver — the
 *  Log Analyzer dialog prefers the Web Worker (log-analyze-worker.ts)
 *  and drops to this path only when Worker construction is unavailable.
 *  `onProgress` receives the 0..1 fraction plus the honest
 *  analyzed/original character counts. */
export async function analyzeLogProgressive(
    rawText: string,
    onProgress?: (progress: {fraction: number; analyzedChars: number; originalChars: number}) => void
): Promise<LogSummary> {
    const plan = planLogChunks(rawText ?? "");
    if (plan.chunks.length === 0) {
        return analyzeLogChunked("");
    }
    const state = newLogTallyState(plan);
    const totalChars = Math.max(1, plan.chunks.reduce((sum, ch) => sum + ch.text.length, 0));
    for (let k = 0; k < plan.chunks.length; k++) {
        const chunk = plan.chunks[k]!;
        // yield to the renderer BEFORE each chunk (chunk 0 included) so
        // the progress line paints before the first heavy scan, not after.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        accumulateLogTallyChunk(state, chunk);
        if (onProgress) {
            const last = k === plan.chunks.length - 1;
            onProgress({
                // chunk texts lose the inter-chunk newlines on join, so the
                // final tick reports the EXACT plan numbers instead of the
                // slightly-under running sum.
                fraction: last ? 1 : Math.min(1, state.doneChars / totalChars),
                analyzedChars: last ? plan.analyzedChars : Math.min(plan.originalChars, state.doneChars),
                originalChars: plan.originalChars,
            });
        }
    }
    return finishLogTally(state);
}

/** Format a duration in ms as a compact human string (d h m s). Pure. */
export function formatDuration(ms: number): string {
    const abs = Math.abs(ms);
    const seconds = Math.floor(abs / 1000);
    const d = Math.floor(seconds / 86_400);
    const h = Math.floor((seconds % 86_400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const sign = ms < 0 ? "-" : "";
    if (d > 0) return `${sign}${d}d ${h}h ${m}m`;
    if (h > 0) return `${sign}${h}h ${m}m ${s}s`;
    if (m > 0) return `${sign}${m}m ${s}s`;
    return `${sign}${(abs / 1000).toFixed(abs < 10_000 ? 2 : 0)}s`;
}

/** Build the Markdown report the dialog's "Copy summary" button puts on
 *  the clipboard. Pure. */
export function markdownLogReport(
    fileName: string,
    summary: LogSummary
): string {
    const lines: string[] = [];
    lines.push(`# Log analysis — ${fileName}`);
    lines.push("");
    if (summary.truncated) {
        const pct = summary.originalChars > 0 ? Math.round((summary.analyzedChars / summary.originalChars) * 100) : 0;
        lines.push(
            `> Note: analyzed the first ${summary.analyzedChars.toLocaleString("en")} of ${summary.originalChars.toLocaleString("en")} characters (${pct}% of the file).`
        );
        lines.push("");
    }
    lines.push("| Metric | Value |");
    lines.push("| --- | --- |");
    lines.push(`| Total lines | ${summary.totalLines.toLocaleString("en")} |`);
    lines.push(`| Errors | ${summary.errorCount.toLocaleString("en")} |`);
    lines.push(`| Warnings | ${summary.warningCount.toLocaleString("en")} |`);
    lines.push(`| Info | ${summary.infoCount.toLocaleString("en")} |`);
    lines.push(`| Format | ${summary.format === "json-lines" ? "JSON lines" : "plain text"} |`);
    if (summary.timeSpan) {
        lines.push(
            `| Time span | ${summary.timeSpan.startIso} → ${summary.timeSpan.endIso} (${formatDuration(summary.timeSpan.durationMs)}) |`
        );
    }
    if (summary.topErrors.length > 0) {
        lines.push("");
        lines.push("## Top error signatures");
        lines.push("");
        lines.push("| # | Count | First line | Signature |");
        lines.push("| --- | --- | --- | --- |");
        summary.topErrors.forEach((sig, i) => {
            lines.push(
                `| ${i + 1} | ${sig.count.toLocaleString("en")} | ${sig.firstLine.toLocaleString("en")} | \`${sig.signature.replace(/\|/g, "\\|")}\` |`
            );
        });
    }
    return lines.join("\n") + "\n";
}
