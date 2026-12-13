/**
 * Breakpoint-list helpers for the code viewer's debugger gutter
 * (src/components/code-viewer.tsx) and the debugger panel — the
 * canonical normalization both sides share.
 *
 * Zero React, zero DOM (see __tests__/breakpoint-list.test.ts).
 */

/** The breakpoint strip's width in the EDIT-mode line-number gutter —
 *  exactly the gutter's 12px paddingLeft (the reserved zone LEFT of
 *  the digits; nothing else renders there). Clicks with x > this
 *  never toggle (the digits themselves stay clickable-clean). */
export const EDIT_GUTTER_BREAKPOINT_PX = 12;

/** The breakpoint strip's width in VIEW mode — the very left edge of
 *  the fold-gutter padding. Chevron BUTTONS sit on top of this zone
 *  on symbol lines and stop propagation, so they never lose clicks to
 *  the breakpoint toggle; the strip is only ACTIVE when a reserved
 *  gutter exists at all (codeFolding or the blame gutter reserves the
 *  space). */
export const VIEW_GUTTER_BREAKPOINT_PX = 10;

/**
 * Normalize a breakpoint list into the canonical form the editor +
 * debugger share: unique positive integers, ascending.
 */
export function sanitizeBreakpointList(list?: readonly number[] | null): number[] {
    if (!Array.isArray(list)) return [];
    return [...new Set(list.filter((n) => Number.isInteger(n) && n > 0))].sort(
        (a, b) => a - b
    );
}

/**
 * Content-comparison key for the breakpoints prop — two lists with
 * the same lines must NOT re-seed the internal state (a parent that
 * re-renders with an identical inline array would otherwise fight the
 * gutter's internal toggles).
 */
export function breakpointListKey(list?: readonly number[] | null): string {
    return sanitizeBreakpointList(list).join(",");
}


/* ── Conditional breakpoints + logpoints (DAP-parity) ───────────────
 * A breakpoint spec is a line plus OPTIONAL extras: a `condition`
 * (pdb only stops when it evaluates truthy — set via `b file:line, cond`)
 * and a `logMessage` (a LOGPOINT: the route prints the interpolated
 * message and auto-continues; the program never visibly stops).
 * All helpers are pure and unit-tested (breakpoint-list.test.ts). */

/** One enriched breakpoint. */
export interface DebugBreakpointSpec {
    line: number;
    /** pdb break CONDITION — evaluated at hit time; falsy auto-continues. */
    condition?: string;
    /** Logpoint template — `{expr}` spans evaluate in the stopped frame. */
    logMessage?: string;
}

/** Max accepted condition / log-template length (the pdb pipe is
 *  line-oriented; a longer text would still work but a runaway paste
 *  should not become a debugger command). */
export const BREAKPOINT_EXTRA_MAX = 200;

/** Single-line, length-capped condition — strips newlines (the `b`
 *  command is one line; a newline would inject a second pdb command)
 *  and trims. "" when nothing usable remains. */
export function sanitizeBreakpointCondition(text: unknown): string {
    if (typeof text !== "string") return "";
    const oneLine = text.replace(/[\r\n]+/g, " ").trim();
    return oneLine.slice(0, BREAKPOINT_EXTRA_MAX);
}

/** Same single-line cap for log templates. */
export function sanitizeLogMessage(text: unknown): string {
    return sanitizeBreakpointCondition(text);
}

/** The pdb `b` command for one spec: `b <absPath>:<line>` or, with a
 *  condition, `b <absPath>:<line>, <cond>` (pdb treats everything after
 *  the first comma as the condition expression). */
export function pdbBreakpointCommand(absPath: string, spec: DebugBreakpointSpec): string {
    const base = `b ${absPath}:${spec.line}`;
    const cond = sanitizeBreakpointCondition(spec.condition);
    return cond ? `${base}, ${cond}` : base;
}

/** Normalize the /api/debug body's breakpoints field: accepts the
 *  legacy plain-number form AND the enriched object form. Ascending by
 *  line, one spec per line (an object wins over a bare number for the
 *  same line — the object carries the extras). */
export function normalizeDebugBreakpointInput(input: unknown): DebugBreakpointSpec[] {
    if (!Array.isArray(input)) return [];
    const byLine = new Map<number, DebugBreakpointSpec>();
    for (const item of input) {
        if (typeof item === "number" && Number.isInteger(item) && item > 0) {
            if (!byLine.has(item)) byLine.set(item, {line: item});
            continue;
        }
        if (item && typeof item === "object") {
            const o = item as { line?: unknown; condition?: unknown; logMessage?: unknown };
            const line = o.line;
            if (typeof line === "number" && Number.isInteger(line) && line > 0) {
                byLine.set(line, {
                    line,
                    ...((condition) => (condition ? {condition} : {}))(sanitizeBreakpointCondition(o.condition)),
                    ...((logMessage) => (logMessage ? {logMessage} : {}))(sanitizeLogMessage(o.logMessage)),
                });
            }
        }
    }
    return [...byLine.values()].sort((a, b) => a.line - b.line);
}

/** One parsed segment of a log template. */
export type LogTemplateSegment = { kind: "literal"; text: string } | { kind: "expr"; expr: string };

/** Split a log template into literal / {expr} segments. `{{` and `}}`
 *  escape to a literal brace. An unterminated `{` stays literal. */
export function parseLogTemplate(template: string): LogTemplateSegment[] {
    const out: LogTemplateSegment[] = [];
    let literal = "";
    let i = 0;
    while (i < template.length) {
        const ch = template[i];
        if (ch === "{" && template[i + 1] === "{") {
            literal += "{";
            i += 2;
            continue;
        }
        if (ch === "}" && template[i + 1] === "}") {
            literal += "}";
            i += 2;
            continue;
        }
        if (ch === "{") {
            const end = template.indexOf("}", i + 1);
            if (end > i + 1) {
                if (literal) { out.push({kind: "literal", text: literal}); literal = ""; }
                out.push({kind: "expr", expr: template.slice(i + 1, end).trim()});
                i = end + 1;
                continue;
            }
            // Lone "{" — literal.
        }
        literal += ch;
        i += 1;
    }
    if (literal) out.push({kind: "literal", text: literal});
    return out;
}

/** Render a template given an expr→value resolver map (missing/failed
 *  expressions render as `<expr failed>` — VS Code parity). */
export function renderLogTemplate(
    segments: readonly LogTemplateSegment[],
    values: ReadonlyMap<string, string>
): string {
    return segments
        .map((s) => (s.kind === "literal" ? s.text : values.get(s.expr) ?? `<${s.expr} failed>`))
        .join("");
}

/** The distinct expressions a template needs evaluated. */
export function logTemplateExpressions(segments: readonly LogTemplateSegment[]): string[] {
    const seen = new Set<string>();
    for (const s of segments) if (s.kind === "expr" && s.expr) seen.add(s.expr);
    return [...seen];
}

/* ── Breakpoint-set error attribution (#13) ─────────────────────── */

/**
 * Parse a `b <path>:<line>[, <cond>]` command's pdb response for a
 * FAILURE marker. pdb echoes errors as lines starting with `***`
 * (e.g. `*** Cannot set breakpoint at /p/s.py:900 (Line 900 is not a
 * valid line of code …)` or `*** Bad condition: x >`); some builds
 * also print "Breakpoint not set" variants without the prefix. Returns
 * the first error message (prefix stripped, trimmed) or null when the
 * command succeeded (`Breakpoint N at <path>:<line>`).
 *
 * Pure — unit-tested in breakpoint-list.test.ts.
 */
export function parsePdbBreakpointError(response: string): string | null {
    if (typeof response !== "string" || response === "") return null;
    for (const rawLine of response.split("\n")) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith("***")) {
            const msg = line.replace(/^\*+\s*/, "").trim();
            if (msg) return msg;
            continue;
        }
        // Defensive net for builds/messages without the *** prefix.
        if (/^breakpoint\s+not\s+set\b/i.test(line)) {
            return line;
        }
    }
    return null;
}

/* ── Copy / export / import of breakpoint lists (#18) ───────────── */

/** The JSON export/import document for a file's breakpoint list. */
export interface DebugBreakpointsExport {
    /** Display file name (informational on import — entries without a
     *  `file`, or whose `file` equals the target, merge into it). */
    file: string;
    breakpoints: DebugBreakpointSpec[];
}

/** One import entry — a spec plus an OPTIONAL file filter. */
export interface DebugBreakpointImportEntry extends DebugBreakpointSpec {
    file?: string;
}

/** The JSON payload shape shared by Copy (the trailing JSON block) and
 *  Export (praxam-breakpoints.json). */
export function buildBreakpointsExport(
    fileName: string,
    specs: readonly DebugBreakpointSpec[]
): DebugBreakpointsExport {
    return {
        file: fileName,
        breakpoints: [...specs].sort((a, b) => a.line - b.line),
    };
}

/** The human-readable block Copy puts above the JSON — one line per
 *  breakpoint: `L<line>` plus `condition: …` / `log: …` when set. */
export function formatBreakpointsText(fileName: string, specs: readonly DebugBreakpointSpec[]): string {
    if (specs.length === 0) return `# Praxam breakpoints — ${fileName}\n(none)`;
    const rows = specs
        .slice()
        .sort((a, b) => a.line - b.line)
        .map((s) => {
            const parts = [`L${s.line}`];
            if (s.condition) parts.push(`condition: ${s.condition}`);
            if (s.logMessage) parts.push(`log: ${s.logMessage}`);
            return parts.join("  ");
        });
    return `# Praxam breakpoints — ${fileName}\n${rows.join("\n")}`;
}

/** Parse an import payload (a DebugBreakpointsExport object or a bare
 *  spec array). Entries are validated + sanitized; junk is dropped.
 *  Returns null when the text is not valid JSON or has no usable
 *  `breakpoints`/array field — the caller surfaces its own error. */
export function parseBreakpointImportText(text: string): DebugBreakpointImportEntry[] | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return null;
    }
    const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object" &&
          Array.isArray((parsed as {breakpoints?: unknown}).breakpoints)
            ? (parsed as {breakpoints: unknown[]}).breakpoints
            : null;
    if (!list) return null;
    const out: DebugBreakpointImportEntry[] = [];
    for (const raw of list) {
        if (!raw || typeof raw !== "object") continue;
        const o = raw as {file?: unknown; line?: unknown; condition?: unknown; logMessage?: unknown};
        if (typeof o.line !== "number" || !Number.isInteger(o.line) || o.line <= 0) continue;
        const entry: DebugBreakpointImportEntry = {line: o.line};
        if (typeof o.file === "string" && o.file.length > 0 && o.file.length <= 200) entry.file = o.file;
        const condition = sanitizeBreakpointCondition(o.condition);
        if (condition) entry.condition = condition;
        const logMessage = sanitizeLogMessage(o.logMessage);
        if (logMessage) entry.logMessage = logMessage;
        out.push(entry);
    }
    return out;
}

/**
 * Merge import entries into an existing spec list. Only entries whose
 * `file` is absent or matches `fileName` merge (an export from another
 * file is data for THAT file); an entry at an existing line REPLACES
 * that line's spec (the import is explicit user intent), new lines are
 * appended. Returns the merged, ascending list plus the number of
 * entries that merged.
 */
export function mergeBreakpointImports(
    fileName: string,
    current: readonly DebugBreakpointSpec[],
    entries: readonly DebugBreakpointImportEntry[]
): {specs: DebugBreakpointSpec[]; merged: number} {
    const byLine = new Map<number, DebugBreakpointSpec>();
    for (const s of current) byLine.set(s.line, s);
    let merged = 0;
    for (const e of entries) {
        if (e.file !== undefined && e.file !== fileName) continue;
        const spec: DebugBreakpointSpec = {line: e.line};
        if (e.condition) spec.condition = e.condition;
        if (e.logMessage) spec.logMessage = e.logMessage;
        byLine.set(e.line, spec);
        merged += 1;
    }
    return {specs: [...byLine.values()].sort((a, b) => a.line - b.line), merged};
}

