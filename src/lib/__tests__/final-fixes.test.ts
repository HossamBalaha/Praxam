/**
 * final-fixes.test.ts — unit tests for the final-fixes batch:
 *
 *  1. The snippet STARTER PACK (lib/snippet-seed.ts) — the library no
 *     longer opens empty: the seed builds the full starter set, every
 *     entry is insertable (name + non-empty body + tags), and the
 *     names are unique so the palette/manager never collide.
 *  2. The DuckDB no-file PICKER (components/duckdb-workbench.tsx's
 *     collectAnalyticalFiles) — only .parquet / .csv / .feather files
 *     survive, malformed rows are skipped, and the biggest tables sort
 *     first.
 *  3. The FOOTER FLICKER fix (lib/extensions-registry.ts's
 *     mergeStatusBarItem) — re-registering a status-bar item keeps its
 *     POSITION stable (no more clock/word-count swapping) and an
 *     identical update returns the same array reference (no emit, no
 *     re-render).
 */
import {describe, expect, it} from "vitest";
import {buildStarterSnippets, STARTER_SNIPPET_COUNT} from "@/lib/snippet-seed";
import {collectAnalyticalFiles} from "@/components/duckdb-workbench";
import {mergeStatusBarItem} from "@/lib/extensions-registry";

describe("footer flicker fix (extensions-registry mergeStatusBarItem)", () => {
    const base = [
        {extId: "word-count", id: "wc", text: "0 words / 0 chars", tooltip: "Counts"},
        {extId: "timestamp-statusbar", id: "ts", text: "05:42:05", tooltip: "Clock"},
    ];

    it("re-registering an existing item KEEPS its position (no swapping)", () => {
        const next = mergeStatusBarItem(base, "timestamp-statusbar", "ts", "05:42:06", "Clock");
        expect(next.map((b) => b.id)).toEqual(["wc", "ts"]);
        expect(next[1].text).toBe("05:42:06");
        // The untouched sibling keeps its exact reference (React-friendly).
        expect(next[0]).toBe(base[0]);
    });

    it("an identical re-registration returns the SAME array reference (no emit)", () => {
        expect(mergeStatusBarItem(base, "word-count", "wc", "0 words / 0 chars", "Counts")).toBe(base);
        expect(mergeStatusBarItem(base, "timestamp-statusbar", "ts", "05:42:05", "Clock")).toBe(base);
    });

    it("a new item appends at the end (first registration order wins)", () => {
        const next = mergeStatusBarItem(base, "another-ext", "gx", "hello", undefined);
        expect(next.length).toBe(3);
        expect(next[2]).toEqual({extId: "another-ext", id: "gx", text: "hello", tooltip: undefined});
    });

    it("a text change with no prior tooltip updates in place", () => {
        const solo = [{extId: "e", id: "x", text: "a", tooltip: undefined}];
        const next = mergeStatusBarItem(solo, "e", "x", "b");
        expect(next).not.toBe(solo);
        expect(next[0].text).toBe("b");
    });
});

describe("snippet starter pack (snippet-seed.ts)", () => {
    it("seeds a non-empty, uniquely-named, insertable library", () => {
        const seeded = buildStarterSnippets(1_700_000_000_000);
        expect(seeded.length).toBe(STARTER_SNIPPET_COUNT);
        expect(seeded.length).toBeGreaterThan(0);
        const names = new Set(seeded.map((s) => s.name));
        expect(names.size).toBe(seeded.length);
        for (const s of seeded) {
            expect(s.content.trim().length).toBeGreaterThan(0);
            expect(Array.isArray(s.tags)).toBe(true);
            expect(s.createdAt).toBe(1_700_000_000_000);
            expect(s.updatedAt).toBe(1_700_000_000_000);
        }
    });

    it("is Python-first but covers the polyglot runtimes", () => {
        const seeded = buildStarterSnippets();
        const languages = new Set(seeded.flatMap((s) => s.tags));
        expect(languages.has("python")).toBe(true);
        // The most-used polyglot starters ride along.
        for (const tag of ["javascript", "bash", "r", "matlab"]) {
            expect(languages.has(tag)).toBe(true);
        }
    });

    it("stamps fresh timestamps per call (no shared frozen epoch)", () => {
        const a = buildStarterSnippets(100);
        const b = buildStarterSnippets(200);
        expect(b[0].createdAt).toBe(200);
        expect(a[0].createdAt).toBe(100);
    });
});

describe("DuckDB analytical-file picker (collectAnalyticalFiles)", () => {
    it("keeps only .parquet / .csv / .feather files", () => {
        const targets = collectAnalyticalFiles([
            {
                name: "Chapter01",
                slug: "chapter01",
                files: [
                    {name: "data.parquet", slug: "s1", size: 500},
                    {name: "table.CSV", slug: "s2", size: 300},
                    {name: "vectors.feather", slug: "s3", size: 100},
                    {name: "script.py", slug: "s4", size: 900},
                    {name: "notes.txt", slug: "s5", size: 50},
                ],
            },
        ]);
        expect(targets.map((t) => t.fileName)).toEqual(["data.parquet", "table.CSV", "vectors.feather"]);
    });

    it("skips malformed folder/file rows without throwing", () => {
        // Deliberately malformed input — typed loose on purpose.
        const folders = [
            null,
            {name: "NoSlug"},
            {slug: "no-name", files: [{name: "x.csv"}]},
            {
                name: "Good",
                slug: "good",
                files: [{name: "ok.csv", slug: "ok"}, {slug: "nameless"}, "junk"],
            },
        ] as unknown as Parameters<typeof collectAnalyticalFiles>[0];
        const targets = collectAnalyticalFiles(folders);
        expect(targets.length).toBe(1);
        expect(targets[0].fileName).toBe("ok.csv");
        expect(targets[0].folderName).toBe("Good");
    });

    it("sorts the biggest tables first and carries folder + size", () => {
        const targets = collectAnalyticalFiles([
            {
                name: "Small",
                slug: "small",
                files: [{name: "tiny.csv", slug: "t", size: 10}],
            },
            {
                name: "Big",
                slug: "big",
                files: [{name: "huge.parquet", slug: "h", size: 10_000}],
            },
        ]);
        expect(targets[0].fileName).toBe("huge.parquet");
        expect(targets[0].folderSlug).toBe("big");
        expect(targets[0].size).toBe(10_000);
        expect(targets[1].fileName).toBe("tiny.csv");
        expect(targets[1].size).toBe(10);
    });

    it("returns an empty list for an empty project", () => {
        expect(collectAnalyticalFiles([])).toEqual([]);
        expect(collectAnalyticalFiles([{name: "Empty", slug: "empty", files: []}])).toEqual([]);
    });
});
