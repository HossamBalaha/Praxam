/**
 * code-smells.ts — a PURE, heuristic code-smell detector (no parser,
 * no AST, no imports beyond the language of the source text itself).
 *
 * DetectCodeSmells(source, opts?) scans one buffer and reports the
 * five smell kinds the Code Smell Detector dialog renders:
 *
 *   · god-file        — more than 1000 lines in the file;
 *   · long-function   — a TOP-LEVEL def/function whose body spans more
 *                       than 80 lines (indentation-based for Python,
 *                       brace-matching for JS-like sources);
 *   · deep-nesting    — any line nested deeper than 4 levels (Python
 *                       indent columns / JS-like open braces);
 *   · long-param-list — a def/function taking more than 6 positional
 *                       parameters;
 *   · magic-number    — a numeric literal at or above 1000, or one
 *                       repeated identically 3+ times (0/1/2/10/100 are
 *                       never reported — they are idiomatic counts).
 *
 * Comment and string contents are skipped BEST-EFFORT by a small quote
 * state machine (single/double/triple-quoted Python strings, JS string
 * and template literals, hash, slash-slash and block comments) that masks
 * them to spaces BEFORE any heuristic reads the line — column offsets
 * and newline positions are preserved so line numbers stay exact.
 *
 * Heuristics by design: cheap, side-effect-free and deterministic; a
 * real language server (pyright) remains the source of truth for types.
 */

/** One detected smell. `line` is 1-based (the editor's jump-to-line space). */
export interface CodeSmell {
    kind: "long-function" | "deep-nesting" | "magic-number" | "long-param-list" | "god-file";
    line: number;
    /** The short machine-facing proof (the literal, the indent depth…) shown as the row's badge text. */
    evidence: string;
    /** The human sentence explaining the smell. */
    detail: string;
}

/** Detection options. */
export interface DetectCodeSmellsOptions {
    /** Language id ("python" default). JS-like ids ("javascript",
     *  "typescript", "jsx", "tsx"…) switch to the brace heuristics. */
    language?: string;
}

/* ── thresholds (exported for tests / future settings rows) ────────── */

/** Lines beyond which the whole file smells god-like. */
export const GOD_FILE_LINES = 1000;
/** Body lines beyond which a top-level function smells long. */
export const LONG_FUNCTION_LINES = 80;
/** Indent/brace levels beyond which a line smells deeply nested. */
export const DEEP_NESTING_LEVELS = 4;
/** Positional parameters beyond which a signature smells long. */
export const LONG_PARAM_LIST_COUNT = 6;
/** A literal at or above this value is a magic number on its own. */
export const MAGIC_NUMBER_BIG = 1000;
/** Identical literals repeated at least this often smell magic. */
export const MAGIC_NUMBER_REPEATS = 3;
/** Literals never reported however often they repeat. */
export const MAGIC_NUMBER_EXEMPT = new Set(["0", "1", "2", "10", "100"]);

/** The severity order the dialog sorts rows by (lower = more severe). */
const SEVERITY_ORDER: Record<CodeSmell["kind"], number> = {
    "god-file": 0,
    "long-function": 1,
    "deep-nesting": 2,
    "long-param-list": 3,
    "magic-number": 4,
};

/** Severity rank of a smell kind (0 = god-file … 4 = magic-number). */
export function codeSmellSeverityRank(kind: CodeSmell["kind"]): number {
    return SEVERITY_ORDER[kind];
}

/** Row comparator for the dialog: severity ascending, then line ascending. */
export function CompareCodeSmells(a: CodeSmell, b: CodeSmell): number {
    const rank = SEVERITY_ORDER[a.kind] - SEVERITY_ORDER[b.kind];
    return rank !== 0 ? rank : a.line - b.line;
}

/* ── language shape ─────────────────────────────────────────────────── */

/** True for the JS-like language ids (brace + // comment heuristics). */
export function isJsLikeLanguage(language?: string): boolean {
    const l = (language ?? "").toLowerCase();
    return l === "javascript" || l === "js" || l === "jsx" ||
        l === "typescript" || l === "ts" || l === "tsx" ||
        l === "javascriptreact" || l === "typescriptreact";
}

/* ── comment/string masking (best-effort state machine) ────────────── */

/**
 * Mask every comment and string literal in the source to SPACES while
 * preserving length and newline positions, so line numbers and column
 * offsets survive intact. Single quotes may not span lines (best-effort
 * end-of-line termination); triple-quoted strings, template literals
 * and block comments may.
 *
 * Exported (as maskNonCodeForScan) for the OTHER pure scanners that
 * need the same best-effort comment/string blindness — the static
 * coverage predictor (lib/coverage-predictor.ts) masks both the source
 * and the test files so structure keywords inside docstrings never
 * read as code.
 */
export function maskNonCodeForScan(source: string, jsLike: boolean): string {
    const out = source.split("");
    const blank = (idx: number) => {
        if (out[idx] !== "\n") out[idx] = " ";
    };
    let i = 0;
    let lineComment = false;
    let blockComment = false;
    // The ACTIVE string delimiter (a 1-char quote, a 3-char triple quote
    // or a 1-char backtick) — null outside strings.
    let delim: string | null = null;
    const n = source.length;
    while (i < n) {
        const ch = source[i];
        const next = i + 1 < n ? source[i + 1] : "";
        if (lineComment) {
            if (ch === "\n") {
                lineComment = false;
            } else {
                blank(i);
            }
            i++;
            continue;
        }
        if (blockComment) {
            if (ch === "*" && next === "/") {
                blank(i);
                blank(i + 1);
                i += 2;
                blockComment = false;
                continue;
            }
            blank(i);
            i++;
            continue;
        }
        if (delim !== null) {
            if (ch === "\\") {
                // Escape — mask the backslash and the escaped char.
                blank(i);
                blank(i + 1);
                i += 2;
                continue;
            }
            if (delim.length === 3 && source.startsWith(delim, i)) {
                blank(i);
                blank(i + 1);
                blank(i + 2);
                i += 3;
                delim = null;
                continue;
            }
            if (delim.length === 1 && ch === delim) {
                blank(i);
                delim = null;
                i++;
                continue;
            }
            if (ch === "\n" && delim.length === 1) {
                // Unterminated single-line string — end it at the newline.
                delim = null;
                i++;
                continue;
            }
            blank(i);
            i++;
            continue;
        }
        // Outside comments and strings — delimiters start regions.
        if (jsLike) {
            if (ch === "/" && next === "/") {
                blank(i);
                blank(i + 1);
                i += 2;
                lineComment = true;
                continue;
            }
            if (ch === "/" && next === "*") {
                blank(i);
                blank(i + 1);
                i += 2;
                blockComment = true;
                continue;
            }
            if (ch === '"' || ch === "'" || ch === "`") {
                blank(i);
                delim = ch;
                i++;
                continue;
            }
        } else {
            if (ch === "#") {
                blank(i);
                lineComment = true;
                i++;
                continue;
            }
            if (ch === '"') {
                if (source.startsWith('"""', i)) {
                    blank(i);
                    blank(i + 1);
                    blank(i + 2);
                    delim = '"""';
                    i += 3;
                    continue;
                }
                blank(i);
                delim = '"';
                i++;
                continue;
            }
            if (ch === "'") {
                if (source.startsWith("'''", i)) {
                    blank(i);
                    blank(i + 1);
                    blank(i + 2);
                    delim = "'''";
                    i += 3;
                    continue;
                }
                blank(i);
                delim = "'";
                i++;
                continue;
            }
        }
        i++;
    }
    return out.join("");
}

/* ── small shared helpers ───────────────────────────────────────────── */

/** Leading-indent columns of a masked line (a tab counts as 4). */
function indentColumns(line: string): number {
    let cols = 0;
    for (let i = 0; i < line.length; i++) {
        const ch = line.charCodeAt(i);
        if (ch === 32) cols += 1;
        else if (ch === 9) cols += 4;
        else break;
    }
    return cols;
}

/** True when the masked line is blank or whitespace-only. */
function isBlankLine(line: string): boolean {
    return line.trim().length === 0;
}

/* ── the detector ───────────────────────────────────────────────────── */

/** Detect the heuristically-visible code smells in one source buffer. */
export function DetectCodeSmells(source: string, opts?: DetectCodeSmellsOptions): CodeSmell[] {
    if (typeof source !== "string" || source.length === 0) return [];
    const jsLike = isJsLikeLanguage(opts?.language);
    const lines = maskNonCodeForScan(source, jsLike).split("\n");
    const smells: CodeSmell[] = [];

    /* ── god-file ──────────────────────────────────────────────────── */
    // Same line-count convention the gutter and the minimap cap use
    // (text.split("\n") — a trailing newline yields a final empty line).
    if (lines.length > GOD_FILE_LINES) {
        smells.push({
            kind: "god-file",
            line: 1,
            evidence: `${lines.length.toLocaleString()} lines`,
            detail: `The file has ${lines.length.toLocaleString()} lines — beyond the ${GOD_FILE_LINES.toLocaleString()}-line god-file threshold. Consider splitting it into modules.`,
        });
    }

    /* ── signatures: def / function sites + their parameter lists ──── */
    interface SignatureSite {
        lineIdx: number;
        /** True when the def sits at column 0 (the top-level body rule). */
        topLevel: boolean;
    }

    const signatures: SignatureSite[] = [];
    if (!jsLike) {
        for (let i = 0; i < lines.length; i++) {
            const code = lines[i];
            // A def at ANY indent (the param rule); the body rule below
            // only fires for column-0 defs.
            if (/^\s*(?:async\s+)?def\s+\w/.test(code)) {
                signatures.push({lineIdx: i, topLevel: indentColumns(code) === 0});
            }
        }
    } else {
        for (let i = 0; i < lines.length; i++) {
            const code = lines[i];
            // function declarations / expressions at any indent (arrow
            // functions are skipped — the heuristic stays conservative).
            if (/\bfunction\b/.test(code)) {
                signatures.push({
                    lineIdx: i,
                    topLevel: /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\b/.test(code),
                });
            }
        }
    }

    /** Extract the first paren group starting at/after column `fromCol`
     *  on `fromLine`, continuing across lines until the parens balance.
     *  Returns the top-level comma entries and the line the group ends
     *  on. Nested groups (default values, type hints) stay inside their
     *  entry — only depth-1 commas split parameters. */
    const parenEntries = (fromLine: number, fromCol: number): {entries: string[]; lastLine: number} | null => {
        // Locate the opening paren (within a few lines — a signature
        // cannot drift far from its keyword).
        let li = fromLine;
        let open = -1;
        while (li < lines.length && li <= fromLine + 3) {
            open = lines[li].indexOf("(", li === fromLine ? fromCol : 0);
            if (open >= 0) break;
            li++;
        }
        if (open < 0 || li >= lines.length) return null;
        let depth = 0;
        const entries: string[] = [];
        let current = "";
        let endLine = -1;
        let done = false;
        for (let i = li; i < lines.length && !done; i++) {
            const text = lines[i];
            for (let c = (i === li ? open : 0); c < text.length; c++) {
                const ch = text[c];
                if (ch === "(") {
                    depth++;
                    if (depth === 1) continue;
                } else if (ch === ")") {
                    depth--;
                    if (depth === 0) {
                        entries.push(current);
                        endLine = i;
                        done = true;
                        break;
                    }
                }
                if (done) break;
                if (ch === "," && depth === 1) {
                    entries.push(current);
                    current = "";
                    continue;
                }
                if (depth >= 1) current += ch;
            }
            // A parameter list wrapping to the next line keeps going.
        }
        if (endLine < 0) return null;
        return {entries, lastLine: endLine};
    };

    /* ── long-param-list ──────────────────────────────────────────── */
    for (const sig of signatures) {
        const extracted = parenEntries(sig.lineIdx, 0);
        if (!extracted) continue;
        // Positional parameters: skip self/cls (Python methods), the
        // *args / **kwargs variadics and defaulted-or-not keyword-only
        // markers — everything else a caller must pass positionally.
        const positional = extracted.entries
            .map((e) => e.trim())
            .filter((e) => e.length > 0)
            .filter((e) => e !== "self" && e !== "cls")
            .filter((e) => !e.startsWith("*"));
        if (positional.length > LONG_PARAM_LIST_COUNT) {
            smells.push({
                kind: "long-param-list",
                line: sig.lineIdx + 1,
                evidence: `${positional.length} params`,
                detail: `The function takes ${positional.length} positional parameters — beyond the ${LONG_PARAM_LIST_COUNT}-parameter threshold. Consider bundling them into a dataclass/options object.`,
            });
        }
    }

    /* ── long-function (top-level bodies only) ─────────────────────── */
    for (const sig of signatures) {
        if (!sig.topLevel) continue;
        let bodyLines = 0;
        if (!jsLike) {
            // Indentation estimate: the body runs until the first
            // non-blank line at (or left of) the def's own column 0 —
            // i.e. until the next top-level statement.
            for (let i = sig.lineIdx + 1; i < lines.length; i++) {
                if (isBlankLine(lines[i])) {
                    bodyLines++;
                    continue;
                }
                if (indentColumns(lines[i]) === 0) break;
                bodyLines++;
            }
        } else {
            // Brace estimate: from the function's first open brace to its
            // matching close brace, line count inclusive.
            const lineText = lines[sig.lineIdx];
            const braceAt = lineText.indexOf("{");
            if (braceAt >= 0) {
                let depth = 0;
                let closed = false;
                let last = sig.lineIdx;
                for (let i = sig.lineIdx; i < lines.length && !closed; i++) {
                    const text = lines[i];
                    for (let c = (i === sig.lineIdx ? braceAt : 0); c < text.length; c++) {
                        if (text[c] === "{") depth++;
                        else if (text[c] === "}") {
                            depth--;
                            if (depth === 0) {
                                closed = true;
                                last = i;
                                break;
                            }
                        }
                    }
                }
                bodyLines = closed ? last - sig.lineIdx + 1 : 0;
            }
        }
        if (bodyLines > LONG_FUNCTION_LINES) {
            const name = extractFunctionName(lines[sig.lineIdx], jsLike);
            smells.push({
                kind: "long-function",
                line: sig.lineIdx + 1,
                evidence: `${bodyLines} lines`,
                detail: `Top-level ${jsLike ? "function" : "def"} ${name || "(anonymous)"} spans ${bodyLines} body lines — beyond the ${LONG_FUNCTION_LINES}-line threshold. Extract cohesive parts into helpers.`,
            });
        }
    }

    /* ── deep-nesting ──────────────────────────────────────────────── */
    // Consecutive over-deep lines collapse into ONE smell at the run's
    // first line (a whole nested block reads as one finding, not one
    // per line).
    {
        let runStart = -1;
        let runDepth = 0;
        const flushRun = (endIdx: number) => {
            if (runStart < 0) return;
            smells.push({
                kind: "deep-nesting",
                line: runStart + 1,
                evidence: `depth ${runDepth}`,
                detail: `Code nested ${runDepth} levels deep${runStart !== endIdx ? ` (lines ${runStart + 1}–${endIdx + 1})` : ""} — beyond the ${DEEP_NESTING_LEVELS}-level threshold. Flatten with early returns or guard clauses.`,
            });
            runStart = -1;
            runDepth = 0;
        };
        let braceDepth = 0;
        for (let i = 0; i < lines.length; i++) {
            const code = lines[i];
            if (!jsLike) {
                if (isBlankLine(code)) continue;
                const depth = Math.floor(indentColumns(code) / 4);
                if (depth > DEEP_NESTING_LEVELS) {
                    if (runStart < 0) {
                        runStart = i;
                        runDepth = depth;
                    }
                    continue;
                }
                flushRun(i - 1);
            } else {
                // The line's max brace depth (open braces on the line
                // count toward the nesting it introduces).
                let maxDepth = braceDepth;
                for (const ch of code) {
                    if (ch === "{") maxDepth = Math.max(maxDepth, ++braceDepth);
                    else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
                }
                if (isBlankLine(code)) continue;
                if (maxDepth > DEEP_NESTING_LEVELS) {
                    if (runStart < 0) {
                        runStart = i;
                        runDepth = maxDepth;
                    }
                    continue;
                }
                flushRun(i - 1);
            }
        }
        flushRun(lines.length - 1);
    }

    /* ── magic-number ───────────────────────────────────────────────── */
    {
        // Distinct literal → occurrences (first line + count).
        const seen = new Map<string, {count: number; firstLine: number}>();
        const numberRe = /(?<![\w.$])(\d[\d_]*(?:\.\d+)?)(?![\w.])/g;
        for (let i = 0; i < lines.length; i++) {
            for (const m of lines[i].matchAll(numberRe)) {
                const literal = m[1];
                const prev = seen.get(literal);
                if (prev) {
                    prev.count += 1;
                } else {
                    seen.set(literal, {count: 1, firstLine: i});
                }
            }
        }
        const byFirstLine = [...seen.entries()].sort((a, b) => a[1].firstLine - b[1].firstLine);
        for (const [literal, info] of byFirstLine) {
            if (MAGIC_NUMBER_EXEMPT.has(literal)) continue;
            const value = Number(literal.replace(/_/g, ""));
            if (!Number.isFinite(value)) continue;
            if (value >= MAGIC_NUMBER_BIG) {
                smells.push({
                    kind: "magic-number",
                    line: info.firstLine + 1,
                    evidence: literal,
                    detail: `The literal ${literal} is at or above the ${MAGIC_NUMBER_BIG.toLocaleString()} magic-number threshold (${info.count} occurrence${info.count === 1 ? "" : "s"}). Name it as a constant.`,
                });
            } else if (info.count >= MAGIC_NUMBER_REPEATS) {
                smells.push({
                    kind: "magic-number",
                    line: info.firstLine + 1,
                    evidence: `${literal} ×${info.count}`,
                    detail: `The literal ${literal} repeats ${info.count} times — repeated raw values are magic numbers. Hoist it into one named constant.`,
                });
            }
        }
    }

    return smells;
}

/** Best-effort function-name extraction off a masked signature line. */
function extractFunctionName(maskedLine: string, jsLike: boolean): string {
    if (!jsLike) {
        const m = /(?:async\s+)?def\s+(\w+)/.exec(maskedLine);
        return m ? m[1] : "";
    }
    const m = /function\s*(?:\*)?\s*(\w+)?/.exec(maskedLine) ?? /(\w+)\s*=\s*(?:async\s+)?\(?/.exec(maskedLine);
    return m && m[1] ? m[1] : "";
}

/* ── the AI refactor Preview & apply flow (pure helpers) ─────────── */

/** How many source lines the refactor region spans around the smell's
 *  line — the same radius the chat prompt's excerpt uses. */
export const SMELL_REGION_RADIUS_LINES = 8;

/** The fence language for a prompt's code block, derived from the
 *  detector's language id (JS-like ids fence as javascript). */
export function smellFenceLanguage(language?: string): string {
    const l = (language ?? "python").toLowerCase();
    return l === "python" ? "python" : "javascript";
}

/** The 1-based INCLUSIVE line range of the smell's refactor region,
 *  clipped to the buffer's bounds — the lines the Preview & apply
 *  flow asks the AI to rewrite (and the exact range Apply splices). */
export function smellRegionRange(
    source: string,
    line: number,
    radius: number = SMELL_REGION_RADIUS_LINES
): {first: number; last: number} {
    const lines = source.split("\n");
    const last = Math.min(lines.length, Math.max(1, line + radius));
    // Clamp the first into the (already clipped) last so a smell line
    // beyond the buffer can never produce an inverted range.
    const first = Math.min(Math.max(1, line - radius), last);
    return {first, last};
}

/** The RAW text of a 1-based inclusive line range (no line numbers) —
 *  the "before" side of the preview diff. */
export function extractSmellRegion(source: string, firstLine: number, lastLine: number): string {
    const lines = source.split("\n");
    const from = Math.max(1, firstLine) - 1;
    const to = Math.min(lines.length, Math.max(1, lastLine));
    return lines.slice(from, to).join("\n");
}

/** Splice a replacement over a 1-based INCLUSIVE line range — the
 *  pure Apply half: returns the NEW full source with lines
 *  firstLine..lastLine replaced by `replacement`. Clipped to the
 *  buffer's bounds so a stale range can never grow the file. */
export function applyRegionRefactor(
    source: string,
    firstLine: number,
    lastLine: number,
    replacement: string
): string {
    const lines = source.split("\n");
    const from = Math.max(1, firstLine) - 1;
    const to = Math.min(lines.length, Math.max(1, lastLine));
    // An empty replacement is a PURE DELETION of the range (no phantom
    // blank line); anything else splices its lines verbatim.
    const replacementLines = replacement === "" ? [] : replacement.split("\n");
    const next = [...lines.slice(0, from), ...replacementLines, ...lines.slice(to)];
    return next.join("\n");
}

/** The direct-call prompt for the Preview & apply flow: unlike
 *  buildSmellRefactorPrompt (which routes to the integrated chat for
 *  a discussion), this asks for the region's REFACTORED CODE ONLY —
 *  the exact replacement for the excerpted lines — in a single fence,
 *  so the preview can diff it 1:1 against the region and Apply can
 *  splice it in verbatim. Pure. */
export function buildSmellRegionRefactorPrompt(
    smell: CodeSmell,
    fileName: string | undefined,
    source: string,
    language?: string
): string {
    const {first, last} = smellRegionRange(source, smell.line);
    const lines = source.split("\n");
    const rows: string[] = [];
    for (let i = first; i <= last; i++) {
        rows.push(`${String(i).padStart(5, " ")} | ${lines[i - 1] ?? ""}`);
    }
    return [
        `A static code-smell detector flagged a ${smell.kind} in ${fileName ?? "the current file"} at line ${smell.line} (evidence: ${smell.evidence}). ${smell.detail}`,
        "",
        `Refactor the WHOLE region below — lines ${first}–${last} — to remove the smell while keeping the behavior identical.`,
        "",
        "Return ONLY the complete refactored region (the exact replacement for those lines) inside a single markdown code fence: no surrounding prose, no line numbers, no ellipses.",
        "",
        "```" + smellFenceLanguage(language),
        rows.join("\n"),
        "```",
    ].join("\n");
}
