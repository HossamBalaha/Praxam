/**
 * voice-frames.test.ts — unit tests for the shared helpers of the VOICE
 * CHAT layer (src/lib/voice-frames.ts):
 *
 *   • ParseRemoteVoiceChunk — the inbound chunk validator (a hostile
 *     peer must never push arbitrary bytes into a MediaSource path);
 *   • ComputeSpatialPosition — the HRTF panner mapping from a sender's
 *     LIVE cursor (frame coordinates) to the audio-stage axes;
 *   • the gap arithmetic re-exports (audio-frames' pure logic, shared
 *     behind both audio paths).
 *
 * The browser-only SpatialVoicePlayer/SpatialVoiceMixer classes are
 * e2e territory (no DOM here — the vitest node environment).
 */
import {describe, expect, it} from "vitest";
import {
    ComputeSpatialPosition,
    NextExpectedSeq,
    ParseRemoteVoiceChunk,
    ShouldFlush,
    VOICE_CHUNK_MAX_CHARS,
} from "@/lib/voice-frames";

describe("ParseRemoteVoiceChunk (the players' trust boundary)", () => {
    it("accepts a well-formed chunk.", () => {
        const chunk = ParseRemoteVoiceChunk({Kind: "voice", Mime: "audio/webm;codecs=opus", Seq: 7, Data: "c2VhbGVk"});
        expect(chunk).toEqual({Kind: "voice", Mime: "audio/webm;codecs=opus", Seq: 7, Data: "c2VhbGVk"});
    });

    it("refuses the screen-audio discriminator and non-voice kinds.", () => {
        expect(ParseRemoteVoiceChunk({Kind: "audio", Mime: "audio/webm", Seq: 1, Data: "x"})).toBeNull();
        expect(ParseRemoteVoiceChunk({kind: "voice", Mime: "audio/webm", Seq: 1, Data: "x"})).toBeNull();
    });

    it("refuses a hostile mime (control characters, over-long).", () => {
        expect(ParseRemoteVoiceChunk({Kind: "voice", Mime: "audio\u0000", Seq: 1, Data: "x"})).toBeNull();
        expect(ParseRemoteVoiceChunk({Kind: "voice", Mime: "m".repeat(65), Seq: 1, Data: "x"})).toBeNull();
    });

    it("refuses a non-integer or negative seq.", () => {
        // A NEGATIVE seq is refused (the relay mirrors this); 1.5 is not an
        // integer. Zero is a VALID integer seq — never refused (mirrors the
        // relay's Seq >= 0 rule and the screen-audio parser).
        expect(ParseRemoteVoiceChunk({Kind: "voice", Mime: "audio/webm", Seq: -1, Data: "x"})).toBeNull();
        expect(ParseRemoteVoiceChunk({Kind: "voice", Mime: "audio/webm", Seq: 1.5, Data: "x"})).toBeNull();
    });

    it("refuses empty or over-long data.", () => {
        expect(ParseRemoteVoiceChunk({Kind: "voice", Mime: "audio/webm", Seq: 1, Data: ""})).toBeNull();
        expect(ParseRemoteVoiceChunk({Kind: "voice", Mime: "audio/webm", Seq: 1, Data: "x".repeat(VOICE_CHUNK_MAX_CHARS + 1)})).toBeNull();
    });

    it("refuses non-object payloads.", () => {
        expect(ParseRemoteVoiceChunk(null)).toBeNull();
        expect(ParseRemoteVoiceChunk("voice")).toBeNull();
    });
});

describe("ComputeSpatialPosition (the HRTF panner mapping)", () => {
    it("maps the frame's horizontal center to the listener's center.", () => {
        // x = frameW/2 → pannerX = 0 (dead ahead).
        expect(ComputeSpatialPosition(1000, 800, 2000, 1600)).toEqual({x: 0, z: 2});
    });

    it("maps the left edge to −1.25 and the right edge to +1.25.", () => {
        expect(ComputeSpatialPosition(0, 800, 2000, 1600).x).toBeCloseTo(-1.25, 5);
        expect(ComputeSpatialPosition(2000, 800, 2000, 1600).x).toBeCloseTo(1.25, 5);
    });

    it("maps the TOP of the frame to the farthest depth (z = 3) and the BOTTOM to the nearest (z = 1).", () => {
        // The task's panner mapping: pannerZ = 1 + (1 - y/frameH) * 2 — a
        // hand at the TOP of the shared screen sits FARTHER from the
        // listener; a hand at the BOTTOM sits NEARER (a vertical screen
        // you face head-on).
        expect(ComputeSpatialPosition(1000, 0, 2000, 1600).z).toBeCloseTo(3, 5);
        expect(ComputeSpatialPosition(1000, 1600, 2000, 1600).z).toBeCloseTo(1, 5);
    });

    it("falls back to the centered listener position on degenerate frame dims.", () => {
        expect(ComputeSpatialPosition(500, 500, 0, 0)).toEqual({x: 0, z: 2});
        expect(ComputeSpatialPosition(Number.NaN, 5, 100, 100)).toEqual({x: 0, z: 2});
    });
});

describe("the re-exported gap arithmetic (shared with the screen-audio player)", () => {
    it("re-anchors past a dropped chunk and never rewinds.", () => {
        expect(NextExpectedSeq(null, 3)).toBe(4);
        expect(NextExpectedSeq(4, 6)).toBe(7);
        expect(NextExpectedSeq(7, 5)).toBe(7);
    });

    it("flushes exactly when a hole opens.", () => {
        expect(ShouldFlush(null, 2)).toBe(false);
        expect(ShouldFlush(4, 4)).toBe(false);
        expect(ShouldFlush(4, 5)).toBe(true);
    });
});
