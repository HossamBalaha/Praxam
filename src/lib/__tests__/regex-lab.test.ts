/**
 * The v0.3.1 ecosystem-round unit tests: the REGEX LAB engine —
 * compilation, flags, match/group enumeration, highlight segments and
 * the Python re snippet generation.
 */
import {describe, expect, it} from "vitest";
import {
    buildHighlightSegments,
    compileRegex,
    DEFAULT_REGEX_FLAGS,
    findMatches,
    flagsToString,
    stringToFlags,
    toPythonSnippet,
} from "@/lib/regex-lab";

describe("the Regex Lab engine", () => {
    it("compiles a valid pattern and reports bad patterns without throwing", () => {
        const ok = compileRegex("[a-z]+", DEFAULT_REGEX_FLAGS);
        expect(ok.re).not.toBeNull();
        expect(ok.error).toBeNull();
        expect(ok.flags).toBe("gi");
        const bad = compileRegex("[a-z", DEFAULT_REGEX_FLAGS);
        expect(bad.re).toBeNull();
        expect(bad.error).toBeTruthy();
    });

    it("renders the toggles as the canonical flag string and back", () => {
        expect(flagsToString({global: true, ignoreCase: true, multiline: false, dotAll: false, extended: false})).toBe("gi");
        expect(flagsToString({global: false, ignoreCase: false, multiline: true, dotAll: true, extended: true})).toBe("msx");
        expect(stringToFlags("gimsx")).toEqual({
            global: true,
            ignoreCase: true,
            multiline: true,
            dotAll: true,
            extended: true,
        });
    });

    it("enumerates every match with its numbered and named groups", () => {
        const {re} = compileRegex("(?<user>[a-z0-9.]+)@(example\\.com)", {global: true, ignoreCase: true, multiline: false, dotAll: false, extended: false});
        expect(re).not.toBeNull();
        const matches = findMatches(re!, "mail hossam@example.com and sales@example.com now");
        expect(matches).toHaveLength(2);
        expect(matches[0]!.text).toBe("hossam@example.com");
        const group1 = matches[0]!.groups.find((g) => g.number === 1);
        expect(group1?.text).toBe("hossam");
        expect(group1?.name).toBe("user");
    });

    it("respects the g flag (first match only without it)", () => {
        const {re} = compileRegex("a", {global: false, ignoreCase: false, multiline: false, dotAll: false, extended: false});
        const matches = findMatches(re!, "banana");
        expect(matches).toHaveLength(1);
        const {re: reG} = compileRegex("a", {global: true, ignoreCase: false, multiline: false, dotAll: false, extended: false});
        expect(findMatches(reG!, "banana")).toHaveLength(3);
    });

    it("slices the text into highlighted segments with match ordinals", () => {
        const segments = buildHighlightSegments("one two", [
            {start: 0, end: 3, text: "one", groups: []},
            {start: 4, end: 7, text: "two", groups: []},
        ]);
        expect(segments.map((s) => s.text)).toEqual(["one", " ", "two"]);
        expect(segments[0]!.matchOrdinal).toBe(1);
        expect(segments[2]!.matchOrdinal).toBe(2);
    });

    it("generates the equivalent Python re snippet with the flags mapped", () => {
        const snippet = toPythonSnippet(
            "(?<user>[a-z]+)@example",
            {global: true, ignoreCase: true, multiline: true, dotAll: false, extended: false}
        );
        expect(snippet).toContain("import re");
        expect(snippet).toContain("re.IGNORECASE | re.MULTILINE");
        expect(snippet).toContain("pattern.finditer(text)");
        // The g flag is positional in Python (finditer) — never emitted.
        expect(snippet).not.toContain("re.G");
    });

    it("escapes backslashes and quotes for the Python literal", () => {
        const snippet = toPythonSnippet("\\d+\"x\"", DEFAULT_REGEX_FLAGS);
        expect(snippet).toContain('r"\\\\d+\\"x\\""');
    });
});
