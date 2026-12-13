/**
 * branch-coverage.ts — TRUE BRANCH COVERAGE on top of the run tracer's
 * arc data (src/lib/python-prelude.ts records every executed LINE and
 * every ARC (from-line → to-line) per file into coverage.json).
 *
 * A branch decision (an if/elif/while/for header) is FULLY covered only
 * when the run observed MORE THAN ONE distinct outgoing path from its
 * header line — one single out-arc means the decision always went the
 * same way (the other side of the branch never ran). Such lines are
 * "partial branches": executed, yet the decision inside them was never
 * both ways. The editor's coverage gutter marks them AMBER with a
 * dash pattern (distinct from the emerald hit stripes and the red miss
 * dots — the color-blind pattern layer in globals.css).
 *
 * Everything here is pure string/set math — unit-tested in
 * __tests__/branch-coverage.test.ts. The heuristic is deliberately
 * conservative: only REAL compound headers (`if/elif/while/for` with a
 * colon) are decisions, and only EXECUTED ones are judged (an unexecuted
 * header is already a plain "miss").
 */

/** The value shapes coverage.json can hold per file. */
export type CoverageFileValue =
    | number[]
    | {lines?: unknown; arcs?: unknown};

export interface ParsedCoverageFile {
    lines: number[];
    arcs: Array<[number, number]>;
}

/** Normalize one file's coverage entry (the legacy line-array shape OR
 * the {lines, arcs} shape) into lines + arcs. Never throws. */
export function parseCoverageValue(raw: unknown): ParsedCoverageFile {
    const lines: number[] = [];
    const arcs: Array<[number, number]> = [];
    if (Array.isArray(raw)) {
        // Legacy shape — the plain executed-lines array.
        for (const v of raw) {
            if (typeof v === "number" && Number.isFinite(v) && v > 0) lines.push(v);
        }
        return {lines, arcs};
    }
    if (raw && typeof raw === "object") {
        const obj = raw as {lines?: unknown; arcs?: unknown};
        if (Array.isArray(obj.lines)) {
            for (const v of obj.lines) {
                if (typeof v === "number" && Number.isFinite(v) && v > 0) lines.push(v);
            }
        }
        if (Array.isArray(obj.arcs)) {
            for (const pair of obj.arcs) {
                if (
                    Array.isArray(pair) &&
                    pair.length === 2 &&
                    typeof pair[0] === "number" &&
                    typeof pair[1] === "number"
                ) {
                    arcs.push([pair[0], pair[1]]);
                }
            }
        }
    }
    return {lines, arcs};
}

/** Does this SOURCE line open a branch decision? */
function isBranchHeader(lineText: string): boolean {
    // `if` / `elif` / `while` / `for` leading the line — the executable
    // decision openers (else/try are not decisions: their paths are the
    // if/except arms above them). The colon is deliberately NOT
    // required: a MULTI-LINE condition ("if (a and\n    b):") reports
    // the whole statement at the `if` line, whose text holds no colon.
    return /^\s*(if|elif|while|for)\b/.test(lineText);
}

/** The EXECUTED branch-header lines whose observed out-arc set holds
 * only ONE distinct target — the branch always went the same way.
 * Returns 1-based line numbers, ascending. Pure. */
export function partialBranchLines(
    source: string,
    lines: readonly number[],
    arcs: ReadonlyArray<readonly [number, number]>
): number[] {
    const executed = new Set(lines);
    if (executed.size === 0 || arcs.length === 0) return [];
    // Outgoing arc targets per FROM line.
    const targetsOf = new Map<number, Set<number>>();
    for (const [from, to] of arcs) {
        let set = targetsOf.get(from);
        if (!set) {
            set = new Set<number>();
            targetsOf.set(from, set);
        }
        set.add(to);
    }
    const out: number[] = [];
    const sourceLines = source.split("\n");
    for (const line of executed) {
        const text = sourceLines[line - 1];
        if (text === undefined || !isBranchHeader(text)) continue;
        const targets = targetsOf.get(line);
        // ≤ 1 distinct out-arc from an EXECUTED decision header: the
        // decision never took a second path.
        if (!targets || targets.size <= 1) out.push(line);
    }
    return out.sort((a, b) => a - b);
}
