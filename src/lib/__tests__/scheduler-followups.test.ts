/**
 * scheduler-followups.test.ts — unit tests for the round-2
 * Scheduled Runs additions (lib/scheduler.ts):
 *
 *  1. withinDays — the weekday gate (no days = every day; all seven =
 *     every day; a subset fires only on those weekdays).
 *  2. parseSchedules — the JSON import validator (valid entries pass,
 *     junk is rejected, weekday arrays are sanity-checked).
 *  3. formatNextAt — the absolute "HH:MM" clock rendering.
 *  4. computeTickPlan — weekday deferral (a due schedule outside its
 *     days waits WITHOUT bumping lastRunAt, so it fires the moment the
 *     day arrives) and the round-2 history field survives the tick.
 */
import {describe, expect, it} from "vitest";
import {
    computeTickPlan,
    formatNextAt,
    parseSchedules,
    withinDays,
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

/** A Date at a given local Y/M/D + HH:MM (test-stable). */
function at(dateParts: [number, number, number], h: number, m: number): number {
    return new Date(dateParts[0], dateParts[1], dateParts[2], h, m, 0, 0).getTime();
}

describe("withinDays", () => {
    it("fires any day when no weekdays are set", () => {
        const s = makeSchedule();
        expect(withinDays(s, at([2026, 10, 28], 12, 0))).toBe(true);
    });
    it("fires any day when all seven are set", () => {
        const s = makeSchedule({daysOfWeek: [0, 1, 2, 3, 4, 5, 6]});
        expect(withinDays(s, at([2026, 10, 28], 12, 0))).toBe(true);
    });
    it("fires only on the chosen weekdays", () => {
        // 2026-11-28 is a Saturday (getDay() === 6).
        const s = makeSchedule({daysOfWeek: [1, 3, 5]}); // Mon/Wed/Fri
        expect(withinDays(s, at([2026, 10, 28], 12, 0))).toBe(false);
        // 2026-11-30 is a Monday (getDay() === 1).
        expect(withinDays(s, at([2026, 10, 30], 12, 0))).toBe(true);
    });
});

describe("parseSchedules", () => {
    it("accepts a valid exported document", () => {
        const raw = JSON.stringify([
            makeSchedule({id: "a", everyMinutes: 5}),
            makeSchedule({id: "b", everyMinutes: 15, daysOfWeek: [1, 2]}),
        ]);
        const parsed = parseSchedules(raw);
        expect(parsed).not.toBeNull();
        expect(parsed!.length).toBe(2);
        expect(parsed![1]!.daysOfWeek).toEqual([1, 2]);
    });
    it("rejects non-array documents", () => {
        expect(parseSchedules('{"id": "x"}')).toBeNull();
        expect(parseSchedules("not json at all")).toBeNull();
    });
    it("drops invalid entries but keeps the valid ones", () => {
        const raw = JSON.stringify([
            makeSchedule({id: "ok", everyMinutes: 5}),
            {id: "no-slug", everyMinutes: 5},
            {id: "bad-interval", folderSlug: "f", fileSlug: "x", everyMinutes: 0},
        ]);
        const parsed = parseSchedules(raw);
        expect(parsed).not.toBeNull();
        expect(parsed!.length).toBe(1);
        expect(parsed![0]!.id).toBe("ok");
    });
    it("rejects entries with out-of-range weekdays", () => {
        const raw = JSON.stringify([
            makeSchedule({id: "bad-days", daysOfWeek: [1, 9]}),
        ]);
        expect(parseSchedules(raw)).toBeNull();
    });
});

describe("formatNextAt", () => {
    it("renders a zero-padded local clock time", () => {
        expect(formatNextAt(at([2026, 10, 28], 9, 5))).toBe("09:05");
        expect(formatNextAt(at([2026, 10, 28], 14, 32))).toBe("14:32");
        expect(formatNextAt(at([2026, 10, 28], 23, 59))).toBe("23:59");
    });
});

describe("computeTickPlan — weekday deferral (round 2)", () => {
    it("waits WITHOUT bumping lastRunAt when the day is outside the set", () => {
        // 2026-11-28 is a Saturday; the schedule fires Mon/Wed/Fri only.
        const s = makeSchedule({
            daysOfWeek: [1, 3, 5],
            createdAt: at([2026, 10, 28], 10, 0),
            everyMinutes: 30,
        });
        const now = at([2026, 10, 28], 12, 0); // due, but Saturday
        const list = [s];
        const plan = computeTickPlan(list, now, () => null);
        expect(plan.due.length).toBe(0);
        expect(plan.patternWaiting.length).toBe(0);
        // The SAME reference came back — nothing fired, nothing waited.
        expect(plan.next).toBe(list);
        // And on the following Monday it fires.
        const monday = at([2026, 10, 30], 12, 0);
        const planMonday = computeTickPlan([s], monday, () => null);
        expect(planMonday.due.length).toBe(1);
    });
    it("keeps the history field through a firing tick", () => {
        const s = makeSchedule({
            createdAt: at([2026, 10, 28], 10, 0),
            everyMinutes: 1,
            history: [{at: 1, ok: true, ms: 1200}],
        });
        const plan = computeTickPlan([s], at([2026, 10, 28], 10, 2), () => null);
        expect(plan.due.length).toBe(1);
        expect(plan.next[0]!.history).toEqual([{at: 1, ok: true, ms: 1200}]);
    });
});
