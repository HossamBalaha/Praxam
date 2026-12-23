/**
 * minimap.test.ts — unit tests for the pure minimap math
 * (src/lib/minimap.ts) behind the FileViewer's edit-surface rail.
 */
import {describe, expect, it} from "vitest";
import {
    indentBucketOf,
    MINIMAP_DIAGNOSTIC_BAND_PX,
    MINIMAP_DIAGNOSTIC_MARK_CAP,
    MINIMAP_MAX_LINES,
    minimapDiagnosticLod,
    minimapDiagnosticMarks,
    minimapLineStats,
    minimapLineY,
    minimapScrollTargetForRatio,
    minimapShouldRender,
    minimapViewportRect,
} from "../minimap";

describe("minimapShouldRender", () => {
    it("renders for any buffer within the line cap", () => {
        expect(minimapShouldRender(1)).toBe(true);
        expect(minimapShouldRender(500)).toBe(true);
        expect(minimapShouldRender(MINIMAP_MAX_LINES)).toBe(true);
    });
    it("skips buffers past the cap (static note instead)", () => {
        expect(minimapShouldRender(MINIMAP_MAX_LINES + 1)).toBe(false);
        expect(minimapShouldRender(100_000)).toBe(false);
    });
});

describe("indentBucketOf (leading-whitespace → 3 gray tones)", () => {
    it("flush lines are bucket 0", () => {
        expect(indentBucketOf("def f():")).toBe(0);
        expect(indentBucketOf("  x = 1")).toBe(0); // 2 columns
        expect(indentBucketOf("   y")).toBe(0); // 3 columns
        expect(indentBucketOf("")).toBe(0);
    });
    it("one level (4–7 columns) is bucket 1 — spaces OR tabs", () => {
        expect(indentBucketOf("    x = 1")).toBe(1); // 4 spaces
        expect(indentBucketOf("\tx")).toBe(1); // 1 tab = 4 columns
        expect(indentBucketOf("\t a")).toBe(1); // 5 columns
        expect(indentBucketOf("       z")).toBe(1); // 7 columns
    });
    it("deep (8+ columns) is bucket 2", () => {
        expect(indentBucketOf("        deep")).toBe(2); // 8 spaces
        expect(indentBucketOf("\t\tvalue")).toBe(2); // 2 tabs
        expect(indentBucketOf("\t    mixed")).toBe(2); // 4+4 columns
    });
    it("stops scanning at the first code character", () => {
        // whitespace AFTER code never counts.
        expect(indentBucketOf("x = 1    ")).toBe(0);
        expect(indentBucketOf("if a\tb:")).toBe(0);
    });
});

describe("minimapLineY (1px per line, squeezed beyond rail height)", () => {
    it("is exactly the line index while the buffer fits the rail", () => {
        expect(minimapLineY(0, 10, 100)).toBe(0);
        expect(minimapLineY(9, 10, 100)).toBe(9);
        expect(minimapLineY(99, 100, 100)).toBe(99);
    });
    it("squeezes proportionally when there are more lines than pixels", () => {
        expect(minimapLineY(0, 200, 100)).toBe(0);
        expect(minimapLineY(100, 200, 100)).toBe(50);
        expect(minimapLineY(199, 200, 100)).toBe(99); // clamped to the last row
    });
    it("degenerates safely on empty geometry", () => {
        expect(minimapLineY(5, 0, 100)).toBe(0);
        expect(minimapLineY(5, 10, 0)).toBe(0);
    });
});

describe("minimapViewportRect (the translucent indicator)", () => {
    it("fills the rail (pinned at the top) when nothing can scroll", () => {
        const r = minimapViewportRect({scrollTop: 0, scrollHeight: 400, clientHeight: 400}, 200);
        expect(r.top).toBe(0);
        expect(r.height).toBe(200);
    });
    it("maps the visible share of the content to the rail height", () => {
        // 100px viewport over 400px content → a quarter of the rail.
        const r = minimapViewportRect({scrollTop: 0, scrollHeight: 400, clientHeight: 100}, 200);
        expect(r.height).toBeCloseTo(50, 5);
        expect(r.top).toBe(0);
    });
    it("advances proportionally with scrollTop and clamps at the bottom", () => {
        const half = minimapViewportRect({scrollTop: 150, scrollHeight: 400, clientHeight: 100}, 200);
        expect(half.height).toBeCloseTo(50, 5);
        // scrollable = 300; scrollTop/scrollable = 0.5 → top = 0.5 * (200-50)
        expect(half.top).toBeCloseTo(75, 5);
        const end = minimapViewportRect({scrollTop: 300, scrollHeight: 400, clientHeight: 100}, 200);
        expect(end.top).toBeCloseTo(150, 5); // 200 - 50
        const past = minimapViewportRect({scrollTop: 9999, scrollHeight: 400, clientHeight: 100}, 200);
        expect(past.top).toBeCloseTo(150, 5); // clamped
    });
    it("never lets the handle vanish (min 8px)", () => {
        const tiny = minimapViewportRect({scrollTop: 0, scrollHeight: 1_000_000, clientHeight: 10}, 100);
        expect(tiny.height).toBe(8);
    });
});

describe("minimapScrollTargetForRatio (click / drag → scrollTop)", () => {
    it("centers the viewport on the clicked ratio", () => {
        // Halfway down a 400px doc with a 100px viewport → 150.
        expect(minimapScrollTargetForRatio(0.5, {scrollHeight: 400, clientHeight: 100})).toBe(150);
    });
    it("clamps to [0, scrollable]", () => {
        expect(minimapScrollTargetForRatio(0, {scrollHeight: 400, clientHeight: 100})).toBe(0);
        expect(minimapScrollTargetForRatio(-1, {scrollHeight: 400, clientHeight: 100})).toBe(0);
        expect(minimapScrollTargetForRatio(1, {scrollHeight: 400, clientHeight: 100})).toBe(300);
        expect(minimapScrollTargetForRatio(2, {scrollHeight: 400, clientHeight: 100})).toBe(300);
    });
    it("non-scrollable containers stay at 0", () => {
        expect(minimapScrollTargetForRatio(0.7, {scrollHeight: 100, clientHeight: 100})).toBe(0);
    });
});

describe("minimapLineStats (per-line density inputs)", () => {
    it("splits on newlines and buckets + trims each line", () => {
        const stats = minimapLineStats("top\n  two\n    deep\n");
        expect(stats).toEqual([
            {bucket: 0, length: 3},
            {bucket: 0, length: 3}, // 2 leading spaces → bucket 0, len "two"
            {bucket: 1, length: 4}, // 4 leading spaces → bucket 1, len "deep"
            {bucket: 0, length: 0}, // trailing newline's empty line
        ]);
    });
    it("tabs count toward the bucket but not the bar length", () => {
        const stats = minimapLineStats("\tvalue");
        expect(stats[0].bucket).toBe(1);
        expect(stats[0].length).toBe(5);
    });
    it("trailing whitespace still paints bar width (only leading trims)", () => {
        const stats = minimapLineStats("abc   ");
        expect(stats[0].length).toBe(6);
    });
});

describe("minimapDiagnosticMarks (the capped mark set)", () => {
    it("dedupes lines, keeps error when a line carries both, sorts ascending", () => {
        // inputs are 1-based line numbers; the mark's `line` is the 0-based index.
        const {marks, capped} = minimapDiagnosticMarks([5, 3, 3], [5, 2]);
        expect(marks).toEqual([
            {line: 1, severity: "warning"},
            {line: 2, severity: "error"},
            {line: 4, severity: "error"},
        ]);
        expect(capped).toBe(0);
    });

    it("drops marks past the cap and reports the count", () => {
        const lines = Array.from({length: MINIMAP_DIAGNOSTIC_MARK_CAP + 100}, (_, i) => i + 1);
        const {marks, capped} = minimapDiagnosticMarks(lines, []);
        expect(marks).toHaveLength(MINIMAP_DIAGNOSTIC_MARK_CAP);
        expect(capped).toBe(100);
    });
});

describe("minimapDiagnosticLod (dynamic level-of-detail)", () => {
    /** Build `count` 1-based line numbers spread evenly over `lineCount` lines. */
    const spreadLines = (count: number, lineCount: number): number[] =>
        Array.from({length: count}, (_, i) => 1 + Math.floor((i * lineCount) / count));

    it("keeps EXACT marks at and under the cap (boundary: exactly the cap)", () => {
        const at = spreadLines(MINIMAP_DIAGNOSTIC_MARK_CAP, 8000);
        const lod = minimapDiagnosticLod(at, [], 8000, 400);
        expect(lod.mode).toBe("marks");
        if (lod.mode === "marks") {
            expect(lod.marks).toHaveLength(MINIMAP_DIAGNOSTIC_MARK_CAP);
            expect(lod.capped).toBe(0);
        }
    });

    it("aggregates into bands past the cap (boundary: cap + 1)", () => {
        const over = spreadLines(MINIMAP_DIAGNOSTIC_MARK_CAP + 1, 8000);
        const lod = minimapDiagnosticLod(over, [], 8000, 400);
        expect(lod.mode).toBe("bands");
        if (lod.mode === "bands") {
            // every mark is accounted for — nothing dropped.
            expect(lod.total).toBe(MINIMAP_DIAGNOSTIC_MARK_CAP + 1);
            expect(lod.bands.reduce((sum, b) => sum + b.errors + b.warnings, 0)).toBe(MINIMAP_DIAGNOSTIC_MARK_CAP + 1);
        }
    });

    it("band math: one band per ~24px slice, y = bandIndex × 24, clamped height", () => {
        // 800 lines squeezed into a 400px rail → 2 lines per pixel →
        // 1-based lines 1..48 (0-based 0..47) map to y 0..23 = band 0.
        // 650 marks force bands mode past a forcing cap of 500 (the
        // default cap is 2,000 — an explicit smaller one keeps the
        // fixture's geometry tiny).
        const errors = Array.from({length: 50}, (_, i) => i + 1); // lines 1..50 → bands 0-1
        const warnings = Array.from({length: 600}, (_, i) => 500 + i); // lines 500..1100 → deep bands
        const lod = minimapDiagnosticLod(errors, warnings, 800, 400, 500);
        expect(lod.mode).toBe("bands");
        if (lod.mode === "bands") {
            const band0 = lod.bands.find((b) => b.y === 0);
            expect(band0).toBeDefined();
            expect(band0!.errors).toBe(48);
            expect(band0!.warnings).toBe(0);
            expect(band0!.severity).toBe("error");
            const band12 = lod.bands.find((b) => b.y === 12 * MINIMAP_DIAGNOSTIC_BAND_PX);
            expect(band12).toBeDefined();
            expect(band12!.severity).toBe("warning");
            // 1-based lines 500..800 (the ones within lineCount) map to
            // y 249..399 → bands 10..16; lines past lineCount are skipped.
            const lateWarnings = lod.bands.filter((b) => b.y >= 240).reduce((s, b) => s + b.warnings, 0);
            expect(lateWarnings).toBe(301);
        }
    });

    it("clamps the last band's height to the rail bottom", () => {
        // 600 marks over 600 lines in a 410px rail: the deepest line maps
        // to y 409 → band 17 (y 408), only 2px of the rail left. A forcing
        // cap of 500 keeps the fixture in bands mode.
        const errors = Array.from({length: 600}, (_, i) => i + 1);
        const lod = minimapDiagnosticLod(errors, [], 600, 410, 500);
        if (lod.mode === "bands") {
            const last = lod.bands.at(-1)!;
            expect(last.y).toBe(408);
            expect(last.height).toBe(2);
        } else {
            throw new Error("expected bands mode");
        }
    });

    it("dominance: the higher count wins and ties go to error", () => {
        // 3 errors + 1 warning in band 0 → error; 1 error + 3 warnings in
        // band 1 → warning; 2 + 2 in band 2 → error (tie → stronger signal).
        // A tiny cap forces bands mode over the small fixture.
        const errors = [1, 2, 3, 25, 26, 49, 50];
        const warnings = [4, 27, 28, 29, 51, 52];
        const lod = minimapDiagnosticLod(errors, warnings, 100, 100, 5);
        if (lod.mode === "bands") {
            const b0 = lod.bands.find((b) => b.y === 0)!;
            expect(b0.severity).toBe("error");
            expect(b0.errors).toBe(3);
            expect(b0.warnings).toBe(1);
            const b24 = lod.bands.find((b) => b.y === 24)!;
            expect(b24.severity).toBe("warning");
            const b48 = lod.bands.find((b) => b.y === 48)!;
            expect(b48.errors).toBe(2);
            expect(b48.warnings).toBe(2);
            expect(b48.severity).toBe("error");
        } else {
            throw new Error("expected bands mode");
        }
    });

    it("squeezed files band by mapped pixel, not raw line number", () => {
        // 8000 lines in a 400px rail → 20 lines per pixel; marks spread over
        // the whole file land in bands across the whole rail. A forcing cap
        // of 500 keeps the fixture in bands mode.
        const errors = spreadLines(600, 8000);
        const lod = minimapDiagnosticLod(errors, [], 8000, 400, 500);
        if (lod.mode === "bands") {
            expect(lod.bands.length).toBeGreaterThan(10);
            expect(lod.bands[0]!.y).toBe(0);
            expect(lod.bands.at(-1)!.y).toBeGreaterThanOrEqual(400 - MINIMAP_DIAGNOSTIC_BAND_PX);
        }
    });
});
