/**
 * capture-path-perf.test.ts — the REGRESSION GATE for the
 * mutation→ship path's PURE halves (#83): the fps moving average, the
 * CSS-stitch splice, the wheel clamp and the fzy scorer all run
 * INSIDE the host's frame/input hot paths; a complexity regression in
 * any of them shows up as capture-loop cost on every keystroke. The
 * ceilings below are generous (10-50x the measured cost on a 2020
 * laptop) — they exist to catch ORDER-OF-MAGNITUDE regressions (an
 * accidental O(n²), a sync compression on the hot path), not to
 * micro-benchmark.
 */
import {describe, expect, it} from "vitest";
import {computeFpsEma, stitchFrameCss} from "@/lib/remote-display";
import {clampWheelDelta} from "@/lib/remote-display";
import {fzyScore} from "@/lib/fzy-score";

describe("capture-path performance ceilings (regression gate, #83)", () => {
    it("computeFpsEma stays linear on a large window.", () => {
        const now = 100_000;
        const arrivals = Array.from({length: 20_000}, (_, i) => now - i * 10);
        const started = performance.now();
        computeFpsEma(arrivals, now);
        const elapsed = performance.now() - started;
        // 20k samples sort+filter in well under 5 ms; the ceiling is 25 ms.
        expect(elapsed).toBeLessThan(25);
    });

    it("stitchFrameCss splices a 4 MB stub frame in bounded time.", () => {
        const frame = "x".repeat(4 * 1024 * 1024);
        const css = "body{}";
        const started = performance.now();
        const out = stitchFrameCss(frame, css);
        const elapsed = performance.now() - started;
        expect(out.startsWith("xxxx")).toBe(true);
        // One replace over 4 MB in under 50 ms; the ceiling is 250 ms.
        expect(elapsed).toBeLessThan(250);
    });

    it("clampWheelDelta is effectively free.", () => {
        const started = performance.now();
        for (let i = 0; i < 1_000_000; i++) clampWheelDelta(i % 5_000);
        const elapsed = performance.now() - started;
        expect(elapsed).toBeLessThan(500);
    });

    it("fzyScore handles pathological long needles without exploding.", () => {
        const needle = "a".repeat(500);
        const haystack = "ab".repeat(5_000);
        const started = performance.now();
        fzyScore(needle, haystack);
        const elapsed = performance.now() - started;
        expect(elapsed).toBeLessThan(100);
    });
});
