/**
 * minimap-quadtree.test — unit tests for the diagnostic-marks spatial
 * index in src/lib/minimap.ts: the pure Quadtree class (insert /
 * queryRange over line→x/y rects) plus the minimapDiagnosticQuadtree
 * builder that maps diagnostic lines to their exact right-edge rects.
 *
 *  1. INSERT — in-bounds items land and count; out-of-bounds rects are
 *     refused without a count; the size covers every level.
 *  2. RANGE QUERY — only intersecting items return; an empty range
 *     returns nothing; the full bounds return everything.
 *  3. BOUNDARIES — pixel-style half-open edges: a rect exactly at the
 *     right/bottom border still fits, one past it is refused; an
 *     edge-touching query finds its item but a flush-adjacent one does
 *     not; center-straddling items stay at the splitting node so no
 *     query ever sees a duplicate.
 *  4. BUILDER — per-line geometry is the exact minimapLineY mapping;
 *     out-of-range lines never enter the tree; degenerate rails build
 *     an empty tree; the 2,000-mark cap holds.
 */
import {describe, expect, it} from "vitest";
import {
    MINIMAP_DIAGNOSTIC_MARK_CAP,
    MINIMAP_DIAGNOSTIC_MARK_INSET,
    MINIMAP_DIAGNOSTIC_MARK_PX,
    minimapDiagnosticQuadtree,
    minimapLineY,
    Quadtree,
    type MinimapDiagnosticMark,
    type MinimapQuadtreeItem,
    type MinimapRect,
} from "../minimap";

/** One mark item with a 2×2 tick rect at (x, y) — the paint's geometry. */
function tickAt(x: number, y: number, line: number, severity: "error" | "warning" = "error"): MinimapQuadtreeItem {
    const mark: MinimapDiagnosticMark = {line, severity};
    return {rect: {x, y, w: 2, h: 2}, mark};
}

/** The lines a query's items carry, sorted ascending — order-free compare. */
function linesOf(items: readonly MinimapQuadtreeItem[]): number[] {
    return items.map((i) => i.mark.line).sort((a, b) => a - b);
}

describe("Quadtree.insert", () => {
    it("accepts items inside the bounds and counts every level", () => {
        const tree = new Quadtree({x: 0, y: 0, w: 100, h: 100});
        expect(tree.insert(tickAt(50, 50, 1))).toBe(true);
        expect(tree.insert(tickAt(10, 90, 2))).toBe(true);
        expect(tree.size).toBe(2);
    });

    it("refuses rects entirely outside the bounds without counting them", () => {
        const tree = new Quadtree({x: 0, y: 0, w: 100, h: 100});
        expect(tree.insert(tickAt(200, 200, 1))).toBe(false);
        expect(tree.insert(tickAt(-10, 50, 2))).toBe(false);
        expect(tree.size).toBe(0);
    });

    it("subdivides past the leaf capacity and still finds every item", () => {
        // capacity 2 — 17 items across the bounds force several splits.
        const tree = new Quadtree({x: 0, y: 0, w: 64, h: 64}, 2);
        for (let i = 0; i < 17; i++) tree.insert(tickAt((i * 7) % 62, (i * 11) % 62, i));
        expect(tree.size).toBe(17);
        const all = tree.queryRange({x: 0, y: 0, w: 64, h: 64});
        expect(all).toHaveLength(17);
        expect(linesOf(all)).toEqual([...Array(17).keys()]);
    });

    it("keeps center-straddling items at the splitting node — queries never duplicate", () => {
        // A 2-wide rect at x 31..33 straddles the x=32 center line.
        const tree = new Quadtree({x: 0, y: 0, w: 64, h: 64}, 1);
        tree.insert(tickAt(31, 10, 1));
        tree.insert(tickAt(31, 20, 2));
        const all = tree.queryRange({x: 0, y: 0, w: 64, h: 64});
        expect(all).toHaveLength(2);
        expect(linesOf(all)).toEqual([1, 2]);
    });
});

describe("Quadtree.queryRange", () => {
    it("returns only the items whose rects intersect the range", () => {
        const tree = new Quadtree({x: 0, y: 0, w: 100, h: 400});
        tree.insert(tickAt(50, 0, 1));
        tree.insert(tickAt(50, 100, 2));
        tree.insert(tickAt(50, 150, 3));
        tree.insert(tickAt(50, 200, 4));
        tree.insert(tickAt(50, 300, 5));
        const slice: MinimapRect = {x: 0, y: 100, w: 100, h: 100};
        // y 100..199 — the tick at y 200 starts at the slice's far edge
        // and shares no interior with it (half-open edges).
        expect(linesOf(tree.queryRange(slice))).toEqual([2, 3]);
    });

    it("culls a dense quadrant to the queried band without scanning the rest", () => {
        // 2,000 marks spread down a 400px rail — the whole cap's worth.
        const tree = new Quadtree({x: 0, y: 0, w: 64, h: 400});
        for (let i = 0; i < MINIMAP_DIAGNOSTIC_MARK_CAP; i++) tree.insert(tickAt(61, i % 400, i));
        const band: MinimapRect = {x: 60, y: 120, w: 4, h: 60};
        const lines = linesOf(tree.queryRange(band));
        expect(lines.length).toBeGreaterThan(0);
        for (const item of tree.queryRange(band)) {
            // a 2px-tall tick at y 119 straddles into the band [120, 180).
            expect(item.rect.y).toBeGreaterThanOrEqual(119);
            expect(item.rect.y).toBeLessThanOrEqual(179);
        }
        // A y-band far from any mark returns nothing — no false positives.
        expect(tree.queryRange({x: 60, y: 500, w: 4, h: 50})).toEqual([]);
    });

    it("an empty (zero-area) range returns nothing", () => {
        const tree = new Quadtree({x: 0, y: 0, w: 100, h: 100});
        tree.insert(tickAt(50, 50, 1));
        expect(tree.queryRange({x: 50, y: 50, w: 0, h: 0})).toEqual([]);
        expect(tree.queryRange({x: 0, y: 0, w: 100, h: 0})).toEqual([]);
    });

    it("clear() empties the tree while keeping the bounds usable", () => {
        const tree = new Quadtree({x: 0, y: 0, w: 100, h: 100}, 1);
        for (let i = 0; i < 10; i++) tree.insert(tickAt(10 + i, 10 + i, i));
        tree.clear();
        expect(tree.size).toBe(0);
        expect(tree.queryRange({x: 0, y: 0, w: 100, h: 100})).toEqual([]);
        // the rebuilt tree accepts and finds items again.
        tree.insert(tickAt(50, 50, 99));
        expect(tree.size).toBe(1);
        expect(linesOf(tree.queryRange({x: 0, y: 0, w: 100, h: 100}))).toEqual([99]);
    });
});

describe("Quadtree boundary cases (pixel-style half-open edges)", () => {
    it("a rect flush with the far border fits; one past it is refused", () => {
        const tree = new Quadtree({x: 0, y: 0, w: 64, h: 400});
        // x 61..63 sits inside 0..64; x 64..66 starts exactly past it.
        expect(tree.insert(tickAt(61, 10, 1))).toBe(true);
        expect(tree.insert(tickAt(64, 10, 2))).toBe(false);
        expect(tree.size).toBe(1);
        // the same half-open rule on y: y 398..400 fits, y 400.. is out.
        expect(tree.insert(tickAt(61, 398, 3))).toBe(true);
        expect(tree.insert(tickAt(61, 400, 4))).toBe(false);
        expect(tree.size).toBe(2);
    });

    it("an edge-touching query finds its item, a flush-adjacent one does not", () => {
        const tree = new Quadtree({x: 0, y: 0, w: 64, h: 400});
        tree.insert(tickAt(61, 40, 1));
        // the query y 40..42 touches the rect's interior at 40..41.
        expect(linesOf(tree.queryRange({x: 0, y: 40, w: 64, h: 2}))).toEqual([1]);
        // the query starting at the rect's far edge (42) shares no interior.
        expect(tree.queryRange({x: 0, y: 42, w: 64, h: 2})).toEqual([]);
    });

    it("negative and fractional coordinates work the same as positive integers", () => {
        const tree = new Quadtree({x: -10, y: -10, w: 20, h: 20}, 1);
        expect(tree.insert(tickAt(-10, -10, 1))).toBe(true);
        expect(tree.insert(tickAt(-1.5, 3.25, 2))).toBe(true);
        expect(linesOf(tree.queryRange({x: -10, y: -10, w: 20, h: 20}))).toEqual([1, 2]);
        expect(linesOf(tree.queryRange({x: -2, y: 3, w: 1, h: 1}))).toEqual([2]);
    });
});

describe("minimapDiagnosticQuadtree (the builder)", () => {
    /** 1-based error line numbers 1..count. */
    const errorLines = (count: number): number[] => Array.from({length: count}, (_, i) => i + 1);

    it("stores one exact right-edge tick per in-range mark", () => {
        const {marks} = {marks: errorLines(120).map((n) => ({line: n - 1, severity: "error" as const}))};
        const tree = minimapDiagnosticQuadtree(marks, 120, 64, 400);
        expect(tree.size).toBe(120);
        const full = tree.queryRange({x: 0, y: 0, w: 64, h: 400});
        expect(full).toHaveLength(120);
        for (const {rect, mark} of full) {
            expect(rect.x).toBe(64 - MINIMAP_DIAGNOSTIC_MARK_INSET);
            expect(rect.w).toBe(MINIMAP_DIAGNOSTIC_MARK_PX);
            expect(rect.h).toBe(MINIMAP_DIAGNOSTIC_MARK_PX);
            expect(rect.y).toBe(minimapLineY(mark.line, 120, 400));
        }
    });

    it("never inserts marks past the buffer's line count", () => {
        const marks = [
            {line: 0, severity: "error" as const},
            {line: 59, severity: "warning" as const},
            {line: 60, severity: "error" as const},
            {line: 500, severity: "error" as const},
            {line: -3, severity: "warning" as const},
        ];
        const tree = minimapDiagnosticQuadtree(marks, 60, 64, 400);
        expect(tree.size).toBe(2);
        expect(linesOf(tree.queryRange({x: 0, y: 0, w: 64, h: 400}))).toEqual([0, 59]);
    });

    it("degenerate geometry builds an empty tree that answers queries safely", () => {
        const marks = [{line: 0, severity: "error" as const}];
        expect(minimapDiagnosticQuadtree(marks, 0, 64, 400).size).toBe(0);
        expect(minimapDiagnosticQuadtree(marks, 100, 0, 400).size).toBe(0);
        expect(minimapDiagnosticQuadtree(marks, 100, 64, 0).size).toBe(0);
        expect(minimapDiagnosticQuadtree(marks, 100, 64, 0).queryRange({x: 0, y: 0, w: 64, h: 400})).toEqual([]);
    });

    it("a squeezed buffer still maps marks through the exact minimapLineY", () => {
        // 800 lines in a 400px rail: lines 0..1 map to y 0, lines 400..401 to y 200.
        const marks = [
            {line: 0, severity: "error" as const},
            {line: 400, severity: "warning" as const},
            {line: 799, severity: "error" as const},
        ];
        const tree = minimapDiagnosticQuadtree(marks, 800, 64, 400);
        const found = tree.queryRange({x: 0, y: 0, w: 64, h: 400});
        expect(found).toHaveLength(3);
        expect(found.find((i) => i.mark.line === 0)!.rect.y).toBe(0);
        expect(found.find((i) => i.mark.line === 400)!.rect.y).toBe(200);
        expect(found.find((i) => i.mark.line === 799)!.rect.y).toBe(399);
    });

    it("indexes the whole 2,000-mark cap and culls a sub-band query to its rows", () => {
        const marks = Array.from({length: MINIMAP_DIAGNOSTIC_MARK_CAP}, (_, i) => ({line: i, severity: "error" as const}));
        // 2,000 lines in a 2,000px rail → 1 mark per pixel row.
        const tree = minimapDiagnosticQuadtree(marks, MINIMAP_DIAGNOSTIC_MARK_CAP, 64, MINIMAP_DIAGNOSTIC_MARK_CAP);
        expect(tree.size).toBe(MINIMAP_DIAGNOSTIC_MARK_CAP);
        const tickBand = {x: 64 - MINIMAP_DIAGNOSTIC_MARK_INSET, y: 0, w: MINIMAP_DIAGNOSTIC_MARK_PX, h: MINIMAP_DIAGNOSTIC_MARK_CAP};
        expect(tree.queryRange(tickBand)).toHaveLength(MINIMAP_DIAGNOSTIC_MARK_CAP);
        // a 40-row band of the rail returns exactly its own ticks — the
        // 2px-tall rect at y 999 straddles in, so rows 999..1039 answer.
        const subBand = {...tickBand, y: 1000, h: 40};
        const lines = linesOf(tree.queryRange(subBand));
        expect(lines).toHaveLength(41);
        expect(lines).toEqual(expect.arrayContaining([1000, 1039]));
        expect(lines.every((line) => line >= 999 && line <= 1039)).toBe(true);
        expect(lines.length).toBeLessThan(100);
    });
});
