import {describe, expect, it} from "vitest";
import {lineDiff} from "@/lib/word-diff";
import {
    buildDiffHunkAnnouncements,
    diffAnnouncementSummary,
    hunkAnnouncementText,
    MAX_LINES_PER_SIDE,
} from "@/lib/diff-announcements";

/** diff-announcements tests — the screen-reader surface of the diff
 *  view: hunk grouping, the speakable summary, and the caps that keep
 *  a giant hunk from flooding the SR buffer. */

const L = ["const a = 1;", "const b = 2;", "const c = 3;", "const d = 4;", "const e = 5;"];

describe("buildDiffHunkAnnouncements", () => {
    it("returns no hunks for identical sides", () => {
        const hunks = buildDiffHunkAnnouncements(lineDiff(L, L), L, L);
        expect(hunks).toEqual([]);
    });

    it("groups one contiguous change into one hunk with the right anchor", () => {
        const R = [...L];
        R[1] = "const b = 20;";
        R[2] = "const c = 30;";
        const hunks = buildDiffHunkAnnouncements(lineDiff(L, R), L, R);
        expect(hunks).toHaveLength(1);
        expect(hunks[0].startLine).toBe(2);
        expect(hunks[0].removed).toBe(2);
        expect(hunks[0].added).toBe(2);
        expect(hunks[0].removedLines).toEqual(["const b = 2;", "const c = 3;"]);
        expect(hunks[0].addedLines).toEqual(["const b = 20;", "const c = 30;"]);
    });

    it("splits distant changes into separate hunks in reading order", () => {
        const R = [...L];
        R[0] = "const a = 10;";
        R[4] = "const e = 50;";
        const hunks = buildDiffHunkAnnouncements(lineDiff(L, R), L, R);
        expect(hunks).toHaveLength(2);
        expect(hunks[0].startLine).toBe(1);
        expect(hunks[1].startLine).toBe(5);
        expect(hunks.map((h) => h.hunk)).toEqual([1, 2]);
    });

    it("caps the per-side line lists but reports the TRUE counts", () => {
        const L8 = Array.from({length: 8}, (_, i) => `old ${i}`);
        const R8 = Array.from({length: 8}, (_, i) => `new ${i}`);
        const hunks = buildDiffHunkAnnouncements(lineDiff(L8, R8), L8, R8);
        expect(hunks).toHaveLength(1);
        expect(hunks[0].removed).toBe(8);
        expect(hunks[0].added).toBe(8);
        expect(hunks[0].removedLines).toHaveLength(MAX_LINES_PER_SIDE);
        expect(hunks[0].addedLines).toHaveLength(MAX_LINES_PER_SIDE);
    });
});

describe("diffAnnouncementSummary", () => {
    it("speaks the identical case plainly", () => {
        expect(diffAnnouncementSummary([], 0, 0)).toContain("identical");
    });

    it("carries the counts", () => {
        const s = diffAnnouncementSummary(
            [{hunk: 1, startLine: 2, removed: 1, added: 1, removedLines: ["a"], addedLines: ["b"]}],
            1,
            1
        );
        expect(s).toContain("1 hunk");
        expect(s).toContain("1 line added");
        expect(s).toContain("1 line removed");
    });
});

describe("hunkAnnouncementText", () => {
    it("is fully speakable — location, sizes, lines", () => {
        const text = hunkAnnouncementText({
            hunk: 2,
            startLine: 7,
            removed: 1,
            added: 2,
            removedLines: ["old"],
            addedLines: ["new one", "new two"],
        });
        expect(text).toContain("Hunk 2, at line 7");
        expect(text).toContain("1 removed");
        expect(text).toContain("2 added");
        expect(text).toContain("Removed: old");
        expect(text).toContain("Added: new one; new two");
    });

    it("mentions capped overflow", () => {
        const text = hunkAnnouncementText({
            hunk: 1,
            startLine: 1,
            removed: 9,
            added: 0,
            removedLines: ["a", "b", "c", "d", "e"],
            addedLines: [],
        });
        expect(text).toContain("4 more removed lines");
    });
});
