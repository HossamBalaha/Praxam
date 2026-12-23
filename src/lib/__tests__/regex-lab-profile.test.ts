/**
 * The Regex Lab PERFORMANCE PROFILING tests — the pure math of the
 * Lab's Performance tab: the median/p95 summary, the iteration clamps,
 * and the injectable clock (a scripted sequence of now() values pins
 * the deterministic call order the profiler relies on: one now() pair
 * per probe step and per timed pass, plus the plain time checks
 * between iterations).
 */
import {describe, expect, it} from "vitest";
import {
    ClampProfileIterations,
    MedianOf,
    Percentile95,
    ProfileRegex,
    REGEX_PROFILE_MAX_ITERATIONS,
    REGEX_PROFILE_MIN_ITERATIONS,
} from "@/lib/regex-lab";

/** A clock that replays a scripted sequence of now() values; calls past
 *  the script repeat the last value, and every call is counted. */
function ScriptedClock(values: number[]): {now: () => number; calls: () => number} {
    let k = 0;
    const last = values.length > 0 ? values[values.length - 1]! : 0;
    const now = (): number => {
        const idx = k;
        k += 1;
        return idx < values.length ? values[idx]! : last;
    };
    return {now, calls: () => k};
}

/** A clock pinned to a single constant time — every measured duration
 *  becomes 0, so the wall checks never trip and the loop runs every
 *  clamped iteration (each call is counted). */
function ConstantClock(): {now: () => number; calls: () => number} {
    let k = 0;
    const now = (): number => {
        k += 1;
        return 100;
    };
    return {now, calls: () => k};
}

describe("the median/p95 math", () => {
    it("takes the middle value for odd counts and the mean of the two middles for even counts", () => {
        expect(MedianOf([3, 1, 2])).toBe(2);
        expect(MedianOf([4, 1, 3, 2])).toBe(2.5);
        expect(MedianOf([7])).toBe(7);
        expect(MedianOf([])).toBe(0);
    });

    it("uses the nearest-rank percentile (the ceil(0.95·n)-th smallest)", () => {
        expect(Percentile95(Array.from({length: 100}, (_, i) => i + 1))).toBe(95);
        expect(Percentile95(Array.from({length: 10}, (_, i) => i + 1))).toBe(10);
        expect(Percentile95([42])).toBe(42);
        expect(Percentile95([])).toBe(0);
    });
});

describe("the iteration clamps", () => {
    it("clamps into 10..5000 and falls back to 500 for unusable input", () => {
        expect(ClampProfileIterations(3)).toBe(REGEX_PROFILE_MIN_ITERATIONS);
        expect(ClampProfileIterations(10)).toBe(10);
        expect(ClampProfileIterations(500)).toBe(500);
        expect(ClampProfileIterations(5000)).toBe(REGEX_PROFILE_MAX_ITERATIONS);
        expect(ClampProfileIterations(20000)).toBe(REGEX_PROFILE_MAX_ITERATIONS);
        expect(ClampProfileIterations(0)).toBe(500);
        expect(ClampProfileIterations(-7)).toBe(500);
        expect(ClampProfileIterations(Number.NaN)).toBe(500);
        expect(ClampProfileIterations(Number.POSITIVE_INFINITY)).toBe(500);
        expect(ClampProfileIterations(250.9)).toBe(250);
    });

    it("runs exactly the clamped count of timed passes (constant clock, no wall trip)", () => {
        // A non-global profile spends 2 clock calls on the probe plus 1 on the
        // measure start, then exactly 2 per timed pass — so calls = 3 + 2·count.
        const three = ConstantClock();
        ProfileRegex("a", "", "abc", 3, three.now);
        expect(three.calls()).toBe(3 + 2 * 10);
        const none = ConstantClock();
        ProfileRegex("a", "", "abc", 0, none.now);
        expect(none.calls()).toBe(3 + 2 * 500);
        const huge = ConstantClock();
        ProfileRegex("a", "", "abc", 20000, huge.now);
        expect(huge.calls()).toBe(3 + 2 * 5000);
    });
});

describe("ProfileRegex with an injectable clock", () => {
    it("summarizes median, p95 and ops-per-second from the timed passes", () => {
        // Pass i lasts i ms (t0 = 10i, t1 = 11i); 10 passes complete inside the budget.
        const script = [0, 0, 0];
        for (let i = 1; i <= 10; i += 1) script.push(10 * i, 11 * i);
        const clock = ScriptedClock(script);
        const result = ProfileRegex("a", "", "abc", 10, clock.now);
        expect(result.medianMs).toBe(5.5);
        expect(result.p95Ms).toBe(10);
        expect(result.opsPerSecond).toBeCloseTo(1000 / 5.5, 6);
        expect(result.matchCount).toBe(1);
        expect(result.catastrophic).toBe(false);
        expect(result.timedOut).toBe(false);
        expect(clock.calls()).toBe(23);
    });

    it("stops at the 1500 ms budget between iterations and reports partial statistics", () => {
        // Pass i lasts i ms (t0 = 136i, t1 = 137i); the wall check trips after pass 11 (137·11 = 1507).
        const script = [0, 0, 0];
        for (let i = 1; i <= 11; i += 1) script.push(136 * i, 137 * i);
        const clock = ScriptedClock(script);
        const result = ProfileRegex("a", "", "abc", 0, clock.now);
        expect(result.medianMs).toBe(6);
        expect(result.p95Ms).toBe(11);
        expect(result.opsPerSecond).toBeCloseTo(1000 / 6, 6);
        expect(result.matchCount).toBe(1);
        expect(result.catastrophic).toBe(false);
        expect(result.timedOut).toBe(true);
    });

    it("flags a single non-global execution that blows the probe cap", () => {
        // The one probe exec takes 2000 ms — the race against the 1500 ms cap is lost.
        const clock = ScriptedClock([0, 2000]);
        const result = ProfileRegex("a", "", "abc", 500, clock.now);
        expect(result.catastrophic).toBe(true);
        expect(result.timedOut).toBe(true);
        expect(result.medianMs).toBe(2000);
        expect(result.p95Ms).toBe(2000);
        expect(result.opsPerSecond).toBe(0.5);
        expect(result.matchCount).toBe(1);
    });

    it("flags a slow global exec step mid-probe and keeps the matches counted so far", () => {
        // The first global exec step (the "aa" match) takes 2000 ms — the plain time check between iterations fires.
        const clock = ScriptedClock([0, 2000]);
        const result = ProfileRegex("a+", "g", "aa", 500, clock.now);
        expect(result.catastrophic).toBe(true);
        expect(result.timedOut).toBe(true);
        expect(result.matchCount).toBe(1);
        expect(result.medianMs).toBe(2000);
    });

    it("counts every global match through the per-step probe", () => {
        const clock = ConstantClock();
        const result = ProfileRegex("a", "g", "banana", 10, clock.now);
        expect(result.matchCount).toBe(3);
        expect(result.catastrophic).toBe(false);
        expect(result.timedOut).toBe(false);
        // The probe runs 4 steps (3 matches + the null step), the loop 10 passes: 8 + 1 + 20 clock calls.
        expect(clock.calls()).toBe(29);
    });

    it("advances zero-length matches so the probe never spins", () => {
        const clock = ConstantClock();
        const result = ProfileRegex("(?=a)", "g", "aaa", 10, clock.now);
        expect(result.matchCount).toBe(3);
        expect(result.catastrophic).toBe(false);
    });

    it("reports a miss honestly (matchCount 0) without touching the flags", () => {
        const clock = ConstantClock();
        const result = ProfileRegex("z", "", "abc", 10, clock.now);
        expect(result.matchCount).toBe(0);
        expect(result.catastrophic).toBe(false);
        expect(result.timedOut).toBe(false);
    });

    it("profiles a pattern that does not compile as zeroes without reading the clock", () => {
        const clock = ConstantClock();
        const result = ProfileRegex("[", "g", "abc", 100, clock.now);
        expect(result).toEqual({medianMs: 0, p95Ms: 0, opsPerSecond: 0, matchCount: 0, catastrophic: false, timedOut: false});
        expect(clock.calls()).toBe(0);
    });

    it("works against the real clock with sane, finite numbers", () => {
        const result = ProfileRegex("[a-z]+", "g", "hello world", 10);
        expect(result.matchCount).toBe(2);
        expect(result.catastrophic).toBe(false);
        expect(result.timedOut).toBe(false);
        expect(Number.isFinite(result.medianMs)).toBe(true);
        expect(Number.isFinite(result.opsPerSecond)).toBe(true);
    });
});
