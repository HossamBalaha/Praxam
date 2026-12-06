/**
 * session-replay.test.ts — unit tests for the SESSION REPLAY STUDIO
 * engine's recording layer (the "get the Session Replay Studio
 * working correctly" verification):
 *
 *   • the recorder captures the LOCAL surface-change labels (the
 *     praxam:collab-action channel the IDE's collabMirror() helper and
 *     the page's high-signal moments emit) so a replay shows what the
 *     local user actually did, not just the peers' text;
 *   • the recorder captures the roster moments (join/leave) the
 *     CollabSession dispatches, so the timeline's participant tracks
 *     anchor on real arrivals and departures;
 *   • the finish() contract still sorts by time, stamps the duration,
 *     and detaches every listener (no subscription leaks).
 *
 * The suite follows the repo convention (vitest.config.ts): the node
 * environment + `vi.stubGlobal("window", …)` — the recorder only
 * needs add/removeEventListener + dispatch, which a bare EventTarget
 * provides, so no jsdom dependency is introduced.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {
    formatTimecode,
    latestPerActor,
    subscribeRecording,
    tracksOf,
} from "@/lib/session-replay";

/** A CustomEvent stand-in carrying the detail the recorder reads
 *  (the DOM-style global Event class — no jsdom needed). */
class TestEvent extends Event {
    detail: Record<string, unknown> | null;

    constructor(type: string, detail: Record<string, unknown> | null) {
        super(type);
        this.detail = detail;
    }
}

/** The window stub: a plain EventTarget with the dispatch surface. */
let fakeWindow: EventTarget;

beforeEach(() => {
    fakeWindow = new EventTarget();
    vi.stubGlobal("window", fakeWindow);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

/** Dispatch a fake collab window event on the stubbed window. */
function dispatch(type: string, detail: Record<string, unknown> | null): void {
    fakeWindow.dispatchEvent(new TestEvent(type, detail) as unknown as Event);
}

/** Wait one macrotask so the recorder's stamps order naturally. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 12));

describe("subscribeRecording (the recorder)", () => {
    it("records the LOCAL surface-change labels from the helper's channel.", async () => {
        const recorder = subscribeRecording("room-1", "Host");
        dispatch("praxam:collab-action", {label: "opened the File menu"});
        await tick();
        dispatch("praxam:collab-action", {label: "opened the sidebar"});
        await tick();
        const recording = recorder.finish();
        const labels = recording.events.map((e) => e.label);
        expect(labels).toContain("opened the File menu");
        expect(labels).toContain("opened the sidebar");
        expect(recording.events.every((e) => e.actor === "Host")).toBe(true);
        expect(recording.events.every((e) => e.kind === "action")).toBe(true);
    });

    it("ignores malformed label frames (never throws, never records).", async () => {
        const recorder = subscribeRecording("room-2", "Host");
        dispatch("praxam:collab-action", {label: ""});
        dispatch("praxam:collab-action", null);
        dispatch("praxam:collab-action", {});
        await tick();
        const recording = recorder.finish();
        expect(recording.events).toHaveLength(0);
    });

    it("records peer joins and leaves as roster events.", async () => {
        const recorder = subscribeRecording("room-3", "Host");
        dispatch("praxam:collab-peer-join", {user: "Guest", color: "#38bdf8"});
        await tick();
        dispatch("praxam:collab-peer-leave", {user: "Guest", color: "#38bdf8"});
        await tick();
        const recording = recorder.finish();
        expect(recording.events.map((e) => e.kind)).toEqual(["join", "leave"]);
        expect(recording.events.every((e) => e.actor === "Guest")).toBe(true);
    });

    it("keeps recording AFTER the studio dialog closes — the recorder is decoupled from the UI.", async () => {
        const recorder = subscribeRecording("room-4", "Host");
        dispatch("praxam:collab-action", {label: "opened main.py"});
        await tick();
        // The dialog closing (open=false) is a pure UI concern — the
        // recorder's listeners stay attached until finish/cancel.
        dispatch("praxam:collab-action", {label: "ran main.py"});
        await tick();
        const recording = recorder.finish();
        expect(recording.events.map((e) => e.label)).toEqual(["opened main.py", "ran main.py"]);
    });

    it("detach on finish: no further events land in a finished recorder.", async () => {
        const recorder = subscribeRecording("room-5", "Host");
        dispatch("praxam:collab-action", {label: "opened main.py"});
        await tick();
        const recording = recorder.finish();
        const count = recording.events.length;
        dispatch("praxam:collab-action", {label: "ran main.py"});
        await tick();
        expect(recording.events).toHaveLength(count);
        expect(count).toBe(1);
    });

    it("finish() orders events by time, stamps duration and room.", async () => {
        const recorder = subscribeRecording("room-6", "Host");
        dispatch("praxam:collab-action", {label: "first"});
        await tick();
        dispatch("praxam:collab-action", {label: "second"});
        await tick();
        const recording = recorder.finish();
        expect(recording.room).toBe("room-6");
        expect(recording.durationMs).toBeGreaterThan(0);
        const ats = recording.events.map((e) => e.at);
        expect([...ats].sort((a, b) => a - b)).toEqual(ats);
        expect(recording.events.map((e) => e.label)).toEqual(["first", "second"]);
    });

    it("records the guest INPUT labels the host session dispatches (the remote-display era).", async () => {
        const recorder = subscribeRecording("room-7", "Host");
        dispatch("praxam:collab-peer-action", {user: "Guest", color: "#38bdf8", label: "clicked"});
        dispatch("praxam:collab-peer-action", {user: "Guest", color: "#38bdf8", label: "pressed Enter"});
        await tick();
        const recording = recorder.finish();
        const kinds = recording.events.map((e) => e.kind);
        expect(kinds).toContain("action");
        expect(recording.events.every((e) => e.actor === "Guest")).toBe(true);
        expect(recording.events.map((e) => e.label)).toEqual(["clicked", "pressed Enter"]);
    });
});

describe("tracksOf / latestPerActor / formatTimecode (the timeline math)", () => {
    it("splits events into per-participant tracks in first-appearance order.", () => {
        const recording = {
            format: "praxam-session-replay" as const,
            startedAt: 0,
            durationMs: 1000,
            room: "r",
            events: [
                {at: 0, actor: "B", kind: "action" as const, label: "b1"},
                {at: 100, actor: "A", kind: "action" as const, label: "a1"},
                {at: 200, actor: "B", kind: "action" as const, label: "b2"},
            ],
        };
        const tracks = tracksOf(recording);
        expect(tracks.map((t) => t.actor)).toEqual(["B", "A"]);
        expect(tracks[0].events.map((e) => e.label)).toEqual(["b1", "b2"]);
    });

    it("latestPerActor snapshots the newest event per actor at the scrub point.", () => {
        const recording = {
            format: "praxam-session-replay" as const,
            startedAt: 0,
            durationMs: 1000,
            room: "r",
            events: [
                {at: 0, actor: "A", kind: "action" as const, label: "a1"},
                {at: 500, actor: "A", kind: "action" as const, label: "a2"},
                {at: 700, actor: "B", kind: "action" as const, label: "b1"},
            ],
        };
        expect(latestPerActor(recording, 600).map((e) => e.label)).toEqual(["a2"]);
        expect(latestPerActor(recording, 1000).map((e) => e.label)).toEqual(["b1", "a2"]);
    });

    it("formats human timecodes.", () => {
        expect(formatTimecode(0)).toBe("0:00");
        expect(formatTimecode(64_000)).toBe("1:04");
        expect(formatTimecode(3_600_000)).toBe("60:00");
    });
});
