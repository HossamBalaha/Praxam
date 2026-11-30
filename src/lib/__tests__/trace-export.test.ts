/**
 * trace-export.test.ts — unit tests for the export
 * builders shared by the Step-through tutor and the Time-travel
 * debugger (lib/trace-export.ts), including the round-3 standalone
 * HTML "good view" + PDF section builders.
 */
import {describe, expect, it} from "vitest";
import {
    buildDebuggerHtml,
    buildDebuggerMarkdown,
    buildDebuggerPdfSections,
    buildTraceCsv,
    buildTraceJson,
    buildTraceRows,
    buildTutorHtml,
    buildTutorMarkdown,
    buildTutorPdfSections,
    exportBaseName,
    stdoutUpToIndex,
    toWinAnsi,
    type TraceLike,
} from "@/lib/trace-export";

/** A minimal two-event trace fixture. */
const trace: TraceLike = {
    fileName: "Cap 1 Phase 1 Descriptive Statistics for Classification Models.py",
    totalEvents: 2,
    capped: false,
    stdout: [
        {afterEvent: 0, text: "hello\n"},
        {afterEvent: 1, text: "world\n"},
    ],
    events: [
        {line: 1, event: "call", locals: {"__name__": "__main__", "data": "[1, 2]"}, func: "<module>"},
        {line: 2, event: "line", locals: {"__name__": "__main__", "data": "[1, 2]"}},
    ],
};

const srcLines = ["df = load(data)", "print(df.head())"];

describe("buildTraceRows", () => {
    it("maps every event with source and optional narration", () => {
        const rows = buildTraceRows(trace, srcLines, (i) => `step ${i + 1}`);
        expect(rows.length).toBe(2);
        expect(rows[0]!.kind).toBe("call");
        expect(rows[0]!.source).toBe("df = load(data)");
        expect(rows[0]!.narration).toBe("step 1");
        expect(rows[1]!.line).toBe(2);
        expect(rows[1]!.narration).toBe("step 2");
    });
    it("skips narration when the callback is absent", () => {
        const rows = buildTraceRows(trace, srcLines);
        expect(rows[0]!.narration).toBe("");
    });
});

describe("stdoutUpToIndex", () => {
    it("accumulates stdout up to and including the event", () => {
        expect(stdoutUpToIndex(trace, 0)).toBe("hello\n");
        expect(stdoutUpToIndex(trace, 1)).toBe("hello\nworld\n");
    });
});

describe("buildTraceCsv", () => {
    it("emits a header plus one row per event with escaped fields", () => {
        const rows = buildTraceRows(trace, srcLines);
        const csv = buildTraceCsv(rows);
        const lines = csv.split("\n");
        expect(lines[0]).toBe('"step","kind","line","function","source","narration","locals"');
        expect(lines.length).toBe(3);
        // Quotes inside the locals JSON are doubled.
        expect(lines[2]!.includes('""data"":""[1, 2]""')).toBe(true);
    });
});

describe("buildTutorMarkdown", () => {
    it("contains the file name, the step table and the full stdout", () => {
        const md = buildTutorMarkdown(trace.fileName, trace, buildTraceRows(trace, srcLines, () => "narration text"));
        expect(md.includes("# Praxis Step-through tutor")).toBe(true);
        expect(md.includes("Classification Models.py")).toBe(true);
        expect(md.includes("| 1 | call | 1 |")).toBe(true);
        expect(md.includes("hello\\nworld") || md.includes("hello\nworld")).toBe(true);
    });
});

describe("buildDebuggerMarkdown", () => {
    it("contains the watchpoints, breakpoints and current position", () => {
        const md = buildDebuggerMarkdown(
            trace.fileName,
            trace,
            buildTraceRows(trace, srcLines),
            [{name: "data", changes: 3}],
            [1],
            1
        );
        expect(md.includes("# Praxis Time-travel debugger")).toBe(true);
        expect(md.includes("data (3 changes)")).toBe(true);
        expect(md.includes("Time breakpoints: 2")).toBe(true);
        expect(md.includes("Current position: event 2 of 2")).toBe(true);
    });
});

describe("buildTraceJson", () => {
    it("round-trips the trace with surface extras", () => {
        const rows = buildTraceRows(trace, srcLines);
        const json = buildTraceJson("debugger", trace.fileName, trace, rows, {
            watches: ["data"],
            markers: [1],
            currentIndex: 0,
        });
        const parsed = JSON.parse(json);
        expect(parsed.surface).toBe("debugger");
        expect(parsed.fileName).toBe(trace.fileName);
        expect(parsed.events.length).toBe(2);
        expect(parsed.watches).toEqual(["data"]);
        expect(parsed.timeBreakpoints).toEqual([1]);
        expect(parsed.currentIndex).toBe(0);
        expect(parsed.stdout).toEqual(trace.stdout);
    });
});

describe("exportBaseName", () => {
    it("strips the extension and sanitizes unsafe characters", () => {
        expect(exportBaseName("model.py")).toBe("model");
        expect(exportBaseName("Cap 1 Phase 1 Descriptive Statistics.py")).toBe("Cap-1-Phase-1-Descriptive-Statistics");
        expect(exportBaseName("weird:name?.py")).toBe("weird-name");
        expect(exportBaseName("")).toBe("run");
    });
});

/* ── round 3: the standalone HTML "good view" builders ─────────── */

describe("buildTutorHtml", () => {
    it("renders a self-contained document with the narrated step table and stdout", () => {
        const html = buildTutorHtml(trace.fileName, trace, buildTraceRows(trace, srcLines, () => "assigns data"));
        expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
        expect(html.includes("<title>Step-through tutor — ")).toBe(true);
        expect(html.includes("2 events</span>")).toBe(true);
        expect(html.includes("Step-by-step walkthrough")).toBe(true);
        expect(html.includes("assigns data")).toBe(true);
        expect(html.includes("hello\nworld")).toBe(true);
        // Self-contained: the stylesheet is inline, no external source.
        expect(html.includes("<style>")).toBe(true);
        expect(html.includes('src="http')).toBe(false);
    });
    it("shows the capped badge when the trace was truncated", () => {
        const html = buildTutorHtml("t.py", {...trace, capped: true, totalEvents: 500}, buildTraceRows(trace, srcLines));
        expect(html.includes("capped at 500 events")).toBe(true);
    });
});

describe("buildDebuggerHtml", () => {
    it("renders the event log, watchpoints and time breakpoints", () => {
        const html = buildDebuggerHtml(
            trace.fileName,
            trace,
            buildTraceRows(trace, srcLines),
            [{name: "data", changes: 3}],
            [1],
            1
        );
        expect(html.includes("<title>Time-travel debugger — ")).toBe(true);
        expect(html.includes("Event log")).toBe(true);
        expect(html.includes("Watchpoints: data (3)")).toBe(true);
        expect(html.includes("Time breakpoints: 2")).toBe(true);
        expect(html.includes("Scrubbed to event 2 of 2")).toBe(true);
    });
});

/* ── round 3: the PDF section builders + WinAnsi safety ────────── */

describe("toWinAnsi", () => {
    it("maps glyphs the standard fonts cannot encode to safe ASCII", () => {
        expect(toWinAnsi("a → b")).toBe("a -> b");
        expect(toWinAnsi("x ≠ 1 …")).toBe("x != 1 ...");
        expect(toWinAnsi("µ—–·")).toBe("u---");
        expect(toWinAnsi("ok ✓ ✗")).toBe("ok ok x");
    });
    it("drops non-Latin-1 characters but keeps newlines", () => {
        expect(toWinAnsi("héllo\n")).toBe("héllo\n");
        expect(toWinAnsi("日本")).toBe("");
    });
});

describe("buildTutorPdfSections", () => {
    it("builds a summary plus the step table section", () => {
        const sections = buildTutorPdfSections(trace.fileName, trace, buildTraceRows(trace, srcLines, () => "n"));
        expect(sections[0]!.title).toBe("Summary");
        expect(sections[0]!.paragraphs.join(" ")).toContain("Events: 2");
        expect(sections[1]!.table!.headers).toEqual(["Step", "Kind", "Line", "What happens"]);
    });
});

describe("buildDebuggerPdfSections", () => {
    it("builds a summary, the event log table and the watchpoint list", () => {
        const sections = buildDebuggerPdfSections(
            trace.fileName,
            trace,
            buildTraceRows(trace, srcLines),
            [{name: "data", changes: 3}],
            [1],
            1
        );
        expect(sections[0]!.paragraphs.join(" ")).toContain("Events: 2");
        expect(sections[1]!.table!.headers[0]).toBe("Event");
        const watchText = JSON.stringify(sections);
        expect(watchText).toContain("data");
    });
});
