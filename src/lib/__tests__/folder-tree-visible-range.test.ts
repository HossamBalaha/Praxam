/**
 * folder-tree-visible-range.test.ts — unit tests for the pure
 * VisibleRangeSlugs helper exported from the FolderTree component
 * module (src/components/folder-tree.tsx).
 *
 * Covered: the Shift-range slice semantics the tree's row clicks rely
 * on — forward and reversed ranges between two present entries, the
 * two null cases (anchor or clicked row missing from the list), and
 * the collapsed-subfolder guarantee: the tree feeds the helper the
 * folder's VISIBLE file rows (document order), so a range between two
 * visible rows can never swallow the files inside a collapsed
 * subfolder even though the folder's full sorted list carries them.
 */
import {describe, expect, it} from "vitest";
import {VisibleRangeSlugs} from "@/components/folder-tree";

describe("VisibleRangeSlugs", () => {
    it("slices the forward range between anchor and clicked row", () => {
        expect(VisibleRangeSlugs(["a", "b", "c", "d"], "a", "d")).toEqual(["a", "b", "c", "d"]);
        expect(VisibleRangeSlugs(["a", "b", "c", "d"], "b", "d")).toEqual(["b", "c", "d"]);
    });

    it("slices the reversed range (clicked above the anchor) the same", () => {
        expect(VisibleRangeSlugs(["a", "b", "c", "d"], "d", "a")).toEqual(["a", "b", "c", "d"]);
        expect(VisibleRangeSlugs(["a", "b", "c", "d"], "d", "c")).toEqual(["c", "d"]);
    });

    it("returns a single-entry range for anchor === clicked", () => {
        expect(VisibleRangeSlugs(["a", "b", "c"], "b", "b")).toEqual(["b"]);
    });

    it("returns null when the anchor is not in the list", () => {
        expect(VisibleRangeSlugs(["a", "b", "c"], "zzz", "b")).toBeNull();
    });

    it("returns null when the clicked row is not in the list", () => {
        expect(VisibleRangeSlugs(["a", "b", "c"], "a", "zzz")).toBeNull();
    });

    it("never includes files inside a collapsed subfolder", () => {
        // The folder's FULL sorted list: a nested file sits between the
        // two root files the user clicked between.
        const fullSortedSlugs = ["a.py", "b.py", "nested.py", "c.py"];
        // The VISIBLE rows (document order) the tree actually renders —
        // "nested.py" lives inside a collapsed subfolder, so it never
        // joined the flattened row list.
        const visibleSlugs = ["a.py", "b.py", "c.py"];
        // The old bug: slicing the FULL list between the two visible
        // rows silently selected the invisible nested file too.
        const visibleRange = VisibleRangeSlugs(visibleSlugs, "a.py", "c.py");
        expect(visibleRange).toEqual(["a.py", "b.py", "c.py"]);
        expect(visibleRange).not.toContain("nested.py");
        // Contrast: the full list WOULD have swallowed it — the exact
        // drift the visible-rows list exists to prevent.
        expect(VisibleRangeSlugs(fullSortedSlugs, "a.py", "c.py")).toContain("nested.py");
    });

    it("ignores entries outside the visible window the same way", () => {
        // A hidden ANCHOR (its subfolder was collapsed after the anchor
        // was set) makes the range unusable — the caller falls through
        // to a plain select instead of selecting invisible rows.
        const visibleSlugs = ["a.py", "b.py", "c.py"];
        expect(VisibleRangeSlugs(visibleSlugs, "nested.py", "c.py")).toBeNull();
    });
});
