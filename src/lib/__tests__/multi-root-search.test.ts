/**
 * multi-root-search.test.ts — the MULTI-ROOT half of
 * /api/full-text-search (the unified search's cross-root mode): the
 * requested-roots parsing, the root RESOLUTION against the server's
 * known-root set (including every REFUSAL — unknown roots, relative
 * paths, over-cap requests, drive roots and the app's own directory),
 * and the RESULT TAGGING that carries each hit's root.
 */
import {describe, expect, it} from "vitest";
import path from "node:path";
import {
    parseRequestedRoots,
    resolveSearchRoots,
    tagHitWithRoot,
    type Hit,
    type RootedHit,
} from "@/app/api/full-text-search/route";
import {MAX_ROOTS} from "@/lib/workspace-sessions";

/** A cross-platform absolute fixture (both sides resolve identically). */
const rootAlpha = path.resolve("/projects/alpha");
const rootBeta = path.resolve("/projects/beta");
const rootGamma = path.resolve("/projects/gamma");

/** The known-root set the tests resolve against. */
const known = [rootAlpha, rootBeta, rootGamma];

/** One plain hit fixture. */
function baseHit(overrides: Partial<Hit> = {}): Hit {
    return {
        folder: "Algorithms",
        folderSlug: "QWxnb3JpdGhtcw==",
        file: "QuickSort.py",
        fileSlug: "UXVpY2tTb3J0LnB5",
        line: 12,
        snippet: "def quicksort(items):",
        ...overrides,
    };
}

describe("parseRequestedRoots — the raw roots parameter", () => {
    it("reads a string array as-is (trimmed)", () => {
        expect(parseRequestedRoots([` ${rootAlpha} `, rootBeta])).toEqual([rootAlpha, rootBeta]);
    });

    it("drops non-strings, empty entries and oversized entries", () => {
        expect(parseRequestedRoots([rootAlpha, 42, null, "", "   ", "x".repeat(1025)]))
            .toEqual([rootAlpha]);
    });

    it("treats every non-array input (missing param, string, object) as the single-root default", () => {
        expect(parseRequestedRoots(undefined)).toEqual([]);
        expect(parseRequestedRoots(null)).toEqual([]);
        expect(parseRequestedRoots(rootAlpha)).toEqual([]);
        expect(parseRequestedRoots({0: rootAlpha, length: 1})).toEqual([]);
    });
});

describe("resolveSearchRoots — root resolution against the known roots", () => {
    it("resolves an empty request to the single-root default (no roots, no error)", () => {
        const verdict = resolveSearchRoots([], known);
        expect(verdict.roots).toEqual([]);
        expect(verdict.error).toBeNull();
    });

    it("resolves every requested root it knows, in request order", () => {
        const verdict = resolveSearchRoots([rootGamma, rootAlpha], known);
        expect(verdict.roots).toEqual([rootGamma, rootAlpha]);
        expect(verdict.error).toBeNull();
    });

    it("dedupes repeated roots (the same root twice is still one root)", () => {
        const verdict = resolveSearchRoots([rootAlpha, rootAlpha], known);
        expect(verdict.roots).toEqual([rootAlpha]);
        expect(verdict.error).toBeNull();
    });

    it("accepts differently-spelled known roots once resolved (trailing separators)", () => {
        const sloppy = `${rootAlpha}${path.sep}`;
        const verdict = resolveSearchRoots([sloppy], known);
        expect(verdict.error).toBeNull();
        expect(verdict.roots).toEqual([rootAlpha]);
    });
});

describe("resolveSearchRoots — the validation refusal", () => {
    it("refuses a root outside the workspace's known roots", () => {
        const stranger = path.resolve("/elsewhere/stranger");
        const verdict = resolveSearchRoots([rootAlpha, stranger], known);
        expect(verdict.roots).toEqual([]);
        expect(verdict.error).toContain(stranger);
        expect(verdict.error).toContain("known project roots");
    });

    it("refuses relative root paths", () => {
        const verdict = resolveSearchRoots(["projects/alpha"], known);
        expect(verdict.roots).toEqual([]);
        expect(verdict.error).toContain("must be absolute");
    });

    it(`refuses more than MAX_ROOTS (${MAX_ROOTS}) requested roots`, () => {
        const many = Array.from({length: MAX_ROOTS + 1}, (_unused, i) => path.resolve(`/projects/p${i}`));
        const verdict = resolveSearchRoots(many, many);
        expect(verdict.roots).toEqual([]);
        expect(verdict.error).toContain(`${MAX_ROOTS}`);
        expect(verdict.error).toContain(`${MAX_ROOTS + 1}`);
    });

    it("refuses the drive/filesystem root even when it somehow appears in the known set", () => {
        const driveRoot = path.parse(rootAlpha).root;
        const verdict = resolveSearchRoots([driveRoot], [driveRoot, ...known]);
        expect(verdict.roots).toEqual([]);
        expect(verdict.error).toContain("drive root");
    });

    it("refuses the app's own directory even when it somehow appears in the known set", () => {
        const appDir = process.cwd();
        const verdict = resolveSearchRoots([appDir], [appDir, ...known]);
        expect(verdict.roots).toEqual([]);
        expect(verdict.error).toContain("app's own directory");
    });

    it("refuses a forbidden-name root (node_modules) even when it appears in the known set", () => {
        const forbidden = path.resolve(appForbidden());
        const verdict = resolveSearchRoots([forbidden], [forbidden, ...known]);
        expect(verdict.roots).toEqual([]);
        expect(verdict.error).toContain("node_modules");
    });
});

/** A node_modules path under a fixture parent (the reserved-name guard). */
function appForbidden(): string {
    return path.join(path.parse(rootAlpha).root, "work", "node_modules");
}

describe("tagHitWithRoot — the result tagging", () => {
    it("tags one hit with its root's display name and absolute path", () => {
        const tagged: RootedHit = tagHitWithRoot(baseHit(), rootAlpha);
        expect(tagged.root).toBe(path.basename(rootAlpha));
        expect(tagged.rootPath).toBe(rootAlpha);
        expect(tagged.folder).toBe("Algorithms");
        expect(tagged.file).toBe("QuickSort.py");
        expect(tagged.fileSlug).toBe("UXVpY2tTb3J0LnB5");
        expect(tagged.line).toBe(12);
        expect(tagged.snippet).toBe("def quicksort(items):");
    });

    it("never mutates the original hit (the tag is a copy)", () => {
        const hit = baseHit();
        const before = {...hit};
        tagHitWithRoot(hit, rootBeta);
        expect(hit).toEqual(before);
        expect((hit as RootedHit).root).toBeUndefined();
    });

    it("keeps distinct roots distinguishable on identically-named files", () => {
        const left = tagHitWithRoot(baseHit(), rootAlpha);
        const right = tagHitWithRoot(baseHit(), rootBeta);
        expect(left.rootPath).not.toEqual(right.rootPath);
        expect(left.root).toBe(path.basename(rootAlpha));
        expect(right.root).toBe(path.basename(rootBeta));
    });
});
