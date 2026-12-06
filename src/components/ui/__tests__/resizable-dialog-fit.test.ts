/**
 * resizable-dialog-fit.test.ts — unit tests for fitDialogSize in
 * src/components/ui/resizable-dialog.tsx.
 *
 * fitDialogSize turns a caller's default sizes (expressed against the
 * 1600×900 reference design viewport) into screen-fitted first-open
 * sizes — the "auto fit the width and height according to the screen;
 * don't make them fixed" rule. Six cases prove the contract:
 *
 *   CASE 1 small laptop — a 1280px-designed dialog SHRINKS on a
 *   1366×768 screen yet stays below the 94vw cap;
 *   CASE 2 big screen — the same dialog GROWS proportionally on
 *   2560×1440 (same 80% ratio, never the fixed 1280px);
 *   CASE 3 minimums — the drag floors (minW/minH) always win, even on
 *   viewports narrower than the minimum (lower bound beats the cap);
 *   CASE 4 defaultH ≥ 9000 — "fit 88% of the viewport height";
 *   CASE 5 ratio clamp band — the design ratio never leaves the
 *   0.40–0.94 (width) / 0.40–0.88 (height) bands;
 *   CASE 6 invariant sweep — across many screens and defaults the
 *   fitted size never exceeds 94vw + 0.5px / 88dvh + 0.5px (the 0.5px
 *   is Math.round slop) and never drops below the drag minimums.
 */
import {describe, expect, it} from "vitest";
import {fitDialogSize} from "@/components/ui/resizable-dialog";

describe("fitDialogSize — CASE 1: small laptop (1366×768)", () => {
    it("shrinks a 1280px-designed dialog below 94vw", () => {
        // A dialog designed for the 1600×900 reference screen.
        const fitted = fitDialogSize(1366, 768, 1280, 520, 480, 360);
        // 1280 ÷ 1600 = 0.80 → 1366 × 0.80 = 1092.8 → 1093.
        expect(fitted.w).toBe(1093);
        // The fitted width is below the 94vw cap (1366 × 0.94 = 1284.04).
        expect(fitted.w).toBeLessThanOrEqual(1366 * 0.94);
        // And below the reference design width — the dialog shrank.
        expect(fitted.w).toBeLessThan(1280);
        // 520 ÷ 900 ≈ 0.578 → 768 × 0.578 = 443.73 → 444.
        expect(fitted.h).toBe(444);
        // The fitted height also shrank below the design height.
        expect(fitted.h).toBeLessThan(520);
    });
});

describe("fitDialogSize — CASE 2: big screen (2560×1440)", () => {
    it("grows the same dialog proportionally", () => {
        // The same 1280×520 design on a 2560×1440 monitor.
        const fitted = fitDialogSize(2560, 1440, 1280, 520, 480, 360);
        // 2560 × 0.80 = 2048 — the design ratio is preserved.
        expect(fitted.w).toBe(2048);
        // 1440 × 0.578 = 832.
        expect(fitted.h).toBe(832);
        // Both dimensions grew past the fixed design size.
        expect(fitted.w).toBeGreaterThan(1280);
        expect(fitted.h).toBeGreaterThan(520);
        // The same defaults on the two screens differ — nothing is fixed.
        const laptop = fitDialogSize(1366, 768, 1280, 520, 480, 360);
        expect(fitted.w).toBeGreaterThan(laptop.w);
        expect(fitted.h).toBeGreaterThan(laptop.h);
    });
});

describe("fitDialogSize — CASE 3: drag minimums always win", () => {
    it("lifts a too-small ratio result up to minW/minH", () => {
        // 720 ÷ 1600 = 0.45 → 800 × 0.45 = 360, floored at minW 480.
        // 300 ÷ 900 = 0.33 → clamped to 0.40 → 600 × 0.40 = 240, floored at minH 360.
        const fitted = fitDialogSize(800, 600, 720, 300, 480, 360);
        // Both minimums are respected.
        expect(fitted).toEqual({w: 480, h: 360});
    });

    it("keeps minW when the viewport is narrower than the minimum", () => {
        // A 400px-wide viewport: the 94vw cap (376) is BELOW minW (480)
        // — the lower bound wins so the drag floor is honored (the CSS
        // min(…px, 94vw) caps the rendered box instead).
        const fitted = fitDialogSize(400, 300, 1280, 520, 480, 360);
        // The width never drops below the declared minimum.
        expect(fitted.w).toBe(480);
    });
});

describe("fitDialogSize — CASE 4: defaultH ≥ 9000 means fit 88dvh", () => {
    it("resolves 9999 to 88% of the viewport height", () => {
        // The Transform Pipeline sentinel (9999) on a laptop.
        const fitted = fitDialogSize(1366, 768, 1280, 9999, 480, 360);
        // 768 × 0.88 = 675.84 → 676.
        expect(fitted.h).toBe(676);
        // The width still follows the design ratio.
        expect(fitted.w).toBe(1093);
        // The same sentinel on a tall monitor.
        const tall = fitDialogSize(2560, 1440, 1280, 9999, 480, 360);
        // 1440 × 0.88 = 1267.2 → 1267.
        expect(tall.h).toBe(1267);
    });

    it("treats exactly 9000 as the threshold", () => {
        // The boundary value itself resolves like 9999.
        const boundary = fitDialogSize(1000, 1000, 800, 9000, 480, 360);
        // 1000 × 0.88 = 880 — the threshold is inclusive.
        expect(boundary.h).toBe(880);
        // One below the threshold is scaled like a normal design height.
        const below = fitDialogSize(1000, 1000, 800, 8999, 480, 360);
        // 8999 ÷ 900 ≈ 10 → clamped to 0.88 → 1000 × 0.88 = 880 as well,
        // but through the RATIO branch (identical band ceiling here).
        expect(below.h).toBe(880);
    });
});

describe("fitDialogSize — CASE 5: ratio clamp bands (0.40–0.94 / 0.40–0.88)", () => {
    it("clamps oversized design ratios down to the band ceilings", () => {
        // 2400 ÷ 1600 = 1.5 → clamped to 0.94.
        const wide = fitDialogSize(1920, 1080, 2400, 2000, 480, 360);
        // 1920 × 0.94 = 1804.8 → 1805.
        expect(wide.w).toBe(1805);
        // 2000 ÷ 900 ≈ 2.22 → clamped to 0.88 → 1080 × 0.88 = 950.4 → 950.
        expect(wide.h).toBe(950);
    });

    it("clamps undersized design ratios up to the band floors", () => {
        // 100 ÷ 1600 = 0.0625 → clamped to 0.40; 100 ÷ 900 ≈ 0.11 → 0.40.
        const tiny = fitDialogSize(1600, 900, 100, 100, 480, 240);
        // 1600 × 0.40 = 640.
        expect(tiny.w).toBe(640);
        // 900 × 0.40 = 360.
        expect(tiny.h).toBe(360);
    });
});

describe("fitDialogSize — CASE 6: invariant sweep across screens", () => {
    it("never exceeds 94vw/88dvh (plus rounding) and never breaks the minimums", () => {
        // A spread of real-world viewports.
        const viewports = [
            [320, 240], [480, 360], [800, 600], [1024, 768],
            [1366, 768], [1440, 900], [1600, 900], [1920, 1080],
            [2560, 1440], [3440, 1440], [3840, 2160],
        ];
        // A spread of design sizes, including the ≥ 9000 sentinel.
        const defaults = [[360, 300], [600, 400], [720, 520], [940, 660], [1280, 820], [1280, 9999]];
        // Walk every viewport × default pair.
        for (const [viewportW, viewportH] of viewports) {
            for (const [defaultW, defaultH] of defaults) {
                // The fitted size for this pair.
                const fitted = fitDialogSize(viewportW, viewportH, defaultW, defaultH, 480, 360);
                // The width cap holds (0.5px is Math.round slop); on
                // viewports narrower than minW the minimum is the binding
                // bound, so the effective cap is max(min, 94vw).
                expect(fitted.w).toBeLessThanOrEqual(Math.max(480, viewportW * 0.94) + 0.5);
                // The drag width minimum holds whatever the screen.
                expect(fitted.w).toBeGreaterThanOrEqual(480);
                // The sentinel branch is exactly 88% of the viewport
                // height (the CSS maxHeight caps the rendered box).
                if (defaultH >= 9000) {
                    // No clamps on the "fit 88dvh" branch.
                    expect(fitted.h).toBe(Math.round(viewportH * 0.88));
                    continue;
                }
                // The ratio branch is capped and floored like the width.
                expect(fitted.h).toBeLessThanOrEqual(Math.max(360, viewportH * 0.88) + 0.5);
                expect(fitted.h).toBeGreaterThanOrEqual(360);
            }
        }
    });
});
