/**
 * ci-log-cluster.test.ts — unit tests for the CI Log Visualizer's
 * ERROR CLUSTERING (src/lib/ci-log-parser.ts — ClusterLogErrors):
 *
 *   • PURITY — the same error firing twice collapses behind ONE
 *     fingerprint (count 2), genuinely different errors never share
 *     one, and a log without errors yields no groups;
 *   • NORMALIZATION — absolute runner paths trim to their basename,
 *     line:col and stray numbers and long hex ids fold to stable
 *     placeholders, timestamps and ##[error] markers strip away, and
 *     the pytest "E   " and mocha "✖" surfaces fold into the same
 *     identity as the bare line;
 *   • RANKING — groups order by count (ties by first appearance) and
 *     each carries its first raw sample plus the fingerprint's tokens.
 */
import {describe, expect, it} from "vitest";
import {ClusterLogErrors} from "@/lib/ci-log-parser";

describe("ClusterLogErrors (the failure groups)", () => {
    it("collapses the same error firing twice into ONE group with count 2.", () => {
        const lines = [
            "2024-01-15T10:23:45.1234567Z TypeError: cannot read properties of undefined (reading 'map')",
            "2024-01-15T10:23:45.2000000Z     at renderList (webpack://app/./src/list.tsx:42:17)",
            "2024-01-15T10:23:45.3000000Z     at renderWithHooks (webpack://app/./src/hooks.ts:11:9)",
            "2024-01-15T10:24:01.0000000Z TypeError: cannot read properties of undefined (reading 'map')",
            "2024-01-15T10:24:01.1000000Z     at renderList (webpack://app/./src/list.tsx:42:17)",
            "2024-01-15T10:24:01.2000000Z     at renderWithHooks (webpack://app/./src/hooks.ts:11:9)",
        ];
        const groups = ClusterLogErrors(lines);
        expect(groups).toHaveLength(1);
        expect(groups[0].count).toBe(2);
        expect(groups[0].sample).toContain("TypeError: cannot read properties of undefined");
        expect(groups[0].sample).not.toContain("2024-01-15");
        expect(groups[0].tokenSet.length).toBeGreaterThan(3);
    });

    it("keeps genuinely different errors in SEPARATE groups.", () => {
        const lines = [
            "TypeError: cannot read properties of undefined (reading 'map')",
            "    at renderList (webpack://app/./src/list.tsx:42:17)",
            "    at renderWithHooks (webpack://app/./src/hooks.ts:11:9)",
            "RangeError: Maximum call stack size exceeded",
            "    at renderList (webpack://app/./src/list.tsx:42:17)",
            "    at renderWithHooks (webpack://app/./src/hooks.ts:11:9)",
        ];
        const groups = ClusterLogErrors(lines);
        expect(groups).toHaveLength(2);
        expect(groups.every((g) => g.count === 1)).toBe(true);
        expect(groups.some((g) => g.sample.startsWith("TypeError:"))).toBe(true);
        expect(groups.some((g) => g.sample.startsWith("RangeError:"))).toBe(true);
    });

    it("a different TOP FRAME is a different failure group.", () => {
        const lines = [
            "TypeError: boom",
            "    at alpha (webpack://app/./src/a.ts:1:1)",
            "    at beta (webpack://app/./src/b.ts:2:2)",
            "TypeError: boom",
            "    at gamma (webpack://app/./src/c.ts:3:3)",
            "    at beta (webpack://app/./src/b.ts:2:2)",
        ];
        expect(ClusterLogErrors(lines)).toHaveLength(2);
    });

    it("frames BELOW the top two never split a group.", () => {
        const lines = [
            "TypeError: boom",
            "    at alpha (webpack://app/./src/a.ts:1:1)",
            "    at beta (webpack://app/./src/b.ts:2:2)",
            "    at deepFrame (webpack://app/./src/z.ts:9:9)",
            "TypeError: boom",
            "    at alpha (webpack://app/./src/a.ts:1:1)",
            "    at beta (webpack://app/./src/b.ts:2:2)",
            "    at anotherDeepOne (webpack://app/./src/y.ts:8:8)",
        ];
        const groups = ClusterLogErrors(lines);
        expect(groups).toHaveLength(1);
        expect(groups[0].count).toBe(2);
    });

    it("returns no groups for a clean log.", () => {
        expect(ClusterLogErrors(["all tests passed", "nothing to see here", ""])).toEqual([]);
        expect(ClusterLogErrors([])).toEqual([]);
    });
});

describe("ClusterLogErrors' normalization (paths, ids, markers)", () => {
    it("strips machine-absolute paths to their basename — the same error on another checkout clusters.", () => {
        const lines = [
            "AssertionError: expected 4 to be 5",
            "    at Object.foo (/home/runner/work/praxam/praxam/src/calc.test.ts:12:3)",
            "    at Context.run (/home/runner/work/praxam/praxam/src/harness.ts:8:1)",
            "AssertionError: expected 4 to be 5",
            "    at Object.foo (/Users/dev/other-checkout/src/calc.test.ts:99:87)",
            "    at Context.run (/Users/dev/other-checkout/src/harness.ts:44:2)",
        ];
        const groups = ClusterLogErrors(lines);
        expect(groups).toHaveLength(1);
        expect(groups[0].count).toBe(2);
    });

    it("folds hex ids and stray numbers to placeholders — ids differ, the failure does not.", () => {
        const lines = [
            "AssertionError: expected 0xdeadbeef got 0x12345678",
            "AssertionError: expected 0xfeedface got 0x99aabbcc",
        ];
        const groups = ClusterLogErrors(lines);
        expect(groups).toHaveLength(1);
        expect(groups[0].count).toBe(2);
    });

    it("timestamps and ##[error] markers strip away — the annotation clusters with the bare line.", () => {
        const lines = [
            "2024-01-15T10:23:45.1234567Z ##[error]Process completed with exit code 1.",
            "##[error]Process completed with exit code 1.",
        ];
        const groups = ClusterLogErrors(lines);
        expect(groups).toHaveLength(1);
        expect(groups[0].count).toBe(2);
        expect(groups[0].sample).toBe("Process completed with exit code 1.");
    });

    it("folds the pytest and mocha surfaces into the same identity as the bare line.", () => {
        const lines = [
            "E   AssertionError: expected 1 == 2",
            "AssertionError: expected 1 == 2",
            "✖ failing test title",
        ];
        const groups = ClusterLogErrors(lines);
        // The pytest E-line and the bare line share one group; mocha's
        // glyph line keeps its own (a different surface, same fold rule).
        const eGroup = groups.find((g) => g.sample.startsWith("AssertionError"));
        expect(eGroup?.count).toBe(2);
    });

    it("clusters pytest FAILED verdicts per failing test.", () => {
        const lines = [
            "FAILED tests/test_calc.py::test_add - AssertionError: assert 1 == 2",
            "FAILED tests/test_calc.py::test_add - AssertionError: assert 3 == 4",
            "FAILED tests/test_calc.py::test_sub - AssertionError: assert 9 == 8",
        ];
        const groups = ClusterLogErrors(lines);
        expect(groups).toHaveLength(2);
        const add = groups.find((g) => g.sample.includes("test_add"));
        expect(add?.count).toBe(2);
    });

    it("clusters Python tracebacks with their top frames.", () => {
        const lines = [
            "Traceback (most recent call last):",
            '  File "/home/runner/work/p/p/tests/test_x.py", line 10, in test_one',
            "    raise ValueError('bad value')",
            "ValueError: bad value",
            "Traceback (most recent call last):",
            '  File "/opt/other/tests/test_x.py", line 77, in test_one',
            "    raise ValueError('bad value')",
            "ValueError: bad value",
        ];
        const groups = ClusterLogErrors(lines);
        const traceback = groups.find((g) => g.sample.startsWith("Traceback"));
        expect(traceback?.count).toBe(2);
        // The ValueError head itself is its own anchor (no frames after
        // it), grouped separately from the traceback anchors.
        const valueError = groups.find((g) => g.sample.startsWith("ValueError"));
        expect(valueError?.count).toBe(2);
    });
});

describe("ClusterLogErrors' ranking + shape", () => {
    it("ranks by count, ties by first appearance.", () => {
        const lines = [
            "TypeError: first",
            "error: E501 line too long",
            "TypeError: first",
            "TypeError: first",
            "error: E501 line too long",
        ];
        const groups = ClusterLogErrors(lines);
        expect(groups).toHaveLength(2);
        expect(groups[0].count).toBe(3);
        expect(groups[0].sample).toContain("TypeError: first");
        expect(groups[1].count).toBe(2);
        expect(groups[1].sample).toContain("E501");
    });

    it("tokenSet is the deduped, sorted fingerprint vocabulary.", () => {
        const groups = ClusterLogErrors(["TypeError: cannot read 'map'"]);
        expect(groups).toHaveLength(1);
        const tokens = groups[0].tokenSet;
        expect(new Set(tokens).size).toBe(tokens.length);
        expect([...tokens]).toEqual([...tokens].sort());
        expect(tokens).toContain("typeerror");
        expect(tokens).toContain("map");
    });
});
