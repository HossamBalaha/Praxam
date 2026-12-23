/**
 * code-smell-refactor.test.ts — the Code Smell Detector's "Preview &
 * apply" flow's PURE halves (lib/code-smells.ts):
 *
 *  1. the region model — smellRegionRange clips to the buffer's bounds
 *     (± the radius around the smell line), extractSmellRegion returns
 *     the RAW lines (no numbering), and applyRegionRefactor splices a
 *     replacement over the 1-based inclusive range without ever
 *     growing the file on stale bounds.
 *  2. buildSmellRegionRefactorPrompt — the direct-call prompt carries
 *     the smell (kind + line + evidence + detail), the region bounds,
 *     the line-numbered snippet and the single-fence answer contract
 *     (the fence language follows the file's language id).
 *  3. the fence language mapping shared with the chat prompt.
 */
import {describe, expect, it} from "vitest";
import {
    applyRegionRefactor,
    buildSmellRegionRefactorPrompt,
    type CodeSmell,
    extractSmellRegion,
    smellFenceLanguage,
    smellRegionRange,
} from "@/lib/code-smells";

/** A small source with numbered, single-line rows for stable assertions. */
const SOURCE = Array.from({length: 30}, (_, i) => `line-${i + 1}`).join("\n");

describe("smellRegionRange — the refactor region's bounds", () => {
    it("spans ±8 lines around the smell, clipped to the buffer", () => {
        expect(smellRegionRange(SOURCE, 15)).toEqual({first: 7, last: 23});
        // Near the top: clipped to line 1.
        expect(smellRegionRange(SOURCE, 3)).toEqual({first: 1, last: 11});
        // Near the bottom: clipped to the last line.
        expect(smellRegionRange(SOURCE, 29)).toEqual({first: 21, last: 30});
        // A custom radius is honored.
        expect(smellRegionRange(SOURCE, 15, 2)).toEqual({first: 13, last: 17});
    });

    it("never returns an inverted or empty range on degenerate inputs", () => {
        expect(smellRegionRange("", 5)).toEqual({first: 1, last: 1});
        expect(smellRegionRange("one line", 99)).toEqual({first: 1, last: 1});
    });
});

describe("extractSmellRegion — the before side", () => {
    it("returns the RAW region text (no line numbers), clipped to bounds", () => {
        expect(extractSmellRegion(SOURCE, 1, 3)).toBe("line-1\nline-2\nline-3");
        expect(extractSmellRegion(SOURCE, 28, 99)).toBe("line-28\nline-29\nline-30");
        expect(extractSmellRegion(SOURCE, 5, 4)).toBe("");
    });
});

describe("applyRegionRefactor — the Apply splice", () => {
    it("replaces the 1-based inclusive range with the replacement's lines", () => {
        const next = applyRegionRefactor(SOURCE, 2, 4, "a\nb");
        expect(next.split("\n").slice(0, 5)).toEqual(["line-1", "a", "b", "line-5", "line-6"]);
        // Three lines swapped for two → 29 total, tail intact.
        expect(next.split("\n")).toHaveLength(29);
        expect(next.endsWith("line-30")).toBe(true);
    });

    it("round-trips with extractSmellRegion (region swap keeps the rest byte-identical)", () => {
        const {first, last} = smellRegionRange(SOURCE, 10);
        const region = extractSmellRegion(SOURCE, first, last);
        const swapped = applyRegionRefactor(SOURCE, first, last, `/* new */\n${region}`);
        const lines = swapped.split("\n");
        // The insertion adds one line at the region's head; the region
        // itself still occupies its original positions after it.
        expect(lines[first - 1]).toBe("/* new */");
        expect(lines[first]).toBe(`line-${first}`);
        expect(lines[last]).toBe(`line-${last}`);
        expect(lines[last + 1]).toBe(`line-${last + 1}`);
        expect(swapped.endsWith("line-30")).toBe(true);
    });

    it("clips stale bounds so the splice can never grow the file", () => {
        const next = applyRegionRefactor(SOURCE, 25, 999, "x");
        expect(next.split("\n")).toHaveLength(25);
        expect(next.split("\n")[24]).toBe("x");
    });

    it("accepts an empty replacement (a pure deletion of the region)", () => {
        const next = applyRegionRefactor(SOURCE, 1, 2, "");
        expect(next.split("\n")[0]).toBe("line-3");
        expect(next.split("\n")).toHaveLength(28);
    });
});

describe("buildSmellRegionRefactorPrompt — the direct-call prompt", () => {
    const smell: CodeSmell = {
        kind: "long-function",
        line: 15,
        evidence: "120 lines",
        detail: "Top-level def run spans 120 body lines.",
    };

    it("carries the smell, the region bounds and the line-numbered snippet", () => {
        const prompt = buildSmellRegionRefactorPrompt(smell, "app.py", SOURCE);
        expect(prompt).toContain("long-function");
        expect(prompt).toContain("app.py");
        expect(prompt).toContain("line 15");
        expect(prompt).toContain("120 lines");
        expect(prompt).toContain("lines 7–23");
        // The snippet is line-numbered around the smell, exactly the
        // region the answer must replace (5-wide, space-padded rows).
        expect(prompt).toContain("    7 | line-7");
        expect(prompt).toContain("   23 | line-23");
        expect(prompt).not.toContain("    6 | ");
        expect(prompt).not.toContain("   24 | ");
    });

    it("pins the single-fence answer contract (no prose, no line numbers)", () => {
        const prompt = buildSmellRegionRefactorPrompt(smell, "app.py", SOURCE);
        expect(prompt).toContain("Return ONLY the complete refactored region");
        expect(prompt).toContain("inside a single markdown code fence");
        expect(prompt).toContain("no line numbers");
    });

    it("fences as python by default and javascript for JS-like ids", () => {
        expect(smellFenceLanguage(undefined)).toBe("python");
        expect(smellFenceLanguage("python")).toBe("python");
        expect(smellFenceLanguage("typescript")).toBe("javascript");
        expect(buildSmellRegionRefactorPrompt(smell, "app.py", SOURCE, "typescript")).toContain("```javascript");
        expect(buildSmellRegionRefactorPrompt(smell, "app.py", SOURCE)).toContain("```python");
    });
});
