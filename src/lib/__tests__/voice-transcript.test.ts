/**
 * Voice transcript tests — the smoothing append, the final-result
 * extraction and the capping.
 */
import {describe, expect, it} from "vitest";
import {
    appendSegment,
    finalResultsOf,
    MAX_SEGMENTS,
    type SpeechRecognitionEventLike,
    type TranscriptSegment,
} from "@/lib/voice-transcript";

function fakeEvent(pairs: Array<[string, boolean, number?]>): SpeechRecognitionEventLike {
    const results = pairs.map(([text, isFinal, confidence = 0.9]) => {
        const alt = {transcript: text, confidence};
        return Object.assign([alt], {isFinal});
    });
    return {resultIndex: 0, results};
}

describe("the smoothing append", () => {
    it("merges same-speaker finals within the smoothing window", () => {
        let segs: TranscriptSegment[] = [];
        segs = appendSegment(segs, "You", "hello there", 1000, 0.9);
        segs = appendSegment(segs, "You", "again", 2000, 0.8);
        expect(segs).toHaveLength(1);
        expect(segs[0]!.text).toBe("hello there again");
        expect(segs[0]!.confidence).toBe(0.9);
    });

    it("starts a new segment past the window or on a new speaker", () => {
        let segs: TranscriptSegment[] = [];
        segs = appendSegment(segs, "You", "one", 1000, 0.9);
        segs = appendSegment(segs, "You", "two", 5000, 0.9);
        segs = appendSegment(segs, "Guest-1", "hi", 5100, 0.9);
        expect(segs).toHaveLength(3);
        expect(segs.map((s) => s.speaker)).toEqual(["You", "You", "Guest-1"]);
    });

    it("drops empty texts and caps the tail", () => {
        let segs: TranscriptSegment[] = [];
        for (let i = 0; i < MAX_SEGMENTS + 50; i++) {
            segs = appendSegment(segs, "You", `line ${i}`, i * 10_000, 0.9);
        }
        expect(segs).toHaveLength(MAX_SEGMENTS);
        expect(segs[0]!.text).toBe(`line ${50}`);
        expect(appendSegment(segs, "You", "   ", 9e9, 1)).toBe(segs);
    });
});

describe("final result extraction", () => {
    it("keeps only the final, non-empty alternatives", () => {
        const event = fakeEvent([
            ["interim words", false],
            ["final words", true],
            ["  ", true],
        ]);
        const finals = finalResultsOf(event);
        expect(finals).toEqual([{text: "final words", confidence: 0.9}]);
    });
});
