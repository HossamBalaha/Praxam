/**
 * aria-grid-nav.test.ts — the pure cell-movement math shared by the
 * ARIA grids (src/lib/aria-grid-nav.ts; the SQLite Data editor's
 * browse/edit keyboard navigation is the first consumer).
 */
import {describe, expect, it} from "vitest";
import {ARIA_GRID_PAGE_ROWS, nextAriaGridCell} from "../aria-grid-nav";

describe("nextAriaGridCell — row movement", () => {
    it("moves one row up/down and clamps at the edges", () => {
        expect(nextAriaGridCell("ArrowDown", 0, 1, 5, 3, false)).toEqual({r: 1, c: 1});
        expect(nextAriaGridCell("ArrowUp", 2, 1, 5, 3, false)).toEqual({r: 1, c: 1});
        expect(nextAriaGridCell("ArrowUp", 0, 1, 5, 3, false)).toBeNull();
        expect(nextAriaGridCell("ArrowDown", 4, 1, 5, 3, false)).toBeNull();
    });

    it("PageUp/PageDown jump the page size and clamp", () => {
        expect(nextAriaGridCell("PageDown", 0, 0, 100, 2, false)).toEqual({r: ARIA_GRID_PAGE_ROWS, c: 0});
        expect(nextAriaGridCell("PageUp", 25, 0, 100, 2, false)).toEqual({r: 15, c: 0});
        expect(nextAriaGridCell("PageDown", 95, 0, 100, 2, false)).toEqual({r: 99, c: 0});
        expect(nextAriaGridCell("PageUp", 3, 0, 100, 2, false)).toEqual({r: 0, c: 0});
    });
});

describe("nextAriaGridCell — column movement and the caret rule", () => {
    it("browse-mode cells move unconditionally", () => {
        expect(nextAriaGridCell("ArrowLeft", 1, 2, 5, 3, false)).toEqual({r: 1, c: 1});
        expect(nextAriaGridCell("Home", 1, 2, 5, 3, false)).toEqual({r: 1, c: 0});
        expect(nextAriaGridCell("End", 1, 0, 5, 3, false)).toEqual({r: 1, c: 2});
    });

    it("editable cells keep Left/Right/Home/End for the caret until the edge", () => {
        // caret in the middle → the input owns the key.
        expect(nextAriaGridCell("ArrowLeft", 1, 2, 5, 3, true, {atStart: false, atEnd: false})).toBeNull();
        expect(nextAriaGridCell("ArrowRight", 1, 0, 5, 3, true, {atStart: false, atEnd: false})).toBeNull();
        // caret at the start/end → the grid takes over.
        expect(nextAriaGridCell("ArrowLeft", 1, 2, 5, 3, true, {atStart: true, atEnd: false})).toEqual({r: 1, c: 1});
        expect(nextAriaGridCell("ArrowRight", 1, 1, 5, 3, true, {atStart: false, atEnd: true})).toEqual({r: 1, c: 2});
        expect(nextAriaGridCell("Home", 1, 2, 5, 3, true, {atStart: true, atEnd: false})).toEqual({r: 1, c: 0});
        expect(nextAriaGridCell("End", 1, 1, 5, 3, true, {atStart: false, atEnd: true})).toEqual({r: 1, c: 2});
    });

    it("never moves past the first/last column", () => {
        expect(nextAriaGridCell("ArrowLeft", 1, 0, 5, 3, false)).toBeNull();
        expect(nextAriaGridCell("ArrowRight", 1, 2, 5, 3, false)).toBeNull();
    });
});

describe("nextAriaGridCell — table corners and degenerate grids", () => {
    it("Ctrl+Home/End map to the first/last cell of the table", () => {
        expect(nextAriaGridCell("tableHome", 9, 2, 10, 3, false)).toEqual({r: 0, c: 0});
        expect(nextAriaGridCell("tableEnd", 0, 0, 10, 3, false)).toEqual({r: 9, c: 2});
    });

    it("degenerate grids never move", () => {
        expect(nextAriaGridCell("ArrowDown", 0, 0, 0, 3, false)).toBeNull();
        expect(nextAriaGridCell("ArrowRight", 0, 0, 3, 0, false)).toBeNull();
    });
});
