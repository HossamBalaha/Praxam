/**
 * markSpellWords letter-run boundary parity tests (zigzag
 * view↔edit parity fix). The spell API (/api/spell) tokenizes words as
 * MAXIMAL Latin/Cyrillic letter runs — digits, underscores, "#" and
 * other symbols are separators. The edit-mode overlay + the marked
 * plain-text twin must mark the SAME occurrences the server flagged,
 * including runs adjacent to digits ("1px" → "px", "#e5e7eb" → "eb").
 *
 * These tests walk the matcher's OUTPUT geometry (the string slices
 * around each marked span) instead of the DOM, asserting exact
 * offsets for the reported constructs.
 */
import {describe, expect, it} from "vitest";
import {markSpellWords} from "../spell-marks";
import * as React from "react";

/** Flatten markSpellWords' output into the marked words + their exact
 * character offsets within the walked string. */
function MarkedPositions(text: string, words: string[]): Array<{ word: string; start: number }> {
    const node = markSpellWords(text, new Set(words), () => undefined) as React.ReactNode;
    const out: Array<{ word: string; start: number }> = [];
    const pieces = Array.isArray(node) ? node : [node];
    let at = 0;
    for (const piece of pieces) {
        if (typeof piece === "string") {
            at += piece.length;
        } else if (React.isValidElement(piece)) {
            // A SpellWordSpan element — its props carry the word directly.
            const word = (piece.props as {word?: string}).word ?? "";
            out.push({word, start: at});
            at += word.length;
        } else if (piece === null || piece === undefined || typeof piece === "boolean") {
            // Zero-width React nodes contribute nothing.
        } else {
            throw new Error("unexpected node type in markSpellWords output");
        }
    }
    return out;
}

describe("markSpellWords letter-run boundaries", () => {
    it("marks a word whose run starts after a digit (1px → px)", () => {
        const marks = MarkedPositions("  border: 1px solid #e5e7eb;", ["px", "eb"]);
        expect(marks).toEqual([
            {word: "px", start: 11},
            {word: "eb", start: 25},
        ]);
    });

    it("marks words separated by underscores (some_var → both runs)", () => {
        const marks = MarkedPositions("some_var", ["some", "var"]);
        expect(marks).toEqual([
            {word: "some", start: 0},
            {word: "var", start: 5},
        ]);
    });

    it("does NOT mark a word glued into a longer letter run (pxpx)", () => {
        const marks = MarkedPositions("pxpx end", ["px"]);
        expect(marks).toEqual([]);
    });

    it("marks adjacent hits sharing a one-character separator (px px)", () => {
        const marks = MarkedPositions("px px", ["px"]);
        expect(marks).toEqual([
            {word: "px", start: 0},
            {word: "px", start: 3},
        ]);
    });

    it("keeps the plain word-boundary behavior for prose", () => {
        const marks = MarkedPositions("The quikc brown fox", ["quikc"]);
        expect(marks).toEqual([{word: "quikc", start: 4}]);
    });

    it("marks at the very start and very end of the string", () => {
        const marks = MarkedPositions("quikc tail quikc", ["quikc"]);
        expect(marks).toEqual([
            {word: "quikc", start: 0},
            {word: "quikc", start: 11},
        ]);
    });

    it("treats an apostrophe as part of the run (l'homme stays whole)", () => {
        const marks = MarkedPositions("l'homme", ["l'homme"]);
        expect(marks).toEqual([{word: "l'homme", start: 0}]);
        // A bare "homme" is INSIDE the longer run — never marked.
        expect(MarkedPositions("l'homme", ["homme"])).toEqual([]);
    });

    it("never hangs on a word set of empty strings", () => {
        expect(MarkedPositions("anything", [""])).toEqual([]);
    });
});
