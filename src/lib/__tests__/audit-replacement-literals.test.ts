/**
 * audit replacement-literal fixes — pins the $-carrying replacement
 * regressions and the empty-key crash found by the robustness audit:
 *   · replaceAllLiteral must treat the user's replacement text as a
 *     LITERAL ($& may not splice the matched text back in);
 *   · replaceWordEverywhere must treat the dictionary suggestion the
 *     same way;
 *   · jsonToTypes must survive a legal JSON document whose key is the
 *     empty string.
 */
import {describe, expect, it} from "vitest";
import {replaceAllLiteral} from "@/lib/editor-block-ops";
import {replaceWordEverywhere} from "@/lib/spell-marks";
import {jsonToTypes} from "@/lib/toolbox-more";

describe("replaceAllLiteral — literal replacement text", () => {
    it("lands a $& in the replacement verbatim instead of splicing the match", () => {
        // The old string-replacement form produced "costfoof" ($& → "foo").
        expect(replaceAllLiteral("a foo b foo", "foo", "cost$&5")).toBe("a cost$&5 b cost$&5");
    });

    it("lands $`, $' and $1 verbatim too", () => {
        expect(replaceAllLiteral("x OLD x", "OLD", "$`[$1]$'")).toBe("x $`[$1]$' x");
    });

    it("keeps the plain (no dollar) behavior unchanged", () => {
        expect(replaceAllLiteral("Foo foo FOO", "foo", "bar")).toBe("bar bar bar");
        expect(replaceAllLiteral("a.b axb", "a.b", "X")).toBe("X axb");
    });
});

describe("replaceWordEverywhere — literal suggestion text", () => {
    it("lands a $& in the suggestion verbatim", () => {
        expect(replaceWordEverywhere("price is helo", "helo", "cost$&tag")).toBe("price is cost$&tag");
    });

    it("preserves the capitalization behavior on plain suggestions", () => {
        expect(replaceWordEverywhere("Helo world", "Helo", "hello")).toBe("Hello world");
    });
});

describe("jsonToTypes — hostile-but-legal JSON shapes", () => {
    it("survives an empty-string key (used to throw on undefined.toUpperCase)", () => {
        const out = jsonToTypes({"": 1, count: 2}, "Root");
        expect(out).toContain("export interface Root");
        expect(out).toContain(`"": number;`);
        expect(out).toContain("count: number;");
    });
});
