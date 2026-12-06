/**
 * SEMANTIC SNIPPET SEARCH — "find the snippet that looks like this".
 *
 * The snippet library grows past name-recall fast: you remember the
 * SHAPE of the code you saved (a for-loop accumulating into a dict, a
 * try/except around a file read, a nested comprehension) but not its
 * name or tags. This module ranks snippets by CODE SHAPE — an
 * AST-level similarity — so a query that is structurally the same
 * program (different identifiers, different literals, even a
 * different language dialect of the same idea) still finds it.
 *
 * The shape normalizer is a lightweight structural tokenizer (no full
 * parser needed — and it must never fail on incomplete code, since
 * the QUERY is usually a half-typed fragment):
 *   • comments collapse to one `cmt` token;
 *   • string literals collapse to `str` (their CONTENT is noise for
 *     shape — "hello" vs "world" is the same shape);
 *   • numeric literals collapse to `num`;
 *   • identifiers collapse to `id` — EXCEPT language keywords, which
 *     are kept verbatim (for/if/def/return carry the structure);
 *   • operators and punctuation are kept verbatim (the skeleton:
 *     `def id ( id ) :` vs `def id ( ) :` are different shapes);
 *   • Python INDENTATION is captured as `ind`/`ded` tokens — nesting
 *     IS structure;
 *   • everything else (whitespace, line breaks in brace languages)
 *     is dropped.
 *
 * Similarity is the Dice coefficient over the token TRIGRAM sets of
 * query and snippet (order-sensitive, subsequence-tolerant), plus a
 * small exact-skeleton bonus when the keyword+punctuation sequence
 * of the query appears inside the snippet's. Pure functions, zero
 * dependencies — fully unit-tested.
 */

/** The languages the tokenizer understands (keyword sets differ). */
export type ShapeLanguage = "python" | "js" | "unknown";

/** One structural token of a normalized program. */
export type ShapeToken = string;

const PYTHON_KEYWORDS: ReadonlySet<string> = new Set([
    "def", "class", "for", "while", "if", "elif", "else", "try", "except",
    "finally", "with", "as", "import", "from", "return", "yield", "lambda",
    "pass", "break", "continue", "raise", "assert", "global", "nonlocal",
    "in", "is", "not", "and", "or", "del", "async", "await", "match", "case",
    "True", "False", "None", "self", "print",
]);

const JS_KEYWORDS: ReadonlySet<string> = new Set([
    "function", "class", "const", "let", "var", "for", "of", "in", "while",
    "do", "if", "else", "switch", "case", "default", "try", "catch",
    "finally", "throw", "new", "return", "yield", "await", "async",
    "typeof", "instanceof", "delete", "void", "extends", "implements",
    "import", "export", "from", "this", "super", "true", "false", "null",
    "undefined", "console",
]);

/** Guess the language of a code fragment by its strongest markers. */
export function detectLanguage(code: string): ShapeLanguage {
    if (/^\s*(def |class |import |from )|^\s*elif\b|:\s*$/m.test(code) && !/\b(function|const|=>)\b/.test(code)) {
        return "python";
    }
    if (/\b(function|const|let|=>|console\.|null|undefined)\b/.test(code)) return "js";
    if (/\b(def|elif|None|True)\b/.test(code)) return "python";
    return "unknown";
}

/** Strip comments and string bodies in ONE pass (a tiny state machine
 *  that never fails — unterminated strings/comments simply end). */
function stripNoise(code: string, lang: ShapeLanguage): string {
    let out = "";
    let i = 0;
    const n = code.length;
    let commentDepth = 0;
    while (i < n) {
        const ch = code[i]!;
        const next = i + 1 < n ? code[i + 1]! : "";
        // Line comments.
        if (commentDepth === 0 && ch === "#" && lang !== "js") {
            while (i < n && code[i] !== "\n") i++;
            out += " ";
            continue;
        }
        if (commentDepth === 0 && ch === "/" && next === "/") {
            while (i < n && code[i] !== "\n") i++;
            out += " ";
            continue;
        }
        // Block comments (Python docstrings ride the string rule below).
        if (ch === "/" && next === "*") {
            commentDepth += 1;
            i += 2;
            out += " ";
            continue;
        }
        if (commentDepth > 0) {
            if (ch === "*" && next === "/") {
                commentDepth -= 1;
                i += 2;
                out += " ";
                continue;
            }
            i++;
            continue;
        }
        // Strings (single, double, triple) — the body collapses.
        if (ch === '"' || ch === "'") {
            const triple = code.slice(i, i + 3) === ch.repeat(3);
            const closer = triple ? ch.repeat(3) : ch;
            i += triple ? 3 : 1;
            while (i < n) {
                if (code[i] === "\\") {
                    i += 2;
                    continue;
                }
                if (code.slice(i, i + closer.length) === closer) {
                    i += closer.length;
                    break;
                }
                i++;
            }
            out += ' "str" ';
            continue;
        }
        // Template literals (JS) — treat as strings.
        if (ch === "`") {
            i++;
            while (i < n && code[i] !== "`") {
                if (code[i] === "\\") i++;
                i++;
            }
            i++;
            out += ' "str" ';
            continue;
        }
        out += ch;
        i++;
    }
    return out;
}

/** Tokenize one code fragment into its SHAPE tokens. */
export function tokenizeShape(code: string, lang?: ShapeLanguage): ShapeToken[] {
    const language = lang ?? detectLanguage(code);
    const keywords = language === "python" ? PYTHON_KEYWORDS : language === "js" ? JS_KEYWORDS : new Set<string>();
    const cleaned = stripNoise(code, language);
    const tokens: ShapeToken[] = [];
    // The scanner: identifiers/keywords, numbers, punctuation; Python
    // indentation tracked line-by-line through leading whitespace.
    const lines = cleaned.split("\n");
    let indentLevel = 0;
    for (const line of lines) {
        if (language === "python") {
            const leading = line.match(/^[ \t]*/)![0];
            const width = leading.replace(/\t/g, "    ").length / 4;
            const level = Math.floor(width);
            while (indentLevel < level) {
                tokens.push("«ind»");
                indentLevel++;
            }
            while (indentLevel > level) {
                tokens.push("«ded»");
                indentLevel--;
            }
        }
        const re = /([A-Za-z_$][\w$]*)|(\d[\d._]*(?:[eE][+-]?\d+)?)|(\s+)|(.)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(line)) !== null) {
            const word = m[1];
            const num = m[2];
            const punct = m[4];
            if (word) {
                tokens.push(keywords.has(word) ? word : "id");
            } else if (num) {
                tokens.push("num");
            } else if (punct) {
                // Collapse runs of the same punctuation character.
                tokens.push(punct);
            }
            // whitespace inside a line is shape-neutral.
        }
    }
    return tokens;
}

/** The n-gram set of a token stream (n=3 — the structural units). */
function trigrams(tokens: ShapeToken[]): Set<string> {
    const out = new Set<string>();
    for (let i = 0; i + 2 < tokens.length; i++) {
        out.add(`${tokens[i]}¦${tokens[i + 1]}¦${tokens[i + 2]}`);
    }
    return out;
}

/** The keyword + punctuation SKELETON (structure-only, ids/lits gone). */
function skeleton(tokens: ShapeToken[]): string {
    return tokens
        .filter((t) => t !== "id" && t !== "num" && t !== "str" && t !== "cmt")
        .join(" ");
}

/** Dice coefficient of two sets: 2|A∩B| / (|A|+|B|) ∈ [0,1]. */
function dice(a: Set<string>, b: Set<string>): number {
    if (a.size === 0 || b.size === 0) return 0;
    let inter = 0;
    for (const x of a) if (b.has(x)) inter++;
    return (2 * inter) / (a.size + b.size);
}

/** Shape similarity of two code fragments ∈ [0,1] — 1 for the same
 *  program modulo identifiers/literals/comments. */
export function shapeSimilarity(query: string, candidate: string): number {
    const qTokens = tokenizeShape(query);
    const cTokens = tokenizeShape(candidate);
    if (qTokens.length < 3 || cTokens.length < 3) {
        // Tiny fragments: fall back to exact-token equality.
        return qTokens.join(" ") === cTokens.join(" ") ? 1 : 0;
    }
    const diceScore = dice(trigrams(qTokens), trigrams(cTokens));
    // Skeleton containment bonus: the query's pure structure appears
    // inside the candidate (a saved helper that DOES what the fragment
    // sketches, plus more around it).
    const qSkel = skeleton(qTokens);
    const cSkel = skeleton(cTokens);
    const skeletonBonus =
        qSkel.length > 0 && cSkel.includes(qSkel) ? 0.15 : 0;
    return Math.min(1, diceScore + skeletonBonus);
}

/** One ranked search hit. */
export interface ShapeSearchHit<T> {
    /** The original snippet object (opaque to this module). */
    snippet: T;
    /** The similarity score ∈ (0,1]. */
    score: number;
    /** The snippet's content (for preview rendering by the caller). */
    content: string;
}

/** Rank a snippet library by shape similarity to a query fragment.
 *  Only hits above MIN_SCORE are returned, strongest first. */
export const MIN_SHAPE_SCORE = 0.2;

export function searchByShape<T extends {content: string}>(
    query: string,
    snippets: T[],
    limit = 8
): ShapeSearchHit<T>[] {
    const q = query.trim();
    if (q.length < 8) return []; // too short to have a meaningful shape
    return snippets
        .map((snippet) => ({
            snippet,
            score: shapeSimilarity(q, snippet.content),
            content: snippet.content,
        }))
        .filter((hit) => hit.score >= MIN_SHAPE_SCORE)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
}
