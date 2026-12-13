/**
 * Pure text/block operations for the code viewer's edit-mode line
 * utilities (src/components/code-viewer.tsx): comment toggling,
 * duplicate / delete / join / split / sort / unique / reverse /
 * shuffle, trailing-whitespace trims, word-range expansion, surround
 * pairs, identifier case conversion, literal find-replace and the
 * caret/offset geometry those commands share.
 *
 * Every function is pure (strings and numbers in and out, zero React,
 * zero DOM) so the textarea callbacks in the component shrink to thin
 * adapters: read the textarea, call one helper, write the result back
 * (see __tests__/editor-block-ops.test.ts).
 */

/** A completed buffer edit: the new content plus the selection the
 *  operation leaves behind. Null = the op changed nothing (the
 *  caller leaves the buffer untouched). */
export interface BlockEdit {
    content: string;
    selStart: number;
    selEnd: number;
}

/** The delimiter pairs "Surround Selection" can wrap around a range. */
export type SurroundKind = "quotes" | "parens" | "brackets" | "braces";

const SURROUND_PAIRS: Record<SurroundKind, [string, string]> = {
    quotes: ['"', '"'],
    parens: ["(", ")"],
    brackets: ["[", "]"],
    braces: ["{", "}"],
};

/** The case styles of Convert Case (the IntelliJ CamelCase plugin /
 *  Sublime Convert Case family). */
export type CaseKind =
    | "upper"
    | "lower"
    | "title"
    | "camel"
    | "pascal"
    | "snake"
    | "kebab"
    | "constant";

/** 0-based line index containing `offset` (the line the caret is on). */
export function lineIndexOfOffset(src: string, offset: number): number {
    return src.slice(0, offset).split("\n").length - 1;
}

/** 1-based line number containing `offset`. */
export function lineNumberAtOffset(src: string, offset: number): number {
    return src.slice(0, offset).split("\n").length;
}

/** Number of "\n" characters before `offset` (a match-list length). */
export function newlineCountBefore(src: string, offset: number): number {
    return src.slice(0, offset).match(/\n/g)?.length ?? 0;
}

/**
 * The buffer offset where line index `lineIdx` starts — join of the
 * preceding lines plus the separating newline (0 for the first line).
 * Shared by every block op that re-selects the spliced region.
 */
export function offsetBeforeLine(lines: string[], lineIdx: number): number {
    return lines.slice(0, lineIdx).join("\n").length + (lineIdx > 0 ? 1 : 0);
}

/**
 * The textarea's estimated scroll position that centers the line
 * `lineNumber` (0-based): the +16 is the textarea's 1rem top inset —
 * without it the target drifts one line high on long files.
 */
export function centeredTextareaScrollTop(
    lineNumber: number,
    lineHeightPx: number,
    clientHeight: number
): number {
    return Math.max(0, 16 + lineNumber * lineHeightPx - clientHeight / 2);
}

/**
 * Indent level for Enter pressed on a BLANK line — the blank line has
 * no indent of its own, so the new line inherits the level of the
 * ENCLOSING block: walk up over the blank run to the nearest
 * non-blank line and read ITS leading-whitespace units (+1 unit when
 * that line opens a block, i.e. a non-comment line ending in `:`).
 *
 * "auto indent issues that when there is a new line it ignores earlier
 * structure … the if came to the beginning of the line; which is not
 * correct! it should understand the whole functions, classes, etc."
 * A blank line created by Auto-indent / Auto-format (both collapse
 * blank lines to fully empty) or by deleting text reads as level 0,
 * so the next Enter used to park the caret at column 0 — inside a
 * function body — and the statement typed there dedented the block.
 *
 * `null` — the current line is NOT blank; the caller keeps its own
 *           (existing) current-line indent math.
 * number — the inherited unit count for the new line.
 */
export function blankLineInheritedIndent(
    buffer: string,
    lineStart: number,
    indentUnit: string
): number | null {
    const unitLen = Math.max(1, indentUnit.length);
    /** Count whole indent units in one line's leading whitespace. */
    const leadUnits = (lead: string): number => {
        let u = 0;
        let j = 0;
        while (j < lead.length) {
            if (lead[j] === "\t") { u++; j++; continue; }
            let run = 0;
            while (j < lead.length && lead[j] === " ") { run++; j++; }
            u += Math.floor(run / unitLen);
        }
        return u;
    };
    // The blank-run walk only fires when the line up to the caret is
    // blank (the caller already knows this, but re-assert here so the
    // helper is safe standalone).
    const current = buffer.slice(lineStart, buffer.indexOf("\n", lineStart) === -1 ? buffer.length : buffer.indexOf("\n", lineStart));
    if (current.trim() !== "") return null;
    // Everything strictly ABOVE the current line (drop its leading \n).
    const above = buffer.slice(0, Math.max(0, lineStart - 1));
    const lines = above.split("\n");
    for (let k = lines.length - 1; k >= 0; k--) {
        const text = lines[k];
        if (text.trim() === "") continue; // still inside the blank run
        const lead = /^[ \t]*/.exec(text)?.[0] ?? "";
        let units = leadUnits(lead);
        // The found line's own SCOPE adjustment rides along — a line
        // that OPENS a block (`:`) puts the blank run one level deeper,
        // a block-EXITING line (return / pass / raise…) means the next
        // statement belongs to the PARENT level, so the new line dedents
        // one unit. Both are the same rules the direct-Enter path applies
        // (enterScopeAdjustment below), so a blank line behaves exactly
        // like typing on the statement line itself.
        units = Math.max(0, units + enterScopeAdjustment(text));
        return units;
    }
    return 0; // nothing above — top of file
}

/* ─── Scope-aware Enter (block exit / bracket continuation) ──────── */

/** String-aware single-line scan: where the `#` comment starts (outside
 *  any string literal; -1 = none) and the NET bracket depth of the code
 *  part (openers minus closers, outside strings). Triple-quoted and
 *  escaped literals are handled; a multi-line string opened on a
 *  PREVIOUS line is a known limitation of any per-line scan (the same
 *  trade-off every helper here makes — the full-document structure is
 *  reindentPython's job). */
function scanLineCode(lineText: string): {commentAt: number; bracketDepth: number} {
    let quote: string | null = null; // "'", '"', "'''", '"""'
    let esc = false;
    let depth = 0;
    for (let i = 0; i < lineText.length; i++) {
        const c = lineText[i];
        if (esc) { esc = false; continue; }
        if (quote) {
            if (c === "\\") { esc = true; continue; }
            if (c === quote[0]) {
                if (quote.length === 3) {
                    if (lineText.slice(i, i + 3) === quote) { i += 2; quote = null; }
                } else {
                    quote = null;
                }
            }
            continue;
        }
        if (c === "\\") { esc = true; continue; }
        if (c === "'" || c === '"') {
            const tri = lineText.slice(i, i + 3);
            if (tri === "'''" || tri === '"""') { quote = tri; i += 2; continue; }
            quote = c;
            continue;
        }
        if (c === "#") return {commentAt: i, bracketDepth: depth};
        if (c === "(" || c === "[" || c === "{") depth++;
        else if (c === ")" || c === "]" || c === "}") depth--;
    }
    return {commentAt: -1, bracketDepth: depth};
}

/** Extra indent units for the line Enter CREATES (negative = dedent):
 *
 *  +1 — the line opens a bracket continuation (`x = foo(`) or a block
 *       (ends in `:`, comment-safe — `x = 1  # note:` no longer indents);
 *  -1 — the line is block-EXITING (`return` / `return x` / `pass` /
 *       `break` / `continue` / `raise …`) so the next statement belongs
 *       one level OUT; or it is a pure CLOSING line (`)`) that ends a
 *       continuation;
 *   0 — keep the current line's level ("i am starting in a new line and
 *       needs a new line" — a plain statement copies its indent).
 *
 *  "when i am in a line and press enter to a new line; detect if this
 *   new line should be indented or not because there are different
 *   scenarios like after return, inside class/if/function etc. that need
 *   indent" — the return/pass/raise dedent was the missing scenario.
 */
export function enterScopeAdjustment(lineText: string): number {
    const {commentAt, bracketDepth} = scanLineCode(lineText);
    const code = (commentAt >= 0 ? lineText.slice(0, commentAt) : lineText).trim();
    if (code === "") return 0;
    // Open bracket at the end → the new line nests inside it.
    if (bracketDepth > 0) return 1;
    // Block opener — on the comment-stripped code, so a trailing
    // `# comment ending in :` no longer opens a block. Checked BEFORE the
    // closing-bracket rule: a split-header's `):` line has net depth −1
    // (its opener sat on a previous line, which a per-line scan cannot
    // see) and is FIRST a block header — the body nests +1.
    if (code.endsWith(":")) return 1;
    // A line that closed more than it opened (e.g. the lone `)` of a
    // data-literal continuation, no trailing colon) ends the nesting —
    // back one level.
    if (bracketDepth < 0) return -1;
    // Block-exiting statements — the next line belongs to the parent.
    const firstWord = /^[A-Za-z_]+/.exec(code)?.[0] ?? "";
    if (
        firstWord === "return" ||
        firstWord === "raise" ||
        code === "pass" ||
        code === "break" ||
        code === "continue"
    ) return -1;
    return 0;
}

/**
 * The comment-continuation prefix for an Enter press inside a LINE
 * comment ("if i clicked after compute, the next line should be
 * commented too, following the indentation"):
 *
 * - `null`   — the line (up to the caret) is NOT a line comment (or is
 *   a CELL MARKER — Jupyter `# %%` / MATLAB `%%` open code, not
 *   comments): the caller applies its normal Enter auto-indent.
 * - `""`     — an EMPTY comment line (token + whitespace only): pressing
 *   Enter EXITS the comment run (plain indent), the standard escape
 *   hatch so a stray `# ` can always be dropped (VS Code parity).
 * - `"# "`   — the prefix to append after the new line's indent so the
 *   comment run continues at the same depth.
 *
 * The separator style is preserved: a `# comment` line continues with
 * `# ` while a `#comment` line continues with `#`. Word-like tokens
 * (`REM`) require whitespace after the token so `REMOTE` never matches.
 */
export function commentContinuationPrefix(
    lineText: string,
    token: string
): string | null {
    if (!token) return null;
    const tok = token.trimEnd();
    if (!tok) return null;
    const trimmed = lineText.trimStart();
    if (!trimmed.startsWith(tok)) return null;
    const rest = trimmed.slice(tok.length);
    // Word-like tokens (batch REM) need a delimiter after them.
    if (/^[A-Za-z]+$/.test(tok) && rest.length > 0 && !/^\s/.test(rest)) {
        return null;
    }
    /* Cell markers open CODE blocks, not comment runs — Enter must
     * apply the normal auto-indent instead of continuing them:
     * Jupyter `# %%` / `#%%` / `# %% [markdown]` (the # family) and
     * MATLAB `%%` sections (the % family, where the second % is the
     * rest's first char). Pinned by both continuation test suites. */
    const restTrim = rest.trimStart();
    if (tok === "#" && restTrim.startsWith("%%")) return null;
    if (tok === "%" && restTrim.startsWith("%")) return null;
    // Empty comment line → exit the run.
    if (rest.trim().length === 0) return "";
    // Tokens that demand a separator ("REM ") keep it verbatim.
    if (token.endsWith(" ")) return token;
    // Preserve the author's separator style.
    return tok + (/^\s/.test(rest) ? " " : "");
}

/** Toggle `#` comments across the selected lines: when every
 *  meaningful line is already commented they are uncommented,
 *  otherwise each non-blank line is commented at its indent. Blank
 *  lines are never touched. Null when the toggle changes nothing. */
export function togglePythonComments(
    src: string,
    selStart: number,
    selEnd: number
): BlockEdit | null {
    const startLineIdx = lineIndexOfOffset(src, selStart);
    const endLineIdx = lineIndexOfOffset(src, selEnd);
    const lines = src.split("\n");
    const block = lines.slice(startLineIdx, endLineIdx + 1);
    const meaningful = block.filter((l) => l.trim().length > 0);
    const allCommented =
        meaningful.length > 0 && meaningful.every((l) => /^[ \t]*#/.test(l));
    const updated = block.map((l) => {
        if (l.trim().length === 0) return l;
        if (allCommented) return l.replace(/^([ \t]*)#[ \t]?/, "$1");
        const m = l.match(/^([ \t]*)/);
        const indent = m ? m[1] : "";
        return `${indent}# ${l.slice(indent.length)}`;
    });
    if (updated.join("\n") === block.join("\n")) return null;
    const newLines = [...lines.slice(0, startLineIdx), ...updated, ...lines.slice(endLineIdx + 1)];
    const before = offsetBeforeLine(newLines, startLineIdx);
    return {
        content: newLines.join("\n"),
        selStart: before,
        selEnd: before + updated.join("\n").length,
    };
}

/** Duplicate the selected block directly below itself; the selection
 *  lands on the fresh copy. */
export function duplicateLinesBlock(
    src: string,
    selStart: number,
    selEnd: number
): BlockEdit {
    const startLineIdx = lineIndexOfOffset(src, selStart);
    const endLineIdx = lineIndexOfOffset(src, selEnd);
    const lines = src.split("\n");
    const block = lines.slice(startLineIdx, endLineIdx + 1);
    const newLines = [
        ...lines.slice(0, startLineIdx),
        ...block,
        ...block,
        ...lines.slice(endLineIdx + 1),
    ];
    const before = offsetBeforeLine(lines, startLineIdx);
    const blockLen = block.join("\n").length;
    return {
        content: newLines.join("\n"),
        selStart: before + blockLen + 1,
        selEnd: before + 2 * blockLen + 1,
    };
}

/** Delete the selected lines (or the caret's line when nothing is
 *  selected); the caret lands where the block was. Null for a
 *  one-line buffer (there would be nothing left to edit). */
export function deleteLinesBlock(
    src: string,
    selStart: number,
    selEnd: number
): BlockEdit | null {
    const startLineIdx = lineIndexOfOffset(src, selStart);
    const endLineIdx = lineIndexOfOffset(src, selEnd);
    const lines = src.split("\n");
    if (lines.length <= 1) return null;
    const newLines = [...lines.slice(0, startLineIdx), ...lines.slice(endLineIdx + 1)];
    const before = offsetBeforeLine(newLines, startLineIdx);
    return {content: newLines.join("\n"), selStart: before, selEnd: before};
}

/** Join the selected lines into one (trimmed halves, single spaces);
 *  with the caret on a single line, join it with the NEXT line. Null
 *  when there is nothing to join (last line, single-line selection). */
export function joinLinesBlock(
    src: string,
    selStart: number,
    selEnd: number
): BlockEdit | null {
    const startLineIdx = lineIndexOfOffset(src, selStart);
    const endLineIdx = lineIndexOfOffset(src, selEnd);
    const lines = src.split("\n");
    if (endLineIdx >= lines.length - 1 && startLineIdx === endLineIdx) return null;
    const blockEnd = startLineIdx === endLineIdx ? endLineIdx + 1 : endLineIdx;
    const block = lines.slice(startLineIdx, blockEnd + 1);
    const joined = block.map((l) => l.trim()).filter((l) => l.length > 0).join(" ");
    const newLines = [...lines.slice(0, startLineIdx), joined, ...lines.slice(blockEnd + 1)];
    const before = offsetBeforeLine(newLines, startLineIdx);
    return {
        content: newLines.join("\n"),
        selStart: before,
        selEnd: before + joined.length,
    };
}

/** Split the selected block at commas into one trimmed item per line
 *  — the Join twin. Null when the block has no comma to split on. */
export function splitLinesBlock(
    src: string,
    selStart: number,
    selEnd: number
): BlockEdit | null {
    const startLineIdx = lineIndexOfOffset(src, selStart);
    const endLineIdx = lineIndexOfOffset(src, selEnd);
    const lines = src.split("\n");
    const block = lines.slice(startLineIdx, endLineIdx + 1);
    const split = block.flatMap((l) => l.split(",")).map((part) => part.trim());
    if (split.length <= 1) return null;
    const newLines = [...lines.slice(0, startLineIdx), ...split, ...lines.slice(endLineIdx + 1)];
    const before = offsetBeforeLine(newLines, startLineIdx);
    return {
        content: newLines.join("\n"),
        selStart: before,
        selEnd: before + split.join("\n").length,
    };
}

/** Sort the selected lines alphabetically (case-insensitive, on the
 *  trimmed text). Null for a single-line selection or an already
 *  sorted block. */
export function sortLinesBlock(
    src: string,
    selStart: number,
    selEnd: number
): BlockEdit | null {
    const startLineIdx = lineIndexOfOffset(src, selStart);
    const endLineIdx = lineIndexOfOffset(src, selEnd);
    if (startLineIdx === endLineIdx) return null;
    const lines = src.split("\n");
    const block = lines.slice(startLineIdx, endLineIdx + 1);
    const sorted = [...block].sort((a, b) =>
        a.trim().toLowerCase().localeCompare(b.trim().toLowerCase())
    );
    if (sorted.join("\n") === block.join("\n")) return null;
    const newLines = [...lines.slice(0, startLineIdx), ...sorted, ...lines.slice(endLineIdx + 1)];
    const before = offsetBeforeLine(newLines, startLineIdx);
    return {
        content: newLines.join("\n"),
        selStart: before,
        selEnd: before + sorted.join("\n").length,
    };
}

/** Transform the selected multi-line block with `fn` and re-select
 *  the transformed lines. Null for a single-line selection or when
 *  `fn` changes nothing. */
export function transformLinesBlock(
    src: string,
    selStart: number,
    selEnd: number,
    fn: (block: string[]) => string[]
): BlockEdit | null {
    const startLineIdx = lineIndexOfOffset(src, selStart);
    const endLineIdx = lineIndexOfOffset(src, selEnd);
    if (startLineIdx === endLineIdx) return null;
    const lines = src.split("\n");
    const block = lines.slice(startLineIdx, endLineIdx + 1);
    const out = fn(block);
    if (out.join("\n") === block.join("\n")) return null;
    const newLines = [...lines.slice(0, startLineIdx), ...out, ...lines.slice(endLineIdx + 1)];
    const before = offsetBeforeLine(newLines, startLineIdx);
    return {
        content: newLines.join("\n"),
        selStart: before,
        selEnd: before + out.join("\n").length,
    };
}

/** Deduplicate the block (first occurrence wins, compared trimmed). */
export function uniqueLines(block: string[]): string[] {
    const seen = new Set<string>();
    return block.filter((l) => {
        const key = l.trim();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

/** Reverse the block's line order. */
export function reverseLines(block: string[]): string[] {
    return [...block].reverse();
}

/** Fisher-Yates shuffle (injectable rng so tests stay deterministic). */
export function shuffleLines(
    block: string[],
    rng: () => number = Math.random
): string[] {
    const out = [...block];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/** Strip trailing spaces/tabs from every line (blank-safe, keeps the
 *  line structure). Returns the trimmed buffer — compare against the
 *  source to know whether anything changed. */
export function trimTrailingWhitespace(src: string): string {
    return src
        .split("\n")
        .map((l) => l.replace(/[ \t]+$/, ""))
        .join("\n");
}

/** A zero-based buffer range and its text. */
export interface TextRange {
    start: number;
    end: number;
    text: string;
}

/**
 * The word (or live selection) around a caret position: an actual
 * selection is returned as-is; otherwise the identifier-ish word
 * ([A-Za-z0-9_$]) around the caret. Null when the caret sits between
 * non-word characters with nothing selected.
 */
export function wordRangeAround(src: string, start: number, end: number): TextRange | null {
    if (start !== end) return {start, end, text: src.slice(start, end)};
    const wordChars = /[\w$]/;
    let s = start;
    while (s > 0 && wordChars.test(src[s - 1])) s--;
    let e = end;
    while (e < src.length && wordChars.test(src[e])) e++;
    if (s === e) return null;
    return {start: s, end: e, text: src.slice(s, e)};
}

/**
 * Expand a (possibly collapsed) range to the word at the caret — the
 * range "Surround Selection" wraps when nothing is selected. Null
 * when there is no word there.
 */
export function expandRangeToWord(
    src: string,
    start: number,
    end: number
): { start: number; end: number } | null {
    if (start !== end) return {start, end};
    const wordChars = /[\w$]/;
    let s = start;
    let e = end;
    while (s > 0 && wordChars.test(src[s - 1])) s--;
    while (e < src.length && wordChars.test(src[e])) e++;
    if (s === e) return null;
    return {start: s, end: e};
}

/** Wrap [start, end) in the delimiter pair; the selection lands on
 *  the wrapped content (inside the delimiters). Null when the range
 *  is collapsed and no word surrounds it. */
export function surroundRange(
    src: string,
    start: number,
    end: number,
    kind: SurroundKind
): BlockEdit | null {
    const range = expandRangeToWord(src, start, end);
    if (!range) return null;
    const [open, close] = SURROUND_PAIRS[kind];
    const next =
        src.slice(0, range.start) + open + src.slice(range.start, range.end) + close + src.slice(range.end);
    return {
        content: next,
        selStart: range.start + open.length,
        selEnd: range.end + open.length,
    };
}

/**
 * Convert an identifier's case style. Identifier-style conversions
 * split into words on case boundaries + separators, then rejoin per
 * style; `title` capitalizes every word of prose. Null when there
 * are no words to convert or the conversion is a no-op (the caller
 * leaves the buffer untouched).
 */
export function convertIdentifierCase(text: string, kind: CaseKind): string | null {
    let converted: string;
    if (kind === "upper") {
        converted = text.toUpperCase();
    } else if (kind === "lower") {
        converted = text.toLowerCase();
    } else if (
        kind === "camel" ||
        kind === "pascal" ||
        kind === "snake" ||
        kind === "kebab" ||
        kind === "constant"
    ) {
        const words = text
            .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
            .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
            .split(/[\s_\-.]+/)
            .filter(Boolean);
        if (words.length === 0) return null;
        if (kind === "snake") converted = words.join("_").toLowerCase();
        else if (kind === "kebab") converted = words.join("-").toLowerCase();
        else if (kind === "constant") converted = words.join("_").toUpperCase();
        else if (kind === "pascal")
            converted = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join("");
        else
            converted = words
                .map((w, i) =>
                    i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
                )
                .join("");
    } else {
        converted = text.replace(/\p{L}[\p{L}\p{Nd}_]*/gu, (w) =>
            w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
        );
    }
    if (converted === text) return null;
    return converted;
}

/** The full text of the line containing `offset` (no newline). */
export function lineTextAt(src: string, offset: number): string {
    const lineStart = src.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
    const lineEnd = src.indexOf("\n", offset);
    return src.slice(lineStart, lineEnd === -1 ? src.length : lineEnd);
}

/**
 * The code "Run Selection" should execute: the live selection when
 * one exists, else the caret's whole line (PyCharm behavior), trimmed.
 * Empty string means there is nothing to run.
 */
export function runSelectionText(src: string, start: number, end: number): string {
    if (start !== end) return src.slice(start, end).trim();
    return lineTextAt(src, start).trim();
}

/** Escape regex metacharacters so a literal needle can be compiled. */
export function escapeRegExpLiteral(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Replace every (case-insensitive) literal occurrence of `findText`
 * with `replaceText` — the split-and-join-free twin of Replace All
 * that still treats the needle as a literal, never a pattern.
 */
export function replaceAllLiteral(
    content: string,
    findText: string,
    replaceText: string
): string {
    const regex = new RegExp(escapeRegExpLiteral(findText), "gi");
    // Function replacer — the needle is treated as a literal, so the
    // replacement must be too: $&/$1/$` in the user's replacement text
    // would otherwise splice the matched text in instead of landing
    // verbatim.
    return content.replace(regex, () => replaceText);
}
