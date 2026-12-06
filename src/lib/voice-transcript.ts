/**
 * VOICE TRANSCRIPTS — opt-in, LOCAL speech-to-text of the voice
 * channel, time-aligned with the Session Replay timeline so a
 * replayed session can be READ, not just watched.
 *
 * The engine is the browser's own Web Speech API (SpeechRecognition)
 * — on-device where the platform provides it, zero audio leaves the
 * machine (Praxam's local-first rule; where the API is missing the
 * toggle honestly reports "not supported in this browser").
 *
 * Pure-ish module: the capability probe and the recognition factory
 * are the only DOM-touching parts (client-only by construction); the
 * segment model + the capping/merging logic are pure and tested:
 *   • a TranscriptSegment carries the wall-clock `at` timestamp the
 *     replay timeline aligns on (the recorder converts it into the
 *     recording's monotonic offset);
 *   • consecutive finals within SMOOTHING_MS merge into one segment
 *     (the recognizer's pause threshold splits mid-sentence);
 *   • the live log is capped (MAX_SEGMENTS) — marathon sessions keep
 *     the tail, exactly like the replay event log.
 */

/** One transcribed utterance. */
export interface TranscriptSegment {
    /** Wall-clock ms timestamp of when the utterance ended. */
    at: number;
    /** The recognized text (final only — interim results never log). */
    text: string;
    /** The recognizer's confidence 0..1 when reported. */
    confidence: number;
    /** The speaker's display name ("You" for the local mic). */
    speaker: string;
}

/** The minimum shape of the browser's SpeechRecognition this module
 *  needs (vendor-prefixed webkitSpeechRecognition included). */
export interface SpeechRecognitionLike {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    start: () => void;
    stop: () => void;
    abort: () => void;
    onresult: ((event: SpeechRecognitionEventLike) => void) | null;
    onerror: ((event: {error?: string}) => void) | null;
    onend: (() => void) | null;
}

/** The result event the recognizer emits. */
export interface SpeechRecognitionEventLike {
    resultIndex: number;
    results: ArrayLike<ArrayLike<{transcript: string; confidence: number}> & {isFinal: boolean}>;
}

/** Whether this browser exposes SpeechRecognition at all. */
export function supportsSpeechRecognition(): boolean {
    if (typeof window === "undefined") return false;
    const w = window as unknown as Record<string, unknown>;
    return typeof w.SpeechRecognition === "function" || typeof w.webkitSpeechRecognition === "function";
}

/** Construct a configured recognizer (continuous + interim), or null
 *  when unsupported. The caller owns the lifecycle + event wiring. */
export function createRecognizer(): SpeechRecognitionLike | null {
    if (typeof window === "undefined") return null;
    const w = window as unknown as Record<string, unknown>;
    const Ctor = (typeof w.SpeechRecognition === "function"
        ? w.SpeechRecognition
        : typeof w.webkitSpeechRecognition === "function"
            ? w.webkitSpeechRecognition
            : null) as (new () => SpeechRecognitionLike) | null;
    if (!Ctor) return null;
    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || "en-US";
    return recognition;
}

/** Utterances closer than this merge into one segment (the
 * recognizer's pause threshold splits mid-sentence). */
export const SMOOTHING_MS = 1_500;

/** The live transcript's hard cap (the tail stays). */
export const MAX_SEGMENTS = 200;

/** Append one final utterance to the segment list with smoothing:
 * a final arriving within SMOOTHING_MS of the previous one from the
 * SAME speaker joins it; otherwise a new segment starts. The list is
 * capped at MAX_SEGMENTS (oldest dropped). Pure. */
export function appendSegment(
    segments: TranscriptSegment[],
    speaker: string,
    text: string,
    at: number,
    confidence: number
): TranscriptSegment[] {
    const trimmed = text.trim();
    if (!trimmed) return segments;
    const last = segments[segments.length - 1];
    if (last && last.speaker === speaker && at - last.at <= SMOOTHING_MS) {
        const merged = [...segments.slice(0, -1), {...last, text: `${last.text} ${trimmed}`.trim(), at, confidence: Math.max(last.confidence, confidence)}];
        return merged.slice(Math.max(0, merged.length - MAX_SEGMENTS));
    }
    const next = [...segments, {at, text: trimmed, confidence, speaker}];
    return next.slice(Math.max(0, next.length - MAX_SEGMENTS));
}

/** Extract the FINAL results from one recognizer event (interim
 * results never log). Pure. */
export function finalResultsOf(event: SpeechRecognitionEventLike): Array<{text: string; confidence: number}> {
    const out: Array<{text: string; confidence: number}> = [];
    for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (!result?.isFinal) continue;
        const alternative = result[0];
        if (alternative && typeof alternative.transcript === "string" && alternative.transcript.trim()) {
            out.push({
                text: alternative.transcript,
                confidence: typeof alternative.confidence === "number" ? alternative.confidence : 0,
            });
        }
    }
    return out;
}

/** Format one segment's wall-clock time as a short HH:MM:SS label. */
export function transcriptClock(at: number): string {
    const d = new Date(at);
    return [d.getHours(), d.getMinutes(), d.getSeconds()]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
}
