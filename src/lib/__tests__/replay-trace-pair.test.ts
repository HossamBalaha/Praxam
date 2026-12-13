/**
 * Unit tests for the TWO-TRACE replay store exported by the time-travel
 * debugger (src/components/time-travel-debugger.tsx) — the sessionStorage
 * pair behind resume-stepping (reads the LATEST) and the Run Diff
 * Timeline's Variables comparison (diffs the two FINAL states).
 *
 * The store helpers are pure string-in/string-out, so the plain node
 * vitest environment is enough — no DOM, no storage mocking.
 */
import {describe, expect, it} from "vitest";
import {
    loadReplayTracePair,
    REPLAY_PAIR_MAX_CHARS,
    replayTraceStorageKey,
    serializeReplayTracePair,
    type TimeTravelTrace,
} from "@/components/time-travel-debugger";

/** A minimal valid trace: one event, `n` in the only local. */
function trace(n: number): TimeTravelTrace {
    return {
        ok: true,
        fileName: `sample-${n}.py`,
        totalEvents: 1,
        capped: false,
        stdout: [],
        events: [{line: 1, event: "line", locals: {x: String(n)}}],
    };
}

/** The serialized form of a legacy single-trace slot. */
function legacyRaw(t: TimeTravelTrace): string {
    return JSON.stringify(t);
}

describe("replayTraceStorageKey", () => {
    it("builds the per-file slot key (the same family as before)", () => {
        expect(replayTraceStorageKey("folder-slug", "file-slug")).toBe(
            "praxam.replayTrace.folder-slug.file-slug"
        );
    });
});

describe("loadReplayTracePair", () => {
    it("returns [] for a missing, corrupt or empty slot", () => {
        expect(loadReplayTracePair(null)).toEqual([]);
        expect(loadReplayTracePair("")).toEqual([]);
        expect(loadReplayTracePair("not json at all")).toEqual([]);
        expect(loadReplayTracePair(JSON.stringify({ok: false, events: []}))).toEqual([]);
    });

    it("migrates a LEGACY single-trace value to a one-element pair", () => {
        const legacy = trace(7);
        const out = loadReplayTracePair(legacyRaw(legacy));
        expect(out).toHaveLength(1);
        expect(out[0].fileName).toBe("sample-7.py");
    });

    it("reads the pair NEWEST-FIRST, keeping at most two valid traces", () => {
        // An oversized defensive input — the stored array is NEWEST-FIRST
        // by convention, so the FIRST two entries survive, order intact.
        const raw = JSON.stringify([trace(1), trace(2), trace(3)]);
        const out = loadReplayTracePair(raw);
        expect(out).toHaveLength(2);
        expect(out.map((t) => t.fileName)).toEqual(["sample-1.py", "sample-2.py"]);
    });

    it("drops invalid entries instead of failing the whole pair", () => {
        const raw = JSON.stringify([trace(1), {ok: true, events: []}, "junk"]);
        const out = loadReplayTracePair(raw);
        expect(out).toHaveLength(1);
        expect(out[0].fileName).toBe("sample-1.py");
    });
});

describe("serializeReplayTracePair", () => {
    it("puts the fresh recording first and keeps only one previous trace", () => {
        const serialized = serializeReplayTracePair(trace(9), [trace(1), trace(2)]);
        expect(serialized).not.toBeNull();
        const round = loadReplayTracePair(serialized!);
        expect(round.map((t) => t.fileName)).toEqual(["sample-9.py", "sample-1.py"]);
    });

    it("round-trips through loadReplayTracePair with the locals intact", () => {
        const serialized = serializeReplayTracePair(trace(4), []);
        const [latest] = loadReplayTracePair(serialized!);
        expect(latest.events[0].locals).toEqual({x: "4"});
    });

    it("keeps the OLDER only while the pair fits the 500KB budget", () => {
        // A giant previous trace (~600KB serialized) + a small fresh one:
        // the pair busts the cap, so the OLDER drops and the newest stays.
        const giant = trace(1);
        giant.events[0]!.locals = {blob: "x".repeat(600_000)};
        const serialized = serializeReplayTracePair(trace(2), [giant]);
        expect(serialized).not.toBeNull();
        expect(serialized!.length).toBeLessThanOrEqual(REPLAY_PAIR_MAX_CHARS);
        const round = loadReplayTracePair(serialized!);
        expect(round).toHaveLength(1);
        expect(round[0].fileName).toBe("sample-2.py");
    });

    it("returns null when even the new trace alone busts the budget", () => {
        // The caller then leaves the previous pair untouched on disk.
        const giant = trace(1);
        giant.events[0]!.locals = {blob: "x".repeat(600_000)};
        expect(serializeReplayTracePair(giant, [trace(2)])).toBeNull();
    });
});
