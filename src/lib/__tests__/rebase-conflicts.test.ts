/**
 * rebase-conflicts.test.ts — the INTERACTIVE-REBASE CONFLICT RESOLUTION
 * ASSISTANT's pure halves (lib/rebase-conflicts.ts):
 *
 *  1. ExtractConflictRegions — the standard marker grammar: `<<<<<<<`
 *     starts ours, the optional diff3 `|||||||` base section, the
 *     `=======` separator (exactly seven equals) switches to theirs,
 *     `>>>>>>>` closes. Clean files are omitted; an unterminated block
 *     stops the scan of THAT file (no phantom hunks); multiple files
 *     and multiple hunks per file come out in order.
 *  2. buildConflictResolutionPrompt — both sides ride labelled fences
 *     (plus the base when diff3 kept it) and the TASK line pins the
 *     answer shape (one fence, no markers).
 *  3. FormatConflictSuggestion — the copyable per-file block: the
 *     manual-application header, per-hunk fenced sections, empty
 *     resolutions skipped, "" when nothing answered.
 */
import {describe, expect, it} from "vitest";
import {
    buildConflictResolutionPrompt,
    ExtractConflictRegions,
    FormatConflictSuggestion,
} from "@/lib/rebase-conflicts";

/** A standard two-hunk conflicted file (the shape git writes). */
const CONFLICTED = [
    "first = 1",
    "<<<<<<< HEAD",
    "ours line",
    "=======",
    "theirs line",
    ">>>>>>> feature",
    "middle = 2",
    "<<<<<<< HEAD",
    "ours two",
    "=======",
    "theirs two",
    ">>>>>>> feature",
    "last = 3",
].join("\n");

/** The diff3 layout with the common-ancestor section kept. */
const DIFF3 = [
    "top",
    "<<<<<<< HEAD",
    "ours",
    "||||||| merged common ancestors",
    "base",
    "=======",
    "theirs",
    ">>>>>>> branch",
].join("\n");

describe("ExtractConflictRegions — the marker parser", () => {
    it("parses ours/theirs between the standard markers, multiple hunks in order", () => {
        const regions = ExtractConflictRegions({"src/app.py": CONFLICTED});
        expect(regions).toHaveLength(1);
        expect(regions[0].file).toBe("src/app.py");
        expect(regions[0].hunks).toHaveLength(2);
        expect(regions[0].hunks[0].ours).toEqual(["ours line"]);
        expect(regions[0].hunks[0].theirs).toEqual(["theirs line"]);
        expect(regions[0].hunks[0].base).toBeNull();
        expect(regions[0].hunks[1].ours).toEqual(["ours two"]);
        expect(regions[0].hunks[1].theirs).toEqual(["theirs two"]);
    });

    it("carries the diff3 base section when the merge kept it", () => {
        const regions = ExtractConflictRegions({"a.txt": DIFF3});
        expect(regions[0].hunks).toHaveLength(1);
        expect(regions[0].hunks[0].ours).toEqual(["ours"]);
        expect(regions[0].hunks[0].base).toEqual(["base"]);
        expect(regions[0].hunks[0].theirs).toEqual(["theirs"]);
    });

    it("keeps multi-line sides intact and handles empty sides", () => {
        const text = [
            "x = 1",
            "<<<<<<< HEAD",
            "a1",
            "a2",
            "a3",
            "=======",
            ">>>>>>> b",
        ].join("\n");
        const regions = ExtractConflictRegions({"f.py": text});
        expect(regions[0].hunks[0].ours).toEqual(["a1", "a2", "a3"]);
        expect(regions[0].hunks[0].theirs).toEqual([]);
    });

    it("treats an eight-equals underline as CONTENT (only exactly seven separates)", () => {
        // The setext underline sits INSIDE the ours side — a parser that
        // matched any equals-run would switch to theirs one line early.
        const text = [
            "<<<<<<< HEAD",
            "A heading",
            "========",
            "ours body",
            "=======",
            "theirs",
            ">>>>>>> b",
        ].join("\n");
        const regions = ExtractConflictRegions({"doc.md": text});
        expect(regions[0].hunks).toHaveLength(1);
        expect(regions[0].hunks[0].ours).toEqual(["A heading", "========", "ours body"]);
        expect(regions[0].hunks[0].theirs).toEqual(["theirs"]);
    });

    it("omits clean files and stops at an unterminated block (no phantom hunks)", () => {
        const clean = "a = 1\nb = 2\n";
        const noMarkers = "just text\n";
        const unterminated = "ok\n<<<<<<< HEAD\nnever closed";
        const regions = ExtractConflictRegions({
            "clean.py": clean,
            "plain.txt": noMarkers,
            "broken.py": unterminated,
            "good.py": CONFLICTED,
        });
        expect(regions).toHaveLength(1);
        expect(regions[0].file).toBe("good.py");
    });

    it("handles one-sided conflicts (ours deleted, theirs added) and skips non-strings", () => {
        const regions = ExtractConflictRegions({
            "deleted.txt": ["<<<<<<< HEAD", "=======", "kept", ">>>>>>> b"].join("\n"),
            "junk.bin": undefined as unknown as string,
        });
        expect(regions).toHaveLength(1);
        expect(regions[0].hunks[0].ours).toEqual([]);
        expect(regions[0].hunks[0].theirs).toEqual(["kept"]);
    });
});

describe("buildConflictResolutionPrompt", () => {
    it("labels both sides in fences and pins the answer shape", () => {
        const prompt = buildConflictResolutionPrompt({
            file: "src/app.py",
            hunkIndex: 2,
            hunkCount: 3,
            ours: ["ours line"],
            theirs: ["theirs line"],
        });
        expect(prompt).toContain("src/app.py");
        expect(prompt).toContain("hunk 2 of 3");
        expect(prompt).toContain("OURS (the current branch's lines):");
        expect(prompt).toContain("ours line");
        expect(prompt).toContain("THEIRS (the incoming commit's lines):");
        expect(prompt).toContain("theirs line");
        expect(prompt).not.toContain("BASE");
        expect(prompt).toContain("TASK:");
    });

    it("includes the base fence only when diff3 kept one, and notes empty sides", () => {
        const withBase = buildConflictResolutionPrompt({
            file: "a.txt",
            hunkIndex: 1,
            hunkCount: 1,
            ours: ["ours"],
            theirs: [],
            base: ["base"],
        });
        expect(withBase).toContain("BASE (the common ancestor, when provided):");
        expect(withBase).toContain("base");
        expect(withBase).toContain("(empty side)");
    });
});

describe("FormatConflictSuggestion — the copyable block", () => {
    it("states the manual-application contract and fences every answered hunk", () => {
        const text = FormatConflictSuggestion("src/app.py", ["merged one", "merged two"]);
        expect(text).toContain("Suggested resolutions for src/app.py");
        expect(text).toContain("apply them MANUALLY");
        expect(text).toContain("git rebase --continue");
        expect(text).toContain("## Hunk 1");
        expect(text).toContain("merged one");
        expect(text).toContain("## Hunk 2");
        expect(text).toContain("merged two");
    });

    it("skips failed hunks and returns \"\" when nothing answered", () => {
        const partial = FormatConflictSuggestion("a.py", ["merged", null]);
        expect(partial).toContain("## Hunk 1");
        expect(partial).not.toContain("## Hunk 2");
        expect(FormatConflictSuggestion("a.py", [null, ""])).toBe("");
    });
});
