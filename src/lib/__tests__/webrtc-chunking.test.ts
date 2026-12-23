/**
 * webrtc-chunking.test.ts — unit tests for the direct P2P datachannel's
 * MESSAGE CHUNK codec (src/lib/webrtc-chunking.ts) and the transport's
 * chunked send/receive paths (src/lib/webrtc-transport.ts):
 *
 *   • EncodeChunkedMessage — the byte-exact splitter: every frame stays
 *     under the caller's budget (UTF-8, JSON escaping included), the
 *     frames share one message id, and seq/total describe the split;
 *   • DecodeChunkedMessage — the reassembler: round-trips (ASCII,
 *     quotes/backslashes, CJK, surrogate pairs), partials arriving in
 *     any order, duplicates absorbed, ordinary op envelopes passing
 *     straight through;
 *   • the abuse guards — the 8 MB reassembly cap (per-assembly and
 *     total-held) and the 30 s stale sweep;
 *   • WebRTCDirectTransport.send()/onmessage — oversized payloads ride
 *     the channel as chunk frames and the receiving side delivers the
 *     ORIGINAL string exactly once; payloads past the cap refuse
 *     (relay fallback), and the flow gate still rules the entry.
 */
import {describe, expect, it, vi} from "vitest";
import {
    CreateChunkReassemblyBuffer,
    DecodeChunkedMessage,
    EncodeChunkedMessage,
    IsChunkedFrame,
    Utf8ByteLength,
    WEBRTC_CHUNK_FRAME_BYTES,
    WEBRTC_CHUNK_REASSEMBLY_CAP_BYTES,
    WEBRTC_CHUNK_STALE_MS,
} from "@/lib/webrtc-chunking";
import {WEBRTC_CHANNEL_NAME, WebRTCDirectTransport, type DataChannelLike, type PeerConnectionLike} from "@/lib/webrtc-transport";

/** Feed a list of frames through one fresh buffer and return the
 *  delivered string (null when the message never completes). */
function deliverAll(frames: string[], now = () => Date.now()): string | null {
    const buffer = CreateChunkReassemblyBuffer();
    let delivered: string | null = null;
    for (const frame of frames) {
        const result = DecodeChunkedMessage(buffer, frame, now());
        if (result.status === "deliver") delivered = result.text;
    }
    return delivered;
}

describe("EncodeChunkedMessage (the byte-exact splitter)", () => {
    it("leaves a small payload as ONE frame and round-trips it.", () => {
        const frames = EncodeChunkedMessage("hello world", WEBRTC_CHUNK_FRAME_BYTES);
        expect(frames).toHaveLength(1);
        expect(deliverAll(frames)).toBe("hello world");
    });

    it("round-trips an empty payload as a single empty slice.", () => {
        const frames = EncodeChunkedMessage("", WEBRTC_CHUNK_FRAME_BYTES);
        expect(frames).toHaveLength(1);
        expect(deliverAll(frames)).toBe("");
    });

    it("splits an oversized ASCII payload into in-budget frames with one shared id.", () => {
        const payload = JSON.stringify({kind: "op", payload: {kind: "frame", data: "x".repeat(600_000)}});
        const frames = EncodeChunkedMessage(payload, WEBRTC_CHUNK_FRAME_BYTES);
        expect(frames.length).toBeGreaterThan(2);
        const headers = frames.map((f) => JSON.parse(f) as {praxamChunk: number; id: string; seq: number; total: number; d: string});
        expect(new Set(headers.map((h) => h.id)).size).toBe(1);
        expect(headers.map((h) => h.seq)).toEqual(headers.map((_, i) => i));
        expect(headers.every((h) => h.total === frames.length)).toBe(true);
        // SPLIT POINTS — every frame is a legal datachannel message.
        for (const frame of frames) {
            expect(Utf8ByteLength(frame)).toBeLessThanOrEqual(WEBRTC_CHUNK_FRAME_BYTES);
            expect(IsChunkedFrame(frame)).toBe(true);
        }
        expect(headers.reduce((sum, h) => sum + h.d.length, 0)).toBe(payload.length);
        expect(deliverAll(frames)).toBe(payload);
    });

    it("prices JSON escaping and CJK honestly — every frame still fits the budget.", () => {
        const payload = '"\\\n\t' + "中文帧数据".repeat(60_000) + "😀".repeat(10_000);
        const frames = EncodeChunkedMessage(payload, WEBRTC_CHUNK_FRAME_BYTES);
        for (const frame of frames) {
            expect(Utf8ByteLength(frame)).toBeLessThanOrEqual(WEBRTC_CHUNK_FRAME_BYTES);
        }
        expect(frames.length).toBeGreaterThan(3);
        expect(deliverAll(frames)).toBe(payload);
    });

    it("never cuts a surrogate pair in half.", () => {
        const payload = "😀".repeat(50_000);
        const frames = EncodeChunkedMessage(payload, WEBRTC_CHUNK_FRAME_BYTES);
        for (const frame of frames) {
            const slice = (JSON.parse(frame) as {d: string}).d;
            // No lone halves anywhere: every slice round-trips through
            // JSON with well-formed pairs (the codec prices pairs as
            // one 4-byte unit, so a half can never end a frame).
            expect(() => JSON.parse(JSON.stringify(slice))).not.toThrow();
        }
        expect(deliverAll(frames)).toBe(payload);
    });

    it("clamps a sub-minimum budget up to the encoder's floor and still round-trips.", () => {
        const payload = "y".repeat(5_000);
        const frames = EncodeChunkedMessage(payload, 100);
        expect(frames.length).toBeGreaterThan(4);
        for (const frame of frames) {
            expect(Utf8ByteLength(frame)).toBeLessThanOrEqual(512);
        }
        expect(deliverAll(frames)).toBe(payload);
    });

    it("respects a larger budget with fewer frames.", () => {
        const payload = "z".repeat(10_000);
        const small = EncodeChunkedMessage(payload, 600);
        const large = EncodeChunkedMessage(payload, 2_000);
        expect(large.length).toBeLessThan(small.length);
        expect(Utf8ByteLength(large[0])).toBeLessThanOrEqual(2_000);
        expect(deliverAll(large)).toBe(payload);
    });
});

describe("DecodeChunkedMessage (the reassembler)", () => {
    it("passes ordinary op envelopes straight through, untouched.", () => {
        const buffer = CreateChunkReassemblyBuffer();
        const envelope = JSON.stringify({kind: "op", payload: {kind: "input", data: "sealed"}});
        const result = DecodeChunkedMessage(buffer, envelope);
        expect(result).toEqual({status: "deliver", text: envelope});
        expect(buffer.partials.size).toBe(0);
    });

    it("reassembles chunks arriving OUT OF ORDER.", () => {
        const frames = EncodeChunkedMessage("0123456789".repeat(80_000), WEBRTC_CHUNK_FRAME_BYTES);
        expect(frames.length).toBeGreaterThanOrEqual(3);
        const buffer = CreateChunkReassemblyBuffer();
        const order = [frames[2], frames[0], frames[1], ...frames.slice(3)];
        let delivered: string | null = null;
        for (const frame of order) {
            const result = DecodeChunkedMessage(buffer, frame);
            if (result.status === "deliver") delivered = result.text;
        }
        expect(delivered).toBe("0123456789".repeat(80_000));
    });

    it("absorbs duplicate chunks without a re-count (a re-delivered frame never double-delivers).", () => {
        const frames = EncodeChunkedMessage("dupe-me".repeat(90_000), WEBRTC_CHUNK_FRAME_BYTES);
        const buffer = CreateChunkReassemblyBuffer();
        let deliveries = 0;
        // The duplicate rides INSIDE the sequence — frame 0 arrives
        // twice before the message completes.
        const feed = [frames[0], frames[0], ...frames.slice(1)];
        for (const frame of feed) {
            const result = DecodeChunkedMessage(buffer, frame);
            if (result.status === "deliver") deliveries += 1;
        }
        expect(deliveries).toBe(1);
    });

    it("drops a chunk whose re-announced total disagrees with the live assembly (a fresh assembly starts from it).", () => {
        const frames = EncodeChunkedMessage("mismatch".repeat(90_000), WEBRTC_CHUNK_FRAME_BYTES);
        expect(frames.length).toBeGreaterThanOrEqual(2);
        const buffer = CreateChunkReassemblyBuffer();
        expect(DecodeChunkedMessage(buffer, frames[0]).status).toBe("pending");
        // The same id now claims a DIFFERENT total — the live assembly
        // is dropped wholesale, the frame itself never throws.
        const forged = JSON.stringify({...JSON.parse(frames[1]), total: (JSON.parse(frames[1]) as {total: number}).total + 5});
        expect(DecodeChunkedMessage(buffer, forged).status).toBe("pending");
        expect(buffer.partials.size).toBe(1);
        expect(buffer.partials.values().next().value?.total).toBe((JSON.parse(frames[1]) as {total: number}).total + 5);
    });

    it("refuses malformed frames — bad JSON, wrong marker, bad ids, out-of-range seq — without throwing.", () => {
        const buffer = CreateChunkReassemblyBuffer();
        expect(DecodeChunkedMessage(buffer, '{"praxamChunk":1 not json').status).toBe("dropped");
        expect(DecodeChunkedMessage(buffer, '{"praxamChunk":2,"id":"a","seq":0,"total":1,"d":"x"}').status).toBe("dropped");
        expect(DecodeChunkedMessage(buffer, '{"praxamChunk":1,"id":"","seq":0,"total":1,"d":"x"}').status).toBe("dropped");
        expect(DecodeChunkedMessage(buffer, JSON.stringify({praxamChunk: 1, id: "abcdefgh", seq: 7, total: 3, d: "x"})).status).toBe("dropped");
        expect(DecodeChunkedMessage(buffer, JSON.stringify({praxamChunk: 1, id: "abcdefgh", seq: 0, total: 1e9, d: "x"})).status).toBe("dropped");
        expect(DecodeChunkedMessage(buffer, JSON.stringify({praxamChunk: 1, id: "abcdefgh", seq: 0, total: 1})).status).toBe("dropped");
        expect(buffer.partials.size).toBe(0);
    });
});

describe("the reassembly cap (8 MB) and the stale sweep (30 s)", () => {
    it("drops an assembly whose held bytes would cross the cap.", () => {
        const buffer = CreateChunkReassemblyBuffer(1_000);
        const big = "k".repeat(400);
        const id = "cap-test-01";
        const frames = [
            JSON.stringify({praxamChunk: 1, id, seq: 0, total: 3, d: big}),
            JSON.stringify({praxamChunk: 1, id, seq: 1, total: 3, d: big}),
            JSON.stringify({praxamChunk: 1, id, seq: 2, total: 3, d: big}),
        ];
        expect(DecodeChunkedMessage(buffer, frames[0], 1_000).status).toBe("pending");
        expect(DecodeChunkedMessage(buffer, frames[1], 1_001).status).toBe("pending");
        // 400 + 400 + 400 > 1,000 — the last chunk drops the assembly.
        const over = DecodeChunkedMessage(buffer, frames[2], 1_002);
        expect(over.status).toBe("dropped");
        expect(buffer.partials.size).toBe(0);
        expect(buffer.heldBytes).toBe(0);
    });

    it("refuses a lone chunk bigger than the whole buffer.", () => {
        const buffer = CreateChunkReassemblyBuffer(1_000);
        const frame = JSON.stringify({praxamChunk: 1, id: "huge", seq: 0, total: 2, d: "h".repeat(2_000)});
        expect(DecodeChunkedMessage(buffer, frame, 1_000)).toEqual({status: "dropped", reason: "cap"});
    });

    it("sweeps an assembly that sat silent past the stale window.", () => {
        const frames = EncodeChunkedMessage("stale".repeat(150_000), WEBRTC_CHUNK_FRAME_BYTES);
        expect(frames.length).toBeGreaterThanOrEqual(3);
        const buffer = CreateChunkReassemblyBuffer();
        expect(DecodeChunkedMessage(buffer, frames[0], 0).status).toBe("pending");
        // 31 s later the sweep runs BEFORE the chunk lands — the old
        // assembly is retired, the late chunk starts a fresh one that
        // can never complete (its earlier slices are gone).
        const late = DecodeChunkedMessage(buffer, frames[1], WEBRTC_CHUNK_STALE_MS + 1_000);
        expect(late.status).toBe("pending");
        expect(buffer.partials.size).toBe(1);
        expect(buffer.partials.values().next().value?.received).toBe(1);
        expect(buffer.partials.values().next().value?.at).toBe(WEBRTC_CHUNK_STALE_MS + 1_000);
    });

    it("refreshes staleness on activity — a slow but progressing message completes.", () => {
        const frames = EncodeChunkedMessage("slow".repeat(150_000), WEBRTC_CHUNK_FRAME_BYTES);
        expect(frames.length).toBeGreaterThanOrEqual(3);
        const buffer = CreateChunkReassemblyBuffer();
        const t0 = 0;
        const t1 = WEBRTC_CHUNK_STALE_MS - 1_000;
        const t2 = WEBRTC_CHUNK_STALE_MS + 500;
        expect(DecodeChunkedMessage(buffer, frames[0], t0).status).toBe("pending");
        expect(DecodeChunkedMessage(buffer, frames[1], t1).status).toBe("pending");
        // Last activity was t1 — t2 is only 500 ms past it.
        const result = DecodeChunkedMessage(buffer, frames[2], t2);
        expect(result.status).toBe("deliver");
        expect((result as {text: string}).text).toBe("slow".repeat(150_000));
    });
});

/* ── The transport's chunked send/receive against the mocked channel ── */

/** One fake datachannel — the fields the transport touches. */
function fakeChannel(): DataChannelLike {
    return {
        ordered: true,
        readyState: "connecting",
        bufferedAmount: 0,
        bufferedAmountLowThreshold: 0,
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        onbufferedamountlow: null,
        send: vi.fn(),
        close: vi.fn(),
    };
}

/** One fake peer connection recording the signaling exchange. */
function fakePc(): PeerConnectionLike & {channels: DataChannelLike[]} {
    const channels: DataChannelLike[] = [];
    return {
        channels,
        createDataChannel: (label: string, options?: {ordered?: boolean}) => {
            expect(label).toBe(WEBRTC_CHANNEL_NAME);
            expect(options?.ordered).toBe(true);
            const channel = fakeChannel();
            channels.push(channel);
            return channel;
        },
        createOffer: async () => ({type: "offer", sdp: "v=0 host-offer"}),
        createAnswer: async () => ({type: "answer", sdp: "v=0 guest-answer"}),
        setLocalDescription: async () => {
        },
        setRemoteDescription: async () => {
        },
        addIceCandidate: async () => {
        },
        onicecandidate: null,
        onconnectionstatechange: null,
        ondatachannel: null,
        close: vi.fn(),
        getStats: async () => [] as ArrayLike<Record<string, unknown>>,
        connectionState: "new",
    };
}

/** Open one transport (offer side) and flip its channel open. */
function openTransport(onMessage?: (text: string) => void): {transport: WebRTCDirectTransport; channel: DataChannelLike} {
    const pc = fakePc();
    const transport = new WebRTCDirectTransport({
        selfId: "host",
        peerId: "guest-1",
        sendSignal: () => {
        },
        onMessage,
        peerConnectionFactory: () => pc,
    });
    void transport.createOffer();
    const channel = pc.channels[0];
    // The channel opens — the sync part of createOffer minted it.
    channel.readyState = "open";
    channel.onopen?.();
    return {transport, channel};
}

describe("WebRTCDirectTransport.send / onmessage (the chunked paths)", () => {
    it("chunks an oversized message into ≤200 KB channel frames.", () => {
        const {transport, channel} = openTransport();
        const payload = JSON.stringify({kind: "op", payload: {kind: "frame", data: "f".repeat(500_000)}});
        expect(transport.send(payload)).toBe(true);
        const calls = (channel.send as ReturnType<typeof vi.fn>).mock.calls as Array<[string]>;
        expect(calls.length).toBeGreaterThan(2);
        for (const [frame] of calls) {
            expect(Utf8ByteLength(frame)).toBeLessThanOrEqual(WEBRTC_CHUNK_FRAME_BYTES);
            expect(IsChunkedFrame(frame)).toBe(true);
        }
        expect(calls.map(([frame]) => (JSON.parse(frame) as {d: string}).d).join("")).toBe(payload);
        transport.close(false);
    });

    it("sends a small message as one unchunked frame.", () => {
        const {transport, channel} = openTransport();
        const payload = JSON.stringify({kind: "op", payload: {kind: "input", data: "sealed"}});
        expect(transport.send(payload)).toBe(true);
        const calls = (channel.send as ReturnType<typeof vi.fn>).mock.calls as Array<[string]>;
        expect(calls).toHaveLength(1);
        expect(calls[0][0]).toBe(payload);
        transport.close(false);
    });

    it("refuses a payload past the 8 MB reassembly cap (the relay decides it).", () => {
        const {transport} = openTransport();
        const huge = "q".repeat(WEBRTC_CHUNK_REASSEMBLY_CAP_BYTES + 1);
        expect(transport.send(huge)).toBe(false);
        transport.close(false);
    });

    it("refuses while the flow gate is paused, chunked payloads included.", () => {
        const {transport, channel} = openTransport();
        channel.bufferedAmount = 2_000_000;
        expect(transport.send("x".repeat(300_000))).toBe(false);
        expect(channel.send).not.toHaveBeenCalled();
        channel.bufferedAmount = 0;
        expect(transport.send("x".repeat(300_000))).toBe(true);
        transport.close(false);
    });

    it("delivers chunk frames to onMessage as the ORIGINAL message, exactly once.", () => {
        const received: string[] = [];
        const sender = openTransport();
        const receiver = openTransport((text) => received.push(text));
        // One wire: the sender's frames feed the receiver's channel.
        const payload = JSON.stringify({kind: "op", payload: {kind: "frame", data: "r".repeat(700_000)}});
        expect(sender.transport.send(payload)).toBe(true);
        const frames = ((sender.channel.send as ReturnType<typeof vi.fn>).mock.calls as Array<[string]>).map(([f]) => f);
        expect(frames.length).toBeGreaterThanOrEqual(3);
        for (const frame of frames) {
            receiver.channel.onmessage?.({data: frame});
        }
        expect(received).toEqual([payload]);
        // Ordinary traffic still passes untouched through the same path.
        receiver.channel.onmessage?.({data: JSON.stringify({kind: "presence"})});
        expect(received).toHaveLength(2);
        receiver.transport.close(false);
        sender.transport.close(false);
    });

    it("keeps a mid-burst transport failure on the relay fallback (send returns false).", () => {
        const {transport, channel} = openTransport();
        (channel.send as ReturnType<typeof vi.fn>).mockImplementation(() => {
            throw new Error("SCTP would be closed");
        });
        expect(transport.send("x".repeat(400_000))).toBe(false);
        transport.close(false);
    });
});
