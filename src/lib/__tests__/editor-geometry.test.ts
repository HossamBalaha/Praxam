/**
 * editor-geometry.test.ts — unit tests for src/lib/editor-geometry.ts.
 *
 * Covers the overlay-positioning math:
 *   - visualColumnOf / pixelXOfColumn — tab stops advance to the next
 *  multiple of tabSize
 *   - wrapColumnCount — the wrap column from a px width + char width;
 *   - splitWrapSegments — logical lines split into visual segments
 *  at the wrap column
 *   - visualPositionOf — (row, col) for a logical column on a wrapped
 *     line;
 *   - wrappedRowCount — total visual rows.
 *
 * The split-pane share-math tests that used to live here moved with
 * the code to src/layout/__tests__/split-pane-engine.test.ts (Phase 2
 * extraction), where they run alongside the full transition suite.
 */
import {describe, expect, it} from "vitest";
import {
    columnSelectionRanges,
    logicalColOfVisual,
    logicalLineOfVisualRow,
    pixelXOfColumn,
    splitWrapSegments,
    visualColumnOf,
    visualPositionOf,
    wrapColumnCount,
    wrappedRowCount,
} from "@/lib/editor-geometry";

describe("visualColumnOf (tab stops)", () => {
    it("plain spaces map 1:1", () => {
        expect(visualColumnOf("    x", 4, 4)).toBe(4);
    });

    it("a tab at column 0 with tabSize 4 advances to column 4", () => {
        expect(visualColumnOf("\tx", 1, 4)).toBe(4);
        expect(visualColumnOf("\tx", 2, 4)).toBe(5);
    });

    it("a tab mid-line advances to the NEXT multiple of the tab size", () => {
        // "ab\tc": a=1, b=2, tab at col 2 → 4, c → 5.
        expect(visualColumnOf("ab\tc", 3, 4)).toBe(4);
        expect(visualColumnOf("ab\tc", 4, 4)).toBe(5);
    });

    it("tabSize 8: one leading tab is a full 8-wide stop", () => {
        expect(visualColumnOf("\tx", 1, 8)).toBe(8);
    });

    it("clamps the logical col to the line length", () => {
        expect(visualColumnOf("abc", 99, 4)).toBe(3);
        expect(visualColumnOf("", 5, 4)).toBe(0);
    });

    it("pixel math multiplies the visual column by the char width", () => {
        // tab (col 4) + 3 chars → visual col 7 → 7 × 8px.
        expect(pixelXOfColumn("\tabc", 4, 4, 8)).toBe(56);
    });
});

describe("wrapColumnCount", () => {
    it("divides the usable width by the char width", () => {
        expect(wrapColumnCount(800, 8)).toBe(100);
    });

    it("subtracts reserved columns", () => {
        expect(wrapColumnCount(800, 8, 4)).toBe(96);
    });

    it("never returns 0 and treats 0 width / char as unwrapped", () => {
        expect(wrapColumnCount(4, 8)).toBe(1);
        expect(wrapColumnCount(0, 8)).toBe(Infinity);
        expect(wrapColumnCount(800, 0)).toBe(Infinity);
    });
});

describe("splitWrapSegments", () => {
    it("a short line is a single row-0 segment", () => {
        expect(splitWrapSegments("hello", 20, 4)).toEqual([{row: 0, start: 0, end: 5}]);
    });

    it("an empty line is a single empty segment", () => {
        expect(splitWrapSegments("", 20, 4)).toEqual([{row: 0, start: 0, end: 0}]);
    });

    it("a 10-char line at wrapCols 4 splits into 3 segments", () => {
        expect(splitWrapSegments("0123456789", 4, 4)).toEqual([
            {row: 0, start: 0, end: 4},
            {row: 1, start: 4, end: 8},
            {row: 2, start: 8, end: 10},
        ]);
    });

    it("a wrap that lands exactly on the line end makes no phantom row", () => {
        expect(splitWrapSegments("01234567", 4, 4)).toEqual([
            {row: 0, start: 0, end: 4},
            {row: 1, start: 4, end: 8},
        ]);
    });

    it("tabs count as multiple cells when splitting", () => {
        // "\tab" = 4 + 2 cells; wrapCols 4 → the tab alone fills row 0.
        expect(splitWrapSegments("\tab", 4, 4)).toEqual([
            {row: 0, start: 0, end: 1},
            {row: 1, start: 1, end: 3},
        ]);
    });

    it("Infinity wrapCols returns the unwrapped single segment", () => {
        expect(splitWrapSegments("a long line", Infinity, 4)).toEqual([
            {row: 0, start: 0, end: 11},
        ]);
    });
});

describe("visualPositionOf", () => {
    const line = "0123456789"; // 10 chars

    it("before wrap: row 0 and col = logical col", () => {
        expect(visualPositionOf(line, 3, 4, 20)).toEqual({row: 0, col: 3});
    });

    it("after one wrap: col 6 lands on row 1 at col 2", () => {
        expect(visualPositionOf(line, 6, 4, 4)).toEqual({row: 1, col: 2});
    });

    it("tab-aware inside the segment", () => {
        // "\tabc": tab → 4 cells, then a,b,c. col 3 (the 'c') → 4+3=7…
        expect(visualPositionOf("\tabc", 4, 4, 20)).toEqual({row: 0, col: 7});
    });
});

describe("wrappedRowCount", () => {
    it("unwrapped lines are 1 row", () => {
        expect(wrappedRowCount("0123456789", 4, Infinity)).toBe(1);
    });

    it("10 chars at 4 cols = 3 rows", () => {
        expect(wrappedRowCount("0123456789", 4, 4)).toBe(3);
    });

    it("8 chars at 4 cols = exactly 2 rows (no phantom)", () => {
        expect(wrappedRowCount("01234567", 4, 4)).toBe(2);
    });

    it("tabs multiply the row count too", () => {
        // two tabs = 8 cells at tabSize 4 → 2 rows at wrapCols 4.
        expect(wrappedRowCount("\t\t", 4, 4)).toBe(2);
    });
});

/* ─── split-pane size math ─────────────────────────────────
 * The gutter drag between ADJACENT split panes must move width between
 * exactly that pair (all other panes untouched), never collapse a pane
 * below the floor, and keep the whole group summing to ~100. */

/* ─── inverse geometry (column selection) ───────────────────
 * The box/column-selection gesture maps a POINTER's (visual row,
 * visual column) back into the buffer — logicalLineOfVisualRow +
 * logicalColOfVisual are the inverse twins of visualPositionOf, and
 * columnSelectionRanges assembles the per-row caret set. */

describe("logicalLineOfVisualRow", () => {
    it("unwrapped: visual row = line index, clamped past the end", () => {
        expect(logicalLineOfVisualRow(["a", "bb", "ccc"], 2, 4, Infinity)).toEqual({lineIndex: 2, rowInLine: 0});
        expect(logicalLineOfVisualRow(["a", "bb", "ccc"], 99, 4, Infinity)).toEqual({lineIndex: 2, rowInLine: 0});
    });

    it("wrapped: a long line owns several visual rows", () => {
        // "0123456789" at wrapCols 4 = 3 rows; line 2 is short (1 row).
        expect(logicalLineOfVisualRow(["0123456789", "x"], 1, 4, 4)).toEqual({lineIndex: 0, rowInLine: 1});
        expect(logicalLineOfVisualRow(["0123456789", "x"], 3, 4, 4)).toEqual({lineIndex: 1, rowInLine: 0});
        expect(logicalLineOfVisualRow(["0123456789", "x"], 99, 4, 4)).toEqual({lineIndex: 1, rowInLine: 0});
    });
});

describe("logicalColOfVisual", () => {
    it("unwrapped: inverse of visualColumnOf", () => {
        expect(logicalColOfVisual("abc", 0, 2, 4, Infinity)).toBe(2);
        expect(logicalColOfVisual("abc", 0, 99, 4, Infinity)).toBe(3);
        expect(logicalColOfVisual("", 0, 5, 4, Infinity)).toBe(0);
    });

    it("unwrapped tabs: a visual col inside a tab snaps before it", () => {
        // "\tx" — the tab spans cells 0..3; col 3 is inside it → 0.
        expect(logicalColOfVisual("\tx", 0, 3, 4, Infinity)).toBe(0);
        expect(logicalColOfVisual("\tx", 0, 4, 4, Infinity)).toBe(1);
    });

    it("wrapped: maps within the owning row's segment", () => {
        // "0123456789" at wrapCols 4: row 1 holds "45"; visual col 1 → 5.
        expect(logicalColOfVisual("0123456789", 1, 1, 4, 4)).toBe(5);
        // A col past the row's own end clamps to the segment end.
        expect(logicalColOfVisual("0123456789", 1, 9, 4, 4)).toBe(8);
    });
});

describe("columnSelectionRanges", () => {
    it("unwrapped rectangle: one range per line, head on the pointer row", () => {
        // Lines "abcdef"(0) / "abc"(7) / "abcdef"(11) — offsets in "abcdef\nabc\nabcdef".
        const out = columnSelectionRanges(["abcdef", "abc", "abcdef"], 0, 2, 2, 4, 4, Infinity);
        expect(out).toEqual([
            {start: 2, end: 4, isHead: false},
            {start: 9, end: 10, isHead: false}, // short line: col 2 exists, col 4 clamps to EOL
            {start: 13, end: 15, isHead: true},
        ]);
    });

    it("a short line clamps to a collapsed caret at its end", () => {
        // "abcd"(0) / "ab"(5) / "abcd"(8).
        const out = columnSelectionRanges(["abcd", "ab", "abcd"], 0, 2, 2, 4, 4, Infinity);
        expect(out[1]).toEqual({start: 7, end: 7, isHead: false});
    });

    it("rows past the last line dedupe onto ONE caret at the end", () => {
        const out = columnSelectionRanges(["ab", "cd"], 0, 1, 5, 2, 4, Infinity);
        // Rows 1..5 all clamp onto line 1's single row — one unique entry.
        expect(out.filter((r) => r.start === 4 && r.end === 5).length).toBe(1);
        expect(out.length).toBe(2); // line 0 band + the single clamped entry
        expect(out[1].isHead).toBe(true); // the head flag survives the merge
    });

    it("wrapped: every visual row of a wrapped line gets its own range", () => {
        // One long line "0123456789" wrapping at 4 cols → 3 visual rows;
        // the band [1,3] on rows 0..2 (row 2's tail clamps to the line end).
        const out = columnSelectionRanges(["0123456789"], 0, 1, 2, 3, 4, 4);
        expect(out).toEqual([
            {start: 1, end: 3, isHead: false},
            {start: 5, end: 7, isHead: false},
            {start: 9, end: 10, isHead: true},
        ]);
    });

    it("anchor below the head still spans the same rectangle", () => {
        const down = columnSelectionRanges(["abcdef", "abcdef"], 0, 1, 1, 3, 4, Infinity);
        const up = columnSelectionRanges(["abcdef", "abcdef"], 1, 3, 0, 1, 4, Infinity);
        expect(up.map((r) => [r.start, r.end])).toEqual(down.map((r) => [r.start, r.end]));
        expect(up.find((r) => r.isHead)!.start).toBe(1); // head rides the pointer's row
    });
});
