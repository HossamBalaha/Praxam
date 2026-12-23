/**
 * follow-mode.test.ts — unit tests for the pure pan math behind the
 * guest popup's "Follow host" viewport toggle (src/lib/follow-mode.ts):
 *
 *   • ComputeFollowTarget — the cursor's surface position decides
 *     whether the pan holds still (comfortably visible) or centers;
 *   • ClampFollowPan — the pan window keeps the frame in view;
 *   • ComputeFollowPan — the eased catch-up over FOLLOW_EASE_MS.
 */
import {describe, expect, it} from "vitest";
import {
    ClampFollowPan,
    ComputeFollowPan,
    ComputeFollowTarget,
    FOLLOW_EASE_MS,
    FOLLOW_EDGE_MARGIN_PX,
    FOLLOW_KEEP_VISIBLE_PX,
    type FollowInputs,
} from "@/lib/follow-mode";

/** One follow tick's inputs with sensible defaults — each test overrides
 *  exactly the field it cares about. */
function tick(overrides: Partial<FollowInputs> = {}): FollowInputs {
    return {
        cursorX: 500,
        cursorY: 400,
        frameW: 2000,
        frameH: 1600,
        surfaceW: 800,
        surfaceH: 600,
        viewport: {scale: 1, panX: 0, panY: 0},
        dtMs: FOLLOW_EASE_MS,
        ...overrides,
    };
}

describe("ComputeFollowTarget (where the pan should head)", () => {
    it("holds the pan still while the cursor is comfortably visible.", () => {
        // The frame spans [0, 2000] and the surface shows [0, 800] —
        // the cursor at 500 sits dead center, far from every edge.
        const target = ComputeFollowTarget(tick());
        expect(target).toEqual({panX: 0, panY: 0});
    });

    it("centers the cursor once it approaches the viewport edge.", () => {
        // The cursor at 1900 (frame coords) lands at surface x = 1900
        // with pan 0 — far beyond the 800 px surface: the target centers
        // the X axis; the comfortably-visible Y axis HOLDS (an edge
        // approach on X must never drift the Y pan).
        const target = ComputeFollowTarget(tick({cursorX: 1900, cursorY: 400}));
        expect(target.panX).toBe(400 - 1900);
        expect(target.panY).toBe(0);
    });

    it("centers the cursor when it drifts near the LEFT edge.", () => {
        // pan −600 shows the frame range [600, 1400]; the cursor at 610
        // sits 10 px from the surface's left edge — inside the margin.
        const target = ComputeFollowTarget(tick({viewport: {scale: 1, panX: -600, panY: 0}, cursorX: 610}));
        expect(target.panX).toBe(400 - 610);
    });

    it("keeps the pan when the cursor sits just outside the margin.", () => {
        // The cursor at surface x = 130 (pan 0) — beyond the 120 px
        // margin? No: 130 > 120, so the view holds (the margin is
        // exclusive of small drifts).
        const target = ComputeFollowTarget(tick({cursorX: 130, cursorY: 300}));
        expect(target).toEqual({panX: 0, panY: 0});
    });

    it("returns the current pan unchanged on degenerate geometry.", () => {
        // A zero-size frame and a zero scale are both degenerate — the
        // pure helper must echo the CURRENT pan, never invent a target.
        const target = ComputeFollowTarget(tick({frameW: 0, frameH: 0, viewport: {scale: 0, panX: 0, panY: 0}}));
        expect(target).toEqual({panX: 0, panY: 0});
    });
});

describe("ClampFollowPan (the pan window)", () => {
    it("centers a frame that fits the surface (no meaningful pan).", () => {
        // A 600 px frame on an 800 px surface: the only sensible pan is
        // the centered origin (100).
        expect(ClampFollowPan(300, 600, 800)).toBe(100);
    });

    it("keeps both frame edges visible inside the window.", () => {
        // A 2000 px frame on an 800 px surface: the pan window keeps
        // FOLLOW_KEEP_VISIBLE_PX visible on both sides, so any extreme
        // target clamps to the window's edge exactly.
        const clamped = ClampFollowPan(-5000, 2000, 800);
        expect(clamped).toBe(FOLLOW_KEEP_VISIBLE_PX - 2000);
        const clampedHigh = ClampFollowPan(5000, 2000, 800);
        expect(clampedHigh).toBe(800 - FOLLOW_KEEP_VISIBLE_PX);
    });
});

describe("ComputeFollowPan (the eased catch-up)", () => {
    it("reaches the target exactly after the full ease window.", () => {
        // The cursor near the right edge (surface x = 790 > 800 − 120):
        // with dt = the full window the pan lands on the target.
        const next = ComputeFollowPan(tick({cursorX: 1900, dtMs: FOLLOW_EASE_MS}));
        expect(next.panX).toBeCloseTo(400 - 1900, 5);
    });

    it("moves only part-way on a shorter tick (frame-rate independence).", () => {
        const full = ComputeFollowPan(tick({cursorX: 1900, dtMs: FOLLOW_EASE_MS}));
        const half = ComputeFollowPan(tick({cursorX: 1900, dtMs: FOLLOW_EASE_MS / 2}));
        // A half-window tick closes strictly less than the full one but
        // still moves (the ease-out square gives ~0.75 of the gap).
        expect(Math.abs(half.panX)).toBeGreaterThan(0);
        expect(Math.abs(half.panX)).toBeLessThan(Math.abs(full.panX));
        expect(half.panX).toBeCloseTo((400 - 1900) * 0.75, 5);
    });

    it("does not move at all on a zero-delta tick.", () => {
        const next = ComputeFollowPan(tick({cursorX: 1900, dtMs: 0}));
        expect(next).toEqual({panX: 0, panY: 0});
    });

    it("never exceeds the edge margin's reach — a centered cursor is a no-op.", () => {
        const next = ComputeFollowPan(tick({cursorX: 400, cursorY: 300}));
        expect(next).toEqual({panX: 0, panY: 0});
    });
});

describe("the constants (the documented behavior contract)", () => {
    it("keeps the documented ease window + edge margin.", () => {
        expect(FOLLOW_EASE_MS).toBe(150);
        expect(FOLLOW_EDGE_MARGIN_PX).toBe(120);
    });
});
