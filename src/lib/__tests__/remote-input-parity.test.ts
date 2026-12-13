/**
 * remote-input-parity.test.ts — unit coverage for the publication-fix
 * branches of the host-side injection engine (lib/remote-input.ts) and
 * the audio concealment math (lib/audio-frames.ts):
 *   • drainTextQueue — ordered reassembly of chunked guest pastes (#26)
 *     under out-of-order arrival and the hold timeout;
 *   • isDestructiveLabel — the destructive-gate's pure decision (#30):
 *     verbs on controls gate, count/stat labels never do;
 *   • rateLimited token bucket — a genuine burst passes; a runaway
 *     single-key flood throttles (#27);
 *   • ConcealmentRemoveRange — the packet-loss seam trim (#13).
 *
 * Node environment by design (see vitest.config.ts): only the PURE
 * halves are pinned here; the DOM walks (isDestructiveTarget,
 * focusAt, the injector) are e2e-covered (e2e/collab.spec.ts).
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {
    drainTextQueue,
    isDestructiveLabel,
    rateLimited,
} from "@/lib/remote-input";
import {ConcealmentRemoveRange} from "@/lib/audio-frames";
import type {RemoteInputOp} from "@/lib/remote-display";

describe("drainTextQueue — ordered chunked-paste reassembly (#26)", () => {
    const op = (seq: number, text: string, at = 0): {seq: number; op: RemoteInputOp; at: number} => ({
        seq,
        op: {type: "text", text, seq},
        at,
    });

    it("anchors on the first-ever chunk and delivers it.", () => {
        const drained = drainTextQueue([op(1, "a")], undefined, 0);
        expect(drained.ready.map((r) => r.text)).toEqual(["a"]);
        expect(drained.next).toBe(2);
    });

    it("HOLDS an out-of-order chunk briefly instead of scrambling the paste.", () => {
        // Chunk 1 anchored + delivered (next=2); chunk 3 arrives while
        // 2 is still in flight (fresh timestamps) — held, not delivered.
        const first = drainTextQueue([op(1, "a")], undefined, 0);
        expect(first.ready.map((r) => r.text)).toEqual(["a"]);
        const held = drainTextQueue([op(3, "c", 10)], first.next, 10);
        expect(held.ready).toHaveLength(0);
        expect(held.held).toHaveLength(1);
        // Chunk 2 lands → both flush in order.
        const next = drainTextQueue([...held.held, op(2, "b", 12)], held.next, 20);
        expect(next.ready.map((r) => r.text)).toEqual(["b", "c"]);
        expect(next.next).toBe(4);
    });

    it("accepts a held chunk after the hold window (the missing chunk was dropped).", () => {
        // The anchor delivered seq 1; seq 3 has waited past the hold.
        const drained = drainTextQueue([op(3, "z", 0)], 2, 10_000);
        expect(drained.ready.map((r) => r.text)).toEqual(["z"]);
        expect(drained.next).toBe(4);
    });

    it("delivers in-order arrivals in seq order regardless of wire order.", () => {
        const drained = drainTextQueue([op(2, "b"), op(1, "a")], 1, 100);
        expect(drained.ready.map((r) => r.text)).toEqual(["a", "b"]);
        expect(drained.held).toHaveLength(0);
    });
});

describe("isDestructiveLabel — interactive-only, stat-label-aware (#30)", () => {
    it("gates control labels that carry a destructive verb.", () => {
        expect(isDestructiveLabel("Delete file")).toBe(true);
        expect(isDestructiveLabel("Clear terminal")).toBe(true);
        expect(isDestructiveLabel("Drop column")).toBe(true);
        expect(isDestructiveLabel("Reset to defaults")).toBe(true);
    });

    it("does NOT gate count/stat labels (informational text, not actions).", () => {
        expect(isDestructiveLabel("12 removed")).toBe(false);
        expect(isDestructiveLabel("Removed files: 12")).toBe(false);
        expect(isDestructiveLabel("3 deleted files")).toBe(false);
    });

    it("does NOT gate plain non-destructive labels or empty text.", () => {
        expect(isDestructiveLabel("Run file")).toBe(false);
        expect(isDestructiveLabel("Open settings")).toBe(false);
        expect(isDestructiveLabel("")).toBe(false);
        expect(isDestructiveLabel("   ")).toBe(false);
    });
});

describe("rateLimited — burst-capable token bucket (#27)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-12T00:00:00Z"));
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("admits a genuine burst of DIFFERENT keys inside one cooldown window.", () => {
        // A fast typist hits several DIFFERENT keys inside 24 ms - each
        // key's own composite bucket starts empty, so every press admits
        // (the fixed cooldown used to drop all but the first).
        const keys = ["a", "s", "d", "f", "g", "h", "j", "k"];
        const admitted = keys.filter((k) => rateLimited(`key:${k}:d`, "guest-1") === false);
        expect(admitted).toHaveLength(keys.length);
    });

    it("throttles a runaway single-key flood past the burst budget.", () => {
        let allowed = 0;
        for (let i = 0; i < 40; i++) {
            if (!rateLimited("key:a:d", "guest-2")) allowed += 1;
        }
        // The first press + the burst tokens admit; the rest throttle
        // until time advances (auto-repeat fires at ~33 ms and passes).
        expect(allowed).toBeLessThan(40);
        expect(allowed).toBeGreaterThanOrEqual(1);
        // Time moves on — the same key admits again.
        vi.advanceTimersByTime(50);
        expect(rateLimited("key:a:d", "guest-2")).toBe(false);
    });
});

describe("ConcealmentRemoveRange — the audio seam trim (#13)", () => {
    it("trims only the tail seam, keeping the buffered prefix.", () => {
        expect(ConcealmentRemoveRange(0, 10)).toEqual({start: 10 - 0.3, end: 10});
    });

    it("returns null for empty or sub-epsilon buffers.", () => {
        expect(ConcealmentRemoveRange(0, 0)).toBeNull();
        expect(ConcealmentRemoveRange(5, 5)).toBeNull();
        expect(ConcealmentRemoveRange(0, 0.005)).toBeNull();
    });
});
