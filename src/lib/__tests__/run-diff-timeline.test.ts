/**
 * Run diff timeline tests — the LCS line diff, the counts and the
 * timing verdict.
 */
import {describe, expect, it} from "vitest";
import {
    diffCounts,
    diffLines,
    timingVerdict,
} from "@/components/run-diff-timeline-dialog";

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
