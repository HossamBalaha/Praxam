/**
 * watch-completions.test.ts — unit tests for the Debug panel's
 * watch-expression completion core (src/lib/watch-completions.ts, #20):
 * the trailing-token filter over the current stop's LOCALS plus the
 * previously-added watch expressions, with member access (a "." in the
 * token) explicitly out of scope.
 */
import {describe, expect, it} from "vitest";
import {filterWatchSuggestions, watchCompletionToken} from "@/lib/watch-completions";

describe("watchCompletionToken", () => {
    it("the trailing whitespace-delimited chunk of the input", () => {
        expect(watchCompletionToken("x")).toBe("x");
        expect(watchCompletionToken("x + to")).toBe("to");
        expect(watchCompletionToken("  x")).toBe("x");
        // Trailing whitespace leaves no token to complete.
        expect(watchCompletionToken("x +   ")).toBeNull();
    });

    it("empty input has no token", () => {
        expect(watchCompletionToken("")).toBeNull();
        expect(watchCompletionToken("   ")).toBeNull();
    });

    it("a token containing a '.' is a member access — out of scope", () => {
        expect(watchCompletionToken("obj.")).toBeNull();
        expect(watchCompletionToken("obj.mem")).toBeNull();
        expect(watchCompletionToken("x + obj.fie")).toBeNull();
    });
});

describe("filterWatchSuggestions", () => {
    const locals = ["x", "total", "data", "result"];
    const watches = ["x + 1", "total * 100"];

    it("prefix-filters locals first, then watches (case-insensitive)", () => {
        expect(filterWatchSuggestions("t", locals, watches)).toEqual(["total", "total * 100"]);
        expect(filterWatchSuggestions("X", locals, watches)).toEqual(["x", "x + 1"]);
        expect(filterWatchSuggestions("da", locals, watches)).toEqual(["data"]);
    });

    it("an empty or member token offers nothing", () => {
        expect(filterWatchSuggestions("", locals, watches)).toEqual([]);
        expect(filterWatchSuggestions("obj.", locals, watches)).toEqual([]);
        expect(filterWatchSuggestions("obj.fie", locals, watches)).toEqual([]);
    });

    it("a fully-typed candidate is not re-suggested", () => {
        expect(filterWatchSuggestions("x", locals, watches)).toEqual(["x + 1"]);
        expect(filterWatchSuggestions("total", locals, watches)).toEqual(["total * 100"]);
    });

    it("de-duplicates and caps the list", () => {
        const manyLocals = Array.from({length: 30}, (_, i) => `var${i}`);
        expect(filterWatchSuggestions("var", manyLocals, [])).toHaveLength(12);
        expect(filterWatchSuggestions("var", manyLocals, manyLocals)).toHaveLength(12);
        // The cap keeps the FIRST 12 (locals before watches).
        expect(filterWatchSuggestions("var", manyLocals, ["varExtra"])[0]).toBe("var0");
    });

    it("no matches → empty list (the popup simply never opens)", () => {
        expect(filterWatchSuggestions("zzz", locals, watches)).toEqual([]);
        expect(filterWatchSuggestions("x", [], [])).toEqual([]);
    });
});
