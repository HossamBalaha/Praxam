/**
 * scheduler-advanced.test.ts — unit tests for the
 * Scheduled Runs advanced options (lib/scheduler.ts):
 *
 *  1. parseHHMM — "HH:MM" parsing with boundary rejection.
 *  2. withinWindow — daily windows, including overnight wrap.
 *  3. isExhausted — the maxRuns cap.
 *  4. compileReadyPattern / readyPatternSatisfied — the ready-pattern
 *     gate (no pattern = ready; a pattern needs a matching previous
 *     output; invalid regex never fires blind).
 */
import {describe, expect, it} from "vitest";
import {
    compileReadyPattern,
    isExhausted,
    parseHHMM,
    readyPatternSatisfied,
    withinWindow,
    type Schedule,
} from "@/lib/scheduler";

/** Build a minimal schedule with optional advanced fields. */
function makeSchedule(advanced: Partial<Schedule> = {}): Schedule {
    return {
        id: "sch-test",
        label: "Folder/File.py",
        folderSlug: "f",
        fileSlug: "x",
        everyMinutes: 10,
        enabled: true,
        lastRunAt: null,
        lastOutcome: null,
        createdAt: Date.now(),
        ...advanced,
    };
}

/** A Date at a given local HH:MM (test-stable). */
function atTime(h: number, m: number): number {
    return new Date(2026, 10, 28, h, m, 0, 0).getTime();
}

describe("parseHHMM", () => {
    it("parses valid times", () => {
        expect(parseHHMM("09:00")).toBe(9 * 60);
        expect(parseHHMM("23:59")).toBe(23 * 60 + 59);
        expect(parseHHMM("0:05")).toBe(5);
        expect(parseHHMM(" 17:30 ")).toBe(17 * 60 + 30);
    });
    it("rejects malformed values", () => {
        expect(parseHHMM(undefined)).toBeNull();
        expect(parseHHMM("")).toBeNull();
        expect(parseHHMM("24:00")).toBeNull();
        expect(parseHHMM("12:60")).toBeNull();
        expect(parseHHMM("9")).toBeNull();
        expect(parseHHMM("ab:cd")).toBeNull();
    });
});

describe("withinWindow", () => {
    it("no window fires any time", () => {
        expect(withinWindow(makeSchedule(), atTime(3, 0))).toBe(true);
    });
    it("a same-day window contains its start, excludes its end", () => {
        const s = makeSchedule({windowStart: "09:00", windowEnd: "17:00"});
        expect(withinWindow(s, atTime(9, 0))).toBe(true);
        expect(withinWindow(s, atTime(12, 30))).toBe(true);
        expect(withinWindow(s, atTime(16, 59))).toBe(true);
        expect(withinWindow(s, atTime(17, 0))).toBe(false);
        expect(withinWindow(s, atTime(8, 59))).toBe(false);
        expect(withinWindow(s, atTime(23, 0))).toBe(false);
    });
    it("an overnight window wraps midnight", () => {
        const s = makeSchedule({windowStart: "22:00", windowEnd: "06:00"});
        expect(withinWindow(s, atTime(23, 30))).toBe(true);
        expect(withinWindow(s, atTime(2, 0))).toBe(true);
        expect(withinWindow(s, atTime(5, 59))).toBe(true);
        expect(withinWindow(s, atTime(6, 0))).toBe(false);
        expect(withinWindow(s, atTime(12, 0))).toBe(false);
        expect(withinWindow(s, atTime(21, 59))).toBe(false);
    });
    it("a one-sided window still bounds", () => {
        const from = makeSchedule({windowStart: "09:00"});
        expect(withinWindow(from, atTime(9, 0))).toBe(true);
        expect(withinWindow(from, atTime(8, 0))).toBe(false);
        const to = makeSchedule({windowEnd: "09:00"});
        expect(withinWindow(to, atTime(8, 0))).toBe(true);
        expect(withinWindow(to, atTime(9, 0))).toBe(false);
    });
});

describe("isExhausted", () => {
    it("no cap = never exhausted", () => {
        expect(isExhausted(makeSchedule({runCount: 1000}))).toBe(false);
    });
    it("the cap counts inclusively", () => {
        expect(isExhausted(makeSchedule({maxRuns: 3, runCount: 2}))).toBe(false);
        expect(isExhausted(makeSchedule({maxRuns: 3, runCount: 3}))).toBe(true);
        expect(isExhausted(makeSchedule({maxRuns: 3, runCount: 4}))).toBe(true);
        expect(isExhausted(makeSchedule({maxRuns: 3}))).toBe(false);
    });
});

describe("ready pattern", () => {
    it("no pattern compiles to null and is always satisfied", () => {
        expect(compileReadyPattern(undefined)).toBeNull();
        expect(compileReadyPattern("   ")).toBeNull();
        expect(readyPatternSatisfied(makeSchedule(), null)).toBe(true);
    });
    it("a pattern requires a matching previous output", () => {
        const s = makeSchedule({readyPattern: "READY"});
        expect(readyPatternSatisfied(s, null)).toBe(false);
        expect(readyPatternSatisfied(s, "")).toBe(false);
        expect(readyPatternSatisfied(s, "loading...\nstill working")).toBe(false);
        expect(readyPatternSatisfied(s, "loading...\nREADY — pipeline armed")).toBe(true);
    });
    it("matches case-insensitively and as a regex", () => {
        const s = makeSchedule({readyPattern: "done.*\\d+"});
        expect(readyPatternSatisfied(s, "processed done: 42 rows")).toBe(true);
        expect(readyPatternSatisfied(s, "DONE")).toBe(false); // needs the digits
        const ci = makeSchedule({readyPattern: "ready"});
        expect(readyPatternSatisfied(ci, "system READY")).toBe(true);
    });
    it("an invalid regex never fires blind", () => {
        const s = makeSchedule({readyPattern: "([unclosed"});
        expect(compileReadyPattern("([unclosed")).toBeNull();
        expect(readyPatternSatisfied(s, "anything")).toBe(false);
    });
});
