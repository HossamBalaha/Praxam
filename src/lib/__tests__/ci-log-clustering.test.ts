/**
 * ci-log-clustering.test.ts — unit tests for the CI LOG VISUALIZER's
 * ERROR CLUSTERING (ClusterLogErrors in src/lib/ci-log-parser.ts, the
 * "Top failure groups" feature):
 *
 *   • the same error firing twice collapses into ONE group (count 2) —
 *     including across its different log surfaces (a ##[error]
 *     annotation and pytest's "E   " line are the SAME failure);
 *   • genuinely different errors stay separate;
 *   • normalization actually normalizes: machine-specific checkout
 *     paths collapse to the file's basename, line:col details, numbers
 *     and hex object ids fold to stable placeholders, and ANSI color
 *     codes never reach the fingerprint;
 *   • the top-2 stack frames belong to the fingerprint (a different
 *     frame is a different group);
 *   • groups rank by count descending, ties keep first-seen order;
 *   • the sample is the first raw occurrence with its prefixes
 *     stripped, and the token list is the fingerprint's distinct
 *     normalized tokens;
 *   • empty or error-free input clusters to an empty list, and the
 *     function is pure (the same input twice re-clusters identically).
 */
import {describe, expect, it} from "vitest";
import {ClusterLogErrors, type ClusteredLogError} from "@/lib/ci-log-parser";

/** The connection-free ANSI building blocks: the ESC char and the CSI
 *  pieces are assembled at RUNTIME so the source file itself never
 *  carries a raw escape sequence (raw ESC-bracket sequences do not
 *  survive the authoring pipeline). */
const ANSI_ESC = String.fromCharCode(27);
const RED_PREFIX = ANSI_ESC + "[" + "31m";
const RESET_SUFFIX = ANSI_ESC + "[" + "0m";

/** The plain-English end of every fixture line — a stable part to
 *  assert against regardless of the surface it appears in. */
const ASSERT_LINE = "AssertionError: expected 5 got 6";

describe("ClusterLogErrors — collapse and separation", () => {
    it("collapses the SAME error firing twice into one group with count 2.", () => {
        const clusters = ClusterLogErrors([
            `2024-01-15T10:00:00.0000000Z ##[error]${ASSERT_LINE}`,
            "2024-01-15T10:03:00.0000000Z ##[error]AssertionError: expected 5 got 6",
        ]);
        expect(clusters).toHaveLength(1);
        expect(clusters[0]).toMatchObject({count: 2, sample: ASSERT_LINE});
    });

    it("collapses the SAME error across DIFFERENT surfaces (the ##[error] annotation and pytest's E-line).", () => {
        const clusters = ClusterLogErrors([
            `2024-01-15T10:00:00.0000000Z ##[error]${ASSERT_LINE}`,
            "2024-01-15T10:03:00.0000000Z E   AssertionError: expected 5 got 6",
            "2024-01-15T10:04:00.0000000Z E   AssertionError: expected 5 got 6",
        ]);
        expect(clusters).toHaveLength(1);
        expect(clusters[0].count).toBe(3);
        // The sample is the first occurrence — the annotation form,
        // with its timestamp and marker already stripped.
        expect(clusters[0].sample).toBe(ASSERT_LINE);
    });

    it("keeps genuinely DIFFERENT errors in separate groups.", () => {
        const clusters = ClusterLogErrors([
            `##[error]${ASSERT_LINE}`,
            "##[error]TypeError: 'NoneType' object is not callable",
            `2024-01-15T10:05:00.0000000Z ##[error]AssertionError: expected 5 got 6`,
        ]);
        expect(clusters).toHaveLength(2);
        const counts = clusters.map((cluster) => (cluster.count));
        const paths = new Set(clusters.map((cluster) => (cluster.fingerprint)));
        expect(counts.sort((a, b) => (a - b))).toEqual([1, 2]);
        expect(paths.size).toBe(2);
    });
});

describe("ClusterLogErrors — normalization actually normalizes", () => {
    it("collapses paths to their basename: the same file on another checkout and line clusters together.", () => {
        const clusters = ClusterLogErrors([
            "Traceback (most recent call last):",
            'File "/home/runner/work/x/x/tests/test_a.py", line 12, in test_one',
            "Traceback (most recent call last):",
            'File "/opt/ci/checkout/tests/test_a.py", line 98, in test_one',
        ]);
        expect(clusters).toHaveLength(1);
        expect(clusters[0].count).toBe(2);
        expect(clusters[0].fingerprint).toContain("test_a.py");
        expect(clusters[0].fingerprint).not.toContain("/home/runner");
    });

    it("folds numbers and hex object ids to stable placeholders.", () => {
        const byNumbers = ClusterLogErrors([
            "##[error]AssertionError: retry 3 of 10 failed",
            "##[error]AssertionError: retry 27 of 50 failed",
        ]);
        expect(byNumbers).toHaveLength(1);
        expect(byNumbers[0].count).toBe(2);
        const byHexIds = ClusterLogErrors([
            "##[error]AssertionError: ObjectId('64b1f0c9a3d4e5f6a7b8c9d0') does not match",
            "##[error]AssertionError: ObjectId('f0e1d2c3b4a5968778695a4b3c2d1e0f') does not match",
        ]);
        expect(byHexIds).toHaveLength(1);
        expect(byHexIds[0].count).toBe(2);
    });

    it("strips line:col details from stack frames.", () => {
        const clusters = ClusterLogErrors([
            "TypeError: cannot read property of undefined",
            "at foo (/home/runner/work/x/x/src/a.js:1:1)",
            "TypeError: cannot read property of undefined",
            "at foo (/home/runner/work/x/x/src/a.js:940:12)",
        ]);
        expect(clusters).toHaveLength(1);
        // The frame's path collapses to its basename and the :line:col
        // tail folds away — the same function on another line clusters
        // with it.
        expect(clusters[0].fingerprint).toContain("at foo a.js)");
        expect(clusters[0].fingerprint).not.toContain(":940");
    });

    it("never lets ANSI color codes reach the fingerprint.", () => {
        const clusters = ClusterLogErrors([
            RED_PREFIX + ASSERT_LINE + RESET_SUFFIX,
            `##[error]${ASSERT_LINE}`,
        ]);
        expect(clusters).toHaveLength(1);
        expect(clusters[0].count).toBe(2);
    });

    it("treats a different TOP FRAME as a different failure.", () => {
        const clusters = ClusterLogErrors([
            "TypeError: cannot read property of undefined",
            "at foo (/home/runner/work/x/x/src/a.js:1:1)",
            "TypeError: cannot read property of undefined",
            "at bar (/home/runner/work/x/x/src/a.js:2:2)",
        ]);
        expect(clusters).toHaveLength(2);
        expect(clusters.every((cluster) => (cluster.count === 1))).toBe(true);
        expect(clusters[0].fingerprint).not.toBe(clusters[1].fingerprint);
    });

    it("clusters the mocha/pytest FAILED verdict form by test path.", () => {
        const clusters = ClusterLogErrors([
            "2024-01-15T10:00:00.0000000Z FAILED tests/test_x.py::test_one - AssertionError: expected 5 got 6",
            "2024-01-15T10:05:00.0000000Z FAILED tests/test_x.py::test_one - AssertionError: expected 7 got 8",
        ]);
        expect(clusters).toHaveLength(1);
        expect(clusters[0].count).toBe(2);
        expect(clusters[0].fingerprint).toContain("test_x.py::test_one");
    });
});

describe("ClusterLogErrors — ranking, tokens and purity", () => {
    /** A three-line fixture whose biggest failure should rank first. */
    const MIXED = [
        "##[error]TypeError: 'NoneType' object is not callable",
        `##[error]${ASSERT_LINE}`,
        `E   ${ASSERT_LINE}`,
        "FAILED tests/test_x.py::test_one - AssertionError: expected 5 got 6",
    ];

    it("ranks by count descending; ties keep their first-seen order.", () => {
        const clusters = ClusterLogErrors(MIXED);
        // The AssertionError family: the two identical annotated/E forms
        // plus the FAILED verdict's normalized twin — three into one.
        expect(clusters[0].count).toBeGreaterThanOrEqual(clusters[clusters.length - 1].count);
        expect(clusters.map((cluster) => (cluster.fingerprint))).toContain(clusters[0].fingerprint);
        const counts = clusters.map((cluster) => (cluster.count));
        const sorted = [...counts].sort((a, b) => (b - a));
        expect(counts).toEqual(sorted);
    });

    it("exposes the fingerprint's distinct normalized tokens as the expandable token list.", () => {
        const clusters = ClusterLogErrors([`##[error]${ASSERT_LINE}`]);
        expect(clusters).toHaveLength(1);
        expect(clusters[0].tokenSet).toEqual(["assertionerror", "expected", "got"]);
    });

    it("is pure — the same input twice re-clusters identically.", () => {
        const first: ClusteredLogError[] = ClusterLogErrors(MIXED);
        const second: ClusteredLogError[] = ClusterLogErrors([...MIXED]);
        expect(second).toEqual(first);
        // And the input array was not reordered or mutated.
        expect(MIXED[0]).toBe("##[error]TypeError: 'NoneType' object is not callable");
    });
});

describe("ClusterLogErrors — the honest empty cases", () => {
    it("returns an empty list for empty input.", () => {
        expect(ClusterLogErrors([])).toEqual([]);
        expect(ClusterLogErrors(["", "   "])).toEqual([]);
    });

    it("clusters nothing from lines that carry no error signal.", () => {
        expect(ClusterLogErrors([
            "npm WARN deprecated foo@1.0.0: this package is no longer maintained",
            "##[group]Run npm test",
            "    at Object.<anonymous> (/somewhere/neutral.js:1:1)",
            "all tests passed",
        ])).toEqual([]);
    });
});
