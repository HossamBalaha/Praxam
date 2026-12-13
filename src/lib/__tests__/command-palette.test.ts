/**
 * command-palette.test.ts — pins the palette's MODE-PREFIX routing and
 * the custom quick-open scoring (the "@" symbols / "#" files modes),
 * the pieces that stay pure and testable outside the cmdk dialog.
 */

import {describe, expect, it} from "vitest";
import {PaletteModeOf, ScoreEntryMatch} from "@/components/command-palette";

describe("PaletteModeOf (the mode-prefix router)", () => {
    it("routes @ to symbols and # to files.", () => {
        expect(PaletteModeOf("@main")).toBe("symbols");
        expect(PaletteModeOf("#readme")).toBe("files");
    });

    it("keeps everything else on commands, including the > hint.", () => {
        expect(PaletteModeOf("")).toBe("commands");
        expect(PaletteModeOf("> run")).toBe("commands");
        expect(PaletteModeOf("run")).toBe("commands");
    });
});

describe("ScoreEntryMatch (the quick-open scorer)", () => {
    it("scores prefix hits above word-boundary hits above substrings.", () => {
        expect(ScoreEntryMatch("read", "readme.md")).toBe(3);
        expect(ScoreEntryMatch("md", "readme.md")).toBe(2);
        expect(ScoreEntryMatch("me", "readme.md")).toBe(1);
    });

    it("rejects non-matches with -1 and passes everything on an empty query.", () => {
        expect(ScoreEntryMatch("zzz", "readme.md")).toBe(-1);
        expect(ScoreEntryMatch("", "anything")).toBe(0);
    });

    it("matches case-insensitively and escapes regex metacharacters.", () => {
        expect(ScoreEntryMatch("README", "readme.md")).toBe(3);
        expect(ScoreEntryMatch(".md", "readme.md")).toBe(2);
        expect(ScoreEntryMatch("a+b", "readme")).toBe(-1);
    });
});
