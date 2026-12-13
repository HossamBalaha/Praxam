/**
 * remote-input-focus.test.ts — unit tests for the PER-GUEST FOCUS
 * ISOLATION predicate (src/lib/remote-input.ts): a recorded focus
 * target is usable only while it is still connected and not disabled —
 * the routing itself (guestFocusTarget) is DOM-driven and covered by
 * the collab e2e spec, but the gating predicate is pure and pinned
 * here with duck-typed elements.
 */
import {describe, expect, it} from "vitest";
import {usableGuestFocus} from "@/lib/remote-input";

describe("usableGuestFocus (per-guest focus isolation)", () => {
    it("a connected, enabled element is usable", () => {
        const el = {isConnected: true} as Element;
        expect(usableGuestFocus(el)).toBe(true);
    });

    it("null and disconnected elements are never usable", () => {
        expect(usableGuestFocus(null)).toBe(false);
        expect(usableGuestFocus({isConnected: false} as Element)).toBe(false);
    });

    it("a disabled form control is not usable", () => {
        expect(usableGuestFocus({isConnected: true, disabled: true} as unknown as Element)).toBe(false);
        expect(usableGuestFocus({isConnected: true, disabled: false} as unknown as Element)).toBe(true);
    });
});
