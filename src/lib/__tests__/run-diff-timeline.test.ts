/**
 * Run diff timeline tests — the LCS line diff, the counts, the
 * timing verdict and the Variables comparison of the two recorded
 * traces' final states.
 */
import {describe, expect, it} from "vitest";
import {
    diffCounts,
    diffFinalLocals,
    diffLines,
    timingVerdict,
} from "@/components/run-diff-timeline-dialog";
import type {TimeTravelTrace} from "@/components/time-travel-debugger";

describe("the stdout line diff", () => {
    it("reports identical outputs as all-same rows", () => {
        const rows = diffLines(["a", "b"], ["a", "b"]);
        expect(rows.every((r) => r.kind === "same")).toBe(true);
        expect(diffCounts(rows)).toEqual({added: 0, removed: 0});
    });

    it("marks additions and removals in order", () => {
        const rows = diffLines(["one", "two", "three"], ["one", "TWO", "three", "four"]);
        const kinds = rows.map((r) => r.kind).join(",");
        expect(kinds).toContain("same");        // one
        expect(rows.some((r) => r.kind === "del" && r.text === "two")).toBe(true);
        expect(rows.some((r) => r.kind === "add" && r.text === "TWO")).toBe(true);
        expect(rows.some((r) => r.kind === "add" && r.text === "four")).toBe(true);
        const counts = diffCounts(rows);
        expect(counts.added).toBe(2);
        expect(counts.removed).toBe(1);
    });

    it("handles empty sides", () => {
        expect(diffLines([], ["x"])).toEqual([{kind: "add", text: "x"}]);
        expect(diffLines(["x"], [])).toEqual([{kind: "del", text: "x"}]);
        expect(diffLines([], [])).toEqual([]);
    });
});

describe("the timing verdict", () => {
    it("flags slower, faster and unchanged pairs", () => {
        expect(timingVerdict(1000, 2100)).toBe("2.1× slower than the baseline");
        expect(timingVerdict(2000, 1000)).toBe("2.0× faster than the baseline");
        expect(timingVerdict(1000, 1020)).toBe("timing unchanged");
        expect(timingVerdict(0, 100)).toBe("—");
    });
});

/** A trace whose final event's locals are exactly `locals`. */
function traceWithFinals(locals: Record<string, string>): TimeTravelTrace {
    return {
        ok: true,
        fileName: "sample.py",
        totalEvents: 1,
        capped: false,
        stdout: [],
        events: [{line: 1, event: "line", locals}],
    };
}

describe("the final-state variables comparison", () => {
    it("returns null without a full pair of traces", () => {
        expect(diffFinalLocals([])).toBeNull();
        expect(diffFinalLocals([traceWithFinals({a: "1"})])).toBeNull();
    });

    it("unions the two final states, sorted, with changed markers", () => {
        // NEWEST-first pair (the store's order): older = index 1.
        const pair = [
            traceWithFinals({a: "2", c: "3"}),
            traceWithFinals({a: "1", b: "'x'"}),
        ];
        expect(diffFinalLocals(pair)).toEqual([
            {name: "a", a: "1", b: "2", changed: true},
            {name: "b", a: "'x'", b: null, changed: true},
            {name: "c", a: null, b: "3", changed: true},
        ]);
    });

    it("marks identical variables as unchanged", () => {
        const pair = [
            traceWithFinals({same: "42"}),
            traceWithFinals({same: "42"}),
        ];
        expect(diffFinalLocals(pair)).toEqual([
            {name: "same", a: "42", b: "42", changed: false},
        ]);
    });

    it("filters dunder names from both sides", () => {
        const pair = [
            traceWithFinals({"__name__": "__main__", keep: "new"}),
            traceWithFinals({"__name__": "__main__", keep: "old"}),
        ];
        expect(diffFinalLocals(pair)).toEqual([
            {name: "keep", a: "old", b: "new", changed: true},
        ]);
    });
});
