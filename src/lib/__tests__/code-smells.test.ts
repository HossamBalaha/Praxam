/**
 * code-smells.test.ts — unit tests for src/lib/code-smells.ts (the pure
 * heuristic detector behind the Code Smell Detector dialog).
 *
 * Covered:
 *   - a clean file returns []
 *   - each smell kind fires on a minimal trigger and NOT one level
 *     below its threshold (long-function 81 vs 80, nesting 5 vs 4,
 *     params 7 vs 6, god-file 1001 vs 1000, magic >= 1000 / x3 vs x2)
 *   - top-level only: an INDENTED def with a long body is not reported
 *   - comment/string masking: numbers inside # …, // …, "…" and '''…'''
 *     are never counted
 *   - self/cls/*args/**kwargs are not positional parameters
 *   - the JS-like heuristics (brace-matched bodies, brace nesting)
 *   - the severity rank + comparator ordering
 */
import {describe, expect, it} from "vitest";
import {
    codeSmellSeverityRank,
    CompareCodeSmells,
    DetectCodeSmells,
    type CodeSmell,
} from "@/lib/code-smells";

/** Build a source whose body is N repetitions of one indented line. */
function pythonBody(defLine: string, bodyLine: string, count = 1, tail = ""): string {
    return [defLine, ...Array(count).fill(bodyLine), tail].filter(Boolean).join("\n");
}

describe("DetectCodeSmells — clean file", () => {
    it("returns [] for a small idiomatic file", () => {
        const src = [
            "\"\"\"A tiny module.\"\"\"",
            "",
            "def add(a, b):",
            "    return a + b",
            "",
            "x = add(1, 2)",
            "print(x)",
        ].join("\n");
        expect(DetectCodeSmells(src)).toEqual([]);
    });

    it("returns [] for an empty source", () => {
        expect(DetectCodeSmells("")).toEqual([]);
    });
});

describe("DetectCodeSmells — god-file", () => {
    it("fires past 1000 lines", () => {
        const src = Array(1001).fill("x = 1").join("\n");
        const smells = DetectCodeSmells(src);
        const god = smells.filter((s) => s.kind === "god-file");
        expect(god).toHaveLength(1);
        expect(god[0].line).toBe(1);
        expect(god[0].evidence).toContain("lines");
    });

    it("does not fire at exactly 1000 lines", () => {
        const src = Array(1000).fill("x = 1").join("\n");
        expect(DetectCodeSmells(src).filter((s) => s.kind === "god-file")).toEqual([]);
    });
});

describe("DetectCodeSmells — long-function (python)", () => {
    it("fires when a top-level def body spans 81 lines", () => {
        const src = pythonBody("def long_one():", "    x = 1", 81, "done = True");
        const smells = DetectCodeSmells(src);
        const long = smells.filter((s) => s.kind === "long-function");
        expect(long).toHaveLength(1);
        expect(long[0].line).toBe(1);
        expect(long[0].evidence).toContain("81");
        expect(long[0].detail).toContain("long_one");
    });

    it("does not fire at exactly 80 body lines", () => {
        const src = pythonBody("def ok_one():", "    x = 1", 80, "done = True");
        expect(DetectCodeSmells(src).filter((s) => s.kind === "long-function")).toEqual([]);
    });

    it("ignores long bodies of NESTED defs (top-level only)", () => {
        // outer body = exactly 80 lines; the inner def is indented so the
        // body rule never applies to it.
        const inner = ["    def inner():", ...Array(75).fill("        v = 2"), "    return inner"];
        const src = ["def outer():", "    y = 2", ...inner, "z = 4"].join("\n");
        const smells = DetectCodeSmells(src);
        expect(smells.filter((s) => s.kind === "long-function")).toEqual([]);
    });
});

describe("DetectCodeSmells — deep-nesting (python)", () => {
    it("fires at 5+ indent levels", () => {
        const src = [
            "def f():",
            "    if a:",
            "        if b:",
            "            if c:",
            "                if d:",
            "                    if e:",
            "                        deep = 1",
        ].join("\n");
        const smells = DetectCodeSmells(src);
        const deep = smells.filter((s) => s.kind === "deep-nesting");
        expect(deep).toHaveLength(1);
        expect(deep[0].line).toBe(6);
        expect(deep[0].evidence).toContain("depth");
    });

    it("does not fire at exactly 4 levels", () => {
        const src = [
            "def g():",
            "    if a:",
            "        if b:",
            "            if c:",
            "                ok = 1",
        ].join("\n");
        expect(DetectCodeSmells(src).filter((s) => s.kind === "deep-nesting")).toEqual([]);
    });
});

describe("DetectCodeSmells — long-param-list (python)", () => {
    it("fires with 7 positional params", () => {
        const src = pythonBody("def many(a, b, c, d, e, f, g):", "    return a");
        const smells = DetectCodeSmells(src);
        const params = smells.filter((s) => s.kind === "long-param-list");
        expect(params).toHaveLength(1);
        expect(params[0].line).toBe(1);
        expect(params[0].evidence).toContain("7");
    });

    it("does not fire with 6 positional params", () => {
        const src = pythonBody("def six(a, b, c, d, e, f):", "    return a");
        expect(DetectCodeSmells(src).filter((s) => s.kind === "long-param-list")).toEqual([]);
    });

    it("excludes self, cls and *args / **kwargs", () => {
        const self7 = pythonBody("def m1(self, a, b, c, d, e, f, g):", "    return a");
        expect(DetectCodeSmells(self7).filter((s) => s.kind === "long-param-list")).toHaveLength(1);
        const self6 = pythonBody("def m2(self, a, b, c, d, e, f):", "    return a");
        expect(DetectCodeSmells(self6).filter((s) => s.kind === "long-param-list")).toEqual([]);
        const variadics = pythonBody("def m3(a, b, c, d, e, f, *args, **kwargs):", "    return a");
        expect(DetectCodeSmells(variadics).filter((s) => s.kind === "long-param-list")).toEqual([]);
    });

    it("reads multi-line signatures", () => {
        const src = [
            "def wide(",
            "        a, b, c,",
            "        d, e, f, g):",
            "    return a",
        ].join("\n");
        const smells = DetectCodeSmells(src);
        expect(smells.filter((s) => s.kind === "long-param-list")).toHaveLength(1);
        expect(smells[0].line).toBe(1);
    });
});

describe("DetectCodeSmells — magic-number", () => {
    it("fires on a literal at or above 1000", () => {
        const src = "x = 1000\ny = 999\n";
        const smells = DetectCodeSmells(src);
        const magic = smells.filter((s) => s.kind === "magic-number");
        expect(magic).toHaveLength(1);
        expect(magic[0].line).toBe(1);
        expect(magic[0].evidence).toBe("1000");
    });

    it("fires when an identical literal repeats 3+ times", () => {
        const src = "a = 7\nb = 7\nc = 7\n";
        const magic = DetectCodeSmells(src).filter((s) => s.kind === "magic-number");
        expect(magic).toHaveLength(1);
        expect(magic[0].evidence).toContain("7");
        expect(magic[0].evidence).toContain("3");
    });

    it("does not fire on a literal repeated twice, or on 0/1/2/10/100", () => {
        const src = "a = 7\nb = 7\nz = 0\no = 1\nt = 2\nten = 10\nhun = 100\n";
        expect(DetectCodeSmells(src).filter((s) => s.kind === "magic-number")).toEqual([]);
    });

    it("never reads numbers inside comments or strings", () => {
        const src = [
            "# 100000 is big but it is a comment",
            "s = \"also 12345 inside a string\"",
            "t = '''",
            "99876 in a triple-quoted block",
            "'''",
            "u = 3",
        ].join("\n");
        expect(DetectCodeSmells(src).filter((s) => s.kind === "magic-number")).toEqual([]);
    });
});

describe("DetectCodeSmells — JS-like sources", () => {
    it("detects a long param list and a big magic number", () => {
        const src = [
            "function big(a, b, c, d, e, f, g) {",
            "  let x = 1000;",
            "  return x;",
            "}",
        ].join("\n");
        const smells = DetectCodeSmells(src, {language: "javascript"});
        expect(smells.filter((s) => s.kind === "long-param-list")).toHaveLength(1);
        expect(smells.filter((s) => s.kind === "magic-number")).toHaveLength(1);
    });

    it("measures function bodies by brace matching", () => {
        const body = Array(82).fill("  let n = 1;").join("\n");
        const src = `function longOne() {\n${body}\n}\n`;
        const smells = DetectCodeSmells(src, {language: "typescript"});
        const long = smells.filter((s) => s.kind === "long-function");
        expect(long).toHaveLength(1);
        expect(long[0].line).toBe(1);
        expect(long[0].detail).toContain("longOne");
    });

    it("detects nesting past 4 braces and masks // comments", () => {
        const src = [
            "function f() {",
            "  if (a) {",
            "    if (b) {",
            "      if (c) {",
            "        if (d) {",
            "          deep();",
            "        }",
            "      }",
            "    }",
            "  }",
            "}",
            "// 123456 in a comment is invisible",
        ].join("\n");
        const smells = DetectCodeSmells(src, {language: "javascript"});
        const deep = smells.filter((s) => s.kind === "deep-nesting");
        expect(deep).toHaveLength(1);
        // The run starts at "if (d) {" — the line whose opening brace
        // is the FIFTH nested level.
        expect(deep[0].line).toBe(5);
        expect(smells.filter((s) => s.kind === "magic-number")).toEqual([]);
    });

    it("defaults to the python heuristics without opts", () => {
        // Under python rules "function" is not a def; nothing fires.
        const src = "function f() {\n  return 1;\n}\n";
        expect(DetectCodeSmells(src)).toEqual([]);
    });
});

describe("severity ordering", () => {
    it("ranks god-file > long-function > deep-nesting > long-param-list > magic-number", () => {
        expect(codeSmellSeverityRank("god-file")).toBeLessThan(codeSmellSeverityRank("long-function"));
        expect(codeSmellSeverityRank("long-function")).toBeLessThan(codeSmellSeverityRank("deep-nesting"));
        expect(codeSmellSeverityRank("deep-nesting")).toBeLessThan(codeSmellSeverityRank("long-param-list"));
        expect(codeSmellSeverityRank("long-param-list")).toBeLessThan(codeSmellSeverityRank("magic-number"));
    });

    it("sorts smells by severity then line", () => {
        const a: CodeSmell = {kind: "magic-number", line: 1, evidence: "1", detail: "d"};
        const b: CodeSmell = {kind: "god-file", line: 999, evidence: "e", detail: "d"};
        const c: CodeSmell = {kind: "magic-number", line: 2, evidence: "e", detail: "d"};
        expect(CompareCodeSmells(b, a)).toBeLessThan(0);
        expect(CompareCodeSmells(a, b)).toBeGreaterThan(0);
        expect(CompareCodeSmells(a, c)).toBeLessThan(0);
        expect(CompareCodeSmells(a, a)).toBe(0);
    });
});
