/**
 * json-records.ts — record-stream scanning for JSONL-style documents.
 *
 * A `.jsonl` / `.ndjson` file is "one JSON record per line" in the
 * canonical form, but real-world exports are often PRETTY-PRINTED —
 * each record spans MULTIPLE lines (Python `json.dumps(obj, indent=2)`
 * written per record, which is exactly what `Records.jsonl` in the
 * sample project looks like). The whole-document `JSON.parse` fails on
 * the second record ("Unexpected non-whitespace character after JSON at
 * position 87"), and a line-by-line pass fails too because no single
 * LINE is a complete JSON value.
 *
 * `scanJsonRecordStream` walks the buffer with a string- and
 * escape-aware bracket-depth scanner, extracts each top-level JSON
 * value (object, array, string or primitive), and `JSON.parse`s the
 * segments individually. The whole document must consume exactly — any
 * trailing garbage or unterminated container means it is not a record
 * stream and the caller should surface the original parse error.
 *
 * Python's `json.dumps` also emits bare `NaN` / `Infinity` (invalid
 * strict JSON but common in numeric exports) — segments that fail the
 * strict parse are retried with those literals coerced to `null`, the
 * same leniency the line-based NDJSON pass applies.
 */

/** Whitespace test shared by the scanner (JSON whitespace only). */
function isJsonWhitespace(ch: string): boolean {
    return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

/**
 * Scan `source` as a sequence of top-level JSON values separated by
 * whitespace. Returns the parsed values when the ENTIRE buffer is a
 * stream of >= 1 valid records, or null when any segment fails (the
 * caller then treats the document as plain, possibly-invalid JSON).
 *
 * The scan is single-pass O(n) over the characters plus one
 * `JSON.parse` per record — safe for the viewer's 1 MB truncation
 * window even with thousands of records.
 */
export function scanJsonRecordStream(source: string): unknown[] | null {
    const values: unknown[] = [];
    const n = source.length;
    let i = 0;
    // Skip leading whitespace, then loop one top-level value at a time.
    while (i < n && isJsonWhitespace(source[i])) i++;
    while (i < n) {
        const start = i;
        const first = source[i];
        if (first === "{" || first === "[") {
            // Container record — walk to its matching close bracket with a
            // depth counter that ignores brackets inside strings.
            let depth = 0;
            let inString = false;
            let escaped = false;
            let closed = false;
            for (; i < n; i++) {
                const ch = source[i];
                if (inString) {
                    if (escaped) escaped = false;
                    else if (ch === "\\") escaped = true;
                    else if (ch === "\"") inString = false;
                    continue;
                }
                if (ch === "\"") {
                    inString = true;
                } else if (ch === "{" || ch === "[") {
                    depth++;
                } else if (ch === "}" || ch === "]") {
                    depth--;
                    if (depth === 0) {
                        i++;
                        closed = true;
                        break;
                    }
                    // Depth going negative means an unbalanced close bracket —
                    // not a well-formed record stream.
                    if (depth < 0) return null;
                }
            }
            if (!closed) return null; // unterminated container
        } else if (first === "\"") {
            // Bare string record — scan to the closing quote.
            i++;
            let escaped = false;
            let closedString = false;
            for (; i < n; i++) {
                const ch = source[i];
                if (escaped) {
                    escaped = false;
                    continue;
                }
                if (ch === "\\") {
                    escaped = true;
                    continue;
                }
                if (ch === "\"") {
                    i++;
                    closedString = true;
                    break;
                }
            }
            if (!closedString) return null;
        } else {
            // Primitive record (number / true / false / null) — ends at the
            // first whitespace character.
            while (i < n && !isJsonWhitespace(source[i])) i++;
        }
        const raw = source.slice(start, i);
        let parsed: unknown;
        try {
            parsed = JSON.parse(raw);
        } catch {
            // Python json.dumps leniency: bare NaN / Infinity (and negated
            // Infinity) become null, matching the line-based NDJSON pass.
            const lenient = raw
                .replace(/(:\s*)NaN\b/g, "$1null")
                .replace(/(:\s*)-?Infinity\b/g, "$1null");
            try {
                parsed = JSON.parse(lenient);
            } catch {
                // A segment that is not valid JSON disqualifies the whole
                // stream — the document may simply be broken JSON.
                return null;
            }
        }
        values.push(parsed);
        // Whitespace between records (any amount, including none).
        while (i < n && isJsonWhitespace(source[i])) i++;
    }
    return values.length > 0 ? values : null;
}

/**
 * Parse a buffer that may be a whole-document JSON value OR a stream of
 * records. Returns a discriminated result:
 *
 *  - `{kind: "document", value}`        — one JSON value covers the buffer;
 *  - `{kind: "ndjson", value}`          — one record per LINE (the canonical
 *                                         .jsonl layout; kept as its own kind
 *                                         so badges/format guards can label
 *                                         it precisely);
 *  - `{kind: "records", value}`         — multi-line / pretty-printed record
 *                                         stream (value = array of records);
 *  - `{kind: "error", message}`         — nothing parsed; `message` is the
 *                                         whole-document JSON.parse error
 *                                         (what the user should see).
 */
export type JsonDocumentParse =
    | { kind: "document"; value: unknown }
    | { kind: "ndjson"; value: unknown[] }
    | { kind: "records"; value: unknown[] }
    | { kind: "error"; message: string };

/**
 * The one-shot parser behind the JSON inspector: try the whole document
 * first, then the canonical one-record-per-line NDJSON layout, then the
 * multi-record scanner for pretty-printed record streams.
 */
export function parseJsonOrRecords(content: string): JsonDocumentParse {
    try {
        return {kind: "document", value: JSON.parse(content) as unknown};
    } catch (err) {
        // 1) Canonical NDJSON — every non-empty line parses on its own.
        const lines = content
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean);
        if (lines.length >= 2) {
            const records: unknown[] = [];
            let allOk = true;
            for (const line of lines) {
                try {
                    records.push(JSON.parse(line));
                } catch {
                    // Python's json.dumps emits bare NaN / Infinity — invalid
                    // strict JSON but common in .jsonl exports. Retry with
                    // them coerced to null (the tree shows null).
                    const lenient = line
                        .replace(/(:\s*)NaN\b/g, "$1null")
                        .replace(/(:\s*)-?Infinity\b/g, "$1null");
                    try {
                        records.push(JSON.parse(lenient));
                    } catch {
                        allOk = false;
                        break;
                    }
                }
            }
            if (allOk) return {kind: "ndjson", value: records};
        }
        // 2) Pretty-printed / multi-line record stream. A single record is
        // accepted too: a whole-document parse that failed but scanned as
        // one lenient value (e.g. a pretty object containing a bare NaN)
        // is far more useful as a 1-record tree than as an error banner.
        const stream = scanJsonRecordStream(content);
        if (stream && stream.length >= 1) return {kind: "records", value: stream};
        // 3) Nothing worked — surface the ORIGINAL whole-document error.
        return {kind: "error", message: (err as Error).message};
    }
}
