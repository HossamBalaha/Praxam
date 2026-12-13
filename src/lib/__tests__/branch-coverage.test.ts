/**
 * branch-coverage.test.ts — unit tests for the true-branch-coverage math
 * (src/lib/branch-coverage.ts): coverage.json's two shapes normalize,
 * and the partial-branch detector pins the classic outcomes — an if
 * whose else-side never ran, a loop that only exited through break, a
 * fully-exercised decision, and the miss line that is not a decision.
 */
import {describe, expect, it} from "vitest";
import {parseCoverageValue, partialBranchLines} from "@/lib/branch-coverage";

describe("parseCoverageValue", () => {
    it("normalizes the legacy line-array shape", () => {
        expect(parseCoverageValue([1, 2, 3])).toEqual({lines: [1, 2, 3], arcs: []});
    });

    it("normalizes the {lines, arcs} shape and drops junk", () => {
        const parsed = parseCoverageValue({lines: [1, 2, "x", 0, -3], arcs: [[1, 2], [2, 3], "bad", [1]]});
        expect(parsed.lines).toEqual([1, 2]);
        expect(parsed.arcs).toEqual([[1, 2], [2, 3]]);
    });

    it("anything else is an empty file", () => {
        expect(parseCoverageValue(null)).toEqual({lines: [], arcs: []});
        expect(parseCoverageValue("x")).toEqual({lines: [], arcs: []});
    });
});

describe("partialBranchLines", () => {
    const SOURCE = [
        "def f(x):",           // 1
        "    if x > 0:",        // 2 — decision
        "        return 1",     // 3
        "    return -1",        // 4
        "",                    // 5
        "def g(xs):",          // 6
        "    for x in xs:",     // 7 — decision
        "        if x:",        // 8 — decision
        "            break",    // 9
        "    return 0",         // 10
    ].join("\n");

    it("an if that only took one side is partial", () => {
        // Executed 1,2,3 (return 1) — the false path (line 4) never ran.
        const partial = partialBranchLines(SOURCE, [1, 2, 3], [[1, 2], [2, 3]]);
        expect(partial).toEqual([2]);
    });

    it("a decision with BOTH out-arcs is fully covered", () => {
        // Line 2 jumped to 3 (true) and to 4 (false) across calls.
        const partial = partialBranchLines(SOURCE, [1, 2, 3, 4], [[1, 2], [2, 3], [2, 4], [3, 4]]);
        expect(partial).toEqual([]);
    });

    it("a for loop that only exited through break is partial (the exhausted path never ran)", () => {
        // 6→7, 7→8, 8→9 (break), 9→10 — the for header's only out-arc is
        // the body entry; the iterator-exhaustion arc never fired.
        const partial = partialBranchLines(SOURCE, [6, 7, 8, 9, 10], [[6, 7], [7, 8], [8, 9], [9, 10]]);
        expect(partial).toEqual([7, 8]);
    });

    it("a fully-exercised loop is NOT partial", () => {
        // The for header reached both the body (7→8) and the exit (7→10).
        const partial = partialBranchLines(SOURCE, [6, 7, 8, 9, 10], [[6, 7], [7, 8], [8, 9], [7, 10]]);
        expect(partial).toEqual([8]);
    });

    it("an unexecuted decision is a miss, not a partial", () => {
        const partial = partialBranchLines(SOURCE, [1], [[1, 1]]);
        expect(partial).toEqual([]);
    });

    it("non-decision lines never report", () => {
        // No branch headers among the executed lines at all.
        const partial = partialBranchLines(SOURCE, [1, 4, 10], [[1, 4], [4, 10]]);
        expect(partial).toEqual([]);
    });

    it("a multi-line condition reports at the if line (the statement's line)", () => {
        const src = [
            "if (a and",   // 1 — the statement's reported line (no colon here)
            "        b):", // 2 — the continuation
            "    x = 1",   // 3
        ].join("\n");
        // CPython reports the whole multi-line if at line 1.
        const partial = partialBranchLines(src, [1, 3], [[1, 3]]);
        expect(partial).toEqual([1]);
    });
});
