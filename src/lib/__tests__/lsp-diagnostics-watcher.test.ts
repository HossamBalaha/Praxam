import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {watchDiagnosticsVersion} from "@/lib/lsp-diagnostics-watcher";

/**
 * lsp-diagnostics-watcher tests — the push engine behind
 * /api/lsp/diagnostics/stream. The watcher turns a polled version
 * counter into events: fire on move, silence on idle, detach on
 * unsubscribe, zero timers while idle.
 */

describe("watchDiagnosticsVersion", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("fires when the version counter moves on a tick", () => {
        let version = 1;
        const fires: number[] = [];
        const detach = watchDiagnosticsVersion(
            () => version,
            () => fires.push(version)
        );
        // No tick yet — the attach snapshot anchors silently.
        expect(fires).toEqual([]);
        // The counter moves, the tick fires the callback.
        version = 2;
        vi.advanceTimersByTime(300);
        expect(fires).toEqual([2]);
        // Unmoved — one more tick stays silent.
        vi.advanceTimersByTime(300);
        expect(fires).toEqual([2]);
        detach();
    });

    it("does not fire for the attach snapshot itself", () => {
        const version = 7;
        const fires: number[] = [];
        const detach = watchDiagnosticsVersion(
            () => version,
            () => fires.push(version)
        );
        // Several ticks with an UNCHANGED counter — nothing fires.
        vi.advanceTimersByTime(1500);
        expect(fires).toEqual([]);
        detach();
    });

    it("stops firing after the unsubscribe", () => {
        let version = 1;
        const fires: number[] = [];
        const detach = watchDiagnosticsVersion(
            () => version,
            () => fires.push(version)
        );
        version = 2;
        vi.advanceTimersByTime(300);
        expect(fires).toEqual([2]);
        // Detach — a moved counter must not fire anymore.
        detach();
        version = 3;
        vi.advanceTimersByTime(600);
        expect(fires).toEqual([2]);
    });

    it("handles overlapping moves with exactly one fire per tick", () => {
        let version = 1;
        let fires = 0;
        const detach = watchDiagnosticsVersion(
            () => version,
            () => {
                fires += 1;
            }
        );
        // Two moves inside ONE tick window coalesce into one fire.
        version = 2;
        version = 3;
        vi.advanceTimersByTime(300);
        expect(fires).toBe(1);
        // A later move still fires (the anchor moved to 3).
        version = 4;
        vi.advanceTimersByTime(300);
        expect(fires).toBe(2);
        detach();
    });
});
