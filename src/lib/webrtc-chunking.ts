/**
 * webrtc-chunking.ts — the pure message-CHUNK codec for the direct P2P
 * datachannel (the big-frame relay fallback fix).
 *
 * SCTP datachannels reject single messages near ~256 KB, so an op
 * envelope above the limit used to bounce off the transport and ride
 * the relay hop instead — silently, on every oversized frame. This
 * codec lets the transport stay P2P: EncodeChunkedMessage splits one
 * oversized payload into frames of ≤ maxChunkBytes, each carrying a
 * compact JSON header {praxamChunk, id, seq, total} plus its slice,
 * and DecodeChunkedMessage reassembles them on the receiving side
 * (both peers run this same code — the sender chunks inside send(),
 * the receiver stitches inside the channel's onmessage wiring).
 *
 * Abuse resistance, both sides bounded by construction:
 *   • the reassembly BUFFER is capped (8 MB of held payload bytes — a
 *     chunk that would cross the cap drops its whole assembly, and
 *     the oldest assemblies are evicted first when the total crosses);
 *   • an assembly that makes no progress for STALE_MS (30 s) is swept
 *     the next time any frame lands (a dead peer's half-message can
 *     never squat the buffer);
 *   • the chunk count (`total`) is capped, ids are capped, duplicate
 *     seqs are ignored, and any shape violation drops the frame (or
 *     the assembly it belonged to) instead of throwing.
 *
 * Pure + framework-free; unit-tested in __tests__/webrtc-chunking.test.ts.
 */

/** The frame budget send() chunks oversized payloads into (≤ 200 KB
 *  keeps every frame comfortably under the ~256 KB SCTP ceiling). */
export const WEBRTC_CHUNK_FRAME_BYTES = 200 * 1024;

/** The largest payload that will ever be chunked onto one channel —
 *  the receiver's reassembly cap, mirrored here so the send side
 *  refuses what the peer could never reassemble (the relay decides
 *  larger bodies on its own terms). */
export const WEBRTC_CHUNK_REASSEMBLY_CAP_BYTES = 8 * 1024 * 1024;

/** How long an assembly may sit without progress before it is swept. */
export const WEBRTC_CHUNK_STALE_MS = 30_000;

/** The maximum number of frames one message may span (a hostile
 *  `total` cannot make the decoder preallocate; a legit 8 MB payload
 *  chunks into ≤ ~32k minimum-size frames, well under this). */
const WEBRTC_CHUNK_MAX_TOTAL = 100_000;

/** The compact marker key that distinguishes a chunk frame from any
 *  ordinary op envelope (an op envelope always starts {"kind":…});
 *  the === 1 validation below narrows it to THIS codec's frames. */
const CHUNK_FRAME_PREFIX = '{"praxamChunk":';

/** The header allowance baked into every frame's byte budget — the
 *  {"praxamChunk":1,"id":"…","seq":N,"total":N,"d":""} skeleton stays
 *  far under this, so frames never exceed maxChunkBytes. */
const CHUNK_HEADER_ALLOWANCE_BYTES = 160;

/** The smallest frame budget the encoder accepts (the header
 *  allowance + one meaningful payload slice must always fit). */
const CHUNK_MIN_FRAME_BYTES = 512;

/** One chunk frame's wire shape (the compact JSON header + slice). */
interface ChunkFrame {
    praxamChunk: 1;
    id: string;
    seq: number;
    total: number;
    d: string;
}

/** The UTF-8 byte length of a string (TextEncoder when the host has
 *  it — browsers and modern node both do — the manual UTF-8 walk
 *  otherwise). Pure. */
export function Utf8ByteLength(text: string): number {
    if (typeof TextEncoder !== "undefined") {
        return new TextEncoder().encode(text).length;
    }
    let total = 0;
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code < 0x80) total += 1;
        else if (code < 0x800) total += 2;
        else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) total += 2; /* the low half adds the remaining 2 */
        else total += 3;
    }
    return total;
}

/** The byte cost of one UTF-16 code unit as it appears INSIDE the
 *  frame's JSON body: quotes and backslashes escape (2), control
 *  characters take the \uXXXX form (6), ASCII is 1, non-ASCII takes
 *  its UTF-8 length, and a lone surrogate well-forms to \uXXXX (6).
 *  A surrogate PAIR is priced by the caller as 4 raw UTF-8 bytes. */
function serializedUnitCost(code: number): number {
    if (code === 0x22 || code === 0x5c) return 2;
    if (code < 0x20) return 6;
    if (code >= 0xd800 && code <= 0xdfff) return 6;
    if (code < 0x80) return 1;
    if (code < 0x800) return 2;
    return 3;
}

/** One message id: 12 hex chars of entropy — short (the header
 *  allowance covers it), unique per encode call, no crypto needed. */
function newChunkId(): string {
    let id = "";
    for (let i = 0; i < 12; i++) {
        id += Math.floor(Math.random() * 16).toString(16);
    }
    return id;
}

/** Whether a frame looks like one of THIS codec's chunk frames (the
 *  cheap prefix probe that keeps ordinary traffic off the JSON parse). */
export function IsChunkedFrame(frame: string): boolean {
    return frame.startsWith(CHUNK_FRAME_PREFIX);
}

/**
 * Split one payload into chunk frames of ≤ maxChunkBytes (UTF-8).
 * The split is byte-exact: every character is priced at its serialized
 * cost (JSON escaping included) and surrogate pairs are never cut, so
 * every emitted frame parses and the concatenation of the `d` slices in
 * seq order reproduces the payload byte-for-byte. Pure.
 */
export function EncodeChunkedMessage(payload: string, maxChunkBytes: number): string[] {
    const frameBudget = Math.max(CHUNK_MIN_FRAME_BYTES, Math.floor(maxChunkBytes));
    // The per-slice byte budget: the whole frame must fit, so the
    // header skeleton and the two JSON quotes around `d` are reserved.
    const sliceBudget = frameBudget - CHUNK_HEADER_ALLOWANCE_BYTES - 2;
    const slices: string[] = [];
    let start = 0;
    let cost = 0;
    for (let i = 0; i < payload.length; i++) {
        const code = payload.charCodeAt(i);
        // A surrogate pair is ONE pricing unit of 4 bytes — the low
        // half is consumed here so the pair can never be cut in half.
        let unitCost: number;
        if (code >= 0xd800 && code <= 0xdbff) {
            const low = i + 1 < payload.length ? payload.charCodeAt(i + 1) : 0;
            if (low >= 0xdc00 && low <= 0xdfff) {
                unitCost = 4;
                i += 1;
            } else {
                unitCost = serializedUnitCost(code);
            }
        } else {
            unitCost = serializedUnitCost(code);
        }
        if (cost > 0 && cost + unitCost > sliceBudget) {
            slices.push(payload.slice(start, i));
            start = i;
            cost = 0;
        }
        cost += unitCost;
    }
    slices.push(payload.slice(start));
    // The id is minted once per message — every frame of the split
    // names the same assembly on the receiving side.
    const id = newChunkId();
    const total = slices.length;
    return slices.map((d, seq) => JSON.stringify({praxamChunk: 1, id, seq, total, d} satisfies ChunkFrame));
}

/** One in-flight partial assembly, keyed by message id. */
export interface ChunkPartialAssembly {
    /** The frame count the sender announced for this message. */
    total: number;
    /** The per-seq slices received so far (holes are undefined). */
    parts: Array<string | undefined>;
    /** How many DISTINCT seqs have landed. */
    received: number;
    /** The UTF-8 bytes held across the received slices. */
    bytes: number;
    /** The last-activity stamp (drives the stale sweep). */
    at: number;
}

/** The reassembly buffer — the state DecodeChunkedMessage evolves.
 *  Held bytes across ALL assemblies stay under maxBytes. */
export interface ChunkReassemblyBuffer {
    partials: Map<string, ChunkPartialAssembly>;
    maxBytes: number;
    staleMs: number;
    /** The total held payload bytes (maintained by DecodeChunkedMessage). */
    heldBytes: number;
}

/** Create one reassembly buffer (the defaults mirror the codec's
 *  constants; tests may inject tighter ones). Pure. */
export function CreateChunkReassemblyBuffer(
    maxBytes: number = WEBRTC_CHUNK_REASSEMBLY_CAP_BYTES,
    staleMs: number = WEBRTC_CHUNK_STALE_MS
): ChunkReassemblyBuffer {
    return {partials: new Map(), maxBytes, staleMs, heldBytes: 0};
}

/** The outcome of handing one frame to the reassembler. */
export type ChunkDecodeResult =
    /* The frame (or a completed assembly) yields a complete original
     * message — deliver it to the op handler unchanged. */
    | {status: "deliver"; text: string}
    /* A chunk was absorbed; its message is still incomplete. */
    | {status: "pending"}
    /* The frame (or its whole assembly) was refused — malformed
     * shape, the byte cap, or staleness; nothing is delivered. */
    | {status: "dropped"; reason: "malformed" | "cap" | "stale"};

/** Drop one assembly from the buffer, returning its held bytes. */
function dropAssembly(buffer: ChunkReassemblyBuffer, id: string): void {
    const assembly = buffer.partials.get(id);
    if (!assembly) return;
    buffer.partials.delete(id);
    buffer.heldBytes = Math.max(0, buffer.heldBytes - assembly.bytes);
}

/**
 * Accept one inbound datachannel frame into the reassembly buffer.
 * An ordinary (non-chunk) frame passes straight through as a delivery;
 * a chunk frame joins its assembly and, when the last distinct seq
 * lands, the reassembled original is delivered. Malformed frames and
 * cap/stale violations drop silently — never a throw. Pure except for
 * the buffer it mutates (the `now` stamp is injectable for tests).
 */
export function DecodeChunkedMessage(buffer: ChunkReassemblyBuffer, frame: string, now: number = Date.now()): ChunkDecodeResult {
    // Ordinary traffic never pays the JSON parse — the marker prefix
    // is the discriminator (op envelopes always start {"kind":…).
    if (!IsChunkedFrame(frame)) return {status: "deliver", text: frame};
    let parsed: unknown;
    try {
        parsed = JSON.parse(frame);
    } catch {
        return {status: "dropped", reason: "malformed"};
    }
    if (!parsed || typeof parsed !== "object") return {status: "dropped", reason: "malformed"};
    const r = parsed as Record<string, unknown>;
    if (r.praxamChunk !== 1) return {status: "dropped", reason: "malformed"};
    if (typeof r.id !== "string" || r.id.length === 0 || r.id.length > 64) return {status: "dropped", reason: "malformed"};
    if (typeof r.seq !== "number" || !Number.isInteger(r.seq)) return {status: "dropped", reason: "malformed"};
    if (typeof r.total !== "number" || !Number.isInteger(r.total) || r.total < 1 || r.total > WEBRTC_CHUNK_MAX_TOTAL) return {status: "dropped", reason: "malformed"};
    if (r.seq < 0 || r.seq >= r.total) return {status: "dropped", reason: "malformed"};
    if (typeof r.d !== "string") return {status: "dropped", reason: "malformed"};
    // The stale sweep runs on every chunk frame — an assembly that has
    // made no progress for staleMs can never squat the buffer.
    for (const [id, assembly] of buffer.partials) {
        if (now - assembly.at > buffer.staleMs) dropAssembly(buffer, id);
    }
    const sliceBytes = Utf8ByteLength(r.d);
    let assembly = buffer.partials.get(r.id);
    // A re-announced total that disagrees with a live assembly means
    // the frames were forged or torn — drop the assembly wholesale.
    if (assembly && assembly.total !== r.total) {
        dropAssembly(buffer, r.id);
        assembly = undefined;
    }
    if (!assembly) {
        // The byte cap is checked BEFORE admitting a new assembly: a
        // chunk that would cross it (alone or with what is already
        // held) is refused — the oldest assemblies are evicted first,
        // and a lone oversized chunk still cannot squeeze in.
        if (sliceBytes > buffer.maxBytes) return {status: "dropped", reason: "cap"};
        while (buffer.heldBytes + sliceBytes > buffer.maxBytes) {
            let oldestId: string | null = null;
            let oldestAt = Infinity;
            for (const [id, candidate] of buffer.partials) {
                if (candidate.at < oldestAt) {
                    oldestAt = candidate.at;
                    oldestId = id;
                }
            }
            if (oldestId === null) break;
            dropAssembly(buffer, oldestId);
        }
        const parts: Array<string | undefined> = new Array(r.total);
        parts[r.seq] = r.d;
        buffer.partials.set(r.id, {total: r.total, parts, received: 1, bytes: sliceBytes, at: now});
        buffer.heldBytes += sliceBytes;
        if (r.total === 1) {
            const text = r.d;
            dropAssembly(buffer, r.id);
            return {status: "deliver", text};
        }
        return {status: "pending"};
    }
    // A duplicate seq is absorbed without a recount (its slice is
    // already held); the activity stamp still refreshes.
    if (assembly.parts[r.seq] === undefined) {
        assembly.parts[r.seq] = r.d;
        assembly.received += 1;
        assembly.bytes += sliceBytes;
        buffer.heldBytes += sliceBytes;
    }
    assembly.at = now;
    if (assembly.bytes > buffer.maxBytes) {
        dropAssembly(buffer, r.id);
        return {status: "dropped", reason: "cap"};
    }
    if (assembly.received === assembly.total) {
        const text = assembly.parts.join("");
        dropAssembly(buffer, r.id);
        return {status: "deliver", text};
    }
    return {status: "pending"};
}
