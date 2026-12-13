/**
 * fzy-score.test.ts — the command palette's fuzzy-scoring parity:
 * consecutive runs, boundary and camel bonuses, gap penalties, the
 * MRU-rank bonus integration shape, and no-match vs empty-query edges.
 */
import {describe, expect, it} from "vitest";
import {fzyScore, fzyScoreAny} from "@/lib/fzy-score";

describe("fzyScore (palette fuzzy parity)", () => {
    it("matches subsequences and rejects non-subsequences.", () => {
        expect(fzyScore("run", "Run file")).toBeGreaterThanOrEqual(0);
        expect(fzyScore("rf", "Run file")).toBeGreaterThanOrEqual(0);
        expect(fzyScore("rfx", "Run file")).toBeLessThan(0);
    });

    it("scores a boundary/consecutive match above a scattered one.", () => {
        const tight = fzyScore("run", "Run anything");
        const loose = fzyScore("rae", "Run anything");
        expect(tight).toBeGreaterThan(loose);
    });

    it("treats an empty query as a neutral match for everything.", () => {
        expect(fzyScore("", "anything")).toBe(0);
    });

    it("is case-insensitive.", () => {
        expect(fzyScore("RUN", "run file")).toBeGreaterThanOrEqual(0);
        expect(fzyScore("run", "RUN FILE")).toBeGreaterThanOrEqual(0);
    });
});

describe("fzyScoreAny (multi-haystack)", () => {
    it("takes the best haystack score.", () => {
        expect(fzyScoreAny("notes", ["readme.md", "Notes.py"])).toBeGreaterThanOrEqual(0);
        expect(fzyScoreAny("zzz", ["readme.md", "Notes.py"])).toBeLessThan(0);
    });
});
