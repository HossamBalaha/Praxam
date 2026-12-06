/**
 * The IN-IDE DATA PROFILER — the column-profile card deck's math:
 * point it at any tabular data (CSV text, a loaded sheet, a SQLite
 * result) and every column gets an instant profile card: inferred
 * kind, missing count, unique count, the numeric five-number summary
 * (min / p25 / median / p75 / max), mean and standard deviation, the
 * IQR outlier count, an 8-bucket histogram, and the top values for
 * text columns.
 *
 * Pure functions over string[][] (the universal table shape the IDE's
 * data surfaces already use — CSV views, sheets, SQL results): no DOM,
 * no fs, fully unit-tested.
 */

/** One column's profile card. */
export interface ColumnProfile {
    /** The 1-based column index. */
    index: number;
    header: string;
    kind: "numeric" | "text" | "boolean" | "mixed";
    /** Rows examined (excludes the header). */
    count: number;
    /** Empty / blank cells. */
    missing: number;
    /** Distinct non-missing values. */
    unique: number;
    /** The five-number summary + moments (numeric only). */
    numeric?: {
        min: number;
        p25: number;
        median: number;
        p75: number;
        max: number;
        mean: number;
        std: number;
        /** Values beyond 1.5 × IQR of the quartiles. */
        outliers: number;
        /** The 8-bucket histogram of the non-outlier range. */
        histogram: Array<{bucket: number; count: number}>;
    };
    /** The most frequent values (text + boolean, top 3). */
    topValues: Array<{value: string; count: number}>;
}

/** Parse raw CSV text into rows (splitting on newlines and commas —
 *  the pragmatic parser for profiling: quoted commas are respected
 *  with a small state machine). */
export function parseCsvRows(text: string, limit = 5_000): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = "";
    let quoted = false;
    const pushField = () => {
        row.push(field);
        field = "";
    };
    const pushRow = () => {
        pushField();
        if (row.some((c) => c.trim().length > 0)) rows.push(row);
        row = [];
    };
    for (let i = 0; i < text.length && rows.length <= limit; i++) {
        const ch = text[i]!;
        if (quoted) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    quoted = false;
                }
            } else {
                field += ch;
            }
        } else if (ch === '"') {
            quoted = true;
        } else if (ch === ",") {
            pushField();
        } else if (ch === "\n") {
            pushRow();
        } else if (ch === "\r") {
            /* skip — the \n follows */
        } else {
            field += ch;
        }
    }
    if (field.length > 0 || row.length > 0) pushRow();
    return rows;
}

/** Is one cell a number (int, float, scientific, thousands commas)? */
function isNumericCell(cell: string): boolean {
    const t = cell.trim().replace(/,/g, "");
    return t.length > 0 && Number.isFinite(Number(t));
}

/** The p-quantile of SORTED values (linear interpolation). */
function quantile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const pos = (sorted.length - 1) * p;
    const base = Math.floor(pos);
    const rest = pos - base;
    const next = sorted[base + 1] ?? sorted[base]!;
    return sorted[base]! + rest * (next - sorted[base]!);
}

/** The 8-bucket histogram of values within [lo, hi]. */
function histogram(values: number[], lo: number, hi: number): Array<{bucket: number; count: number}> {
    const out = Array.from({length: 8}, (_, i) => ({bucket: i + 1, count: 0}));
    if (values.length === 0) return out;
    const span = hi - lo || 1;
    for (const v of values) {
        const idx = Math.min(7, Math.max(0, Math.floor(((v - lo) / span) * 8)));
        out[idx]!.count++;
    }
    return out;
}

/** Profile every column of a table (rows[0] is the header row). */
export function profileColumns(rows: string[][]): ColumnProfile[] {
    if (rows.length === 0) return [];
    const header = rows[0]!.map((h, i) => h.trim() || `Column ${i + 1}`);
    const body = rows.slice(1);
    const width = header.length;
    const profiles: ColumnProfile[] = [];
    for (let c = 0; c < width; c++) {
        const cells = body.map((r) => r[c] ?? "");
        const present = cells.filter((v) => v.trim().length > 0);
        const missing = cells.length - present.length;
        const uniques = new Map<string, number>();
        for (const v of present) uniques.set(v, (uniques.get(v) ?? 0) + 1);
        const numericCells = present.filter(isNumericCell);
        const booleanCells = present.filter((v) => /^(true|false|yes|no)$/i.test(v.trim()));
        // Kind inference: numeric when ALL present cells are numbers;
        // boolean when all are booleans; mixed when some are numeric.
        let kind: ColumnProfile["kind"] = "text";
        if (present.length > 0 && numericCells.length === present.length) kind = "numeric";
        else if (present.length > 0 && booleanCells.length === present.length) kind = "boolean";
        else if (numericCells.length > 0) kind = "mixed";
        const profile: ColumnProfile = {
            index: c + 1,
            header: header[c]!,
            kind,
            count: body.length,
            missing,
            unique: uniques.size,
            topValues: [...uniques.entries()]
                .sort((a, b) => b[1] - a[1])
                .slice(0, 3)
                .map(([value, count]) => ({value, count})),
        };
        if (kind === "numeric" && numericCells.length > 0) {
            const numbers = numericCells.map(Number);
            const sorted = [...numbers].sort((a, b) => a - b);
            const min = sorted[0]!;
            const max = sorted[sorted.length - 1]!;
            const median = quantile(sorted, 0.5);
            const p25 = quantile(sorted, 0.25);
            const p75 = quantile(sorted, 0.75);
            const mean = numbers.reduce((a, b) => a + b, 0) / numbers.length;
            const std = Math.sqrt(
                numbers.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, numbers.length)
            );
            const iqr = p75 - p25;
            const lo = p25 - 1.5 * iqr;
            const hi = p75 + 1.5 * iqr;
            const outliers = numbers.filter((v) => v < lo || v > hi).length;
            profile.numeric = {
                min,
                p25,
                median,
                p75,
                max,
                mean,
                std,
                outliers,
                // The histogram excludes the outliers (the inlier range),
                // so one wild value does not flatten every bucket.
                histogram: histogram(
                    numbers.filter((v) => v >= lo && v <= hi),
                    Math.max(min, lo),
                    Math.min(max, hi)
                ),
            };
        }
        profiles.push(profile);
    }
    return profiles;
}

/** Format one number for a profile card (compact, at most 4 decimals). */
export function formatProfileNumber(n: number): string {
    if (!Number.isFinite(n)) return "—";
    if (Number.isInteger(n) && Math.abs(n) < 1e15) return n.toLocaleString();
    if (Math.abs(n) >= 1000 || Math.abs(n) < 0.001) return n.toExponential(2);
    return Number(n.toFixed(4)).toString();
}
