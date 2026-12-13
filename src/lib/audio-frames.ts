/**
 * audio-frames.ts — the pure sequencing logic of the screen-share AUDIO
 * channel (issue #33: "No audio channel in screen sharing — video
 * only").
 *
 * The host records the getDisplayMedia grant's audio track with
 * MediaRecorder (Opus-in-WebM at a ~500 ms timeslice, see
 * remote-capture.ts) and ships every chunk through the same op relay
 * the frames ride — where the relay treats audio ops exactly like
 * DROPPABLE frames (a backed-up SSE pipe skips a chunk rather than
 * queueing behind it). A chunk may therefore vanish in transit, and
 * the guest's MediaSource player must answer ONE question per arriving
 * chunk: does it continue the sequence I am holding, or did the relay
 * drop one (a gap) and the sealed stream must be flushed + re-anchored?
 *
 * Everything in this module is pure + framework-free (unit-tested in
 * __tests__/audio-frames.test.ts) so the guest popup and any future
 * consumer share one implementation of the gap logic.
 */

import type {RemoteAudioChunk} from "@/lib/remote-display";

/** The player's seq anchor: the seq expected NEXT, or null before the
 *  first chunk (the first arrival always anchors, never flushes). */
export type AudioSeqAnchor = number | null;

/**
 * The seq the player should expect NEXT after handling `arrived`,
 * given it held `prev` as the expectation before the arrival.
 *   • first chunk (prev null) → anchor at arrived + 1;
 *   • in-order or gapped arrival (arrived ≥ prev) → arrived + 1 — a
 *     gap RE-ANCHORS: the arrived chunk supersedes whatever the relay
 *     dropped before it;
 *   • a stale/duplicate arrival (arrived < prev) changes nothing — a
 *     late-landing older chunk must never rewind the stream.
 */
export function NextExpectedSeq(prev: AudioSeqAnchor, arrived: number): number {
    if (prev === null || arrived >= prev) return arrived + 1;
    return prev;
}

/**
 * Whether an arriving chunk leaves a HOLE in the pending sequence: the
 * player expected `prev` but something FURTHER arrived (arrived > prev),
 * so the chunk(s) in between were dropped by the relay and the sealed
 * stream is broken — the SourceBuffer must be flushed and the anchor
 * reset before appending continues. The first chunk (prev null) never
 * flushes — there is nothing buffered to be inconsistent with.
 */
export function ShouldFlush(prev: AudioSeqAnchor, arrived: number): boolean {
    return prev !== null && arrived > prev;
}

/** The sealed base64 payload of one chunk may reach this size (24 kbps
 *  Opus × ~500 ms, × 4/3 base64 inflation, × the sealing envelope) —
 *  anything past it is hostile and refused. Mirrored by the relay's
 *  own cap (see api/collab/route.ts). */
export const AUDIO_CHUNK_MAX_CHARS = 64 * 1024;

/* PACKET-LOSS CONCEALMENT (the gap minimizer) - a dropped chunk used
 * to flush the WHOLE SourceBuffer: everything buffered after the
 * playhead died with it, so one loss produced an audible gap of
 * (dropped chunk + everything un-played). The concealment keeps the
 * already-buffered history and trims only the TAIL - the un-decodable
 * seam - so playback continues from the longest continuous prefix and
 * the audible hole shrinks to the seam itself. Pure + unit-tested. */

/** How much buffered tail (seconds) the concealment trims on a gap -
 *  the seam between the last decodable prefix and the re-anchored
 *  chunk; the rest of the buffer keeps playing. */
export const AUDIO_CONCEALMENT_TRIM_S = 0.3;

/** The buffered range [start, end] to REMOVE on a gap, given the
 *  SourceBuffer's current buffered extent: keep [0, end - trim], drop
 *  the seam only. Returns null when nothing needs removing (an empty
 *  or tiny buffer). Pure. */
export function ConcealmentRemoveRange(bufferedStart: number, bufferedEnd: number): {start: number; end: number} | null {
    if (!(bufferedEnd > bufferedStart)) return null;
    const start = Math.max(bufferedStart, bufferedEnd - AUDIO_CONCEALMENT_TRIM_S);
    if (bufferedEnd - start <= 0.01) return null;
    return {start, end: bufferedEnd};
}

/**
 * Parse + validate one inbound audio-chunk op payload (the SSE relay
 * envelope's `payload`, after the sender's user stamp) — the popup
 * trusts only what this returns. Mirrors the relay's own validation so
 * a hostile peer can never push arbitrary bytes into the player's
 * SourceBuffer path.
 */
export function ParseRemoteAudioChunk(raw: unknown): RemoteAudioChunk | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (r.Kind !== "audio") return null;
    const mime = r.Mime;
    const seq = r.Seq;
    const data = r.Data;
    if (typeof mime !== "string" || mime.length === 0 || mime.length > 64) return null;
    // The mime rides as the recorder's actual mimeType — control
    // characters have no business in it.
    if (/[\u0000-\u001f\u007f]/.test(mime)) return null;
    if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 0 || seq > Number.MAX_SAFE_INTEGER) return null;
    if (typeof data !== "string" || data.length === 0 || data.length > AUDIO_CHUNK_MAX_CHARS) return null;
    return {Kind: "audio", Mime: mime, Seq: seq, Data: data};
}
