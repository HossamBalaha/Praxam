/**
 * semantic-fallback.ts — SEMANTIC HIGHLIGHTING WITHOUT A LANGUAGE
 * SERVER. For every language the LSP registry does NOT cover (Python /
 * Go / TS / Rust have servers; the other ~30 kinds only have the regex
 * Prism grammars), this pure module derives semantic token types from
 * the regex highlighting's own raw material: the identifiers of the
 * masked source plus their immediate context.
 *
 * The classifier (first rule wins):
 *   · definition-like — the identifier follows a definition keyword
 *     (def / class / func / fn / function / let / const / var / val /
 *     struct / interface / enum / impl / type / module / namespace /
 *     package / new) → function | class | interface | enum | struct |
 *     variable by keyword;
 *   · method-like — preceded by `.` and followed by `(` → method;
 *   · call-like — followed by `(` → function;
 *   · constant-like — ALL_CAPS (≥ 2 chars) → macro (the legend's
 *     closest constant slot — this legend carries no modifiers);
 *   · type-like — Capitalized → type;
 *   · variable definition — at statement start and followed by `=`
 *     (not `==`) → variable.
 *
 * The output is the SAME shape /api/lsp/semantic-tokens emits: the
 * legend is THE shared SEMANTIC_TOKENS_LEGEND (lib/lsp-mapping.ts) and
 * `data` is the standard five-int-per-token delta encoding
 * [deltaLine, deltaStartChar, length, tokenType, tokenModifiers].
 * Nothing here talks to a server — the consumer applies the tokens as
 * a highlight overlay for no-LSP languages only.
 *
 * Comment and string blindness comes from the shared best-effort
 * masker the code-smell detector exports (maskNonCodeForScan) — an
 * identifier inside prose never classifies.
 *
 * Unit-tested in __tests__/semantic-fallback.test.ts (JS, Java and Go
 * samples pin the classifier + the delta encoding).
 */
import {maskNonCodeForScan} from "@/lib/code-smells";
import {SEMANTIC_TOKENS_LEGEND} from "@/lib/lsp-mapping";

/** One classified identifier occurrence (the pre-encoding form). */
export interface FallbackToken {
    /** 1-based source line. */
    line: number;
    /** 0-based character offset in the line. */
    startChar: number;
    /** The identifier's length in characters. */
    length: number;
    /** The legend token type ("function", "class", …). */
    tokenType: string;
}

/** The tokens payload — the same shape the LSP route returns. */
export interface FallbackTokensResult {
    /** The delta-encoded five-int-per-token array. */
    data: number[];
    /** The shared legend the indices refer to. */
    legend: readonly string[];
}

/** The definition keywords and the token type each announces. */
const DEFINITION_KEYWORDS: Record<string, string> = {
    def: "function",
    func: "function",
    fn: "function",
    function: "function",
    class: "class",
    struct: "struct",
    interface: "interface",
    enum: "enum",
    impl: "class",
    type: "type",
    let: "variable",
    const: "variable",
    var: "variable",
    val: "variable",
    module: "namespace",
    namespace: "namespace",
    package: "namespace",
    new: "class",
};

/** Hard cap on emitted tokens — the overlay is a nicety, not a cost. */
export const MAX_FALLBACK_TOKENS = 6000;

/** True when the identifier is ALL_CAPS (a constant-like name). */
function isAllCaps(name: string): boolean {
    return name.length >= 2 && /^[A-Z][A-Z0-9_]*$/.test(name);
}

/** The last non-whitespace character BEFORE the identifier (or ""). */
function charBefore(line: string, start: number): string {
    for (let i = start - 1; i >= 0; i--) {
        if (line[i] !== " " && line[i] !== "\t") return line[i];
    }
    return "";
}

/** The first non-whitespace character AFTER the identifier (or ""). */
function charAfter(line: string, end: number): string {
    for (let i = end; i < line.length; i++) {
        if (line[i] !== " " && line[i] !== "\t") return line[i];
    }
    return "";
}

/** The word immediately before the identifier on the line (or ""). */
function wordBefore(line: string, start: number): string {
    let i = start - 1;
    while (i >= 0 && (line[i] === " " || line[i] === "\t")) i--;
    const end = i + 1;
    while (i >= 0 && /[A-Za-z0-9_$]/.test(line[i])) i--;
    return line.slice(i + 1, end);
}

/** True when the identifier sits at its statement's start (only
 *  whitespace or an export/decorator prefix precedes it on the line). */
function atStatementStart(line: string, start: number): boolean {
    const head = line.slice(0, start).trim();
    return head.length === 0 || /^(export|public|private|protected|static|final|async|pub|@[\w.]+)$/.test(head);
}

/** Classify ONE identifier occurrence by its context. Pure. */
export function ClassifyIdentifier(line: string, start: number, end: number): string {
    const name = line.slice(start, end);
    // A definition keyword announces what the name defines — except
    // that a let/const/var/val definition of an ALL_CAPS name is a
    // constant (the macro slot), not a plain variable.
    const defType = DEFINITION_KEYWORDS[wordBefore(line, start)];
    if (defType) {
        if (defType === "variable" && isAllCaps(name)) return "macro";
        return defType;
    }
    // A member access followed by a call is a method invocation.
    if (charBefore(line, start) === "." && charAfter(line, end) === "(") return "method";
    // A bare call is a function invocation.
    if (charAfter(line, end) === "(") return "function";
    // ALL_CAPS names read as constants (the legend's macro slot).
    if (isAllCaps(name)) return "macro";
    // Capitalized names read as types.
    if (/^[A-Z]/.test(name)) return "type";
    // A statement-start assignment ("=" / ":=", never "==" or "=>")
    // defines a variable.
    const rest = line.slice(end).trimStart();
    const assigns = (rest.startsWith("=") && !rest.startsWith("==") && !rest.startsWith("=>")) || rest.startsWith(":=");
    if (atStatementStart(line, start) && assigns) return "variable";
    // Unresolved — no token (the regex highlighting already colors it).
    return "";
}

/** Collect + classify every identifier of the (comment/string-masked)
 *  source. Pure; the returned list is line-ordered but NOT delta
 *  encoded (see EncodeTokens). */
export function BuildFallbackTokens(source: string, fileName?: string): FallbackToken[] {
    // The masker needs the comment/string family of the grammar — the
    // hash-comment languages (python, ruby, shell, perl, toml, yaml,
    // powershell) use the Python-family masker, everything else the
    // brace family (// + /* */ + template literals).
    const jsLike = fileName ? !/\.(py|pyw|rb|sh|bash|zsh|ps1|pl|pm|toml|yaml|yml)$/i.test(fileName) : true;
    const masked = maskNonCodeForScan(source, jsLike);
    const lines = masked.split("\n");
    const out: FallbackToken[] = [];
    const identRe = /[A-Za-z_$][A-Za-z0-9_$]*/g;
    for (let li = 0; li < lines.length && out.length < MAX_FALLBACK_TOKENS; li++) {
        for (const m of lines[li].matchAll(identRe)) {
            const start = m.index ?? 0;
            const end = start + m[0].length;
            const tokenType = ClassifyIdentifier(lines[li], start, end);
            if (tokenType) out.push({line: li + 1, startChar: start, length: m[0].length, tokenType});
            if (out.length >= MAX_FALLBACK_TOKENS) break;
        }
    }
    return out;
}

/** Delta-encode classified tokens against the shared legend — the SAME
 *  five-int-per-token array the LSP semantic-tokens route emits
 *  ([deltaLine, deltaStartChar, length, tokenType, 0]). Tokens must be
 *  sorted by (line, startChar); the legend index of an unknown type is
 *  skipped (never a corrupt row). Pure. */
export function EncodeFallbackTokens(tokens: readonly FallbackToken[]): {data: number[]; legend: readonly string[]} {
    const data: number[] = [];
    let prevLine = 0;
    let prevChar = 0;
    for (const t of tokens) {
        const typeIdx = SEMANTIC_TOKENS_LEGEND.indexOf(t.tokenType);
        if (typeIdx < 0) continue;
        // The delta encoding resets the column whenever the line moves.
        const deltaLine = t.line - prevLine;
        const deltaChar = deltaLine === 0 ? t.startChar - prevChar : t.startChar;
        data.push(deltaLine, deltaChar, t.length, typeIdx, 0);
        prevLine = t.line;
        prevChar = t.startChar;
    }
    return {data, legend: SEMANTIC_TOKENS_LEGEND};
}

/** The full pipeline: mask → classify → delta-encode. The returned
 *  payload mirrors /api/lsp/semantic-tokens' `{tokens: {data},
 *  legend}` shape (this function returns the inner pair), so a
 *  consumer applies it through the exact same code path as an LSP
 *  answer. Pure — no server, no DOM. */
export function BuildSemanticFallback(source: string, fileName?: string): FallbackTokensResult {
    return EncodeFallbackTokens(BuildFallbackTokens(source, fileName));
}
