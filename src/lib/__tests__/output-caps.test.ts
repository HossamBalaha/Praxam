import {describe, expect, it} from "vitest";

import {DEFAULT_OUTPUT_RENDER_CAP, tailCappedOutput} from "@/lib/output-caps";

describe("tailCappedOutput", () => {
    it("returns short text unchanged", () => {
        expect(tailCappedOutput("hello", 100)).toBe("hello");
    });

    it("returns empty text unchanged", () => {
        expect(tailCappedOutput("", 100)).toBe("");
    });

    it("caps long text to the tail with a visible marker", () => {
        const text = "x".repeat(600_000);
        const out = tailCappedOutput(text, 500_000);
        expect(out.length).toBeLessThan(600_000);
        expect(out.startsWith("… 100,000 earlier characters hidden (output render cap) …")).toBe(true);
        expect(out.endsWith("\n" + "x".repeat(500_000))).toBe(true);
    });

    it("uses the shared default cap when none is passed", () => {
        const text = "y".repeat(DEFAULT_OUTPUT_RENDER_CAP + 1);
        const out = tailCappedOutput(text);
        expect(out.startsWith("… 1 earlier characters hidden")).toBe(true);
    });

    it("keeps the TAIL content, not the head", () => {
        const text = "HEAD" + "z".repeat(99) + "TAILMARK";
        const out = tailCappedOutput(text, 10);
        expect(out.endsWith("TAILMARK")).toBe(true);
        expect(out.includes("HEAD")).toBe(false);
    });

    it("treats non-string input as empty", () => {
        expect(tailCappedOutput(null as unknown as string, 10)).toBe(null as unknown as string);
    });
});
