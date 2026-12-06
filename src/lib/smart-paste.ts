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
