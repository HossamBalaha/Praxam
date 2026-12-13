/**
 * file-age-lens.test.ts — unit tests for the pure bucketing helpers
 * (src/lib/file-age-lens.ts) the explorer's file-age lens uses.
 */
import {describe, expect, it} from "vitest";
import {
    ageBucket,
    ageBucketColor,
    ageBucketLabel,
    aggregateMedianAge,
    compareByLastCommit,
    gitAgeKey,
    relativeAge,
} from "@/lib/file-age-lens";

const NOW = 1_700_000_000_000; // fixed now — deterministic buckets

describe("ageBucket", () => {
    it("buckets by distance from now", () => {
        const sec = 1000;
        expect(ageBucket((NOW - 6 * 3600 * sec) / 1000, NOW)).toBe("day");
        expect(ageBucket((NOW - 3 * 24 * 3600 * sec) / 1000, NOW)).toBe("week");
        expect(ageBucket((NOW - 14 * 24 * 3600 * sec) / 1000, NOW)).toBe("month");
        expect(ageBucket((NOW - 100 * 24 * 3600 * sec) / 1000, NOW)).toBe("halfyear");
        expect(ageBucket((NOW - 400 * 24 * 3600 * sec) / 1000, NOW)).toBe("ancient");
    });
    it("never committed (null/undefined/NaN) → never", () => {
        expect(ageBucket(null, NOW)).toBe("never");
        expect(ageBucket(undefined, NOW)).toBe("never");
        expect(ageBucket(NaN, NOW)).toBe("never");
    });
    it("a future-dated clock skews to the freshest bucket, not an error", () => {
        expect(ageBucket((NOW + 3600_000) / 1000, NOW)).toBe("day");
    });
});

describe("ageBucketLabel / ageBucketColor", () => {
    it("every bucket has a label and a color (exhaustive switch)", () => {
        for (const b of ["day", "week", "month", "halfyear", "ancient", "never"] as const) {
            expect(ageBucketLabel(b).length).toBeGreaterThan(0);
            expect(ageBucketColor(b)).toMatch(/^text-/);
        }
    });
});

describe("relativeAge", () => {
    it("compacts to m/h/d/mo/y", () => {
        expect(relativeAge((NOW - 5 * 60_000) / 1000, NOW)).toBe("5m ago");
        expect(relativeAge((NOW - 3 * 3600_000) / 1000, NOW)).toBe("3h ago");
        expect(relativeAge((NOW - 2 * 24 * 3600_000) / 1000, NOW)).toBe("2d ago");
        expect(relativeAge((NOW - 45 * 24 * 3600_000) / 1000, NOW)).toBe("1mo ago");
        expect(relativeAge((NOW - 400 * 24 * 3600_000) / 1000, NOW)).toBe("1y ago");
    });
});

describe("gitAgeKey — the nested-path lookup key (the old `${folder}/${name}` never matched subfolder files)", () => {
    it("prefixes a regular folder's file with the folder name + FULL nested path", () => {
        expect(gitAgeKey("MyFolder", {name: "file.py", path: "file.py"})).toBe("MyFolder/file.py");
        expect(gitAgeKey("MyFolder", {name: "file.py", path: "nested/file.py"})).toBe("MyFolder/nested/file.py");
        expect(gitAgeKey("MyFolder", {name: "file.py", path: "a/b/c/file.py"})).toBe("MyFolder/a/b/c/file.py");
    });
    it("the synthetic root entry's files sit in the scripts root — BARE key", () => {
        expect(gitAgeKey("python_scripts", {name: "hello.py", path: "hello.py"}, true)).toBe("hello.py");
        // root files never have subpaths, but the bare rule holds regardless
        expect(gitAgeKey("proj", {name: "a.py", path: "x/a.py"}, true)).toBe("x/a.py");
    });
    it("rows without a path fall back to the bare name", () => {
        expect(gitAgeKey("MyFolder", {name: "file.py"})).toBe("MyFolder/file.py");
        expect(gitAgeKey("python_scripts", {name: "hello.py"}, true)).toBe("hello.py");
        expect(gitAgeKey("F", {name: "f.py", path: ""})).toBe("F/f.py");
    });
});

describe("aggregateMedianAge — the folder/subfolder aggregate", () => {
    it("mixed committed/uncommitted: the median ignores never-committed files", () => {
        // committed ages 10, 30, 50 + two nulls → median 30, count 3.
        expect(aggregateMedianAge([30, null, 10, undefined, 50])).toEqual({ts: 30, count: 3});
    });
    it("all uncommitted → null (the row renders no dot)", () => {
        expect(aggregateMedianAge([null, undefined, null])).toBeNull();
        expect(aggregateMedianAge([])).toBeNull();
    });
    it("single committed file → its own ts", () => {
        expect(aggregateMedianAge([null, 42])).toEqual({ts: 42, count: 1});
    });
    it("even population → the average of the two middle values", () => {
        expect(aggregateMedianAge([10, 30, 50, 70])).toEqual({ts: 40, count: 4});
        // .5 rounds to nearest int
        expect(aggregateMedianAge([10, 31, 50, 70])).toEqual({ts: 41, count: 4});
    });
});

describe("compareByLastCommit — the \"sort by last commit\" comparator", () => {
    it("default (desc): newest first, never-committed LAST", () => {
        // b newer than a → a sorts AFTER b (positive).
        expect(compareByLastCommit(100, 200, "a.py", "b.py")).toBeGreaterThan(0);
        expect(compareByLastCommit(200, 100, "a.py", "b.py")).toBeLessThan(0);
        // never-committed sinks below a committed file regardless of side
        expect(compareByLastCommit(null, 5, "a.py", "b.py")).toBe(1);
        expect(compareByLastCommit(5, null, "a.py", "b.py")).toBe(-1);
    });
    it("never-committed stays last even in the ascending direction", () => {
        expect(compareByLastCommit(null, 5, "a.py", "b.py", 1)).toBe(1);
        expect(compareByLastCommit(5, null, "a.py", "b.py", 1)).toBe(-1);
    });
    it("dir = 1 flips the ts order (oldest first)", () => {
        expect(compareByLastCommit(100, 200, "a.py", "b.py", 1)).toBeLessThan(0);
        expect(compareByLastCommit(200, 100, "a.py", "b.py", 1)).toBeGreaterThan(0);
    });
    it("equal timestamps (and all-null) fall back to the NAME order — stable ties", () => {
        // desc (default): the tie-break follows the current alpha
        // direction (Z → A), exactly like the explorer's alpha sort.
        expect(compareByLastCommit(50, 50, "a.py", "b.py")).toBeGreaterThan(0);
        expect(compareByLastCommit(50, 50, "b.py", "a.py")).toBeLessThan(0);
        expect(compareByLastCommit(null, null, "a.py", "b.py")).toBeGreaterThan(0);
        expect(compareByLastCommit(null, null, "b.py", "a.py")).toBeLessThan(0);
        // ascending: A → Z.
        expect(compareByLastCommit(50, 50, "a.py", "b.py", 1)).toBeLessThan(0);
        expect(compareByLastCommit(null, null, "a.py", "b.py", 1)).toBeLessThan(0);
    });
    it("sorting a mixed list puts newest first and uncommitted last (desc)", () => {
        const files = [
            {name: "old.py", ts: 10},
            {name: "never.py", ts: null},
            {name: "new.py", ts: 300},
            {name: "mid.py", ts: 100},
        ] as Array<{name: string; ts: number | null}>;
        const sorted = [...files].sort((a, b) => compareByLastCommit(a.ts, b.ts, a.name, b.name));
        expect(sorted.map((f) => f.name)).toEqual(["new.py", "mid.py", "old.py", "never.py"]);
    });
});
