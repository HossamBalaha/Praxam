/**
 * session-replay-frames.test.ts — unit tests for the Session Replay
 * frame track (src/lib/session-replay.ts): the recorder samples the
 * host engine's praxam:collab-frame-sent window events at ≥ the
 * spacing window (newest state wins), caps the track by dropping the
 * OLDEST frames, and the payloads survive finish() intact.
 *
 * `window` is stubbed with a plain EventTarget (the recorder only
 * subscribes), performance.now is driven through a spy so the timeline
 * is deterministic, and the frame events are dispatched exactly the way
 * collab-session's shipFrame does.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {
    MAX_REPLAY_FRAMES,
    REPLAY_FRAME_MIN_SPACING_MS,
    subscribeRecording,
} from "@/lib/session-replay";

let fakeWindow: EventTarget;
let nowMs: number;
let perfSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    fakeWindow = new EventTarget();
    vi.stubGlobal("window", fakeWindow);
    nowMs = 1_000;
    perfSpy = vi.spyOn(performance, "now").mockImplementation(() => nowMs);
});

afterEach(() => {
    perfSpy.mockRestore();
    vi.unstubAllGlobals();
});

function shipFrame(data: string, w = 800, h = 600): void {
    fakeWindow.dispatchEvent(
        new CustomEvent("praxam:collab-frame-sent", {
            detail: {fmt: "svg", enc: "p", w, h, data},
        })
    );
}

function advance(ms: number): void {
    nowMs += ms;
}

describe("session replay frame track", () => {
    it("frames inside one spacing window collapse to the NEWEST", () => {
        const rec = subscribeRecording("r", "Host");
        shipFrame("f1");
        advance(100);
        shipFrame("f2");
        advance(300);
        shipFrame("f3");
        const out = rec.finish();
        const frames = out.events.filter((e) => e.kind === "frame");
        expect(frames.length).toBe(1);
        expect(frames[0].frame?.data).toBe("f3");
        expect(frames[0].label).toBe("frame 800×600");
        rec.cancel();
    });

    it("frames spaced past the window are each recorded", () => {
        const rec = subscribeRecording("r", "Host");
        shipFrame("f1");
        advance(REPLAY_FRAME_MIN_SPACING_MS + 5);
        shipFrame("f2");
        advance(REPLAY_FRAME_MIN_SPACING_MS + 5);
        shipFrame("f3");
        const out = rec.finish();
        const frames = out.events.filter((e) => e.kind === "frame");
        expect(frames.map((f) => f.frame?.data)).toEqual(["f1", "f2", "f3"]);
        rec.cancel();
    });

    it("the css channel payloads ride the frame event", () => {
        const rec = subscribeRecording("r", "Host");
        fakeWindow.dispatchEvent(
            new CustomEvent("praxam:collab-frame-sent", {
                detail: {fmt: "svg", enc: "z", w: 640, h: 480, data: "deflated", cssData: "css-deflated", styleHash: "ab:12"},
            })
        );
        const out = rec.finish();
        const frame = out.events.find((e) => e.kind === "frame");
        expect(frame?.frame).toMatchObject({enc: "z", w: 640, h: 480, data: "deflated", cssData: "css-deflated", styleHash: "ab:12"});
        rec.cancel();
    });

    it("malformed frame events are ignored", () => {
        const rec = subscribeRecording("r", "Host");
        fakeWindow.dispatchEvent(new CustomEvent("praxam:collab-frame-sent", {detail: {fmt: "svg"}}));
        fakeWindow.dispatchEvent(new CustomEvent("praxam:collab-frame-sent", {detail: {data: ""}}));
        fakeWindow.dispatchEvent(new CustomEvent("praxam:collab-frame-sent", {detail: null}));
        const out = rec.finish();
        expect(out.events.filter((e) => e.kind === "frame").length).toBe(0);
        rec.cancel();
    });

    it("the frame cap drops the OLDEST frames", () => {
        const rec = subscribeRecording("r", "Host");
        for (let i = 0; i < MAX_REPLAY_FRAMES + 12; i++) {
            shipFrame(`f${i}`);
            advance(REPLAY_FRAME_MIN_SPACING_MS + 5);
        }
        const out = rec.finish();
        const frames = out.events.filter((e) => e.kind === "frame");
        expect(frames.length).toBe(MAX_REPLAY_FRAMES);
        // The tail survived — the first twelve frames were dropped.
        expect(frames[0].frame?.data).toBe("f12");
        expect(frames[frames.length - 1].frame?.data).toBe(`f${MAX_REPLAY_FRAMES + 11}`);
        rec.cancel();
    });

    it("finish() keeps the frame track ordered with the narrative events", () => {
        const rec = subscribeRecording("r", "Host");
        fakeWindow.dispatchEvent(new CustomEvent("praxam:collab-peer-join", {detail: {user: "Guest", color: "#0ea5e9"}}));
        advance(REPLAY_FRAME_MIN_SPACING_MS + 5);
        shipFrame("f1");
        advance(REPLAY_FRAME_MIN_SPACING_MS + 5);
        fakeWindow.dispatchEvent(new CustomEvent("praxam:collab-peer-leave", {detail: {user: "Guest"}}));
        const out = rec.finish();
        const kinds = out.events.map((e) => e.kind);
        expect(kinds.indexOf("join")).toBeLessThan(kinds.indexOf("frame"));
        expect(kinds.indexOf("frame")).toBeLessThan(kinds.indexOf("leave"));
        rec.cancel();
    });
});
