/**
 * local-history-guards.test.ts — pins the slug containment validators
 * (audit H1 — the /api/local-history path-traversal fix).
 *
 * The local-history routes take the folder / file slugs straight from
 * the client and join them into filesystem paths. slugify is lossless
 * base64url, so a slug can encode ANY string — "..", "../..",
 * "/etc/passwd", "C:\…", NUL bytes. isSafeFolderSlug / isSafeFileSlug
 * (src/app/api/local-history/list/route-helpers.ts) pin exactly the
 * two shapes the tree produces:
 *   - folder: ONE segment (the tree's synthetic project-root entry uses
 *     the "." sentinel, which path.join normalizes away — it stays
 *     legal while every other dot-relative alias is refused);
 *   - file: a RELATIVE path that may contain "/" separators (nested
 *     files, e.g. "Data Files/SensorReadings.csv") but never an
 *     absolute, ".."-traversal, backslash or NUL form.
 */
import {describe, expect, it} from "vitest";
import {
    isSafeFileSlug,
    isSafeFolderSlug,
} from "@/app/api/local-history/list/route-helpers";

/** slugify is pure Buffer base64url — build the slugs the same way
 *  here so the test stays independent of scripts.ts. */
function slug(value: string): string {
    return Buffer.from(value, "utf-8").toString("base64url");
}

describe("isSafeFolderSlug", () => {
    it("accepts a plain single-segment folder slug", () => {
        expect(isSafeFolderSlug(slug("Algorithms"))).toBe(true);
    });

    it("accepts the tree's '.' project-root sentinel", () => {
        // The synthetic root entry's slug — path.join(scriptsRoot, ".")
        // resolves to the root itself, so root-level files ride the
        // same (folderSlug, fileSlug) machinery as any other file.
        expect(isSafeFolderSlug(slug("."))).toBe(true);
    });

    it("rejects a folder slug decoding to '..' (parent traversal)", () => {
        expect(isSafeFolderSlug(slug(".."))).toBe(false);
        expect(isSafeFolderSlug(slug("../"))).toBe(false);
        expect(isSafeFolderSlug(slug("../.."))).toBe(false);
    });

    it("rejects a folder slug decoding to an absolute path", () => {
        expect(isSafeFolderSlug(slug("/etc"))).toBe(false);
        expect(isSafeFolderSlug(slug("C:"))).toBe(false);
    });

    it("rejects raw traversal text that is not a slug at all", () => {
        // Defense in depth — path fragments must be refused before
        // they are even decoded (snapshotDir joins the RAW slug).
        expect(isSafeFolderSlug("../../etc")).toBe(false);
        expect(isSafeFolderSlug("..")).toBe(false);
        expect(isSafeFolderSlug("/etc")).toBe(false);
        expect(isSafeFolderSlug("..\\..\\etc\\passwd")).toBe(false);
    });

    it("rejects a home-prefix and a NUL-bearing folder slug", () => {
        expect(isSafeFolderSlug(slug("~root"))).toBe(false);
        expect(isSafeFolderSlug(slug("fo\u0000o"))).toBe(false);
    });

    it("rejects empty or garbage slugs", () => {
        // "!!!" base64url-decodes to an empty string (invalid
        // characters are dropped), so it is refused as empty.
        expect(isSafeFolderSlug("")).toBe(false);
        expect(isSafeFolderSlug("!!!")).toBe(false);
    });
});

describe("isSafeFileSlug", () => {
    it("accepts a plain file slug", () => {
        expect(isSafeFileSlug(slug("main.py"))).toBe(true);
    });

    it("accepts a NESTED file slug (a relative path with '/' separators)", () => {
        expect(isSafeFileSlug(slug("Data Files/SensorReadings.csv"))).toBe(true);
        expect(isSafeFileSlug(slug("sub/deep/notes.md"))).toBe(true);
    });

    it("rejects a file slug decoding to '..'", () => {
        expect(isSafeFileSlug(slug(".."))).toBe(false);
    });

    it("rejects a file slug decoding to 'a/../../b' (escape inside the folder)", () => {
        expect(isSafeFileSlug(slug("a/../../b"))).toBe(false);
        expect(isSafeFileSlug(slug("./x"))).toBe(false);
    });

    it("rejects an absolute decoded path (POSIX and Windows drive forms)", () => {
        expect(isSafeFileSlug(slug("/etc/passwd"))).toBe(false);
        expect(isSafeFileSlug(slug("C:\\etc\\passwd"))).toBe(false);
    });

    it("rejects backslash traversal ('..\\..\\etc\\passwd')", () => {
        expect(isSafeFileSlug(slug("..\\..\\etc\\passwd"))).toBe(false);
        expect(isSafeFileSlug(slug("a\\b"))).toBe(false);
    });

    it("rejects a NUL byte in the decoded value", () => {
        expect(isSafeFileSlug(slug("a\u0000b"))).toBe(false);
    });

    it("rejects raw traversal text, empty and garbage slugs", () => {
        expect(isSafeFileSlug("/etc/passwd")).toBe(false);
        expect(isSafeFileSlug("..")).toBe(false);
        expect(isSafeFileSlug("")).toBe(false);
        expect(isSafeFileSlug("???")).toBe(false);
    });
});
