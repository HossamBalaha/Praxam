/**
 * Unit tests for the breakpoint-list helpers
 * (src/lib/breakpoint-list.ts) — extracted from code-viewer.tsx.
 */
import {describe, expect, it} from "vitest";
import {
    breakpointListKey,
    EDIT_GUTTER_BREAKPOINT_PX,
    sanitizeBreakpointList,
    VIEW_GUTTER_BREAKPOINT_PX,
    logTemplateExpressions,
    normalizeDebugBreakpointInput,
    parseLogTemplate,
    pdbBreakpointCommand,
    renderLogTemplate,
    sanitizeBreakpointCondition,
    parsePdbBreakpointError,
    buildBreakpointsExport,
    formatBreakpointsText,
    parseBreakpointImportText,
    mergeBreakpointImports,
} from "@/lib/breakpoint-list";

/* ── Conditional breakpoints + logpoints (DAP parity) ───────────── */
describe("sanitizeBreakpointCondition", () => {
    it("strips newlines (a second line would inject a pdb command) and trims", () => {
        expect(sanitizeBreakpointCondition("x > 3\nquit()")).toBe("x > 3 quit()");
        expect(sanitizeBreakpointCondition("  x > 3  ")).toBe("x > 3");
    });
    it("caps runaway pastes at BREAKPOINT_EXTRA_MAX", () => {
        expect(sanitizeBreakpointCondition("a".repeat(500)).length).toBe(200);
    });
    it("returns empty for non-strings", () => {
        expect(sanitizeBreakpointCondition(42 as unknown as string)).toBe("");
        expect(sanitizeBreakpointCondition(undefined as unknown as string)).toBe("");
    });
});

describe("pdbBreakpointCommand", () => {
    it("plain spec: b <abs>:<line>", () => {
        expect(pdbBreakpointCommand("/tmp/s.py", {line: 5})).toBe("b /tmp/s.py:5");
    });
    it("condition rides after the first comma", () => {
        expect(pdbBreakpointCommand("/tmp/s.py", {line: 7, condition: "x > 3"})).toBe("b /tmp/s.py:7, x > 3");
    });
    it("a newline-bearing condition is single-lined first", () => {
        expect(pdbBreakpointCommand("/tmp/s.py", {line: 7, condition: "x > 3\nq"})).toBe("b /tmp/s.py:7, x > 3 q");
    });
});

describe("normalizeDebugBreakpointInput", () => {
    it("accepts the legacy plain-number form", () => {
        expect(normalizeDebugBreakpointInput([9, 3])).toEqual([{line: 3}, {line: 9}]);
    });
    it("merges numbers + objects; the object's extras win for its line", () => {
        expect(normalizeDebugBreakpointInput([5, {line: 5, condition: "ok"}, {line: 2, logMessage: "hit {n}"}])).toEqual([
            {line: 2, logMessage: "hit {n}"},
            {line: 5, condition: "ok"},
        ]);
    });
    it("drops junk lines and non-arrays", () => {
        expect(normalizeDebugBreakpointInput([0, -1, 2.5, "9" as unknown as number, {line: "x" as unknown as number}])).toEqual([]);
        expect(normalizeDebugBreakpointInput(undefined)).toEqual([]);
        expect(normalizeDebugBreakpointInput("nope" as unknown as number[])).toEqual([]);
    });
});

describe("parseLogTemplate / renderLogTemplate", () => {
    it("splits literals and {expr} spans; {{ }} escape to braces", () => {
        expect(parseLogTemplate("hit {x} times {{y}}")).toEqual([
            {kind: "literal", text: "hit "},
            {kind: "expr", expr: "x"},
            {kind: "literal", text: " times {y}"},
        ]);
    });
    it("an unterminated brace stays literal", () => {
        expect(parseLogTemplate("a { b")).toEqual([{kind: "literal", text: "a { b"}]);
    });
    it("renders with a values map; missing expressions flag the failure", () => {
        const segs = parseLogTemplate("x={x}, n={n}");
        const values = new Map([["x", "42"]]);
        expect(renderLogTemplate(segs, values)).toBe("x=42, n=<n failed>");
    });
    it("collects the distinct expressions", () => {
        expect(logTemplateExpressions(parseLogTemplate("{a} {b} {a}"))).toEqual(["a", "b"]);
    });
});


describe("sanitizeBreakpointList", () => {
    it("keeps unique positive integers, ascending", () => {
        expect(sanitizeBreakpointList([5, 1, 3, 1, 5])).toEqual([1, 3, 5]);
    });

    it("drops zero, negatives, non-integers and non-numbers", () => {
        expect(sanitizeBreakpointList([0, -2, 2.5, NaN, 3, 7])).toEqual([3, 7]);
    });

    it("returns [] for missing or non-array input", () => {
        expect(sanitizeBreakpointList(undefined)).toEqual([]);
        expect(sanitizeBreakpointList(null)).toEqual([]);
        expect(sanitizeBreakpointList("1,2" as unknown as number[])).toEqual([]);
    });
});

describe("breakpointListKey", () => {
    it("is a content key: same lines, same key — regardless of order or dupes", () => {
        expect(breakpointListKey([3, 1, 3])).toBe(breakpointListKey([1, 3]));
        expect(breakpointListKey([1, 3])).toBe("1,3");
    });

    it("distinguishes different line sets", () => {
        expect(breakpointListKey([1])).not.toBe(breakpointListKey([2]));
        expect(breakpointListKey([])).toBe("");
    });
});

describe("gutter strip widths", () => {
    it("keeps the reserved-zone constants the gutters are sized against", () => {
        expect(EDIT_GUTTER_BREAKPOINT_PX).toBe(12);
        expect(VIEW_GUTTER_BREAKPOINT_PX).toBe(10);
    });
});

/* ── Breakpoint-set error attribution (#13) ─────────────────────── */
describe("parsePdbBreakpointError", () => {
    it("a successful `b` response has no error", () => {
        expect(parsePdbBreakpointError("Breakpoint 1 at /abs/path/script.py:5")).toBeNull();
        expect(parsePdbBreakpointError("Breakpoint 2 at /abs/path/script.py:7\n")).toBeNull();
    });

    it("extracts the message from a leading-*** error echo", () => {
        expect(
            parsePdbBreakpointError("*** Cannot set breakpoint at /p/s.py:900 (Line 900 is not a valid line of code)")
        ).toBe("Cannot set breakpoint at /p/s.py:900 (Line 900 is not a valid line of code)");
    });

    it("strips the *** prefix and surrounding whitespace from condition errors", () => {
        expect(parsePdbBreakpointError("  *** Bad condition: x > \n")).toBe("Bad condition: x >");
        expect(parsePdbBreakpointError("***   NameError: name 'x' is not defined")).toBe(
            "NameError: name 'x' is not defined"
        );
    });

    it("catches the error line when success text precedes it (multi-line responses)", () => {
        const resp = "Breakpoint 1 at /p/a.py:3\n*** Cannot set breakpoint at /p/a.py:999";
        expect(parsePdbBreakpointError(resp)).toBe("Cannot set breakpoint at /p/a.py:999");
    });

    it("matches Breakpoint-not-set variants without the *** prefix", () => {
        expect(parsePdbBreakpointError("Breakpoint not set: no code at line 4")).toBe(
            "Breakpoint not set: no code at line 4"
        );
    });

    it("empty / garbage responses are not errors", () => {
        expect(parsePdbBreakpointError("")).toBeNull();
        expect(parsePdbBreakpointError("\n\n")).toBeNull();
        // A bare *** line with nothing after it is not a usable message.
        expect(parsePdbBreakpointError("***\n")).toBeNull();
    });
});

/* ── Copy / export / import of breakpoint lists (#18) ───────────── */
describe("buildBreakpointsExport / formatBreakpointsText", () => {
    const specs = [
        {line: 12, logMessage: "hit {x} times"},
        {line: 7, condition: "x > 3"},
        {line: 3},
    ];

    it("the export document is sorted ascending with the file name", () => {
        expect(buildBreakpointsExport("script.py", specs)).toEqual({
            file: "script.py",
            breakpoints: [{line: 3}, {line: 7, condition: "x > 3"}, {line: 12, logMessage: "hit {x} times"}],
        });
    });

    it("the human-readable block lists one line per breakpoint with its extras", () => {
        expect(formatBreakpointsText("script.py", specs)).toBe(
            [
                "# Praxam breakpoints — script.py",
                "L3",
                "L7  condition: x > 3",
                "L12  log: hit {x} times",
            ].join("\n")
        );
    });

    it("an empty list formats as an explicit (none)", () => {
        expect(formatBreakpointsText("s.py", [])).toBe("# Praxam breakpoints — s.py\n(none)");
    });
});

describe("parseBreakpointImportText / mergeBreakpointImports", () => {
    it("parses the export document shape AND a bare array", () => {
        const doc = JSON.stringify({
            file: "script.py",
            breakpoints: [{line: 7, condition: "x > 3"}, {line: 12, logMessage: "hi"}],
        });
        expect(parseBreakpointImportText(doc)).toEqual([
            {line: 7, condition: "x > 3"},
            {line: 12, logMessage: "hi"},
        ]);
        expect(parseBreakpointImportText('[{"line":2}]')).toEqual([{line: 2}]);
    });

    it("invalid JSON and non-spec shapes return null", () => {
        expect(parseBreakpointImportText("not json")).toBeNull();
        expect(parseBreakpointImportText('{"nope": true}')).toBeNull();
        expect(parseBreakpointImportText('"a string"')).toBeNull();
        expect(parseBreakpointImportText("42")).toBeNull();
    });

    it("junk entries are dropped; conditions/logMessages are sanitized", () => {
        const entries = parseBreakpointImportText(
            JSON.stringify({
                breakpoints: [
                    {line: 0},
                    {line: -3},
                    {line: 2.5},
                    {line: "x"},
                    "junk",
                    {line: 5, condition: "a\nb"},
                    {line: 6, logMessage: "x".repeat(300)},
                    {line: 7, file: "other.py"},
                ],
            })
        );
        expect(entries).toEqual([
            {line: 5, condition: "a b"},
            {line: 6, logMessage: "x".repeat(200)},
            {line: 7, file: "other.py"},
        ]);
    });

    it("merging keeps current specs, replaces same-line ones, skips other files", () => {
        const current = [{line: 7, condition: "old"}, {line: 8}];
        const entries = [
            {line: 7, logMessage: "new"},           // replaces line 7's spec
            {line: 20},                             // appended
            {line: 30, file: "other.py"},           // skipped (other file)
            {line: 40, file: "script.py"},          // merged (explicit match)
        ];
        const {specs, merged} = mergeBreakpointImports("script.py", current, entries);
        expect(merged).toBe(3);
        expect(specs).toEqual([{line: 7, logMessage: "new"}, {line: 8}, {line: 20}, {line: 40}]);
    });
});
