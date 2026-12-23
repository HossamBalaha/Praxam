/**
 * SMART PASTE — context-aware clipboard conversion. Pasting external
 * data into a code editor is almost always a TRANSLATION, not a copy:
 * a spreadsheet range wants to become a DataFrame, a JSON API reply
 * wants to become a dict literal, a reference URL wants to become a
 * citation comment. This module DETECTS the clipboard's shape and
 * offers the conversions — the dialog (and the editor's automatic
 * paste interception) renders the offers; the user picks.
 *
 * Pure string math only (no DOM, no clipboard access — the caller
 * supplies the text), fully unit-tested:
 *   • detectPasteKind(text) → csv | json-object | json-array | url |
 *     code | text (with the evidence: rows, columns, key count…);
 *   • csvToDataFrame(text, name) → a pd.DataFrame({...}) literal;
 *   • jsonToPython(text, name) → a dict/list literal with
 *     true/false/null mapped to True/False/None and proper quoting;
 *   • urlToCitationComment(text) → a dated "# Source: …" comment
 *     block (plus an APA-style line for prose reports);
 *   • smartPasteOffers(text) → the full offer list with previews.
 */

/** What the clipboard was detected as. */
export type PasteKind = "csv" | "json-object" | "json-array" | "url" | "code" | "text";

/** The detection evidence (for the offer card's caption). */
export interface PasteStats {
    kind: PasteKind;
    /** CSV: data rows (excluding the header). JSON: top-level keys. */
    rows: number;
    /** CSV: column count. */
    columns: number;
    /** CSV: the header names. */
    headers: string[];
    /** Total characters. */
    chars: number;
}

/** One conversion offer. */
export interface SmartPasteOffer {
    /** Stable id for the React key / selection. */
    id: string;
    /** The human offer label ("DataFrame from CSV"). */
    label: string;
    /** One-line explanation of the conversion. */
    detail: string;
    /** The converted text to insert. */
    converted: string;
}

/** Does one line look like a CSV row (≥2 delimiters, consistent-ish)? */
function looksLikeCsvRows(lines: string[]): {headers: string[]; rows: number} | null {
    const rows = lines.map((l) => l.trim()).filter((l) => l.length > 0);
    if (rows.length < 2) return null;
    const split = (row: string): string[] => {
        // Comma first; fall back to TAB for spreadsheet copies.
        const byComma = row.split(",");
        return byComma.length >= 2 ? byComma : row.split("\t");
    };
    const first = split(rows[0]!);
    if (first.length < 2) return null;
    // EVERY row must carry at least 2 cells (prose sentences with a
    // stray comma fail here — their follow-up lines have none), and
    // the MODAL column count must cover ≥70% of rows (ragged exports
    // tolerate an off-by-one row, prose does not).
    const counts = rows.map((r) => split(r).length);
    if (counts.some((c) => c < 2)) return null;
    const modal = new Map<number, number>();
    for (const c of counts) modal.set(c, (modal.get(c) ?? 0) + 1);
    const [topCount, topShare] = [...modal.entries()].sort((a, b) => b[1] - a[1])[0]!;
    if (topCount !== first.length || topShare / rows.length < 0.7) return null;
    const headers = first.map((h) => h.trim());
    const headerOk = headers.every((h) => h.length > 0 && h.length <= 40 && !/[{}<>]/.test(h));
    if (!headerOk) return null;
    return {headers, rows: rows.length - 1};
}

/** Detect the clipboard's shape. */
export function detectPasteKind(text: string): PasteStats {
    const trimmed = text.trim();
    const chars = text.length;
    if (/^https?:\/\/\S+$/i.test(trimmed)) {
        return {kind: "url", rows: 0, columns: 0, headers: [], chars};
    }
    // JSON: valid parse to an object or array.
    if (/^[{[]/.test(trimmed)) {
        try {
            const parsed: unknown = JSON.parse(trimmed);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                const keys = Object.keys(parsed as Record<string, unknown>);
                return {kind: "json-object", rows: keys.length, columns: 0, headers: keys, chars};
            }
            if (Array.isArray(parsed)) {
                return {kind: "json-array", rows: parsed.length, columns: 0, headers: [], chars};
            }
        } catch {
            /* not JSON — fall through */
        }
    }
    // CSV: multiple lines with a consistent delimiter.
    const csv = looksLikeCsvRows(trimmed.split(/\r?\n/));
    if (csv && csv.rows >= 1) {
        return {kind: "csv", rows: csv.rows, columns: csv.headers.length, headers: csv.headers, chars};
    }
    // Code: python/js markers.
    if (/\b(def |class |import |function |const |return )\b/.test(trimmed)) {
        return {kind: "code", rows: 0, columns: 0, headers: [], chars};
    }
    return {kind: "text", rows: 0, columns: 0, headers: [], chars};
}

/** Parse a CSV clipboard into rows of string cells. */
function parseCsv(text: string): string[][] {
    const lines = text.trim().split(/\r?\n/);
    const split = (row: string): string[] => {
        const byComma = row.split(",");
        return byComma.length >= 2 ? byComma : row.split("\t");
    };
    return lines.filter((l) => l.trim().length > 0).map(split);
}

/** Python-escape a plain string cell (quotes, backslashes). */
function pyStr(value: string): string {
    return `"${value.trim().replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Render one CSV cell as a Python literal (number → number). */
function pyCell(value: string): string {
    const v = value.trim();
    if (v === "") return "None";
    if (/^-?\d+(?:\.\d+)?$/.test(v)) return v;
    if (/^(true|false)$/i.test(v)) return v.toLowerCase() === "true" ? "True" : "False";
    return pyStr(v);
}

/** CSV → a pd.DataFrame({...}) literal with per-column lists. */
export function csvToDataFrame(text: string, name = "df"): string {
    const rows = parseCsv(text);
    if (rows.length < 2) return text;
    const headers = rows[0]!.map((h) => h.trim() || "col");
    // Deduplicate duplicate headers (a DataFrame can't carry twins).
    const seen = new Map<string, number>();
    const uniqueHeaders = headers.map((h) => {
        const n = (seen.get(h) ?? 0) + 1;
        seen.set(h, n);
        return n === 1 ? h : `${h}_${n}`;
    });
    const columns = uniqueHeaders.map((h, i) => {
        const cells = rows.slice(1).map((r) => pyCell(r[i] ?? ""));
        return `    ${JSON.stringify(h)}: [${cells.join(", ")}],`;
    });
    return [
        "import pandas as pd",
        "",
        `${name} = pd.DataFrame({`,
        ...columns,
        "})",
    ].join("\n");
}

/** JSON → a Python literal (dict or list) — true/false/null mapped,
 *  keys quoted, numbers kept bare, nested structures preserved with
 *  4-space indent. */
export function jsonToPython(text: string, name = "data"): string {
    const parsed: unknown = JSON.parse(text);
    const render = (value: unknown, indent: number): string => {
        const pad = "    ".repeat(indent);
        const padIn = "    ".repeat(indent + 1);
        if (value === null) return "None";
        if (typeof value === "boolean") return value ? "True" : "False";
        if (typeof value === "number") return String(value);
        if (typeof value === "string") return JSON.stringify(value);
        if (Array.isArray(value)) {
            if (value.length === 0) return "[]";
            const items = value.map((v) => `${padIn}${render(v, indent + 1)},`);
            return `[\n${items.join("\n")}\n${pad}]`;
        }
        if (typeof value === "object") {
            const entries = Object.entries(value as Record<string, unknown>);
            if (entries.length === 0) return "{}";
            const items = entries.map(
                ([k, v]) => `${padIn}${JSON.stringify(k)}: ${render(v, indent + 1)},`
            );
            return `{\n${items.join("\n")}\n${pad}}`;
        }
        return JSON.stringify(value);
    };
    const assign = Array.isArray(parsed) ? `${name}: list = ` : `${name} = `;
    return `${assign}${render(parsed, 0)}`;
}

/** URL → a dated citation comment block (plus the plain URL line for
 *  prose reports). */
export function urlToCitationComment(text: string): string {
    const url = text.trim();
    const today = new Date().toISOString().slice(0, 10);
    let host = url;
    try {
        host = new URL(url).hostname.replace(/^www\./, "");
    } catch {
        /* keep the raw url */
    }
    return [
        `# Source: ${host} — ${url}`,
        `# Accessed: ${today}`,
        `# Citation: ${host}. (${today}). Retrieved from ${url}`,
    ].join("\n");
}

/** Whether any conversion applies (drives the automatic offer). */
export function hasSmartOffers(stats: PasteStats): boolean {
    return stats.kind === "csv" || stats.kind === "json-object" || stats.kind === "json-array" || stats.kind === "url";
}

/** The full offer list for a clipboard text (empty when nothing
 *  applies). */
export function smartPasteOffers(text: string): SmartPasteOffer[] {
    const stats = detectPasteKind(text);
    const offers: SmartPasteOffer[] = [];
    if (stats.kind === "csv") {
        offers.push({
            id: "dataframe",
            label: "DataFrame literal",
            detail: `pandas — ${stats.columns} columns × ${stats.rows} rows from the clipboard CSV`,
            converted: csvToDataFrame(text),
        });
    }
    if (stats.kind === "json-object" || stats.kind === "json-array") {
        offers.push({
            id: "dict",
            label: stats.kind === "json-object" ? "dict literal" : "list literal",
            detail: `${stats.rows} top-level ${stats.kind === "json-object" ? "keys" : "items"} — true/false/null become True/False/None`,
            converted: jsonToPython(text),
        });
    }
    if (stats.kind === "url") {
        offers.push({
            id: "citation",
            label: "Citation comment",
            detail: "A dated # Source line block — provenance for the snippet below it",
            converted: urlToCitationComment(text),
        });
    }
    return offers;
}

/* ──────────────────────────────────────────────────────────────────
 * CONTEXT AWARENESS — three insertion-time behaviors that adapt a
 * paste to the file it lands in: (a) indentation adaptation to the
 * insertion line, (b) import deduplication against the buffer, and
 * (c) identifier collision renames for pasted top-level
 * declarations. All pure over (pastedText, bufferText, cursorLine);
 * ApplyPasteContext composes them in the order the editor applies
 * them, and the dialog calls it behind the "Match the file's
 * context" toggle.
 * ──────────────────────────────────────────────────────────────── */

/** The leading whitespace of one line (spaces and tabs, verbatim). */
function LeadingWhitespace(line: string): string {
    const m = /^[ \t]*/.exec(line);
    return m ? m[0] : "";
}

/** The buffer line the 1-based cursor line names, clamped into the
 *  buffer's range (out-of-range lines fall to the nearest edge). */
function BufferLineAt(bufferText: string, cursorLine: number): string {
    const lines = bufferText.split("\n");
    const idx = Math.min(lines.length - 1, Math.max(0, Math.floor(cursorLine) - 1));
    return lines[idx] ?? "";
}

/** Re-indent a multi-line pasted block to the insertion line's leading
 *  whitespace: the block's COMMON indent is stripped first, then the
 *  target indent is prepended to every non-empty line (whitespace-only
 *  lines collapse to empty). Single-line pastes are returned as-is —
 *  there is no block indent to strip. */
export function AdaptIndentation(pastedText: string, bufferText: string, cursorLine: number): string {
    if (!pastedText.includes("\n")) return pastedText;
    const targetIndent = LeadingWhitespace(BufferLineAt(bufferText, cursorLine));
    const lines = pastedText.split("\n");
    // The common indent across the non-empty lines — the shared prefix of their leading whitespace.
    let common: string | null = null;
    for (const line of lines) {
        if (line.trim().length === 0) continue;
        const lead = LeadingWhitespace(line);
        if (common === null) {
            common = lead;
            continue;
        }
        let i = 0;
        while (i < common.length && i < lead.length && common[i] === lead[i]) i += 1;
        common = common.slice(0, i);
    }
    if (common === null) common = "";
    return lines
        .map((line) => {
            if (line.trim().length === 0) return "";
            return targetIndent + line.slice(common!.length);
        })
        .join("\n");
}

/** Whether a line is a Python import statement (import x [as y] / from x import y). */
function IsPythonImportLine(line: string): boolean {
    const t = line.trim();
    if (t.startsWith("import ")) {
        return /^import\s+[\w.]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w.]+(?:\s+as\s+\w+)?)*/.test(t);
    }
    if (t.startsWith("from ")) {
        return /^from\s+[\w.]+\s+import\s+.+$/.test(t);
    }
    return false;
}

/** Drop the pasted import lines the buffer already declares (the
 *  comparison is whitespace-normalized), swallowing the blank line
 *  that followed a dropped import so the paste never opens with a
 *  stray gap. */
export function DeduplicateImportLines(pastedText: string, bufferText: string): string {
    const normalize = (line: string): string => line.trim().replace(/\s+/g, " ");
    const bufferImports = new Set(
        bufferText.split("\n").filter((l) => IsPythonImportLine(l)).map(normalize)
    );
    const lines = pastedText.split("\n");
    const out: string[] = [];
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i]!;
        if (IsPythonImportLine(line) && bufferImports.has(normalize(line))) {
            // Also swallow one immediately-following blank line.
            if (i + 1 < lines.length && lines[i + 1]!.trim().length === 0) i += 1;
            continue;
        }
        out.push(line);
    }
    return out.join("\n");
}

/** The names a Python text declares at column 0 — def / class / plain
 *  assignments (annotations included; == comparisons excluded). */
function TopLevelDeclaredNames(text: string): string[] {
    const names: string[] = [];
    for (const line of text.split("\n")) {
        let m = /^def\s+([A-Za-z_]\w*)/.exec(line);
        if (m) {
            names.push(m[1]!);
            continue;
        }
        m = /^class\s+([A-Za-z_]\w*)/.exec(line);
        if (m) {
            names.push(m[1]!);
            continue;
        }
        m = /^([A-Za-z_]\w*)\s*(?::[^=]*)?=(?!=)/.exec(line);
        if (m) names.push(m[1]!);
    }
    return names;
}

/** Rename the pasted snippet's top-level declarations (def / class /
 *  column-0 assignments) that the buffer already declares, applying a
 *  numeric suffix (name_1, name_2 …) consistently to every reference
 *  within the pasted snippet. Occurrences are renamed on word
 *  boundaries; attribute access (obj.name), quoted string literals and
 *  longer identifiers (nameX) are left alone. */
export function RenameCollidingDeclarations(pastedText: string, bufferText: string): string {
    const bufferNames = new Set(TopLevelDeclaredNames(bufferText));
    if (bufferNames.size === 0) return pastedText;
    const snippetNames = TopLevelDeclaredNames(pastedText);
    // A fresh name must avoid the buffer's declarations and every declaration the pasted snippet carries.
    const taken = new Set<string>([...bufferNames, ...snippetNames]);
    const renames = new Map<string, string>();
    for (const name of snippetNames) {
        if (!bufferNames.has(name)) continue;
        let n = 1;
        while (taken.has(`${name}_${n}`)) n += 1;
        const fresh = `${name}_${n}`;
        taken.add(fresh);
        renames.set(name, fresh);
    }
    if (renames.size === 0) return pastedText;
    let out = pastedText;
    for (const [name, fresh] of renames) {
        // Declared names are strictly [A-Za-z_]\w*, so they embed in the pattern safely. The leading-separator group replaces a lookbehind (the project targets ES2020): attribute access (obj.name), quoted literals ("name") and longer identifiers (nameX) never match.
        out = out.replace(new RegExp(`(^|[^\\w.'"])${name}\\b`, "g"), (_all: string, lead: string) => lead + fresh);
    }
    return out;
}

/** Apply the three context behaviors at insertion time, in the order
 *  the editor needs them: import dedup first, then collision renames
 *  (dedup keeps declarations at column 0 where the detector looks),
 *  then indentation adaptation to the cursor line. Without a buffer
 *  to match there is no context — the paste lands unchanged. */
export function ApplyPasteContext(pastedText: string, bufferText: string | null | undefined, cursorLine: number): string {
    if (!bufferText) return pastedText;
    let out = DeduplicateImportLines(pastedText, bufferText);
    out = RenameCollidingDeclarations(out, bufferText);
    out = AdaptIndentation(out, bufferText, cursorLine);
    return out;
}
