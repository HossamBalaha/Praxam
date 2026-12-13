/**
 * caret-insert.test.ts — unit tests for the v0.3.0 insert-at-caret
 * contract (lib/caret-insert.ts): a text-generating extension lands
 * its text AT THE CURRENT CARET of the active editor, never a blind
 * append at the end of the file.
 *
 * The pure math (line/column → offset, splice semantics, clamping)
 * is covered here; the DOM-selection tier (viewSelectionOffset) is
 * exercised by the e2e extension specs against the real editors.
 */
import {describe, expect, it} from "vitest";
import {
    clampOffset,
    lineStartOffset,
    offsetAtLineCol,
    remapCaretOffset,
    remapExtraCarets,
    spliceAtOffset,
    viewSelectionOffset,
} from "@/lib/caret-insert";

const SAMPLE = "first line\nsecond line\nthird";

describe("clampOffset", () => {
    it("clamps into [0, buffer length] and treats junk as 0", () => {
        expect(clampOffset("abc", -5)).toBe(0);
        expect(clampOffset("abc", Number.POSITIVE_INFINITY)).toBe(0);
        expect(clampOffset("abc", 2)).toBe(2);
        expect(clampOffset("abc", 99)).toBe(3);
        expect(clampOffset("", 4)).toBe(0);
    });
});

describe("lineStartOffset", () => {
    it("line 1 (and a missing caret) anchors at the top of the file", () => {
        expect(lineStartOffset(SAMPLE, 1)).toBe(0);
        expect(lineStartOffset(SAMPLE, 0)).toBe(0);
    });

    it("maps later lines to the character AFTER the preceding newline", () => {
        expect(lineStartOffset(SAMPLE, 2)).toBe(11);
        expect(lineStartOffset(SAMPLE, 3)).toBe(23);
    });

    it("a stale line past the end clamps to the buffer end", () => {
        expect(lineStartOffset(SAMPLE, 99)).toBe(SAMPLE.length);
    });
});

describe("offsetAtLineCol", () => {
    it("walks the column without crossing the line's newline", () => {
        expect(offsetAtLineCol(SAMPLE, 1, 1)).toBe(0);
        expect(offsetAtLineCol(SAMPLE, 1, 6)).toBe(5);
        expect(offsetAtLineCol(SAMPLE, 2, 4)).toBe(14);
    });

    it("a column past the line end lands just after the last character", () => {
        expect(offsetAtLineCol(SAMPLE, 1, 999)).toBe(10);
        expect(offsetAtLineCol(SAMPLE, 3, 999)).toBe(SAMPLE.length);
    });
});

describe("spliceAtOffset (paste semantics)", () => {
    it("a collapsed caret is a pure insertion at the caret", () => {
        // The caret after "se" on line 2 — the insert lands mid-line,
        // NOT at the end of the file (the reported bug).
        const at = offsetAtLineCol(SAMPLE, 2, 3);
        expect(spliceAtOffset(SAMPLE, at, at, "XX")).toBe(
            "first line\nseXXcond line\nthird"
        );
    });

    it("an active selection is REPLACED by the insert (paste semantics)", () => {
        const start = offsetAtLineCol(SAMPLE, 2, 1);
        const end = offsetAtLineCol(SAMPLE, 2, 7);
        expect(spliceAtOffset(SAMPLE, start, end, "RE")).toBe(
            "first line\nRE line\nthird"
        );
    });

    it("out-of-range bounds are clamped, never corrupting the buffer", () => {
        expect(spliceAtOffset("abc", -10, 999, "X")).toBe("X");
        // A reversed range (start > end) normalizes to [min, max).
        expect(spliceAtOffset("abc", 2, 1, "X")).toBe("aXc");
    });
});

describe("viewSelectionOffset", () => {
    it("returns null outside a DOM (server render / no selection)", () => {
        // The node test environment has no window — the client-only
        // tier must opt itself out instead of guessing.
        expect(viewSelectionOffset("abc")).toBeNull();
    });
});

/* ── caret remapping through buffer edits (find/replace across a live
 * multi-caret set) ─────────────────────────────────────────────── */

describe("remapCaretOffset / remapExtraCarets", () => {
    it("an offset before the edit stays put", () => {
        expect(remapCaretOffset(2, [{start: 5, oldLen: 3, newLen: 1}])).toBe(2);
    });

    it("an offset after the edit shifts by the length delta", () => {
        expect(remapCaretOffset(10, [{start: 5, oldLen: 3, newLen: 1}])).toBe(8);
        expect(remapCaretOffset(10, [{start: 5, oldLen: 1, newLen: 4}])).toBe(13);
    });

    it("an offset inside the replaced range lands after the replacement", () => {
        expect(remapCaretOffset(6, [{start: 5, oldLen: 3, newLen: 2}])).toBe(7);
    });

    it("the boundary offsets: exactly at start stays, exactly at end shifts", () => {
        expect(remapCaretOffset(5, [{start: 5, oldLen: 3, newLen: 1}])).toBe(5);
        expect(remapCaretOffset(8, [{start: 5, oldLen: 3, newLen: 1}])).toBe(6);
    });

    it("multiple ascending edits apply cumulatively", () => {
        const edits = [
            {start: 2, oldLen: 2, newLen: 4}, // +2
            {start: 10, oldLen: 1, newLen: 1}, // 0
            {start: 20, oldLen: 5, newLen: 1}, // -4
        ];
        expect(remapCaretOffset(1, edits)).toBe(1);
        expect(remapCaretOffset(5, edits)).toBe(7);
        expect(remapCaretOffset(12, edits)).toBe(14);
        expect(remapCaretOffset(30, edits)).toBe(28); // +2 − 4
    });

    it("an empty edit list is the identity", () => {
        expect(remapCaretOffset(9, [])).toBe(9);
    });

    it("remapExtraCarets moves both bounds of every range", () => {
        const out = remapExtraCarets(
            [
                {start: 0, end: 2},
                {start: 6, end: 8},
                {start: 12, end: 14},
            ],
            [{start: 5, oldLen: 2, newLen: 6}]
        );
        expect(out).toEqual([
            {start: 0, end: 2}, // before the edit
            {start: 11, end: 12}, // start inside → the replacement's end; end shifts +4
            {start: 16, end: 18}, // after the edit: +4
        ]);
    });
});
