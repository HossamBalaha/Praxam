/**
 * audio-frames.test.ts — unit tests for the pure sequencing logic of
 * the screen-share AUDIO channel (src/lib/audio-frames.ts):
 *
 *   • NextExpectedSeq / ShouldFlush — the gap arithmetic the guest's
 *     MediaSource player runs per arriving chunk (audio ops are
 *     DROPPABLE like frames, so a chunk may vanish in transit and the
 *     sealed WebM stream must flush + re-anchor instead of stalling);
 *   • ParseRemoteAudioChunk — the inbound op validator (the popup
 *     trusts only what it returns; a hostile peer must never push
 *     arbitrary bytes into the SourceBuffer path).
 */
import {describe, expect, it} from "vitest";
import {
    AUDIO_CHUNK_MAX_CHARS,
    NextExpectedSeq,
    ParseRemoteAudioChunk,
    ShouldFlush,
} from "@/lib/audio-frames";

describe("NextExpectedSeq (the player's seq anchor)", () => {
    it("anchors on the first chunk — no expectation existed yet.", () => {
        expect(NextExpectedSeq(null, 1)).toBe(2);
        expect(NextExpectedSeq(null, 42)).toBe(43);
    });

    it("advances past the arrived chunk on an in-order arrival.", () => {
        // The player expected seq 5 (the last one it consumed was 4).
        expect(NextExpectedSeq(5, 5)).toBe(6);
    });

    it("re-anchors past a GAP — the arrived chunk supersedes what the relay dropped.", () => {
        // Expected 5, got 7: chunks 5 and 6 were dropped — the anchor
        // moves past the ARRIVED chunk so the next in-order chunk is 8.
        expect(NextExpectedSeq(5, 7)).toBe(8);
    });

    it("never rewinds on a stale/duplicate arrival.", () => {
        // Expected 5, got 3 (a late-landing older chunk): the
        // expectation stays put so the stream cannot play backwards.
        expect(NextExpectedSeq(5, 3)).toBe(5);
        expect(NextExpectedSeq(5, 4)).toBe(5);
    });
});

describe("ShouldFlush (the dropped-chunk detector)", () => {
    it("never flushes on the first chunk — nothing is buffered yet.", () => {
        expect(ShouldFlush(null, 1)).toBe(false);
        expect(ShouldFlush(null, 99)).toBe(false);
    });

    it("does not flush an in-order arrival.", () => {
        expect(ShouldFlush(5, 5)).toBe(false);
    });

    it("flushes exactly when a HOLE opens — the relay dropped chunk(s).", () => {
        // Expected 5, got 6: chunk 5 itself was dropped mid-flight.
        expect(ShouldFlush(5, 6)).toBe(true);
        expect(ShouldFlush(5, 9)).toBe(true);
    });

    it("does not flush a stale arrival (no new hole).", () => {
        expect(ShouldFlush(5, 3)).toBe(false);
    });
});

describe("the chunk-by-chunk playback sequence (flush exactly once per gap)", () => {
    it("walks 1..5 with chunk 3 dropped by the relay.", () => {
        // The relay drops chunk 3; the player must flush exactly once
        // (at the arrival of 4) and then continue in order.
        let expected: number | null = null;
        const flushes: number[] = [];
        for (const seq of [1, 2, 4, 5]) {
            if (ShouldFlush(expected, seq)) flushes.push(seq);
            expected = NextExpectedSeq(expected, seq);
        }
        expect(flushes).toEqual([4]);
        expect(expected).toBe(6);
    });

    it("stays flush-free on a clean in-order run.", () => {
        let expected: number | null = null;
        const flushes: number[] = [];
        for (let seq = 1; seq <= 8; seq++) {
            if (ShouldFlush(expected, seq)) flushes.push(seq);
            expected = NextExpectedSeq(expected, seq);
        }
        expect(flushes).toEqual([]);
        expect(expected).toBe(9);
    });
});

describe("ParseRemoteAudioChunk (what the player may trust)", () => {
    it("accepts a well-formed chunk.", () => {
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "audio/webm;codecs=opus", Seq: 3, Data: "c2VhbGVk"})).toEqual({
            Kind: "audio",
            Mime: "audio/webm;codecs=opus",
            Seq: 3,
            Data: "c2VhbGVk",
        });
    });

    it("rejects non-audio payloads outright.", () => {
        expect(ParseRemoteAudioChunk({kind: "frame", fmt: "jpeg"})).toBeNull();
        expect(ParseRemoteAudioChunk(null)).toBeNull();
        expect(ParseRemoteAudioChunk({})).toBeNull();
    });

    it("rejects missing, empty, oversized or control-carrying mimes.", () => {
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "", Seq: 1, Data: "x"})).toBeNull();
        expect(ParseRemoteAudioChunk({Kind: "audio", Seq: 1, Data: "x"})).toBeNull();
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "x".repeat(65), Seq: 1, Data: "x"})).toBeNull();
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "audio/webm\r\n", Seq: 1, Data: "x"})).toBeNull();
    });

    it("rejects non-integer, negative or non-numeric sequences.", () => {
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "audio/webm", Seq: 1.5, Data: "x"})).toBeNull();
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "audio/webm", Seq: -1, Data: "x"})).toBeNull();
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "audio/webm", Seq: "3", Data: "x"})).toBeNull();
    });

    it("bounds the sealed payload — the relay's own cap mirrored.", () => {
        const atCap = "x".repeat(AUDIO_CHUNK_MAX_CHARS);
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "audio/webm", Seq: 1, Data: atCap})).not.toBeNull();
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "audio/webm", Seq: 1, Data: atCap + "x"})).toBeNull();
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "audio/webm", Seq: 1, Data: ""})).toBeNull();
        expect(ParseRemoteAudioChunk({Kind: "audio", Mime: "audio/webm", Seq: 1})).toBeNull();
    });
});
