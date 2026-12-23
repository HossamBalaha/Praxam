/**
 * follow-mode.ts — the pure pan math behind the guest popup's
 * "Follow host" viewport toggle.
 *
 * While following, the popup continuously pans so the HOST's live
 * cursor (frame coordinates, delivered by the {kind:"pointer"}
 * presence stream) stays visible: once it approaches the viewport edge
 * the pan target centers it, and the actual pan eases toward that
 * target over ~150 ms so the motion reads as smooth tracking instead
 * of a jump-cut per pointer op. The current zoom is never touched —
 * follow is a PAN-only behavior.
 *
 * Everything here is pure + framework-free (unit-tested in
 * __tests__/follow-mode.test.ts) so the popup's rAF loop is a thin
 * shell: measure, call ComputeFollowPan, apply.
 */

/** The eased catch-up window — a pan target is fully reached after
 *  this much elapsed time across consecutive frames. */
export const FOLLOW_EASE_MS = 150;

/** How close (surface px) the cursor may sit to a viewport edge before
 *  the pan re-centers it — inside the margin the view holds still so
 *  small host movements never jitter the pan. */
export const FOLLOW_EDGE_MARGIN_PX = 120;

/** How many surface px of the frame must stay visible on either side
 *  of a clamped follow pan — follow may track the host, but it may
 *  never pan the whole picture off the popup. */
export const FOLLOW_KEEP_VISIBLE_PX = 96;

/** The viewport state follow operates on: the popup's zoom scale and
 *  the pan offsets (surface px) of the frame's top-left. */
export interface FollowViewport {
    scale: number;
    panX: number;
    panY: number;
}

/** One follow tick's inputs — the cursor in FRAME coordinates plus the
 *  geometry needed to place it on the surface. */
export interface FollowInputs {
    cursorX: number;
    cursorY: number;
    frameW: number;
    frameH: number;
    surfaceW: number;
    surfaceH: number;
    viewport: FollowViewport;
    /** Elapsed ms since the previous follow tick (drives the easing). */
    dtMs: number;
}

/** Clamp a follow pan target on ONE axis so the frame never fully
 *  leaves the surface: at least FOLLOW_KEEP_VISIBLE_PX of the frame
 *  stays visible on either side. A frame that fits the surface stays
 *  centered (its pan window is a point). Pure. */
export function ClampFollowPan(pan: number, frameExtent: number, surfaceExtent: number): number {
    if (!(frameExtent > 0) || !(surfaceExtent > 0)) return pan;
    // A frame that fits: the centered origin is the only sensible pan.
    if (frameExtent <= surfaceExtent) return (surfaceExtent - frameExtent) / 2;
    // The pan window keeps `keep` px visible on both edges:
    // pan + frameExtent ≥ keep (left edge visible) and pan ≤ surface − keep
    // (right edge visible).
    const keep = Math.min(FOLLOW_KEEP_VISIBLE_PX, surfaceExtent / 2);
    const min = keep - frameExtent;
    const max = surfaceExtent - keep;
    return Math.min(Math.max(pan, min), max);
}

/** Where the pan SHOULD head this tick: the cursor's surface-space
 *  position decides. Well inside the viewport → keep the current pan
 *  (no motion); at/over an edge (or off-surface) → center the cursor.
 *  Pure. */
export function ComputeFollowTarget(inputs: FollowInputs): { panX: number; panY: number } {
    const {scale, panX, panY} = inputs.viewport;
    if (!(scale > 0) || !(inputs.frameW > 0) || !(inputs.frameH > 0)) {
        return {panX, panY};
    }
    // The cursor's on-surface position under the current pan.
    const sx = panX + inputs.cursorX * scale;
    const sy = panY + inputs.cursorY * scale;
    const m = Math.min(FOLLOW_EDGE_MARGIN_PX, inputs.surfaceW / 4, inputs.surfaceH / 4);
    const nearLeft = sx < m;
    const nearRight = sx > inputs.surfaceW - m;
    const nearTop = sy < m;
    const nearBottom = sy > inputs.surfaceH - m;
    if (!nearLeft && !nearRight && !nearTop && !nearBottom) {
        // Comfortably visible — the view holds still (small movements
        // must never read as a shaky camera).
        return {panX, panY};
    }
    // Center the cursor on the NEAR axes only (an edge approach on X
    // must not drift the Y pan — the view follows the hand, it does not
    // re-center the whole world), clamped so the frame stays in view.
    const targetPanX = nearLeft || nearRight
        ? ClampFollowPan(inputs.surfaceW / 2 - inputs.cursorX * scale, inputs.frameW * scale, inputs.surfaceW)
        : panX;
    const targetPanY = nearTop || nearBottom
        ? ClampFollowPan(inputs.surfaceH / 2 - inputs.cursorY * scale, inputs.frameH * scale, inputs.surfaceH)
        : panY;
    return {panX: targetPanX, panY: targetPanY};
}

/** One follow tick: ease the current pan toward this tick's target by
 *  the elapsed-time factor (ease-out over FOLLOW_EASE_MS — a full
 *  150 ms of ticks reaches the target exactly; shorter ticks close a
 *  proportional fraction, so the motion is frame-rate independent).
 *  Pure. */
export function ComputeFollowPan(inputs: FollowInputs): { panX: number; panY: number } {
    const target = ComputeFollowTarget(inputs);
    const {panX, panY} = inputs.viewport;
    if (target.panX === panX && target.panY === panY) {
        return {panX, panY};
    }
    // The eased fraction: dt=0 → 0 (no motion), dt≥FOLLOW_EASE_MS → 1
    // (fully caught up). The ease-out square keeps the arrival gentle.
    const raw = inputs.dtMs <= 0 ? 0 : inputs.dtMs / FOLLOW_EASE_MS;
    const t = raw >= 1 ? 1 : 1 - (1 - raw) * (1 - raw);
    return {
        panX: panX + (target.panX - panX) * t,
        panY: panY + (target.panY - panY) * t,
    };
}
